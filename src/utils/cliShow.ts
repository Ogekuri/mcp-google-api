/**
 * @file cliShow.ts
 * @brief Render the CLI Configuration and Installation Status report tables.
 * @details Builds the human-readable `show` output: a CLI Configuration
 * table covering every supported CLI (enabled state, MCP configuration
 * path) and an Installation Status table listing the managed MCP server per
 * enabled CLI with OK / MISSING / STALE detection. Both tables render as
 * box-drawing grids (REQ-185, REQ-186).
 * @satisfies REQ-117, REQ-118, REQ-119, REQ-185, REQ-186
 */

import { loadCliSettings, MCP_SERVER_NAME } from "./cliSettings.js";
import { CLI_TARGETS, readStoredServerRegistration, type CliTargetId, type McpServerRegistration } from "./cliTargets.js";
import {
  compareServerRegistration,
  formatServerRegistration,
  resolveInstalledLauncher,
  toHomeReference,
  type InstalledLauncherDeps,
} from "./installedLauncher.js";

/**
 * @brief Maximum rendered width of one table cell in characters.
 * @details Long values wrap on word boundaries so wide paths never break the
 * grid alignment (REQ-185).
 */
const MAX_CELL_WIDTH = 48;

/**
 * @brief Status value for a resource whose destination matches the package.
 */
const STATUS_OK = "OK";
/** @brief Status value for a resource with a missing destination. */
const STATUS_MISSING = "MISSING";
/** @brief Status value for a resource whose destination differs from the package. */
const STATUS_STALE = "STALE";

/**
 * @brief Wrap one cell value into fixed-width lines on word boundaries.
 * @details Collapses whitespace, splits overlong tokens into `width`-sized
 * chunks, and greedily packs words without exceeding `width`. Complexity
 * O(n) in the cell text length.
 * @param text {string} Cell value to wrap.
 * @param width {number} Maximum line width in characters; MUST be positive.
 * @return {string[]} Rendered lines; `[""]` for an empty value.
 */
function wrapCell(text: string, width: number): string[] {
  const normalized = String(text).split(/\s+/).filter((word) => word.length > 0);
  if (normalized.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (let word of normalized) {
    while (word.length > width) {
      if (current.length > 0) {
        lines.push(current);
        current = "";
      }
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (current.length === 0) {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

/**
 * @brief Render a box-drawing grid table with aligned and wrapped cells.
 * @details Column widths are the longest cell capped by `maxWidth`; the
 * header row is framed by the rounded `╭─┬╮` top border and the double-line
 * `╞═╪═╡` header separator,
 * data rows are emitted as `│`-delimited lines without inter-row borders,
 * the table closes with the rounded `╰─┴╯` bottom border, and multi-line cells are
 * padded to the row height (REQ-185, REQ-186, REQ-242, REQ-243). Complexity
 * O(R * C * W) over rows, columns, and cell width.
 * @param headers {string[]} Column header labels.
 * @param rows {string[][]} Row cell values.
 * @param maxWidth {number} Maximum column width in characters.
 * @return {string} Rendered table text without trailing newline.
 * @satisfies REQ-185, REQ-186, REQ-242, REQ-243
 */
export function renderAsciiTable(headers: string[], rows: string[][], maxWidth = MAX_CELL_WIDTH): string {
  const widths = headers.map((header, index) => {
    const lengths = [header.length, ...rows.map((row) => (row[index] ?? "").length)];
    return Math.max(1, Math.min(Math.max(...lengths), Math.max(1, maxWidth)));
  });
  const borderLine = (left: string, middle: string, right: string, fill: string = "─"): string =>
    left + widths.map((width) => fill.repeat(width + 2)).join(middle) + right;
  const renderRow = (cells: string[]): string[] => {
    const wrapped = cells.map((cell, index) => wrapCell(cell ?? "", widths[index]));
    const height = Math.max(...wrapped.map((part) => part.length));
    const lines: string[] = [];
    for (let line = 0; line < height; line += 1) {
      const parts = wrapped.map((part, index) => (part[line] ?? "").padEnd(widths[index]));
      lines.push("│ " + parts.join(" │ ") + " │");
    }
    return lines;
  };
  const output = [borderLine("╭", "┬", "╮"), ...renderRow(headers), borderLine("╞", "╪", "╡", "═")];
  for (const row of rows) {
    output.push(...renderRow(row));
  }
  output.push(borderLine("╰", "┴", "╯"));
  return output.join("\n");
}

/**
 * @brief Build the CLI Configuration table rows.
 * @details One row per supported CLI in alphabetical registry order
 * (antigravity, claude, codex, copilot, openclaw, opencode, pi; REQ-117):
 * enabled yes/no and `~/`-rooted MCP configuration path (REQ-240).
 * Complexity O(1) per supported CLI.
 * @param home {string | undefined} Home-directory override.
 * @return {string[][]} `(CLI, Enabled, MCP Config Path)` rows.
 * @satisfies REQ-117, REQ-240
 */
function buildCliRows(home?: string): string[][] {
  const enabled = new Set(loadCliSettings(home).enabled);
  return (Object.keys(CLI_TARGETS) as CliTargetId[]).map((id) => {
    const target = CLI_TARGETS[id];
    return [
      target.id,
      enabled.has(id) ? "yes" : "no",
      toHomeReference(target.mcpConfigPath(home), home),
    ];
  });
}

/**
 * @brief Build the Installation Status table rows.
 * @details Emits one `mcp-google-api` server row per enabled CLI with
 * OK / MISSING / STALE detection: the stored launcher is decoded from either
 * stored shape, compared with the resolved global launcher, and reported
 * `STALE` whenever it was read from a deprecated legacy position (REQ-237,
 * REQ-241); the stored command line is rendered in the `Launcher` column
 * with `~/`-rooted home references (REQ-118, REQ-240). Complexity O(C) over
 * the enabled CLI set.
 * @param home {string | undefined} Home-directory override.
 * @param expected {McpServerRegistration | undefined} Resolved global launcher; omitted when unresolvable.
 * @return {string[][]} `(Name, CLI, Enabled, Installed, Launcher)` rows.
 * @satisfies REQ-118, REQ-237, REQ-240, REQ-241
 */
function buildInstallRows(
  home: string | undefined,
  expected: McpServerRegistration | undefined
): string[][] {
  const enabled = loadCliSettings(home).enabled;
  const rows: string[][] = [];
  for (const cli of enabled) {
    const target = CLI_TARGETS[cli as CliTargetId];
    if (target === undefined) continue;
    const stored = readStoredServerRegistration(target, MCP_SERVER_NAME, home);
    rows.push([
      MCP_SERVER_NAME,
      target.id,
      "yes",
      compareServerRegistration(stored?.entry, expected, home, stored?.legacy === true),
      formatServerRegistration(stored?.entry, home),
    ]);
  }
  return rows;
}

/**
 * @brief Resolve the launcher `show` compares stored bindings against.
 * @details Returns the injected launcher unchanged, otherwise resolves the
 * global installation tolerantly: an unresolvable root yields undefined so
 * the table degrades to presence-only status instead of failing (REQ-237).
 * @param options {object} `{ launcher?, launcherResolutionDeps? }`.
 * @return {McpServerRegistration | undefined} Expected global launcher, when available.
 * @note Complexity O(1) plus one child round-trip on the resolution path.
 * @satisfies REQ-237
 */
function resolveExpectedLauncher(options: {
  launcher?: McpServerRegistration;
  launcherResolutionDeps?: InstalledLauncherDeps;
}): McpServerRegistration | undefined {
  if (options.launcher !== undefined) {
    return options.launcher;
  }
  const resolution = resolveInstalledLauncher(options.launcherResolutionDeps ?? {});
  return resolution.ok ? resolution.launcher : undefined;
}

/**
 * @brief Build the complete `show` report text.
 * @details Renders the CLI Configuration table (always, REQ-119) and the
 * Installation Status table (empty when no CLI is enabled), in this order,
 * separated by a blank line. The Installation Status table carries the
 * `Launcher` column and marks a stored binding `STALE` when it differs from
 * the resolved global launcher (REQ-118, REQ-237). Pure; no filesystem
 * writes.
 * @param options {object} `{ home?, launcher?, launcherResolutionDeps? }`.
 * @return {string} Report text with two titled tables.
 * @satisfies REQ-117, REQ-118, REQ-119, REQ-237
 */
export function buildCliShowReport(options: {
  home?: string;
  launcher?: McpServerRegistration;
  launcherResolutionDeps?: InstalledLauncherDeps;
}): string {
  const expected = resolveExpectedLauncher(options);
  return [
    "CLI Configuration",
    renderAsciiTable(["CLI", "Enabled", "MCP Config Path"], buildCliRows(options.home)),
    "",
    "Installation Status",
    renderAsciiTable(
      ["Name", "CLI", "Enabled", "Installed", "Launcher"],
      buildInstallRows(options.home, expected)
    ),
  ].join("\n");
}

export { STATUS_OK, STATUS_MISSING, STATUS_STALE };
