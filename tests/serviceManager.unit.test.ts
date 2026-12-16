/**
 * @fileoverview HDT unit suite for systemd user service unit management and `systemctl --user` delegation.
 * @details Verifies unit file rendering (`Type=simple`, direct `ExecStart` to `start --service`,
 * `ExecReload` SIGHUP, `Restart=always`, `TimeoutStopSec=30`, journald output, resolved `PATH`),
 * atomic unit installation + `daemon-reload`, idempotent uninstall, platform guard, and
 * `status`/`start`/`stop`/`restart`/`reload` delegation using injected filesystem and spawn mocks
 * (TST-041). Deterministic and isolated: ephemeral temp directories only, zero real systemd calls.
 * @satisfies PRJ-030, DES-031, DES-032, REQ-253, REQ-254, TST-041
 */

import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  SYSTEMD_SERVICE_NAME,
  buildServicePathEnv,
  renderServiceUnit,
  resolveServiceUnitPath,
  runServiceCommand,
  type ServiceCommandStreams,
} from "../src/utils/serviceManager.js";

/** @brief Recorded `systemctl` spawn invocation. */
interface RecordedCall {
  command: string;
  args: readonly string[];
}

/** @brief Capturing stdout/stderr streams for assertions. */
function createStreams(): ServiceCommandStreams & { out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    stdout: {
      write(chunk: string): boolean {
        out.push(chunk);
        return true;
      },
    },
    stderr: {
      write(chunk: string): boolean {
        err.push(chunk);
        return true;
      },
    },
    out,
    err,
  };
}

/** @brief Creates an injectable `spawnSync` mock returning scripted results in call order. */
function createSpawnMock(
  results: Array<Partial<ReturnType<typeof spawnSync>>>
): { spawn: typeof spawnSync; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const spawn = ((command: string, args: readonly string[]) => {
    calls.push({ command, args: [...args] });
    const result = results[Math.min(calls.length - 1, results.length - 1)];
    return result as ReturnType<typeof spawnSync>;
  }) as unknown as typeof spawnSync;
  return { spawn, calls };
}

test("test_service_manager_renderServiceUnit_contains_required_systemd_directives", () => {
  // Arrange + Act
  const unit = renderServiceUnit({
    nodePath: "/home/tester/.nvm/versions/node/v24.0.0/bin/node",
    cliEntryPath: "/home/tester/.nvm/versions/node/v24.0.0/lib/node_modules/mcp-google-api/dist/cli.js",
    killPath: "/bin/kill",
    envPath: "/usr/local/bin:/usr/bin:/bin",
  });

  // Assert: REQ-253 canonical directives
  assert.ok(unit.includes("[Unit]"));
  assert.ok(unit.includes("[Service]"));
  assert.ok(unit.includes("Type=simple"));
  assert.ok(
    unit.includes(
      "ExecStart=/home/tester/.nvm/versions/node/v24.0.0/bin/node /home/tester/.nvm/versions/node/v24.0.0/lib/node_modules/mcp-google-api/dist/cli.js start --service"
    )
  );
  assert.ok(unit.includes("ExecReload=/bin/kill -HUP $MAINPID"));
  assert.ok(unit.includes("Restart=always"));
  assert.ok(unit.includes("RestartSec=3"));
  assert.ok(unit.includes("TimeoutStopSec=30"));
  assert.ok(unit.includes("KillSignal=SIGTERM"));
  assert.ok(unit.includes("KillMode=mixed"));
  assert.ok(unit.includes("StandardOutput=journal"));
  assert.ok(unit.includes("StandardError=journal"));
  assert.ok(unit.includes("SyslogIdentifier=mcp-google-api"));
  assert.ok(unit.includes('Environment="PATH=/home/tester/.nvm/versions/node/v24.0.0/bin:/usr/local/bin:/usr/bin:/bin"'));
  assert.ok(unit.includes("[Install]\nWantedBy=default.target"));
});

test("test_service_manager_buildServicePathEnv_prepends_node_dir_without_duplicates", () => {
  const env = buildServicePathEnv("/opt/node/bin/node", "/usr/bin:/opt/node/bin:/bin");
  assert.equal(env, "/opt/node/bin:/usr/bin:/bin:/usr/local/bin");
});

test("test_service_manager_install_writes_unit_atomically_and_runs_daemon_reload", () => {
  const home = mkdtempSync(join(tmpdir(), "mcp-google-api-svc-install-"));
  try {
    const streams = createStreams();
    const { spawn, calls } = createSpawnMock([{ status: 0 }, { status: 0 }, { status: 0 }]);

    // Act: install with --enable and --start
    const code = runServiceCommand("install", {
      home,
      enable: true,
      start: true,
      platform: "linux",
      nodePath: "/usr/bin/node",
      cliEntryPath: "/usr/lib/node_modules/mcp-google-api/dist/cli.js",
      killPath: "/bin/kill",
      streams,
      spawn,
    });

    // Assert
    const unitPath = resolveServiceUnitPath(home);
    assert.equal(code, 0);
    assert.equal(existsSync(unitPath), true);
    assert.equal(existsSync(`${unitPath}.tmp`), false, "temp file must not remain after atomic rename");
    const written = readFileSync(unitPath, "utf-8");
    assert.ok(written.includes("ExecStart=/usr/bin/node /usr/lib/node_modules/mcp-google-api/dist/cli.js start --service"));
    assert.deepEqual(calls, [
      { command: "systemctl", args: ["--user", "daemon-reload"] },
      { command: "systemctl", args: ["--user", "enable", SYSTEMD_SERVICE_NAME] },
      { command: "systemctl", args: ["--user", "start", SYSTEMD_SERVICE_NAME] },
    ]);
    assert.ok(streams.out.join("").includes("Installed systemd user service unit"));
    assert.equal(streams.err.join(""), "");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("test_service_manager_uninstall_is_idempotent_and_removes_unit_file", () => {
  const home = mkdtempSync(join(tmpdir(), "mcp-google-api-svc-uninstall-"));
  try {
    // Arrange: install first
    const installMock = createSpawnMock([{ status: 0 }]);
    assert.equal(
      runServiceCommand("install", {
        home,
        platform: "linux",
        nodePath: "/usr/bin/node",
        cliEntryPath: "/usr/lib/node_modules/mcp-google-api/dist/cli.js",
        killPath: "/bin/kill",
        streams: createStreams(),
        spawn: installMock.spawn,
      }),
      0
    );
    const unitPath = resolveServiceUnitPath(home);
    assert.equal(existsSync(unitPath), true);

    // Act 1: uninstall existing unit
    const firstStreams = createStreams();
    const firstMock = createSpawnMock([{ status: 0 }, { status: 0 }, { status: 0 }]);
    const firstCode = runServiceCommand("uninstall", {
      home,
      platform: "linux",
      streams: firstStreams,
      spawn: firstMock.spawn,
    });

    // Assert 1
    assert.equal(firstCode, 0);
    assert.equal(existsSync(unitPath), false);
    assert.deepEqual(firstMock.calls, [
      { command: "systemctl", args: ["--user", "stop", SYSTEMD_SERVICE_NAME] },
      { command: "systemctl", args: ["--user", "disable", SYSTEMD_SERVICE_NAME] },
      { command: "systemctl", args: ["--user", "daemon-reload"] },
    ]);

    // Act 2: second uninstall when unit is already absent and stop/disable return non-zero
    const secondStreams = createStreams();
    const secondMock = createSpawnMock([{ status: 5 }, { status: 1 }, { status: 0 }]);
    const secondCode = runServiceCommand("uninstall", {
      home,
      platform: "linux",
      streams: secondStreams,
      spawn: secondMock.spawn,
    });

    // Assert 2: idempotent exit 0
    assert.equal(secondCode, 0);
    assert.ok(secondStreams.out.join("").includes("already absent"));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("test_service_manager_delegates_lifecycle_actions_and_propagates_exit_codes", () => {
  for (const action of ["status", "start", "stop", "restart", "reload"] as const) {
    const streams = createStreams();
    const expectedCode = action === "status" ? 3 : 0;
    const { spawn, calls } = createSpawnMock([
      { status: expectedCode, stdout: `output-${action}\n`, stderr: "" },
    ]);

    const code = runServiceCommand(action, {
      platform: "linux",
      streams,
      spawn,
    });

    assert.equal(code, expectedCode);
    const expectedArgs =
      action === "status"
        ? ["--user", "status", "--no-pager", SYSTEMD_SERVICE_NAME]
        : ["--user", action, SYSTEMD_SERVICE_NAME];
    assert.deepEqual(calls, [{ command: "systemctl", args: expectedArgs }]);
    assert.equal(streams.out.join(""), `output-${action}\n`);
  }
});

test("test_service_manager_rejects_non_linux_for_systemctl_actions_but_allows_unit_rendering", () => {
  const unitStreams = createStreams();
  assert.equal(runServiceCommand("unit", { platform: "darwin", streams: unitStreams }), 0);
  assert.ok(unitStreams.out.join("").includes("[Service]"));

  const statusStreams = createStreams();
  assert.equal(runServiceCommand("status", { platform: "darwin", streams: statusStreams }), 1);
  assert.match(statusStreams.err.join(""), /supported on Linux only/);
});
