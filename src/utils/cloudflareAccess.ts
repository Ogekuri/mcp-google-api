/**
 * @file cloudflareAccess.ts
 * @brief Origin-side Cloudflare Access JWT verification and Origin/Host allowlist parsing.
 * @details Implements zero-dependency Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`)
 * verification using Node.js `node:crypto` (`RS256`, `ES256`) and cached JWKS fetches
 * from `https://<team-domain>/cdn-cgi/access/certs` with single-retry key-rotation
 * refresh (DES-035, REQ-267). Also provides strict `--allowed-origins` and
 * `--allowed-hosts` CLI/runtime parsers rejecting wildcard `*` (REQ-268).
 * @satisfies DES-035, REQ-267, REQ-268
 */

import { createPublicKey, verify as cryptoVerify, type JsonWebKey, type KeyObject } from "node:crypto";

/** Default JWKS cache TTL in milliseconds (5 minutes). */
export const DEFAULT_CF_ACCESS_JWKS_CACHE_TTL_MS = 5 * 60 * 1000;

/** Default clock skew tolerance in seconds for `exp` and `nbf` JWT claim checks. */
export const DEFAULT_CF_ACCESS_CLOCK_SKEW_SECONDS = 60;

/** Default HTTP timeout in milliseconds for fetching Cloudflare Access JWKS certificates. */
export const DEFAULT_CF_ACCESS_FETCH_TIMEOUT_MS = 5_000;

/** Supported JWS signature algorithms emitted by Cloudflare Access. */
const SUPPORTED_ALGORITHMS = new Set(["RS256", "ES256"]);

/** Strict DNS hostname pattern (at least two labels, no scheme/port/path). */
const HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

/** Strict base64url segment pattern without padding. */
const BASE64URL_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;

/** @brief Validated Cloudflare Access origin verification settings. */
export interface CloudflareAccessConfig {
  /** Normalized Cloudflare Access team hostname (e.g. `myteam.cloudflareaccess.com`). */
  teamDomain: string;
  /** Cloudflare Access Application Audience (`AUD`) tag. */
  audience: string;
}

/** @brief Decoded JWT payload claims validated by `CloudflareAccessVerifier`. */
export interface CloudflareAccessClaims {
  iss: string;
  aud: string | string[];
  exp: number;
  nbf?: number;
  iat?: number;
  sub?: string;
  email?: string;
  [key: string]: unknown;
}

/** @brief Discriminated outcome returned by `CloudflareAccessVerifier.verify`. */
export type CloudflareAccessVerifyResult =
  | {
      ok: true;
      claims: CloudflareAccessClaims;
      email?: string;
    }
  | {
      ok: false;
      reason: string;
    };

/** @brief Minimal verifier contract accepted by `BaseMcpServer` for dependency injection. */
export interface CloudflareAccessVerifierLike {
  verify(token: string): Promise<CloudflareAccessVerifyResult>;
}

/** @brief Constructor options for `CloudflareAccessVerifier`. */
export interface CloudflareAccessVerifierOptions {
  /** Cloudflare Access team domain (hostname or `https://<hostname>`). */
  teamDomain: string;
  /** Expected Application Audience (`AUD`) tag. */
  audience: string;
  /** Injectable fetch implementation for deterministic unit tests; defaults to `globalThis.fetch`. */
  fetchFn?: typeof fetch;
  /** Injectable clock returning epoch milliseconds; defaults to `Date.now`. */
  now?: () => number;
  /** JWKS cache TTL in milliseconds; defaults to 5 minutes. */
  jwksCacheTtlMs?: number;
  /** Clock skew tolerance in seconds for `exp`/`nbf`; defaults to 60 seconds. */
  clockSkewSeconds?: number;
  /** Timeout in milliseconds for JWKS fetch requests; defaults to 5000 ms. */
  fetchTimeoutMs?: number;
}

/** Internal parsed JWT header fields. */
interface ParsedJwtHeader {
  alg: string;
  kid?: string;
}

/** Internal cached JWKS key entry. */
interface CachedJwksKey {
  kid?: string;
  kty: string;
  keyObject: KeyObject;
}

/** Internal JWKS cache snapshot. */
interface CachedJwks {
  fetchedAt: number;
  keys: CachedJwksKey[];
  byKid: Map<string, CachedJwksKey>;
}

/**
 * @brief Normalizes and validates a Cloudflare Access team domain.
 * @details Accepts either a bare hostname (`myteam.cloudflareaccess.com`) or an
 * `https://` origin (`https://myteam.cloudflareaccess.com/`), strips the `https://`
 * scheme and trailing slash, lowercases the hostname, and rejects non-HTTPS schemes,
 * paths, ports, credentials, or malformed DNS names. Pure; complexity O(n).
 * @param raw {string} Raw team domain value from CLI or configuration.
 * @return {string} Normalized lowercase team domain hostname.
 * @throws {Error} When the value is empty, uses non-HTTPS, or is not a valid hostname.
 * @satisfies DES-035, REQ-267
 */
export function normalizeCloudflareTeamDomain(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("Invalid --cf-access-team-domain: value must not be empty.");
  }

  let candidate = trimmed;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new Error(`Invalid --cf-access-team-domain "${trimmed}": malformed URL.`);
    }
    if (parsed.protocol !== "https:") {
      throw new Error(`Invalid --cf-access-team-domain "${trimmed}": must use https:// or a bare hostname.`);
    }
    if (parsed.username || parsed.password || parsed.port || (parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash) {
      throw new Error(`Invalid --cf-access-team-domain "${trimmed}": expected hostname only without port, path, or query.`);
    }
    candidate = parsed.hostname;
  } else {
    candidate = candidate.replace(/\/+$/, "");
  }

  const normalized = candidate.toLowerCase();
  if (!HOSTNAME_PATTERN.test(normalized)) {
    throw new Error(`Invalid --cf-access-team-domain "${trimmed}": expected a valid hostname (e.g. myteam.cloudflareaccess.com).`);
  }
  return normalized;
}

/**
 * @brief Validates paired `--cf-access-team-domain` and `--cf-access-aud` inputs.
 * @details Returns `undefined` when both are omitted so origin verification stays
 * opt-in. Throws when only one of the pair is supplied or when either value is invalid.
 * Pure; complexity O(n).
 * @param teamDomain {string | undefined} Raw `--cf-access-team-domain` argument.
 * @param audience {string | undefined} Raw `--cf-access-aud` argument.
 * @return {CloudflareAccessConfig | undefined} Validated config pair, or undefined when disabled.
 * @throws {Error} When only one option is provided or validation fails.
 * @satisfies DES-035, REQ-267
 */
export function validateCloudflareAccessConfig(
  teamDomain?: string,
  audience?: string
): CloudflareAccessConfig | undefined {
  const hasTeam = teamDomain !== undefined && teamDomain.trim().length > 0;
  const hasAud = audience !== undefined && audience.trim().length > 0;

  if (!hasTeam && !hasAud) {
    if (teamDomain !== undefined || audience !== undefined) {
      throw new Error("--cf-access-team-domain and --cf-access-aud must be non-empty when specified.");
    }
    return undefined;
  }
  if (!hasTeam || !hasAud) {
    throw new Error("--cf-access-team-domain and --cf-access-aud must be provided together.");
  }

  return {
    teamDomain: normalizeCloudflareTeamDomain(teamDomain as string),
    audience: (audience as string).trim(),
  };
}

/**
 * @brief Parses and validates `--allowed-origins` entries for strict CORS enforcement.
 * @details Accepts a comma-separated string or string array, validates every item as a
 * concrete `http://` or `https://` origin without paths/queries/fragments, deduplicates,
 * and rejects wildcard `*` so `Access-Control-Allow-Origin: *` is never emitted (REQ-268).
 * Pure; complexity O(n).
 * @param raw {string | readonly string[] | undefined} Raw origin allowlist input.
 * @return {string[]} Deduplicated normalized origin list (empty when undefined).
 * @throws {Error} On wildcard `*`, empty list when flag was explicitly passed, or invalid origin URL.
 * @satisfies REQ-268
 */
export function parseAllowedOrigins(raw: string | readonly string[] | undefined): string[] {
  if (raw === undefined) {
    return [];
  }
  const tokens = (typeof raw === "string" ? raw.split(",") : [...raw])
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (tokens.length === 0) {
    throw new Error("Invalid --allowed-origins: provide at least one http:// or https:// origin.");
  }

  const normalized: string[] = [];
  for (const token of tokens) {
    if (token === "*" || token.includes("*")) {
      throw new Error(`Invalid --allowed-origins entry "${token}": wildcard '*' is not permitted.`);
    }
    let parsed: URL;
    try {
      parsed = new URL(token);
    } catch {
      throw new Error(`Invalid --allowed-origins entry "${token}": expected an http:// or https:// origin.`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`Invalid --allowed-origins entry "${token}": only http:// and https:// origins are allowed.`);
    }
    if (parsed.username || parsed.password || (parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash) {
      throw new Error(`Invalid --allowed-origins entry "${token}": origin must not include credentials, path, query, or fragment.`);
    }
    if (!normalized.includes(parsed.origin)) {
      normalized.push(parsed.origin);
    }
  }
  return normalized;
}

/**
 * @brief Parses and validates `--allowed-hosts` entries for HTTP `Host` header allowlisting.
 * @details Accepts a comma-separated string or string array, trims and lowercases each
 * `host` or `host:port` token, deduplicates, and rejects wildcards, schemes, or paths
 * (REQ-268). Pure; complexity O(n).
 * @param raw {string | readonly string[] | undefined} Raw host allowlist input.
 * @return {string[]} Deduplicated lowercase host list (empty when undefined).
 * @throws {Error} On wildcard `*`, empty list when flag was explicitly passed, or malformed host token.
 * @satisfies REQ-268
 */
export function parseAllowedHosts(raw: string | readonly string[] | undefined): string[] {
  if (raw === undefined) {
    return [];
  }
  const tokens = (typeof raw === "string" ? raw.split(",") : [...raw])
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  if (tokens.length === 0) {
    throw new Error("Invalid --allowed-hosts: provide at least one hostname or host:port.");
  }

  const normalized: string[] = [];
  for (const token of tokens) {
    if (token.includes("*") || token.includes("://") || token.includes("/") || /\s/.test(token)) {
      throw new Error(`Invalid --allowed-hosts entry "${token}": expected a hostname or host:port without scheme, path, or wildcard.`);
    }
    let parsed: URL;
    try {
      parsed = new URL(`http://${token}`);
    } catch {
      throw new Error(`Invalid --allowed-hosts entry "${token}": malformed host.`);
    }
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new Error(`Invalid --allowed-hosts entry "${token}": malformed host.`);
    }
    const hostValue = parsed.host.toLowerCase();
    if (!normalized.includes(hostValue)) {
      normalized.push(hostValue);
    }
  }
  return normalized;
}

/**
 * @brief Extracts the trimmed `Cf-Access-Jwt-Assertion` header value from HTTP headers.
 * @details Handles both string and string-array representations, returning undefined when
 * absent or blank. Pure; complexity O(1).
 * @param headers {Record<string, string | string[] | undefined>} Incoming HTTP request headers.
 * @return {string | undefined} Raw compact JWT string, or undefined if absent.
 * @satisfies DES-035, REQ-267
 */
export function extractCloudflareAccessJwt(
  headers: Record<string, string | string[] | undefined>
): string | undefined {
  const raw = headers["cf-access-jwt-assertion"];
  const candidate = Array.isArray(raw) ? raw.find((item) => item.trim().length > 0) : raw;
  if (typeof candidate !== "string") {
    return undefined;
  }
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * @brief Decodes one base64url-encoded JSON object segment from a compact JWT.
 * @param segment {string} Base64url-encoded header or payload segment.
 * @return {Record<string, unknown> | null} Parsed plain object, or null when invalid.
 * @satisfies DES-035
 */
function decodeJwtJsonSegment(segment: string): Record<string, unknown> | null {
  if (!BASE64URL_SEGMENT_PATTERN.test(segment)) {
    return null;
  }
  try {
    const decoded = Buffer.from(segment, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * @brief Verifies a compact JWS signature against a candidate `KeyObject`.
 * @details Supports `RS256` (`RSA-SHA256`) and `ES256` (`SHA256` with IEEE P1363 encoding
 * as mandated by RFC 7515). Pure; complexity O(1) cryptographic verify.
 * @param alg {string} JWS algorithm identifier (`RS256` or `ES256`).
 * @param signingInput {Buffer} ASCII bytes of `<header>.<payload>`.
 * @param signature {Buffer} Raw decoded signature bytes.
 * @param key {CachedJwksKey} Candidate JWK public key object.
 * @return {boolean} True when the signature is cryptographically valid.
 * @satisfies DES-035, REQ-267
 */
function verifySignatureWithKey(
  alg: string,
  signingInput: Buffer,
  signature: Buffer,
  key: CachedJwksKey
): boolean {
  try {
    if (alg === "RS256") {
      if (key.kty !== "RSA") {
        return false;
      }
      return cryptoVerify("RSA-SHA256", signingInput, key.keyObject, signature);
    }
    if (alg === "ES256") {
      if (key.kty !== "EC") {
        return false;
      }
      return cryptoVerify(
        "SHA256",
        signingInput,
        { key: key.keyObject, dsaEncoding: "ieee-p1363" },
        signature
      );
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * @brief Origin-side Cloudflare Access JWT verifier backed by cached JWKS and `node:crypto`.
 * @details Verifies `Cf-Access-Jwt-Assertion` tokens (`RS256` and `ES256`), validates
 * `iss`, `aud`, `exp`, and `nbf` claims with bounded clock skew, caches JWKS from
 * `https://<team-domain>/cdn-cgi/access/certs`, deduplicates concurrent certificate
 * fetches, and performs a single cache-busting refresh when an unseen `kid` appears
 * during Cloudflare Access key rotation (DES-035, REQ-267). Zero external dependencies.
 * @satisfies DES-035, REQ-267
 */
export class CloudflareAccessVerifier implements CloudflareAccessVerifierLike {
  private readonly teamDomain: string;
  private readonly issuer: string;
  private readonly certsUrl: string;
  private readonly audience: string;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly jwksCacheTtlMs: number;
  private readonly clockSkewSeconds: number;
  private readonly fetchTimeoutMs: number;
  private cache: CachedJwks | null = null;
  private inflightFetch: Promise<CachedJwks> | null = null;

  /**
   * @brief Constructs a verifier for one Cloudflare Access team domain and application AUD.
   * @param options {CloudflareAccessVerifierOptions} Team domain, AUD tag, and injectable seams.
   * @throws {Error} When `teamDomain` or `audience` is invalid.
   * @satisfies DES-035, REQ-267
   */
  constructor(options: CloudflareAccessVerifierOptions) {
    this.teamDomain = normalizeCloudflareTeamDomain(options.teamDomain);
    const trimmedAud = options.audience.trim();
    if (trimmedAud.length === 0) {
      throw new Error("Invalid --cf-access-aud: value must not be empty.");
    }
    this.audience = trimmedAud;
    this.issuer = `https://${this.teamDomain}`;
    this.certsUrl = `${this.issuer}/cdn-cgi/access/certs`;
    this.fetchFn = options.fetchFn ?? globalThis.fetch;
    this.now = options.now ?? (() => Date.now());
    this.jwksCacheTtlMs = options.jwksCacheTtlMs ?? DEFAULT_CF_ACCESS_JWKS_CACHE_TTL_MS;
    this.clockSkewSeconds = options.clockSkewSeconds ?? DEFAULT_CF_ACCESS_CLOCK_SKEW_SECONDS;
    this.fetchTimeoutMs = options.fetchTimeoutMs ?? DEFAULT_CF_ACCESS_FETCH_TIMEOUT_MS;
  }

  /**
   * @brief Returns the normalized Cloudflare Access issuer URL (`https://<team-domain>`).
   * @return {string} Expected JWT `iss` claim value.
   * @satisfies DES-035, REQ-267
   */
  getIssuer(): string {
    return this.issuer;
  }

  /**
   * @brief Returns the Cloudflare Access JWKS endpoint URL.
   * @return {string} `https://<team-domain>/cdn-cgi/access/certs`.
   * @satisfies DES-035, REQ-267
   */
  getCertsUrl(): string {
    return this.certsUrl;
  }

  /**
   * @brief Clears the cached JWKS key set.
   * @return {void}
   * @satisfies DES-035
   */
  clearCache(): void {
    this.cache = null;
  }

  /**
   * @brief Fetches and parses the Cloudflare Access JWKS document, honoring TTL caching.
   * @details Shares concurrent in-flight refreshes to prevent thundering-herd requests.
   * Side effects: outbound HTTPS GET to `certsUrl` on cache miss or forced rotation refresh.
   * @param forceRefresh {boolean} True to bypass a fresh cache entry (key rotation retry).
   * @return {Promise<{ jwks: CachedJwks; fromCache: boolean }>} Resolved key set and cache hit flag.
   * @throws {Error} When the HTTP fetch fails or returns an invalid JWKS payload.
   * @satisfies DES-035, REQ-267
   */
  private async getJwks(forceRefresh: boolean): Promise<{ jwks: CachedJwks; fromCache: boolean }> {
    const nowMs = this.now();
    if (!forceRefresh && this.cache !== null && nowMs - this.cache.fetchedAt < this.jwksCacheTtlMs) {
      return { jwks: this.cache, fromCache: true };
    }

    if (!forceRefresh && this.inflightFetch !== null) {
      const jwks = await this.inflightFetch;
      return { jwks, fromCache: false };
    }

    const fetchPromise = this.fetchJwksFromOrigin();
    this.inflightFetch = fetchPromise;
    try {
      const jwks = await fetchPromise;
      this.cache = jwks;
      return { jwks, fromCache: false };
    } finally {
      if (this.inflightFetch === fetchPromise) {
        this.inflightFetch = null;
      }
    }
  }

  /**
   * @brief Executes one HTTP fetch against `certsUrl` and compiles valid JWK public keys.
   * @return {Promise<CachedJwks>} Compiled `KeyObject` index keyed by `kid`.
   * @throws {Error} On network error, non-2xx HTTP status, or malformed JWKS JSON.
   * @satisfies DES-035, REQ-267
   */
  private async fetchJwksFromOrigin(): Promise<CachedJwks> {
    const response = await this.fetchFn(this.certsUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(this.fetchTimeoutMs),
    });
    if (!response.ok) {
      throw new Error(`JWKS fetch failed with HTTP ${response.status}`);
    }
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || !Array.isArray((payload as { keys?: unknown }).keys)) {
      throw new Error("JWKS response missing 'keys' array");
    }

    const keys: CachedJwksKey[] = [];
    const byKid = new Map<string, CachedJwksKey>();
    for (const rawKey of (payload as { keys: unknown[] }).keys) {
      if (!rawKey || typeof rawKey !== "object") {
        continue;
      }
      const jwk = rawKey as JsonWebKey & { kid?: unknown; kty?: unknown };
      if (jwk.kty !== "RSA" && jwk.kty !== "EC") {
        continue;
      }
      try {
        const keyObject = createPublicKey({ key: jwk, format: "jwk" });
        const kid = typeof jwk.kid === "string" && jwk.kid.length > 0 ? jwk.kid : undefined;
        const entry: CachedJwksKey = { kid, kty: jwk.kty, keyObject };
        keys.push(entry);
        if (kid !== undefined) {
          byKid.set(kid, entry);
        }
      } catch {
        // Skip unsupported or malformed individual key entries while keeping valid keys.
      }
    }

    if (keys.length === 0) {
      throw new Error("JWKS response contained no usable RSA/EC public keys");
    }

    return {
      fetchedAt: this.now(),
      keys,
      byKid,
    };
  }

  /**
   * @brief Verifies a compact `Cf-Access-Jwt-Assertion` JWT string.
   * @details Validates compact 3-part syntax, `RS256`/`ES256` algorithm, `iss`, `aud`,
   * `exp`, `nbf`, and cryptographic signature against cached JWKS (retrying once with
   * cache refresh on an unknown `kid`). Never throws; failures return `{ ok: false, reason }`
   * without echoing the raw token. Complexity O(k) in JWKS key count (O(1) with `kid`).
   * @param token {string} Compact JWT from `Cf-Access-Jwt-Assertion`.
   * @return {Promise<CloudflareAccessVerifyResult>} Verified claims/email or failure reason.
   * @satisfies DES-035, REQ-267
   */
  async verify(token: string): Promise<CloudflareAccessVerifyResult> {
    const trimmed = token.trim();
    const parts = trimmed.split(".");
    if (parts.length !== 3 || parts.some((segment) => segment.length === 0)) {
      return { ok: false, reason: "Malformed JWT structure" };
    }
    const [headerSegment, payloadSegment, signatureSegment] = parts;
    if (!BASE64URL_SEGMENT_PATTERN.test(signatureSegment)) {
      return { ok: false, reason: "Malformed JWT signature encoding" };
    }

    const rawHeader = decodeJwtJsonSegment(headerSegment);
    if (!rawHeader || typeof rawHeader.alg !== "string" || !SUPPORTED_ALGORITHMS.has(rawHeader.alg)) {
      return { ok: false, reason: "Unsupported or missing JWT algorithm" };
    }
    const header: ParsedJwtHeader = {
      alg: rawHeader.alg,
      kid: typeof rawHeader.kid === "string" && rawHeader.kid.length > 0 ? rawHeader.kid : undefined,
    };

    const rawPayload = decodeJwtJsonSegment(payloadSegment);
    if (!rawPayload) {
      return { ok: false, reason: "Malformed JWT payload" };
    }

    // Validate issuer (iss).
    if (rawPayload.iss !== this.issuer) {
      return { ok: false, reason: "JWT issuer mismatch" };
    }

    // Validate audience (aud: string or string[]).
    const aud = rawPayload.aud;
    const audMatches =
      (typeof aud === "string" && aud === this.audience) ||
      (Array.isArray(aud) && aud.some((item) => typeof item === "string" && item === this.audience));
    if (!audMatches) {
      return { ok: false, reason: "JWT audience mismatch" };
    }

    // Validate temporal claims (exp mandatory, nbf optional).
    const nowSec = Math.floor(this.now() / 1000);
    if (typeof rawPayload.exp !== "number" || !Number.isFinite(rawPayload.exp)) {
      return { ok: false, reason: "JWT missing valid exp claim" };
    }
    if (nowSec - this.clockSkewSeconds >= rawPayload.exp) {
      return { ok: false, reason: "JWT expired" };
    }
    if (rawPayload.nbf !== undefined) {
      if (typeof rawPayload.nbf !== "number" || !Number.isFinite(rawPayload.nbf)) {
        return { ok: false, reason: "JWT has invalid nbf claim" };
      }
      if (nowSec + this.clockSkewSeconds < rawPayload.nbf) {
        return { ok: false, reason: "JWT not yet valid (nbf)" };
      }
    }

    const signingInput = Buffer.from(`${headerSegment}.${payloadSegment}`, "ascii");
    const signature = Buffer.from(signatureSegment, "base64url");

    // Resolve signing key from JWKS with single cache-busting retry on unknown kid (key rotation).
    let jwksResult: { jwks: CachedJwks; fromCache: boolean };
    try {
      jwksResult = await this.getJwks(false);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      return { ok: false, reason: `Failed to load Cloudflare Access JWKS: ${detail}` };
    }

    let candidates = this.selectCandidateKeys(jwksResult.jwks, header.kid);
    if (candidates.length === 0 && header.kid !== undefined && jwksResult.fromCache) {
      try {
        jwksResult = await this.getJwks(true);
        candidates = this.selectCandidateKeys(jwksResult.jwks, header.kid);
      } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : String(error);
        return { ok: false, reason: `Failed to refresh Cloudflare Access JWKS: ${detail}` };
      }
    }

    if (candidates.length === 0) {
      return { ok: false, reason: "No matching signing key found in Cloudflare Access JWKS" };
    }

    const signatureValid = candidates.some((key) =>
      verifySignatureWithKey(header.alg, signingInput, signature, key)
    );
    if (!signatureValid) {
      return { ok: false, reason: "JWT signature verification failed" };
    }

    const claims = rawPayload as CloudflareAccessClaims;
    const email = typeof claims.email === "string" && claims.email.trim().length > 0 ? claims.email.trim() : undefined;
    return { ok: true, claims, email };
  }

  /**
   * @brief Selects candidate JWKS keys matching the JWT header `kid` (or all keys if `kid` is absent).
   * @param jwks {CachedJwks} Loaded JWKS snapshot.
   * @param kid {string | undefined} Optional JWT header key identifier.
   * @return {CachedJwksKey[]} Candidate public keys for signature verification.
   * @satisfies DES-035
   */
  private selectCandidateKeys(jwks: CachedJwks, kid?: string): CachedJwksKey[] {
    if (kid !== undefined) {
      const match = jwks.byKid.get(kid);
      return match ? [match] : [];
    }
    return jwks.keys;
  }
}
