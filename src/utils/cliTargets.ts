/**
 * @file cliTargets.ts
 * @brief Provide per-CLI MCP-configuration adapters.
 * @details Defines one adapter for each supported CLI agent
 * (`antigravity`, `claude`, `codex`, `copilot`, `openclaw`, `opencode`,
 * `pi`) resolving the MCP configuration file from an injectable home root.
 * Registry iteration order is alphabetical, driving every printed CLI list
 * (REQ-110, REQ-117). MCP registration applies read-modify-write: JSON
 * targets merge the managed entry inside the target's MCP map (`mcpServers`,
 * or `mcp` for opencode, REQ-112) preserving every unrelated key; the TOML
 * target (codex) appends or removes the `[mcp_servers.<name>]` table without
 * touching other tables.
 * @satisfies DES-017, DES-019, REQ-110, REQ-112
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/**
 * @brief Canonical identifiers of the supported CLI agents.
 * @details Registry order is alphabetical: antigravity, claude, codex,
 * copilot, openclaw, opencode, pi (REQ-110, REQ-117).
 */
export type CliTargetId =
  | "antigravity"
  | "claude"
  | "codex"
  | "copilot"
  | "openclaw"
  | "opencode"
  | "pi";

/**
 * @brief MCP-server registration entry written into CLI configurations.
 * @details stdio launcher shape consumed by every supported CLI agent.
 */
export interface McpServerRegistration {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

/**
 * @brief Configuration format of one CLI's MCP configuration file.
 * @details `json` targets expose an MCP object map keyed per CLI
 * (`mcpServers` by default; `mcp` for opencode, REQ-112); `toml` targets
 * expose `mcp_servers` tables (codex `config.toml`).
 */
export type CliConfigFormat = "json" | "toml";

/**
 * @brief Adapter describing one supported CLI installation target.
 * @details Pure path/format descriptor; all operations are module functions
 * parameterized by the adapter so each CLI stays data-driven.
 */
export interface CliTarget {
  id: CliTargetId;
  configFormat: CliConfigFormat;
  mcpConfigPath(home?: string): string;
  /**
   * @brief JSON root key holding the MCP-server map of a `json` target.
   * @details Defaults to `mcpServers`; opencode uses `mcp` (REQ-112).
   * Ignored by `toml` targets.
   */
  jsonMcpMapKey?: string;
}

/** @brief Resolve the effective home root. */
function homeRoot(home?: string): string {
  return home ?? (process.env.HOME ?? process.cwd());
}

/** @brief pi adapter: `~/.pi/agent/mcp.json`. */
const PI_TARGET: CliTarget = {
  id: "pi",
  configFormat: "json",
  mcpConfigPath: (home) => join(homeRoot(home), ".pi", "agent", "mcp.json"),
};

/** @brief openclaw adapter: `~/.openclaw/openclaw.json`. */
const OPENCLAW_TARGET: CliTarget = {
  id: "openclaw",
  configFormat: "json",
  mcpConfigPath: (home) => join(homeRoot(home), ".openclaw", "openclaw.json"),
};

/** @brief codex adapter: `~/.codex/config.toml`. */
const CODEX_TARGET: CliTarget = {
  id: "codex",
  configFormat: "toml",
  mcpConfigPath: (home) => join(homeRoot(home), ".codex", "config.toml"),
};

/** @brief antigravity adapter: `~/.gemini/settings.json`. */
const ANTIGRAVITY_TARGET: CliTarget = {
  id: "antigravity",
  configFormat: "json",
  mcpConfigPath: (home) => join(homeRoot(home), ".gemini", "settings.json"),
};

/** @brief claude adapter: `~/.claude.json`. */
const CLAUDE_TARGET: CliTarget = {
  id: "claude",
  configFormat: "json",
  mcpConfigPath: (home) => join(homeRoot(home), ".claude.json"),
};

/** @brief copilot adapter: `~/.copilot/mcp.json`. */
const COPILOT_TARGET: CliTarget = {
  id: "copilot",
  configFormat: "json",
  mcpConfigPath: (home) => join(homeRoot(home), ".copilot", "mcp.json"),
};

/**
 * @brief opencode adapter: `~/.config/opencode/opencode.json`.
 * @details MCP registration targets the JSON `mcp` map (REQ-112).
 */
const OPENCODE_TARGET: CliTarget = {
  id: "opencode",
  configFormat: "json",
  jsonMcpMapKey: "mcp",
  mcpConfigPath: (home) => join(homeRoot(home), ".config", "opencode", "opencode.json"),
};

/**
 * @brief Registry of supported CLI adapters keyed by canonical name.
 * @details Insertion order is alphabetical and defines the `show` CLI
 * Configuration table order (REQ-117) and the supported-name listing in
 * diagnostics (REQ-110).
 * @satisfies REQ-110, REQ-117
 */
export const CLI_TARGETS: Record<CliTargetId, CliTarget> = {
  antigravity: ANTIGRAVITY_TARGET,
  claude: CLAUDE_TARGET,
  codex: CODEX_TARGET,
  copilot: COPILOT_TARGET,
  openclaw: OPENCLAW_TARGET,
  opencode: OPENCODE_TARGET,
  pi: PI_TARGET,
};

/**
 * @brief Resolve a CLI adapter by user-supplied name.
 * @details Trims surrounding whitespace and lowercases before the registry
 * lookup, matching `antigravity`, `claude`, `codex`, `copilot`, `openclaw`,
 * `opencode`, `pi` case-insensitively (REQ-110).
 * @param name {string} CLI name from the command line.
 * @return {CliTarget | undefined} Matching adapter; undefined when unsupported.
 * @satisfies REQ-110
 */
export function resolveCliTarget(name: string): CliTarget | undefined {
  return CLI_TARGETS[name.trim().toLowerCase() as CliTargetId];
}

/**
 * @brief Comma-separated list of supported CLI names for diagnostics.
 * @return {string} Alphabetically ordered `antigravity, claude, codex, copilot, openclaw, opencode, pi` (REQ-110).
 * @satisfies REQ-110
 */
export function supportedCliNames(): string {
  return (Object.keys(CLI_TARGETS) as CliTargetId[]).join(", ");
}

/**
 * @brief Read and parse a JSON MCP configuration file.
 * @details Missing files yield `{}`; malformed JSON throws so the caller can
 * fail that CLI without ever overwriting the user's file.
 * @param configPath {string} Target configuration file path.
 * @return {Record<string, unknown>} Parsed JSON object.
 * @throws {Error} When the file exists but is not valid JSON.
 */
function readJsonConfig(configPath: string): Record<string, unknown> {
  if (!existsSync(configPath)) return {};
  const parsed: unknown = JSON.parse(readFileSync(configPath, "utf-8"));
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`configuration is not a JSON object: ${configPath}`);
  }
  return parsed as Record<string, unknown>;
}

/**
 * @brief Serialize and atomically write a JSON object to a file.
 * @details Two-space indentation, trailing newline, sibling `.tmp` write
 * followed by rename; parent directories are created on demand.
 * @param configPath {string} Target file path.
 * @param value {Record<string, unknown>} Object to serialize.
 * @return {void}
 * @throws {Error} When serialization, writing, or renaming fails.
 * @satisfies DES-019
 */
function writeJsonConfig(configPath: string, value: Record<string, unknown>): void {
  const temporary = `${configPath}.tmp`;
  mkdirSync(join(configPath, ".."), { recursive: true });
  writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", "utf-8");
  renameSync(temporary, configPath);
}

/**
 * @brief Register an MCP-server entry in a JSON MCP-map configuration.
 * @details Read-modify-write: parses the file (missing files start as `{}`),
 * upserts `<mapKey>.<serverName>` (default `mcpServers`; `mcp` for opencode,
 * REQ-112) leaving every unrelated key untouched, and replaces the file
 * atomically.
 * @param configPath {string} JSON configuration file path.
 * @param serverName {string} Server key inside the MCP map.
 * @param entry {McpServerRegistration} Registration entry to upsert.
 * @param mapKey {string} JSON root key holding the MCP map; defaults to `mcpServers`.
 * @return {void}
 * @throws {Error} When the existing file is malformed or the write fails.
 * @satisfies DES-019, REQ-112
 */
export function writeJsonMcpServerEntry(
  configPath: string,
  serverName: string,
  entry: McpServerRegistration,
  mapKey = "mcpServers"
): void {
  const config = readJsonConfig(configPath);
  const mcpServers = (config[mapKey] ?? {}) as Record<string, unknown>;
  if (mcpServers === null || typeof mcpServers !== "object" || Array.isArray(mcpServers)) {
    throw new Error(`${mapKey} is not an object: ${configPath}`);
  }
  mcpServers[serverName] = entry;
  config[mapKey] = mcpServers;
  writeJsonConfig(configPath, config);
}

/**
 * @brief Remove an MCP-server entry from a JSON MCP-map configuration.
 * @details Deletes `<mapKey>.<serverName>` (default `mcpServers`; `mcp` for
 * opencode, REQ-112) when present and rewrites the file atomically; an
 * empty map object is kept to minimize disruption. Missing files are a
 * successful no-op.
 * @param configPath {string} JSON configuration file path.
 * @param serverName {string} Server key inside the MCP map.
 * @param mapKey {string} JSON root key holding the MCP map; defaults to `mcpServers`.
 * @return {boolean} True when an entry was removed; false when absent.
 * @throws {Error} When the existing file is malformed or the write fails.
 * @satisfies DES-019, REQ-115
 */
export function removeJsonMcpServerEntry(
  configPath: string,
  serverName: string,
  mapKey = "mcpServers"
): boolean {
  if (!existsSync(configPath)) return false;
  const config = readJsonConfig(configPath);
  const mcpServers = config[mapKey];
  if (mcpServers === undefined) return false;
  if (mcpServers === null || typeof mcpServers !== "object" || Array.isArray(mcpServers)) {
    throw new Error(`${mapKey} is not an object: ${configPath}`);
  }
  const map = mcpServers as Record<string, unknown>;
  if (!(serverName in map)) return false;
  delete map[serverName];
  config[mapKey] = map;
  writeJsonConfig(configPath, config);
  return true;
}

/**
 * @brief Read one MCP-server entry from a JSON MCP-map configuration.
 * @param configPath {string} JSON configuration file path.
 * @param serverName {string} Server key inside the MCP map.
 * @param mapKey {string} JSON root key holding the MCP map; defaults to `mcpServers`.
 * @return {McpServerRegistration | undefined} Entry when registered; undefined otherwise.
 */
export function readJsonMcpServerEntry(
  configPath: string,
  serverName: string,
  mapKey = "mcpServers"
): McpServerRegistration | undefined {
  try {
    const config = readJsonConfig(configPath);
    const mcpServers = config[mapKey];
    if (mcpServers === null || typeof mcpServers !== "object" || Array.isArray(mcpServers)) {
      return undefined;
    }
    return (mcpServers as Record<string, McpServerRegistration>)[serverName];
  } catch {
    return undefined;
  }
}

/**
 * @brief Escape a value as a TOML basic string.
 * @details Escapes backslash and double-quote characters.
 * @param value {string} Raw string value.
 * @return {string} Quoted TOML basic string.
 */
function tomlString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * @brief Header line of one managed server's TOML table.
 * @param serverName {string} Server key inside `mcp_servers`.
 * @return {string} Exact `[mcp_servers.<serverName>]` header line.
 */
function tomlSectionHeader(serverName: string): string {
  return `[mcp_servers.${serverName}]`;
}

/**
 * @brief Remove one managed server's TOML table from raw content.
 * @details Deletes the `[mcp_servers.<name>]` header line plus its body up to
 * the next top-level `[` table header or EOF, collapsing the resulting
 * duplicate blank separators. Other tables are preserved byte-for-byte.
 * @param content {string} Raw TOML document content.
 * @param serverName {string} Server key inside `mcp_servers`.
 * @return {string} Content with the managed table removed.
 */
function removeTomlSection(content: string, serverName: string): string {
  const lines = content.split("\n");
  const header = tomlSectionHeader(serverName);
  const kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    if (skipping) {
      if (line.trimStart().startsWith("[")) {
        skipping = false;
      } else {
        continue;
      }
    } else if (line.trim() === header) {
      skipping = true;
      while (kept.length > 0 && kept[kept.length - 1].trim() === "") {
        kept.pop();
      }
      continue;
    }
    kept.push(line);
  }
  while (kept.length > 0 && kept[kept.length - 1].trim() === "") {
    kept.pop();
  }
  return kept.length > 0 ? kept.join("\n") + "\n" : "";
}

/**
 * @brief Detect one managed server's TOML table in raw content.
 * @param content {string} Raw TOML document content.
 * @param serverName {string} Server key inside `mcp_servers`.
 * @return {boolean} True when the `[mcp_servers.<name>]` header line exists.
 */
function hasTomlSection(content: string, serverName: string): boolean {
  return content.split("\n").some((line) => line.trim() === tomlSectionHeader(serverName));
}

/**
 * @brief Serialize a registration entry as TOML table lines.
 * @param entry {McpServerRegistration} Registration entry.
 * @return {string[]} `command`, optional `args`, and optional `env` lines.
 */
function registrationToTomlLines(entry: McpServerRegistration): string[] {
  const lines = [`command = ${tomlString(entry.command)}`];
  if (entry.args !== undefined) {
    lines.push(`args = [${entry.args.map((arg) => tomlString(arg)).join(", ")}]`);
  }
  if (entry.env !== undefined) {
    const pairs = Object.entries(entry.env).map(([key, value]) => `${tomlString(key)} = ${tomlString(value)}`);
    if (pairs.length > 0) lines.push(`env = { ${pairs.join(", ")} }`);
  }
  return lines;
}

/**
 * @brief Register an MCP-server table in a TOML configuration file.
 * @details Reads the file (missing files start empty), removes any existing
 * managed table, then appends the fresh `[mcp_servers.<name>]` table. Other
 * tables are preserved; the write is atomic via sibling `.tmp` + rename.
 * @param configPath {string} TOML configuration file path.
 * @param serverName {string} Server key inside `mcp_servers`.
 * @param entry {McpServerRegistration} Registration entry to write.
 * @return {void}
 * @throws {Error} When reading or writing fails.
 * @satisfies DES-019, REQ-112
 */
export function writeTomlMcpServerSection(
  configPath: string,
  serverName: string,
  entry: McpServerRegistration
): void {
  const previous = existsSync(configPath) ? readFileSync(configPath, "utf-8") : "";
  const base = removeTomlSection(previous, serverName);
  const table = [tomlSectionHeader(serverName), ...registrationToTomlLines(entry), ""].join("\n");
  const content = base.length > 0 ? base.replace(/\n*$/, "\n") + table : table;
  const temporary = `${configPath}.tmp`;
  mkdirSync(join(configPath, ".."), { recursive: true });
  writeFileSync(temporary, content, "utf-8");
  renameSync(temporary, configPath);
}

/**
 * @brief Remove an MCP-server table from a TOML configuration file.
 * @details Missing files and absent tables are successful no-ops; otherwise
 * the managed table is removed and the file is rewritten atomically.
 * @param configPath {string} TOML configuration file path.
 * @param serverName {string} Server key inside `mcp_servers`.
 * @return {boolean} True when a table was removed; false when absent.
 * @throws {Error} When reading or writing fails.
 * @satisfies DES-019, REQ-115
 */
export function removeTomlMcpServerSection(configPath: string, serverName: string): boolean {
  if (!existsSync(configPath)) return false;
  const previous = readFileSync(configPath, "utf-8");
  if (!hasTomlSection(previous, serverName)) return false;
  const content = removeTomlSection(previous, serverName);
  const temporary = `${configPath}.tmp`;
  writeFileSync(temporary, content, "utf-8");
  renameSync(temporary, configPath);
  return true;
}

/**
 * @brief Detect one managed server's TOML table in a configuration file.
 * @param configPath {string} TOML configuration file path.
 * @param serverName {string} Server key inside `mcp_servers`.
 * @return {boolean} True when the managed table header exists.
 */
export function hasTomlMcpServerSection(configPath: string, serverName: string): boolean {
  if (!existsSync(configPath)) return false;
  return hasTomlSection(readFileSync(configPath, "utf-8"), serverName);
}

/**
 * @brief Decode one TOML basic-string token produced by `tomlString`.
 * @details Reverses the `\\` and `\"` escapes emitted by the writer only.
 * @param value {string} Escaped token body without surrounding quotes.
 * @return {string} Decoded text.
 * @note Complexity O(n). Pure; no side effects.
 */
function unescapeTomlString(value: string): string {
  return value.replace(/\\(["\\])/g, "$1");
}

/**
 * @brief Parse the body of one TOML string-array literal.
 * @details Extracts every quoted item in order; malformed items are skipped so
 * a hand-edited table degrades to fewer arguments instead of throwing.
 * @param raw {string} Text between `[` and `]` of an `args` line.
 * @return {string[]} Decoded array items in file order.
 * @note Complexity O(n). Pure; no side effects.
 */
function parseTomlStringArray(raw: string): string[] {
  const items: string[] = [];
  const pattern = /"((?:[^"\\]|\\.)*)"/g;
  let match: RegExpExecArray | null = pattern.exec(raw);
  while (match !== null) {
    items.push(unescapeTomlString(match[1]));
    match = pattern.exec(raw);
  }
  return items;
}

/**
 * @brief Read one managed server table from raw TOML content.
 * @details Locates the `[mcp_servers.<name>]` header, then reads only the
 * `command` and `args` lines emitted by `registrationToTomlLines` up to the
 * next table header. `env` is ignored because managed registrations never
 * carry one (REQ-114).
 * @param content {string} Raw TOML document content.
 * @param serverName {string} Server key inside `mcp_servers`.
 * @return {McpServerRegistration | undefined} Parsed entry; undefined when absent or commandless.
 * @note Complexity O(n). Pure; no side effects.
 */
function readTomlSection(content: string, serverName: string): McpServerRegistration | undefined {
  const lines = content.split("\n");
  const header = tomlSectionHeader(serverName);
  const start = lines.findIndex((line) => line.trim() === header);
  if (start < 0) return undefined;
  let command: string | undefined;
  let args: string[] | undefined;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line.startsWith("[")) break;
    const commandMatch = /^command\s*=\s*"((?:[^"\\]|\\.)*)"$/.exec(line);
    if (commandMatch !== null) {
      command = unescapeTomlString(commandMatch[1]);
      continue;
    }
    const argsMatch = /^args\s*=\s*\[(.*)\]$/.exec(line);
    if (argsMatch !== null) {
      args = parseTomlStringArray(argsMatch[1]);
    }
  }
  if (command === undefined) return undefined;
  const entry: McpServerRegistration = { command };
  if (args !== undefined) entry.args = args;
  return entry;
}

/**
 * @brief Read the managed server entry of one CLI target in either config format.
 * @details JSON targets delegate to `readJsonMcpServerEntry`; TOML targets
 * parse the managed table through `readTomlSection`. Missing files and
 * unparseable content yield undefined so `show` reports MISSING instead of failing.
 * @param target {CliTarget} CLI adapter.
 * @param serverName {string} Managed server key.
 * @param home {string | undefined} Home-directory override.
 * @return {McpServerRegistration | undefined} Stored registration entry, when present.
 * @note Complexity O(file size). Read-only.
 * @satisfies REQ-237
 */
export function readServerRegistration(
  target: CliTarget,
  serverName: string,
  home?: string
): McpServerRegistration | undefined {
  const configPath = target.mcpConfigPath(home);
  if (target.configFormat === "toml") {
    if (!existsSync(configPath)) return undefined;
    try {
      return readTomlSection(readFileSync(configPath, "utf-8"), serverName);
    } catch {
      return undefined;
    }
  }
  return readJsonMcpServerEntry(configPath, serverName, target.jsonMcpMapKey);
}

/**
 * @brief Detect whether a CLI has the managed server entry registered.
 * @param target {CliTarget} CLI adapter.
 * @param serverName {string} Managed server key.
 * @param home {string | undefined} Home-directory override.
 * @return {boolean} True when the entry/table is present and parseable.
 */
export function isServerRegistered(target: CliTarget, serverName: string, home?: string): boolean {
  const configPath = target.mcpConfigPath(home);
  if (target.configFormat === "toml") {
    return hasTomlMcpServerSection(configPath, serverName);
  }
  return readJsonMcpServerEntry(configPath, serverName, target.jsonMcpMapKey) !== undefined;
}

/**
 * @brief Write or remove the managed server entry for one CLI target.
 * @param target {CliTarget} CLI adapter.
 * @param serverName {string} Managed server key.
 * @param entry {McpServerRegistration | undefined} Entry to register;
 * undefined removes the entry.
 * @param home {string | undefined} Home-directory override.
 * @return {void}
 * @throws {Error} When the configuration read-modify-write fails.
 * @satisfies DES-019, REQ-112, REQ-115
 */
export function applyServerRegistration(
  target: CliTarget,
  serverName: string,
  entry: McpServerRegistration | undefined,
  home?: string
): void {
  const configPath = target.mcpConfigPath(home);
  if (target.configFormat === "toml") {
    if (entry === undefined) {
      removeTomlMcpServerSection(configPath, serverName);
    } else {
      writeTomlMcpServerSection(configPath, serverName, entry);
    }
    return;
  }
  if (entry === undefined) {
    removeJsonMcpServerEntry(configPath, serverName, target.jsonMcpMapKey);
  } else {
    writeJsonMcpServerEntry(configPath, serverName, entry, target.jsonMcpMapKey);
  }
}
