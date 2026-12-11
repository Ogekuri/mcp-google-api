/**
 * @file cliInstaller.ts
 * @brief Orchestrate MCP-server registration for enabled CLIs.
 * @details Loads the enabled-CLI settings and, for each enabled CLI, registers
 * the stdio `mcp-google-api` entry in that CLI's MCP configuration.
 * Uninstallation is the exact reciprocal operation. Per-CLI failures are
 * collected without stopping the remaining CLIs.
 * @satisfies PRJ-015, REQ-114, REQ-115, REQ-116
 */

import { loadCliSettings, MCP_SERVER_NAME } from "./cliSettings.js";
import {
  resolveInstalledLauncher,
  type InstalledLauncherDeps,
} from "./installedLauncher.js";
import {
  applyServerRegistration,
  CLI_TARGETS,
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
 * @brief Build the stdio MCP-server registration entry.
 * @details Returns the injected absolute launcher when supplied, otherwise
 * resolves the global installation through `resolveInstalledLauncher`
 * (DES-030). The entry carries no `env` payload: the registered server reads
 * its API key from its own configuration file at startup (REQ-142), so CLI
 * registrations never embed keys or environment setup (REQ-114). Resolution
 * failures propagate the remediation diagnostic so no name-only spec is ever
 * persisted (REQ-234, REQ-236). Complexity O(1) plus one `npm prefix -g`
 * child round-trip when the launcher is not injected.
 * @param launcher {McpServerRegistration | undefined} Pre-resolved absolute launcher; resolution runs when omitted.
 * @param deps {InstalledLauncherDeps} Optional resolver dependency overrides.
 * @return {McpServerRegistration} Absolute stdio registration entry.
 * @throws {Error} When the global launcher cannot be resolved (REQ-236).
 * @see resolveInstalledLauncher
 * @satisfies REQ-114, REQ-232, REQ-234, REQ-236
 */
export function buildServerRegistration(
  launcher?: McpServerRegistration,
  deps: InstalledLauncherDeps = {}
): McpServerRegistration {
  if (launcher !== undefined) {
    return launcher;
  }
  const resolution = resolveInstalledLauncher(deps);
  if (!resolution.ok) {
    throw new Error(resolution.error);
  }
  return resolution.launcher;
}

/**
 * @brief Install the MCP server entry per enabled CLI.
 * @details For each enabled CLI in settings order: registers the stdio entry
 * via `applyServerRegistration` (no key or environment payload; the server
 * reads its configuration file at startup, REQ-142), rewriting any legacy
 * entry with the resolved absolute launcher (REQ-232). Failures are collected
 * per CLI and remaining CLIs still run. Complexity O(C) over the enabled CLI
 * set with one configuration read-modify-write per CLI.
 * @param options {object} `{ home?, launcher?, launcherResolutionDeps? }`.
 * @return {CliOperationResult} Per-CLI summaries and failure diagnostics.
 * @throws {Error} When the absolute launcher cannot be resolved (REQ-236).
 * @see buildServerRegistration
 * @see applyServerRegistration
 * @satisfies REQ-114, REQ-116, REQ-232, REQ-234, REQ-236
 */
export function installEnabledCliResources(options: {
  home?: string;
  launcher?: McpServerRegistration;
  launcherResolutionDeps?: InstalledLauncherDeps;
}): CliOperationResult {
  const entry = buildServerRegistration(options.launcher, options.launcherResolutionDeps ?? {});
  const result: CliOperationResult = { summaries: [], errors: [] };
  for (const cli of loadCliSettings(options.home).enabled) {
    const target = CLI_TARGETS[cli as CliTargetId];
    if (target === undefined) {
      result.errors.push(`Unsupported CLI: ${cli}`);
      continue;
    }
    try {
      applyServerRegistration(target, MCP_SERVER_NAME, entry, options.home);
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
 * server entry from every enabled CLI. Missing entries count as removed
 * without failure; per-CLI failures are collected and remaining CLIs still
 * run. Complexity O(C) over the enabled CLI set with one configuration
 * read-modify-write per CLI.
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
