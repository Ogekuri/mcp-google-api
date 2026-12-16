/**
 * @file serviceUpdater.ts
 * @brief Periodic transparent auto-updater for unattended systemd service mode.
 * @details Runs only when service mode is active and `autoUpdate === true`. Polls the
 * npm registry every `autoUpdateIntervalMinutes` minutes (default 5, bypassing the
 * 24-hour startup idle cache) with an overlap guard, verifies execution from the npm
 * global package root (preventing dev-checkout restart loops), runs
 * `npm install -g mcp-google-api@latest` asynchronously with ENOENT global-tree purge
 * recovery so active HTTP requests stay unblocked, keeps serving uninterrupted on any
 * error, and invokes soft-shutdown exiting 0 on upgrade success so systemd
 * `Restart=always` boots the new version transparently (PRJ-031, DES-034, REQ-255..REQ-259).
 * @satisfies PRJ-031, DES-034, REQ-255, REQ-256, REQ-257, REQ-258, REQ-259
 */

import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Logger } from "../index.js";
import {
  DEFAULT_PACKAGE_NAME,
  probeLatestVersion,
  type AutoUpdateCheckerDeps,
  type LatestVersionProbe,
} from "./autoUpdate.js";
import {
  NPM_GLOBAL_ROOT_ARGUMENTS,
  PACKAGE_UPGRADE_COMMAND,
  REIFY_ENOENT_SIGNATURE,
  purgeGlobalPackageTree,
} from "./upgradeManager.js";

/** @brief Minimal logger contract consumed by `ServiceUpdater`. */
export interface ServiceUpdaterLogger {
  debug: (...args: unknown[]) => void;
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

/** @brief Result of one asynchronous child-process command execution. */
export interface AsyncCommandResult {
  code: number;
  stdout: string;
  stderr: string;
  error?: Error;
}

/** @brief Active configuration snapshot for `ServiceUpdater`. */
export interface ServiceUpdaterConfig {
  enabled: boolean;
  intervalMinutes: number;
  currentVersion: string;
}

/** @brief Discriminated outcome returned by `ServiceUpdater.checkOnce()`. */
export type ServiceUpdateCheckOutcome =
  | { status: "disabled" }
  | { status: "skipped-in-progress" }
  | { status: "current"; version: string }
  | { status: "check-failed"; message: string }
  | { status: "skipped-non-global"; latestVersion: string }
  | { status: "upgrade-failed"; code: number; message: string }
  | { status: "upgraded"; fromVersion: string; toVersion: string };

/** @brief Timer handle returned by `setInterval`. */
export interface IntervalHandle {
  unref?: () => void;
}

/**
 * @brief Dependency injection surface of `ServiceUpdater`.
 * @details Every I/O, timer, network, and subprocess boundary is injectable so
 * unit tests run deterministically without real timers, network calls, or npm
 * mutations (DES-034, TST-043).
 * @satisfies DES-034
 */
export interface ServiceUpdaterDeps {
  /** Registry version probe; defaults to `probeLatestVersion` (bypasses idle cache). */
  probeLatest?: (deps: AutoUpdateCheckerDeps) => Promise<LatestVersionProbe>;
  /** Async global package directory resolver; defaults to async `npm prefix -g`. */
  resolveGlobalDir?: () => Promise<string | undefined>;
  /** Async child-process runner; defaults to `child_process.spawn`. */
  runAsyncCommand?: (command: readonly string[]) => Promise<AsyncCommandResult>;
  /** Global package tree ENOENT recovery purge; defaults to `purgeGlobalPackageTree`. */
  purgeGlobalTree?: () => boolean;
  /** Running package root directory compared against the npm global root. */
  packageRoot?: string;
  /** Symlink resolver for global-root comparison; defaults to `realpathSync`. */
  realpathSync?: (path: string) => string;
  /** Callback triggered after a successful self-upgrade to initiate soft-shutdown exiting 0. */
  onUpgradeReady: (fromVersion: string, toVersion: string) => Promise<void> | void;
  /** Diagnostics sink; defaults to `Logger`. */
  logger?: ServiceUpdaterLogger;
  /** Injectable `setInterval` function. */
  setIntervalFn?: (callback: () => void, ms: number) => IntervalHandle;
  /** Injectable `clearInterval` function. */
  clearIntervalFn?: (handle: IntervalHandle) => void;
}

/**
 * @brief Executes a command asynchronously via `child_process.spawn` without blocking the event loop.
 * @details Uses the user home directory as neutral cwd and collects stdout/stderr in memory
 * so active HTTP requests continue being served while npm installs the update (REQ-257).
 * @param command {readonly string[]} Executable plus arguments.
 * @return {Promise<AsyncCommandResult>} Exit code, captured streams, and optional spawn error.
 * @satisfies REQ-257
 */
export function runAsyncPackageCommand(command: readonly string[]): Promise<AsyncCommandResult> {
  return new Promise<AsyncCommandResult>((resolveResult) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result: AsyncCommandResult) => {
      if (settled) return;
      settled = true;
      resolveResult(result);
    };
    try {
      const child = spawn(command[0], [...command.slice(1)], {
        cwd: homedir(),
        stdio: ["ignore", "pipe", "pipe"],
        shell: process.platform === "win32",
      });
      child.stdout?.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf-8");
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf-8");
      });
      child.once("error", (error: Error) => {
        finish({ code: 1, stdout, stderr, error });
      });
      child.once("close", (code) => {
        finish({ code: code ?? 1, stdout, stderr });
      });
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      finish({ code: 1, stdout, stderr, error: err });
    }
  });
}

/**
 * @brief Resolves the npm global package directory asynchronously via `npm prefix -g`.
 * @details Mirrors `resolveGlobalPackageDir` without blocking the HTTP server event loop
 * (REQ-256, REQ-257).
 * @param runCommand {(command: readonly string[]) => Promise<AsyncCommandResult>} Async command runner.
 * @param platform {NodeJS.Platform} Target platform (default `process.platform`).
 * @return {Promise<string | undefined>} Global package directory, or undefined on failure.
 * @satisfies REQ-256
 */
export async function resolveGlobalPackageDirAsync(
  runCommand: (command: readonly string[]) => Promise<AsyncCommandResult> = runAsyncPackageCommand,
  platform: NodeJS.Platform = process.platform
): Promise<string | undefined> {
  const result = await runCommand(["npm", ...NPM_GLOBAL_ROOT_ARGUMENTS]);
  if (result.error || result.code !== 0) {
    return undefined;
  }
  const prefix = result.stdout.trim();
  if (prefix.length === 0) {
    return undefined;
  }
  const globalNodeModulesDir =
    platform === "win32" ? join(prefix, "node_modules") : join(prefix, "lib", "node_modules");
  return join(globalNodeModulesDir, DEFAULT_PACKAGE_NAME);
}

/**
 * @brief Resolves the running package root directory from the current module URL.
 * @param moduleUrl {string} Module URL (defaults to `import.meta.url`).
 * @return {string} Absolute package root directory.
 */
function resolveDefaultPackageRoot(moduleUrl: string = import.meta.url): string {
  const currentDir = dirname(fileURLToPath(moduleUrl));
  const tail = currentDir.split(/[\\/]/).pop();
  if (tail === "utils") {
    return resolve(currentDir, "..", "..");
  }
  return resolve(currentDir, "..");
}

/**
 * @brief Periodic transparent auto-updater for unattended service mode.
 * @details Schedules periodic npm registry checks, guards against concurrent overlap,
 * verifies global npm installation eligibility, executes non-blocking async upgrades
 * with ENOENT global-tree purge recovery, survives transient check/upgrade errors
 * without interrupting traffic, and supports live start/stop/reschedule on `SIGHUP`
 * configuration reload (PRJ-031, DES-034, REQ-255..REQ-259).
 * @satisfies PRJ-031, DES-034, REQ-255, REQ-256, REQ-257, REQ-258, REQ-259
 */
export class ServiceUpdater {
  private config: ServiceUpdaterConfig;
  private readonly deps: ServiceUpdaterDeps;
  private readonly logger: ServiceUpdaterLogger;
  private readonly setIntervalFn: (callback: () => void, ms: number) => IntervalHandle;
  private readonly clearIntervalFn: (handle: IntervalHandle) => void;
  private timer: IntervalHandle | null = null;
  private inProgress = false;
  private stopped = false;

  constructor(config: ServiceUpdaterConfig, deps: ServiceUpdaterDeps) {
    this.config = { ...config };
    this.deps = deps;
    this.logger = deps.logger ?? Logger;
    this.setIntervalFn =
      deps.setIntervalFn ?? ((callback, ms) => setInterval(callback, ms) as unknown as IntervalHandle);
    this.clearIntervalFn =
      deps.clearIntervalFn ?? ((handle) => clearInterval(handle as unknown as NodeJS.Timeout));
  }

  /**
   * @brief Starts the periodic update check timer when enabled.
   * @details Idempotent: clears any previous timer before scheduling. Uses `.unref()`
   * so the timer does not prevent orderly process exit.
   * @return {void}
   * @satisfies REQ-255
   */
  start(): void {
    this.stopped = false;
    this.clearTimer();
    if (!this.config.enabled) {
      this.logger.info("Service periodic auto-update is disabled.");
      return;
    }
    const intervalMs = Math.max(1, this.config.intervalMinutes) * 60 * 1000;
    this.timer = this.setIntervalFn(() => {
      void this.checkOnce();
    }, intervalMs);
    this.timer.unref?.();
    this.logger.info(
      `Service periodic auto-update scheduled every ${this.config.intervalMinutes} minute(s) (current version: ${this.config.currentVersion}).`
    );
  }

  /**
   * @brief Stops any active update timer and suppresses further checks.
   * @return {void}
   * @satisfies REQ-249, REQ-255
   */
  stop(): void {
    this.stopped = true;
    this.clearTimer();
  }

  /**
   * @brief Dynamically updates enablement and check interval on live `SIGHUP` reload.
   * @details Starts, stops, or reschedules the timer only when effective settings change
   * (REQ-251, REQ-255).
   * @param next {{ enabled: boolean; intervalMinutes: number }} Updated settings.
   * @return {void}
   * @satisfies REQ-251, REQ-255
   */
  reconfigure(next: { enabled: boolean; intervalMinutes: number }): void {
    if (this.stopped) {
      return;
    }
    const changed =
      this.config.enabled !== next.enabled ||
      this.config.intervalMinutes !== next.intervalMinutes;
    this.config = {
      ...this.config,
      enabled: next.enabled,
      intervalMinutes: next.intervalMinutes,
    };
    if (!changed) {
      return;
    }
    this.clearTimer();
    if (!this.config.enabled) {
      this.logger.info("Service periodic auto-update disabled via configuration reload.");
      return;
    }
    this.start();
  }

  /**
   * @brief Returns whether a periodic update timer is currently scheduled.
   * @return {boolean} True when the timer is active.
   */
  isScheduled(): boolean {
    return this.timer !== null;
  }

  /**
   * @brief Executes one check-and-upgrade cycle with overlap, eligibility, and error guards.
   * @details Bypasses the 24-hour startup idle cache (REQ-255), checks global npm package-root
   * eligibility (REQ-256), performs non-blocking async `npm install -g mcp-google-api@latest`
   * with ENOENT purge recovery (REQ-257), triggers soft-shutdown on success (REQ-258), and
   * tolerates every network/upgrade failure without throwing (REQ-259).
   * @return {Promise<ServiceUpdateCheckOutcome>} Structured cycle outcome.
   * @satisfies REQ-255, REQ-256, REQ-257, REQ-258, REQ-259
   */
  async checkOnce(): Promise<ServiceUpdateCheckOutcome> {
    if (this.stopped || !this.config.enabled) {
      return { status: "disabled" };
    }
    if (this.inProgress) {
      this.logger.debug("Service auto-update check skipped: previous check/upgrade still in progress.");
      return { status: "skipped-in-progress" };
    }
    this.inProgress = true;
    try {
      const probeImpl = this.deps.probeLatest ?? probeLatestVersion;
      const probe = await probeImpl({ currentVersion: this.config.currentVersion });

      if (probe.status === "disabled") {
        return { status: "disabled" };
      }
      if (probe.status === "unknown-version") {
        const message = "running package version is unknown";
        this.logger.warn(`Service auto-update check skipped: ${message}.`);
        return { status: "check-failed", message };
      }
      if (probe.status === "error") {
        this.logger.warn(`Service auto-update registry check failed: ${probe.message}`);
        return { status: "check-failed", message: probe.message };
      }
      if (probe.status === "current") {
        this.logger.debug(`Service auto-update check: running latest version ${probe.currentVersion}.`);
        return { status: "current", version: probe.currentVersion };
      }

      // Newer version available (REQ-256): verify global npm installation before self-installing.
      this.logger.info(
        `Service auto-update detected newer version: ${probe.currentVersion} -> ${probe.latestVersion}.`
      );
      const runCommand = this.deps.runAsyncCommand ?? runAsyncPackageCommand;
      const resolveGlobal =
        this.deps.resolveGlobalDir ?? (() => resolveGlobalPackageDirAsync(runCommand));
      const globalDir = await resolveGlobal();
      const runningRoot = this.deps.packageRoot ?? resolveDefaultPackageRoot();
      const realpath = this.deps.realpathSync ?? realpathSync;

      const normalizeReal = (p: string): string => {
        try {
          return realpath(p);
        } catch {
          return resolve(p);
        }
      };

      if (globalDir === undefined || normalizeReal(runningRoot) !== normalizeReal(globalDir)) {
        this.logger.warn(
          `Service auto-update skipped: running from non-global path (${runningRoot}); global package root is ${globalDir ?? "unresolved"}.`
        );
        return { status: "skipped-non-global", latestVersion: probe.latestVersion };
      }

      // Asynchronous non-blocking npm upgrade with ENOENT global-tree recovery (REQ-257).
      this.logger.info(`Installing ${DEFAULT_PACKAGE_NAME}@latest (${probe.latestVersion}) asynchronously...`);
      let attempt = await runCommand(PACKAGE_UPGRADE_COMMAND);
      if (attempt.code !== 0 && !attempt.error && REIFY_ENOENT_SIGNATURE.test(attempt.stderr)) {
        this.logger.warn("Service auto-update hit npm ENOENT reify error; purging global package tree and retrying once.");
        const purge = this.deps.purgeGlobalTree ?? (() => purgeGlobalPackageTree());
        purge();
        attempt = await runCommand(PACKAGE_UPGRADE_COMMAND);
      }

      if (attempt.error || attempt.code !== 0) {
        const message =
          attempt.error?.message ?? (attempt.stderr.trim() || `npm exited with code ${attempt.code}`);
        this.logger.error(`Service auto-update failed (continuing to serve current version): ${message}`);
        return { status: "upgrade-failed", code: attempt.code || 1, message };
      }

      // Successful upgrade: stop timer and trigger soft-shutdown exiting 0 so systemd restarts (REQ-258).
      this.stop();
      this.logger.info(
        `Service auto-update installed ${DEFAULT_PACKAGE_NAME} ${probe.currentVersion} -> ${probe.latestVersion}; initiating soft-shutdown for restart.`
      );
      await this.deps.onUpgradeReady(probe.currentVersion, probe.latestVersion);
      return {
        status: "upgraded",
        fromVersion: probe.currentVersion,
        toVersion: probe.latestVersion,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Service auto-update unexpected error (continuing to serve): ${message}`);
      return { status: "check-failed", message };
    } finally {
      this.inProgress = false;
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      this.clearIntervalFn(this.timer);
      this.timer = null;
    }
  }
}
