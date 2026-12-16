/**
 * @fileoverview HDT unit suite for API key resolution priority, Authorization header ignoring, and per-session key isolation.
 * @satisfies DES-005, REQ-005, REQ-006, REQ-016, REQ-017, REQ-018, REQ-251, TST-007, TST-044
 */

import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import test from "node:test";
import type { Request } from "express";
import { BaseMcpServer } from "../src/core/BaseMcpServer.js";
import { ApiKeyManager } from "../src/utils/apiKeyManager.js";
import { getCurrentApiKey } from "../src/utils/requestContext.js";

interface Session {
  id?: string;
  nextRequestId: number;
}

const SAMPLE_JWT = "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.signature_segment_9876";

function makeFakeRequest(headers: Record<string, string | string[] | undefined>): Request {
  return { headers } as unknown as Request;
}

test("ApiKeyManager ignores Authorization Bearer tokens and resolves X-Google-Maps-API-Key -> session -> default", () => {
  const manager = ApiKeyManager.getInstance();
  try {
    manager.setDefaultApiKey("DEFAULT_CONFIG_KEY");

    // Authorization Bearer (opaque or JWT) MUST be ignored (DES-005, REQ-017).
    const opaqueBearerReq = makeFakeRequest({ authorization: "Bearer opaque_oauth_access_token_12345" });
    const jwtBearerReq = makeFakeRequest({ authorization: `Bearer ${SAMPLE_JWT}` });
    assert.equal(manager.getHeaderApiKey(opaqueBearerReq), undefined);
    assert.equal(manager.getHeaderApiKey(jwtBearerReq), undefined);
    assert.equal(manager.getApiKey(opaqueBearerReq), "DEFAULT_CONFIG_KEY");
    assert.equal(manager.getApiKey(jwtBearerReq), "DEFAULT_CONFIG_KEY");
    assert.equal(manager.getApiKey(jwtBearerReq, "SESSION_KEY"), "SESSION_KEY");

    // Without default or session key, Bearer alone resolves nothing.
    manager.setDefaultApiKey(undefined);
    assert.equal(manager.getApiKey(opaqueBearerReq), undefined);
    assert.equal(manager.getApiKey(jwtBearerReq), undefined);

    // X-Google-Maps-API-Key trims string / string[] and ignores blank values (REQ-016).
    manager.setDefaultApiKey("DEFAULT_CONFIG_KEY");
    assert.equal(
      manager.getHeaderApiKey(makeFakeRequest({ "x-google-maps-api-key": "  HEADER_EXPLICIT_KEY  " })),
      "HEADER_EXPLICIT_KEY"
    );
    assert.equal(
      manager.getHeaderApiKey(makeFakeRequest({ "x-google-maps-api-key": ["   ", " ARRAY_HEADER_KEY "] })),
      "ARRAY_HEADER_KEY"
    );
    assert.equal(manager.getHeaderApiKey(makeFakeRequest({ "x-google-maps-api-key": "   " })), undefined);
    assert.equal(
      manager.getApiKey(
        makeFakeRequest({
          "x-google-maps-api-key": "HEADER_OVERRIDE_KEY",
          authorization: `Bearer ${SAMPLE_JWT}`,
        }),
        "SESSION_KEY"
      ),
      "HEADER_OVERRIDE_KEY"
    );
  } finally {
    manager.setDefaultApiKey(undefined);
  }
});

test("HTTP sessions retain distinct API keys when a server default is configured", async () => {
  ApiKeyManager.getInstance().setDefaultApiKey("GLOBAL_DEFAULT_TEST_KEY");

  const mcpServer = new BaseMcpServer("api-key-isolation-test", [
    {
      name: "current_api_key",
      description: "Returns the current request's test key",
      schema: {},
      action: async () => ({
        content: [{ type: "text" as const, text: getCurrentApiKey() ?? "<missing>" }],
      }),
    },
  ]);

  try {
    await mcpServer.startHttpServer(0, "127.0.0.1");
    const httpServer = (mcpServer as unknown as { httpServer: Server }).httpServer;
    if (!httpServer.listening) await once(httpServer, "listening");
    const address = httpServer.address();
    assert(address && typeof address !== "string");
    const endpoint = `http://127.0.0.1:${address.port}/mcp`;

    async function request(session: Session, method: string, params: object, key?: string) {
      const requestId = session.nextRequestId++;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      };
      if (session.id) headers["mcp-session-id"] = session.id;
      if (key) headers["X-Google-Maps-API-Key"] = key;

      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
      });
      assert.equal(response.status, 200);
      session.id = response.headers.get("mcp-session-id") ?? session.id;
      const body = await response.text();
      const messages = body
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => JSON.parse(line.slice(6)));
      return messages.find((message) => message.id === requestId);
    }

    async function initialize(session: Session, key?: string) {
      const result = await request(
        session,
        "initialize",
        {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "api-key-isolation-test", version: "1.0.0" },
        },
        key
      );
      assert(result?.result);
      assert(session.id);
    }

    async function currentKey(session: Session, key?: string): Promise<string> {
      const result = await request(session, "tools/call", { name: "current_api_key", arguments: {} }, key);
      assert.equal(result?.result?.isError, undefined);
      return result.result.content[0].text;
    }

    const alice: Session = { nextRequestId: 1 };
    const bob: Session = { nextRequestId: 1 };
    const defaultSession: Session = { nextRequestId: 1 };
    await Promise.all([
      initialize(alice, "ALICE_TEST_KEY"),
      initialize(bob, "BOB_TEST_KEY"),
      initialize(defaultSession),
    ]);
    assert.notEqual(alice.id, bob.id);

    assert.deepEqual(await Promise.all([currentKey(alice), currentKey(bob)]), ["ALICE_TEST_KEY", "BOB_TEST_KEY"]);
    assert.equal(await currentKey(defaultSession), "GLOBAL_DEFAULT_TEST_KEY");

    assert.equal(await currentKey(alice, "ALICE_ROTATED_TEST_KEY"), "ALICE_ROTATED_TEST_KEY");
    assert.deepEqual(await Promise.all([currentKey(alice), currentKey(bob)]), [
      "ALICE_ROTATED_TEST_KEY",
      "BOB_TEST_KEY",
    ]);
  } finally {
    ApiKeyManager.getInstance().setDefaultApiKey(undefined);
    await mcpServer.stopHttpServer();
  }
});

test("HTTP sessions ignore Authorization Bearer/JWT headers and keyless sessions inherit live default reloads", async () => {
  ApiKeyManager.getInstance().setDefaultApiKey("DEFAULT_KEY_V1");

  const mcpServer = new BaseMcpServer("oauth-bearer-isolation-test", [
    {
      name: "current_api_key",
      description: "Returns the current request's test key",
      schema: {},
      action: async () => ({
        content: [{ type: "text" as const, text: getCurrentApiKey() ?? "<missing>" }],
      }),
    },
  ]);

  try {
    await mcpServer.startHttpServer(0, "127.0.0.1");
    const bound = mcpServer.getBoundAddress();
    assert.ok(bound !== null);
    const endpoint = `http://127.0.0.1:${bound.port}/mcp`;

    async function rpcCall(
      session: Session,
      method: string,
      params: object,
      extraHeaders: Record<string, string> = {}
    ) {
      const requestId = session.nextRequestId++;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...extraHeaders,
      };
      if (session.id) headers["mcp-session-id"] = session.id;

      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
      });
      assert.equal(response.status, 200);
      session.id = response.headers.get("mcp-session-id") ?? session.id;
      const body = await response.text();
      const messages = body
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => JSON.parse(line.slice(6)));
      return messages.find((message) => message.id === requestId);
    }

    const oauthSession: Session = { nextRequestId: 1 };
    const pinnedSession: Session = { nextRequestId: 1 };

    // Initialize keyless session carrying an OAuth 2.1 Bearer JWT (REQ-017).
    await rpcCall(
      oauthSession,
      "initialize",
      {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "oauth-client", version: "1.0.0" },
      },
      { Authorization: `Bearer ${SAMPLE_JWT}` }
    );
    assert.ok(oauthSession.id);

    // Initialize session with an explicit X-Google-Maps-API-Key plus a Bearer header.
    await rpcCall(
      pinnedSession,
      "initialize",
      {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "pinned-client", version: "1.0.0" },
      },
      {
        "X-Google-Maps-API-Key": "PINNED_SESSION_KEY",
        Authorization: "Bearer opaque_token_should_be_ignored",
      }
    );
    assert.ok(pinnedSession.id);

    // OAuth Bearer tokens (opaque and JWT) MUST NOT leak or override the effective API key.
    const oauthCall1 = await rpcCall(
      oauthSession,
      "tools/call",
      { name: "current_api_key", arguments: {} },
      { Authorization: "Bearer opaque_token_should_be_ignored" }
    );
    assert.equal(oauthCall1.result.content[0].text, "DEFAULT_KEY_V1");

    const pinnedCall1 = await rpcCall(
      pinnedSession,
      "tools/call",
      { name: "current_api_key", arguments: {} },
      { Authorization: `Bearer ${SAMPLE_JWT}` }
    );
    assert.equal(pinnedCall1.result.content[0].text, "PINNED_SESSION_KEY");

    // Simulate SIGHUP live reload of the default API key (REQ-006, REQ-251):
    // keyless session dynamically picks up DEFAULT_KEY_V2; pinned session retains PINNED_SESSION_KEY.
    ApiKeyManager.getInstance().setDefaultApiKey("DEFAULT_KEY_V2");

    const oauthCall2 = await rpcCall(
      oauthSession,
      "tools/call",
      { name: "current_api_key", arguments: {} },
      { Authorization: `Bearer ${SAMPLE_JWT}` }
    );
    assert.equal(oauthCall2.result.content[0].text, "DEFAULT_KEY_V2");

    const pinnedCall2 = await rpcCall(pinnedSession, "tools/call", { name: "current_api_key", arguments: {} });
    assert.equal(pinnedCall2.result.content[0].text, "PINNED_SESSION_KEY");
  } finally {
    ApiKeyManager.getInstance().setDefaultApiKey(undefined);
    await mcpServer.stopHttpServer();
  }
});
