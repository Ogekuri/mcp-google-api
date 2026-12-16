/**
 * @file serviceManager.ts
 * @brief Systemd user service unit generation, atomic installation, and `systemctl --user` lifecycle delegation.
 * @details Manages `~/.config/systemd/user/mcp-google-api.service` with direct `ExecStart`
 * targeting `<node> <dist/cli.js> start --service`, `ExecReload=<kill> -HUP $MAINPID`,
 * `Restart=always`, `TimeoutStopSec=30`, journald stdout/stderr logging, and a resolved
 * `PATH` containing Node.js and npm (PRJ-030, DES-032, REQ-253, REQ-254). All filesystem
 * and child-process dependencies are injectable for deterministic unit testing.
 * @satisfies PRJ-030, DES-031, DES-032, REQ-253, REQ-254
 */

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveUserHome } from "./cliSettings.js";

/** @brief Canonical systemd user unit name for mcp-google-api. @satisfies PRJ-030, REQ-253 */
export const SYSTEMD_SERVICE_NAME = "mcp-google-api.service";

/** @brief Supported `service` CLI subcommands. @satisfies PRJ-003, REQ-254 */
export const SERVICE_ACTIONS = [
  "install",
  "uninstall",
  "status",
  "start",
  "stop",
  "restart",
  "reload",
  "unit",
] as const;

/** @brief Union type of supported `service` CLI subcommands. @satisfies REQ-254 */
export type ServiceAction = (typeof SERVICE_ACTIONS)[number];

/** @brief Output stream sink for `service` command reports. */
export interface ServiceOutputStream {
  write(chunk: string): unknown;
}

/** @brief Injectable stdout/stderr stream pair for `service` commands. */
export interface ServiceCommandStreams {
  stdout: ServiceOutputStream;
  stderr: ServiceOutputStream;
}

/**
 * @brief Injectable options for rendering a systemd user unit file.
 * @details All fields are optional; defaults resolve from the running Node.js
 * process, package layout, and current `PATH`.
 * @satisfies DES-032, REQ-253
 */
export interface ServiceUnitOptions {
  /** Absolute Node.js executable path; defaults to `process.execPath`. */
  nodePath?: string;
  /** Absolute path to packaged `dist/cli.js`; defaults to resolved package entry. */
  cliEntryPath?: string;
  /** Absolute path to the `kill` utility; defaults to `/bin/kill` or `/usr/bin/kill`. */
  killPath?: string;
  /** Ambient `PATH` string; Node's bin directory is prepended when missing. */
  envPath?: string;
  /** Existence probe used to choose `/bin/kill` vs `/usr/bin/kill`. */
  existsSync?: (path: string) => boolean;
}

/**
 * @brief Injectable dependencies and options for `runServiceCommand`.
 * @details Allows unit tests to assert exact unit contents, atomic writes, and
 * `systemctl --user` invocations without touching `$HOME` or systemd.
 * @satisfies DES-032, REQ-253, REQ-254
 */
export interface ServiceCommandOptions extends ServiceUnitOptions {
  /** Home-directory override; defaults to `resolveUserHome()`. */
  home?: string;
  /** When true on `install`, also runs `systemctl --user enable`. */
  enable?: boolean;
  /** When true on `install`, also runs `systemctl --user start`. */
  start?: boolean;
  /** Injectable output streams; defaults to `process.stdout` / `process.stderr`. */
  streams?: ServiceCommandStreams;
  /** Injectable `spawnSync` implementation for `systemctl --user`. */
  spawn?: typeof spawnSync;
  /** Injectable platform string; defaults to `process.platform`. */
  platform?: NodeJS.Platform;
  /** Injectable `unlinkSync` used during `uninstall`. */
  unlinkSync?: (path: string) => void;
  /** Injectable atomic writer overriding disk writes during tests. */
  writeUnitAtomic?: (unitPath: string, content: string) => void;
}

/**
 * @brief Resolves the user systemd unit file path under `$HOME/.config/systemd/user/`.
 * @details Uses the shared `resolveUserHome` helper (DES-031). Pure; complexity O(1).
 * @param home {string | undefined} Optional home-directory override.
 * @return {string} Absolute unit file path.
 * @satisfies DES-031, DES-032, REQ-253
 */
export function resolveServiceUnitPath(home?: string): string {
  return join(resolveUserHome(home), ".config", "systemd", "user", SYSTEMD_SERVICE_NAME);
}

/**
 * @brief Resolves the absolute `dist/cli.js` path for the running package.
 * @details When running from the bundled `dist/cli.js`, returns that file directly;
 * when running from TypeScript sources (`src/utils/serviceManager.ts`), resolves
 * `<packageRoot>/dist/cli.js`. Complexity O(1).
 * @param moduleUrl {string} Module URL (defaults to `import.meta.url`).
 * @return {string} Absolute path to `dist/cli.js`.
 * @satisfies DES-032, REQ-253
 */
export function resolveDefaultCliEntryPath(moduleUrl: string = import.meta.url): string {
  const currentFile = fileURLToPath(moduleUrl);
  const currentDir = dirname(currentFile);
  if (currentFile.endsWith(`${join("dist", "cli.js")}`)) {
    return currentFile;
  }
  const parentName = currentDir.split(/[\\/]/).pop();
  if (parentName === "dist") {
    return join(currentDir, "cli.js");
  }
  if (parentName === "utils") {
    return resolve(currentDir, "..", "..", "dist", "cli.js");
  }
  return resolve(currentDir, "..", "dist", "cli.js");
}

/**
 * @brief Quotes one argument token for systemd `ExecStart`/`ExecReload` lines when needed.
 * @details Wraps tokens containing whitespace or quote characters in double quotes with
 * internal backslashes and double quotes escaped. Complexity O(n). Pure.
 * @param token {string} Raw executable path or argument.
 * @return {string} Systemd-safe argument token.
 */
function quoteSystemdToken(token: string): string {
  if (!/[\s"'\\]/.test(token)) {
    return token;
  }
  return `"${token.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * @brief Builds a deduplicated `PATH` value ensuring Node.js and npm remain discoverable under systemd.
 * @details Prepends the directory of `nodePath` before existing `envPath` entries (falling
 * back to `/usr/local/bin:/usr/bin:/bin` when empty). Pure; complexity O(n).
 * @param nodePath {string} Absolute path to the Node.js executable.
 * @param envPath {string | undefined} Ambient `PATH` environment string.
 * @return {string} Colon-separated `PATH` value for the systemd unit.
 * @satisfies REQ-253
 */
export function buildServicePathEnv(nodePath: string, envPath?: string): string {
  const nodeBinDir = dirname(nodePath);
  const existing = (envPath ?? "/usr/local/bin:/usr/bin:/bin")
    .split(":")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const combined: string[] = [];
  for (const entry of [nodeBinDir, ...existing, "/usr/local/bin", "/usr/bin", "/bin"]) {
    if (entry.length > 0 && !combined.includes(entry)) {
      combined.push(entry);
    }
  }
  return combined.join(":");
}

/**
 * @brief Resolves the `kill` binary path used by systemd `ExecReload`.
 * @details Prefers `/bin/kill` when present, falling back to `/usr/bin/kill`.
 * @param existsImpl {(path: string) => boolean} Injectable file existence probe.
 * @return {string} Absolute path to `kill`.
 * @satisfies REQ-253
 */
function resolveKillBinary(existsImpl: (path: string) => boolean): string {
  if (existsImpl("/bin/kill")) {
    return "/bin/kill";
  }
  if (existsImpl("/usr/bin/kill")) {
    return "/usr/bin/kill";
  }
  return "/bin/kill";
}

/**
 * @brief Renders the canonical systemd user unit file for `mcp-google-api.service`.
 * @details Produces a `Type=simple` unit running `<node> <dist/cli.js> start --service`
 * directly (no shell wrapper, so `$MAINPID` is the Node.js server process), with
 * `ExecReload=<kill> -HUP $MAINPID` for live configuration reload, `Restart=always`,
 * `RestartSec=3`, `TimeoutStopSec=30`, `KillSignal=SIGTERM`, `KillMode=mixed`,
 * journald output (`StandardOutput=journal`, `StandardError=journal`,
 * `SyslogIdentifier=mcp-google-api`), and a resolved `PATH` containing Node.js and npm
 * (REQ-253). Pure when all options are supplied; complexity O(n).
 * @param options {ServiceUnitOptions} Optional executable and environment overrides.
 * @return {string} Complete unit file content terminated by a trailing newline.
 * @satisfies DES-032, REQ-253
 */
export function renderServiceUnit(options: ServiceUnitOptions = {}): string {
  const existsImpl = options.existsSync ?? existsSync;
  const nodePath = options.nodePath ?? process.execPath;
  const cliEntryPath = options.cliEntryPath ?? resolveDefaultCliEntryPath();
  const killPath = options.killPath ?? resolveKillBinary(existsImpl);
  const pathEnv = buildServicePathEnv(nodePath, options.envPath ?? process.env.PATH);

  const lines = [
    "[Unit]",
    "Description=MCP Google API Server (Streamable HTTP)",
    "Documentation=https://github.com/Ogekuri/mcp-google-api",
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    `ExecStart=${quoteSystemdToken(nodePath)} ${quoteSystemdToken(cliEntryPath)} start --service`,
    `ExecReload=${quoteSystemdToken(killPath)} -HUP $MAINPID`,
    "Restart=always",
    "RestartSec=3",
    "TimeoutStopSec=30",
    "KillSignal=SIGTERM",
    "KillMode=mixed",
    "StandardOutput=journal",
    "StandardError=journal",
    "SyslogIdentifier=mcp-google-api",
    "Environment=NODE_ENV=production",
    `Environment="PATH=${pathEnv.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`,
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ];
  return lines.join("\n");
}

/**
 * @brief Atomically writes the systemd unit file using sibling temp-file, fsync, and rename.
 * @details Creates parent directories recursively, writes `<unitPath>.tmp` with mode `0644`,
 * fsyncs, renames over `unitPath`, and cleans up the temporary file on any failure (REQ-253).
 * @param unitPath {string} Absolute target unit file path.
 * @param content {string} UTF-8 unit file text.
 * @return {void}
 * @throws {Error} When directory creation, writing, fsync, or rename fails.
 * @satisfies DES-032, REQ-253
 */
export function writeServiceUnitAtomic(unitPath: string, content: string): void {
  const tempPath = `${unitPath}.tmp`;
  try {
    mkdirSync(dirname(unitPath), { recursive: true });
    const fd = openSync(tempPath, "w", 0o644);
    try {
      writeFileSync(fd, content, "utf-8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tempPath, unitPath);
  } catch (error: unknown) {
    try {
      unlinkSync(tempPath);
    } catch {
      // Best-effort cleanup of temp file.
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`failed to write systemd unit ${unitPath}: ${message}`);
  }
}

/**
 * @brief Executes one `systemctl --user` invocation and routes captured or inherited output.
 * @param args {readonly string[]} Arguments passed after `systemctl --user`.
 * @param options {ServiceCommandOptions} Injectable spawner and streams.
 * @param captureToStreams {boolean} When true, captures output and writes to injected streams.
 * @return {{ code: number; spawnError?: string; stdout: string; stderr: string }} Exit status and captured output.
 * @satisfies DES-032, REQ-253, REQ-254
 */
function runSystemctl(
  args: readonly string[],
  options: ServiceCommandOptions,
  captureToStreams: boolean
): { code: number; spawnError?: string; stdout: string; stderr: string } {
  const spawnImpl = options.spawn ?? spawnSync;
  const useInherited = !captureToStreams && options.streams === undefined;
  try {
    const result = spawnImpl("systemctl", ["--user", ...args], {
      stdio: useInherited ? "inherit" : ["ignore", "pipe", "pipe"],
      encoding: "utf-8",
    });
    if (result.error) {
      return { code: 1, spawnError: result.error.message, stdout: "", stderr: "" };
    }
    const rawStdout: unknown = result.stdout;
    const rawStderr: unknown = result.stderr;
    const stdout =
      typeof rawStdout === "string"
        ? rawStdout
        : Buffer.isBuffer(rawStdout)
          ? rawStdout.toString("utf-8")
          : "";
    const stderr =
      typeof rawStderr === "string"
        ? rawStderr
        : Buffer.isBuffer(rawStderr)
          ? rawStderr.toString("utf-8")
          : "";
    return { code: result.status ?? 1, stdout, stderr };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { code: 1, spawnError: message, stdout: "", stderr: "" };
  }
}

/**
 * @brief Executes a `service <action>` CLI subcommand.
 * @details Dispatches `unit` (prints rendered unit without writing), `install` (writes
 * `~/.config/systemd/user/mcp-google-api.service` atomically, runs `systemctl --user daemon-reload`,
 * and optionally enables/starts the unit), `uninstall` (best-effort stops/disables, removes
 * unit file idempotently, and runs `daemon-reload`), and `status|start|stop|restart|reload`
 * (delegates directly to `systemctl --user` and propagates its exit code) (REQ-253, REQ-254).
 * Rejects non-Linux platforms for systemd operations other than `unit`.
 * @param action {ServiceAction} Requested service subcommand.
 * @param options {ServiceCommandOptions} Optional home, flags, streams, and mockable deps.
 * @return {number} Process exit code (0 on success, non-zero on failure).
 * @satisfies PRJ-030, DES-032, REQ-253, REQ-254
 */
export function runServiceCommand(
  action: ServiceAction,
  options: ServiceCommandOptions = {}
): number {
  const streams = options.streams ?? { stdout: process.stdout, stderr: process.stderr };
  const platform = options.platform ?? process.platform;

  if (action === "unit") {
    streams.stdout.write(renderServiceUnit(options));
    return 0;
  }

  if (platform !== "linux") {
    streams.stderr.write(
      `service ${action}: systemd user services are supported on Linux only (detected platform: ${platform}).\n`
    );
    return 1;
  }

  const unitPath = resolveServiceUnitPath(options.home);
  const existsImpl = options.existsSync ?? existsSync;
  const unlinkImpl = options.unlinkSync ?? unlinkSync;
  const writeUnit = options.writeUnitAtomic ?? writeServiceUnitAtomic;

  if (action === "install") {
    const unitContent = renderServiceUnit(options);
    try {
      writeUnit(unitPath, unitContent);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      streams.stderr.write(`service install: ${message}\n`);
      return 1;
    }

    const reloadResult = runSystemctl(["daemon-reload"], options, true);
    if (reloadResult.spawnError !== undefined || reloadResult.code !== 0) {
      const detail = reloadResult.spawnError ?? (reloadResult.stderr.trim() || `exit code ${reloadResult.code}`);
      streams.stderr.write(`service install: unit written to ${unitPath}, but 'systemctl --user daemon-reload' failed: ${detail}\n`);
      return reloadResult.code || 1;
    }

    if (options.enable) {
      const enableResult = runSystemctl(["enable", SYSTEMD_SERVICE_NAME], options, true);
      if (enableResult.spawnError !== undefined || enableResult.code !== 0) {
        const detail = enableResult.spawnError ?? (enableResult.stderr.trim() || `exit code ${enableResult.code}`);
        streams.stderr.write(`service install: 'systemctl --user enable ${SYSTEMD_SERVICE_NAME}' failed: ${detail}\n`);
        return enableResult.code || 1;
      }
    }

    if (options.start) {
      const startResult = runSystemctl(["start", SYSTEMD_SERVICE_NAME], options, true);
      if (startResult.spawnError !== undefined || startResult.code !== 0) {
        const detail = startResult.spawnError ?? (startResult.stderr.trim() || `exit code ${startResult.code}`);
        streams.stderr.write(`service install: 'systemctl --user start ${SYSTEMD_SERVICE_NAME}' failed: ${detail}\n`);
        return startResult.code || 1;
      }
    }

    streams.stdout.write(`Installed systemd user service unit: ${unitPath}\n`);
    streams.stdout.write("Reloaded systemd user daemon.\n");
    if (options.enable) {
      streams.stdout.write(`Enabled ${SYSTEMD_SERVICE_NAME}.\n`);
    }
    if (options.start) {
      streams.stdout.write(`Started ${SYSTEMD_SERVICE_NAME}.\n`);
    }
    if (!options.enable && !options.start) {
      streams.stdout.write(`Enable and start with: systemctl --user enable --now ${SYSTEMD_SERVICE_NAME}\n`);
    }
    return 0;
  }

  if (action === "uninstall") {
    // Best-effort stop and disable so uninstall is idempotent even when stopped or absent (REQ-254).
    const stopResult = runSystemctl(["stop", SYSTEMD_SERVICE_NAME], options, true);
    if (stopResult.spawnError !== undefined) {
      streams.stderr.write(`service uninstall: failed to run 'systemctl --user': ${stopResult.spawnError}\n`);
      return 1;
    }
    runSystemctl(["disable", SYSTEMD_SERVICE_NAME], options, true);

    let removed = false;
    if (existsImpl(unitPath)) {
      try {
        unlinkImpl(unitPath);
        removed = true;
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        streams.stderr.write(`service uninstall: failed to remove ${unitPath}: ${message}\n`);
        return 1;
      }
    }

    const reloadResult = runSystemctl(["daemon-reload"], options, true);
    if (reloadResult.spawnError !== undefined || reloadResult.code !== 0) {
      const detail = reloadResult.spawnError ?? (reloadResult.stderr.trim() || `exit code ${reloadResult.code}`);
      streams.stderr.write(`service uninstall: 'systemctl --user daemon-reload' failed: ${detail}\n`);
      return reloadResult.code || 1;
    }

    streams.stdout.write(
      removed
        ? `Removed systemd user service unit: ${unitPath}\n`
        : `Systemd user service unit was already absent: ${unitPath}\n`
    );
    return 0;
  }

  // Delegate status / start / stop / restart / reload directly to systemctl --user (REQ-254).
  const systemctlArgs =
    action === "status"
      ? ["status", "--no-pager", SYSTEMD_SERVICE_NAME]
      : [action, SYSTEMD_SERVICE_NAME];
  const result = runSystemctl(systemctlArgs, options, options.streams !== undefined);
  if (result.spawnError !== undefined) {
    streams.stderr.write(`service ${action}: failed to execute 'systemctl --user': ${result.spawnError}\n`);
    return 1;
  }
  if (options.streams !== undefined) {
    if (result.stdout.length > 0) {
      streams.stdout.write(result.stdout);
    }
    if (result.stderr.length > 0) {
      streams.stderr.write(result.stderr);
    }
  }
  return result.code;
}
