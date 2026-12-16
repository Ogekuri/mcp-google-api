/**
 * @fileoverview HDT unit suite for generic MCP-client snippet generation.
 * @details Verifies stdio (`npx`, `node`, `bin`), Streamable HTTP (`--host`/`--port` and
 * `--url`), and invalid URL rejection without CLI-agent targets, embedded keys, or file
 * writes (TST-014, TST-047).
 * @satisfies PRJ-010, REQ-092, REQ-093, REQ-270, TST-014, TST-047
 */

import assert from "node:assert/strict";
import test from "node:test";
import { renderClientSnippet } from "../src/utils/clientSnippets.js";

const originalArgv1 = process.argv[1];
process.argv[1] = "snippet-unit-test";
const { runSnippetCommand } = await import("../src/cli.js");
process.argv[1] = originalArgv1;

test("default snippet renders a valid JSON npx stdio registration without key material", () => {
  const snippet = renderClientSnippet();
  const parsed = JSON.parse(snippet.json) as {
    mcpServers: Record<string, { command: string; args: string[]; env?: Record<string, string> }>;
  };
  const entry = parsed.mcpServers["mcp-google-api"];
  assert.equal(entry.command, "npx");
  assert.deepEqual(entry.args, ["-y", "mcp-google-api", "start", "--stdio"]);
  assert.equal(entry.env, undefined);
  assert.equal(snippet.json.includes("API_KEY"), false);
  assert.ok(snippet.notes.some((note) => note.includes("never writes or edits configuration files")));
  assert.ok(snippet.notes.some((note) => note.includes("api-key")));
});

test("node launcher requires a command path and embeds it when provided", () => {
  assert.throws(() => renderClientSnippet({ launcher: "node" }), /--launcher node requires --command/);

  const snippet = renderClientSnippet({ launcher: "node", commandPath: "/abs/path/dist/cli.js" });
  const parsed = JSON.parse(snippet.json) as {
    mcpServers: Record<string, { command: string; args: string[] }>;
  };
  assert.equal(parsed.mcpServers["mcp-google-api"].command, "node");
  assert.deepEqual(parsed.mcpServers["mcp-google-api"].args, ["/abs/path/dist/cli.js", "start", "--stdio"]);
});

test("bin launcher renders the installed binary command", () => {
  const snippet = renderClientSnippet({ launcher: "bin" });
  const parsed = JSON.parse(snippet.json) as {
    mcpServers: Record<string, { command: string; args: string[] }>;
  };
  assert.equal(parsed.mcpServers["mcp-google-api"].command, "mcp-google-api");
  assert.deepEqual(parsed.mcpServers["mcp-google-api"].args, ["start", "--stdio"]);
});

test("http transport renders the /mcp URL with host and port overrides", () => {
  const defaultSnippet = JSON.parse(renderClientSnippet({ transport: "http" }).json) as {
    mcpServers: Record<string, { url: string }>;
  };
  assert.equal(defaultSnippet.mcpServers["mcp-google-api"].url, "http://127.0.0.1:3000/mcp");

  const customSnippet = JSON.parse(
    renderClientSnippet({ transport: "http", host: "10.0.0.1", port: 8123 }).json
  ) as { mcpServers: Record<string, { url: string }> };
  assert.equal(customSnippet.mcpServers["mcp-google-api"].url, "http://10.0.0.1:8123/mcp");
});

test("both generic transports produce parseable JSON with notes and no key material", () => {
  for (const transport of ["stdio", "http"] as const) {
    const snippet = renderClientSnippet({ transport });
    const parsed = JSON.parse(snippet.json) as { mcpServers: Record<string, unknown> };
    assert.ok(parsed.mcpServers["mcp-google-api"] !== undefined, `${transport} entry missing`);
    assert.ok(snippet.notes.length > 0);
    assert.equal(snippet.json.includes("API_KEY"), false);
  }
});

test("http transport with --url renders remote Cloudflare Tunnel endpoint and rejects invalid URLs", () => {
  // @satisfies REQ-270, TST-047
  const remoteSnippet = renderClientSnippet({
    transport: "http",
    url: "https://maps.example.com/mcp",
  });
  const parsedHttps = JSON.parse(remoteSnippet.json) as {
    mcpServers: Record<string, { url: string }>;
  };
  assert.equal(parsedHttps.mcpServers["mcp-google-api"].url, "https://maps.example.com/mcp");
  assert.equal(remoteSnippet.json.includes("API_KEY"), false);
  assert.ok(remoteSnippet.notes.some((note) => note.includes("https://maps.example.com/mcp")));

  const httpSnippet = renderClientSnippet({
    transport: "http",
    url: "http://10.0.0.5:3100/mcp",
  });
  const parsedHttp = JSON.parse(httpSnippet.json) as {
    mcpServers: Record<string, { url: string }>;
  };
  assert.equal(parsedHttp.mcpServers["mcp-google-api"].url, "http://10.0.0.5:3100/mcp");

  // CLI command wrapper routes valid remote URL JSON to stdout and exits 0.
  let stdout = "";
  let stderr = "";
  const okCode = runSnippetCommand(
    { transport: "http", url: "https://maps.example.com/mcp" },
    {
      stdout: { write: (chunk: string) => { stdout += chunk; } },
      stderr: { write: (chunk: string) => { stderr += chunk; } },
    }
  );
  assert.equal(okCode, 0);
  assert.equal((JSON.parse(stdout) as { mcpServers: Record<string, { url: string }> }).mcpServers["mcp-google-api"].url, "https://maps.example.com/mcp");
  assert.ok(stderr.includes("[snippet]"));

  // Invalid URLs throw from renderClientSnippet and return exit code 1 on stderr via runSnippetCommand.
  const invalidUrls = [
    "",
    "   ",
    "not-a-url",
    "ftp://maps.example.com/mcp",
    "javascript:alert(1)",
    "https://user:pass@maps.example.com/mcp",
  ];
  for (const invalidUrl of invalidUrls) {
    assert.throws(() => renderClientSnippet({ transport: "http", url: invalidUrl }), /Invalid --url/);
    let errOut = "";
    let stdOut = "";
    const code = runSnippetCommand(
      { transport: "http", url: invalidUrl },
      {
        stdout: { write: (chunk: string) => { stdOut += chunk; } },
        stderr: { write: (chunk: string) => { errOut += chunk; } },
      }
    );
    assert.equal(code, 1);
    assert.equal(stdOut, "");
    assert.match(errOut, /Invalid --url/);
  }
});
