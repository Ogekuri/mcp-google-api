/**
 * @fileoverview HDT unit suite for `mapWithConcurrency` and bounded-concurrency service/tool call sites.
 * @satisfies REQ-023, REQ-032, REQ-054, REQ-056, REQ-061, REQ-062, REQ-063, REQ-066, REQ-077, LIM-006
 */
import assert from "node:assert/strict";
import test from "node:test";
import { PlacesSearcher } from "../src/services/PlacesSearcher.js";
import { BatchGeocode } from "../src/tools/maps/batchGeocode.js";
import { mapWithConcurrency } from "../src/utils/concurrency.js";
import { runWithContext } from "../src/utils/requestContext.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("mapWithConcurrency returns empty array for empty input", async () => {
  // @satisfies LIM-006
  let invoked = false;
  const result = await mapWithConcurrency([], 5, async () => {
    invoked = true;
    return 1;
  });
  assert.deepEqual(result, []);
  assert.equal(invoked, false);
});

test("mapWithConcurrency caps active in-flight work and preserves exact input ordering", async () => {
  // @satisfies REQ-023, REQ-066, REQ-077, LIM-006
  const items = [0, 1, 2, 3, 4, 5, 6, 7];
  const gates = items.map(() => deferred<number>());
  let active = 0;
  let peak = 0;

  const runPromise = mapWithConcurrency(items, 3, async (item, index) => {
    active += 1;
    peak = Math.max(peak, active);
    try {
      const value = await gates[index].promise;
      return `${item}:${value}`;
    } finally {
      active -= 1;
    }
  });

  // Resolve out-of-order within and across waves
  await Promise.resolve();
  assert.equal(peak, 3);
  gates[2].resolve(20);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(peak, 3);
  gates[0].resolve(0);
  gates[1].resolve(10);
  gates[5].resolve(50);
  gates[3].resolve(30);
  gates[4].resolve(40);
  gates[7].resolve(70);
  gates[6].resolve(60);

  const output = await runPromise;
  assert.equal(peak, 3, "in-flight concurrency must never exceed the configured cap");
  assert.deepEqual(output, ["0:0", "1:10", "2:20", "3:30", "4:40", "5:50", "6:60", "7:70"]);
});

test("mapWithConcurrency clamps concurrency < 1 to 1 and fails fast on error", async () => {
  // @satisfies LIM-006
  const started: number[] = [];
  await assert.rejects(
    () =>
      mapWithConcurrency([0, 1, 2, 3], 0, async (item) => {
        started.push(item);
        if (item === 1) {
          throw new Error("boom at 1");
        }
        return item;
      }),
    /boom at 1/
  );
  assert.deepEqual(started, [0, 1], "clamped concurrency 1 must stop claiming work after failure");
});

test("BatchGeocode.ACTION bounds concurrency to 5, preserves order, and isolates item failures", async () => {
  // @satisfies REQ-023
  const originalGeocode = PlacesSearcher.prototype.geocode;
  const addresses = Array.from({ length: 12 }, (_, i) => `Address ${i}`);
  let active = 0;
  let peak = 0;

  PlacesSearcher.prototype.geocode = async function (address: string) {
    active += 1;
    peak = Math.max(peak, active);
    const idx = Number(address.split(" ")[1]);
    await new Promise((resolve) => setTimeout(resolve, (12 - idx) % 4));
    active -= 1;
    if (idx === 4) {
      throw new Error("geocode boom");
    }
    return {
      success: true,
      data: {
        location: { lat: idx, lng: idx * 2 },
        formatted_address: `Formatted ${idx}`,
        place_id: `pid-${idx}`,
      },
    };
  };

  try {
    const response = await runWithContext({ apiKey: "test-key" }, () => BatchGeocode.ACTION({ addresses }));
    assert.equal(response.isError, false);
    const parsed = JSON.parse(response.content[0].text);
    assert.equal(parsed.total, 12);
    assert.equal(parsed.succeeded, 11);
    assert.equal(parsed.failed, 1);
    assert.equal(peak <= 5, true, `expected peak concurrency <= 5, got ${peak}`);
    assert.equal(peak > 1, true, "expected concurrent execution across items");
    assert.deepEqual(
      parsed.results.map((r: { address: string }) => r.address),
      addresses
    );
    assert.equal(parsed.results[4].success, false);
    assert.equal(parsed.results[4].error, "geocode boom");
  } finally {
    PlacesSearcher.prototype.geocode = originalGeocode;
  }
});

test("PlacesSearcher.getPlaceDetails fetches photos with bounded concurrency 5, preserving order and skipping failures", async () => {
  // @satisfies REQ-032
  const searcher = new PlacesSearcher("test-key");
  const photoCount = 8;
  let active = 0;
  let peak = 0;

  (searcher as unknown as { newPlacesService: any }).newPlacesService = {
    getPlaceDetails: async () => ({
      name: "Photo Spot",
      formatted_address: "123 Main St",
      google_maps_uri: "https://maps.google.com/?cid=1",
      geometry: { location: { lat: 1, lng: 2 } },
      photos: Array.from({ length: photoCount }, (_, i) => ({
        photo_reference: `places/test/photos/${i}`,
        width: 800,
        height: 600,
        google_maps_uri: `https://maps.google.com/photo/${i}`,
        flag_content_uri: `https://maps.google.com/flag/${i}`,
        author_attributions: [],
      })),
    }),
    getPhotoUri: async (ref: string) => {
      active += 1;
      peak = Math.max(peak, active);
      const idx = Number(ref.split("/").pop());
      await new Promise((resolve) => setTimeout(resolve, (photoCount - idx) % 4));
      active -= 1;
      if (idx === 2 || idx === 5) {
        throw new Error("photo unavailable");
      }
      return `https://cdn.example.com/${idx}.jpg`;
    },
  };

  const result = await searcher.getPlaceDetails("test-place", photoCount);
  assert.equal(result.success, true);
  assert.equal(peak <= 5, true, `expected photo peak concurrency <= 5, got ${peak}`);
  assert.equal(peak > 1, true);
  assert.deepEqual(
    result.data.photos.map((p: { url: string }) => p.url),
    [0, 1, 3, 4, 6, 7].map((i) => `https://cdn.example.com/${i}.jpg`)
  );
});

test("PlacesSearcher.exploreArea keeps outer type loop sequential and bounds inner detail enrichment to 5", async () => {
  // @satisfies REQ-056
  const searcher = new PlacesSearcher("test-key");
  const typeEvents: string[] = [];
  let activeDetails = 0;
  let peakDetails = 0;

  searcher.geocode = async () => ({
    success: true,
    data: {
      location: { lat: 45.07, lng: 7.68 },
      formatted_address: "Torino",
      place_id: "torino-id",
    },
  });

  searcher.searchNearby = async (params) => {
    const type = params.keyword ?? "unknown";
    typeEvents.push(`start:${type}`);
    await new Promise((resolve) => setTimeout(resolve, 2));
    typeEvents.push(`end:${type}`);
    return {
      success: true,
      data: [
        { name: `${type}-0`, place_id: `${type}-id-0`, address: "A", rating: 4.5, total_ratings: 10, open_now: true },
        { name: `${type}-no-id`, place_id: "", address: "Skip", rating: 4.0, total_ratings: 5, open_now: true },
        { name: `${type}-1`, place_id: `${type}-id-1`, address: "B", rating: 4.4, total_ratings: 9, open_now: true },
        { name: `${type}-2`, place_id: `${type}-id-2`, address: "C", rating: 4.3, total_ratings: 8, open_now: true },
        { name: `${type}-3`, place_id: `${type}-id-3`, address: "D", rating: 4.2, total_ratings: 7, open_now: true },
        { name: `${type}-4`, place_id: `${type}-id-4`, address: "E", rating: 4.1, total_ratings: 6, open_now: true },
        { name: `${type}-5`, place_id: `${type}-id-5`, address: "F", rating: 4.0, total_ratings: 5, open_now: true },
      ],
    };
  };

  searcher.getPlaceDetails = async (placeId: string) => {
    activeDetails += 1;
    peakDetails = Math.max(peakDetails, activeDetails);
    await new Promise((resolve) => setTimeout(resolve, 3));
    activeDetails -= 1;
    return {
      success: true,
      data: { phone: `phone-${placeId}`, website: `https://${placeId}.example.com` },
    };
  };

  const result = await searcher.exploreArea({ location: "Torino", types: ["restaurant", "cafe"], topN: 7 });
  assert.equal(result.success, true);
  assert.deepEqual(typeEvents, ["start:restaurant", "end:restaurant", "start:cafe", "end:cafe"]);
  assert.equal(peakDetails <= 5, true, `expected details concurrency <= 5, got ${peakDetails}`);
  assert.equal(peakDetails > 1, true);
  assert.deepEqual(
    result.data.categories[0].top.map((p: { name: string }) => p.name),
    ["restaurant-0", "restaurant-1", "restaurant-2", "restaurant-3", "restaurant-4", "restaurant-5"]
  );
});

test("PlacesSearcher.planRoute pre-validates invalid coordinates synchronously and bounds stop resolution to 5", async () => {
  // @satisfies REQ-054, REQ-061
  const searcher = new PlacesSearcher("test-key");
  let geocodeCalls = 0;

  searcher.geocode = async (address: string) => {
    geocodeCalls += 1;
    return {
      success: true,
      data: {
        location: { lat: 10, lng: 20 },
        formatted_address: `Addr ${address}`,
        place_id: `pid-${address}`,
      },
    };
  };

  // Invalid coordinate in second position must fail synchronously BEFORE resolving first stop
  await assert.rejects(
    () => searcher.planRoute({ stops: ["Valid First Stop", "95.0,10.0"] }),
    /Failed to resolve location: 95\.0,10\.0/
  );
  assert.equal(geocodeCalls, 0, "invalid coordinate stop must abort before any geocode call");

  // Valid stops resolve concurrently with cap 5 and preserve exact stop order
  let active = 0;
  let peak = 0;
  const stops = Array.from({ length: 8 }, (_, i) => `Stop ${i}`);
  searcher.geocode = async (address: string) => {
    active += 1;
    peak = Math.max(peak, active);
    const idx = Number(address.split(" ")[1]);
    await new Promise((resolve) => setTimeout(resolve, (8 - idx) % 4));
    active -= 1;
    return {
      success: true,
      data: {
        location: { lat: idx, lng: idx },
        formatted_address: `Resolved ${idx}`,
        place_id: `pid-${idx}`,
      },
    };
  };
  (searcher as unknown as { routesService: any }).routesService = {
    computeRoutes: async () => ({
      routes: [
        {
          distanceMeters: 7000,
          duration: "420s",
          legs: Array.from({ length: 7 }, () => ({ distanceMeters: 1000, duration: "60s" })),
        },
      ],
    }),
  };

  const route = await searcher.planRoute({ stops, optimize: false });
  assert.equal(route.success, true);
  assert.equal(peak <= 5, true, `expected stop resolution concurrency <= 5, got ${peak}`);
  assert.equal(peak > 1, true);
  assert.deepEqual(
    route.data.stops,
    stops.map((s, i) => `${s} (Resolved ${i})`)
  );
});

test("PlacesSearcher.comparePlaces bounds detail enrichment to 5 while preserving matrix index alignment", async () => {
  // @satisfies REQ-062, REQ-063
  const searcher = new PlacesSearcher("test-key");
  const places = Array.from({ length: 7 }, (_, i) => ({
    name: `Place ${i}`,
    place_id: `pid-${i}`,
    address: `Addr ${i}`,
    location: { lat: i, lng: i },
    rating: 4.5,
    total_ratings: 100 + i,
  }));
  let active = 0;
  let peak = 0;

  searcher.searchText = async () => ({ success: true, data: places });
  searcher.getPlaceDetails = async (placeId: string) => {
    active += 1;
    peak = Math.max(peak, active);
    const idx = Number(placeId.split("-")[1]);
    await new Promise((resolve) => setTimeout(resolve, (7 - idx) % 4));
    active -= 1;
    return {
      success: true,
      data: {
        primary_type: `type-${idx}`,
        phone: `phone-${idx}`,
        website: `https://place-${idx}.example.com`,
        price_level: idx,
      },
    };
  };
  searcher.calculateDistanceMatrix = async () => ({
    success: true,
    data: {
      distances: [places.map((_, i) => ({ value: (i + 1) * 1000, text: `${i + 1}.0 km` }))],
      durations: [places.map((_, i) => ({ value: (i + 1) * 60, text: `${i + 1} mins` }))],
      origin_addresses: ["0,0"],
      destination_addresses: places.map((p) => `${p.location.lat},${p.location.lng}`),
    },
  });

  const compared = await searcher.comparePlaces({
    query: "coffee",
    limit: 7,
    userLocation: { latitude: 0, longitude: 0 },
  });
  assert.equal(compared.success, true);
  assert.equal(peak <= 5, true, `expected comparePlaces concurrency <= 5, got ${peak}`);
  assert.equal(peak > 1, true);
  for (let i = 0; i < 7; i++) {
    assert.equal(compared.data[i].name, `Place ${i}`);
    assert.equal(compared.data[i].phone, `phone-${i}`);
    assert.equal(compared.data[i].distance, `${i + 1}.0 km`);
    assert.equal(compared.data[i].drive_time, `${i + 1} mins`);
  }
});
