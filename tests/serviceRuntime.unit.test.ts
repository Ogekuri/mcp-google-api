/**
 * @fileoverview HDT unit suite for the service runtime loop, live SIGHUP reload, signals, and journald logging.
 * @details Verifies `Logger` level filtering, ANSI stripping, secret masking, `JOURNAL_STREAM`
 * syslog prefixes (`<7>`, `<6>`, `<4>`, `<3>`), and UTC ISO-8601 timestamps outside journald
 * (REQ-015, REQ-245), plus `startServiceRuntime` signal handling (`SIGTERM`/`SIGINT` idempotent
 * soft-shutdown exiting 0), serialized valid/invalid `SIGHUP` reload with live `apiKey`,
 * `enabledTools`, `logLevel`, `autoUpdate`, `autoUpdateIntervalMinutes`, and HTTP listener
 * rebinding on `host`/`port` changes, and fatal error containment (`uncaughtException` /
 * `unhandledRejection` exiting non-zero) (DES-033, REQ-248..REQ-252, TST-042).
 * @satisfies DES-016, DES-033, REQ-015, REQ-245, REQ-248, REQ-249, REQ-250, REQ-251, REQ-252, TST-042
 */

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import type { ToolConfig } from "../src/core/BaseMcpServer.js";
import { Logger, type LogLevel } from "../src/index.js";
import type { CliSettings } from "../src/utils/cliSettings.js";
import {
  startServiceRuntime,
  type ServiceHttpServerLike,
  type ServiceUpdaterLike,
} from "../src/utils/serviceRuntime.js";

/** @brief Minimal registered tool fixtures for service runtime reload tests. */
const TEST_TOOLS: ToolConfig[] = [
  { name: "maps_geocode", description: "Geocode", schema: {}, action: async () => ({}) },
  { name: "maps_search_places", description: "Search", schema: {}, action: async () => ({}) },
  { name: "maps_directions", description: "Directions", schema: {}, action: async () => ({}) },
];

/** @brief Builds a default settings document with optional overrides. */
function makeSettings(overrides: Partial<CliSettings> = {}): CliSettings {
  return {
    apiKey: "AIzaSyInitialServiceKey_0123456789",
    autoUpdate: true,
    autoUpdateIntervalMinutes: 5,
    enabledTools: "*",
    host: "127.0.0.1",
    port: 3000,
    logLevel: "info",
    ...overrides,
  };
}

/** @brief Creates a capturing mock logger implementing `ServiceRuntimeLogger`. */
function createMockLogger() {
  const entries: Array<{ level: LogLevel; text: string }> = [];
  let level: LogLevel = "info";
  let serviceMode = false;
  const secrets: Array<string | undefined> = [];
  return {
    entries,
    getLevel: () => level,
    isServiceMode: () => serviceMode,
    secrets,
    logger: {
      debug: (...args: unknown[]) => entries.push({ level: "debug", text: args.map(String).join(" ") }),
      info: (...args: unknown[]) => entries.push({ level: "info", text: args.map(String).join(" ") }),
      warn: (...args: unknown[]) => entries.push({ level: "warn", text: args.map(String).join(" ") }),
      error: (...args: unknown[]) => entries.push({ level: "error", text: args.map(String).join(" ") }),
      setLevel: (next: LogLevel) => {
        level = next;
      },
      setServiceMode: (enabled: boolean) => {
        serviceMode = enabled;
      },
      registerSecret: (secret: string | undefined) => {
        secrets.push(secret);
      },
    },
  };
}

test("test_logger_filters_levels_masks_secrets_and_formats_journald_vs_utc_timestamps", () => {
  const lines: string[] = [];
  const fixedDate = new Date("2026-12-16T12:00:00.000Z");
  try {
    // Non-journald service mode: UTC ISO-8601 timestamps, ANSI stripped, secret masked.
    Logger.configure({
      level: "warn",
      serviceMode: true,
      journalStream: false,
      stderr: { write: (chunk: string) => void lines.push(chunk) },
      now: () => fixedDate,
    });
    Logger.registerSecret("SuperSecretToken_1234567890");

    Logger.debug("hidden debug");
    Logger.info("hidden info");
    Logger.warn("\u001b[92mwarn with SuperSecretToken_1234567890\u001b[0m");
    Logger.error("err with AIzaSyLeakedGoogleKey_9876543210");

    assert.equal(lines.length, 2);
    assert.equal(lines[0], "2026-12-16T12:00:00.000Z [WARN] warn with Supe****7890\n");
    assert.equal(lines[1], "2026-12-16T12:00:00.000Z [ERROR] err with AIza****3210\n");
    assert.equal(lines.join("").includes("SuperSecretToken"), false);
    assert.equal(lines.join("").includes("AIzaSyLeakedGoogleKey"), false);

    // Journald mode (`JOURNAL_STREAM` set): syslog prefixes <7>/<6>/<4>/<3>, no ANSI, no redundant timestamp.
    lines.length = 0;
    Logger.configure({ level: "debug", journalStream: true });
    Logger.debug("dbg");
    Logger.info("inf");
    Logger.warn("wrn");
    Logger.error("err");

    assert.deepEqual(lines, [
      "<7>[DEBUG] dbg\n",
      "<6>[INFO] inf\n",
      "<4>[WARN] wrn\n",
      "<3>[ERROR] err\n",
    ]);
  } finally {
    Logger.reset();
  }
});

test("test_service_runtime_handles_sigterm_and_sigint_idempotently_exiting_zero", async () => {
  const processEvents = new EventEmitter();
  const mockLogger = createMockLogger();
  const exitCodes: number[] = [];
  let serverStops = 0;
  let updaterStarts = 0;
  let updaterStops = 0;

  const fakeServer: ServiceHttpServerLike = {
    startHttpServer: async () => undefined,
    stopHttpServer: async () => {
      serverStops += 1;
    },
    updateTools: () => undefined,
  };
  const fakeUpdater: ServiceUpdaterLike = {
    start: () => {
      updaterStarts += 1;
    },
    stop: () => {
      updaterStops += 1;
    },
    reconfigure: () => undefined,
  };

  const handle = await startServiceRuntime(
    { packageVersion: "1.0.0" },
    {
      loadSettings: () => makeSettings(),
      createServer: () => fakeServer,
      createUpdater: () => fakeUpdater,
      logger: mockLogger.logger,
      processEvents,
      exit: (code) => exitCodes.push(code),
      allTools: TEST_TOOLS,
      apiKeyManager: { setDefaultApiKey: () => undefined },
    }
  );

  assert.equal(updaterStarts, 1);
  assert.equal(mockLogger.isServiceMode(), true);

  // Act: emit SIGTERM followed by SIGINT; shutdown MUST execute once and exit 0.
  processEvents.emit("SIGTERM");
  processEvents.emit("SIGINT");
  await handle.stop("duplicate", 0);

  // Assert
  assert.equal(serverStops, 1);
  assert.equal(updaterStops, 1);
  assert.deepEqual(exitCodes, [0]);
});

test("test_service_runtime_sighup_reloads_valid_config_and_rebinds_on_port_change", async () => {
  const processEvents = new EventEmitter();
  const mockLogger = createMockLogger();
  const setKeys: Array<string | undefined> = [];
  const reconfigures: Array<{ enabled: boolean; intervalMinutes: number }> = [];
  const startedBindings: Array<{ host: string; port: number; toolCount: number }> = [];
  const updatedToolCounts: number[] = [];
  let stoppedCount = 0;

  let currentDoc: Record<string, unknown> = makeSettings();

  const handle = await startServiceRuntime(
    { packageVersion: "1.0.0" },
    {
      loadSettings: () => makeSettings(),
      readSettingsDocument: () => ({ ok: true, document: currentDoc, exists: true }),
      createServer: (_name, tools) => {
        let activeTools = tools;
        return {
          startHttpServer: async (port, host = "127.0.0.1") => {
            startedBindings.push({ host, port, toolCount: activeTools.length });
          },
          stopHttpServer: async () => {
            stoppedCount += 1;
          },
          updateTools: (nextTools) => {
            activeTools = nextTools;
            updatedToolCounts.push(nextTools.length);
          },
        };
      },
      createUpdater: () => ({
        start: () => undefined,
        stop: () => undefined,
        reconfigure: (next) => reconfigures.push(next),
      }),
      logger: mockLogger.logger,
      processEvents,
      exit: () => undefined,
      allTools: TEST_TOOLS,
      apiKeyManager: { setDefaultApiKey: (key) => setKeys.push(key) },
    }
  );

  try {
    // 1. Live reload without endpoint change: updates apiKey, enabledTools, logLevel, autoUpdate.
    currentDoc = {
      ...makeSettings(),
      apiKey: "AIzaSyReloadedKey_0123456789abcdef",
      enabledTools: "maps_geocode",
      logLevel: "debug",
      autoUpdate: false,
      autoUpdateIntervalMinutes: 15,
    };
    assert.equal(await handle.reload(), true);
    assert.equal(startedBindings.length, 1, "unchanged host/port must not rebind listener");
    assert.deepEqual(updatedToolCounts, [1]);
    assert.equal(mockLogger.getLevel(), "debug");
    assert.equal(setKeys[setKeys.length - 1], "AIzaSyReloadedKey_0123456789abcdef");
    assert.deepEqual(reconfigures[reconfigures.length - 1], { enabled: false, intervalMinutes: 15 });

    // 2. Invalid config reload: MUST keep previous active state and return false (REQ-250).
    currentDoc = { ...currentDoc, port: 99999 };
    assert.equal(await handle.reload(), false);
    assert.equal(handle.getActiveState().port, 3000);
    assert.equal(handle.getActiveState().logLevel, "debug");
    assert.ok(mockLogger.entries.some((entry) => entry.level === "error" && entry.text.includes("Configuration reload rejected")));

    // 3. Valid endpoint change (port 3000 -> 4100): binds replacement server and stops old one (REQ-251).
    currentDoc = { ...makeSettings(), port: 4100, host: "0.0.0.0", enabledTools: "maps_geocode,maps_directions" };
    assert.equal(await handle.reload(), true);
    assert.equal(startedBindings.length, 2);
    assert.deepEqual(startedBindings[1], { host: "0.0.0.0", port: 4100, toolCount: 2 });
    assert.equal(stoppedCount, 1);
    assert.equal(handle.getActiveState().port, 4100);
    assert.equal(handle.getActiveState().host, "0.0.0.0");
  } finally {
    handle.disposeListeners();
  }
});

test("test_service_runtime_handles_fatal_errors_with_soft_shutdown_and_nonzero_exit", async () => {
  const processEvents = new EventEmitter();
  const mockLogger = createMockLogger();
  const exitCodes: number[] = [];
  let serverStops = 0;

  await startServiceRuntime(
    { packageVersion: "1.0.0" },
    {
      loadSettings: () => makeSettings(),
      createServer: () => ({
        startHttpServer: async () => undefined,
        stopHttpServer: async () => {
          serverStops += 1;
        },
        updateTools: () => undefined,
      }),
      createUpdater: () => ({
        start: () => undefined,
        stop: () => undefined,
        reconfigure: () => undefined,
      }),
      logger: mockLogger.logger,
      processEvents,
      exit: (code) => exitCodes.push(code),
      allTools: TEST_TOOLS,
      apiKeyManager: { setDefaultApiKey: () => undefined },
    }
  );

  // Act: simulate uncaughtException
  processEvents.emit("uncaughtException", new Error("simulated crash"));
  await new Promise((r) => setTimeout(r, 10));

  // Assert: REQ-252 logs fatal error, attempts soft-shutdown, exits non-zero
  assert.equal(serverStops, 1);
  assert.deepEqual(exitCodes, [1]);
  assert.ok(mockLogger.entries.some((entry) => entry.level === "error" && entry.text.includes("simulated crash")));
});
