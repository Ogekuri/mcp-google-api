/**
 * @fileoverview HDT unit suite for MCP application identity, serverInfo icons/instructions,
 * SEP-1649/SEP-2127 Server Card, Host sanitization, Web App Manifest, embedded binary icons,
 * Cloudflare Access openness, and Official MCP Registry `server.json` consistency.
 * @satisfies DES-039, DES-040, REQ-280, REQ-281, REQ-282, REQ-283, REQ-284, REQ-285, REQ-286, REQ-287, TST-052, TST-053
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "@modelcontextprotocol/sdk/types.js";
import serverConfigs from "../src/config.js";
import { BaseMcpServer } from "../src/core/BaseMcpServer.js";
import {
  getIconAsset,
  ICON_ASSET_REGISTRY,
  MCP_INLINE_ICONS,
} from "../src/assets/iconAssets.js";
import {
  APP_DESCRIPTION,
  APP_NAME,
  APP_TITLE,
  APP_WEBSITE_URL,
  buildServerCard,
  buildServerInfo,
  buildWebAppManifest,
  DEFAULT_MCP_INSTRUCTIONS,
  sanitizeHostHeader,
} from "../src/utils/mcpManifest.js";
import { Logger } from "../src/utils/logger.js";
import type { CloudflareAccessVerifierLike } from "../src/utils/cloudflareAccess.js";

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ICO_MAGIC = Buffer.from([0x00, 0x00, 0x01, 0x00]);

/**
 * @brief Sends a raw loopback HTTP request and captures raw binary response bytes and headers.
 * @param options Request target, HTTP method, headers, and optional request body.
 * @return Promise resolving to HTTP status, headers, and binary body buffer.
 */
function sendRawHttpRequest(options: {
  port: number;
  path: string;
  method: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolvePromise, reject) => {
    const bodyText = options.body ?? "";
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (
      bodyText.length > 0 &&
      headers["Content-Length"] === undefined &&
      headers["content-length"] === undefined
    ) {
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
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolvePromise({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          })
        );
      }
    );
    req.on("error", reject);
    if (bodyText.length > 0) {
      req.write(bodyText);
    }
    req.end();
  });
}

/**
 * @brief Extracts the JSON-RPC object from either `application/json` or `text/event-stream` HTTP responses.
 * @param rawBody {string} UTF-8 HTTP response body.
 * @return {Record<string, unknown>} Parsed JSON-RPC payload.
 */
function parseJsonRpcResponse(rawBody: string): Record<string, unknown> {
  const trimmed = rawBody.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as Record<string, unknown>;
  }
  const dataLines = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim())
    .filter((line) => line.length > 0);
  assert.ok(dataLines.length > 0, `Expected SSE data line in body: ${rawBody}`);
  return JSON.parse(dataLines[dataLines.length - 1]) as Record<string, unknown>;
}

/**
 * @brief Asserts binary magic bytes match the expected image format (`png`, `ico`, or `webp`).
 * @param data {Buffer} Binary image payload.
 * @param format {"png" | "ico" | "webp"} Expected image format.
 * @param label {string} Diagnostic asset label.
 */
function assertImageMagicBytes(data: Buffer, format: "png" | "ico" | "webp", label: string): void {
  if (format === "png") {
    assert.ok(data.length >= 8, `${label} PNG too small`);
    assert.deepEqual(data.subarray(0, 8), PNG_MAGIC, `${label} must start with PNG magic bytes`);
    return;
  }
  if (format === "ico") {
    assert.ok(data.length >= 6, `${label} ICO too small`);
    assert.deepEqual(data.subarray(0, 4), ICO_MAGIC, `${label} must start with ICO header bytes`);
    return;
  }
  assert.ok(data.length >= 12, `${label} WebP too small`);
  assert.equal(data.subarray(0, 4).toString("ascii"), "RIFF", `${label} must start with RIFF`);
  assert.equal(data.subarray(8, 12).toString("ascii"), "WEBP", `${label} must declare WEBP signature`);
}

const INITIALIZE_REQUEST_JSON = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: LATEST_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "manifest-unit-test", version: "1.0.0" },
  },
});

// --------------- Level 0: Atomic Metadata, Sanitizer, Asset & Schema Tests ---------------

test("sanitizeHostHeader accepts valid hosts and rejects malformed or injected values", () => {
  // @satisfies DES-039, REQ-284, TST-053
  // Arrange & Act & Assert: valid hosts
  assert.equal(sanitizeHostHeader("maps.example.com"), "maps.example.com");
  assert.equal(sanitizeHostHeader("MAPS.EXAMPLE.COM:443"), "maps.example.com:443");
  assert.equal(sanitizeHostHeader("localhost:3000"), "localhost:3000");
  assert.equal(sanitizeHostHeader("127.0.0.1:8080"), "127.0.0.1:8080");
  assert.equal(sanitizeHostHeader("[::1]:3000"), "[::1]:3000");
  assert.equal(sanitizeHostHeader("  [2001:db8::1]  "), "[2001:db8::1]");

  // Invalid / hostile inputs MUST return null
  const invalidHosts: Array<string | undefined> = [
    undefined,
    "",
    "   ",
    "evil.com/path",
    "user@evil.com",
    "evil.com?x=1",
    "evil.com#frag",
    "evil.com\\backslash",
    "evil.com:0",
    "evil.com:65536",
    "evil.com:abc",
    "evil.com:080",
    "evil .com",
    "evil.com\r\nX-Injected: 1",
    "::1",
    "999.999.999.999",
    "-bad.example.com",
    "a".repeat(256),
  ];
  for (const candidate of invalidHosts) {
    assert.equal(
      sanitizeHostHeader(candidate),
      null,
      `Expected sanitizeHostHeader(${JSON.stringify(candidate)}) to return null`
    );
  }
});

test("serverConfigs and buildServerInfo expose canonical identity and valid inline PNG icons", () => {
  // @satisfies DES-039, REQ-280, REQ-281, TST-052
  // Arrange & Act
  const pkg = JSON.parse(readFileSync(join(PROJECT_ROOT, "package.json"), "utf8")) as {
    version: string;
    description: string;
  };
  const info = buildServerInfo(pkg.version);

  // Assert
  assert.equal(serverConfigs[0]?.name, "mcp-google-api");
  assert.equal(pkg.description, "Google API MCP Server");
  assert.equal(info.name, APP_NAME);
  assert.equal(info.title, APP_TITLE);
  assert.equal(info.description, APP_DESCRIPTION);
  assert.equal(info.version, pkg.version);
  assert.equal(info.websiteUrl, APP_WEBSITE_URL);
  assert.ok(Array.isArray(info.icons) && info.icons.length === 2);

  const sizes = info.icons.map((icon) => icon.sizes?.[0]);
  assert.deepEqual(sizes, ["48x48", "128x128"]);
  for (const icon of info.icons) {
    assert.equal(icon.mimeType, "image/png");
    assert.ok(icon.src.startsWith("data:image/png;base64,"));
    const decoded = Buffer.from(icon.src.slice("data:image/png;base64,".length), "base64");
    assertImageMagicBytes(decoded, "png", `inline ${icon.sizes?.[0]}`);
  }
  assert.equal(MCP_INLINE_ICONS.length, 2);
});

test("buildServerCard and buildWebAppManifest emit expected schema fields and host fallbacks", () => {
  // @satisfies DES-039, REQ-282, REQ-283, REQ-284, REQ-285, TST-053
  // Arrange & Act
  const cardWithHost = buildServerCard({
    version: "0.30.0",
    hostHeader: "maps.example.com",
    protocol: "https",
    cloudflareAccessActive: true,
  });
  const cardFallback = buildServerCard({
    version: "0.30.0",
    hostHeader: "bad host/inject",
    protocol: "https",
    cloudflareAccessActive: false,
  });
  const webManifest = buildWebAppManifest();

  // Assert: Server Card with sanitized host
  assert.equal(cardWithHost.serverInfo.name, "mcp-google-api");
  assert.equal(cardWithHost.serverInfo.title, "Google API MCP Server");
  assert.equal(cardWithHost.serverInfo.description, "Google API MCP Server");
  assert.equal(cardWithHost.serverInfo.version, "0.30.0");
  assert.equal(cardWithHost.protocolVersion, LATEST_PROTOCOL_VERSION);
  assert.deepEqual(cardWithHost.supportedProtocolVersions, [...SUPPORTED_PROTOCOL_VERSIONS]);
  assert.deepEqual(cardWithHost.transport, {
    type: "streamable-http",
    endpoint: "/mcp",
    url: "https://maps.example.com/mcp",
  });
  assert.deepEqual(cardWithHost.remotes, [
    { type: "streamable-http", url: "https://maps.example.com/mcp" },
  ]);
  assert.deepEqual(cardWithHost.capabilities, { logging: {}, tools: {} });
  assert.ok(cardWithHost.icons.every((icon) => icon.src.startsWith("https://maps.example.com/icons/")));
  assert.deepEqual(cardWithHost.authentication, {
    required: true,
    schemes: ["cloudflare-access"],
    header: "Cf-Access-Jwt-Assertion",
  });

  // Assert: Server Card relative fallback + unauthenticated state
  assert.equal(cardFallback.transport.url, "/mcp");
  assert.equal(cardFallback.remotes[0]?.url, "/mcp");
  assert.ok(cardFallback.icons.every((icon) => icon.src.startsWith("/icons/")));
  assert.deepEqual(cardFallback.authentication, {
    required: false,
    schemes: [],
  });

  // Assert: Web App Manifest
  assert.equal(webManifest.name, "Google API MCP Server");
  assert.equal(webManifest.short_name, "mcp-google-api");
  assert.equal(webManifest.description, "Google API MCP Server");
  assert.equal(webManifest.start_url, "/mcp");
  assert.ok(webManifest.icons.some((icon) => icon.type === "image/png"));
  assert.ok(webManifest.icons.some((icon) => icon.type === "image/webp"));
});

test("getIconAsset resolves all 13 embedded assets with valid magic bytes and rejects unknown/prototype keys", () => {
  // @satisfies DES-039, DES-040, REQ-286, REQ-287, TST-053
  // Arrange
  const expectedFiles: Array<{ filename: string; mime: string; format: "ico" | "png" | "webp" }> = [
    { filename: "favicon.ico", mime: "image/x-icon", format: "ico" },
    { filename: "apple-touch-icon.png", mime: "image/png", format: "png" },
    { filename: "icon-16x16.png", mime: "image/png", format: "png" },
    { filename: "icon-32x32.png", mime: "image/png", format: "png" },
    { filename: "icon-48x48.png", mime: "image/png", format: "png" },
    { filename: "icon-64x64.png", mime: "image/png", format: "png" },
    { filename: "icon-96x96.png", mime: "image/png", format: "png" },
    { filename: "icon-128x128.png", mime: "image/png", format: "png" },
    { filename: "icon-192x192.png", mime: "image/png", format: "png" },
    { filename: "icon-256x256.png", mime: "image/png", format: "png" },
    { filename: "icon-512x512.png", mime: "image/png", format: "png" },
    { filename: "icon-192x192.webp", mime: "image/webp", format: "webp" },
    { filename: "icon-512x512.webp", mime: "image/webp", format: "webp" },
  ];

  // Act & Assert
  assert.equal(Object.keys(ICON_ASSET_REGISTRY).length, 13);
  for (const item of expectedFiles) {
    const first = getIconAsset(item.filename);
    const second = getIconAsset(item.filename);
    assert.ok(first !== undefined, `Missing asset ${item.filename}`);
    assert.equal(first, second, `Asset ${item.filename} should be cached`);
    assert.equal(first.mimeType, item.mime);
    assertImageMagicBytes(first.data, item.format, item.filename);
  }

  // Master 1024px and prototype keys must NOT resolve
  for (const invalid of ["icon-1024x1024.png", "unknown.png", "__proto__", "toString", "constructor"]) {
    assert.equal(getIconAsset(invalid), undefined, `Unexpected resolution for ${invalid}`);
  }
});

test("server.json matches package.json version/metadata and images/icons repository assets", () => {
  // @satisfies DES-040, TST-053
  // Arrange
  const pkg = JSON.parse(readFileSync(join(PROJECT_ROOT, "package.json"), "utf8")) as {
    name: string;
    version: string;
    description: string;
    files: string[];
  };
  const serverJsonPath = join(PROJECT_ROOT, "server.json");
  assert.equal(existsSync(serverJsonPath), true, "server.json must exist at repository root");
  const serverManifest = JSON.parse(readFileSync(serverJsonPath, "utf8")) as {
    $schema?: string;
    name?: string;
    title?: string;
    description?: string;
    version?: string;
    websiteUrl?: string;
    repository?: { url?: string; source?: string };
    icons?: Array<{ src?: string; mimeType?: string; sizes?: string[] }>;
    packages?: Array<{
      registryType?: string;
      identifier?: string;
      version?: string;
      transport?: { type?: string };
    }>;
    remotes?: Array<{ type?: string; url?: string }>;
  };

  // Act & Assert
  assert.ok(typeof serverManifest.$schema === "string" && serverManifest.$schema.includes("server.schema.json"));
  assert.equal(serverManifest.name, "io.github.ogekuri/mcp-google-api");
  assert.equal(serverManifest.title, "Google API MCP Server");
  assert.equal(serverManifest.description, "Google API MCP Server");
  assert.equal(serverManifest.version, pkg.version);
  assert.equal(serverManifest.websiteUrl, APP_WEBSITE_URL);
  assert.equal(serverManifest.repository?.source, "github");
  assert.equal(serverManifest.repository?.url, APP_WEBSITE_URL);
  assert.equal(serverManifest.packages?.[0]?.registryType, "npm");
  assert.equal(serverManifest.packages?.[0]?.identifier, pkg.name);
  assert.equal(serverManifest.packages?.[0]?.version, pkg.version);
  assert.equal(serverManifest.packages?.[0]?.transport?.type, "stdio");
  assert.equal(serverManifest.remotes?.[0]?.type, "streamable-http");

  // Every referenced icon under images/icons/ plus the 1024x1024 master must exist on disk
  assert.ok(Array.isArray(serverManifest.icons) && serverManifest.icons.length >= 2);
  for (const icon of serverManifest.icons) {
    assert.ok(typeof icon.src === "string" && icon.src.includes("/images/icons/"));
    const filename = icon.src.split("/").pop() ?? "";
    assert.equal(
      existsSync(join(PROJECT_ROOT, "images", "icons", filename)),
      true,
      `Icon file referenced in server.json must exist: images/icons/${filename}`
    );
  }
  assert.equal(
    existsSync(join(PROJECT_ROOT, "images", "icons", "icon-1024x1024.png")),
    true,
    "Master icon-1024x1024.png must exist under images/icons/"
  );
  // Keep server.json and images/ out of npm tarball files allowlist (DES-040)
  assert.equal(pkg.files.includes("server.json"), false);
  assert.equal(pkg.files.includes("images"), false);
});

// --------------- Level 1: Composed Transport & HTTP Discovery Tests ---------------

test("stdio transport initialize returns full serverInfo, inline PNG icons, and instructions", async () => {
  // @satisfies DES-039, REQ-280, REQ-281, TST-052
  // Arrange
  const savedLogLevel = Logger.getLevel();
  Logger.setLevel("error");
  const originalStdoutWrite = process.stdout.write;
  const stdinStream = new PassThrough();
  const stdoutStream = new PassThrough();
  const server = new BaseMcpServer("mcp-google-api", [], "0.30.0");
  const transport = new StdioServerTransport(stdinStream, stdoutStream);

  try {
    await server.connect(transport);

    // Act
    const responsePromise = new Promise<Record<string, unknown>>((resolvePromise, reject) => {
      let buffer = "";
      const timer = setTimeout(() => reject(new Error("Timed out waiting for stdio initialize response")), 5000);
      stdoutStream.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        const newlineIdx = buffer.indexOf("\n");
        if (newlineIdx >= 0) {
          clearTimeout(timer);
          resolvePromise(JSON.parse(buffer.slice(0, newlineIdx)) as Record<string, unknown>);
        }
      });
    });

    stdinStream.write(`${INITIALIZE_REQUEST_JSON}\n`);
    const payload = await responsePromise;

    // Assert
    const result = payload.result as {
      serverInfo?: {
        name?: string;
        title?: string;
        description?: string;
        version?: string;
        websiteUrl?: string;
        icons?: Array<{ src?: string; mimeType?: string; sizes?: string[] }>;
      };
      instructions?: string;
    };
    assert.equal(result.serverInfo?.name, "mcp-google-api");
    assert.equal(result.serverInfo?.title, "Google API MCP Server");
    assert.equal(result.serverInfo?.description, "Google API MCP Server");
    assert.equal(result.serverInfo?.version, "0.30.0");
    assert.equal(result.serverInfo?.websiteUrl, APP_WEBSITE_URL);
    assert.equal(result.serverInfo?.icons?.length, 2);
    assert.deepEqual(
      result.serverInfo?.icons?.map((i) => i.sizes?.[0]),
      ["48x48", "128x128"]
    );
    assert.ok(result.serverInfo?.icons?.every((i) => i.src?.startsWith("data:image/png;base64,")));
    assert.equal(result.instructions, DEFAULT_MCP_INSTRUCTIONS);
  } finally {
    await transport.close().catch(() => undefined);
    process.stdout.write = originalStdoutWrite;
    Logger.setLevel(savedLogLevel);
  }
});

test("stateful and stateless HTTP initialize return full serverInfo, inline PNG icons, and instructions", async () => {
  // @satisfies DES-039, REQ-280, REQ-281, TST-052
  const savedLogLevel = Logger.getLevel();
  Logger.setLevel("error");

  for (const stateless of [false, true]) {
    const server = new BaseMcpServer("mcp-google-api", [], "0.30.0");
    try {
      await server.startHttpServer(0, "127.0.0.1", { stateless });
      const bound = server.getBoundAddress();
      assert.ok(bound !== null);

      const response = await sendRawHttpRequest({
        port: bound.port,
        path: "/mcp",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: INITIALIZE_REQUEST_JSON,
      });

      assert.equal(response.status, 200, `Expected 200 for stateless=${String(stateless)}`);
      const parsed = parseJsonRpcResponse(response.body.toString("utf8"));
      const result = parsed.result as {
        serverInfo?: {
          name?: string;
          title?: string;
          description?: string;
          version?: string;
          websiteUrl?: string;
          icons?: Array<{ src?: string; mimeType?: string; sizes?: string[] }>;
        };
        instructions?: string;
      };
      assert.equal(result.serverInfo?.name, "mcp-google-api");
      assert.equal(result.serverInfo?.title, "Google API MCP Server");
      assert.equal(result.serverInfo?.description, "Google API MCP Server");
      assert.equal(result.serverInfo?.version, "0.30.0");
      assert.equal(result.serverInfo?.websiteUrl, APP_WEBSITE_URL);
      assert.equal(result.serverInfo?.icons?.length, 2);
      assert.deepEqual(
        result.serverInfo?.icons?.map((i) => i.sizes?.[0]),
        ["48x48", "128x128"]
      );
      assert.ok(result.serverInfo?.icons?.every((i) => i.src?.startsWith("data:image/png;base64,")));
      assert.equal(result.instructions, DEFAULT_MCP_INSTRUCTIONS);
    } finally {
      await server.stopHttpServer({ timeoutMs: 2000 });
    }
  }

  Logger.setLevel(savedLogLevel);
});

test("HTTP discovery and icon endpoints stay publicly readable under Cloudflare Access, sanitize Host, serve valid binary icons, and return 404 for unknown icons", async () => {
  // @satisfies DES-039, REQ-282, REQ-283, REQ-284, REQ-285, REQ-286, REQ-287, TST-053
  const savedLogLevel = Logger.getLevel();
  Logger.setLevel("error");

  const rejectingVerifier: CloudflareAccessVerifierLike = {
    async verify() {
      return { ok: false, reason: "invalid_test_token" };
    },
  };

  const server = new BaseMcpServer("mcp-google-api", [], "0.30.0");
  try {
    await server.startHttpServer(0, "127.0.0.1", {
      cloudflareAccessVerifier: rejectingVerifier,
      allowedHosts: ["maps.example.com"],
      allowedOrigins: ["https://client.example.com"],
    });
    const bound = server.getBoundAddress();
    assert.ok(bound !== null);

    // 1. /mcp MUST still enforce Cloudflare Access / Host protection (403 or 401 without valid JWT)
    const mcpBlocked = await sendRawHttpRequest({
      port: bound.port,
      path: "/mcp",
      method: "POST",
      headers: {
        Host: "maps.example.com",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: INITIALIZE_REQUEST_JSON,
    });
    assert.equal(mcpBlocked.status, 401);

    // 2. Both Server Card routes MUST be publicly readable without Cf-Access-Jwt-Assertion
    for (const cardPath of ["/.well-known/mcp/server-card.json", "/.well-known/mcp.json"]) {
      const cardRes = await sendRawHttpRequest({
        port: bound.port,
        path: cardPath,
        method: "GET",
        headers: {
          Host: "maps.example.com",
          "X-Forwarded-Proto": "https",
        },
      });
      assert.equal(cardRes.status, 200, `${cardPath} must return 200`);
      assert.ok(String(cardRes.headers["content-type"]).includes("application/json"));
      assert.equal(cardRes.headers["cache-control"], "public, max-age=3600");
      assert.equal(cardRes.headers["vary"], "Host, X-Forwarded-Proto");

      const card = JSON.parse(cardRes.body.toString("utf8")) as ReturnType<typeof buildServerCard>;
      assert.equal(card.serverInfo.name, "mcp-google-api");
      assert.equal(card.serverInfo.title, "Google API MCP Server");
      assert.equal(card.transport.url, "https://maps.example.com/mcp");
      assert.equal(card.remotes[0]?.url, "https://maps.example.com/mcp");
      assert.equal(card.authentication.required, true);
      assert.deepEqual(card.authentication.schemes, ["cloudflare-access"]);
      assert.equal(card.authentication.header, "Cf-Access-Jwt-Assertion");
    }

    // 3. Invalid Host header falls back to relative discovery URLs
    const hostileHostRes = await sendRawHttpRequest({
      port: bound.port,
      path: "/.well-known/mcp/server-card.json",
      method: "GET",
      headers: {
        Host: "evil.example.com/inject",
      },
    });
    assert.equal(hostileHostRes.status, 200);
    assert.equal(hostileHostRes.headers["vary"], "Host, X-Forwarded-Proto");
    const fallbackCard = JSON.parse(hostileHostRes.body.toString("utf8")) as ReturnType<
      typeof buildServerCard
    >;
    assert.equal(fallbackCard.transport.url, "/mcp");
    assert.equal(fallbackCard.remotes[0]?.url, "/mcp");
    assert.ok(fallbackCard.icons.every((icon) => icon.src.startsWith("/icons/")));

    // 4. Web App Manifest
    const manifestRes = await sendRawHttpRequest({
      port: bound.port,
      path: "/manifest.webmanifest",
      method: "GET",
    });
    assert.equal(manifestRes.status, 200);
    assert.ok(String(manifestRes.headers["content-type"]).includes("application/manifest+json"));
    assert.equal(manifestRes.headers["cache-control"], "public, max-age=3600");
    const webManifest = JSON.parse(manifestRes.body.toString("utf8")) as ReturnType<
      typeof buildWebAppManifest
    >;
    assert.equal(webManifest.name, "Google API MCP Server");
    assert.equal(webManifest.short_name, "mcp-google-api");
    assert.equal(webManifest.description, "Google API MCP Server");
    assert.equal(webManifest.start_url, "/mcp");
    assert.ok(webManifest.icons.some((i) => i.type === "image/png"));
    assert.ok(webManifest.icons.some((i) => i.type === "image/webp"));

    // 5. All 13 binary icon routes return 200 with exact headers and magic bytes
    const iconRoutes: Array<{ path: string; mime: string; format: "ico" | "png" | "webp" }> = [
      { path: "/favicon.ico", mime: "image/x-icon", format: "ico" },
      { path: "/apple-touch-icon.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-16x16.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-32x32.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-48x48.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-64x64.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-96x96.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-128x128.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-192x192.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-256x256.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-512x512.png", mime: "image/png", format: "png" },
      { path: "/icons/icon-192x192.webp", mime: "image/webp", format: "webp" },
      { path: "/icons/icon-512x512.webp", mime: "image/webp", format: "webp" },
    ];
    for (const route of iconRoutes) {
      const iconRes = await sendRawHttpRequest({
        port: bound.port,
        path: route.path,
        method: "GET",
      });
      assert.equal(iconRes.status, 200, `Expected 200 for ${route.path}`);
      assert.equal(iconRes.headers["content-type"], route.mime);
      assert.equal(iconRes.headers["cache-control"], "public, max-age=86400");
      assert.equal(iconRes.headers["x-content-type-options"], "nosniff");
      assertImageMagicBytes(iconRes.body, route.format, route.path);
    }

    // 6. Unknown /icons/* filenames return 404 JSON with Cache-Control: no-store
    for (const badPath of [
      "/icons/does-not-exist.png",
      "/icons/icon-1024x1024.png",
      "/icons/favicon.ico",
      "/icons/nested/evil.png",
    ]) {
      const notFoundRes = await sendRawHttpRequest({
        port: bound.port,
        path: badPath,
        method: "GET",
      });
      assert.equal(notFoundRes.status, 404, `Expected 404 for ${badPath}`);
      assert.equal(notFoundRes.headers["cache-control"], "no-store");
      assert.ok(String(notFoundRes.headers["content-type"]).includes("application/json"));
      const parsedErr = JSON.parse(notFoundRes.body.toString("utf8")) as { error?: string };
      assert.equal(parsedErr.error, "Not Found");
    }
  } finally {
    await server.stopHttpServer({ timeoutMs: 2000 });
    Logger.setLevel(savedLogLevel);
  }
});

test("Server Card reports authentication.required=false when Cloudflare Access is disabled", async () => {
  // @satisfies REQ-282, REQ-283, TST-053
  const savedLogLevel = Logger.getLevel();
  Logger.setLevel("error");
  const server = new BaseMcpServer("mcp-google-api", [], "0.30.0");
  try {
    await server.startHttpServer(0, "127.0.0.1");
    const bound = server.getBoundAddress();
    assert.ok(bound !== null);

    const res = await sendRawHttpRequest({
      port: bound.port,
      path: "/.well-known/mcp/server-card.json",
      method: "GET",
    });
    assert.equal(res.status, 200);
    const card = JSON.parse(res.body.toString("utf8")) as ReturnType<typeof buildServerCard>;
    assert.deepEqual(card.authentication, { required: false, schemes: [] });
  } finally {
    await server.stopHttpServer({ timeoutMs: 2000 });
    Logger.setLevel(savedLogLevel);
  }
});
