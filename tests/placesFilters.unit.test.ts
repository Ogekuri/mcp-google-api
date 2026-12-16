/**
 * @fileoverview HDT unit suite for NewPlacesService construction guard, REST Text Search filters/pagination, Search Nearby/Place Details options, and raw payload contracts.
 * @satisfies DES-037, REQ-019, REQ-024, REQ-025, REQ-026, REQ-027, REQ-028, REQ-029, REQ-030, REQ-081, REQ-276, REQ-277, TST-003, TST-050
 */
import assert from "node:assert/strict";
import test from "node:test";
import { NewPlacesService } from "../src/services/NewPlacesService.js";
import { PlacesSearcher } from "../src/services/PlacesSearcher.js";

const SEARCH_TEXT_PLACE = {
  id: "ChIJtest123",
  name: "places/ChIJtest123",
  displayName: { text: "Trattoria Test", languageCode: "it" },
  formattedAddress: "Via Test 1, Torino, TO, Italia",
  location: { latitude: 45.07, longitude: 7.68 },
  primaryType: "italian_restaurant",
  types: ["italian_restaurant", "restaurant"],
  businessStatus: "OPERATIONAL",
  googleMapsUri: "https://maps.google.com/?cid=123",
  priceLevel: "PRICE_LEVEL_MODERATE",
  priceRange: {
    startPrice: { currencyCode: "EUR", units: "20" },
    endPrice: { currencyCode: "EUR", units: "35" },
  },
  rating: 4.6,
  userRatingCount: 910,
  regularOpeningHours: {
    periods: [{ open: { day: "MONDAY", hour: 12, minute: 0 }, close: { day: "MONDAY", hour: 15, minute: 0 } }],
    weekdayDescriptions: ["lunedì: 12:00–15:00"],
  },
  currentOpeningHours: {
    openNow: true,
    periods: [{ open: { day: "MONDAY", hour: 12, minute: 0 }, close: { day: "MONDAY", hour: 15, minute: 0 } }],
    weekdayDescriptions: ["lunedì: 12:00–15:00"],
  },
};

const DETAILS_PLACE = {
  ...SEARCH_TEXT_PLACE,
  nationalPhoneNumber: "+39 011 0000000",
  websiteUri: "https://example.com",
  reviews: [],
  photos: [],
};

interface RestSearchCall {
  url: string;
  request: any;
  fieldMask?: string;
  apiKey?: string;
}

async function withMockSearchTextFetch<T>(
  responseBody: any,
  fn: (calls: RestSearchCall[]) => Promise<T>,
  status = 200
): Promise<T> {
  const originalFetch = globalThis.fetch;
  const calls: RestSearchCall[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const request = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    calls.push({
      url,
      request,
      fieldMask: headers["X-Goog-FieldMask"],
      apiKey: headers["X-Goog-Api-Key"],
    });
    return new Response(JSON.stringify(responseBody), { status });
  }) as typeof globalThis.fetch;

  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("searchTextFull forwards GeoScout filters (priceLevels, strictTypeFiltering, minRating, includedType) to REST places:searchText", async () => {
  await withMockSearchTextFetch({ places: [SEARCH_TEXT_PLACE] }, async (calls) => {
    const service = new NewPlacesService("test-key");

    await service.searchTextFull({
      textQuery: "trattoria Torino",
      includedType: "restaurant",
      strictTypeFiltering: true,
      minRating: 4.5,
      priceLevels: ["PRICE_LEVEL_INEXPENSIVE", "PRICE_LEVEL_MODERATE"],
      pageSize: 10,
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://places.googleapis.com/v1/places:searchText");
    assert.equal(calls[0].apiKey, "test-key");
    const request = calls[0].request;
    assert.equal(request.textQuery, "trattoria Torino");
    assert.equal(request.includedType, "restaurant");
    assert.equal(request.strictTypeFiltering, true);
    assert.equal(request.minRating, 4.5);
    assert.deepEqual(request.priceLevels, ["PRICE_LEVEL_INEXPENSIVE", "PRICE_LEVEL_MODERATE"]);
    assert.equal(request.pageSize, 10);
    assert.equal(request.maxResultCount, undefined);
    assert.equal(request.includedTypes, undefined, "Text Search must use singular includedType");
  });
});

test("searchTextFull forwards clamped pageSize (1-20, default 10) and pageToken over REST", async () => {
  // @satisfies REQ-029, TST-003, TST-050
  await withMockSearchTextFetch({ places: [SEARCH_TEXT_PLACE] }, async (calls) => {
    const service = new NewPlacesService("test-key");

    await service.searchTextFull({ textQuery: "trattoria Torino" });
    await service.searchTextFull({ textQuery: "trattoria Torino", pageSize: 50, pageToken: "token-1" });
    await service.searchTextFull({ textQuery: "trattoria Torino", pageSize: 0 });
    await service.searchTextFull({ textQuery: "trattoria Torino", maxResultCount: 8 });

    assert.equal(calls[0].request.pageSize, 10);
    assert.equal(calls[1].request.pageSize, 20);
    assert.equal(calls[1].request.pageToken, "token-1");
    assert.equal(calls[2].request.pageSize, 1);
    assert.equal(calls[3].request.pageSize, 8);
  });
});

test("searchTextFull forwards languageCode, regionCode, rankPreference, and rectangular locationRestriction while rejecting combined bias and restriction", async () => {
  // @satisfies REQ-276, TST-050
  await withMockSearchTextFetch({ places: [SEARCH_TEXT_PLACE] }, async (calls) => {
    const service = new NewPlacesService("test-key");

    await service.searchTextFull({
      textQuery: "trattoria Torino",
      languageCode: "it",
      regionCode: "IT",
      rankPreference: "DISTANCE",
      locationRestriction: {
        low: { latitude: 45.0, longitude: 7.6 },
        high: { latitude: 45.1, longitude: 7.75 },
      },
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].request.languageCode, "it");
    assert.equal(calls[0].request.regionCode, "IT");
    assert.equal(calls[0].request.rankPreference, "DISTANCE");
    assert.deepEqual(calls[0].request.locationRestriction, {
      rectangle: {
        low: { latitude: 45.0, longitude: 7.6 },
        high: { latitude: 45.1, longitude: 7.75 },
      },
    });

    await assert.rejects(
      () =>
        service.searchTextFull({
          textQuery: "trattoria Torino",
          locationBias: { lat: 45.07, lng: 7.68, radius: 1000 },
          locationRestriction: {
            low: { latitude: 45.0, longitude: 7.6 },
            high: { latitude: 45.1, longitude: 7.75 },
          },
        }),
      /Cannot specify both locationBias and locationRestriction/
    );
    assert.equal(calls.length, 1, "mutual-exclusion check must reject before fetch");
  });
});

test("searchTextFull sends a field mask covering all GeoScout validation fields and pagination", async () => {
  await withMockSearchTextFetch({ places: [SEARCH_TEXT_PLACE] }, async (calls) => {
    const service = new NewPlacesService("test-key");

    await service.searchTextFull({ textQuery: "trattoria Torino" });

    const mask = calls[0].fieldMask || "";
    for (const required of [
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
      "places.currentOpeningHours.periods",
      "nextPageToken",
    ]) {
      assert.ok(mask.includes(required), `field mask missing ${required}`);
    }
  });
});

test("searchTextFull preserves raw Money priceRange, types, businessStatus and hours, and returns nextPageToken", async () => {
  await withMockSearchTextFetch({ places: [SEARCH_TEXT_PLACE], nextPageToken: "token-2" }, async () => {
    const service = new NewPlacesService("test-key");

    const result = await service.searchTextFull({ textQuery: "trattoria Torino", includeRaw: true });

    assert.equal(result.nextPageToken, "token-2");
    assert.equal(result.places.length, 1);
    const place = result.places[0];
    assert.equal(place.place_id, "ChIJtest123");
    assert.equal(place.primary_type, "italian_restaurant");
    assert.deepEqual(place.types, ["italian_restaurant", "restaurant"]);
    assert.equal(place.business_status, "OPERATIONAL");
    assert.equal(place.price_level, "PRICE_LEVEL_MODERATE");
    // Raw Money structure must be preserved verbatim, not flattened to numbers
    assert.deepEqual(place.price_range, {
      startPrice: { currencyCode: "EUR", units: "20" },
      endPrice: { currencyCode: "EUR", units: "35" },
    });
    assert.ok(place.regular_opening_hours.periods.length === 1);
    assert.equal(place.current_opening_hours.openNow, true);
    // Raw payload attached for API-verified validation
    assert.deepEqual(place.raw_place, SEARCH_TEXT_PLACE);
    assert.deepEqual(result.raw.places[0], SEARCH_TEXT_PLACE);
  });
});

test("PlacesSearcher.searchText surfaces GeoScout fields, nextPageToken, field mask, raw payload, and REQ-276 options", async () => {
  await withMockSearchTextFetch({ places: [SEARCH_TEXT_PLACE], nextPageToken: "token-2" }, async (calls) => {
    const searcher = new PlacesSearcher("test-key");

    const result = await searcher.searchText({
      query: "trattoria Torino",
      priceLevels: ["PRICE_LEVEL_INEXPENSIVE", "PRICE_LEVEL_MODERATE"],
      strictTypeFiltering: true,
      regionCode: "IT",
      rankPreference: "RELEVANCE",
      includeRaw: true,
    });

    assert.equal(result.success, true);
    assert.equal(result.nextPageToken, "token-2");
    assert.ok(result.fieldMask?.includes("places.priceRange"));
    assert.ok(result.raw_response);
    assert.equal(calls[0].request.regionCode, "IT");
    assert.equal(calls[0].request.rankPreference, "RELEVANCE");
    const item = result.data![0];
    assert.equal(item.primary_type, "italian_restaurant");
    assert.deepEqual(item.price_range.endPrice, { currencyCode: "EUR", units: "35" });
    assert.equal(item.total_ratings, 910);
    assert.ok(item.raw_place);
  });
});

test("searchNearby forwards optional languageCode (default en), regionCode, and rankPreference", async () => {
  // @satisfies REQ-024, REQ-025, REQ-277, TST-050
  const capturedRequests: any[] = [];
  const client = {
    searchNearby: async (request: any) => {
      capturedRequests.push(request);
      return [{ places: [SEARCH_TEXT_PLACE] }];
    },
  };
  const service = new NewPlacesService("test-key");
  (service as unknown as { client: any }).client = client;

  await service.searchNearby({
    location: { lat: 45.07, lng: 7.68 },
    keyword: "restaurant",
  });
  await service.searchNearby({
    location: { lat: 45.07, lng: 7.68 },
    keyword: "restaurant",
    languageCode: "it",
    regionCode: "IT",
    rankPreference: "DISTANCE",
  });

  assert.equal(capturedRequests[0].languageCode, "en");
  assert.equal(capturedRequests[0].regionCode, undefined);
  assert.equal(capturedRequests[0].rankPreference, undefined);

  assert.equal(capturedRequests[1].languageCode, "it");
  assert.equal(capturedRequests[1].regionCode, "IT");
  assert.equal(capturedRequests[1].rankPreference, "DISTANCE");
});

test("getPlaceDetails (includeRaw) returns priceRange, businessStatus, hours, raw_place, field mask, and forwards languageCode/regionCode", async () => {
  // @satisfies REQ-031, REQ-033, REQ-277, TST-003, TST-050
  const captured: Array<{ request: any; fieldMask: string }> = [];
  const client = {
    getPlace: async (request: any, options: any) => {
      captured.push({ request, fieldMask: options.otherArgs.headers["X-Goog-FieldMask"] });
      return [DETAILS_PLACE];
    },
  };
  const service = new NewPlacesService("test-key");
  (service as unknown as { client: any }).client = client;

  const detailsDefault = await service.getPlaceDetails("ChIJtest123", true);
  assert.equal(captured[0].request.languageCode, "en");
  assert.equal(captured[0].request.regionCode, undefined);
  assert.ok(captured[0].fieldMask.includes("priceRange"));
  assert.ok(captured[0].fieldMask.includes("businessStatus"));
  assert.ok(captured[0].fieldMask.includes("currentOpeningHours.periods"));
  assert.equal(detailsDefault.business_status, "OPERATIONAL");
  assert.deepEqual(detailsDefault.price_range.endPrice, { currencyCode: "EUR", units: "35" });
  assert.ok(detailsDefault.current_opening_hours.periods.length === 1);
  assert.deepEqual(detailsDefault.raw_place, DETAILS_PLACE);
  assert.ok(detailsDefault.field_mask.includes("priceRange"));

  await service.getPlaceDetails("ChIJtest123", false, { languageCode: "ja", regionCode: "JP" });
  assert.equal(captured[1].request.languageCode, "ja");
  assert.equal(captured[1].request.regionCode, "JP");
});

test("searchText (legacy array contract) still returns a plain array for existing callers", async () => {
  await withMockSearchTextFetch({ places: [SEARCH_TEXT_PLACE] }, async () => {
    const service = new NewPlacesService("test-key");

    const places = await service.searchText({ textQuery: "trattoria Torino" });

    assert.ok(Array.isArray(places));
    assert.equal(places[0].place_id, "ChIJtest123");
  });
});

test("NewPlacesService constructor throws when API key is empty or undefined", () => {
  // @satisfies REQ-019
  assert.throws(() => new NewPlacesService(""), {
    message: "Google Maps API Key is required",
  });
  assert.throws(() => new NewPlacesService(undefined), {
    message: "Google Maps API Key is required",
  });
});
