/**
 * @fileoverview HDT unit suite for Places Autocomplete, Address Validation, and Area Insights REST clients and tools.
 * @satisfies DES-011, DES-037, DES-038, REQ-019, REQ-271, REQ-272, REQ-273, REQ-274, REQ-275, TST-048, TST-049
 */
import assert from "node:assert/strict";
import test from "node:test";
import { MapsPlatformService } from "../src/services/MapsPlatformService.js";
import { NewPlacesService } from "../src/services/NewPlacesService.js";
import { PlacesSearcher } from "../src/services/PlacesSearcher.js";
import { Autocomplete } from "../src/tools/maps/autocomplete.js";
import { ValidateAddress } from "../src/tools/maps/validateAddress.js";
import { AreaInsights } from "../src/tools/maps/areaInsights.js";
import { runWithContext } from "../src/utils/requestContext.js";

interface CapturedFetch {
  url: string;
  method?: string;
  headers: Record<string, string>;
  body: any;
}

async function withMockFetch<T>(
  handler: (call: CapturedFetch, index: number) => Response | Promise<Response>,
  fn: (calls: CapturedFetch[]) => Promise<T>
): Promise<T> {
  const originalFetch = globalThis.fetch;
  const calls: CapturedFetch[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers) {
      if (init.headers instanceof Headers) {
        init.headers.forEach((v, k) => {
          headers[k] = v;
        });
      } else if (Array.isArray(init.headers)) {
        for (const [k, v] of init.headers) {
          headers[k] = v;
        }
      } else {
        Object.assign(headers, init.headers);
      }
    }
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    const call: CapturedFetch = { url, method: init?.method, headers, body };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as typeof globalThis.fetch;

  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("MapsPlatformService constructor requires a non-empty API key", () => {
  // @satisfies REQ-019, DES-038
  assert.throws(() => new MapsPlatformService(""), { message: "Google Maps API Key is required" });
  assert.throws(() => new MapsPlatformService(undefined), { message: "Google Maps API Key is required" });
});

test("maps_autocomplete forwards all REST request fields, sends explicit autocompleteFieldMask, and normalizes place and query suggestions", async () => {
  // @satisfies DES-037, REQ-271, REQ-272, TST-048
  const apiPayload = {
    suggestions: [
      {
        placePrediction: {
          place: "places/ChIJabc123",
          placeId: "ChIJabc123",
          text: { text: "Piazza Castello, Torino, TO, Italy" },
          structuredFormat: {
            mainText: { text: "Piazza Castello" },
            secondaryText: { text: "Torino, TO, Italy" },
          },
          types: ["tourist_attraction", "point_of_interest"],
          distanceMeters: 420,
        },
      },
      {
        queryPrediction: {
          text: { text: "piazza castello cafes" },
          structuredFormat: {
            mainText: { text: "piazza castello cafes" },
          },
        },
      },
    ],
  };

  await withMockFetch(
    () => new Response(JSON.stringify(apiPayload), { status: 200 }),
    async (calls) => {
      const service = new NewPlacesService("test-api-key");
      const result = await service.autocomplete({
        input: "Piazza Cast",
        locationBias: { circle: { latitude: 45.07, longitude: 7.68, radius: 3000 } },
        includedPrimaryTypes: ["tourist_attraction", "cafe"],
        includedRegionCodes: ["it"],
        languageCode: "it",
        regionCode: "IT",
        sessionToken: "sess-1234",
        includeQueryPredictions: true,
      });

      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, "https://places.googleapis.com/v1/places:autocomplete");
      assert.equal(calls[0].method, "POST");
      assert.equal(calls[0].headers["X-Goog-Api-Key"], "test-api-key");
      const mask = calls[0].headers["X-Goog-FieldMask"];
      assert.ok(mask.includes("suggestions.placePrediction.placeId"));
      assert.ok(mask.includes("suggestions.queryPrediction.text.text"));

      assert.equal(calls[0].body.input, "Piazza Cast");
      assert.deepEqual(calls[0].body.locationBias, {
        circle: { center: { latitude: 45.07, longitude: 7.68 }, radius: 3000 },
      });
      assert.deepEqual(calls[0].body.includedPrimaryTypes, ["tourist_attraction", "cafe"]);
      assert.deepEqual(calls[0].body.includedRegionCodes, ["it"]);
      assert.equal(calls[0].body.languageCode, "it");
      assert.equal(calls[0].body.regionCode, "IT");
      assert.equal(calls[0].body.sessionToken, "sess-1234");
      assert.equal(calls[0].body.includeQueryPredictions, true);

      assert.equal(result.suggestions.length, 2);
      assert.deepEqual(result.suggestions[0], {
        type: "place",
        place_id: "ChIJabc123",
        place_resource: "places/ChIJabc123",
        text: "Piazza Castello, Torino, TO, Italy",
        main_text: "Piazza Castello",
        secondary_text: "Torino, TO, Italy",
        types: ["tourist_attraction", "point_of_interest"],
        distance_meters: 420,
      });
      assert.deepEqual(result.suggestions[1], {
        type: "query",
        text: "piazza castello cafes",
        main_text: "piazza castello cafes",
      });
    }
  );
});

test("maps_autocomplete supports rectangular locationRestriction and rejects combining locationBias and locationRestriction", async () => {
  // @satisfies REQ-271, REQ-272, TST-048
  await withMockFetch(
    () => new Response(JSON.stringify({ suggestions: [] }), { status: 200 }),
    async (calls) => {
      const service = new NewPlacesService("test-api-key");
      await service.autocomplete({
        input: "Roma",
        locationRestriction: {
          rectangle: {
            low: { latitude: 41.8, longitude: 12.4 },
            high: { latitude: 42.0, longitude: 12.6 },
          },
        },
      });
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0].body.locationRestriction, {
        rectangle: {
          low: { latitude: 41.8, longitude: 12.4 },
          high: { latitude: 42.0, longitude: 12.6 },
        },
      });

      await assert.rejects(
        () =>
          service.autocomplete({
            input: "Roma",
            locationBias: { circle: { latitude: 41.9, longitude: 12.5, radius: 1000 } },
            locationRestriction: {
              rectangle: {
                low: { latitude: 41.8, longitude: 12.4 },
                high: { latitude: 42.0, longitude: 12.6 },
              },
            },
          }),
        /Cannot specify both locationBias and locationRestriction/
      );
      assert.equal(calls.length, 1, "mutual-exclusion rejection must happen before fetch");
    }
  );
});

test("maps_autocomplete maps HTTP 403 and 429 errors per DES-011 and works through tool ACTION", async () => {
  // @satisfies DES-011, DES-037, REQ-271, TST-048
  await withMockFetch(
    () => new Response(JSON.stringify({ error: { message: "Forbidden" } }), { status: 403 }),
    async () => {
      const response = await runWithContext({ apiKey: "test-api-key" }, () =>
        Autocomplete.ACTION({ input: "Torino" })
      );
      assert.equal(response.isError, true);
      assert.ok(response.content[0].text.includes("API key invalid or Places API (New) not enabled"));
    }
  );

  await withMockFetch(
    () =>
      new Response(JSON.stringify({ error: { message: "Quota" } }), {
        status: 429,
        headers: { "retry-after": "0" },
      }),
    async () => {
      const searcher = new PlacesSearcher("test-api-key");
      const res = await searcher.autocomplete({ input: "Torino" });
      assert.equal(res.success, false);
      assert.ok(res.error?.includes("API quota exceeded"));
    }
  );
});

test("maps_validate_address posts expected payload and normalizes verdict, address, geocode, metadata, and optional uspsData", async () => {
  // @satisfies DES-038, REQ-273, TST-049
  const apiPayload = {
    responseId: "resp-1",
    result: {
      verdict: { inputGranularity: "PREMISE", validationGranularity: "PREMISE", addressComplete: true },
      address: {
        formattedAddress: "1600 Amphitheatre Pkwy, Mountain View, CA 94043-1351, USA",
        postalAddress: { regionCode: "US", postalCode: "94043-1351", locality: "Mountain View" },
        addressComponents: [{ componentName: { text: "1600" }, componentType: "street_number" }],
      },
      geocode: {
        location: { latitude: 37.4224, longitude: -122.0842 },
        plusCode: { globalCode: "849VCWC8+X8" },
        placeId: "ChIJ2eUgeAK6j4ARbn5u_wAGqWA",
        placeTypes: ["street_address"],
      },
      metadata: { business: true, residential: false },
      uspsData: { standardizedAddress: { firstAddressLine: "1600 AMPHITHEATRE PKWY" } },
    },
  };

  await withMockFetch(
    () => new Response(JSON.stringify(apiPayload), { status: 200 }),
    async (calls) => {
      const response = await runWithContext({ apiKey: "test-api-key" }, () =>
        ValidateAddress.ACTION({
          addressLines: ["1600 Amphitheatre Pkwy"],
          regionCode: "US",
          locality: "Mountain View",
          postalCode: "94043",
          administrativeArea: "CA",
          enableUspsCass: true,
        })
      );

      assert.equal(response.isError, false);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, "https://addressvalidation.googleapis.com/v1:validateAddress");
      assert.equal(calls[0].headers["X-Goog-Api-Key"], "test-api-key");
      assert.deepEqual(calls[0].body, {
        address: {
          addressLines: ["1600 Amphitheatre Pkwy"],
          regionCode: "US",
          locality: "Mountain View",
          postalCode: "94043",
          administrativeArea: "CA",
        },
        enableUspsCass: true,
      });

      const parsed = JSON.parse(response.content[0].text);
      assert.equal(parsed.response_id, "resp-1");
      assert.equal(parsed.verdict.addressComplete, true);
      assert.equal(parsed.address.formatted_address, "1600 Amphitheatre Pkwy, Mountain View, CA 94043-1351, USA");
      assert.deepEqual(parsed.geocode.location, { lat: 37.4224, lng: -122.0842 });
      assert.equal(parsed.geocode.place_id, "ChIJ2eUgeAK6j4ARbn5u_wAGqWA");
      assert.equal(parsed.metadata.business, true);
      assert.deepEqual(parsed.uspsData, { standardizedAddress: { firstAddressLine: "1600 AMPHITHEATRE PKWY" } });
    }
  );
});

test("maps_validate_address maps HTTP 403 and 429 errors per DES-011", async () => {
  // @satisfies DES-011, DES-038, REQ-273, TST-049
  await withMockFetch(
    () => new Response(JSON.stringify({ error: { message: "Disabled" } }), { status: 403 }),
    async () => {
      const searcher = new PlacesSearcher("test-api-key");
      const res = await searcher.validateAddress({ addressLines: ["Via Roma 1"] });
      assert.equal(res.success, false);
      assert.ok(res.error?.includes("API key invalid or Address Validation API not enabled"));
    }
  );

  await withMockFetch(
    () =>
      new Response(JSON.stringify({ error: { message: "Quota" } }), {
        status: 429,
        headers: { "retry-after": "0" },
      }),
    async () => {
      const searcher = new PlacesSearcher("test-api-key");
      const res = await searcher.validateAddress({ addressLines: ["Via Roma 1"] });
      assert.equal(res.success, false);
      assert.ok(res.error?.includes("API quota exceeded"));
    }
  );
});

test("maps_area_insights supports circle filter, normalizes count and place_insights, and auto-closes open polygon rings", async () => {
  // @satisfies DES-038, REQ-274, REQ-275, TST-049
  const apiPayload = {
    count: "42",
    placeInsights: [{ place: "places/ChIJone" }, { place: "places/ChIJtwo" }],
  };

  await withMockFetch(
    () => new Response(JSON.stringify(apiPayload), { status: 200 }),
    async (calls) => {
      const response = await runWithContext({ apiKey: "test-api-key" }, () =>
        AreaInsights.ACTION({
          insights: ["INSIGHT_COUNT", "INSIGHT_PLACES"],
          includedTypes: ["restaurant", "cafe"],
          excludedTypes: ["fast_food_restaurant"],
          operatingStatus: ["OPERATING_STATUS_OPERATIONAL"],
          priceLevels: ["PRICE_LEVEL_INEXPENSIVE", "PRICE_LEVEL_MODERATE"],
          ratingFilter: { minRating: 4.2, maxRating: 5.0 },
          circle: { latitude: 45.07, longitude: 7.68, radius: 1500 },
        })
      );

      assert.equal(response.isError, false);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, "https://areainsights.googleapis.com/v1:computeInsights");
      assert.equal(calls[0].headers["X-Goog-Api-Key"], "test-api-key");
      assert.deepEqual(calls[0].body, {
        insights: ["INSIGHT_COUNT", "INSIGHT_PLACES"],
        filter: {
          locationFilter: {
            circle: {
              latLng: { latitude: 45.07, longitude: 7.68 },
              radius: 1500,
            },
          },
          typeFilter: {
            includedTypes: ["restaurant", "cafe"],
            excludedTypes: ["fast_food_restaurant"],
          },
          operatingStatus: ["OPERATING_STATUS_OPERATIONAL"],
          priceLevels: ["PRICE_LEVEL_INEXPENSIVE", "PRICE_LEVEL_MODERATE"],
          ratingFilter: { minRating: 4.2, maxRating: 5.0 },
        },
      });

      const parsed = JSON.parse(response.content[0].text);
      assert.equal(parsed.count, 42);
      assert.deepEqual(parsed.place_insights, [
        { place: "places/ChIJone", place_id: "ChIJone" },
        { place: "places/ChIJtwo", place_id: "ChIJtwo" },
      ]);

      // Open polygon ring must be auto-closed without mutating caller input
      const openPolygon = [
        { latitude: 45.06, longitude: 7.67 },
        { latitude: 45.08, longitude: 7.67 },
        { latitude: 45.08, longitude: 7.7 },
      ];
      const service = new MapsPlatformService("test-api-key");
      await service.computeAreaInsights({
        insights: ["INSIGHT_COUNT"],
        includedTypes: ["cafe"],
        polygon: openPolygon,
      });

      assert.equal(openPolygon.length, 3, "caller polygon array must not be mutated");
      assert.deepEqual(calls[1].body.filter.locationFilter, {
        customArea: {
          polygon: {
            coordinates: [
              { latitude: 45.06, longitude: 7.67 },
              { latitude: 45.08, longitude: 7.67 },
              { latitude: 45.08, longitude: 7.7 },
              { latitude: 45.06, longitude: 7.67 },
            ],
          },
        },
      });
    }
  );
});

test("maps_area_insights rejects missing or combined circle/polygon filters and maps 403/429 errors", async () => {
  // @satisfies DES-011, DES-038, REQ-274, REQ-275, TST-049
  const service = new MapsPlatformService("test-api-key");

  await assert.rejects(
    () =>
      service.computeAreaInsights({
        insights: ["INSIGHT_COUNT"],
        includedTypes: ["cafe"],
      }),
    /Exactly one of 'circle' or 'polygon' must be specified/
  );

  await assert.rejects(
    () =>
      service.computeAreaInsights({
        insights: ["INSIGHT_COUNT"],
        includedTypes: ["cafe"],
        circle: { latitude: 45.07, longitude: 7.68, radius: 1000 },
        polygon: [
          { latitude: 45.06, longitude: 7.67 },
          { latitude: 45.08, longitude: 7.67 },
          { latitude: 45.08, longitude: 7.7 },
        ],
      }),
    /Exactly one of 'circle' or 'polygon' must be specified/
  );

  await withMockFetch(
    () => new Response(JSON.stringify({ error: { message: "Forbidden" } }), { status: 403 }),
    async () => {
      const searcher = new PlacesSearcher("test-api-key");
      const res = await searcher.computeAreaInsights({
        insights: ["INSIGHT_COUNT"],
        includedTypes: ["cafe"],
        circle: { latitude: 45.07, longitude: 7.68, radius: 1000 },
      });
      assert.equal(res.success, false);
      assert.ok(res.error?.includes("API key invalid or Places Aggregate API not enabled"));
    }
  );

  await withMockFetch(
    () =>
      new Response(JSON.stringify({ error: { message: "Quota" } }), {
        status: 429,
        headers: { "retry-after": "0" },
      }),
    async () => {
      const searcher = new PlacesSearcher("test-api-key");
      const res = await searcher.computeAreaInsights({
        insights: ["INSIGHT_COUNT"],
        includedTypes: ["cafe"],
        circle: { latitude: 45.07, longitude: 7.68, radius: 1000 },
      });
      assert.equal(res.success, false);
      assert.ok(res.error?.includes("API quota exceeded"));
    }
  );
});
