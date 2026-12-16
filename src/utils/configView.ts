/**
 * @file configView.ts
 * @brief Builds the `--print` and `--info` configuration trees from the schema.
 * @details Both views share one node model and one renderer
 * (`src/utils/configRenderer.ts`); only headings and attached detail formatters
 * differ (DES-027, DES-029). Trees are built exclusively from schema nodes and
 * typed values, never from rendered strings or hard-coded fragments
 * (DES-029). `--print` shows current values (REQ-200, REQ-213); `--info` shows
 * schema documentation with complete, schema-valid example commands and
 * `Allowed Values` tables rendered through `renderConfigTable` (REQ-201,
 * REQ-215, REQ-217).
 * @note Pure module: no I/O, no process access.
 * @satisfies DES-027, DES-029, REQ-200, REQ-201
 */

import {
  CONFIG_DEFAULTS,
  CONFIG_ROOT_LABEL,
  CONFIG_SECTIONS,
  describeConfigType,
  formatConfigDisplayValue,
  formatConfigPath,
  parseConfigPath,
  type ConfigDocument,
  type ConfigParameter,
  type ConfigSchemaContext,
  type ConfigSection,
} from "./configSchema.js";
import {
  renderConfigTable,
  type ConfigDetail,
  type ConfigRenderNode,
} from "./configRenderer.js";
import { LOG_LEVELS } from "./logger.js";

/**
 * @brief Result of building one configuration view.
 * @details `ok: false` carries an English diagnostic for stderr (REQ-208).
 * @satisfies REQ-208
 */
export type ConfigViewResult =
  | { readonly ok: true; readonly root: ConfigRenderNode }
  | { readonly ok: false; readonly error: string };

/**
 * @brief Quotes one published `--info` example value for the shell.
 * @details Booleans and numbers stay bare JSON literals; plain strings are
 * double-quoted with backslash and quote escapes (REQ-215). Examples never
 * carry prose notes so every published command is copy/pasteable.
 * @param value {unknown} Schema-valid example value.
 * @return {string} Shell-quoted literal.
 * @note Complexity O(n). Pure.
 * @satisfies REQ-215
 */
export function quoteShellLiteral(value: unknown): string {
  if (Array.isArray(value) || (typeof value === "object" && value !== null)) {
    return `'${JSON.stringify(value)}'`;
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (typeof value === "number") {
    return String(value);
  }
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * @brief Builds the heading of one section node.
 * @details `Token - [Path: <canonical path>] Description` keeps the token
 * byte-identical and places the canonical path badge on the heading line
 * (REQ-210, REQ-211).
 * @param section {ConfigSection} Section node.
 * @return {string} Marker-free heading text.
 * @note Complexity O(n). Pure.
 * @satisfies REQ-210, REQ-211
 */
function sectionHeading(section: ConfigSection): string {
  return `${section.token} - [Path: ${section.token}] ${section.description}`;
}

/**
 * @brief Builds the `--print` node of one section and its real children.
 * @details Children are the schema parameters in declaration order; each
 * parameter node carries its own scalar value rendering (REQ-200, REQ-213).
 * @param settings {ConfigDocument} Current typed configuration.
 * @param section {ConfigSection} Section node.
 * @param context {ConfigSchemaContext} Registered tool name registry.
 * @return {ConfigRenderNode} Section node with real children.
 * @note Complexity O(parameters). Pure.
 * @satisfies REQ-200, REQ-213
 */
function buildPrintSectionNode(
  settings: ConfigDocument,
  section: ConfigSection,
  context: ConfigSchemaContext
): ConfigRenderNode {
  return {
    heading: sectionHeading(section),
    details: [],
    children: section.parameters.map((parameter) => buildPrintParameterNode(settings, section, parameter, context)),
  };
}

/**
 * @brief Builds the `--print` node of one scalar parameter.
 * @details Renders `Token = <value> (default)` or
 * `Token = <value> (custom | default: <JSON default>)` with strings JSON-quoted
 * and unmasked (REQ-213, REQ-218).
 * @param settings {ConfigDocument} Current typed configuration.
 * @param section {ConfigSection} Owning section.
 * @param parameter {ConfigParameter} Addressed parameter.
 * @param context {ConfigSchemaContext} Registered tool name registry.
 * @return {ConfigRenderNode} Parameter node.
 * @note Complexity O(1). Pure.
 * @satisfies REQ-213, REQ-218
 */
function buildPrintParameterNode(
  settings: ConfigDocument,
  section: ConfigSection,
  parameter: ConfigParameter,
  context: ConfigSchemaContext
): ConfigRenderNode {
  void section;
  void context;
  const value = settings[parameter.token];
  const defaultValue = CONFIG_DEFAULTS[parameter.token];
  const status =
    formatConfigDisplayValue(value) === formatConfigDisplayValue(defaultValue)
      ? "(default)"
      : `(custom | default: ${formatConfigDisplayValue(defaultValue)})`;
  return {
    heading: `${parameter.token} = ${formatConfigDisplayValue(value)} ${status}`,
    details: [],
    children: [],
  };
}

/**
 * @brief Builds the `Allowed Values` table of the `enabledTools` parameter.
 * @details Row `*` documents the full registry and every registered tool name
 * follows as its own token row (REQ-215, REQ-222).
 * @param context {ConfigSchemaContext} Registered tool name registry.
 * @return {{ headers: string[]; rows: string[][] }} `Value | Meaning` rows.
 * @note Complexity O(tool names). Pure.
 * @satisfies REQ-215, REQ-222
 */
function enabledToolsAllowedValuesTable(context: ConfigSchemaContext): { headers: string[]; rows: string[][] } {
  return {
    headers: ["Value", "Meaning"],
    rows: [
      ["*", `all ${context.toolNames.length} registered tools`],
      ...context.toolNames.map((name) => [name, "registered MCP tool"]),
    ],
  };
}

/**
 * @brief Builds the `Allowed Values` table of the `logLevel` parameter.
 * @details Documents every supported log verbosity level with its default marker
 * and meaning (REQ-215, REQ-222).
 * @return {{ headers: string[]; rows: string[][] }} `Value | Default | Meaning` rows.
 * @note Complexity O(1). Pure.
 * @satisfies REQ-215, REQ-222
 */
function logLevelAllowedValuesTable(): { headers: string[]; rows: string[][] } {
  const meanings: Readonly<Record<string, string>> = {
    debug: "verbose debug diagnostics and info/warn/error messages",
    info: "standard lifecycle and operational messages",
    warn: "warnings and errors only",
    error: "errors only",
  };
  return {
    headers: ["Value", "Default", "Meaning"],
    rows: LOG_LEVELS.map((level) => [
      level,
      CONFIG_DEFAULTS.logLevel === level ? "yes" : "no",
      meanings[level] ?? "log level",
    ]),
  };
}

/**
 * @brief Builds the `--info` node of one section and its real children.
 * @details The section shows its canonical path badge plus a complete
 * `Reset block` command before its real children (REQ-211, REQ-215).
 * @param section {ConfigSection} Section node.
 * @param context {ConfigSchemaContext} Registered tool name registry.
 * @return {ConfigRenderNode} Section node with real children.
 * @note Complexity O(parameters). Pure.
 * @satisfies REQ-211, REQ-215
 */
function buildInfoSectionNode(section: ConfigSection, context: ConfigSchemaContext): ConfigRenderNode {
  return {
    heading: sectionHeading(section),
    details: [{ lines: [`Reset block : --unset ${section.token}`] }],
    children: section.parameters.map((parameter) => buildInfoParameterNode(section, parameter, context)),
  };
}

/**
 * @brief Builds the `--info` node of one parameter.
 * @details Heading `Token - [Type: constraints] description` followed by a
 * `Default` detail carrying its restoring `--unset` command and a `Set cmd`
 * detail with a schema-valid shell-quoted example (REQ-215). `enabledTools`
 * and `logLevel` attach `Allowed Values` tables rendered through
 * `renderConfigTable` (REQ-217, REQ-222, REQ-242, REQ-243).
 * @param section {ConfigSection} Owning section.
 * @param parameter {ConfigParameter} Addressed parameter.
 * @param context {ConfigSchemaContext} Registered tool name registry.
 * @return {ConfigRenderNode} Parameter node with attached details.
 * @note Complexity O(n) in registry size. Pure.
 * @satisfies REQ-215, REQ-217, REQ-222
 */
function buildInfoParameterNode(
  section: ConfigSection,
  parameter: ConfigParameter,
  context: ConfigSchemaContext
): ConfigRenderNode {
  const ownerPath = formatConfigPath(section, parameter);
  const heading = `${parameter.token} - ${describeConfigType(parameter)} ${parameter.description}`;
  const details: ConfigDetail[] = [
    {
      lines: [
        `Default : ${formatConfigDisplayValue(CONFIG_DEFAULTS[parameter.token])} (restored via: --unset ${ownerPath})`,
      ],
    },
    { lines: [`Set cmd : --set ${ownerPath} ${quoteShellLiteral(parameter.example)}`] },
  ];
  if (parameter.token === "enabledTools") {
    details.push({ lines: ["Allowed Values:"] });
    details.push({ lines: renderConfigTable(enabledToolsAllowedValuesTable(context)) });
  } else if (parameter.token === "logLevel") {
    details.push({ lines: ["Allowed Values:"] });
    details.push({ lines: renderConfigTable(logLevelAllowedValuesTable()) });
  }
  return { heading, details, children: [] };
}

/**
 * @brief Builds the `--print` view of the whole configuration or one target.
 * @details Absent path renders the complete tree under the virtual
 * `Application_Configuration` heading; a section path renders that section as the
 * unconnected root; a parameter path renders that parameter alone (REQ-200,
 * REQ-212).
 * @param settings {ConfigDocument} Current typed configuration.
 * @param context {ConfigSchemaContext} Registered tool name registry.
 * @param path {string | undefined} Raw optional path argument.
 * @return {ConfigViewResult} Display root, or diagnostic.
 * @note Complexity O(nodes). Pure.
 * @satisfies REQ-200, REQ-212
 */
export function buildConfigPrintView(
  settings: ConfigDocument,
  context: ConfigSchemaContext,
  path?: string
): ConfigViewResult {
  const raw = (path ?? "").trim();
  if (raw.length === 0) {
    return {
      ok: true,
      root: {
        heading: `${CONFIG_ROOT_LABEL} - Current configuration`,
        details: [],
        children: CONFIG_SECTIONS.map((section) => buildPrintSectionNode(settings, section, context)),
      },
    };
  }
  const parsed = parseConfigPath(raw);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  const target = parsed.target;
  if (target.parameter === undefined) {
    return { ok: true, root: buildPrintSectionNode(settings, target.section, context) };
  }
  return { ok: true, root: buildPrintParameterNode(settings, target.section, target.parameter, context) };
}

/**
 * @brief Builds the `--info` view of the whole schema or one target.
 * @details Same node set and renderer as `--print`; only headings and details
 * change (REQ-201, REQ-212).
 * @param context {ConfigSchemaContext} Registered tool name registry.
 * @param path {string | undefined} Raw optional path argument.
 * @return {ConfigViewResult} Display root, or diagnostic.
 * @note Complexity O(nodes). Pure.
 * @satisfies REQ-201, REQ-212
 */
export function buildConfigInfoView(context: ConfigSchemaContext, path?: string): ConfigViewResult {
  const raw = (path ?? "").trim();
  if (raw.length === 0) {
    return {
      ok: true,
      root: {
        heading: `${CONFIG_ROOT_LABEL} - Configuration schema`,
        details: [],
        children: CONFIG_SECTIONS.map((section) => buildInfoSectionNode(section, context)),
      },
    };
  }
  const parsed = parseConfigPath(raw);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  const target = parsed.target;
  if (target.parameter === undefined) {
    return { ok: true, root: buildInfoSectionNode(target.section, context) };
  }
  return { ok: true, root: buildInfoParameterNode(target.section, target.parameter, context) };
}
