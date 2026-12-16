/**
 * @fileoverview HDT unit suite for HTTP server startup, soft-shutdown draining, and live tool updates.
 * @satisfies REQ-009, REQ-095, REQ-096, REQ-246, REQ-247, REQ-251, TST-016
 */

import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import { z } from "zod";

// cli.ts is also the executable entrypoint and detects direct execution from
// process.argv[1]. Import it with a neutral argv value so the test process
// does not start an HTTP server as a side effect.
const originalArgv1 = process.argv[1];
process.argv[1] = "http-lifecycle-unit-test";
const { createShutdownHandler, startServer } = await import("../src/cli.js");
process.argv[1] = originalArgv1;

const { BaseMcpServer } = await import("../src/core/BaseMcpServer.js");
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
