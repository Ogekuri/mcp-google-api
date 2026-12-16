import { PlacesClient } from "@googlemaps/places";
import { Logger } from "../index.js";
import { fetchWithRetry } from "../utils/httpResilience.js";

const PLACES_REST_BASE = "https://places.googleapis.com/v1";

/**
 * @brief Rectangular geographic bounds used by Places API (New) `locationRestriction` and autocomplete filters.
 * @satisfies REQ-271, REQ-276
 */
export interface LocationRectangle {
  low: { latitude: number; longitude: number };
  high: { latitude: number; longitude: number };
}

/**
 * @brief Circular geographic area used by Places Autocomplete `locationBias` or `locationRestriction`.
 * @satisfies REQ-271
 */
export interface LocationCircle {
  latitude: number;
  longitude: number;
  radius: number;
}

/**
 * @brief Exclusive circular or rectangular area filter for Places Autocomplete.
 * @satisfies REQ-271, REQ-272
 */
export interface AutocompleteLocationFilter {
  circle?: LocationCircle;
  rectangle?: LocationRectangle;
}

/**
 * @brief Request parameters for Places API (New) Autocomplete (`maps_autocomplete`).
 * @satisfies REQ-271, REQ-272
 */
export interface AutocompleteParams {
  input: string;
  locationBias?: AutocompleteLocationFilter;
  locationRestriction?: AutocompleteLocationFilter;
  includedPrimaryTypes?: string[];
  includedRegionCodes?: string[];
  languageCode?: string;
  regionCode?: string;
  sessionToken?: string;
  includeQueryPredictions?: boolean;
}

/**
 * @brief Normalized place or query prediction item returned by `NewPlacesService.autocomplete`.
 * @satisfies REQ-272
 */
export interface AutocompleteSuggestion {
  type: "place" | "query";
  place_id?: string;
  place_resource?: string;
  text: string;
  main_text?: string;
  secondary_text?: string;
  types?: string[];
  distance_meters?: number;
}

/**
 * @brief Default maximum number of distinct API-key-scoped `PlacesClient` instances cached in the LRU pool.
 * @details Bounds gRPC channel allocation across multi-key traffic while reusing channels for repeated
 * per-invocation `NewPlacesService` instantiations (DES-003, DES-005, DES-006, REQ-016..REQ-019).
 * @satisfies DES-003, DES-005, DES-006, REQ-016, REQ-017, REQ-018, REQ-019
 */
export const DEFAULT_PLACES_CLIENT_POOL_MAX_SIZE = 32;

/**
 * @brief Factory signature for instantiating a `PlacesClient` bound to one API key.
 * @satisfies DES-003, REQ-019
 */
export type PlacesClientFactory = (apiKey: string) => PlacesClient;

const defaultPlacesClientFactory: PlacesClientFactory = (apiKey: string) => new PlacesClient({ apiKey });

let placesClientPoolMaxSize = DEFAULT_PLACES_CLIENT_POOL_MAX_SIZE;
let placesClientFactory: PlacesClientFactory = defaultPlacesClientFactory;
const placesClientPool = new Map<string, PlacesClient>();

/**
 * @brief Safely initiates closing an evicted or drained `PlacesClient` gRPC channel.
 * @details Tolerates mock clients without `close()` and suppresses async close rejections so
 * eviction and shutdown remain fault-tolerant. Complexity O(1).
 * @param client {PlacesClient} Target client instance to close.
 * @return {Promise<void>} Resolves once `close()` settles or immediately if unavailable.
 * @satisfies REQ-096, REQ-247
 */
function closeClientSafely(client: PlacesClient): Promise<void> {
  if (typeof client.close === "function") {
    return client.close().catch(() => undefined);
  }
  return Promise.resolve();
}

/**
 * @brief Acquires or creates a `PlacesClient` bound to the exact `apiKey` from the bounded LRU pool.
 * @details Refreshes LRU recency on hit via delete+set; on miss creates via `placesClientFactory`,
 * inserts into the pool, and evicts + closes the least-recently-used client whenever size exceeds
 * `placesClientPoolMaxSize`. Preserves strict multi-key isolation because entries are keyed by exact
 * `apiKey`. Complexity: O(1) amortized. Side effects: mutates module-level `placesClientPool` and
 * closes evicted gRPC channels.
 * @param apiKey {string} Validated non-empty Google Maps API key.
 * @return {PlacesClient} Pooled `PlacesClient` instance scoped exclusively to `apiKey`.
 * @satisfies DES-003, DES-005, DES-006, REQ-016, REQ-017, REQ-018, REQ-019
 */
function acquirePlacesClient(apiKey: string): PlacesClient {
  const existing = placesClientPool.get(apiKey);
  if (existing) {
    placesClientPool.delete(apiKey);
    placesClientPool.set(apiKey, existing);
    return existing;
  }

  const created = placesClientFactory(apiKey);
  placesClientPool.set(apiKey, created);

  while (placesClientPool.size > placesClientPoolMaxSize) {
    const oldestKey = placesClientPool.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    const evicted = placesClientPool.get(oldestKey);
    placesClientPool.delete(oldestKey);
    if (evicted) {
      void closeClientSafely(evicted);
    }
  }

  return created;
}

/**
 * @brief Closes and clears every pooled `PlacesClient` gRPC channel.
 * @details Snapshots active pool entries, clears the pool map immediately so concurrent callers
 * never observe closing channels, and awaits `close()` settlement for all entries. Invoked during
 * `BaseMcpServer.stopHttpServer()` so foreground HTTP and `--service` shut down cleanly without
 * leaking gRPC channels (REQ-096, REQ-247). Complexity: O(K) over pooled keys.
 * @return {Promise<void>} Resolves once all pooled client channels finish closing.
 * @satisfies REQ-096, REQ-247
 */
export async function closePlacesClientPool(): Promise<void> {
  const clients = Array.from(placesClientPool.values());
  placesClientPool.clear();
  if (clients.length === 0) {
    return;
  }
  await Promise.allSettled(clients.map((client) => closeClientSafely(client)));
}

/**
 * @brief Returns the current number of cached `PlacesClient` entries in the LRU pool.
 * @details Read-only inspection helper primarily for deterministic unit tests and diagnostics.
 * Complexity: O(1).
 * @return {number} Current pool entry count.
 * @satisfies DES-003, REQ-096
 */
export function getPlacesClientPoolSize(): number {
  return placesClientPool.size;
}

/**
 * @brief Configures the `PlacesClient` LRU pool capacity and/or client factory for deterministic testing.
 * @details Clamps `maxSize` to at least 1 and immediately evicts excess oldest entries (closing them)
 * when shrinking the pool. Complexity: O(evicted). Side effects: updates pool configuration and may
 * evict/close existing entries.
 * @param options {{ maxSize?: number; factory?: PlacesClientFactory }} Optional pool capacity and factory overrides.
 * @return {void}
 * @satisfies DES-003, DES-005, REQ-016, REQ-096
 */
export function configurePlacesClientPool(options: {
  maxSize?: number;
  factory?: PlacesClientFactory;
}): void {
  if (options.maxSize !== undefined) {
    placesClientPoolMaxSize = Math.max(1, Math.floor(options.maxSize));
    while (placesClientPool.size > placesClientPoolMaxSize) {
      const oldestKey = placesClientPool.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const evicted = placesClientPool.get(oldestKey);
      placesClientPool.delete(oldestKey);
      if (evicted) {
        void closeClientSafely(evicted);
      }
    }
  }
  if (options.factory !== undefined) {
    placesClientFactory = options.factory;
  }
}

/**
 * @brief Closes all pooled `PlacesClient` instances and restores default pool capacity and factory.
 * @details Test teardown helper ensuring complete isolation between test cases. Complexity: O(K).
 * @return {Promise<void>} Resolves after all previously pooled clients have closed.
 * @satisfies DES-003, REQ-096
 */
export async function resetPlacesClientPool(): Promise<void> {
  await closePlacesClientPool();
  placesClientPoolMaxSize = DEFAULT_PLACES_CLIENT_POOL_MAX_SIZE;
  placesClientFactory = defaultPlacesClientFactory;
}

export class NewPlacesService {
  private client: PlacesClient;
  private readonly apiKey: string;
  private readonly defaultLanguage: string = "en";
  private readonly placeFieldMask: string = [
    "displayName",
    "name",
    "id",
    "formattedAddress",
    "location",
    "utcOffsetMinutes",
    "primaryType",
    "types",
    "regularOpeningHours.periods",
    "regularOpeningHours.weekdayDescriptions",
    "currentOpeningHours.openNow",
    "currentOpeningHours.periods",
    "currentOpeningHours.weekdayDescriptions",
    "nationalPhoneNumber",
    "websiteUri",
    "priceLevel",
    "rating",
    "userRatingCount",
    "editorialSummary",
    "reviews.rating",
    "reviews.text",
    "reviews.publishTime",
    "reviews.authorAttribution.displayName",
    "reviews.authorAttribution.uri",
    "reviews.authorAttribution.photoUri",
    "reviews.googleMapsUri",
    "reviews.flagContentUri",
    "reviews.relativePublishTimeDescription",
    "photos.heightPx",
    "photos.widthPx",
    "photos.name",
    "photos.authorAttributions",
    "photos.googleMapsUri",
    "photos.flagContentUri",
    "googleMapsUri",
    // Parking & Accessibility
    "parkingOptions",
    "accessibilityOptions",
    // Food & Drink
    "servesVegetarianFood",
    "servesBeer",
    "servesWine",
    "servesCocktails",
    "servesBreakfast",
    "servesLunch",
    "servesDinner",
    "servesBrunch",
    "servesCoffee",
    "servesDessert",
    // Dining options
    "dineIn",
    "delivery",
    "takeout",
    "curbsidePickup",
    "reservable",
    // Pricing (Money structure preserved as returned by the API)
    "priceRange",
    "businessStatus",
    // Atmosphere
    "goodForGroups",
    "goodForChildren",
    "goodForWatchingSports",
    "liveMusic",
    "outdoorSeating",
    "allowsDogs",
    "menuForChildren",
    "restroom",
    // Payment
    "paymentOptions",
    // AI Summaries (region-limited)
    "reviewSummary",
    "generativeSummary",
  ].join(",");

  private readonly searchNearbyFieldMask: string = [
    "places.displayName",
    "places.name",
    "places.id",
    "places.formattedAddress",
    "places.location",
    "places.rating",
    "places.userRatingCount",
    "places.currentOpeningHours.openNow",
    "places.primaryType",
    "places.priceLevel",
    "places.types",
    "places.businessStatus",
    "places.googleMapsUri",
    "places.priceRange",
  ].join(",");

  /**
   * FieldMask for Text Search (New). Includes every field required for
   * budget/quality/category/opening-hours validation (price levels, price range
   * with the original Money structure, types, business status, regular and
   * current opening hours) plus nextPageToken for pagination.
   */
  private readonly searchTextFieldMask: string = [
    "places.id",
    "places.displayName",
    "places.formattedAddress",
    "places.location",
    "places.primaryType",
    "places.types",
    "places.businessStatus",
    "places.googleMapsUri",
    "places.priceLevel",
    "places.priceRange",
    "places.rating",
    "places.userRatingCount",
    "places.regularOpeningHours.periods",
    "places.regularOpeningHours.weekdayDescriptions",
    "places.currentOpeningHours.openNow",
    "places.currentOpeningHours.periods",
    "places.currentOpeningHours.weekdayDescriptions",
    "nextPageToken",
  ].join(",");

  /**
   * FieldMask for Places Autocomplete (New) covering both placePrediction and queryPrediction fields.
   */
  private readonly autocompleteFieldMask: string = [
    "suggestions.placePrediction.place",
    "suggestions.placePrediction.placeId",
    "suggestions.placePrediction.text.text",
    "suggestions.placePrediction.structuredFormat.mainText.text",
    "suggestions.placePrediction.structuredFormat.secondaryText.text",
    "suggestions.placePrediction.types",
    "suggestions.placePrediction.distanceMeters",
    "suggestions.queryPrediction.text.text",
    "suggestions.queryPrediction.structuredFormat.mainText.text",
    "suggestions.queryPrediction.structuredFormat.secondaryText.text",
  ].join(",");
  /**
   * @brief Constructs a Google Places API (New) client bound to an explicit API key.
   * @details Validates that `apiKey` is non-empty before acquiring a pooled `PlacesClient` so
   * missing-key failures abort immediately without touching the LRU pool (REQ-019). Keeps
   * `this.client` as an instance reference so instance-level test overrides never mutate the pool.
   * Complexity O(1) amortized.
   * @param apiKey {string | undefined} Explicit Google Maps API key.
   * @throws {Error} When `apiKey` is empty or omitted (`"Google Maps API Key is required"`).
   * @satisfies DES-003, DES-005, DES-006, REQ-016, REQ-017, REQ-018, REQ-019
   */
  constructor(apiKey?: string) {
    // Only the explicitly provided key is accepted; empty aborts before touching the client pool (REQ-019).
    this.apiKey = apiKey || "";
    if (!this.apiKey) {
      throw new Error("Google Maps API Key is required");
    }
    this.client = acquirePlacesClient(this.apiKey);
  }

  /**
   * @brief Searches nearby places inside a circular restriction using Places API (New).
   * @details Forwards optional `languageCode` (default `"en"`), `regionCode`, and `rankPreference`
   * (`POPULARITY`/`DISTANCE`) alongside circle restriction and capped `maxResultCount` (<= 20).
   * Complexity: O(places). Side effects: outbound Places API gRPC request.
   * @param params {object} Center coordinates, optional type keyword, radius, count cap, and localization/ranking options.
   * @return {Promise<any[]>} Normalized nearby place list.
   * @throws {Error} When the Places API `searchNearby` call fails.
   * @satisfies DES-010, DES-011, REQ-024, REQ-025, REQ-277
   */
  async searchNearby(params: {
    location: { lat: number; lng: number };
    keyword?: string;
    radius?: number;
    maxResultCount?: number;
    languageCode?: string;
    regionCode?: string;
    rankPreference?: "POPULARITY" | "DISTANCE";
  }): Promise<any[]> {
    try {
      const request: any = {
        locationRestriction: {
          circle: {
            center: {
              latitude: params.location.lat,
              longitude: params.location.lng,
            },
            radius: params.radius || 1000,
          },
        },
        maxResultCount: Math.min(params.maxResultCount || 20, 20),
        languageCode: params.languageCode || this.defaultLanguage,
      };

      if (params.keyword) {
        request.includedTypes = [params.keyword];
      }

      if (params.regionCode) {
        request.regionCode = params.regionCode;
      }

      if (params.rankPreference) {
        request.rankPreference = params.rankPreference;
      }

      const [response] = await this.client.searchNearby(request, {
        otherArgs: {
          headers: {
            "X-Goog-FieldMask": this.searchNearbyFieldMask,
          },
        },
      });

      return (response.places || []).map((place: any) => this.transformSearchResult(place));
    } catch (error: any) {
      Logger.error("Error in searchNearby (New API):", error);
      throw new Error(`Failed to search nearby places: ${this.extractErrorMessage(error)}`);
    }
  }

  /**
   * @brief Backward-compatible Text Search (New) returning only the transformed places array.
   * @details Delegates to `searchTextFull` and unwraps `.places`. Complexity: O(places).
   * @param params {object} Text query, filters, pagination, localization, and area options.
   * @return {Promise<any[]>} Array of normalized place results.
   * @throws {Error} When validation or the REST Text Search request fails.
   * @satisfies DES-037, REQ-027, REQ-028, REQ-029, REQ-276
   */
  async searchText(params: {
    textQuery: string;
    locationBias?: { lat: number; lng: number; radius?: number };
    locationRestriction?: LocationRectangle;
    openNow?: boolean;
    minRating?: number;
    includedType?: string;
    strictTypeFiltering?: boolean;
    priceLevels?: string[];
    pageSize?: number;
    pageToken?: string;
    languageCode?: string;
    regionCode?: string;
    rankPreference?: "RELEVANCE" | "DISTANCE";
    maxResultCount?: number;
  }): Promise<any[]> {
    const result = await this.searchTextFull(params);
    return result.places;
  }

  /**
   * @brief Executes Places API (New) Text Search over REST `places:searchText` with pagination and filters.
   * @details Calls `POST https://places.googleapis.com/v1/places:searchText` via `fetchWithRetry` with
   * `X-Goog-Api-Key` and `X-Goog-FieldMask`, forwarding clamped `pageSize` (1-20, default 10), `pageToken`,
   * `languageCode` (default `"en"`), `regionCode`, `rankPreference`, exclusive `locationBias` or rectangular
   * `locationRestriction`, and server-side filters. Maps HTTP 403/429 per DES-011. Complexity: O(places).
   * Side effects: outbound HTTPS POST.
   * @param params {object} Search query, server-side filters, pagination, area, localization, and `includeRaw` options.
   * @return {Promise<{ places: any[]; nextPageToken?: string; fieldMask: string; raw?: any }>} Normalized places, optional `nextPageToken`, active field mask, and optional raw response.
   * @throws {Error} When both `locationBias` and `locationRestriction` are supplied or the REST request fails.
   * @satisfies DES-010, DES-011, DES-037, REQ-027, REQ-028, REQ-029, REQ-030, REQ-081, REQ-276
   */
  async searchTextFull(params: {
    textQuery: string;
    locationBias?: { lat: number; lng: number; radius?: number };
    locationRestriction?: LocationRectangle;
    openNow?: boolean;
    minRating?: number;
    includedType?: string;
    strictTypeFiltering?: boolean;
    priceLevels?: string[];
    pageSize?: number;
    pageToken?: string;
    languageCode?: string;
    regionCode?: string;
    rankPreference?: "RELEVANCE" | "DISTANCE";
    maxResultCount?: number;
    includeRaw?: boolean;
  }): Promise<{
    places: any[];
    nextPageToken?: string;
    fieldMask: string;
    raw?: any;
  }> {
    if (params.locationBias && params.locationRestriction) {
      throw new Error("Cannot specify both locationBias and locationRestriction in maps_search_places");
    }

    try {
      const request: Record<string, any> = {
        textQuery: params.textQuery,
        languageCode: params.languageCode || this.defaultLanguage,
      };

      const requestedCount = params.pageSize ?? params.maxResultCount ?? 10;
      request.pageSize = Math.min(Math.max(1, Math.round(requestedCount)), 20);
      if (params.pageToken) {
        request.pageToken = params.pageToken;
      }

      if (params.regionCode) {
        request.regionCode = params.regionCode;
      }

      if (params.rankPreference) {
        request.rankPreference = params.rankPreference;
      }

      if (params.locationBias) {
        request.locationBias = {
          circle: {
            center: {
              latitude: params.locationBias.lat,
              longitude: params.locationBias.lng,
            },
            radius: params.locationBias.radius || 5000,
          },
        };
      }

      if (params.locationRestriction) {
        request.locationRestriction = {
          rectangle: {
            low: {
              latitude: params.locationRestriction.low.latitude,
              longitude: params.locationRestriction.low.longitude,
            },
            high: {
              latitude: params.locationRestriction.high.latitude,
              longitude: params.locationRestriction.high.longitude,
            },
          },
        };
      }

      if (params.openNow) {
        request.openNow = true;
      }

      if (params.minRating != null) {
        request.minRating = params.minRating;
      }

      if (params.includedType) {
        request.includedType = params.includedType;
      }

      if (params.strictTypeFiltering != null) {
        request.strictTypeFiltering = params.strictTypeFiltering;
      }

      if (params.priceLevels?.length) {
        request.priceLevels = params.priceLevels;
      }

      const response = await fetchWithRetry(`${PLACES_REST_BASE}/places:searchText`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": this.apiKey,
          "X-Goog-FieldMask": this.searchTextFieldMask,
        },
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        await this.throwRestError(response);
      }

      const data = (await response.json()) as any;
      const places = (data.places || []).map((place: any) => {
        const transformed = this.transformSearchResult(place);
        return params.includeRaw ? { ...transformed, raw_place: place } : transformed;
      });

      return {
        places,
        ...(data.nextPageToken ? { nextPageToken: data.nextPageToken } : {}),
        fieldMask: this.searchTextFieldMask,
        ...(params.includeRaw ? { raw: data } : {}),
      };
    } catch (error: any) {
      Logger.error("Error in searchText (New API):", error);
      throw new Error(`Failed to search places: ${this.extractErrorMessage(error)}`);
    }
  }

  /**
   * @brief Serializes an autocomplete circle or rectangle area filter into Places REST shape.
   * @details Rejects filters that specify both or neither of `circle` and `rectangle`. Complexity: O(1).
   * @param area {AutocompleteLocationFilter} Circle or rectangle area specification.
   * @return {Record<string, any>} Places API (New) `locationBias`/`locationRestriction` object.
   * @throws {Error} When both or neither of `circle` and `rectangle` are provided.
   * @satisfies REQ-271, REQ-272
   */
  private serializeAutocompleteArea(area: AutocompleteLocationFilter): Record<string, any> {
    const hasCircle = area.circle !== undefined;
    const hasRectangle = area.rectangle !== undefined;
    if (hasCircle === hasRectangle) {
      throw new Error("Location filter must specify exactly one of circle or rectangle");
    }
    if (area.circle) {
      return {
        circle: {
          center: {
            latitude: area.circle.latitude,
            longitude: area.circle.longitude,
          },
          radius: area.circle.radius,
        },
      };
    }
    return {
      rectangle: {
        low: {
          latitude: area.rectangle!.low.latitude,
          longitude: area.rectangle!.low.longitude,
        },
        high: {
          latitude: area.rectangle!.high.latitude,
          longitude: area.rectangle!.high.longitude,
        },
      },
    };
  }

  /**
   * @brief Executes Places API (New) Autocomplete over REST `places:autocomplete`.
   * @details Rejects requests specifying both `locationBias` and `locationRestriction`, sends
   * `X-Goog-Api-Key` and `autocompleteFieldMask` via `fetchWithRetry`, maps HTTP 403/429 errors per
   * DES-011, and normalizes place and query suggestions. Complexity: O(suggestions). Side effects: outbound HTTPS POST.
   * @param params {AutocompleteParams} Input text and optional area, type, region, language, session, and query prediction controls.
   * @return {Promise<{ suggestions: AutocompleteSuggestion[]; fieldMask: string }>} Normalized suggestions and applied field mask.
   * @throws {Error} When mutual exclusion is violated or the Places Autocomplete API fails.
   * @satisfies DES-010, DES-011, DES-037, REQ-271, REQ-272
   */
  async autocomplete(
    params: AutocompleteParams
  ): Promise<{ suggestions: AutocompleteSuggestion[]; fieldMask: string }> {
    if (params.locationBias && params.locationRestriction) {
      throw new Error("Cannot specify both locationBias and locationRestriction in maps_autocomplete");
    }

    const request: Record<string, any> = {
      input: params.input,
    };

    if (params.locationBias) {
      request.locationBias = this.serializeAutocompleteArea(params.locationBias);
    }
    if (params.locationRestriction) {
      request.locationRestriction = this.serializeAutocompleteArea(params.locationRestriction);
    }
    if (params.includedPrimaryTypes?.length) {
      request.includedPrimaryTypes = params.includedPrimaryTypes;
    }
    if (params.includedRegionCodes?.length) {
      request.includedRegionCodes = params.includedRegionCodes;
    }
    if (params.languageCode) {
      request.languageCode = params.languageCode;
    }
    if (params.regionCode) {
      request.regionCode = params.regionCode;
    }
    if (params.sessionToken) {
      request.sessionToken = params.sessionToken;
    }
    if (params.includeQueryPredictions !== undefined) {
      request.includeQueryPredictions = params.includeQueryPredictions;
    }

    try {
      const response = await fetchWithRetry(`${PLACES_REST_BASE}/places:autocomplete`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": this.apiKey,
          "X-Goog-FieldMask": this.autocompleteFieldMask,
        },
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        await this.throwRestError(response);
      }

      const data = (await response.json()) as any;
      const suggestions: AutocompleteSuggestion[] = [];

      for (const item of data.suggestions || []) {
        if (item.placePrediction) {
          const p = item.placePrediction;
          const placeId =
            p.placeId ||
            (typeof p.place === "string" && p.place.startsWith("places/")
              ? p.place.slice("places/".length)
              : "");
          suggestions.push({
            type: "place",
            place_id: placeId,
            ...(p.place ? { place_resource: p.place } : {}),
            text: p.text?.text || "",
            ...(p.structuredFormat?.mainText?.text ? { main_text: p.structuredFormat.mainText.text } : {}),
            ...(p.structuredFormat?.secondaryText?.text
              ? { secondary_text: p.structuredFormat.secondaryText.text }
              : {}),
            ...(Array.isArray(p.types) ? { types: p.types } : {}),
            ...(typeof p.distanceMeters === "number" ? { distance_meters: p.distanceMeters } : {}),
          });
        } else if (item.queryPrediction) {
          const q = item.queryPrediction;
          suggestions.push({
            type: "query",
            text: q.text?.text || "",
            ...(q.structuredFormat?.mainText?.text ? { main_text: q.structuredFormat.mainText.text } : {}),
            ...(q.structuredFormat?.secondaryText?.text
              ? { secondary_text: q.structuredFormat.secondaryText.text }
              : {}),
          });
        }
      }

      return {
        suggestions,
        fieldMask: this.autocompleteFieldMask,
      };
    } catch (error: any) {
      Logger.error("Error in autocomplete (New API):", error);
      throw new Error(`Failed to autocomplete places: ${this.extractErrorMessage(error)}`);
    }
  }

  /**
   * @brief Parses a non-OK Places REST HTTP response into an error carrying HTTP status `code`.
   * @details Enables `extractErrorMessage` to apply uniform DES-011 403/429 mapping across REST and gRPC.
   * Complexity: O(1).
   * @param response {Response} Failed HTTP response object.
   * @return {Promise<never>} Always throws an Error with `.code` set to `response.status`.
   * @throws {Error} Structured error with HTTP status `code`.
   * @satisfies DES-011, DES-037
   */
  private async throwRestError(response: Response): Promise<never> {
    const errorData = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    const msg = errorData?.error?.message || `HTTP ${response.status}`;
    const err = new Error(msg) as Error & { code?: number };
    err.code = response.status;
    throw err;
  }

  async getPhotoUri(photoName: string, maxWidthPx: number = 800): Promise<string> {
    try {
      const [response] = await this.client.getPhotoMedia({
        name: `${photoName}/media`,
        maxWidthPx,
        skipHttpRedirect: true,
      });
      return response.photoUri || "";
    } catch (error: any) {
      Logger.error("Error in getPhotoUri:", error);
      throw new Error(`Failed to get photo URI: ${this.extractErrorMessage(error)}`);
    }
  }

  /**
   * @brief Retrieves full place details using Places API (New) `getPlace`.
   * @details Preserves positional `(placeId, includeRaw = false)` signature while supporting optional
   * `languageCode` (default `"en"`) and `regionCode` localization controls. Complexity: O(reviews + photos).
   * Side effects: outbound Places API gRPC request.
   * @param placeId {string} Google Maps place ID.
   * @param includeRaw {boolean} Attach raw API payload and field mask when true (default `false`).
   * @param options {{ languageCode?: string; regionCode?: string } | undefined} Optional localization parameters.
   * @return {Promise<any>} Normalized place details object.
   * @throws {Error} When the Places API `getPlace` call fails.
   * @satisfies DES-010, DES-011, REQ-031, REQ-033, REQ-277
   */
  async getPlaceDetails(
    placeId: string,
    includeRaw: boolean = false,
    options?: { languageCode?: string; regionCode?: string }
  ): Promise<any> {
    try {
      const placeName = `places/${placeId}`;
      const request: any = {
        name: placeName,
        languageCode: options?.languageCode || this.defaultLanguage,
      };
      if (options?.regionCode) {
        request.regionCode = options.regionCode;
      }

      const [place] = await this.client.getPlace(request, {
        otherArgs: {
          headers: {
            "X-Goog-FieldMask": this.placeFieldMask,
          },
        },
      });

      // Use only Places (New) reviews: the legacy reviews endpoint does not
      // provide the per-review Google Maps source link required for display.
      const transformed = this.transformPlaceResponse(place);
      return includeRaw ? { ...transformed, raw_place: place, field_mask: this.placeFieldMask } : transformed;
    } catch (error: any) {
      Logger.error("Error in getPlaceDetails (New API):", error);
      throw new Error(`Failed to get place details for ${placeId}: ${this.extractErrorMessage(error)}`);
    }
  }

  private transformSearchResult(place: any) {
    return {
      name: place.displayName?.text || "",
      place_id: this.extractLegacyPlaceId(place),
      formatted_address: place.formattedAddress || "",
      geometry: {
        location: {
          lat: place.location?.latitude || 0,
          lng: place.location?.longitude || 0,
        },
      },
      primary_type: place.primaryType || null,
      types: place.types || [],
      business_status: place.businessStatus || null,
      google_maps_uri: place.googleMapsUri || null,
      price_level: place.priceLevel || null,
      // Raw Money object preserved exactly as returned by the API
      // ({ startPrice/endPrice: { currencyCode, units, nanos } })
      price_range: place.priceRange || null,
      rating: place.rating || 0,
      user_ratings_total: place.userRatingCount || 0,
      opening_hours: {
        open_now: place.currentOpeningHours?.openNow ?? null,
      },
      regular_opening_hours: place.regularOpeningHours || null,
      current_opening_hours: place.currentOpeningHours || null,
    };
  }

  private transformPlaceResponse(place: any) {
    // Build parking info (only include truthy values)
    const parking = place.parkingOptions
      ? Object.fromEntries(Object.entries(place.parkingOptions).filter(([, v]) => v === true))
      : undefined;

    // Build accessibility info (only include truthy values)
    const accessibility = place.accessibilityOptions
      ? Object.fromEntries(Object.entries(place.accessibilityOptions).filter(([, v]) => v === true))
      : undefined;

    // Build dining_options (only include truthy values)
    const diningOptions: Record<string, boolean> = {};
    if (place.dineIn) diningOptions.dine_in = true;
    if (place.delivery) diningOptions.delivery = true;
    if (place.takeout) diningOptions.takeout = true;
    if (place.curbsidePickup) diningOptions.curbside_pickup = true;
    if (place.reservable) diningOptions.reservable = true;

    // Build serves (only include truthy values)
    const serves: Record<string, boolean> = {};
    if (place.servesVegetarianFood) serves.vegetarian_food = true;
    if (place.servesBeer) serves.beer = true;
    if (place.servesWine) serves.wine = true;
    if (place.servesCocktails) serves.cocktails = true;
    if (place.servesBreakfast) serves.breakfast = true;
    if (place.servesLunch) serves.lunch = true;
    if (place.servesDinner) serves.dinner = true;
    if (place.servesBrunch) serves.brunch = true;
    if (place.servesCoffee) serves.coffee = true;
    if (place.servesDessert) serves.dessert = true;

    // Build atmosphere (only include truthy values)
    const atmosphere: Record<string, boolean> = {};
    if (place.goodForGroups) atmosphere.good_for_groups = true;
    if (place.goodForChildren) atmosphere.good_for_children = true;
    if (place.goodForWatchingSports) atmosphere.good_for_watching_sports = true;
    if (place.liveMusic) atmosphere.live_music = true;
    if (place.outdoorSeating) atmosphere.outdoor_seating = true;
    if (place.allowsDogs) atmosphere.allows_dogs = true;
    if (place.menuForChildren) atmosphere.menu_for_children = true;
    if (place.restroom) atmosphere.restroom = true;

    return {
      name: place.displayName?.text || place.name || "",
      place_id: this.extractLegacyPlaceId(place),
      formatted_address: place.formattedAddress || "",
      google_maps_uri: place.googleMapsUri || "",
      geometry: {
        location: {
          lat: place.location?.latitude || 0,
          lng: place.location?.longitude || 0,
        },
      },
      primary_type: place.primaryType || null,
      types: place.types || [],
      business_status: place.businessStatus || null,
      rating: place.rating || 0,
      user_ratings_total: place.userRatingCount || 0,
      // Raw Money object preserved exactly as returned by the API
      // ({ startPrice/endPrice: { currencyCode, units, nanos } })
      price_range: place.priceRange || null,
      opening_hours: place.regularOpeningHours
        ? {
            open_now: this.isCurrentlyOpen(
              place.regularOpeningHours,
              place.utcOffsetMinutes,
              place.currentOpeningHours
            ),
            weekday_text: this.formatOpeningHours(place.regularOpeningHours),
          }
        : undefined,
      current_opening_hours: place.currentOpeningHours || null,
      formatted_phone_number: place.nationalPhoneNumber || "",
      website: place.websiteUri || "",
      price_level: place.priceLevel || 0,
      editorial_summary: place.editorialSummary?.text || null,
      ...(Object.keys(parking || {}).length > 0 ? { parking } : {}),
      ...(Object.keys(accessibility || {}).length > 0 ? { accessibility } : {}),
      ...(Object.keys(diningOptions).length > 0 ? { dining_options: diningOptions } : {}),
      ...(Object.keys(serves).length > 0 ? { serves } : {}),
      ...(Object.keys(atmosphere).length > 0 ? { atmosphere } : {}),
      ...(place.paymentOptions
        ? {
            payment_options: Object.fromEntries(
              Object.entries(place.paymentOptions).filter(([k]) => !k.startsWith("_"))
            ),
          }
        : {}),
      ...(place.reviewSummary?.text?.text
        ? {
            review_summary: place.reviewSummary.text.text,
            review_summary_attribution: {
              disclosure_text: place.reviewSummary.disclosureText?.text || "",
              flag_content_uri: place.reviewSummary.flagContentUri || "",
              reviews_uri: place.reviewSummary.reviewsUri || "",
            },
          }
        : {}),
      ...(place.generativeSummary?.overview?.text
        ? {
            generative_summary: place.generativeSummary.overview.text,
            generative_summary_attribution: {
              disclosure_text: place.generativeSummary.disclosureText?.text || "",
              flag_content_uri: place.generativeSummary.flagContentUri || "",
            },
          }
        : {}),
      reviews:
        place.reviews?.map((review: any) => ({
          rating: review.rating || 0,
          text: review.text?.text || "",
          language: review.text?.languageCode || null,
          time: review.publishTime?.seconds || 0,
          author_name: review.authorAttribution?.displayName || "",
          author_uri: review.authorAttribution?.uri || "",
          author_photo_uri: review.authorAttribution?.photoUri || "",
          google_maps_uri: review.googleMapsUri || "",
          flag_content_uri: review.flagContentUri || "",
          relative_publish_time_description: review.relativePublishTimeDescription || "",
        })) || [],
      photos:
        place.photos?.map((photo: any) => ({
          photo_reference: photo.name || "",
          height: photo.heightPx || 0,
          width: photo.widthPx || 0,
          google_maps_uri: photo.googleMapsUri || "",
          flag_content_uri: photo.flagContentUri || "",
          author_attributions:
            photo.authorAttributions?.map((author: any) => ({
              display_name: author.displayName || "",
              uri: author.uri || "",
              photo_uri: author.photoUri || "",
            })) || [],
        })) || [],
    };
  }

  private extractLegacyPlaceId(place: any): string {
    const resourceName = place?.name;

    if (typeof resourceName === "string" && resourceName.startsWith("places/")) {
      const legacyId = resourceName.substring("places/".length);
      if (legacyId) {
        return legacyId;
      }
    }

    return place?.id || "";
  }

  private isCurrentlyOpen(openingHours: any, utcOffsetMinutes?: number, currentOpeningHours?: any): boolean {
    if (typeof currentOpeningHours?.openNow === "boolean") {
      return currentOpeningHours.openNow;
    }

    if (typeof openingHours?.openNow === "boolean") {
      return openingHours.openNow;
    }

    const periods = openingHours?.periods;

    if (!Array.isArray(periods) || periods.length === 0) {
      return false;
    }

    const minutesInDay = 24 * 60;
    const minutesInWeek = minutesInDay * 7;

    const { day: localDay, minutes: localMinutes } = this.getLocalTimeComponents(utcOffsetMinutes);
    const localTimeValue = localDay * minutesInDay + localMinutes;

    const dayMapping = {
      SUNDAY: 0,
      MONDAY: 1,
      TUESDAY: 2,
      WEDNESDAY: 3,
      THURSDAY: 4,
      FRIDAY: 5,
      SATURDAY: 6,
    };

    const toDayNumber = (value: any): number | undefined => {
      if (typeof value === "number" && value >= 0 && value <= 6) {
        return value;
      }
      if (typeof value === "string") {
        const normalized = value.toUpperCase();
        if (normalized in dayMapping) {
          return dayMapping[normalized as keyof typeof dayMapping];
        }
      }
      return undefined;
    };

    const toMinutes = (time: any): number | undefined => {
      if (!time) {
        return undefined;
      }

      const hours = typeof time.hours === "number" ? time.hours : Number(time.hours ?? NaN);
      const minutes = typeof time.minutes === "number" ? time.minutes : Number(time.minutes ?? NaN);

      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
        return undefined;
      }

      return hours * 60 + minutes;
    };

    for (const period of periods) {
      const openDay = toDayNumber(period?.openDay);
      const closeDay = toDayNumber(period?.closeDay ?? period?.openDay);
      const openMinutes = toMinutes(period?.openTime);
      const closeMinutes = toMinutes(period?.closeTime);

      if (openDay === undefined || openMinutes === undefined) {
        continue;
      }

      const start = openDay * minutesInDay + openMinutes;
      let end: number;

      if (closeDay === undefined || closeMinutes === undefined) {
        end = start + minutesInDay;
      } else {
        end = closeDay * minutesInDay + closeMinutes;
      }

      if (end <= start) {
        end += minutesInWeek;
      }

      let comparableLocalTime = localTimeValue;
      while (comparableLocalTime < start) {
        comparableLocalTime += minutesInWeek;
      }

      if (comparableLocalTime >= start && comparableLocalTime < end) {
        return true;
      }
    }

    return false;
  }

  private getLocalTimeComponents(utcOffsetMinutes?: number): { day: number; minutes: number } {
    const now = new Date();

    if (typeof utcOffsetMinutes === "number" && Number.isFinite(utcOffsetMinutes)) {
      const localTime = new Date(now.getTime() + utcOffsetMinutes * 60000);

      return {
        day: localTime.getUTCDay(),
        minutes: localTime.getUTCHours() * 60 + localTime.getUTCMinutes(),
      };
    }

    return {
      day: now.getDay(),
      minutes: now.getHours() * 60 + now.getMinutes(),
    };
  }

  private formatOpeningHours(openingHours: any): string[] {
    return openingHours?.weekdayDescriptions || [];
  }

  private extractErrorMessage(error: any): string {
    const statusCode = error?.code;
    const message = error?.message || error?.details;

    if (statusCode === 7 || statusCode === 403) {
      return "API key invalid or Places API (New) not enabled. Check: console.cloud.google.com → APIs & Services → Enable 'Places API (New)'";
    }
    if (statusCode === 8 || statusCode === 429) {
      return "API quota exceeded. Wait and retry, or check quota at console.cloud.google.com → Quotas";
    }

    return message || (error instanceof Error ? error.message : String(error));
  }
}
