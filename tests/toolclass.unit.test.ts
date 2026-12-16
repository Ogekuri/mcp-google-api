/**
 * @fileoverview HDT unit suite for GoogleMapsTools coordinate parsing, timezone timestamp handling,
 * header-based API key authentication, and SDK timeout/retry resilience.
 * @satisfies DES-016, REQ-019, REQ-044, REQ-045, REQ-046, REQ-047, REQ-048, REQ-049, REQ-051, REQ-052, REQ-053, REQ-265, LIM-002
 */
import assert from "node:assert/strict";
import test from "node:test";
import { GoogleMapsTools } from "../src/services/toolclass.js";
import { DEFAULT_REQUEST_TIMEOUT_MS } from "../src/utils/httpResilience.js";

test("GoogleMapsTools.getLocation throws properly closed error message on invalid coordinates", async () => {
  // @satisfies LIM-002
  // Arrange
  const tools = new GoogleMapsTools("test-key");

  // Act & Assert
  await assert.rejects(
    async () => tools.getLocation({ value: "bad", isCoordinates: true }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(
        error.message.includes('(e.g., "25.033,121.564")'),
        `Expected closing parenthesis in coordinate error message, got: ${error.message}`
      );
      return true;
    }
  );
});

test("GoogleMapsTools.getTimezone respects Unix epoch 0 and defaults to Date.now() when undefined", async () => {
  // @satisfies REQ-049
  // Arrange
  const tools = new GoogleMapsTools("test-key");
  const capturedTimestamps: number[] = [];
  (tools as unknown as { client: { timezone: (req: any) => Promise<any> } }).client = {
    timezone: async (req: any) => {
      capturedTimestamps.push(req.params.timestamp);
      return {
        data: {
          status: "OK",
          timeZoneId: "UTC",
          timeZoneName: "Coordinated Universal Time",
          rawOffset: 0,
          dstOffset: 0,
        },
      };
    },
  };

  // Act: explicit epoch 0 must be forwarded as timestamp 0 and produce 1970-01-01T00:00:00.000
  const epochResult = await tools.getTimezone(0, 0, 0);

  // Assert
  assert.equal(capturedTimestamps[0], 0);
  assert.equal(epochResult.localTime, "1970-01-01T00:00:00.000");

  // Act: undefined timestamp falls back to current epoch seconds (stubbed deterministically)
  const originalNow = Date.now;
  Date.now = () => 1_700_000_000_000;
  try {
    const defaultResult = await tools.getTimezone(0, 0, undefined);

    // Assert
    assert.equal(capturedTimestamps[1], 1_700_000_000);
    assert.equal(defaultResult.localTime, "2023-11-14T22:13:20.000");
  } finally {
    Date.now = originalNow;
  }
});

test("GoogleMapsTools.getWeather sends X-Goog-Api-Key header with no key query param across all modes", async () => {
  // @satisfies REQ-044, REQ-045, REQ-046, DES-016
  const originalFetch = globalThis.fetch;
  const captured: Array<{ url: string; headers: HeadersInit | undefined }> = [];

  globalThis.fetch = async (input: any, init?: RequestInit) => {
    captured.push({ url: String(input), headers: init?.headers });
    return new Response(
      JSON.stringify({
        temperature: { degrees: 22 },
        feelsLikeTemperature: { degrees: 21 },
        relativeHumidity: 50,
        wind: {},
        weatherCondition: { description: { text: "Sunny" } },
      }),
      { status: 200 }
    );
  };

  try {
    const tools = new GoogleMapsTools("AIzaSyWeatherKeyHeaderTest12345");
    await tools.getWeather(45.07, 7.68, "current");
    await tools.getWeather(45.07, 7.68, "forecast_daily", 3);
    await tools.getWeather(45.07, 7.68, "forecast_hourly", undefined, 12);

    assert.equal(captured.length, 3);
    for (const req of captured) {
      const parsed = new URL(req.url);
      assert.equal(parsed.searchParams.has("key"), false, `key query param must not be sent: ${req.url}`);
      assert.equal(req.url.includes("AIzaSyWeatherKeyHeaderTest12345"), false);
      const headers = new Headers(req.headers);
      assert.equal(headers.get("X-Goog-Api-Key"), "AIzaSyWeatherKeyHeaderTest12345");
    }
    assert.ok(captured[0].url.includes("currentConditions:lookup"));
    assert.ok(captured[1].url.includes("forecast/days:lookup") && captured[1].url.includes("days=3"));
    assert.ok(captured[2].url.includes("forecast/hours:lookup") && captured[2].url.includes("hours=12"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GoogleMapsTools.getAirQuality sends X-Goog-Api-Key header with no key query param", async () => {
  // @satisfies REQ-047, REQ-048, DES-016
  const originalFetch = globalThis.fetch;
  let capturedUrl = "";
  let capturedHeaders: Headers | null = null;
  let capturedMethod = "";

  globalThis.fetch = async (input: any, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = new Headers(init?.headers);
    capturedMethod = init?.method ?? "";
    return new Response(
      JSON.stringify({
        dateTime: "2026-01-01T00:00:00Z",
        regionCode: "it",
        indexes: [{ aqi: 42, category: "Good", dominantPollutant: "pm25" }],
      }),
      { status: 200 }
    );
  };

  try {
    const tools = new GoogleMapsTools("AIzaSyAirQualityHeaderTest12345");
    const result = await tools.getAirQuality(45.07, 7.68, true, true);

    assert.equal(result.aqi, 42);
    assert.equal(capturedMethod, "POST");
    assert.equal(capturedUrl, "https://airquality.googleapis.com/v1/currentConditions:lookup");
    assert.equal(capturedUrl.includes("key="), false);
    assert.equal(capturedHeaders?.get("X-Goog-Api-Key"), "AIzaSyAirQualityHeaderTest12345");
    assert.equal(capturedHeaders?.get("Content-Type"), "application/json");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GoogleMapsTools.getStaticMap retains key query parameter and retries transient 503", async () => {
  // @satisfies REQ-051, REQ-052, REQ-053, REQ-265
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  let attempts = 0;

  globalThis.fetch = async (input: any) => {
    attempts += 1;
    urls.push(String(input));
    if (attempts === 1) {
      return new Response("busy", { status: 503 });
    }
    return new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { "content-type": "image/png" },
    });
  };

  try {
    const tools = new GoogleMapsTools("AIzaSyStaticMapQueryKeyTest1234");
    (tools as unknown as { retryOptions: unknown }).retryOptions = {
      sleep: async () => undefined,
      random: () => 0,
    };

    const result = await tools.getStaticMap({ center: "Torino", zoom: 12 });
    assert.equal(attempts, 2);
    assert.equal(result.size, 4);
    assert.equal(result.dimensions, "600x400");
    const parsed = new URL(urls[0]);
    assert.equal(parsed.searchParams.get("key"), "AIzaSyStaticMapQueryKeyTest1234");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GoogleMapsTools SDK methods pass explicit timeout and raxConfig retry=0 and retry transient errors", async () => {
  // @satisfies REQ-265
  const tools = new GoogleMapsTools("test-key");
  (tools as unknown as { retryOptions: unknown }).retryOptions = {
    sleep: async () => undefined,
    random: () => 0,
  };

  const capturedConfigs: Array<{ method: string; timeout?: number; raxConfig?: any }> = [];
  let geocodeAttempts = 0;
  let reverseAttempts = 0;
  let timezoneAttempts = 0;
  let elevationAttempts = 0;

  (tools as unknown as { client: any }).client = {
    geocode: async (req: any) => {
      geocodeAttempts += 1;
      capturedConfigs.push({ method: "geocode", timeout: req.timeout, raxConfig: req.raxConfig });
      if (geocodeAttempts === 1) {
        const err = new Error("transient 503") as Error & { response?: { status: number } };
        err.response = { status: 503 };
        throw err;
      }
      return {
        data: {
          status: "OK",
          results: [{ geometry: { location: { lat: 1, lng: 2 } }, formatted_address: "Addr", place_id: "pid" }],
        },
      };
    },
    reverseGeocode: async (req: any) => {
      reverseAttempts += 1;
      capturedConfigs.push({ method: "reverseGeocode", timeout: req.timeout, raxConfig: req.raxConfig });
      if (reverseAttempts === 1) {
        const err = new Error("reset") as Error & { code?: string };
        err.code = "ECONNRESET";
        throw err;
      }
      return {
        data: {
          status: "OK",
          results: [{ formatted_address: "Rev", place_id: "rpid", address_components: [] }],
        },
      };
    },
    timezone: async (req: any) => {
      timezoneAttempts += 1;
      capturedConfigs.push({ method: "timezone", timeout: req.timeout, raxConfig: req.raxConfig });
      if (timezoneAttempts === 1) {
        const err = new Error("rate limit") as Error & { response?: { status: number } };
        err.response = { status: 429 };
        throw err;
      }
      return {
        data: {
          status: "OK",
          timeZoneId: "UTC",
          timeZoneName: "UTC",
          rawOffset: 0,
          dstOffset: 0,
        },
      };
    },
    elevation: async (req: any) => {
      elevationAttempts += 1;
      capturedConfigs.push({ method: "elevation", timeout: req.timeout, raxConfig: req.raxConfig });
      if (elevationAttempts === 1) {
        const err = new Error("timeout") as Error & { code?: string };
        err.code = "ETIMEDOUT";
        throw err;
      }
      return {
        data: {
          status: "OK",
          results: [{ elevation: 240 }],
        },
      };
    },
  };

  const geo = await tools.geocode("Torino");
  const rev = await tools.reverseGeocode(45.07, 7.68);
  const tz = await tools.getTimezone(45.07, 7.68, 0);
  const elev = await tools.getElevation([{ latitude: 45.07, longitude: 7.68 }]);

  assert.equal(geo.place_id, "pid");
  assert.equal(rev.place_id, "rpid");
  assert.equal(tz.timeZoneId, "UTC");
  assert.equal(elev[0].elevation, 240);
  assert.equal(geocodeAttempts, 2);
  assert.equal(reverseAttempts, 2);
  assert.equal(timezoneAttempts, 2);
  assert.equal(elevationAttempts, 2);

  for (const cfg of capturedConfigs) {
    assert.equal(cfg.timeout, DEFAULT_REQUEST_TIMEOUT_MS, `${cfg.method} must set explicit timeout`);
    assert.deepEqual(cfg.raxConfig, { retry: 0, noResponseRetries: 0 }, `${cfg.method} must disable retry-axios`);
  }

  // Non-retryable 403 and HTTP 200 non-OK API status errors must not be retried
  let forbiddenCalls = 0;
  let apiStatusCalls = 0;
  (tools as unknown as { client: any }).client = {
    geocode: async () => {
      forbiddenCalls += 1;
      const err = new Error("Forbidden") as Error & { response?: { status: number } };
      err.response = { status: 403 };
      throw err;
    },
    elevation: async () => {
      apiStatusCalls += 1;
      return { data: { status: "REQUEST_DENIED", results: [] } };
    },
  };

  await assert.rejects(() => tools.geocode("Torino"));
  await assert.rejects(() => tools.getElevation([{ latitude: 1, longitude: 2 }]));
  assert.equal(forbiddenCalls, 1, "HTTP 403 must never be retried");
  assert.equal(apiStatusCalls, 1, "HTTP 200 non-OK status must never be retried");
});
