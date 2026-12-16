/**
 * @file cliTargets.ts
 * @brief Provide per-CLI MCP-configuration adapters.
 * @details Defines one adapter for each supported CLI agent
 * (`antigravity`, `claude`, `codex`, `copilot`, `openclaw`, `opencode`,
 * `pi`) resolving the MCP configuration file from an injectable home root.
 * Registry iteration order is alphabetical, driving every printed CLI list
 * (REQ-110, REQ-117). MCP registration applies read-modify-write: JSON
 * targets merge the managed entry inside the target's MCP map (the key path
 * `jsonMcpMapKeys`: `mcpServers` by default, `mcp.servers` for opencode,
 * REQ-112) preserving every unrelated key; the TOML target (codex) appends
 * or removes the `[mcp_servers.<name>]` table without touching other
 * tables. The opencode adapter stores the OpenCode V2 local entry
 * `{ "type": "local", "command": [<command>, ...<args>] }` (REQ-114) and
 * removes the deprecated `mcp.<name>` entry written by earlier versions
 * surgically (REQ-232, REQ-115).
 * @satisfies DES-017, DES-019, REQ-110, REQ-112, REQ-114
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
 * @brief Canonical MCP-server registration entry shared by every supported CLI agent.
 * @details In-memory stdio launcher shape `{ command, args }` produced by the
 * launcher resolver and consumed by the `show` comparison. Each JSON target
 * serializes it into its own stored shape (`serializeRegistrationEntry`,
 * REQ-114).
 */
export interface McpServerRegistration {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

/**
 * @brief OpenCode V2 local MCP entry stored under `mcp.servers.<name>`.
 * @details `command` holds the executable followed by every argument; the
 * OpenCode V2 schema accepts no other required key and rejects unknown keys
 * (REQ-114).
 */
export interface LocalCommandArrayMcpEntry {
  type: "local";
  command: string[];
}

/** @brief JSON value of one managed server entry in either supported stored shape. */
export type StoredMcpServerEntry = McpServerRegistration | LocalCommandArrayMcpEntry;

/**
 * @brief Stored JSON shape of one managed server entry.
 * @details `commandArgs` stores the canonical `{ command, args }` object;
 * `localCommandArray` stores the OpenCode V2 local shape
 * `{ "type": "local", "command": [<command>, ...<args>] }` (REQ-114).
 */
export type JsonEntryShape = "commandArgs" | "localCommandArray";

/**
 * @brief Path form of the registered launcher executable and script.
 * @details `homeReference` renders every home-rooted path as `~/...`
 * (REQ-238, REQ-239); `absolute` keeps every path absolute because the
 * client passes command elements verbatim (LIM-010, REQ-238).
 */
export type LauncherPathStyle = "homeReference" | "absolute";

/**
 * @brief Configuration format of one CLI's MCP configuration file.
 * @details `json` targets expose an MCP object map at the adapter key path
 * (`mcpServers` by default; `mcp.servers` for opencode, REQ-112); `toml`
 * targets expose `mcp_servers` tables (codex `config.toml`).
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
   * @brief JSON key path from the configuration root to the MCP-server map of a `json` target.
   * @details Defaults to `["mcpServers"]`; opencode uses `["mcp", "servers"]`,
   * the OpenCode V2 position that never holds server names directly under
   * `mcp` (REQ-112). Ignored by `toml` targets.
   */
  jsonMcpMapKeys?: readonly string[];
  /**
   * @brief Deprecated JSON key path still holding entries written by earlier versions.
   * @details opencode: `["mcp"]`, where versions <= 0.28.0 wrote the managed
   * entry and which OpenCode V2 rejects. `install` removes a matching legacy
   * entry surgically (REQ-232), `uninstall` removes it (REQ-115), and `show`
   * reads it as a fallback (REQ-237). Absent for every other target.
   */
  jsonLegacyMcpMapKeys?: readonly string[];
  /**
   * @brief Stored JSON shape of the managed entry; defaults to `commandArgs`.
   * @details opencode stores `localCommandArray` (REQ-114). Ignored by `toml` targets.
   */
  jsonEntryShape?: JsonEntryShape;
  /**
   * @brief Path form of the registered launcher; defaults to `homeReference`.
   * @details opencode uses `absolute` (REQ-238, LIM-010).
   */
  launcherPathStyle?: LauncherPathStyle;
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
 * @details MCP registration targets the OpenCode V2 `mcp.servers` map with a
 * `localCommandArray` entry whose paths stay absolute (REQ-112, REQ-114,
 * REQ-238); the deprecated `mcp` map only ever holds entries written by
 * versions <= 0.28.0, which are removed surgically and never written again
 * (REQ-232).
 * @satisfies REQ-112, REQ-114, REQ-238
 */
const OPENCODE_TARGET: CliTarget = {
  id: "opencode",
  configFormat: "json",
  jsonMcpMapKeys: ["mcp", "servers"],
  jsonLegacyMcpMapKeys: ["mcp"],
  jsonEntryShape: "localCommandArray",
  launcherPathStyle: "absolute",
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

/** @brief JSON key path of the default MCP-server map. */
const DEFAULT_JSON_MCP_MAP_KEYS: readonly string[] = ["mcpServers"];

/** @brief Stored `type` discriminator of the OpenCode V2 local MCP entry. */
const LOCAL_COMMAND_ARRAY_TYPE = "local";

/**
 * @brief Resolve the JSON key path holding the MCP-server map of a `json` target.
 * @param target {CliTarget} CLI adapter.
 * @return {readonly string[]} Key path from the configuration root; `["mcpServers"]` by default.
 * @note Complexity O(1). Pure; no side effects.
 */
function jsonMcpMapKeys(target: CliTarget): readonly string[] {
  return target.jsonMcpMapKeys ?? DEFAULT_JSON_MCP_MAP_KEYS;
}

/**
 * @brief Read the object stored at a JSON key path.
 * @details Walks the path through plain objects only and returns undefined as
 * soon as a level is missing, null, an array, or not an object, so a
 * hand-edited file degrades to "absent" instead of throwing.
 * @param config {Record<string, unknown>} Parsed configuration object.
 * @param mapKeys {readonly string[]} Key path from the configuration root.
 * @return {Record<string, unknown> | undefined} Object at the path; undefined when absent or malformed.
 * @note Complexity O(path length). Pure; no side effects.
 */
function readJsonObjectPath(
  config: Record<string, unknown>,
  mapKeys: readonly string[]
): Record<string, unknown> | undefined {
  let node: unknown = config;
  for (const key of mapKeys) {
    node = (node as Record<string, unknown>)[key];
    if (node === null || typeof node !== "object" || Array.isArray(node)) {
      return undefined;
    }
  }
  return node as Record<string, unknown>;
}

/**
 * @brief Locate the MCP-server map of a JSON configuration for reading or removal.
 * @details Returns undefined when a path level is absent; throws naming the
 * offending key when a present level is null or not a plain object, so a
 * malformed file is never overwritten.
 * @param config {Record<string, unknown>} Parsed configuration object.
 * @param mapKeys {readonly string[]} Key path from the configuration root.
 * @param configPath {string} Target configuration file path, used in diagnostics.
 * @return {Record<string, unknown> | undefined} Existing map object; undefined when absent.
 * @throws {Error} When a present path level is not a plain object.
 * @note Complexity O(path length). Pure; no side effects.
 */
function findJsonMap(
  config: Record<string, unknown>,
  mapKeys: readonly string[],
  configPath: string
): Record<string, unknown> | undefined {
  let node: unknown = config;
  for (const key of mapKeys) {
    node = (node as Record<string, unknown>)[key];
    if (node === undefined) return undefined;
    if (node === null || typeof node !== "object" || Array.isArray(node)) {
      throw new Error(`${key} is not an object: ${configPath}`);
    }
  }
  return node as Record<string, unknown>;
}

/**
 * @brief Locate or create the MCP-server map of a JSON configuration for an upsert.
 * @details Every missing level is created as an empty object in place; a
 * present level that is not a plain object throws naming the offending key,
 * so a malformed file is never overwritten.
 * @param config {Record<string, unknown>} Parsed configuration object; mutated in place.
 * @param mapKeys {readonly string[]} Key path from the configuration root.
 * @param configPath {string} Target configuration file path, used in diagnostics.
 * @return {Record<string, unknown>} Existing or newly created map object.
 * @throws {Error} When a present path level is not a plain object.
 * @note Complexity O(path length). Side effects: creates missing path levels inside `config`.
 */
function ensureJsonMap(
  config: Record<string, unknown>,
  mapKeys: readonly string[],
  configPath: string
): Record<string, unknown> {
  let node: Record<string, unknown> = config;
  for (const key of mapKeys) {
    const child: unknown = node[key] ?? {};
    if (typeof child !== "object" || Array.isArray(child)) {
      throw new Error(`${key} is not an object: ${configPath}`);
    }
    const record = child as Record<string, unknown>;
    node[key] = record;
    node = record;
  }
  return node;
}

/**
 * @brief Detect the legacy `{ command, args }` entry written by versions <= 0.28.0.
 * @details Matches a plain object carrying a string `command`, an `args`
 * array, and no `type` key: exactly the shape earlier releases wrote at the
 * deprecated opencode `mcp` position. Any other content at that key is left
 * untouched (REQ-232).
 * @param value {unknown} Stored JSON value of the managed server key.
 * @return {boolean} True when the value matches the legacy shape.
 * @note Complexity O(1). Pure; no side effects.
 * @satisfies REQ-232
 */
function isLegacyCommandArgsEntry(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.command === "string" && Array.isArray(record.args) && record.type === undefined
  );
}

/**
 * @brief Accept an array holding strings only.
 * @param value {unknown} Candidate array.
 * @return {string[] | undefined} The array when every element is a string; undefined otherwise.
 * @note Complexity O(n). Pure; no side effects.
 */
function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return undefined;
  return value as string[];
}

/**
 * @brief Serialize one canonical registration entry into the stored JSON shape of a target.
 * @details `commandArgs` targets store the entry verbatim. The OpenCode
 * `localCommandArray` target stores `{ "type": "local", "command": [<command>, ...<args>] }`
 * and nothing else, because the OpenCode V2 schema rejects additional keys;
 * `env` is never serialized because managed registrations carry none
 * (REQ-114).
 * @param target {CliTarget} CLI adapter.
 * @param entry {McpServerRegistration} Canonical `{ command, args }` registration entry.
 * @return {StoredMcpServerEntry} JSON value to store under the managed server key.
 * @note Complexity O(arguments). Pure; no side effects.
 * @satisfies REQ-114
 */
function serializeRegistrationEntry(target: CliTarget, entry: McpServerRegistration): StoredMcpServerEntry {
  if (target.jsonEntryShape !== "localCommandArray") {
    return entry;
  }
  return { type: LOCAL_COMMAND_ARRAY_TYPE, command: [entry.command, ...(entry.args ?? [])] };
}

/**
 * @brief Decode one stored JSON entry into the canonical `{ command, args }` shape.
 * @details `commandArgs` targets return the stored value unchanged. The
 * OpenCode `localCommandArray` target accepts both stored shapes: the V2
 * entry (`"type": "local"` plus a non-empty `command` string array) splits
 * into `command` and `args`, and the legacy object (`command` string plus
 * optional `args` string array) passes through; anything else yields
 * undefined (REQ-237, REQ-241).
 * @param target {CliTarget} CLI adapter.
 * @param value {unknown} Stored JSON value of the managed server key.
 * @return {McpServerRegistration | undefined} Canonical registration entry; undefined when absent or unrecognized.
 * @note Complexity O(arguments). Pure; no side effects.
 * @satisfies REQ-237, REQ-241
 */
function decodeRegistrationEntry(target: CliTarget, value: unknown): McpServerRegistration | undefined {
  if (value === undefined || target.jsonEntryShape !== "localCommandArray") {
    return value as McpServerRegistration | undefined;
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (record.type === LOCAL_COMMAND_ARRAY_TYPE) {
    const command = asStringArray(record.command);
    if (command === undefined || command.length === 0) return undefined;
    const entry: McpServerRegistration = { command: command[0] };
    if (command.length > 1) entry.args = command.slice(1);
    return entry;
  }
  if (typeof record.command === "string") {
    const entry: McpServerRegistration = { command: record.command };
    const args = asStringArray(record.args);
    if (args !== undefined) entry.args = args;
    return entry;
  }
  return undefined;
}

/**
 * @brief Register an MCP-server entry in a JSON MCP-map configuration.
 * @details Read-modify-write: parses the file (missing files start as `{}`),
 * upserts the entry at `<mapKeys>.<serverName>` (default `mcpServers`;
 * `mcp.servers` for opencode, REQ-112) leaving every unrelated key untouched,
 * removes the managed entry from the deprecated `legacyMapKeys` position when
 * it matches the legacy shape written by earlier versions (REQ-232), and
 * replaces the file atomically in one write.
 * @param configPath {string} JSON configuration file path.
 * @param serverName {string} Server key inside the MCP map.
 * @param entry {StoredMcpServerEntry} Stored registration value to upsert.
 * @param mapKeys {readonly string[]} JSON key path to the MCP map; defaults to `["mcpServers"]`.
 * @param legacyMapKeys {readonly string[] | undefined} JSON key path of the deprecated MCP map to clean.
 * @return {void}
 * @throws {Error} When the existing file is malformed or the write fails.
 * @satisfies DES-019, REQ-112, REQ-232
 */
export function writeJsonMcpServerEntry(
  configPath: string,
  serverName: string,
  entry: StoredMcpServerEntry,
  mapKeys: readonly string[] = DEFAULT_JSON_MCP_MAP_KEYS,
  legacyMapKeys?: readonly string[]
): void {
  const config = readJsonConfig(configPath);
  const map = ensureJsonMap(config, mapKeys, configPath);
  map[serverName] = entry;
  if (legacyMapKeys !== undefined) {
    const legacyMap = readJsonObjectPath(config, legacyMapKeys);
    if (legacyMap !== undefined && isLegacyCommandArgsEntry(legacyMap[serverName])) {
      delete legacyMap[serverName];
    }
  }
  writeJsonConfig(configPath, config);
}

/**
 * @brief Remove an MCP-server entry from a JSON MCP-map configuration.
 * @details Deletes `<mapKeys>.<serverName>` (default `mcpServers`;
 * `mcp.servers` for opencode, REQ-112) and the same key at the deprecated
 * `legacyMapKeys` position (`mcp` for opencode, REQ-115) when present, then
 * rewrites the file atomically once; an empty map object is kept to minimize
 * disruption. Missing files and absent entries are a successful no-op.
 * @param configPath {string} JSON configuration file path.
 * @param serverName {string} Server key inside the MCP map.
 * @param mapKeys {readonly string[]} JSON key path to the MCP map; defaults to `["mcpServers"]`.
 * @param legacyMapKeys {readonly string[] | undefined} JSON key path of the deprecated MCP map to clean.
 * @return {boolean} True when an entry was removed; false when absent.
 * @throws {Error} When the existing file is malformed or the write fails.
 * @satisfies DES-019, REQ-115
 */
export function removeJsonMcpServerEntry(
  configPath: string,
  serverName: string,
  mapKeys: readonly string[] = DEFAULT_JSON_MCP_MAP_KEYS,
  legacyMapKeys?: readonly string[]
): boolean {
  if (!existsSync(configPath)) return false;
  const config = readJsonConfig(configPath);
  const map = findJsonMap(config, mapKeys, configPath);
  const legacyMap =
    legacyMapKeys === undefined ? undefined : readJsonObjectPath(config, legacyMapKeys);
  let removed = false;
  if (map !== undefined && serverName in map) {
    delete map[serverName];
    removed = true;
  }
  if (legacyMap !== undefined && serverName in legacyMap) {
    delete legacyMap[serverName];
    removed = true;
  }
  if (!removed) return false;
  writeJsonConfig(configPath, config);
  return true;
}

/**
 * @brief Read one MCP-server entry from a JSON MCP-map configuration.
 * @details Tolerant presence read: a missing file, malformed JSON, or a
 * non-object map level yields undefined instead of throwing.
 * @param configPath {string} JSON configuration file path.
 * @param serverName {string} Server key inside the MCP map.
 * @param mapKeys {readonly string[]} JSON key path to the MCP map; defaults to `["mcpServers"]`.
 * @return {StoredMcpServerEntry | undefined} Stored value when present; undefined otherwise.
 */
export function readJsonMcpServerEntry(
  configPath: string,
  serverName: string,
  mapKeys: readonly string[] = DEFAULT_JSON_MCP_MAP_KEYS
): StoredMcpServerEntry | undefined {
  try {
    const map = readJsonObjectPath(readJsonConfig(configPath), mapKeys);
    return map === undefined ? undefined : (map[serverName] as StoredMcpServerEntry | undefined);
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
 * @brief Managed server entry of one CLI target as stored on disk.
 * @details `entry` is the decoded canonical `{ command, args }` shape shared
 * by the `show` comparison and the Launcher column (REQ-237, REQ-241).
 * `legacy` marks an entry read from a deprecated position that its client
 * rejects; `show` always reports such an entry `STALE` (REQ-237).
 * @satisfies REQ-237
 */
export interface StoredServerRegistration {
  entry: McpServerRegistration;
  legacy: boolean;
}

/**
 * @brief Read the managed server entry of one CLI target in either config format.
 * @details JSON targets read `<mapKeys>.<serverName>` first and fall back to
 * the deprecated `legacyMapKeys` position (flagged `legacy`) when the primary
 * position holds no entry; both stored shapes decode into the canonical
 * `{ command, args }` entry (REQ-237, REQ-241). TOML targets parse the
 * managed table through `readTomlSection`. Missing files and unparseable
 * content yield undefined so `show` reports MISSING instead of failing.
 * @param target {CliTarget} CLI adapter.
 * @param serverName {string} Managed server key.
 * @param home {string | undefined} Home-directory override.
 * @return {StoredServerRegistration | undefined} Stored registration entry, when present.
 * @note Complexity O(file size). Read-only.
 * @satisfies REQ-237, REQ-241
 */
export function readStoredServerRegistration(
  target: CliTarget,
  serverName: string,
  home?: string
): StoredServerRegistration | undefined {
  const configPath = target.mcpConfigPath(home);
  if (target.configFormat === "toml") {
    if (!existsSync(configPath)) return undefined;
    try {
      const entry = readTomlSection(readFileSync(configPath, "utf-8"), serverName);
      return entry === undefined ? undefined : { entry, legacy: false };
    } catch {
      return undefined;
    }
  }
  const entry = decodeRegistrationEntry(
    target,
    readJsonMcpServerEntry(configPath, serverName, jsonMcpMapKeys(target))
  );
  if (entry !== undefined) {
    return { entry, legacy: false };
  }
  if (target.jsonLegacyMcpMapKeys === undefined) {
    return undefined;
  }
  const legacyEntry = decodeRegistrationEntry(
    target,
    readJsonMcpServerEntry(configPath, serverName, target.jsonLegacyMcpMapKeys)
  );
  return legacyEntry === undefined ? undefined : { entry: legacyEntry, legacy: true };
}

/**
 * @brief Read the canonical managed server entry of one CLI target in either config format.
 * @details Convenience view of `readStoredServerRegistration` returning only
 * the decoded `{ command, args }` entry.
 * @param target {CliTarget} CLI adapter.
 * @param serverName {string} Managed server key.
 * @param home {string | undefined} Home-directory override.
 * @return {McpServerRegistration | undefined} Decoded registration entry, when present.
 * @note Complexity O(file size). Read-only.
 * @satisfies REQ-237, REQ-241
 */
export function readServerRegistration(
  target: CliTarget,
  serverName: string,
  home?: string
): McpServerRegistration | undefined {
  return readStoredServerRegistration(target, serverName, home)?.entry;
}

/**
 * @brief Detect whether a CLI has the managed server entry registered.
 * @details True when the entry/table is present at the primary position or,
 * for opencode, at the deprecated `mcp.<name>` position (REQ-237).
 * @param target {CliTarget} CLI adapter.
 * @param serverName {string} Managed server key.
 * @param home {string | undefined} Home-directory override.
 * @return {boolean} True when the entry/table is present and parseable.
 * @satisfies REQ-237
 */
export function isServerRegistered(target: CliTarget, serverName: string, home?: string): boolean {
  const configPath = target.mcpConfigPath(home);
  if (target.configFormat === "toml") {
    return hasTomlMcpServerSection(configPath, serverName);
  }
  if (readJsonMcpServerEntry(configPath, serverName, jsonMcpMapKeys(target)) !== undefined) {
    return true;
  }
  return (
    target.jsonLegacyMcpMapKeys !== undefined &&
    readJsonMcpServerEntry(configPath, serverName, target.jsonLegacyMcpMapKeys) !== undefined
  );
}

/**
 * @brief Write or remove the managed server entry for one CLI target.
 * @details TOML targets append or remove the managed table. JSON targets
 * upsert the entry serialized into the target's stored shape at the adapter
 * key path (`mcp.servers` with the OpenCode V2 local entry for opencode,
 * REQ-112, REQ-114), which also removes a matching legacy entry from the
 * deprecated position (REQ-232); removal deletes both positions (REQ-115).
 * @pre A `localCommandArray` target MUST receive absolute paths: OpenCode V2
 * passes command elements verbatim and never expands `~/` (LIM-010, REQ-238).
 * @param target {CliTarget} CLI adapter.
 * @param serverName {string} Managed server key.
 * @param entry {McpServerRegistration | undefined} Entry to register;
 * undefined removes the entry.
 * @param home {string | undefined} Home-directory override.
 * @return {void}
 * @throws {Error} When the configuration read-modify-write fails.
 * @satisfies DES-019, REQ-112, REQ-114, REQ-115, REQ-232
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
    removeJsonMcpServerEntry(configPath, serverName, jsonMcpMapKeys(target), target.jsonLegacyMcpMapKeys);
  } else {
    writeJsonMcpServerEntry(
      configPath,
      serverName,
      serializeRegistrationEntry(target, entry),
      jsonMcpMapKeys(target),
      target.jsonLegacyMcpMapKeys
    );
  }
}
