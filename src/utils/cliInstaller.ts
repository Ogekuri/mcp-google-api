/**
 * @file cliInstaller.ts
 * @brief Orchestrate MCP-server registration for enabled CLIs.
 * @details Loads the enabled-CLI settings and, for each enabled CLI, registers
 * the stdio `mcp-google-api` entry in that CLI's MCP configuration: the
 * home-referenced launcher for the six clients that expand `~/`, and the
 * absolute launcher for opencode, whose OpenCode V2 configuration passes
 * command elements verbatim (REQ-238, LIM-010). Uninstallation is the exact
 * reciprocal operation. Per-CLI failures are collected without stopping the
 * remaining CLIs.
 * @satisfies PRJ-015, REQ-114, REQ-115, REQ-116, REQ-238
 */

import { loadCliSettings, MCP_SERVER_NAME } from "./cliSettings.js";
import {
  resolveInstalledLauncher,
  toAbsoluteRegistration,
  type InstalledLauncherDeps,
} from "./installedLauncher.js";
import {
  applyServerRegistration,
  CLI_TARGETS,
  type CliTarget,
  type CliTargetId,
  type McpServerRegistration,
} from "./cliTargets.js";

/**
 * @brief Per-CLI outcome of one install or uninstall run.
 * @details `server` counts the MCP registration written (1) or removed (0)
 * for that CLI.
 * @satisfies REQ-116, REQ-166
 */
export interface CliOperationSummary {
  cli: string;
  server: number;
}

/**
 * @brief Aggregate outcome of one install or uninstall run.
 * @details Both lists are empty when no CLI is enabled (REQ-116, REQ-119).
 */
export interface CliOperationResult {
  summaries: CliOperationSummary[];
  errors: string[];
}

/**
 * @brief Resolved stdio registration entry in both path forms.
 * @details Both forms launch the same Node.js executable plus the same
 * global launcher with `start --stdio` and carry no `env` payload (REQ-114).
 * @satisfies REQ-114, REQ-238
 */
export interface ServerRegistrationEntry {
  /** Home-referenced entry written to the `homeReference` targets (REQ-238, REQ-239). */
  launcher: McpServerRegistration;
  /** Absolute-path entry written to the `absolute` targets that pass command elements verbatim (LIM-010). */
  absoluteLauncher: McpServerRegistration;
}

/**
 * @brief Injection surface of one install run.
 * @details `launcher` and `absoluteLauncher` are pre-resolved entries; the
 * resolver runs only when `launcher` is omitted. `home` is the injectable
 * home root of the CLI configurations.
 */
export interface ServerRegistrationOptions {
  home?: string;
  launcher?: McpServerRegistration;
  absoluteLauncher?: McpServerRegistration;
  launcherResolutionDeps?: InstalledLauncherDeps;
}

/**
 * @brief Build the stdio MCP-server registration entry in both path forms.
 * @details Returns the injected entries when supplied; an injected
 * home-referenced `launcher` without its `absoluteLauncher` twin is expanded
 * against the effective home. Otherwise resolves the global installation
 * through `resolveInstalledLauncher` (DES-030). The entries carry no `env`
 * payload: the registered server reads its API key from its own
 * configuration file at startup (REQ-142), so CLI registrations never embed
 * keys or environment setup (REQ-114). Resolution failures propagate the
 * remediation diagnostic so no name-only spec is ever persisted (REQ-234,
 * REQ-236). Complexity O(1) plus one `npm prefix -g` child round-trip when
 * the launcher is not injected.
 * @param options {ServerRegistrationOptions} Optional launcher, absolute launcher, home, and resolver dependency overrides.
 * @return {ServerRegistrationEntry} Home-referenced and absolute stdio registration entries.
 * @throws {Error} When the global launcher cannot be resolved (REQ-236).
 * @see resolveInstalledLauncher
 * @see toAbsoluteRegistration
 * @satisfies REQ-114, REQ-232, REQ-234, REQ-236, REQ-238
 */
export function buildServerRegistration(options: ServerRegistrationOptions = {}): ServerRegistrationEntry {
  if (options.launcher !== undefined) {
    return {
      launcher: options.launcher,
      absoluteLauncher:
        options.absoluteLauncher ?? toAbsoluteRegistration(options.launcher, options.home),
    };
  }
  const resolution = resolveInstalledLauncher(options.launcherResolutionDeps ?? {});
  if (!resolution.ok) {
    throw new Error(resolution.error);
  }
  return { launcher: resolution.launcher, absoluteLauncher: resolution.absoluteLauncher };
}

/**
 * @brief Select the registration entry matching the launcher path style of a CLI target.
 * @details Targets that pass command elements verbatim, such as OpenCode V2,
 * receive the absolute entry because they never expand `~/` (LIM-010); every
 * other target receives the home-referenced entry (REQ-238, REQ-239).
 * @param target {CliTarget} CLI adapter.
 * @param registration {ServerRegistrationEntry} Resolved registration entry in both path forms.
 * @return {McpServerRegistration} Entry to write for the target.
 * @note Complexity O(1). Pure; no side effects.
 * @satisfies REQ-238, LIM-010
 */
export function entryForTarget(
  target: CliTarget,
  registration: ServerRegistrationEntry
): McpServerRegistration {
  return target.launcherPathStyle === "absolute"
    ? registration.absoluteLauncher
    : registration.launcher;
}

/**
 * @brief Install the MCP server entry per enabled CLI.
 * @details For each enabled CLI in settings order: registers the stdio entry
 * via `applyServerRegistration` (no key or environment payload; the server
 * reads its configuration file at startup, REQ-142), rewriting any legacy
 * entry with the resolved launcher (REQ-232) and, for opencode, removing the
 * deprecated `mcp.<name>` entry written by earlier versions. Failures are
 * collected per CLI and remaining CLIs still run. Complexity O(C) over the
 * enabled CLI set with one configuration read-modify-write per CLI.
 * @param options {ServerRegistrationOptions} `{ home?, launcher?, absoluteLauncher?, launcherResolutionDeps? }`.
 * @return {CliOperationResult} Per-CLI summaries and failure diagnostics.
 * @throws {Error} When the global launcher cannot be resolved (REQ-236).
 * @see buildServerRegistration
 * @see entryForTarget
 * @see applyServerRegistration
 * @satisfies REQ-114, REQ-116, REQ-232, REQ-234, REQ-236, REQ-238
 */
export function installEnabledCliResources(options: ServerRegistrationOptions = {}): CliOperationResult {
  const registration = buildServerRegistration(options);
  const result: CliOperationResult = { summaries: [], errors: [] };
  for (const cli of loadCliSettings(options.home).enabled) {
    const target = CLI_TARGETS[cli as CliTargetId];
    if (target === undefined) {
      result.errors.push(`Unsupported CLI: ${cli}`);
      continue;
    }
    try {
      applyServerRegistration(target, MCP_SERVER_NAME, entryForTarget(target, registration), options.home);
      result.summaries.push({ cli: target.id, server: 1 });
    } catch (error: unknown) {
      result.errors.push(`${target.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return result;
}

/**
 * @brief Remove the MCP server entry per enabled CLI.
 * @details Reciprocal of `installEnabledCliResources`: removes the managed
 * server entry from every enabled CLI, including both opencode positions
 * (REQ-115). Missing entries count as removed without failure; per-CLI
 * failures are collected and remaining CLIs still run. Complexity O(C) over
 * the enabled CLI set with one configuration read-modify-write per CLI.
 * @param options {object} `{ home? }`.
 * @return {CliOperationResult} Per-CLI summaries and failure diagnostics.
 * @see applyServerRegistration
 * @satisfies REQ-115, REQ-116
 */
export function uninstallEnabledCliResources(options: { home?: string }): CliOperationResult {
  const result: CliOperationResult = { summaries: [], errors: [] };
  for (const cli of loadCliSettings(options.home).enabled) {
    const target = CLI_TARGETS[cli as CliTargetId];
    if (target === undefined) {
      result.errors.push(`Unsupported CLI: ${cli}`);
      continue;
    }
    try {
      applyServerRegistration(target, MCP_SERVER_NAME, undefined, options.home);
      result.summaries.push({ cli: target.id, server: 0 });
    } catch (error: unknown) {
      result.errors.push(`${target.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return result;
}
