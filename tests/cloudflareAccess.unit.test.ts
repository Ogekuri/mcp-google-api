/**
 * @fileoverview HDT unit suite for origin-side Cloudflare Access JWT verification, JWKS caching/rotation, Origin/Host allowlisting, and strict CORS.
 * @satisfies DES-035, REQ-261, REQ-262, REQ-266, REQ-267, REQ-268, TST-046
 */

import assert from "node:assert/strict";
import { generateKeyPairSync, sign as cryptoSign, type JsonWebKey, type KeyObject } from "node:crypto";
import http from "node:http";
import test from "node:test";
import {
  CloudflareAccessVerifier,
  normalizeCloudflareTeamDomain,
  parseAllowedHosts,
  parseAllowedOrigins,
  validateCloudflareAccessConfig,
} from "../src/utils/cloudflareAccess.js";
import { BaseMcpServer } from "../src/core/BaseMcpServer.js";
import { Logger } from "../src/utils/logger.js";

/**
 * @brief Builds a signed compact JWT using ephemeral test keys (`RS256` or `ES256`).
 * @param header {Record<string, unknown>} JWT header object.
 * @param payload {Record<string, unknown>} JWT claims object.
 * @param privateKey {KeyObject} Ephemeral private key matching `header.alg`.
 * @return {string} Compact `<header>.<payload>.<signature>` JWT string.
 */
function signTestJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: KeyObject
): string {
  const headerB64 = Buffer.from(JSON.stringify(header), "utf8").toString("base64url");
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "ascii");

  const sig =
    header.alg === "ES256"
      ? cryptoSign("SHA256", signingInput, { key: privateKey, dsaEncoding: "ieee-p1363" })
      : cryptoSign("RSA-SHA256", signingInput, privateKey);

  return `${headerB64}.${payloadB64}.${sig.toString("base64url")}`;
}

/**
 * @brief Sends a raw HTTP request with explicit `Host` and custom headers to loopback.
 */
function sendHttpRequest(options: {
  port: number;
  path: string;
  method: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const bodyText = options.body ?? "";
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (bodyText.length > 0 && headers["Content-Length"] === undefined && headers["content-length"] === undefined) {
      headers["Content-Length"] = String(Buffer.byteLength(bodyText));
    }
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: options.port,
        path: options.path,
        method: options.method,
        headers,
      },
      (res) => {
        let data = "";
        res.on("data", (chunk: Buffer) => {
          data += chunk.toString("utf8");
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: data }));
      }
    );
    req.on("error", reject);
    if (bodyText.length > 0) {
      req.write(bodyText);
    }
    req.end();
  });
}

const INITIALIZE_BODY = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "cf-test-client", version: "1.0.0" },
  },
});

// --------------- Level 0: Atomic Config & Parser Tests ---------------

test("normalizeCloudflareTeamDomain and validateCloudflareAccessConfig enforce strict domain and pairing rules", () => {
  // @satisfies DES-035, REQ-267, TST-046
  assert.equal(normalizeCloudflareTeamDomain("MyTeam.cloudflareaccess.com"), "myteam.cloudflareaccess.com");
  assert.equal(normalizeCloudflareTeamDomain("https://myteam.cloudflareaccess.com/"), "myteam.cloudflareaccess.com");

  assert.throws(() => normalizeCloudflareTeamDomain(""), /must not be empty/);
  assert.throws(() => normalizeCloudflareTeamDomain("http://myteam.cloudflareaccess.com"), /must use https:\/\//);
  assert.throws(() => normalizeCloudflareTeamDomain("https://myteam.cloudflareaccess.com/path"), /hostname only/);
  assert.throws(() => normalizeCloudflareTeamDomain("localhost"), /valid hostname/);

  assert.equal(validateCloudflareAccessConfig(undefined, undefined), undefined);
  assert.throws(() => validateCloudflareAccessConfig("myteam.cloudflareaccess.com", undefined), /provided together/);
  assert.throws(() => validateCloudflareAccessConfig(undefined, "aud-tag-123"), /provided together/);
  assert.deepEqual(validateCloudflareAccessConfig("https://myteam.cloudflareaccess.com", " aud-tag-123 "), {
    teamDomain: "myteam.cloudflareaccess.com",
    audience: "aud-tag-123",
  });
});

test("parseAllowedOrigins and parseAllowedHosts normalize valid entries and reject wildcards or malformed inputs", () => {
  // @satisfies REQ-268, TST-046
  assert.deepEqual(parseAllowedOrigins(undefined), []);
  assert.deepEqual(
    parseAllowedOrigins("https://App.Example.com/, http://localhost:5173, https://app.example.com"),
    ["https://app.example.com", "http://localhost:5173"]
  );
  assert.throws(() => parseAllowedOrigins("*"), /wildcard/i);
  assert.throws(() => parseAllowedOrigins("https://*.example.com"), /wildcard/i);
  assert.throws(() => parseAllowedOrigins("https://app.example.com/path"), /path/);
  assert.throws(() => parseAllowedOrigins("ftp://app.example.com"), /http:\/\/ and https:\/\//);
  assert.throws(() => parseAllowedOrigins("  "), /at least one/);

  assert.deepEqual(parseAllowedHosts(undefined), []);
  assert.deepEqual(parseAllowedHosts("Maps.Example.com, 127.0.0.1:3000, maps.example.com"), [
    "maps.example.com",
    "127.0.0.1:3000",
  ]);
  assert.throws(() => parseAllowedHosts("*"), /wildcard/i);
  assert.throws(() => parseAllowedHosts("https://maps.example.com"), /without scheme/);
  assert.throws(() => parseAllowedHosts("maps.example.com/mcp"), /without scheme/);
  assert.throws(() => parseAllowedHosts(""), /at least one/);
});

// --------------- Level 0: CloudflareAccessVerifier Crypto & JWKS Tests ---------------

test("CloudflareAccessVerifier verifies RS256 and ES256 JWTs, caches JWKS, and refreshes once on key rotation", async () => {
  // @satisfies DES-035, REQ-267, TST-046
  const rsa1 = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ec1 = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const rsaRotated = generateKeyPairSync("rsa", { modulusLength: 2048 });

  const jwkRsa1: JsonWebKey & { kid: string } = { ...rsa1.publicKey.export({ format: "jwk" }), kid: "rsa-k1" };
  const jwkEc1: JsonWebKey & { kid: string } = { ...ec1.publicKey.export({ format: "jwk" }), kid: "ec-k1" };
  const jwkRsa2: JsonWebKey & { kid: string } = { ...rsaRotated.publicKey.export({ format: "jwk" }), kid: "rsa-k2" };

  let currentKeys: Array<JsonWebKey & { kid: string }> = [jwkRsa1, jwkEc1];
  let fetchCalls = 0;
  let nowMs = 1_750_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);

  const mockFetch: typeof fetch = async (input) => {
    fetchCalls += 1;
    assert.equal(String(input), "https://myteam.cloudflareaccess.com/cdn-cgi/access/certs");
    return new Response(JSON.stringify({ keys: currentKeys }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const verifier = new CloudflareAccessVerifier({
    teamDomain: "myteam.cloudflareaccess.com",
    audience: "test-aud-tag",
    fetchFn: mockFetch,
    now: () => nowMs,
    jwksCacheTtlMs: 300_000,
    clockSkewSeconds: 30,
  });

  // 1. Valid RS256 token with array audience -> fetches JWKS once.
  const rsaToken = signTestJwt(
    { alg: "RS256", typ: "JWT", kid: "rsa-k1" },
    {
      iss: "https://myteam.cloudflareaccess.com",
      aud: ["other-aud", "test-aud-tag"],
      exp: nowSec + 600,
      nbf: nowSec - 10,
      email: "alice@example.com",
    },
    rsa1.privateKey
  );
  const rsaRes = await verifier.verify(rsaToken);
  assert.equal(rsaRes.ok, true);
  if (rsaRes.ok) {
    assert.equal(rsaRes.email, "alice@example.com");
  }
  assert.equal(fetchCalls, 1);

  // 2. Valid ES256 token with string audience -> served from JWKS cache (no extra fetch).
  const ecToken = signTestJwt(
    { alg: "ES256", typ: "JWT", kid: "ec-k1" },
    {
      iss: "https://myteam.cloudflareaccess.com",
      aud: "test-aud-tag",
      exp: nowSec + 600,
      email: "bob@example.com",
    },
    ec1.privateKey
  );
  const ecRes = await verifier.verify(ecToken);
  assert.equal(ecRes.ok, true);
  if (ecRes.ok) {
    assert.equal(ecRes.email, "bob@example.com");
  }
  assert.equal(fetchCalls, 1, "JWKS must be served from cache within TTL");

  // 3. Key rotation: server rotates to rsa-k2; unknown kid triggers one forced JWKS refresh and succeeds.
  currentKeys = [jwkRsa1, jwkEc1, jwkRsa2];
  const rotatedToken = signTestJwt(
    { alg: "RS256", typ: "JWT", kid: "rsa-k2" },
    {
      iss: "https://myteam.cloudflareaccess.com",
      aud: ["test-aud-tag"],
      exp: nowSec + 600,
      email: "carol@example.com",
    },
    rsaRotated.privateKey
  );
  const rotatedRes = await verifier.verify(rotatedToken);
  assert.equal(rotatedRes.ok, true);
  assert.equal(fetchCalls, 2, "unknown kid must trigger a single cache-busting JWKS refresh");

  // 4. Reject invalid claims and tampered signatures.
  const expiredToken = signTestJwt(
    { alg: "RS256", kid: "rsa-k1" },
    { iss: "https://myteam.cloudflareaccess.com", aud: "test-aud-tag", exp: nowSec - 120 },
    rsa1.privateKey
  );
  assert.equal((await verifier.verify(expiredToken)).ok, false);

  const notYetValidToken = signTestJwt(
    { alg: "RS256", kid: "rsa-k1" },
    { iss: "https://myteam.cloudflareaccess.com", aud: "test-aud-tag", exp: nowSec + 600, nbf: nowSec + 120 },
    rsa1.privateKey
  );
  assert.equal((await verifier.verify(notYetValidToken)).ok, false);

  const wrongIssToken = signTestJwt(
    { alg: "RS256", kid: "rsa-k1" },
    { iss: "https://evil.cloudflareaccess.com", aud: "test-aud-tag", exp: nowSec + 600 },
    rsa1.privateKey
  );
  assert.equal((await verifier.verify(wrongIssToken)).ok, false);

  const wrongAudToken = signTestJwt(
    { alg: "RS256", kid: "rsa-k1" },
    { iss: "https://myteam.cloudflareaccess.com", aud: "wrong-aud", exp: nowSec + 600 },
    rsa1.privateKey
  );
  assert.equal((await verifier.verify(wrongAudToken)).ok, false);

  const algNoneToken = `${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${Buffer.from(
    JSON.stringify({ iss: "https://myteam.cloudflareaccess.com", aud: "test-aud-tag", exp: nowSec + 600 })
  ).toString("base64url")}.sig`;
  assert.equal((await verifier.verify(algNoneToken)).ok, false);

  const tamperedToken = `${rsaToken.slice(0, -4)}AAAA`;
  assert.equal((await verifier.verify(tamperedToken)).ok, false);

  // 5. After TTL expiry, JWKS refreshes again.
  nowMs += 301_000;
  const afterTtlToken = signTestJwt(
    { alg: "RS256", kid: "rsa-k2" },
    { iss: "https://myteam.cloudflareaccess.com", aud: "test-aud-tag", exp: Math.floor(nowMs / 1000) + 600 },
    rsaRotated.privateKey
  );
  assert.equal((await verifier.verify(afterTtlToken)).ok, true);
  assert.equal(fetchCalls, 3);
});

// --------------- Level 1: BaseMcpServer Access JWT + Origin/Host + CORS Integration ---------------

test("BaseMcpServer enforces Cloudflare Access JWT on /mcp (401) while keeping GET /health open (200)", async () => {
  // @satisfies DES-035, REQ-262, REQ-266, REQ-267, TST-046
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk: JsonWebKey & { kid: string } = { ...rsa.publicKey.export({ format: "jwk" }), kid: "k-live" };
  const nowMs = 1_750_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);

  const verifier = new CloudflareAccessVerifier({
    teamDomain: "myteam.cloudflareaccess.com",
    audience: "maps-aud",
    now: () => nowMs,
    fetchFn: async () =>
      new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  });

  const validJwt = signTestJwt(
    { alg: "RS256", kid: "k-live" },
    {
      iss: "https://myteam.cloudflareaccess.com",
      aud: ["maps-aud"],
      exp: nowSec + 300,
      email: "operator@example.com",
    },
    rsa.privateKey
  );

  const logLines: string[] = [];
  const server = new BaseMcpServer("cf-access-http-test", []);
  try {
    Logger.configure({
      level: "info",
      journalStream: false,
      stderr: { write: (chunk: string) => logLines.push(chunk) },
      now: () => new Date(nowMs),
    });

    await server.startHttpServer(0, "127.0.0.1", {
      cloudflareAccessVerifier: verifier,
      now: () => nowMs,
    });
    const port = server.getBoundAddress()!.port;

    // GET /health MUST stay open without JWT (REQ-262, REQ-267).
    const healthResp = await sendHttpRequest({ port, path: "/health", method: "GET" });
    assert.equal(healthResp.status, 200);
    assert.equal(healthResp.headers["cache-control"], "no-store");
    assert.deepEqual(JSON.parse(healthResp.body), { status: "ok" });

    // POST /mcp without Cf-Access-Jwt-Assertion -> 401 JSON with WWW-Authenticate: Bearer and no-store.
    const missingResp = await sendHttpRequest({
      port,
      path: "/mcp",
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: INITIALIZE_BODY,
    });
    assert.equal(missingResp.status, 401);
    assert.match(String(missingResp.headers["www-authenticate"]), /^Bearer\b/);
    assert.equal(missingResp.headers["cache-control"], "no-store");
    assert.equal((JSON.parse(missingResp.body) as { error: { code: number } }).error.code, -32000);

    // POST /mcp with invalid JWT -> 401.
    const invalidResp = await sendHttpRequest({
      port,
      path: "/mcp",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Cf-Access-Jwt-Assertion": "eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJiYWQifQ.invalidsig",
      },
      body: INITIALIZE_BODY,
    });
    assert.equal(invalidResp.status, 401);
    assert.match(String(invalidResp.headers["www-authenticate"]), /^Bearer\b/);
    assert.equal(invalidResp.headers["cache-control"], "no-store");

    // POST /mcp with valid JWT -> 200, logs verified email and never leaks JWT.
    const validResp = await sendHttpRequest({
      port,
      path: "/mcp",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Cf-Access-Jwt-Assertion": validJwt,
        "CF-Ray": "89abcdef1234-MXP",
        "CF-Connecting-IP": "198.51.100.42",
      },
      body: INITIALIZE_BODY,
    });
    assert.equal(validResp.status, 200);
    assert.ok(validResp.headers["mcp-session-id"]);

    const combinedLogs = logLines.join("");
    assert.equal(combinedLogs.includes(validJwt), false, "raw JWT must never appear in logs");
    assert.ok(combinedLogs.includes("accessEmail=operator@example.com"));
    assert.ok(combinedLogs.includes("cfRay=89abcdef1234-MXP"));
    assert.ok(combinedLogs.includes("clientIp=198.51.100.42"));
  } finally {
    Logger.reset();
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("BaseMcpServer enforces Origin/Host 403 and strict matched-origin CORS with OPTIONS 204 without wildcard '*'", async () => {
  // @satisfies REQ-261, REQ-267, REQ-268, TST-046
  const server = new BaseMcpServer("cors-host-test", []);
  try {
    await server.startHttpServer(0, "127.0.0.1", {
      allowedOrigins: ["https://claude.ai", "https://chat.example.com"],
      allowedHosts: ["maps.example.com"],
      // Also enable Access verifier to confirm CORS preflight OPTIONS works before auth.
      cloudflareAccessVerifier: {
        verify: async () => ({ ok: true, claims: { iss: "https://t.cloudflareaccess.com", aud: "a", exp: 9_999_999_999 } }),
      },
    });
    const port = server.getBoundAddress()!.port;

    // 1. Untrusted Host on /mcp -> 403 JSON -32000 with Cache-Control: no-store.
    const badHost = await sendHttpRequest({
      port,
      path: "/mcp",
      method: "POST",
      headers: {
        Host: "evil.example.net",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: INITIALIZE_BODY,
    });
    assert.equal(badHost.status, 403);
    assert.equal(badHost.headers["cache-control"], "no-store");
    assert.equal((JSON.parse(badHost.body) as { error: { code: number } }).error.code, -32000);

    // 2. Untrusted Origin on POST /mcp -> 403 JSON -32000 with Cache-Control: no-store and no ACAO.
    const badOrigin = await sendHttpRequest({
      port,
      path: "/mcp",
      method: "POST",
      headers: {
        Host: "maps.example.com",
        Origin: "https://attacker.example.net",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Cf-Access-Jwt-Assertion": "valid-mock-token",
      },
      body: INITIALIZE_BODY,
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.headers["cache-control"], "no-store");
    assert.equal(badOrigin.headers["access-control-allow-origin"], undefined);
    assert.equal((JSON.parse(badOrigin.body) as { error: { code: number } }).error.code, -32000);

    // 3. OPTIONS /mcp without Origin -> 403.
    const noOriginPreflight = await sendHttpRequest({
      port,
      path: "/mcp",
      method: "OPTIONS",
      headers: { Host: "maps.example.com" },
    });
    assert.equal(noOriginPreflight.status, 403);
    assert.equal(noOriginPreflight.headers["cache-control"], "no-store");

    // 4. Allowed Origin + Host on OPTIONS /mcp -> 204 strict matched-origin CORS without '*' (no JWT needed on preflight).
    const preflight = await sendHttpRequest({
      port,
      path: "/mcp",
      method: "OPTIONS",
      headers: {
        Host: "maps.example.com",
        Origin: "https://claude.ai",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers["access-control-allow-origin"], "https://claude.ai");
    assert.notEqual(preflight.headers["access-control-allow-origin"], "*");
    assert.equal(preflight.headers["vary"], "Origin");
    assert.ok(String(preflight.headers["access-control-allow-methods"]).includes("POST"));
    assert.ok(String(preflight.headers["access-control-allow-headers"]).includes("Mcp-Session-Id"));
    assert.ok(String(preflight.headers["access-control-allow-headers"]).includes("Cf-Access-Jwt-Assertion"));
    assert.equal(preflight.headers["access-control-expose-headers"], "Mcp-Session-Id");

    // 5. Allowed Origin + Host + valid JWT on POST /mcp -> 200 with matched ACAO and Vary: Origin.
    const okPost = await sendHttpRequest({
      port,
      path: "/mcp",
      method: "POST",
      headers: {
        Host: "maps.example.com",
        Origin: "https://chat.example.com",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Cf-Access-Jwt-Assertion": "valid-mock-token",
      },
      body: INITIALIZE_BODY,
    });
    assert.equal(okPost.status, 200);
    assert.equal(okPost.headers["access-control-allow-origin"], "https://chat.example.com");
    assert.equal(okPost.headers["vary"], "Origin");
    assert.equal(okPost.headers["access-control-expose-headers"], "Mcp-Session-Id");

    // 6. GET /health ignores Host/Origin/Access restrictions.
    const health = await sendHttpRequest({
      port,
      path: "/health",
      method: "GET",
      headers: { Host: "127.0.0.1" },
    });
    assert.equal(health.status, 200);
  } finally {
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("BaseMcpServer preserves REQ-261 OPTIONS 405 Allow: GET, POST, DELETE when allowedOrigins is unset", async () => {
  // @satisfies REQ-261, REQ-268, TST-046
  const server = new BaseMcpServer("default-options-test", []);
  try {
    await server.startHttpServer(0, "127.0.0.1");
    const port = server.getBoundAddress()!.port;
    const resp = await sendHttpRequest({ port, path: "/mcp", method: "OPTIONS" });
    assert.equal(resp.status, 405);
    assert.equal(resp.headers["allow"], "GET, POST, DELETE");
    assert.equal(resp.headers["access-control-allow-origin"], undefined);
  } finally {
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});
