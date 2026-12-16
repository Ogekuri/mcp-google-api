/**
 * @fileoverview HDT unit suite for the MCP launcher binding of every CLI target.
 * @details Covers global launcher resolution in both path forms (REQ-114,
 * REQ-234, REQ-238), entrypoint classification of source checkouts and npm
 * `_npx` caches (REQ-235), refusal without any configuration write (REQ-236),
 * legacy `npx` entry migration (REQ-232, REQ-233), the OpenCode V2 entry
 * written at `mcp.servers.<name>` with the deprecated `mcp.<name>` entry
 * removed (REQ-112, REQ-114, REQ-115, REQ-232), the `show` Launcher column
 * and OK/STALE status of every stored shape (REQ-118, REQ-237, REQ-241), and
 * the TOML binding reader. Every test runs against temporary roots with
 * injected child-process and filesystem seams, so no real npm installation,
 * user path, or network endpoint is touched.
 * @satisfies TST-036, TST-037
 */

import assert from "node:assert/strict";
import test from "node:test";
import type { spawnSync, SpawnSyncReturns } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  GLOBAL_INSTALL_REMEDIATION,
  compareServerRegistration,
  describeEntrypointBinding,
  formatServerRegistration,
  resolveInstalledLauncher,
  toAbsoluteRegistration,
} from "../src/utils/installedLauncher.js";
import { installEnabledCliResources, uninstallEnabledCliResources } from "../src/utils/cliInstaller.js";
import {
  CLI_TARGETS,
  applyServerRegistration,
  readServerRegistration,
  readStoredServerRegistration,
} from "../src/utils/cliTargets.js";
import { buildCliShowReport } from "../src/utils/cliShow.js";
import { saveCliSettings } from "../src/utils/cliSettings.js";
import type { CliTargetId, McpServerRegistration } from "../src/utils/cliTargets.js";

/** @brief Global prefix returned by the injected `npm prefix -g` stub. */
const GLOBAL_PREFIX = "/opt/npm-global";

/** @brief Global launcher path derived from the injected prefix on POSIX. */
const GLOBAL_LAUNCHER = join(
  GLOBAL_PREFIX,
  "lib",
  "node_modules",
  "mcp-google-api",
  "bin",
  "mcp-google-api.mjs"
);

/** @brief Injected Node.js executable used as the registration command. */
const NODE_EXECUTABLE = "/opt/node/bin/node";

/** @brief Absolute launcher shared by the OpenCode V2 assertions. */
const ABSOLUTE_LAUNCHER: McpServerRegistration = {
  command: NODE_EXECUTABLE,
  args: [GLOBAL_LAUNCHER, "start", "--stdio"],
};

/** @brief Home root hosting the npm global prefix and the Node.js executable of the home-reference fixture. */
const IN_HOME_ROOT = "/home/tester";

/** @brief npm global prefix located inside `IN_HOME_ROOT`. */
const IN_HOME_PREFIX = join(IN_HOME_ROOT, ".npm-global");

/** @brief Node.js executable located inside `IN_HOME_ROOT`. */
const IN_HOME_NODE = join(IN_HOME_ROOT, ".nvm", "versions", "node", "v24", "bin", "node");

/** @brief Global launcher path derived from `IN_HOME_PREFIX` on POSIX. */
const IN_HOME_LAUNCHER = join(
  IN_HOME_PREFIX,
  "lib",
  "node_modules",
  "mcp-google-api",
  "bin",
  "mcp-google-api.mjs"
);

/** @brief Targets whose `{ command, args }` registration MUST stay unchanged by the OpenCode V2 entry. */
const COMMAND_ARGS_TARGETS: readonly CliTargetId[] = [
  "antigravity",
  "claude",
  "codex",
  "copilot",
  "openclaw",
  "pi",
];

/**
 * @brief Build a `spawnSync` stub reporting one npm global prefix.
 * @param prefix {string | undefined} Prefix to report; undefined fails the child.
 * @return {typeof spawnSync} Stub compatible with the injected dependency surface.
 * @note Deterministic; no child process is spawned.
 */
function createPrefixSpawnStub(prefix: string | undefined): typeof spawnSync {
  const stub = (): SpawnSyncReturns<string> => ({
    pid: 4242,
    output: ["", prefix ?? "", ""],
    stdout: prefix === undefined ? "" : `${prefix}\n`,
    stderr: "",
    status: prefix === undefined ? 1 : 0,
    signal: null,
  });
  return stub as unknown as typeof spawnSync;
}

/**
 * @brief Build an isolated home with the given CLIs enabled.
 * @details Persists the enabled CLI set, then returns the fixture roots. The
 * MCP configuration is written by each test through `applyServerRegistration`,
 * so legacy and absolute bindings stay explicit.
 * @param enabled {string[]} Enabled CLI names persisted in the temporary settings.
 * @return {{ root: string; home: string; mcpConfigPath: string }} Fixture paths.
 */
function createFixture(enabled: string[] = ["pi"]): {
  root: string;
  home: string;
  mcpConfigPath: string;
} {
  const root = mkdtempSync(join(tmpdir(), "mcp-google-api-binding-"));
  const home = join(root, "home");
  saveCliSettings({ enabled, apiKey: "", autoUpdate: true }, home);
  const configPath = CLI_TARGETS.pi.mcpConfigPath(home);
  mkdirSync(dirname(configPath), { recursive: true });
  return { root, home, mcpConfigPath: configPath };
}

/**
 * @brief Read the managed JSON registration entry of the fixture.
 * @param configPath {string} MCP configuration file path.
 * @return {McpServerRegistration | undefined} Stored entry.
 */
function readPiEntry(configPath: string): McpServerRegistration | undefined {
  const parsed = JSON.parse(readFileSync(configPath, "utf-8")) as {
    mcpServers?: Record<string, McpServerRegistration>;
  };
  return parsed.mcpServers?.["mcp-google-api"];
}

/**
 * @brief Seed the opencode configuration of a fixture with a JSON document.
 * @details Writes the document with the two-space serialization of the
 * production writer so byte comparisons stay meaningful.
 * @param home {string} Fixture home root.
 * @param document {Record<string, unknown>} Configuration document to persist.
 * @return {string} opencode configuration file path.
 */
function writeOpenCodeConfig(home: string, document: Record<string, unknown>): string {
  const configPath = CLI_TARGETS.opencode.mcpConfigPath(home);
  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(configPath, JSON.stringify(document, null, 2) + "\n", "utf-8");
  return configPath;
}

/**
 * @brief Read a JSON configuration document from disk.
 * @param configPath {string} Configuration file path.
 * @return {Record<string, unknown>} Parsed document.
 */
function readJsonDocument(configPath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(configPath, "utf-8")) as Record<string, unknown>;
}

/**
 * @brief Extract the opencode server row of the Installation Status table.
 * @details The status column sits on the first physical line of the row,
 * before any wrapped Launcher continuation line.
 * @param report {string} `show` report text.
 * @return {string} First physical line of the opencode server row.
 */
function findOpenCodeStatusRow(report: string): string {
  const statusTable = report.slice(report.indexOf("Installation Status"));
  const row = statusTable.split("\n").find((line) => line.includes("│ mcp-google-api │ opencode │"));
  assert.ok(row !== undefined, "the report must list the opencode server row");
  return row;
}

test("test_resolve_installed_launcher_binds_absolute_node_and_global_launcher", () => {
  const result = resolveInstalledLauncher({
    spawn: createPrefixSpawnStub(GLOBAL_PREFIX),
    existsSync: () => true,
    execPath: NODE_EXECUTABLE,
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.ok ? result.launcher : undefined, {
    command: NODE_EXECUTABLE,
    args: [GLOBAL_LAUNCHER, "start", "--stdio"],
  });
  assert.equal(result.ok ? result.launcherPath : undefined, GLOBAL_LAUNCHER);
});

test("test_resolve_installed_launcher_reports_remediation_when_global_root_unresolved", () => {
  const result = resolveInstalledLauncher({
    spawn: createPrefixSpawnStub(undefined),
    existsSync: () => true,
    execPath: NODE_EXECUTABLE,
  });

  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.error, new RegExp(GLOBAL_INSTALL_REMEDIATION.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("test_resolve_installed_launcher_reports_missing_global_launcher", () => {
  const result = resolveInstalledLauncher({
    spawn: createPrefixSpawnStub(GLOBAL_PREFIX),
    existsSync: () => false,
    execPath: NODE_EXECUTABLE,
  });

  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.error, /Global launcher not found/);
});

test("test_entrypoint_binding_rejects_source_checkout_and_npx_cache", () => {
  const identity = { realpathSync: (path: string): string => path };

  const checkoutError = describeEntrypointBinding("/home/user/repo/mcp-google-api", "/opt/npm-global/lib/node_modules/mcp-google-api", identity);
  assert.match(checkoutError ?? "", /npm install -g mcp-google-api@latest/);
  assert.match(checkoutError ?? "", /source checkout or an npm _npx cache copy/);

  const npxError = describeEntrypointBinding("/home/user/.npm/_npx/abc123/node_modules/mcp-google-api", "/opt/npm-global/lib/node_modules/mcp-google-api", identity);
  assert.match(npxError ?? "", /_npx/);

  const bound = describeEntrypointBinding("/opt/npm-global/lib/node_modules/mcp-google-api", "/opt/npm-global/lib/node_modules/mcp-google-api", identity);
  assert.equal(bound, undefined);
});

test("test_install_writes_absolute_launcher_and_replaces_legacy_npx_entry", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  const legacy: McpServerRegistration = { command: "npx", args: ["-y", "mcp-google-api", "start", "--stdio"] };
  applyServerRegistration(CLI_TARGETS.pi, "mcp-google-api", legacy, fixture.home);

  const launcher: McpServerRegistration = { command: NODE_EXECUTABLE, args: [GLOBAL_LAUNCHER, "start", "--stdio"] };
  const result = installEnabledCliResources({ home: fixture.home, launcher });

  assert.deepEqual(result.errors, []);
  assert.equal(result.summaries.length, 1);
  const entry = readPiEntry(fixture.mcpConfigPath);
  assert.ok(entry !== undefined, "registered entry must exist");
  assert.equal(entry.command, NODE_EXECUTABLE);
  assert.deepEqual(entry.args, [GLOBAL_LAUNCHER, "start", "--stdio"]);
  assert.equal(JSON.stringify(entry).includes("npx"), false);
});

test("test_install_persists_no_registration_when_launcher_unresolved", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  assert.throws(
    () =>
      installEnabledCliResources({
        home: fixture.home,
        launcherResolutionDeps: { spawn: createPrefixSpawnStub(undefined), existsSync: () => true },
      }),
    /npm install -g mcp-google-api@latest/
  );
  assert.equal(existsSync(fixture.mcpConfigPath), false);
});

test("test_show_marks_legacy_binding_stale_and_reports_resolved_launcher", (t) => {
  const fixture = createFixture();
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  const launcher: McpServerRegistration = { command: NODE_EXECUTABLE, args: [GLOBAL_LAUNCHER, "start", "--stdio"] };

  applyServerRegistration(CLI_TARGETS.pi, "mcp-google-api", { command: "npx", args: ["-y", "mcp-google-api", "start", "--stdio"] }, fixture.home);
  const staleReport = buildCliShowReport({ home: fixture.home, launcher });
  assert.match(staleReport, /Launcher/);
  assert.match(staleReport, /STALE/);
  assert.match(staleReport, /npx -y mcp-google-api start --stdio/);

  applyServerRegistration(CLI_TARGETS.pi, "mcp-google-api", launcher, fixture.home);
  const boundReport = buildCliShowReport({ home: fixture.home, launcher });
  assert.match(boundReport, /OK/);
  assert.equal(boundReport.includes("STALE"), false);
  assert.match(boundReport, /bin\/mcp-google-api\.mjs/);
  assert.match(boundReport, /start --stdio/);
});

test("test_compare_registration_and_format_entry", () => {
  const expected: McpServerRegistration = { command: NODE_EXECUTABLE, args: [GLOBAL_LAUNCHER, "start", "--stdio"] };

  assert.equal(compareServerRegistration(undefined, expected), "MISSING");
  assert.equal(compareServerRegistration(expected, undefined), "OK");
  assert.equal(compareServerRegistration(expected, expected), "OK");
  assert.equal(compareServerRegistration({ command: NODE_EXECUTABLE, args: [GLOBAL_LAUNCHER] }, expected), "STALE");
  assert.equal(formatServerRegistration(expected), `${NODE_EXECUTABLE} ${GLOBAL_LAUNCHER} start --stdio`);
  assert.equal(formatServerRegistration(undefined), "");
});

test("test_read_server_registration_reads_codex_toml_binding", (t) => {
  const fixture = createFixture(["codex"]);
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  const launcher: McpServerRegistration = { command: NODE_EXECUTABLE, args: [GLOBAL_LAUNCHER, "start", "--stdio"] };

  applyServerRegistration(CLI_TARGETS.codex, "mcp-google-api", launcher, fixture.home);
  const stored = readServerRegistration(CLI_TARGETS.codex, "mcp-google-api", fixture.home);

  assert.deepEqual(stored, launcher);
});

/**
 * @brief HDT: the resolver returns the home-referenced entry and its absolute twin.
 * @satisfies REQ-238, REQ-239, LIM-010
 */
test("test_resolve_installed_launcher_returns_home_referenced_and_absolute_entries", () => {
  // Arrange
  const resolutionDeps = {
    spawn: createPrefixSpawnStub(IN_HOME_PREFIX),
    existsSync: (): boolean => true,
    execPath: IN_HOME_NODE,
    home: IN_HOME_ROOT,
  };

  // Act
  const result = resolveInstalledLauncher(resolutionDeps);

  // Assert
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok ? result.launcher : undefined, {
    command: "~/.nvm/versions/node/v24/bin/node",
    args: ["~/.npm-global/lib/node_modules/mcp-google-api/bin/mcp-google-api.mjs", "start", "--stdio"],
  });
  assert.deepEqual(result.ok ? result.absoluteLauncher : undefined, {
    command: IN_HOME_NODE,
    args: [IN_HOME_LAUNCHER, "start", "--stdio"],
  });
});

/**
 * @brief HDT: home references expand back into absolute paths and absolute paths stay unchanged.
 * @satisfies REQ-238, LIM-010
 */
test("test_to_absolute_registration_expands_home_references", () => {
  // Arrange
  const homeReferenced: McpServerRegistration = {
    command: "~/.nvm/versions/node/v24/bin/node",
    args: ["~/.npm-global/lib/node_modules/mcp-google-api/bin/mcp-google-api.mjs", "start", "--stdio"],
  };
  const absolute: McpServerRegistration = {
    command: IN_HOME_NODE,
    args: [IN_HOME_LAUNCHER, "start", "--stdio"],
  };

  // Act + Assert
  assert.deepEqual(toAbsoluteRegistration(homeReferenced, IN_HOME_ROOT), absolute);
  assert.deepEqual(toAbsoluteRegistration(absolute, IN_HOME_ROOT), absolute);
  assert.equal(toAbsoluteRegistration({ command: "~" }, IN_HOME_ROOT).command, IN_HOME_ROOT);
});

/**
 * @brief HDT: install writes the OpenCode V2 entry and removes the matching legacy position.
 * @satisfies REQ-112, REQ-114, REQ-232, REQ-241
 */
test("test_install_writes_opencode_v2_entry_and_removes_legacy_position", (t) => {
  // Arrange: the legacy entry carries the legacy shape under `mcp`, beside unrelated content
  const fixture = createFixture(["opencode"]);
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  const configPath = writeOpenCodeConfig(fixture.home, {
    theme: "dark",
    model: "vendor/model",
    mcp: {
      "mcp-google-api": ABSOLUTE_LAUNCHER,
      "other-server": { type: "local", command: ["/usr/local/bin/other"] },
    },
  });

  // Act
  const result = installEnabledCliResources({ home: fixture.home, launcher: ABSOLUTE_LAUNCHER });

  // Assert
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.summaries, [{ cli: "opencode", server: 1 }]);
  const config = readJsonDocument(configPath);
  const mcp = config.mcp as Record<string, unknown>;
  const entry = (mcp.servers as Record<string, unknown>)["mcp-google-api"];
  assert.deepEqual(entry, {
    type: "local",
    command: [NODE_EXECUTABLE, GLOBAL_LAUNCHER, "start", "--stdio"],
  });
  assert.deepEqual(Object.keys(entry as object), ["type", "command"]);
  assert.equal("mcp-google-api" in mcp, false);
  assert.deepEqual(mcp["other-server"], { type: "local", command: ["/usr/local/bin/other"] });
  assert.equal(config.theme, "dark");
  assert.equal(config.model, "vendor/model");
  assert.deepEqual(
    readServerRegistration(CLI_TARGETS.opencode, "mcp-google-api", fixture.home),
    ABSOLUTE_LAUNCHER
  );
});

/**
 * @brief HDT: install leaves legacy-position content of any other shape untouched.
 * @satisfies REQ-232
 */
test("test_install_keeps_legacy_position_entries_of_other_shapes", (t) => {
  // Arrange: every shape differs from the `{ command: string, args: array }` legacy entry
  const keptShapes: readonly Record<string, unknown>[] = [
    { type: "local", command: [NODE_EXECUTABLE, GLOBAL_LAUNCHER, "start", "--stdio"] },
    { type: "remote", url: "https://example.invalid/mcp" },
    { command: [NODE_EXECUTABLE] },
    { command: NODE_EXECUTABLE },
  ];

  // Act + Assert
  for (const [index, shape] of keptShapes.entries()) {
    const fixture = createFixture(["opencode"]);
    t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
    const configPath = writeOpenCodeConfig(fixture.home, { mcp: { "mcp-google-api": shape } });

    const result = installEnabledCliResources({ home: fixture.home, launcher: ABSOLUTE_LAUNCHER });

    assert.deepEqual(result.errors, []);
    const mcp = readJsonDocument(configPath).mcp as Record<string, unknown>;
    assert.deepEqual(mcp["mcp-google-api"], shape, `legacy shape ${index} must stay untouched`);
    assert.deepEqual(mcp.servers, {
      "mcp-google-api": { type: "local", command: [NODE_EXECUTABLE, GLOBAL_LAUNCHER, "start", "--stdio"] },
    });
  }
});

/**
 * @brief HDT: opencode receives absolute paths while the other targets keep home references.
 * @satisfies REQ-114, REQ-238, REQ-239, LIM-010
 */
test("test_install_writes_absolute_paths_for_opencode_and_home_references_elsewhere", (t) => {
  // Arrange: the global prefix and the Node.js executable both lie inside the user home
  const fixture = createFixture(["opencode", "pi"]);
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  // Act
  const result = installEnabledCliResources({
    home: fixture.home,
    launcherResolutionDeps: {
      spawn: createPrefixSpawnStub(IN_HOME_PREFIX),
      existsSync: () => true,
      execPath: IN_HOME_NODE,
      home: IN_HOME_ROOT,
    },
  });

  // Assert
  assert.deepEqual(result.errors, []);
  const mcp = readJsonDocument(CLI_TARGETS.opencode.mcpConfigPath(fixture.home))
    .mcp as Record<string, unknown>;
  assert.deepEqual(mcp.servers, {
    "mcp-google-api": { type: "local", command: [IN_HOME_NODE, IN_HOME_LAUNCHER, "start", "--stdio"] },
  });
  assert.equal(JSON.stringify(mcp).includes("~"), false);
  assert.deepEqual(readPiEntry(fixture.mcpConfigPath), {
    command: "~/.nvm/versions/node/v24/bin/node",
    args: ["~/.npm-global/lib/node_modules/mcp-google-api/bin/mcp-google-api.mjs", "start", "--stdio"],
  });
});

/**
 * @brief HDT: the six non-opencode targets keep their exact `{ command, args }` registration.
 * @satisfies REQ-114, REQ-238, REQ-239
 */
test("test_install_keeps_other_six_targets_command_args_entries", (t) => {
  // Arrange
  const fixture = createFixture([...COMMAND_ARGS_TARGETS]);
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  // Act
  const result = installEnabledCliResources({ home: fixture.home, launcher: ABSOLUTE_LAUNCHER });

  // Assert
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.summaries.map((summary) => summary.cli).sort(), [...COMMAND_ARGS_TARGETS]);
  for (const id of COMMAND_ARGS_TARGETS) {
    const target = CLI_TARGETS[id];
    const configPath = target.mcpConfigPath(fixture.home);
    assert.deepEqual(
      readServerRegistration(target, "mcp-google-api", fixture.home),
      ABSOLUTE_LAUNCHER,
      `${id} binding`
    );
    if (target.configFormat === "json") {
      const stored = (readJsonDocument(configPath).mcpServers as Record<string, McpServerRegistration>)[
        "mcp-google-api"
      ];
      assert.deepEqual(stored, ABSOLUTE_LAUNCHER, `${id} stored entry`);
      assert.deepEqual(Object.keys(stored), ["command", "args"], `${id} stored keys`);
    } else {
      assert.equal(
        readFileSync(configPath, "utf-8"),
        `[mcp_servers.mcp-google-api]\ncommand = "${NODE_EXECUTABLE}"\nargs = ["${GLOBAL_LAUNCHER}", "start", "--stdio"]\n`
      );
    }
  }
});

/**
 * @brief HDT: show reports the OpenCode V2 entry OK and any legacy-position entry STALE.
 * @satisfies REQ-118, REQ-237, REQ-241
 */
test("test_show_reports_opencode_v2_entry_ok_and_legacy_entry_stale", (t) => {
  // Arrange
  const fixture = createFixture(["opencode"]);
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  // Act + Assert: the V2 position compares OK
  installEnabledCliResources({ home: fixture.home, launcher: ABSOLUTE_LAUNCHER });
  const v2Row = findOpenCodeStatusRow(
    buildCliShowReport({ home: fixture.home, launcher: ABSOLUTE_LAUNCHER })
  );
  assert.match(v2Row, /│ OK\s+│/);
  assert.equal(v2Row.includes("STALE"), false);

  // Act + Assert: the legacy position is STALE even with an identical command line
  writeOpenCodeConfig(fixture.home, { mcp: { "mcp-google-api": ABSOLUTE_LAUNCHER } });
  const legacyRow = findOpenCodeStatusRow(
    buildCliShowReport({ home: fixture.home, launcher: ABSOLUTE_LAUNCHER })
  );
  assert.match(legacyRow, /│ STALE\s+│/);

  // Assert: the legacy position stays STALE when the global launcher cannot be resolved
  const unresolvableRow = findOpenCodeStatusRow(
    buildCliShowReport({
      home: fixture.home,
      launcherResolutionDeps: { spawn: createPrefixSpawnStub(undefined), existsSync: () => true },
    })
  );
  assert.match(unresolvableRow, /│ STALE\s+│/);
});

/**
 * @brief HDT: uninstall removes both opencode positions and preserves every unrelated key.
 * @satisfies REQ-115, REQ-237
 */
test("test_uninstall_removes_both_opencode_positions_preserving_unrelated_keys", (t) => {
  // Arrange: the legacy entry holds a non-legacy shape, which uninstall removes as well
  const fixture = createFixture(["opencode"]);
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));
  const configPath = writeOpenCodeConfig(fixture.home, {
    theme: "dark",
    mcp: {
      "mcp-google-api": { type: "remote", url: "https://example.invalid/mcp" },
      "other-server": { type: "local", command: ["/usr/local/bin/other"] },
      servers: {
        "mcp-google-api": { type: "local", command: [NODE_EXECUTABLE, GLOBAL_LAUNCHER, "start", "--stdio"] },
        "keep-server": { type: "local", command: ["/usr/local/bin/keep"] },
      },
    },
  });
  const expected = {
    theme: "dark",
    mcp: {
      "other-server": { type: "local", command: ["/usr/local/bin/other"] },
      servers: { "keep-server": { type: "local", command: ["/usr/local/bin/keep"] } },
    },
  };

  // Act
  const result = uninstallEnabledCliResources({ home: fixture.home });

  // Assert
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.summaries, [{ cli: "opencode", server: 0 }]);
  assert.deepEqual(readJsonDocument(configPath), expected);
  assert.equal(readFileSync(configPath, "utf-8"), JSON.stringify(expected, null, 2) + "\n");
  assert.equal(readServerRegistration(CLI_TARGETS.opencode, "mcp-google-api", fixture.home), undefined);

  // Act + Assert: absent entries count as removed without a rewrite
  const again = uninstallEnabledCliResources({ home: fixture.home });
  assert.deepEqual(again.errors, []);
  assert.equal(readFileSync(configPath, "utf-8"), JSON.stringify(expected, null, 2) + "\n");
});

/**
 * @brief HDT: a binding read from a deprecated legacy position is always STALE.
 * @satisfies REQ-237, REQ-241
 */
test("test_compare_registration_marks_legacy_binding_stale", (t) => {
  // Arrange
  const fixture = createFixture(["opencode"]);
  t.after(() => rmSync(fixture.root, { recursive: true, force: true }));

  // Act + Assert
  assert.equal(compareServerRegistration(ABSOLUTE_LAUNCHER, ABSOLUTE_LAUNCHER, undefined, true), "STALE");
  assert.equal(compareServerRegistration(ABSOLUTE_LAUNCHER, undefined, undefined, true), "STALE");
  assert.equal(compareServerRegistration(undefined, ABSOLUTE_LAUNCHER, undefined, true), "MISSING");
  assert.equal(compareServerRegistration(ABSOLUTE_LAUNCHER, ABSOLUTE_LAUNCHER, undefined, false), "OK");

  writeOpenCodeConfig(fixture.home, { mcp: { "mcp-google-api": ABSOLUTE_LAUNCHER } });
  assert.deepEqual(readStoredServerRegistration(CLI_TARGETS.opencode, "mcp-google-api", fixture.home), {
    entry: ABSOLUTE_LAUNCHER,
    legacy: true,
  });

  installEnabledCliResources({ home: fixture.home, launcher: ABSOLUTE_LAUNCHER });
  assert.deepEqual(readStoredServerRegistration(CLI_TARGETS.opencode, "mcp-google-api", fixture.home), {
    entry: ABSOLUTE_LAUNCHER,
    legacy: false,
  });
});
