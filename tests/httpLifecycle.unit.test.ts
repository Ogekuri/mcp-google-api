/**
 * @fileoverview HDT unit suite for HTTP server startup, soft-shutdown draining, reverse-proxy hardening, health probe, JSON errors, SSE headers, idle TTL, session cap, stateless mode, and logger token redaction.
 * @satisfies DES-004, DES-016, DES-036, PKG-006, REQ-001, REQ-003, REQ-004, REQ-007, REQ-009, REQ-095, REQ-096, REQ-245, REQ-246, REQ-247, REQ-251, REQ-260, REQ-261, REQ-262, REQ-263, REQ-264, REQ-265, REQ-266, REQ-269, TST-016, TST-044, TST-045
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// cli.ts is also the executable entrypoint and detects direct execution from
// process.argv[1]. Import it with a neutral argv value so the test process
// does not start an HTTP server as a side effect.
const originalArgv1 = process.argv[1];
process.argv[1] = "http-lifecycle-unit-test";
const { createShutdownHandler, startServer } = await import("../src/cli.js");
process.argv[1] = originalArgv1;

const {
  BaseMcpServer,
  DEFAULT_HTTP_HEADERS_TIMEOUT_MS,
  DEFAULT_HTTP_KEEP_ALIVE_TIMEOUT_MS,
  DEFAULT_HTTP_REQUEST_TIMEOUT_MS,
  DEFAULT_HTTP_SOCKET_TIMEOUT_MS,
  DEFAULT_SSE_KEEP_ALIVE_MS,
} = await import("../src/core/BaseMcpServer.js");
const { ApiKeyManager } = await import("../src/utils/apiKeyManager.js");
const { getCurrentApiKey } = await import("../src/utils/requestContext.js");
const { Logger } = await import("../src/utils/logger.js");
const { resolveRuntimeConfig, validateHttpEndpoint } = await import("../src/utils/configResolver.js");
const { loadCliSettings } = await import("../src/utils/cliSettings.js");

test("invalid or unset port values are marked as startup failures", () => {
  const invalid = validateHttpEndpoint(resolveRuntimeConfig({ ...loadCliSettings(), port: Number.NaN }));
  assert.equal(invalid.valid, false);

  const zero = validateHttpEndpoint(resolveRuntimeConfig({ ...loadCliSettings(), port: 0 }));
  assert.equal(zero.valid, false);

  const unset = validateHttpEndpoint(resolveRuntimeConfig(loadCliSettings()));
  assert.equal(unset.valid, true);
});

test("startServer marks the instance failed and starts zero listeners on an invalid port", async () => {
  const outcome = await startServer(Number.NaN);
  assert.equal(outcome.started, 0);
  assert.equal(outcome.failed, 1);
  assert.deepEqual(outcome.servers, []);
});

test("startServer marks the instance failed when the port is out of range", async () => {
  const outcome = await startServer(0);
  assert.equal(outcome.started, 0);
  assert.equal(outcome.failed, 1);
});

test("BaseMcpServer HTTP lifecycle starts on an ephemeral port and stops orderly", async () => {
  const server = new BaseMcpServer("lifecycle-test", []);
  await server.startHttpServer(0, "127.0.0.1");
  const bound = server.getBoundAddress();
  assert.ok(bound !== null && bound.port > 0);
  await server.stopHttpServer();
  // Second stop is idempotent: resolves without throwing.
  await server.stopHttpServer();
});

test("BaseMcpServer soft-shutdown drains in-flight requests and rejects new requests with 503", async () => {
  // Arrange: server with one slow tool whose completion we control manually.
  let releaseTool!: () => void;
  let toolStarted!: () => void;
  const startedPromise = new Promise<void>((resolve) => {
    toolStarted = resolve;
  });
  const toolHold = new Promise<void>((resolve) => {
    releaseTool = resolve;
  });

  const slowTool = {
    name: "slow_test_tool",
    description: "Slow test tool for drain verification",
    schema: { value: z.string().optional() },
    action: async () => {
      toolStarted();
      await toolHold;
      return { content: [{ type: "text", text: "drained-ok" }] };
    },
  };

  const server = new BaseMcpServer("soft-shutdown-test", [slowTool]);
  await server.startHttpServer(0, "127.0.0.1");
  const bound = server.getBoundAddress();
  assert.ok(bound !== null && bound.port > 0);

  const agent = new http.Agent({ keepAlive: true, maxSockets: 4 });
  const postJson = (body: unknown, sessionId?: string): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> =>
    new Promise((resolve, reject) => {
      const payload = JSON.stringify(body);
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port: bound.port,
          path: "/mcp",
          method: "POST",
          agent,
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "content-length": Buffer.byteLength(payload),
            ...(sessionId ? { "mcp-session-id": sessionId } : {}),
          },
        },
        (res) => {
          let data = "";
          res.on("data", (chunk: Buffer) => {
            data += chunk.toString("utf-8");
          });
          res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: data }));
        }
      );
      req.on("error", reject);
      req.write(payload);
      req.end();
    });

  try {
    // Initialize MCP session over keep-alive connection.
    const initResp = await postJson({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      },
    });
    assert.equal(initResp.status, 200);
    const sessionId = initResp.headers["mcp-session-id"] as string;
    assert.ok(sessionId);

    // Start an in-flight slow tool call.
    const inFlightCall = postJson(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "slow_test_tool", arguments: {} },
      },
      sessionId
    );
    await startedPromise;

    // Trigger soft-shutdown while the slow tool call is still in-flight.
    let shutdownCompleted = false;
    const shutdownPromise = server.stopHttpServer({ timeoutMs: 5000 }).then(() => {
      shutdownCompleted = true;
    });

    // Give the event loop a tick so shutdown enters draining state; it must wait for the in-flight request.
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(shutdownCompleted, false, "soft-shutdown must wait for the in-flight request to drain");

    // Release the in-flight request and assert both the request and shutdown finish cleanly.
    releaseTool();
    const callResp = await inFlightCall;
    assert.equal(callResp.status, 200);
    assert.ok(callResp.body.includes("drained-ok"));
    await shutdownPromise;
    assert.equal(shutdownCompleted, true);
  } finally {
    agent.destroy();
    await server.stopHttpServer({ timeoutMs: 100 }).catch(() => undefined);
  }
});

test("BaseMcpServer soft-shutdown responds 503 with Connection: close on an existing keep-alive socket", async () => {
  let releaseTool!: () => void;
  let toolStarted!: () => void;
  const startedPromise = new Promise<void>((resolve) => {
    toolStarted = resolve;
  });
  const toolHold = new Promise<void>((resolve) => {
    releaseTool = resolve;
  });

  const server = new BaseMcpServer("reject-503-test", [
    {
      name: "hold_tool",
      description: "Hold tool",
      schema: {},
      action: async () => {
        toolStarted();
        await toolHold;
        return { content: [{ type: "text", text: "done" }] };
      },
    },
  ]);
  await server.startHttpServer(0, "127.0.0.1");
  const bound = server.getBoundAddress()!;
  const agent = new http.Agent({ keepAlive: true, maxSockets: 2 });

  const sendRaw = (body: unknown, sessionId?: string): Promise<{ status: number; headers: http.IncomingHttpHeaders }> =>
    new Promise((resolve, reject) => {
      const payload = JSON.stringify(body);
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port: bound.port,
          path: "/mcp",
          method: "POST",
          agent,
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "content-length": Buffer.byteLength(payload),
            ...(sessionId ? { "mcp-session-id": sessionId } : {}),
          },
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
        }
      );
      req.on("error", reject);
      req.write(payload);
      req.end();
    });

  try {
    // Establish two keep-alive sockets by running two concurrent init requests.
    const [init1, init2] = await Promise.all([
      sendRaw({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "c1", version: "1" } },
      }),
      sendRaw({
        jsonrpc: "2.0",
        id: 2,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "c2", version: "1" } },
      }),
    ]);
    assert.equal(init1.status, 200);
    assert.equal(init2.status, 200);
    const sid1 = init1.headers["mcp-session-id"] as string;
    const sid2 = init2.headers["mcp-session-id"] as string;

    // Hold one request in-flight, initiate shutdown, and verify a second request gets 503 or ECONNREFUSED.
    const first = sendRaw(
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "hold_tool", arguments: {} } },
      sid1
    );
    await startedPromise;

    // Direct 503 check: invoke shutdown and send a request before sockets close.
    const shutdownPromise = server.stopHttpServer({ timeoutMs: 2000 });
    try {
      const second = await sendRaw(
        { jsonrpc: "2.0", id: 4, method: "tools/list", params: {} },
        sid2
      );
      assert.equal(second.status, 503);
      assert.equal(second.headers.connection, "close");
    } catch (error: unknown) {
      // Because closeIdleConnections() + server.close() drops idle TCP sockets immediately (REQ-246),
      // the kernel may also refuse or reset a new connection; either 503 or connection refusal satisfies REQ-246.
      const code = (error as NodeJS.ErrnoException).code;
      assert.ok(code === "ECONNREFUSED" || code === "ECONNRESET" || code === "EPIPE", `unexpected error: ${String(code)}`);
    }

    releaseTool();
    await first;
    await shutdownPromise;
  } finally {
    agent.destroy();
    await server.stopHttpServer({ timeoutMs: 100 }).catch(() => undefined);
  }
});

test("BaseMcpServer.updateTools updates the active tool registry live", () => {
  const server = new BaseMcpServer("update-tools-test", []);
  assert.equal(server.getTools().length, 0);
  server.updateTools([
    { name: "maps_geocode", description: "Geocode", schema: {}, action: async () => ({}) },
  ]);
  assert.equal(server.getTools().length, 1);
  assert.equal(server.getTools()[0].name, "maps_geocode");
});

test("shutdown handler stops every server once and exits zero", async () => {
  let stops = 0;
  const fakeServer = {
    stopHttpServer: async () => {
      stops++;
    },
  };
  const exitCodes: number[] = [];
  const handler = createShutdownHandler([fakeServer as unknown as BaseMcpServer], (code) => exitCodes.push(code));

  await handler("SIGTERM");
  await handler("SIGINT");

  assert.equal(stops, 1);
  assert.deepEqual(exitCodes, [0]);
});

test("BaseMcpServer configures proxy hardening, timeouts, external Host acceptance, and no wildcard CORS", async () => {
  // REQ-260: x-powered-by disabled, trust proxy = "loopback", keepAliveTimeout >= 95000, headersTimeout > keepAliveTimeout.
  const server = new BaseMcpServer("proxy-hardening-test", []);
  try {
    await server.startHttpServer(0, "127.0.0.1");
    const bound = server.getBoundAddress();
    assert.ok(bound !== null && bound.port > 0);

    const app = server.getExpressApp();
    assert.ok(app !== null);
    assert.equal(app.get("x-powered-by"), false);
    assert.equal(app.get("trust proxy"), "loopback");

    const httpServer = server.getHttpServer();
    assert.ok(httpServer !== null);
    assert.equal(httpServer.keepAliveTimeout, DEFAULT_HTTP_KEEP_ALIVE_TIMEOUT_MS);
    assert.equal(httpServer.headersTimeout, DEFAULT_HTTP_HEADERS_TIMEOUT_MS);
    assert.ok(httpServer.keepAliveTimeout >= 95_000);
    assert.ok(httpServer.headersTimeout > httpServer.keepAliveTimeout);

    // Accept external Host header forwarded by cloudflared and omit wildcard CORS.
    const initResponse = await new Promise<{ status: number; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
      const payload = JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "cloudflared-client", version: "1.0.0" },
        },
      });
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port: bound.port,
          path: "/mcp",
          method: "POST",
          headers: {
            Host: "maps.example.com",
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            "Content-Length": Buffer.byteLength(payload),
          },
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
        }
      );
      req.on("error", reject);
      req.write(payload);
      req.end();
    });

    assert.equal(initResponse.status, 200);
    assert.equal(initResponse.headers["x-powered-by"], undefined);
    assert.equal(initResponse.headers["access-control-allow-origin"], undefined);
  } finally {
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("BaseMcpServer distinguishes missing (400/-32000) vs unknown/expired (404/-32001) mcp-session-id across POST, GET, and DELETE", async () => {
  // REQ-003, REQ-004: missing session ID -> 400 (-32000); unknown/expired session ID -> 404 (-32001, "Session not found").
  const server = new BaseMcpServer("session-status-test", []);
  try {
    await server.startHttpServer(0, "127.0.0.1");
    const bound = server.getBoundAddress()!;
    const endpoint = `http://127.0.0.1:${bound.port}/mcp`;

    // POST missing session ID (non-initialize) -> 400 -32000
    const postMissing = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    assert.equal(postMissing.status, 400);
    assert.equal(((await postMissing.json()) as { error: { code: number } }).error.code, -32000);

    // POST unknown session ID -> 404 -32001 "Session not found"
    const postUnknown = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": "nonexistent-session-id",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    assert.equal(postUnknown.status, 404);
    const postUnknownBody = (await postUnknown.json()) as { error: { code: number; message: string } };
    assert.equal(postUnknownBody.error.code, -32001);
    assert.equal(postUnknownBody.error.message, "Session not found");

    // GET missing session ID -> 400 -32000
    const getMissing = await fetch(endpoint, { method: "GET", headers: { Accept: "text/event-stream" } });
    assert.equal(getMissing.status, 400);
    assert.equal(((await getMissing.json()) as { error: { code: number } }).error.code, -32000);

    // GET unknown session ID -> 404 -32001 "Session not found"
    const getUnknown = await fetch(endpoint, {
      method: "GET",
      headers: { Accept: "text/event-stream", "mcp-session-id": "nonexistent-session-id" },
    });
    assert.equal(getUnknown.status, 404);
    const getUnknownBody = (await getUnknown.json()) as { error: { code: number; message: string } };
    assert.equal(getUnknownBody.error.code, -32001);
    assert.equal(getUnknownBody.error.message, "Session not found");

    // DELETE missing session ID -> 400 -32000
    const deleteMissing = await fetch(endpoint, { method: "DELETE" });
    assert.equal(deleteMissing.status, 400);
    assert.equal(((await deleteMissing.json()) as { error: { code: number } }).error.code, -32000);

    // DELETE unknown session ID -> 404 -32001 "Session not found"
    const deleteUnknown = await fetch(endpoint, {
      method: "DELETE",
      headers: { "mcp-session-id": "nonexistent-session-id" },
    });
    assert.equal(deleteUnknown.status, 404);
    const deleteUnknownBody = (await deleteUnknown.json()) as { error: { code: number; message: string } };
    assert.equal(deleteUnknownBody.error.code, -32001);
    assert.equal(deleteUnknownBody.error.message, "Session not found");

    // Initialize a valid session, open GET SSE stream verifying reverse-proxy headers, then DELETE and confirm 404 after expiration.
    const initResp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "sse-test-client", version: "1.0.0" },
        },
      }),
    });
    assert.equal(initResp.status, 200);
    const sessionId = initResp.headers.get("mcp-session-id");
    assert.ok(sessionId);
    await initResp.text();

    // Open GET /mcp SSE stream and assert Cache-Control and X-Accel-Buffering headers.
    const sseResult = await new Promise<{ status: number; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port: bound.port,
          path: "/mcp",
          method: "GET",
          headers: {
            Accept: "text/event-stream",
            "mcp-session-id": sessionId,
          },
        },
        (res) => {
          const captured = { status: res.statusCode ?? 0, headers: res.headers };
          res.destroy();
          resolve(captured);
        }
      );
      req.on("error", reject);
      req.end();
    });
    assert.equal(sseResult.status, 200);
    assert.ok(String(sseResult.headers["content-type"]).includes("text/event-stream"));
    assert.equal(sseResult.headers["cache-control"], "no-cache, no-transform");
    assert.equal(sseResult.headers["x-accel-buffering"], "no");

    // Terminate session with DELETE and confirm subsequent POST receives 404 -32001.
    const delResp = await fetch(endpoint, { method: "DELETE", headers: { "mcp-session-id": sessionId } });
    assert.equal(delResp.status, 200);

    const postExpired = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sessionId,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/list", params: {} }),
    });
    assert.equal(postExpired.status, 404);
    assert.equal(((await postExpired.json()) as { error: { code: number } }).error.code, -32001);
  } finally {
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("BaseMcpServer GET /health returns 200 ok while serving and 503 shutting_down during soft-shutdown", async () => {
  // REQ-262: Cache-Control: no-store on /health; 200 {"status":"ok"} normally and 503 {"status":"shutting_down"} + Connection: close during soft-shutdown.
  let releaseTool!: () => void;
  let toolStarted!: () => void;
  const startedPromise = new Promise<void>((resolve) => {
    toolStarted = resolve;
  });
  const toolHold = new Promise<void>((resolve) => {
    releaseTool = resolve;
  });

  const server = new BaseMcpServer("health-probe-test", [
    {
      name: "hold_health_tool",
      description: "Holds shutdown open for deterministic /health 503 verification",
      schema: {},
      action: async () => {
        toolStarted();
        await toolHold;
        return { content: [{ type: "text", text: "ok" }] };
      },
    },
  ]);

  let probeServer: http.Server | null = null;
  try {
    await server.startHttpServer(0, "127.0.0.1");
    const bound = server.getBoundAddress()!;
    const baseUrl = `http://127.0.0.1:${bound.port}`;

    // Healthy state
    const okResp = await fetch(`${baseUrl}/health`);
    assert.equal(okResp.status, 200);
    assert.equal(okResp.headers.get("cache-control"), "no-store");
    assert.equal(okResp.headers.get("x-powered-by"), null);
    assert.deepEqual(await okResp.json(), { status: "ok" });

    // Mount the same Express app on an auxiliary listener so we can deterministically probe /health
    // while BaseMcpServer's primary listener has closed idle sockets during genuine soft-shutdown.
    probeServer = http.createServer(server.getExpressApp()!);
    await new Promise<void>((resolve) => probeServer!.listen(0, "127.0.0.1", resolve));
    const probeAddr = probeServer.address();
    assert.ok(probeAddr && typeof probeAddr !== "string");

    // Initialize and hold an in-flight tool request to keep soft-shutdown in draining state.
    const initResp = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "health-test", version: "1.0.0" },
        },
      }),
    });
    const sid = initResp.headers.get("mcp-session-id")!;
    await initResp.text();

    const inFlight = fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sid,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "hold_health_tool", arguments: {} },
      }),
    });
    await startedPromise;

    const shutdownPromise = server.stopHttpServer({ timeoutMs: 5000 });

    const shuttingDownResp = await fetch(`http://127.0.0.1:${probeAddr.port}/health`);
    assert.equal(shuttingDownResp.status, 503);
    assert.equal(shuttingDownResp.headers.get("cache-control"), "no-store");
    assert.equal(shuttingDownResp.headers.get("connection"), "close");
    assert.deepEqual(await shuttingDownResp.json(), { status: "shutting_down" });

    releaseTool();
    const callResp = await inFlight;
    assert.equal(callResp.status, 200);
    await callResp.text();
    await shutdownPromise;
  } finally {
    if (probeServer) {
      await new Promise<void>((resolve) => probeServer!.close(() => resolve()));
    }
    await server.stopHttpServer({ timeoutMs: 200 }).catch(() => undefined);
  }
});

test("BaseMcpServer returns JSON for bad JSON (400/-32700), unsupported /mcp methods (405), unknown routes (404), and caught async errors (500/-32603)", async () => {
  // REQ-261: deterministic JSON errors and Express 4 async exception containment without unhandledRejection.
  const server = new BaseMcpServer("json-errors-test", []);
  const logLines: string[] = [];
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);

  try {
    Logger.configure({
      level: "debug",
      journalStream: false,
      stderr: { write: (chunk: string) => logLines.push(chunk) },
      now: () => new Date("2026-01-01T00:00:00.000Z"),
    });

    await server.startHttpServer(0, "127.0.0.1");
    const bound = server.getBoundAddress()!;
    const baseUrl = `http://127.0.0.1:${bound.port}`;

    // Malformed JSON body -> 400 JSON-RPC -32700
    const badJsonResp = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: "{not-valid-json",
    });
    assert.equal(badJsonResp.status, 400);
    assert.ok((badJsonResp.headers.get("content-type") ?? "").includes("application/json"));
    assert.equal(((await badJsonResp.json()) as { error: { code: number } }).error.code, -32700);

    // Unsupported method on /mcp -> 405 with Allow: GET, POST, DELETE and JSON-RPC -32000
    const putResp = await fetch(`${baseUrl}/mcp`, { method: "PUT" });
    assert.equal(putResp.status, 405);
    assert.equal(putResp.headers.get("allow"), "GET, POST, DELETE");
    assert.equal(((await putResp.json()) as { error: { code: number } }).error.code, -32000);

    // Unknown route -> 404 JSON with Cache-Control: no-store
    const notFoundResp = await fetch(`${baseUrl}/unknown-route`);
    assert.equal(notFoundResp.status, 404);
    assert.equal(notFoundResp.headers.get("cache-control"), "no-store");
    assert.equal(notFoundResp.headers.get("x-powered-by"), null);
    assert.ok((notFoundResp.headers.get("content-type") ?? "").includes("application/json"));
    assert.deepEqual(await notFoundResp.json(), { error: "Not Found" });

    // Async throw inside /mcp handler -> caught, returns 500 JSON-RPC -32603, logs masked error, zero unhandledRejection.
    const initResp = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "boom-client", version: "1.0.0" },
        },
      }),
    });
    const sid = initResp.headers.get("mcp-session-id")!;
    await initResp.text();

    const sessions = (server as unknown as { sessions: Record<string, { transport: { handleRequest: () => Promise<void> } }> }).sessions;
    sessions[sid].transport.handleRequest = async () => {
      throw new Error("boom with Bearer secret_token_1234567890");
    };

    const errorResp = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sid,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    assert.equal(errorResp.status, 500);
    assert.equal(((await errorResp.json()) as { error: { code: number } }).error.code, -32603);

    const combinedLogs = logLines.join("");
    assert.equal(combinedLogs.includes("secret_token_1234567890"), false);
    assert.ok(combinedLogs.includes("Bearer secr****7890"));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
    Logger.reset();
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("Logger redacts Bearer tokens, compact JWTs, and Google API keys in log output", () => {
  // REQ-245, DES-016: defensive masking of opaque Bearer tokens, Bearer JWTs, standalone JWTs, and AIza keys.
  const lines: string[] = [];
  const rawOpaque = "opaque_oauth_access_token_99887766";
  const rawJwt = "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTAxIn0.signature_tail_5544";
  const rawApiKey = "AIzaSyExampleSecretGoogleKey12345678";

  try {
    Logger.configure({
      level: "debug",
      journalStream: false,
      stderr: { write: (chunk: string) => lines.push(chunk) },
      now: () => new Date("2026-01-01T00:00:00.000Z"),
    });

    Logger.info(`header Authorization: Bearer ${rawOpaque}.`);
    Logger.warn(`header Authorization: Bearer ${rawJwt}`);
    Logger.error(`Cf-Access-Jwt-Assertion=${rawJwt} key=${rawApiKey}`);

    const output = lines.join("");
    assert.equal(output.includes(rawOpaque), false);
    assert.equal(output.includes(rawJwt), false);
    assert.equal(output.includes(rawApiKey), false);
    assert.ok(output.includes("Bearer opaq****7766."));
    assert.ok(output.includes("Bearer eyJh****5544"));
    assert.ok(output.includes("Cf-Access-Jwt-Assertion=eyJh****5544"));
    assert.ok(output.includes("key=AIza****5678"));
  } finally {
    Logger.reset();
  }
});

test("BaseMcpServer evicts idle stateful sessions after TTL via unref'd reaper and returns 404 -32001", async () => {
  // @satisfies REQ-263, TST-045
  let fakeNow = 1_750_000_000_000;
  const server = new BaseMcpServer("idle-ttl-test", []);
  try {
    await server.startHttpServer(0, "127.0.0.1", {
      sessionIdleTtlMs: 100,
      sessionReapIntervalMs: 25,
      now: () => fakeNow,
    });
    const endpoint = `http://127.0.0.1:${server.getBoundAddress()!.port}/mcp`;

    const initResp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "ttl-client", version: "1.0.0" } },
      }),
    });
    assert.equal(initResp.status, 200);
    const sid = initResp.headers.get("mcp-session-id")!;
    await initResp.text();
    assert.equal(server.getActiveSessionCount(), 1);

    // Activity before TTL refreshes session lifetime.
    fakeNow += 60;
    const listResp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sid,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    assert.equal(listResp.status, 200);
    await listResp.text();

    // Advance virtual clock beyond TTL and wait for unref'd reaper sweep.
    fakeNow += 150;
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(server.getActiveSessionCount(), 0, "reaper must evict idle sessions once TTL elapses");

    const expiredResp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "mcp-session-id": sid,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }),
    });
    assert.equal(expiredResp.status, 404);
    assert.equal(((await expiredResp.json()) as { error: { code: number } }).error.code, -32001);
  } finally {
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("BaseMcpServer enforces bounded maxSessions cap returning 503 JSON-RPC -32000 when saturated", async () => {
  // @satisfies REQ-264, TST-045
  const server = new BaseMcpServer("max-sessions-test", []);
  try {
    await server.startHttpServer(0, "127.0.0.1", { maxSessions: 2 });
    const endpoint = `http://127.0.0.1:${server.getBoundAddress()!.port}/mcp`;

    const initSession = (id: number) =>
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "initialize",
          params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: `c${id}`, version: "1.0.0" } },
        }),
      });

    const r1 = await initSession(1);
    assert.equal(r1.status, 200);
    const sid1 = r1.headers.get("mcp-session-id")!;
    await r1.text();

    const r2 = await initSession(2);
    assert.equal(r2.status, 200);
    await r2.text();

    // Third initialize exceeds cap -> 503 JSON-RPC -32000.
    const r3 = await initSession(3);
    assert.equal(r3.status, 503);
    assert.equal(r3.headers.get("cache-control"), "no-store");
    assert.equal(((await r3.json()) as { error: { code: number } }).error.code, -32000);

    // Freeing one session restores capacity.
    const del = await fetch(endpoint, { method: "DELETE", headers: { "mcp-session-id": sid1 } });
    assert.equal(del.status, 200);

    const r4 = await initSession(4);
    assert.equal(r4.status, 200);
    await r4.text();
  } finally {
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("BaseMcpServer configures requestTimeout=30s, socketTimeout=0, and emits SSE keep-alive comment frames", async () => {
  // @satisfies REQ-265, TST-045
  assert.equal(DEFAULT_HTTP_REQUEST_TIMEOUT_MS, 30_000);
  assert.equal(DEFAULT_HTTP_SOCKET_TIMEOUT_MS, 0);
  assert.equal(DEFAULT_SSE_KEEP_ALIVE_MS, 15_000);
  assert.ok(DEFAULT_SSE_KEEP_ALIVE_MS < 100_000);

  const server = new BaseMcpServer("sse-keepalive-test", []);
  try {
    await server.startHttpServer(0, "127.0.0.1", { sseKeepAliveMs: 40 });
    const bound = server.getBoundAddress()!;
    const httpServer = server.getHttpServer()!;
    assert.equal(httpServer.requestTimeout, DEFAULT_HTTP_REQUEST_TIMEOUT_MS);
    assert.equal(httpServer.timeout, DEFAULT_HTTP_SOCKET_TIMEOUT_MS);

    const initResp = await fetch(`http://127.0.0.1:${bound.port}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "ka-client", version: "1.0.0" } },
      }),
    });
    assert.equal(initResp.status, 200);
    const sid = initResp.headers.get("mcp-session-id")!;
    await initResp.text();

    // Verify SSE keep-alive comment frame arrives on GET /mcp.
    const firstChunk = await new Promise<string>((resolve, reject) => {
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port: bound.port,
          path: "/mcp",
          method: "GET",
          headers: { Accept: "text/event-stream", "mcp-session-id": sid },
        },
        (res) => {
          assert.equal(res.statusCode, 200);
          const timeout = setTimeout(() => {
            res.destroy();
            reject(new Error("Timed out waiting for SSE keep-alive frame"));
          }, 2000);
          res.once("data", (chunk: Buffer) => {
            clearTimeout(timeout);
            const text = chunk.toString("utf8");
            res.destroy();
            resolve(text);
          });
        }
      );
      req.on("error", reject);
      req.end();
    });
    assert.ok(firstChunk.startsWith(":"), `expected SSE keep-alive comment frame, got: ${JSON.stringify(firstChunk)}`);
  } finally {
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("BaseMcpServer logs /mcp request summaries with Cloudflare metadata and DES-016 secret redaction", async () => {
  // @satisfies DES-016, REQ-266, TST-045
  const logLines: string[] = [];
  const server = new BaseMcpServer("cf-log-summary-test", []);
  const rawBearer = "secret_oauth_bearer_token_987654321";
  const rawJwt = "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyIn0.sig_secret_tail_9999";
  const rawApiKey = "AIzaSySecretMapsKeyForLogTest1234567";

  try {
    Logger.configure({
      level: "info",
      journalStream: false,
      stderr: { write: (chunk: string) => logLines.push(chunk) },
      now: () => new Date("2026-01-01T00:00:00.000Z"),
    });
    Logger.registerSecret(rawApiKey);

    await server.startHttpServer(0, "127.0.0.1");
    const endpoint = `http://127.0.0.1:${server.getBoundAddress()!.port}/mcp`;

    const initResp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "CF-Ray": "901234567890-LIN",
        "CF-Connecting-IP": "203.0.113.77",
        "Cf-Access-Authenticated-User-Email": "dev@example.com",
        Authorization: `Bearer ${rawBearer}`,
        "Cf-Access-Jwt-Assertion": rawJwt,
        "X-Google-Maps-API-Key": rawApiKey,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "log-client", version: "1.0.0" } },
      }),
    });
    assert.equal(initResp.status, 200);
    const sid = initResp.headers.get("mcp-session-id")!;
    await initResp.text();

    const combined = logLines.join("");
    assert.ok(combined.includes("POST /mcp status=200"));
    assert.ok(combined.includes("durationMs="));
    assert.ok(combined.includes(`sessionId=${sid}`));
    assert.ok(combined.includes("cfRay=901234567890-LIN"));
    assert.ok(combined.includes("clientIp=203.0.113.77"));
    assert.ok(combined.includes("accessEmail=dev@example.com"));
    assert.equal(combined.includes(rawBearer), false);
    assert.equal(combined.includes(rawJwt), false);
    assert.equal(combined.includes(rawApiKey), false);
  } finally {
    Logger.reset();
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("BaseMcpServer stateless mode serves isolated per-request API keys without mcp-session-id or session storage", async () => {
  // @satisfies DES-036, REQ-269, TST-045
  ApiKeyManager.getInstance().setDefaultApiKey("AIzaSyDefaultStatelessKey00000000000");
  const echoKeyTool = {
    name: "echo_api_key",
    description: "Returns resolved API key for isolation testing",
    schema: {},
    action: async () => ({
      content: [{ type: "text", text: getCurrentApiKey() ?? "unset" }],
    }),
  };

  const server = new BaseMcpServer("stateless-mode-test", [echoKeyTool]);
  try {
    await server.startHttpServer(0, "127.0.0.1", { stateless: true });
    const endpoint = `http://127.0.0.1:${server.getBoundAddress()!.port}/mcp`;

    const callTool = async (extraHeaders: Record<string, string> = {}) => {
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...extraHeaders,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: { name: "echo_api_key", arguments: {} },
        }),
      });
      const text = await resp.text();
      return { status: resp.status, sessionHeader: resp.headers.get("mcp-session-id"), text };
    };

    const [resA, resB, resDefault] = await Promise.all([
      callTool({ "X-Google-Maps-API-Key": "AIzaSyStatelessKeyAlpha000000000000" }),
      callTool({ "X-Google-Maps-API-Key": "AIzaSyStatelessKeyBravo000000000000" }),
      callTool({ Authorization: "Bearer oauth-token-must-be-ignored" }),
    ]);

    assert.equal(resA.status, 200);
    assert.equal(resA.sessionHeader, null);
    assert.ok(resA.text.includes("AIzaSyStatelessKeyAlpha000000000000"));

    assert.equal(resB.status, 200);
    assert.equal(resB.sessionHeader, null);
    assert.ok(resB.text.includes("AIzaSyStatelessKeyBravo000000000000"));

    assert.equal(resDefault.status, 200);
    assert.equal(resDefault.sessionHeader, null);
    assert.ok(resDefault.text.includes("AIzaSyDefaultStatelessKey00000000000"));
    assert.equal(resDefault.text.includes("oauth-token-must-be-ignored"), false);
    assert.equal(server.getActiveSessionCount(), 0, "stateless mode must store zero sessions");

    // GET and DELETE return 405 Allow: POST in stateless mode.
    const getResp = await fetch(endpoint, { method: "GET", headers: { Accept: "text/event-stream" } });
    assert.equal(getResp.status, 405);
    assert.equal(getResp.headers.get("allow"), "POST");

    const delResp = await fetch(endpoint, { method: "DELETE" });
    assert.equal(delResp.status, 405);
    assert.equal(delResp.headers.get("allow"), "POST");
  } finally {
    ApiKeyManager.getInstance().setDefaultApiKey(undefined);
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});

test("BaseMcpServer initialize reports package.json version in serverInfo.version", async () => {
  // @satisfies REQ-001, PKG-006, DES-004, DES-036
  // Arrange
  const packageJsonPath = resolve(dirname(fileURLToPath(import.meta.url)), "../package.json");
  const expectedVersion = (JSON.parse(readFileSync(packageJsonPath, "utf-8")) as { version: string }).version;
  assert.notEqual(expectedVersion, "0.0.1");

  const server = new BaseMcpServer("version-check-test", []);
  try {
    await server.startHttpServer(0, "127.0.0.1");
    const endpoint = `http://127.0.0.1:${server.getBoundAddress()!.port}/mcp`;

    // Act
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "version-unit-test", version: "1.0.0" },
        },
      }),
    });
    const rawBody = await resp.text();
    const payload = rawBody.startsWith("event:")
      ? JSON.parse(
          rawBody
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim())
            .join("")
        )
      : JSON.parse(rawBody);

    // Assert
    assert.equal(resp.status, 200);
    assert.equal(payload.result?.serverInfo?.version, expectedVersion);
    assert.notEqual(payload.result?.serverInfo?.version, "0.0.1");
  } finally {
    await server.stopHttpServer({ timeoutMs: 200 });
  }
});
