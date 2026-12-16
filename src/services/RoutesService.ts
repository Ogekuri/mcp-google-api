import { Logger } from "../index.js";
import { fetchWithRetry } from "../utils/httpResilience.js";

const ROUTES_API_BASE = "https://routes.googleapis.com";

/** Travel mode mapping: legacy lowercase → Routes API uppercase */
const TRAVEL_MODE_MAP: Record<string, string> = {
  driving: "DRIVE",
  walking: "WALK",
  bicycling: "BICYCLE",
  transit: "TRANSIT",
};

/** FieldMask for computeRoutes */
const COMPUTE_ROUTES_FIELD_MASK = [
  "routes.distanceMeters",
  "routes.duration",
  "routes.description",
  "routes.polyline.encodedPolyline",
  "routes.legs.distanceMeters",
  "routes.legs.duration",
  "routes.legs.startLocation",
  "routes.legs.endLocation",
  "routes.legs.steps.navigationInstruction",
  "routes.legs.steps.distanceMeters",
  "routes.legs.steps.staticDuration",
  "routes.legs.steps.startLocation",
  "routes.legs.steps.endLocation",
  "routes.legs.steps.transitDetails",
  "routes.legs.polyline",
  "routes.optimizedIntermediateWaypointIndex",
].join(",");

/** FieldMask for computeRoutes when toll computation is requested */
const COMPUTE_ROUTES_TOLLS_FIELD_MASK = `${COMPUTE_ROUTES_FIELD_MASK},routes.travelAdvisory.tollInfo`;

/** FieldMask for computeRouteMatrix */
const COMPUTE_ROUTE_MATRIX_FIELD_MASK = "originIndex,destinationIndex,distanceMeters,duration,status,condition";

/**
 * @brief Transit routing preferences supported by Routes API `computeRoutes` in TRANSIT mode.
 * @satisfies REQ-278
 */
export interface TransitPreferences {
  allowedTravelModes?: Array<"BUS" | "SUBWAY" | "TRAIN" | "LIGHT_RAIL" | "RAIL">;
  routingPreference?: "LESS_WALKING" | "FEWER_TRANSFERS";
}

/**
 * Parse Routes API duration string ("1234s") to seconds.
 */
export function parseDuration(duration: string | undefined): number {
  if (!duration) return 0;
  const match = duration.match(/^(\d+)s$/);
  return match ? parseInt(match[1], 10) : 0;
}

/**
 * Format meters to human-readable distance.
 */
export function formatDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)} km`;
  }
  return `${meters} m`;
}

/**
 * Format seconds to human-readable duration.
 */
export function formatDuration(seconds: number): string {
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600);
    const mins = Math.round((seconds % 3600) / 60);
    return mins > 0
      ? `${hours} hour${hours > 1 ? "s" : ""} ${mins} min${mins > 1 ? "s" : ""}`
      : `${hours} hour${hours > 1 ? "s" : ""}`;
  }
  const mins = Math.round(seconds / 60);
  return `${mins} min${mins !== 1 ? "s" : ""}`;
}

export const COORDINATE_STRING_PATTERN = /^\s*(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)\s*$/;

export type RouteWaypoint = { latLng: { latitude: number; longitude: number } } | { placeId: string };
export type WaypointInput = string | RouteWaypoint;

/**
 * Format a waypoint for human-readable error messages.
 */
function describeWaypoint(waypoint: WaypointInput): string {
  if (typeof waypoint === "string") {
    return waypoint;
  }
  if ("placeId" in waypoint) {
    return `placeId:${waypoint.placeId}`;
  }
  return `${waypoint.latLng.latitude},${waypoint.latLng.longitude}`;
}

/**
 * Convert address/coordinates string or structured waypoint to Routes API Waypoint.
 *
 * NOTE: must stay synchronous and take exactly one argument. computeRoutes below
 * calls params.intermediates.map(toWaypoint), so a second parameter would silently
 * bind the array index, and returning a promise would serialise as {}.
 */
function toWaypoint(location: WaypointInput): any {
  if (typeof location !== "string") {
    return "placeId" in location ? { placeId: location.placeId } : { location: { latLng: location.latLng } };
  }
  const coordMatch = location.match(COORDINATE_STRING_PATTERN);
  if (coordMatch) {
    return {
      location: {
        latLng: {
          latitude: parseFloat(coordMatch[1]),
          longitude: parseFloat(coordMatch[2]),
        },
      },
    };
  }
  return { address: location };
}

/**
 * @brief Builds driving-only Routes API `routeModifiers` from caller avoidance flags.
 * @details Validates that `avoidTolls`, `avoidHighways`, and `avoidFerries` are only used in
 * `DRIVE` mode (REQ-038, REQ-278). Complexity: O(1).
 * @param params {{ avoidTolls?: boolean; avoidHighways?: boolean; avoidFerries?: boolean }} Route avoidance flags.
 * @param travelMode {string} Normalized Routes API travel mode.
 * @return {Record<string, boolean> | undefined} Route modifiers object or `undefined` when empty.
 * @throws {Error} When any avoidance flag is requested for a non-driving travel mode.
 * @satisfies REQ-038, REQ-278
 */
function buildRouteModifiers(
  params: { avoidTolls?: boolean; avoidHighways?: boolean; avoidFerries?: boolean },
  travelMode: string
): any {
  const routeModifiers: Record<string, boolean> = {};

  if (params.avoidTolls) {
    routeModifiers.avoidTolls = true;
  }
  if (params.avoidHighways) {
    routeModifiers.avoidHighways = true;
  }
  if (params.avoidFerries) {
    routeModifiers.avoidFerries = true;
  }

  if (Object.keys(routeModifiers).length === 0) {
    return undefined;
  }

  if (travelMode !== "DRIVE") {
    throw new Error(
      'Route modifiers "avoid_tolls", "avoid_highways", and "avoid_ferries" are only supported with mode "driving".'
    );
  }

  return routeModifiers;
}

/**
 * Routes API REST client.
 *
 * Uses native fetch() to call Google Routes API endpoints.
 * Follows the same pattern as getWeather/getAirQuality/searchAlongRoute.
 */
export class RoutesService {
  private apiKey: string;

  constructor(apiKey?: string) {
    // Only the explicitly provided key is accepted; empty aborts below (REQ-019).
    this.apiKey = apiKey || "";
    if (!this.apiKey) {
      throw new Error("Google Maps API Key is required");
    }
  }

  /**
   * @brief Computes routes via Google Routes API `directions/v2:computeRoutes`.
   * @details Supports waypoints, driving-only avoidance modifiers (`avoidTolls`, `avoidHighways`,
   * `avoidFerries`), `computeAlternativeRoutes` (default `false`), transit-only `transitPreferences`,
   * and `includeTolls` (`extraComputations: ["TOLLS"]` + `routes.travelAdvisory.tollInfo` field mask).
   * Complexity: O(routes + intermediates). Side effects: outbound HTTPS POST.
   * @param params {object} Origin, destination, travel mode, times, intermediates, modifiers, transit preferences, and toll options.
   * @return {Promise<object>} Normalized routes response with summary, totals, and optional waypoint index.
   * @throws {Error} On invalid mode-specific options, HTTP error, or zero routes found.
   * @satisfies DES-009, DES-010, DES-012, REQ-036, REQ-037, REQ-038, REQ-039, REQ-040, REQ-278
   */
  async computeRoutes(params: {
    origin: WaypointInput;
    destination: WaypointInput;
    mode?: string;
    departureTime?: Date;
    arrivalTime?: Date;
    intermediates?: WaypointInput[];
    optimizeWaypointOrder?: boolean;
    avoidTolls?: boolean;
    avoidHighways?: boolean;
    avoidFerries?: boolean;
    computeAlternativeRoutes?: boolean;
    transitPreferences?: TransitPreferences;
    includeTolls?: boolean;
    /** What to call the endpoints in error messages. Defaults to the waypoints themselves. */
    originLabel?: string;
    destinationLabel?: string;
  }): Promise<{
    routes: any[];
    summary: string;
    total_distance: { value: number; text: string };
    total_duration: { value: number; text: string };
    arrival_time: string;
    departure_time: string;
    optimizedIntermediateWaypointIndex?: number[];
  }> {
    const travelMode = TRAVEL_MODE_MAP[params.mode || "driving"] || "DRIVE";

    const requestBody: any = {
      origin: toWaypoint(params.origin),
      destination: toWaypoint(params.destination),
      travelMode,
      computeAlternativeRoutes: params.computeAlternativeRoutes ?? false,
    };

    // routingPreference only valid for DRIVE mode
    if (travelMode === "DRIVE") {
      requestBody.routingPreference = "TRAFFIC_AWARE";
    }

    const routeModifiers = buildRouteModifiers(params, travelMode);
    if (routeModifiers) {
      requestBody.routeModifiers = routeModifiers;
    }

    if (params.transitPreferences) {
      if (travelMode !== "TRANSIT") {
        throw new Error('Option "transitPreferences" is only supported with mode "transit".');
      }
      const transitPrefs: Record<string, any> = {};
      if (params.transitPreferences.allowedTravelModes?.length) {
        transitPrefs.allowedTravelModes = params.transitPreferences.allowedTravelModes;
      }
      if (params.transitPreferences.routingPreference) {
        transitPrefs.routingPreference = params.transitPreferences.routingPreference;
      }
      if (Object.keys(transitPrefs).length > 0) {
        requestBody.transitPreferences = transitPrefs;
      }
    }

    if (params.includeTolls) {
      requestBody.extraComputations = ["TOLLS"];
    }

    // Departure/arrival time (only set if explicitly provided — Routes API rejects past timestamps)
    if (params.arrivalTime) {
      requestBody.arrivalTime = params.arrivalTime.toISOString();
    } else if (params.departureTime) {
      requestBody.departureTime = params.departureTime.toISOString();
    }

    // Intermediates for multi-stop
    if (params.intermediates && params.intermediates.length > 0) {
      requestBody.intermediates = params.intermediates.map(toWaypoint);
    }

    // Waypoint optimization (not supported for TRANSIT, requires at least 2 intermediates)
    if (
      params.optimizeWaypointOrder &&
      params.intermediates &&
      params.intermediates.length > 1 &&
      travelMode !== "TRANSIT"
    ) {
      requestBody.optimizeWaypointOrder = true;
    }

    const fieldMask = params.includeTolls ? COMPUTE_ROUTES_TOLLS_FIELD_MASK : COMPUTE_ROUTES_FIELD_MASK;

    const response = await fetchWithRetry(`${ROUTES_API_BASE}/directions/v2:computeRoutes`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": this.apiKey,
        "X-Goog-FieldMask": fieldMask,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const msg = errorData?.error?.message || `HTTP ${response.status}`;
      throw new Error(msg);
    }

    const data = await response.json();

    if (!data.routes || data.routes.length === 0) {
      const mode = params.mode || "driving";
      if (mode === "transit") {
        throw new Error(
          `No transit route found from "${params.originLabel ?? describeWaypoint(params.origin)}" ` +
            `to "${params.destinationLabel ?? describeWaypoint(params.destination)}". ` +
            `The Google Routes API does not support transit directions in some regions (notably Japan and India). ` +
            `Try using mode "driving" or "walking" instead, or use a regional transit service for public transportation details.`
        );
      }
      throw new Error(
        `No route found from "${params.originLabel ?? describeWaypoint(params.origin)}" ` +
          `to "${params.destinationLabel ?? describeWaypoint(params.destination)}" with mode: ${mode}`
      );
    }

    const route = data.routes[0];
    const totalDistanceMeters = route.distanceMeters || 0;
    const totalDurationSeconds = parseDuration(route.duration);

    return {
      routes: data.routes,
      summary: route.description || "",
      total_distance: {
        value: totalDistanceMeters,
        text: formatDistance(totalDistanceMeters),
      },
      total_duration: {
        value: totalDurationSeconds,
        text: formatDuration(totalDurationSeconds),
      },
      arrival_time: "",
      departure_time: "",
      ...(route.optimizedIntermediateWaypointIndex
        ? { optimizedIntermediateWaypointIndex: route.optimizedIntermediateWaypointIndex }
        : {}),
    };
  }

  /**
   * Compute route matrix using Routes API.
   * Returns response compatible with existing DistanceMatrixResponse.data interface.
   */
  async computeRouteMatrix(params: {
    origins: string[];
    destinations: string[];
    mode?: string;
    departureTime?: Date;
    avoidTolls?: boolean;
    avoidHighways?: boolean;
  }): Promise<{
    distances: any[][];
    durations: any[][];
    origin_addresses: string[];
    destination_addresses: string[];
    warning?: string;
  }> {
    const travelMode = TRAVEL_MODE_MAP[params.mode || "driving"] || "DRIVE";

    const requestBody: any = {
      origins: params.origins.map((o) => ({ waypoint: toWaypoint(o) })),
      destinations: params.destinations.map((d) => ({ waypoint: toWaypoint(d) })),
      travelMode,
    };

    // routingPreference only valid for DRIVE mode
    if (travelMode === "DRIVE") {
      requestBody.routingPreference = "TRAFFIC_AWARE";
    }

    const routeModifiers = buildRouteModifiers(params, travelMode);
    if (routeModifiers) {
      requestBody.routeModifiers = routeModifiers;
    }

    if (params.departureTime) {
      requestBody.departureTime = params.departureTime.toISOString();
    }

    const response = await fetchWithRetry(`${ROUTES_API_BASE}/distanceMatrix/v2:computeRouteMatrix`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": this.apiKey,
        "X-Goog-FieldMask": COMPUTE_ROUTE_MATRIX_FIELD_MASK,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const msg = errorData?.error?.message || `HTTP ${response.status}`;
      throw new Error(msg);
    }

    const elements: any[] = await response.json();

    // Rebuild 2D matrix from flat array
    const rowCount = params.origins.length;
    const colCount = params.destinations.length;
    const distances: any[][] = Array.from({ length: rowCount }, () => Array(colCount).fill(null));
    const durations: any[][] = Array.from({ length: rowCount }, () => Array(colCount).fill(null));

    let routeNotFoundCount = 0;
    for (const element of elements) {
      const i = element.originIndex;
      const j = element.destinationIndex;
      if (i === undefined || j === undefined) continue;
      if (element.condition === "ROUTE_NOT_FOUND") {
        routeNotFoundCount++;
        continue;
      }

      const distMeters = element.distanceMeters || 0;
      const durSeconds = parseDuration(element.duration);

      distances[i][j] = {
        value: distMeters,
        text: formatDistance(distMeters),
      };
      durations[i][j] = {
        value: durSeconds,
        text: formatDuration(durSeconds),
      };
    }

    const totalPairs = rowCount * colCount;

    // All pairs failed — likely a regional transit limitation
    if (routeNotFoundCount === totalPairs && travelMode === "TRANSIT") {
      throw new Error(
        `No transit routes found for any origin/destination pair. ` +
          `The Google Routes API does not support transit directions in some regions (notably Japan and India). ` +
          `Try using mode "driving" or "walking" instead, or use a regional transit service for public transportation details.`
      );
    }

    // Routes API doesn't return resolved addresses; use input strings
    return {
      distances,
      durations,
      origin_addresses: params.origins,
      destination_addresses: params.destinations,
      ...(routeNotFoundCount > 0 && travelMode === "TRANSIT"
        ? {
            warning: `${routeNotFoundCount} of ${totalPairs} origin/destination pairs returned no transit route. The Google Routes API has limited transit coverage in some regions.`,
          }
        : {}),
    };
  }
}
