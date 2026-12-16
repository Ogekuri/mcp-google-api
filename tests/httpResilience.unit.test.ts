/**
 * @fileoverview HDT unit suite for `fetchWithRetry` and `retryAsync` timeout, backoff, and secret-safe retry contracts.
 * @satisfies DES-009, DES-016, REQ-265
 */
import assert from "node:assert/strict";
import test from "node:test";
import { Logger } from "../src/index.js";
import {
  fetchWithRetry,
  isRetryableError,
  isRetryableHttpStatus,
  parseRetryAfterMs,
  retryAsync,
} from "../src/utils/httpResilience.js";

test("isRetryableHttpStatus retries only 429 and 500/502/503/504", () => {
  // @satisfies DES-009
  for (const status of [429, 500, 502, 503, 504]) {
    assert.equal(isRetryableHttpStatus(status), true, `expected ${status} to be retryable`);
  }
  for (const status of [200, 204, 301, 400, 401, 403, 404, 422]) {
    assert.equal(isRetryableHttpStatus(status), false, `expected ${status} not to be retryable`);
  }
});

test("parseRetryAfterMs parses delta-seconds and HTTP-date with upper-bound capping", () => {
  // @satisfies REQ-265
  const nowMs = Date.UTC(2026, 0, 1, 0, 0, 0);
  assert.equal(parseRetryAfterMs("1", nowMs, 2000), 1000);
  assert.equal(parseRetryAfterMs("10", nowMs, 2000), 2000);
  assert.equal(parseRetryAfterMs("Thu, 01 Jan 2026 00:00:01 GMT", nowMs, 2000), 1000);
  assert.equal(parseRetryAfterMs("Thu, 01 Jan 2026 00:05:00 GMT", nowMs, 2000), 2000);
  assert.equal(parseRetryAfterMs("Thu, 01 Jan 2025 00:00:00 GMT", nowMs, 2000), 0);
  assert.equal(parseRetryAfterMs("invalid-value", nowMs, 2000), undefined);
  assert.equal(parseRetryAfterMs(null, nowMs, 2000), undefined);
});

test("fetchWithRetry retries transient HTTP statuses, cancels retried bodies, and succeeds", async () => {
  // @satisfies DES-009, REQ-265
  const originalFetch = globalThis.fetch;
  const delays: number[] = [];
  let cancelCount = 0;
  let attempts = 0;

  const transientStatuses = [429, 503];
  globalThis.fetch = async () => {
    const status = transientStatuses[attempts];
    attempts += 1;
    if (status !== undefined) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("transient"));
        },
        cancel() {
          cancelCount += 1;
        },
      });
      return new Response(body, { status });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    const response = await fetchWithRetry(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      { method: "POST" },
      {
        maxRetries: 2,
        baseDelayMs: 200,
        maxDelayMs: 2000,
        random: () => 1,
        sleep: async (ms) => {
          delays.push(ms);
        },
      }
    );

    assert.equal(response.status, 200);
    assert.equal(attempts, 3);
    assert.equal(cancelCount, 2, "retried response bodies must be cancelled before next attempt");
    assert.deepEqual(delays, [200, 400]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchWithRetry retries 500, 502, and 504 statuses and does not retry 400/401/403/404", async () => {
  // @satisfies DES-009, REQ-265
  const originalFetch = globalThis.fetch;

  try {
    for (const status of [500, 502, 504]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        if (calls === 1) {
          return new Response("fail", { status });
        }
        return new Response("ok", { status: 200 });
      };
      const res = await fetchWithRetry("https://example.com/api", undefined, {
        maxRetries: 1,
        sleep: async () => undefined,
        random: () => 0,
      });
      assert.equal(res.status, 200);
      assert.equal(calls, 2, `expected retry on HTTP ${status}`);
    }

    for (const status of [400, 401, 403, 404]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        return new Response("client error", { status });
      };
      const res = await fetchWithRetry("https://example.com/api", undefined, {
        maxRetries: 2,
        sleep: async () => undefined,
        random: () => 0,
      });
      assert.equal(res.status, status);
      assert.equal(calls, 1, `HTTP ${status} must never be retried`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchWithRetry honors Retry-After header in seconds and HTTP-date formats", async () => {
  // @satisfies REQ-265
  const originalFetch = globalThis.fetch;
  const delays: number[] = [];
  const fixedNow = Date.UTC(2026, 0, 1, 12, 0, 0);
  let call = 0;

  globalThis.fetch = async () => {
    call += 1;
    if (call === 1) {
      return new Response("rate limited", { status: 429, headers: { "Retry-After": "1" } });
    }
    if (call === 2) {
      return new Response("rate limited", {
        status: 429,
        headers: { "Retry-After": "Thu, 01 Jan 2026 12:00:05 GMT" },
      });
    }
    return new Response("ok", { status: 200 });
  };

  try {
    const res = await fetchWithRetry("https://example.com/api", undefined, {
      maxRetries: 2,
      maxDelayMs: 2000,
      now: () => fixedNow,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(delays, [1000, 2000]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchWithRetry enforces per-attempt timeout and respects caller abort signal", async () => {
  // @satisfies DES-009, REQ-265
  const originalFetch = globalThis.fetch;
  let attempts = 0;

  globalThis.fetch = async (_url, init) => {
    attempts += 1;
    return await new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      signal?.addEventListener("abort", () => {
        reject(signal.reason);
      });
    });
  };

  try {
    await assert.rejects(
      () =>
        fetchWithRetry("https://example.com/slow", undefined, {
          timeoutMs: 15,
          maxRetries: 1,
          sleep: async () => undefined,
        }),
      (error: unknown) => {
        assert.ok(error instanceof Error || error instanceof DOMException);
        assert.equal((error as { name?: string }).name, "TimeoutError");
        return true;
      }
    );
    assert.equal(attempts, 2, "timeout error should be retried up to maxRetries");

    // Caller abort must not retry
    attempts = 0;
    const callerController = new AbortController();
    callerController.abort(new DOMException("caller cancelled", "AbortError"));
    await assert.rejects(() =>
      fetchWithRetry(
        "https://example.com/aborted",
        { signal: callerController.signal },
        {
          timeoutMs: 5000,
          maxRetries: 2,
          sleep: async () => undefined,
        }
      )
    );
    assert.equal(attempts, 1, "caller-aborted request must not retry");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchWithRetry strips query strings and API keys from retry diagnostics", async () => {
  // @satisfies DES-016
  const originalFetch = globalThis.fetch;
  const capturedLogs: string[] = [];
  const previousLevel = Logger.getLevel();
  let calls = 0;

  Logger.configure({
    level: "debug",
    stderr: {
      write(chunk: string) {
        capturedLogs.push(chunk);
      },
    },
  });

  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response("unavailable", { status: 503 });
    }
    return new Response("ok", { status: 200 });
  };

  try {
    await fetchWithRetry(
      "https://maps.googleapis.com/maps/api/staticmap?key=AIzaSySuperSecretKeyValue123456&size=600x400",
      undefined,
      {
        maxRetries: 1,
        sleep: async () => undefined,
      }
    );

    const combined = capturedLogs.join("");
    assert.equal(combined.includes("AIzaSySuperSecretKeyValue123456"), false);
    assert.equal(combined.includes("key="), false);
    assert.equal(combined.includes("https://maps.googleapis.com/maps/api/staticmap"), true);
  } finally {
    globalThis.fetch = originalFetch;
    Logger.configure({ level: previousLevel, stderr: process.stderr });
  }
});

test("retryAsync retries transient Axios HTTP and network errors but never non-429 4xx or API status errors", async () => {
  // @satisfies REQ-265
  // Transient Axios 503 -> retried
  const delays: number[] = [];
  let attempts = 0;
  const result = await retryAsync(
    async () => {
      attempts += 1;
      if (attempts === 1) {
        const err = new Error("Service Unavailable") as Error & { response?: { status: number } };
        err.response = { status: 503 };
        throw err;
      }
      if (attempts === 2) {
        const err = new Error("socket reset") as Error & { code?: string };
        err.code = "ECONNRESET";
        throw err;
      }
      return "ok";
    },
    {
      maxRetries: 2,
      baseDelayMs: 100,
      maxDelayMs: 2000,
      random: () => 0,
      sleep: async (ms) => {
        delays.push(ms);
      },
    }
  );
  assert.equal(result, "ok");
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [50, 100]);

  // All transient network codes classified retryable
  for (const code of ["ECONNRESET", "ETIMEDOUT", "ECONNABORTED", "ENOTFOUND", "EAI_AGAIN", "EPIPE", "ERR_NETWORK"]) {
    const err = new Error(`net ${code}`) as Error & { code: string };
    err.code = code;
    assert.equal(isRetryableError(err), true, `expected ${code} to be retryable`);
  }

  // Non-429 4xx -> not retried
  for (const status of [400, 401, 403, 404]) {
    let tries = 0;
    await assert.rejects(() =>
      retryAsync(
        async () => {
          tries += 1;
          const err = new Error(`HTTP ${status}`) as Error & { response?: { status: number } };
          err.response = { status };
          throw err;
        },
        { maxRetries: 2, sleep: async () => undefined }
      )
    );
    assert.equal(tries, 1, `Axios HTTP ${status} must not retry`);
  }

  // HTTP 200 application / API status error -> not retried
  let appTries = 0;
  await assert.rejects(() =>
    retryAsync(
      async () => {
        appTries += 1;
        throw new Error("Timezone API returned status: ZERO_RESULTS");
      },
      { maxRetries: 2, sleep: async () => undefined }
    )
  );
  assert.equal(appTries, 1, "HTTP 200 API status errors must never retry");
});
