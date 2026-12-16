/**
 * @fileoverview HDT unit suite for the periodic transparent service auto-updater.
 * @details Verifies interval polling (default 5 min, bypassing startup idle cache),
 * overlap concurrency guard, global npm package-root eligibility check (preventing
 * dev-checkout restart loops), asynchronous non-blocking npm upgrade with ENOENT
 * global-tree purge recovery, uninterrupted serving on check/upgrade failures,
 * soft-shutdown restart trigger on successful upgrade, and live reschedule/stop on
 * `SIGHUP` reconfiguration (DES-034, REQ-255..REQ-259, TST-043).
 * @satisfies PRJ-031, DES-034, REQ-255, REQ-256, REQ-257, REQ-258, REQ-259, TST-043
 */

import assert from "node:assert/strict";
import test from "node:test";
import { PACKAGE_UPGRADE_COMMAND } from "../src/utils/upgradeManager.js";
import {
  ServiceUpdater,
  type AsyncCommandResult,
  type IntervalHandle,
  type ServiceUpdaterLogger,
} from "../src/utils/serviceUpdater.js";

/** @brief Capturing logger stub for `ServiceUpdater` tests. */
function createLoggerStub(): {
  logger: ServiceUpdaterLogger;
  logs: Array<{ level: string; text: string }>;
} {
  const logs: Array<{ level: string; text: string }> = [];
  const record = (level: string) => (...args: unknown[]) => {
    logs.push({ level, text: args.map(String).join(" ") });
  };
  return {
    logs,
    logger: {
      debug: record("debug"),
      info: record("info"),
      warn: record("warn"),
      error: record("error"),
    },
  };
}

/** @brief Deterministic fake timer harness for testing interval scheduling without wall-clock waits. */
function createTimerHarness() {
  const scheduled: Array<{ id: number; ms: number; callback: () => void; cleared: boolean }> = [];
  let nextId = 1;
  return {
    scheduled,
    setIntervalFn: (callback: () => void, ms: number): IntervalHandle => {
      const entry = { id: nextId++, ms, callback, cleared: false };
      scheduled.push(entry);
      return { unref: () => undefined, _id: entry.id } as IntervalHandle & { _id: number };
    },
    clearIntervalFn: (handle: IntervalHandle) => {
      const id = (handle as IntervalHandle & { _id?: number })._id;
      const found = scheduled.find((item) => item.id === id);
      if (found) {
        found.cleared = true;
      }
    },
  };
}

test("test_service_updater_schedules_interval_and_reconfigures_dynamically", () => {
  const timers = createTimerHarness();
  const { logger } = createLoggerStub();
  const updater = new ServiceUpdater(
    { enabled: true, intervalMinutes: 5, currentVersion: "1.0.0" },
    {
      onUpgradeReady: () => undefined,
      logger,
      setIntervalFn: timers.setIntervalFn,
      clearIntervalFn: timers.clearIntervalFn,
    }
  );

  updater.start();
  assert.equal(updater.isScheduled(), true);
  assert.equal(timers.scheduled.length, 1);
  assert.equal(timers.scheduled[0].ms, 5 * 60 * 1000);

  // Reconfigure to 15 minutes: previous timer cleared, new timer scheduled.
  updater.reconfigure({ enabled: true, intervalMinutes: 15 });
  assert.equal(timers.scheduled[0].cleared, true);
  assert.equal(timers.scheduled.length, 2);
  assert.equal(timers.scheduled[1].ms, 15 * 60 * 1000);

  // Reconfigure to disabled: active timer cleared, none scheduled.
  updater.reconfigure({ enabled: false, intervalMinutes: 15 });
  assert.equal(timers.scheduled[1].cleared, true);
  assert.equal(updater.isScheduled(), false);
});

test("test_service_updater_skips_overlapping_check_while_in_progress", async () => {
  let releaseProbe!: () => void;
  const probeGate = new Promise<void>((resolve) => {
    releaseProbe = resolve;
  });
  let probeCalls = 0;

  const { logger } = createLoggerStub();
  const updater = new ServiceUpdater(
    { enabled: true, intervalMinutes: 5, currentVersion: "1.0.0" },
    {
      probeLatest: async () => {
        probeCalls += 1;
        await probeGate;
        return { status: "current", currentVersion: "1.0.0", latestVersion: "1.0.0" };
      },
      onUpgradeReady: () => undefined,
      logger,
    }
  );

  const first = updater.checkOnce();
  const second = await updater.checkOnce();
  assert.deepEqual(second, { status: "skipped-in-progress" });
  assert.equal(probeCalls, 1);

  releaseProbe();
  assert.deepEqual(await first, { status: "current", version: "1.0.0" });
});

test("test_service_updater_skips_self_install_when_not_running_from_global_root", async () => {
  const { logger, logs } = createLoggerStub();
  let upgradeCalls = 0;
  let shutdownCalls = 0;

  const updater = new ServiceUpdater(
    { enabled: true, intervalMinutes: 5, currentVersion: "1.0.0" },
    {
      probeLatest: async () => ({ status: "newer", currentVersion: "1.0.0", latestVersion: "1.1.0" }),
      resolveGlobalDir: async () => "/usr/local/lib/node_modules/mcp-google-api",
      packageRoot: "/home/dev/Git/mcp-google-api",
      realpathSync: (p) => p,
      runAsyncCommand: async () => {
        upgradeCalls += 1;
        return { code: 0, stdout: "", stderr: "" };
      },
      onUpgradeReady: () => {
        shutdownCalls += 1;
      },
      logger,
    }
  );

  const outcome = await updater.checkOnce();
  assert.deepEqual(outcome, { status: "skipped-non-global", latestVersion: "1.1.0" });
  assert.equal(upgradeCalls, 0);
  assert.equal(shutdownCalls, 0);
  assert.ok(logs.some((entry) => entry.level === "warn" && entry.text.includes("non-global")));
});

test("test_service_updater_upgrades_with_enoent_recovery_and_triggers_soft_shutdown", async () => {
  const { logger } = createLoggerStub();
  const timers = createTimerHarness();
  const commandsRun: Array<readonly string[]> = [];
  const transitions: Array<[string, string]> = [];
  let purgeCalls = 0;
  const scripted: AsyncCommandResult[] = [
    { code: 1, stdout: "", stderr: "npm error spawn sh ENOENT\n" },
    { code: 0, stdout: "changed 1 package\n", stderr: "" },
  ];

  const updater = new ServiceUpdater(
    { enabled: true, intervalMinutes: 5, currentVersion: "1.0.0" },
    {
      probeLatest: async () => ({ status: "newer", currentVersion: "1.0.0", latestVersion: "1.2.0" }),
      resolveGlobalDir: async () => "/usr/local/lib/node_modules/mcp-google-api",
      packageRoot: "/usr/local/lib/node_modules/mcp-google-api",
      realpathSync: (p) => p,
      runAsyncCommand: async (command) => {
        commandsRun.push(command);
        return scripted[Math.min(commandsRun.length - 1, scripted.length - 1)];
      },
      purgeGlobalTree: () => {
        purgeCalls += 1;
        return true;
      },
      onUpgradeReady: (from, to) => {
        transitions.push([from, to]);
      },
      logger,
      setIntervalFn: timers.setIntervalFn,
      clearIntervalFn: timers.clearIntervalFn,
    }
  );

  updater.start();
  const outcome = await updater.checkOnce();

  assert.deepEqual(outcome, { status: "upgraded", fromVersion: "1.0.0", toVersion: "1.2.0" });
  assert.equal(purgeCalls, 1);
  assert.equal(commandsRun.length, 2);
  assert.deepEqual(commandsRun[0], PACKAGE_UPGRADE_COMMAND);
  assert.deepEqual(commandsRun[1], PACKAGE_UPGRADE_COMMAND);
  assert.deepEqual(transitions, [["1.0.0", "1.2.0"]]);
  assert.equal(updater.isScheduled(), false, "timer must stop before soft-shutdown");
});

test("test_service_updater_continues_serving_on_registry_and_upgrade_failures", async () => {
  const { logger, logs } = createLoggerStub();
  let shutdownCalls = 0;

  // Case 1: Registry failure
  const failedProbeUpdater = new ServiceUpdater(
    { enabled: true, intervalMinutes: 5, currentVersion: "1.0.0" },
    {
      probeLatest: async () => ({ status: "error", message: "network timeout" }),
      onUpgradeReady: () => {
        shutdownCalls += 1;
      },
      logger,
    }
  );
  assert.deepEqual(await failedProbeUpdater.checkOnce(), {
    status: "check-failed",
    message: "network timeout",
  });
  assert.equal(shutdownCalls, 0);

  // Case 2: Upgrade exit non-zero (non-ENOENT)
  const failedUpgradeUpdater = new ServiceUpdater(
    { enabled: true, intervalMinutes: 5, currentVersion: "1.0.0" },
    {
      probeLatest: async () => ({ status: "newer", currentVersion: "1.0.0", latestVersion: "1.2.0" }),
      resolveGlobalDir: async () => "/usr/local/lib/node_modules/mcp-google-api",
      packageRoot: "/usr/local/lib/node_modules/mcp-google-api",
      realpathSync: (p) => p,
      runAsyncCommand: async () => ({ code: 2, stdout: "", stderr: "EACCES permission denied" }),
      onUpgradeReady: () => {
        shutdownCalls += 1;
      },
      logger,
    }
  );
  const outcome = await failedUpgradeUpdater.checkOnce();
  assert.equal(outcome.status, "upgrade-failed");
  assert.equal(shutdownCalls, 0);
  assert.ok(logs.some((entry) => entry.level === "error" && entry.text.includes("continuing to serve")));
});
