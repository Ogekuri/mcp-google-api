/**
 * @file httpResilience.ts
 * @brief Bounded timeout and exponential backoff retry helpers for outbound HTTP and SDK requests.
 * @details Provides zero-dependency `fetchWithRetry` and `retryAsync` primitives that enforce
 * per-attempt request timeouts, retry only transient HTTP statuses (429/500/502/503/504) and
 * transient network/timeout errors, honor capped `Retry-After` headers, drain/cancel retried
 * response bodies, and keep all diagnostic logging free of query parameters or API keys (DES-016).
 * @satisfies DES-009, DES-016, REQ-265
 */

import { Logger } from "../index.js";

/**
 * @brief Default per-attempt outbound request timeout in milliseconds.
 * @details Bounded well below the HTTP server's 30-second `requestTimeout` (REQ-265) so retries
 * remain responsive without dangling sockets.
 * @satisfies REQ-265
 */
export const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;

/**
 * @brief Default maximum number of retry attempts after an initial transient failure.
 * @details Total attempts = `1 + DEFAULT_MAX_RETRIES` (3 attempts max).
 * @satisfies REQ-265
 */
export const DEFAULT_MAX_RETRIES = 2;

/**
 * @brief Default initial exponential backoff delay in milliseconds.
 * @satisfies REQ-265
 */
export const DEFAULT_BASE_DELAY_MS = 250;

/**
 * @brief Default upper cap on any retry backoff or `Retry-After` sleep duration in milliseconds.
 * @satisfies REQ-265
 */
export const DEFAULT_MAX_DELAY_MS = 2_000;

/** Transient HTTP status codes eligible for automatic retry. */
const RETRYABLE_HTTP_STATUSES = new Set<number>([429, 500, 502, 503, 504]);

/** Transient Node.js / Axios / Undici network and timeout error codes eligible for retry. */
const RETRYABLE_NETWORK_ERROR_CODES = new Set<string>([
  "ECONNRESET",
  "ETIMEDOUT",
  "ECONNABORTED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "ERR_NETWORK",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
]);

/**
 * @brief Configuration options shared by `retryAsync` and `fetchWithRetry`.
 * @details Supports deterministic testing via injectable `sleep`, `random`, and `now` hooks.
 * @satisfies DES-016, REQ-265
 */
export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  now?: () => number;
  shouldRetryError?: (error: unknown) => boolean;
  label?: string;
}

/**
 * @brief Configuration options for `fetchWithRetry`, extending `RetryOptions` with per-attempt timeout.
 * @satisfies DES-009, DES-016, REQ-265
 */
export interface FetchWithRetryOptions extends RetryOptions {
  timeoutMs?: number;
}

/**
 * @brief Returns a query-stripped URL representation safe for stderr diagnostics (DES-016).
 * @details Strips query strings and fragments so credentials such as Static Maps `key=...` never
 * appear in retry logs. Pure; complexity O(n) in URL length.
 * @param input {string | URL | Request} Fetch target input.
 * @return {string} Origin and pathname only, or `"[url]"` if unparseable.
 * @satisfies DES-016
 */
function sanitizeTargetForLog(input: string | URL | Request): string {
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const parsed = new URL(raw);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "[url]";
  }
}

/**
 * @brief Determines whether an HTTP status code represents a retryable transient condition.
 * @details Retries only `{429, 500, 502, 503, 504}`; never retries 400/401/403/404 or 2xx/3xx.
 * Pure; complexity O(1).
 * @param status {number} HTTP status code.
 * @return {boolean} True when retryable.
 * @satisfies DES-009
 */
export function isRetryableHttpStatus(status: number): boolean {
  return RETRYABLE_HTTP_STATUSES.has(status);
}

/**
 * @brief Parses an HTTP `Retry-After` header value (delta-seconds or HTTP-date) into bounded milliseconds.
 * @details Supports non-negative numeric seconds and RFC 9110 HTTP-date strings, clamped to
 * `[0, maxDelayMs]`. Returns `undefined` when missing or unparseable. Pure; complexity O(1).
 * @param headerValue {string | null | undefined} Raw `Retry-After` header value.
 * @param nowMs {number} Current epoch time in milliseconds.
 * @param maxDelayMs {number} Upper cap in milliseconds.
 * @return {number | undefined} Bounded retry delay in milliseconds, or `undefined`.
 * @satisfies REQ-265
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number,
  maxDelayMs: number
): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (!trimmed) {
    return undefined;
  }

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds)) {
      return Math.min(maxDelayMs, Math.max(0, Math.round(seconds * 1000)));
    }
  }

  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    return Math.min(maxDelayMs, Math.max(0, parsedDateMs - nowMs));
  }

  return undefined;
}

/**
 * @brief Computes bounded exponential backoff delay with jitter, preferring explicit `Retry-After`.
 * @details When `retryAfterMs` is provided, clamps it to `[0, maxDelayMs]`. Otherwise calculates
 * `cap = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt)` and applies bounded jitter in
 * `[0.5 * cap, cap]` using `random()`. Pure; complexity O(1).
 * @param attempt {number} Zero-based failed attempt index.
 * @param baseDelayMs {number} Base delay in milliseconds.
 * @param maxDelayMs {number} Maximum delay cap in milliseconds.
 * @param random {() => number} Random number generator returning `[0, 1)`.
 * @param retryAfterMs {number | undefined} Optional parsed `Retry-After` delay in milliseconds.
 * @return {number} Computed delay in milliseconds.
 * @satisfies REQ-265
 */
function computeBackoffDelayMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  random: () => number,
  retryAfterMs?: number
): number {
  if (retryAfterMs !== undefined) {
    return Math.min(maxDelayMs, Math.max(0, Math.round(retryAfterMs)));
  }
  const exponential = Math.min(maxDelayMs, Math.max(0, baseDelayMs) * 2 ** attempt);
  const sample = Math.min(1, Math.max(0, random()));
  return Math.min(maxDelayMs, Math.round(exponential * (0.5 + 0.5 * sample)));
}

/**
 * @brief Sleeps for `ms` milliseconds while respecting an optional `AbortSignal`.
 * @details Cleans up abort listeners and timers on settlement so aborted callers never leak handles.
 * Complexity O(1).
 * @param ms {number} Duration to sleep in milliseconds.
 * @param signal {AbortSignal | undefined} Optional caller cancellation signal.
 * @return {Promise<void>} Resolves after `ms` milliseconds or rejects immediately if aborted.
 * @throws {unknown} Rejects with the abort reason when `signal` is aborted.
 */
function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("The operation was aborted.", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * @brief Extracts a structured network/system error code from an error or its `cause`.
 * @details Pure; complexity O(1).
 * @param error {unknown} Thrown error object.
 * @return {string | undefined} Uppercase error code if present.
 */
function extractErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const candidate = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof candidate.code === "string" && candidate.code.length > 0) {
    return candidate.code;
  }
  if (typeof candidate.cause?.code === "string" && candidate.cause.code.length > 0) {
    return candidate.cause.code;
  }
  return undefined;
}

/**
 * @brief Extracts an HTTP response status code from Axios-like or structured errors.
 * @details Pure; complexity O(1).
 * @param error {unknown} Thrown error object.
 * @return {number | undefined} HTTP status code if present.
 */
function extractHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const candidate = error as { response?: { status?: unknown }; status?: unknown };
  if (typeof candidate.response?.status === "number") {
    return candidate.response.status;
  }
  if (typeof candidate.status === "number") {
    return candidate.status;
  }
  return undefined;
}

/**
 * @brief Extracts a `Retry-After` header value from an Axios-like error response if present.
 * @details Pure; complexity O(1).
 * @param error {unknown} Thrown error object.
 * @return {string | undefined} Raw `Retry-After` header string if present.
 */
function extractRetryAfterHeader(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const headers = (error as { response?: { headers?: unknown } }).response?.headers;
  if (!headers || typeof headers !== "object") {
    return undefined;
  }
  if ("get" in headers && typeof (headers as { get?: unknown }).get === "function") {
    const val = (headers as { get: (name: string) => string | null }).get("retry-after");
    return typeof val === "string" ? val : undefined;
  }
  const record = headers as Record<string, unknown>;
  const raw = record["retry-after"] ?? record["Retry-After"];
  if (typeof raw === "string") {
    return raw;
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    return raw[0];
  }
  return undefined;
}

/**
 * @brief Classifies whether an error thrown by `fetch` or an HTTP/Axios SDK call is transient and retryable.
 * @details Never retries caller-initiated aborts, non-429 4xx HTTP errors (`400/401/403/404`), or
 * HTTP 200 application errors. Retries HTTP `{429, 500, 502, 503, 504}`, `TimeoutError`,
 * transient network error codes (`ECONNRESET`, `ETIMEDOUT`, `ECONNABORTED`, `ENOTFOUND`,
 * `EAI_AGAIN`, `EPIPE`, `ERR_NETWORK`, Undici socket/timeout codes), and native fetch `TypeError`
 * network failures. Pure; complexity O(1).
 * @param error {unknown} Caught error to classify.
 * @param callerSignal {AbortSignal | undefined} Optional caller cancellation signal.
 * @return {boolean} True when the failure is transient and safe to retry.
 * @satisfies DES-009, REQ-265
 */
export function isRetryableError(error: unknown, callerSignal?: AbortSignal): boolean {
  if (callerSignal?.aborted) {
    return false;
  }

  const status = extractHttpStatus(error);
  if (status !== undefined) {
    return isRetryableHttpStatus(status);
  }

  if (error instanceof DOMException) {
    if (error.name === "TimeoutError") {
      return true;
    }
    if (error.name === "AbortError") {
      return false;
    }
  }

  if (error && typeof error === "object") {
    const name = (error as { name?: unknown }).name;
    if (name === "TimeoutError") {
      return true;
    }
    if (name === "AbortError") {
      return false;
    }
  }

  const code = extractErrorCode(error);
  if (code !== undefined && RETRYABLE_NETWORK_ERROR_CODES.has(code)) {
    return true;
  }

  if (error instanceof Error) {
    const lowerMessage = error.message.toLowerCase();
    if (lowerMessage.includes("timeout") && lowerMessage.includes("exceeded")) {
      return true;
    }
    if (error instanceof TypeError && (lowerMessage.includes("fetch") || lowerMessage.includes("network"))) {
      return true;
    }
  }

  return false;
}

/**
 * @brief Builds a per-attempt `AbortSignal` combining a timeout with an optional caller signal.
 * @details Uses `AbortSignal.timeout(timeoutMs)` and `AbortSignal.any([callerSignal, timeoutSignal])`
 * when a caller signal is provided. Complexity O(1).
 * @param timeoutMs {number} Per-attempt timeout in milliseconds.
 * @param callerSignal {AbortSignal | undefined} Optional caller cancellation signal.
 * @return {AbortSignal} Active abort signal for the fetch attempt.
 */
function buildAttemptSignal(timeoutMs: number, callerSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (callerSignal) {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  return timeoutSignal;
}

/**
 * @brief Executes a native `globalThis.fetch` request with per-attempt timeout and bounded exponential backoff retry.
 * @details Preserves dynamic `globalThis.fetch` lookup (DES-009) so test stubs intercept outbound
 * requests transparently. Retries only transient HTTP statuses `{429, 500, 502, 503, 504}` (draining
 * or cancelling `response.body` before retrying) and transient network/timeout errors. Honors capped
 * `Retry-After` headers (seconds or HTTP-date) and strips query strings from diagnostic logs (DES-016).
 * Complexity: O(maxRetries) attempts. Side effects: performs outbound HTTP requests.
 * @param input {string | URL | Request} Target URL or Request object.
 * @param init {RequestInit | undefined} Optional standard fetch init parameters.
 * @param options {FetchWithRetryOptions | undefined} Optional timeout, retry, and test-injection settings.
 * @return {Promise<Response>} Final HTTP `Response` (either non-retryable or final retry attempt).
 * @throws {unknown} Throws the last network/timeout/abort error when retries are exhausted or non-retryable.
 * @satisfies DES-009, DES-016, REQ-265
 */
export async function fetchWithRetry(
  input: string | URL | Request,
  init?: RequestInit,
  options: FetchWithRetryOptions = {}
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const maxRetries = Math.max(0, Math.floor(options.maxRetries ?? DEFAULT_MAX_RETRIES));
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const callerSignal = options.signal ?? init?.signal ?? undefined;
  const shouldRetryError = options.shouldRetryError ?? ((err: unknown) => isRetryableError(err, callerSignal));
  const safeTarget = options.label ?? sanitizeTargetForLog(input);

  for (let attempt = 0; ; attempt += 1) {
    const attemptSignal = buildAttemptSignal(timeoutMs, callerSignal);
    const attemptInit: RequestInit = {
      ...init,
      signal: attemptSignal,
    };

    try {
      const response = await globalThis.fetch(input, attemptInit);
      if (!isRetryableHttpStatus(response.status) || attempt >= maxRetries) {
        return response;
      }

      const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"), now(), maxDelayMs);
      const delayMs = computeBackoffDelayMs(attempt, baseDelayMs, maxDelayMs, random, retryAfterMs);

      await response.body?.cancel().catch(() => undefined);
      Logger.debug(
        `[httpResilience] Retrying ${safeTarget} after HTTP ${response.status} (attempt ${attempt + 1}/${maxRetries}, delay ${delayMs}ms)`
      );
      await sleep(delayMs, callerSignal);
    } catch (error) {
      if (attempt >= maxRetries || !shouldRetryError(error)) {
        throw error;
      }
      const delayMs = computeBackoffDelayMs(attempt, baseDelayMs, maxDelayMs, random);
      const code = extractErrorCode(error) ?? (error instanceof Error ? error.name : "error");
      Logger.debug(
        `[httpResilience] Retrying ${safeTarget} after ${code} (attempt ${attempt + 1}/${maxRetries}, delay ${delayMs}ms)`
      );
      await sleep(delayMs, callerSignal);
    }
  }
}

/**
 * @brief Executes an async operation with bounded exponential backoff retry on transient failures.
 * @details Intended for Google Maps SDK calls (`@googlemaps/google-maps-services-js`) where Axios
 * errors surface transient HTTP `{429, 500, 502, 503, 504}` statuses or transient network/timeout
 * error codes (`ECONNRESET`, `ETIMEDOUT`, `ECONNABORTED`, `ENOTFOUND`, `EAI_AGAIN`, `EPIPE`,
 * `ERR_NETWORK`). Never retries non-429 4xx errors or HTTP 200 application status errors.
 * Complexity: O(maxRetries) attempts. Side effects: invokes `fn` up to `1 + maxRetries` times.
 * @param fn {(attempt: number) => Promise<T>} Async operation to execute.
 * @param options {RetryOptions | undefined} Optional retry bounds, cancellation signal, and test hooks.
 * @return {Promise<T>} Resolved result from `fn`.
 * @throws {unknown} Re-throws the last error when non-retryable or when retry attempts are exhausted.
 * @satisfies DES-016, REQ-265
 */
export async function retryAsync<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxRetries = Math.max(0, Math.floor(options.maxRetries ?? DEFAULT_MAX_RETRIES));
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const callerSignal = options.signal;
  const shouldRetryError = options.shouldRetryError ?? ((err: unknown) => isRetryableError(err, callerSignal));
  const label = options.label ?? "async-operation";

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= maxRetries || !shouldRetryError(error)) {
        throw error;
      }
      const retryAfterMs = parseRetryAfterMs(extractRetryAfterHeader(error), now(), maxDelayMs);
      const delayMs = computeBackoffDelayMs(attempt, baseDelayMs, maxDelayMs, random, retryAfterMs);
      const status = extractHttpStatus(error);
      const reason =
        status !== undefined
          ? `HTTP ${status}`
          : (extractErrorCode(error) ?? (error instanceof Error ? error.name : "error"));
      Logger.debug(
        `[httpResilience] Retrying ${label} after ${reason} (attempt ${attempt + 1}/${maxRetries}, delay ${delayMs}ms)`
      );
      await sleep(delayMs, callerSignal);
    }
  }
}
