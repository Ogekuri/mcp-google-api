import { Logger } from "../index.js";
import { fetchWithRetry } from "../utils/httpResilience.js";

const ADDRESS_VALIDATION_URL = "https://addressvalidation.googleapis.com/v1:validateAddress";
const AREA_INSIGHTS_URL = "https://areainsights.googleapis.com/v1:computeInsights";

/**
 * @brief Request parameters for Google Address Validation API (`maps_validate_address`).
 * @satisfies REQ-273
 */
export interface ValidateAddressParams {
  addressLines: string[];
  regionCode?: string;
  locality?: string;
  postalCode?: string;
  administrativeArea?: string;
  enableUspsCass?: boolean;
}

/**
 * @brief Normalized response payload returned by `MapsPlatformService.validateAddress`.
 * @satisfies REQ-273
 */
export interface ValidateAddressResult {
  response_id?: string;
  verdict: Record<string, any> | null;
  address: {
    formatted_address: string;
    postal_address: Record<string, any> | null;
    address_components: any[];
    missing_component_types: string[];
    unconfirmed_component_types: string[];
    unresolved_tokens: string[];
  } | null;
  geocode: {
    location: { lat: number; lng: number } | null;
    plus_code: Record<string, any> | null;
    bounds: Record<string, any> | null;
    place_id: string | null;
    place_types: string[];
  } | null;
  metadata: Record<string, any> | null;
  uspsData?: Record<string, any>;
}

/**
 * @brief Insight types supported by the Google Places Aggregate (Area Insights) API.
 * @satisfies REQ-274
 */
export type AreaInsightType = "INSIGHT_COUNT" | "INSIGHT_PLACES";

/**
 * @brief Operating status filter values supported by the Area Insights API.
 * @satisfies REQ-274
 */
export type AreaOperatingStatus =
  | "OPERATING_STATUS_OPERATIONAL"
  | "OPERATING_STATUS_PERMANENTLY_CLOSED"
  | "OPERATING_STATUS_TEMPORARILY_CLOSED";

/**
 * @brief Price level filter values supported by the Area Insights API.
 * @satisfies REQ-274
 */
export type AreaPriceLevel =
  | "PRICE_LEVEL_FREE"
  | "PRICE_LEVEL_INEXPENSIVE"
  | "PRICE_LEVEL_MODERATE"
  | "PRICE_LEVEL_EXPENSIVE"
  | "PRICE_LEVEL_VERY_EXPENSIVE";

/**
 * @brief Request parameters for Google Places Aggregate / Area Insights API (`maps_area_insights`).
 * @satisfies REQ-274, REQ-275
 */
export interface AreaInsightsParams {
  insights: AreaInsightType[];
  includedTypes: string[];
  excludedTypes?: string[];
  operatingStatus?: AreaOperatingStatus[];
  priceLevels?: AreaPriceLevel[];
  ratingFilter?: {
    minRating?: number;
    maxRating?: number;
  };
  circle?: {
    latitude: number;
    longitude: number;
    radius: number;
  };
  polygon?: Array<{
    latitude: number;
    longitude: number;
  }>;
}

/**
 * @brief Normalized response payload returned by `MapsPlatformService.computeAreaInsights`.
 * @satisfies REQ-274
 */
export interface AreaInsightsResult {
  count?: number;
  place_insights?: Array<{
    place: string;
    place_id: string;
  }>;
}

/**
 * @brief Ensures a polygon coordinate ring is closed without mutating the input array.
 * @details Copies coordinate points and appends the first point at the end when the last
 * coordinate does not match the first coordinate. Complexity: O(N) over polygon vertices.
 * @param points {ReadonlyArray<{ latitude: number; longitude: number }>} Input polygon vertices (at least 3).
 * @return {Array<{ latitude: number; longitude: number }>} Closed polygon coordinate ring.
 * @throws {Error} When fewer than 3 coordinate points are provided.
 * @satisfies REQ-275
 */
function ensureClosedPolygonRing(
  points: ReadonlyArray<{ latitude: number; longitude: number }>
): Array<{ latitude: number; longitude: number }> {
  if (points.length < 3) {
    throw new Error("Polygon must contain at least 3 coordinate points");
  }
  const ring = points.map((pt) => ({ latitude: pt.latitude, longitude: pt.longitude }));
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first.latitude !== last.latitude || first.longitude !== last.longitude) {
    ring.push({ latitude: first.latitude, longitude: first.longitude });
  }
  return ring;
}

/**
 * @brief REST client for Google Address Validation API and Places Aggregate (Area Insights) API.
 * @details Executes outbound POST requests through `fetchWithRetry` with `X-Goog-Api-Key` header
 * authentication and maps HTTP 403/429 responses to actionable enablement/quota errors per DES-011.
 * @satisfies DES-011, DES-038, REQ-019, REQ-273, REQ-274, REQ-275
 */
export class MapsPlatformService {
  private readonly apiKey: string;

  /**
   * @brief Constructs a `MapsPlatformService` bound to an explicit Google Maps API key.
   * @details Validates that `apiKey` is non-empty before storing it (REQ-019). Complexity: O(1).
   * @param apiKey {string | undefined} Explicit Google Maps API key.
   * @throws {Error} When `apiKey` is empty or undefined (`"Google Maps API Key is required"`).
   * @satisfies DES-038, REQ-019
   */
  constructor(apiKey?: string) {
    this.apiKey = apiKey || "";
    if (!this.apiKey) {
      throw new Error("Google Maps API Key is required");
    }
  }

  /**
   * @brief Maps non-OK HTTP responses from Google Maps Platform APIs to actionable errors.
   * @details Translates HTTP 403 and 429 per DES-011 and falls back to the API JSON error message
   * or status line. Complexity: O(1).
   * @param response {Response} Failed HTTP response object.
   * @param apiDisplayName {string} Human-readable Google Cloud API name for 403 remediation.
   * @return {Promise<never>} Always throws an Error.
   * @throws {Error} Mapped actionable error describing the failure.
   * @satisfies DES-011, DES-038
   */
  private async throwApiError(response: Response, apiDisplayName: string): Promise<never> {
    const errorData = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    if (response.status === 403) {
      throw new Error(
        `API key invalid or ${apiDisplayName} not enabled. Check: console.cloud.google.com → APIs & Services → Enable '${apiDisplayName}'`
      );
    }
    if (response.status === 429) {
      throw new Error("API quota exceeded. Wait and retry, or check quota at console.cloud.google.com → Quotas");
    }
    const msg = errorData?.error?.message || `HTTP ${response.status}`;
    throw new Error(msg);
  }

  /**
   * @brief Validates and standardizes a postal address via Google Address Validation API.
   * @details Sends `POST https://addressvalidation.googleapis.com/v1:validateAddress` via
   * `fetchWithRetry` with `X-Goog-Api-Key` and normalizes verdict, standardized address, geocode,
   * metadata, and optional `uspsData`. Complexity: O(components). Side effects: outbound HTTPS POST.
   * @param params {ValidateAddressParams} Postal address lines, optional regional hints, and `enableUspsCass`.
   * @return {Promise<ValidateAddressResult>} Normalized address validation result.
   * @throws {Error} When `addressLines` is empty or the Address Validation API returns an error.
   * @satisfies DES-011, DES-038, REQ-273
   */
  async validateAddress(params: ValidateAddressParams): Promise<ValidateAddressResult> {
    if (!Array.isArray(params.addressLines) || params.addressLines.length === 0) {
      throw new Error("At least one address line is required for maps_validate_address");
    }

    try {
      const address: Record<string, any> = {
        addressLines: params.addressLines,
      };
      if (params.regionCode) {
        address.regionCode = params.regionCode;
      }
      if (params.locality) {
        address.locality = params.locality;
      }
      if (params.postalCode) {
        address.postalCode = params.postalCode;
      }
      if (params.administrativeArea) {
        address.administrativeArea = params.administrativeArea;
      }

      const requestBody: Record<string, any> = { address };
      if (params.enableUspsCass !== undefined) {
        requestBody.enableUspsCass = params.enableUspsCass;
      }

      const response = await fetchWithRetry(ADDRESS_VALIDATION_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": this.apiKey,
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        await this.throwApiError(response, "Address Validation API");
      }

      const data = (await response.json()) as any;
      const result = data?.result ?? {};

      return {
        ...(data?.responseId ? { response_id: data.responseId } : {}),
        verdict: result.verdict ?? null,
        address: result.address
          ? {
              formatted_address: result.address.formattedAddress ?? "",
              postal_address: result.address.postalAddress ?? null,
              address_components: result.address.addressComponents ?? [],
              missing_component_types: result.address.missingComponentTypes ?? [],
              unconfirmed_component_types: result.address.unconfirmedComponentTypes ?? [],
              unresolved_tokens: result.address.unresolvedTokens ?? [],
            }
          : null,
        geocode: result.geocode
          ? {
              location: result.geocode.location
                ? {
                    lat: result.geocode.location.latitude,
                    lng: result.geocode.location.longitude,
                  }
                : null,
              plus_code: result.geocode.plusCode ?? null,
              bounds: result.geocode.bounds ?? null,
              place_id: result.geocode.placeId ?? null,
              place_types: result.geocode.placeTypes ?? [],
            }
          : null,
        metadata: result.metadata ?? null,
        ...(result.uspsData ? { uspsData: result.uspsData } : {}),
      };
    } catch (error: any) {
      Logger.error("Error in validateAddress:", error);
      throw new Error(`Failed to validate address: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * @brief Computes aggregate place counts or place resource IDs in a circle or polygon via Area Insights API.
   * @details Enforces mutual exclusion between `circle` and `polygon`, auto-closes open polygon rings into
   * `locationFilter.customArea.polygon.coordinates`, and posts to
   * `https://areainsights.googleapis.com/v1:computeInsights` via `fetchWithRetry`. Complexity: O(places + vertices).
   * Side effects: outbound HTTPS POST.
   * @param params {AreaInsightsParams} Requested insights, place type/status/price/rating filters, and location filter.
   * @return {Promise<AreaInsightsResult>} Normalized count and/or `place_insights` list.
   * @throws {Error} When `circle`/`polygon` mutual exclusion is violated, polygon has <3 points, or the API fails.
   * @satisfies DES-011, DES-038, REQ-274, REQ-275
   */
  async computeAreaInsights(params: AreaInsightsParams): Promise<AreaInsightsResult> {
    const hasCircle = params.circle !== undefined;
    const hasPolygon = params.polygon !== undefined;
    if (hasCircle === hasPolygon) {
      throw new Error("Exactly one of 'circle' or 'polygon' must be specified for maps_area_insights");
    }

    let locationFilter: Record<string, any>;
    if (params.circle) {
      locationFilter = {
        circle: {
          latLng: {
            latitude: params.circle.latitude,
            longitude: params.circle.longitude,
          },
          radius: params.circle.radius,
        },
      };
    } else {
      const closedRing = ensureClosedPolygonRing(params.polygon!);
      locationFilter = {
        customArea: {
          polygon: {
            coordinates: closedRing,
          },
        },
      };
    }

    try {
      const typeFilter: Record<string, any> = {
        includedTypes: params.includedTypes,
      };
      if (params.excludedTypes?.length) {
        typeFilter.excludedTypes = params.excludedTypes;
      }

      const filter: Record<string, any> = {
        locationFilter,
        typeFilter,
      };
      if (params.operatingStatus?.length) {
        filter.operatingStatus = params.operatingStatus;
      }
      if (params.priceLevels?.length) {
        filter.priceLevels = params.priceLevels;
      }
      if (
        params.ratingFilter &&
        (params.ratingFilter.minRating !== undefined || params.ratingFilter.maxRating !== undefined)
      ) {
        filter.ratingFilter = {
          ...(params.ratingFilter.minRating !== undefined ? { minRating: params.ratingFilter.minRating } : {}),
          ...(params.ratingFilter.maxRating !== undefined ? { maxRating: params.ratingFilter.maxRating } : {}),
        };
      }

      const requestBody = {
        insights: params.insights,
        filter,
      };

      const response = await fetchWithRetry(AREA_INSIGHTS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": this.apiKey,
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        await this.throwApiError(response, "Places Aggregate API");
      }

      const data = (await response.json()) as any;
      const parsedCount = data?.count !== undefined && data?.count !== null ? Number(data.count) : undefined;
      const placeInsights = Array.isArray(data?.placeInsights)
        ? data.placeInsights.map((entry: any) => {
            const resource = typeof entry?.place === "string" ? entry.place : "";
            const placeId = resource.startsWith("places/") ? resource.slice("places/".length) : resource;
            return {
              place: resource,
              place_id: placeId,
            };
          })
        : undefined;

      return {
        ...(parsedCount !== undefined && Number.isFinite(parsedCount) ? { count: parsedCount } : {}),
        ...(placeInsights !== undefined ? { place_insights: placeInsights } : {}),
      };
    } catch (error: any) {
      Logger.error("Error in computeAreaInsights:", error);
      throw new Error(`Failed to compute area insights: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
