# Files Structure
```
.
└── src
    ├── cli.ts
    ├── config.ts
    ├── core
    │   └── BaseMcpServer.ts
    ├── index.ts
    ├── services
    │   ├── NewPlacesService.ts
    │   ├── PlacesSearcher.ts
    │   ├── RoutesService.ts
    │   └── toolclass.ts
    ├── tools
    │   └── maps
    │       ├── airQuality.ts
    │       ├── batchGeocode.ts
    │       ├── comparePlaces.ts
    │       ├── directions.ts
    │       ├── distanceMatrix.ts
    │       ├── elevation.ts
    │       ├── exploreArea.ts
    │       ├── geocode.ts
    │       ├── localRankTracker.ts
    │       ├── placeDetails.ts
    │       ├── planRoute.ts
    │       ├── reverseGeocode.ts
    │       ├── searchAlongRoute.ts
    │       ├── searchNearby.ts
    │       ├── searchPlaces.ts
    │       ├── staticMap.ts
    │       ├── timezone.ts
    │       └── weather.ts
    └── utils
        ├── apiKeyManager.ts
        ├── autoUpdate.ts
        ├── cliInstaller.ts
        ├── cliSettings.ts
        ├── cliShow.ts
        ├── cliTargets.ts
        ├── clientSnippets.ts
        ├── configCli.ts
        ├── configRenderer.ts
        ├── configResolver.ts
        ├── configSchema.ts
        ├── configView.ts
        ├── installedLauncher.ts
        ├── requestContext.ts
        ├── toolProfiles.ts
        └── upgradeManager.ts
```

# cli.ts | TypeScript | 1977L | 42 symbols | 22 imports | 74 comments
> Path: `src/cli.ts`

## Imports
```
import yargs from "yargs";
import type { Argv, BuilderArguments } from "yargs";
import { hideBin } from "yargs/helpers";
import serverConfigs, { filterTools } from "./config.js";
import { BaseMcpServer } from "./core/BaseMcpServer.js";
import { Logger } from "./index.js";
import { PlacesSearcher } from "./services/PlacesSearcher.js";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";
import { readFileSync, writeFileSync, existsSync, realpathSync } from "fs";
import { createInterface } from "readline";
import { checkVersionIdle, parseManagementCommand, parseUpgradeChannel, parseUpgradeForce, runManagementCommand } from "./utils/upgradeManager.js";
import {
import { describeToolsProfile } from "./utils/toolProfiles.js";
import { renderClientSnippet, type SnippetClient, type SnippetOptions } from "./utils/clientSnippets.js";
import { ApiKeyManager } from "./utils/apiKeyManager.js";
import { loadCliSettings, loadConfiguredApiKey, saveCliSettings } from "./utils/cliSettings.js";
import { resolveCliTarget, supportedCliNames, type McpServerRegistration } from "./utils/cliTargets.js";
import {
import {
import { buildCliShowReport } from "./utils/cliShow.js";
import { CONFIG_CLI_USAGE, runConfigCommandIfMatched } from "./utils/configCli.js";
```

## Definitions

### iface `export interface ServerStartupOutcome` (L52-56)
- @brief Aggregated HTTP startup result across all configured server instances.
- @details `started`/`failed` count per instance; `servers` holds only the
instances that are listening, so a zero-length array with `started === 0`
is the reliable-failure signal consumed by the default command (REQ-095).

### fn `export async function startServer(port: number, apiKey?: string, host: string = "127.0.0.1"): Promise<ServerStartupOutcome>` (L76-133)
- @brief Starts every configured HTTP MCP server instance and reports the outcome.
- @details Validates the requested listen port (integer 1-65535), skips the
invalid instance with remediation guidance while marking it failed
(REQ-009), awaits `startHttpServer` so listen errors are caught, installs
SIGINT/SIGTERM handlers on success (REQ-096), and returns the aggregate
outcome. The port and host are resolved by the caller from CLI flags over
the persisted settings (REQ-008, DES-015); the startup API key is injected
into `ApiKeyManager`, never into the environment (DES-006). Startup
diagnostics identify the application as `MCP Google API server`
(REQ-165). Complexity O(instances).
- @param port {number} Effective HTTP listen port (flag or persisted setting).
- @param apiKey {string | undefined} Startup API key injected into `ApiKeyManager` from the persisted settings (REQ-142).
- @param host {string} Effective HTTP bind host (flag or persisted setting; default loopback).
- @return {Promise<ServerStartupOutcome>} Per-run counts plus listening servers.
- @see installShutdownHandlers
- @satisfies REQ-008, REQ-009, REQ-096, REQ-165

- type `export type ShutdownExitHook = (code: number) => void;` (L136)
- @brief Exit hook signature used by the shutdown handler.
### fn `export function createShutdownHandler(servers: readonly BaseMcpServer[], exitHook: ShutdownExitHook = (code) => process.exit(code)): (signal: string) => Promise<void>` (L150-164)
- @brief Builds a one-shot orderly shutdown handler for HTTP server instances.
- @details On first invocation it stops every given server via
`stopHttpServer()` (transport close + socket close, errors tolerated) and
then calls `exitHook(0)`; subsequent invocations are no-ops, so repeated
signals never double-stop. Complexity O(servers).
- @param servers {readonly BaseMcpServer[]} Listening server instances.
- @param exitHook {ShutdownExitHook} Terminal action; defaults to `process.exit`.
- @return {(signal: string) => Promise<void>} Reusable async signal handler.
- @see stopHttpServer
- @satisfies REQ-096

### fn `export function installShutdownHandlers(servers: readonly BaseMcpServer[]): void` (L176-180)
- @brief Registers SIGINT/SIGTERM handlers that orderly-stop the given servers.
- @details Wraps `createShutdownHandler` and attaches it to both signals so
Ctrl-C and terminate requests close all HTTP sessions and the listening
socket before process exit (REQ-096). Complexity O(1).
- @param servers {readonly BaseMcpServer[]} Listening server instances.
- @return {void}
- @see createShutdownHandler
- @satisfies REQ-096

- type `type ExecFailureResponse = {` (L205)
### iface `interface ExecOutput` (L210-212)

### iface `interface ExecStreams` (L214-217)

- type `type ExecToolRunner = (toolName: string, params: any, apiKey: string) => Promise<unknown>;` (L219)
- type `export type DoctorCheck = {` (L221)
- type `export type DoctorReport = {` (L227)
- type `type DoctorToolRunner = (toolName: string, params: any, apiKey: string) => Promise<unknown>;` (L234)
### fn `function isExecFailureResponse(result: unknown): result is ExecFailureResponse` (L236-243)

### fn `function getExecFailureMessage(toolName: string, result: ExecFailureResponse): string` (L245-253)

### fn `export async function execTool(toolName: string, params: any, apiKey: string): Promise<any>` (L255-369)

### fn `export async function runExecCommand(toolName: string, params: any, apiKey: string, runner: ExecToolRunner = execTool, streams: ExecStreams = { stdout: process.stdout, stderr: process.stderr }` (L379-384)

- type `export type DoctorProbeId = "geocoding" | "places-new" | "routes";` (L404)
- @brief Selectable live-probe identifier used by `doctor --live --probes`.
### iface `export interface DoctorLiveProbe` (L407-412)
- @brief Static definition of one billable live probe executed by doctor.

### iface `export interface DoctorProbesParseResult` (L444-447)
- @brief Parsed `--probes` CLI value: either valid probe ids or an error.

### fn `export function parseDoctorProbes(raw: string | undefined): DoctorProbesParseResult` (L459-481)
- @brief Parses the raw `--probes` CLI string into validated probe ids.
- @details `undefined` input -> `{ probes: undefined }` (probe all three,
legacy `--live` behavior). Splits on commas, trims, lowercases, maps through
`DOCTOR_PROBE_ALIASES`, dedupes, and rejects unknown names or an empty list
with a remediation error. Complexity O(n) in items; pure.
- @param raw {string | undefined} Raw option value from argv.
- @return {DoctorProbesParseResult} Validated ids, or `error` describing the invalid input.
- @satisfies REQ-091

### iface `export interface DoctorOptions` (L489-494)
- @brief Injectable doctor dependencies for deterministic testing.
- @details `nodeVersion` overrides `process.versions.node`; `config` overrides
environment-derived runtime configuration; `allToolNames` overrides the
registered tool-name registry used by the profile check.

### fn `export async function runDoctor(packageVersion: string, apiKey: string | undefined, live = false, runner: DoctorToolRunner = execTool, options: DoctorOptions = {}` (L518-523)
- @brief Runs the readiness self-check decoupled from server startup.
- @details Local checks (zero network calls): Node major >=
`NODE_ENGINE_FLOOR` (24, aligned with `package.json` `engines`, REQ-070),
non-zero package version, API key presence (value hidden), effective
configuration diagnostics with masked secrets and per-field sources
(REQ-089, zero-match allowlist reported as fail), and the per-tool Google
API profile of the effective tool set (REQ-090). Live branch: without
`options.probes` runs all three probes (legacy `--live`, REQ-072); with
`options.probes` runs only the selected subset (REQ-091); each probe fails
independently. `success` is false when any check fails; the caller maps it
to the exit code.
- @param packageVersion {string} Installed package version ("0.0.0" = unknown).
- @param apiKey {string | undefined} Resolved API key; never printed.
- @param live {boolean} True to run billable live probes.
- @param runner {DoctorToolRunner} Injectable tool runner; defaults to `execTool`.
- @param options {DoctorOptions} Injectable Node version, config, tool registry, and probe subset.
- @return {Promise<DoctorReport>} JSON-serializable report with `checks` and aggregate `success`.
- @see resolveRuntimeConfig
- @see describeToolsProfile
- @satisfies REQ-070, REQ-071, REQ-072, REQ-089, REQ-090, REQ-091

### fn `export function runSnippetCommand(options: SnippetOptions, streams: ExecStreams = { stdout: process.stdout, stderr: process.stderr }` (L633-635)
- @brief Renders a client registration snippet and routes output per PRJ-008.
- @details Delegates JSON construction to `renderClientSnippet`, writes the
snippet JSON to `stdout` and each guidance note to `stderr` so stdout stays
pure JSON; never writes or edits any file. Rendering errors surface as a
JSON stderr error with exit code 1. Complexity O(1).
- @param options {SnippetOptions} Rendering options forwarded to `renderClientSnippet`.
- @param streams {ExecStreams} Injectable stdout/stderr sinks; defaults to process streams.
- @return {number} Exit code: 0 on success, 1 on a rendering error.
- @see renderClientSnippet
- @satisfies PRJ-010, REQ-092, REQ-093

### fn `export function runEnableDisableCliCommand(name: string, enable: boolean, options: { home?: string; streams?: ExecStreams } = {}` (L670-673)
- @brief Enables or disables one supported CLI in the persisted settings.
- @details Resolves the CLI adapter case-insensitively; unsupported names
exit 2 with a JSON stderr error listing supported names (REQ-110).
Idempotent: enabling an enabled CLI and disabling a disabled CLI succeed
without rewriting the settings file (REQ-111). Success prints a
human-readable stdout confirmation naming the resolved CLI and the
resulting enabled state (REQ-184, human-readable exception to PRJ-008).
- @param name {string} CLI name from the command line.
- @param enable {boolean} True to enable; false to disable.
- @param options {object} `{ home?, streams? }`; streams default to process streams.
- @return {number} Exit code: 0 on success, 2 for an unsupported CLI.
- @see loadCliSettings
- @see saveCliSettings
- @satisfies REQ-110, REQ-111, REQ-184

### fn `export function runApiKeyCommand(key: string | undefined, options: { home?: string; streams?: ExecStreams; launcher?: McpServerRegistration; absoluteLauncher?: McpServerRegistration; }` (L717-724)
- @brief Saves the Google Maps API key in the persisted settings and refreshes enabled-CLI registrations.
- @details Validates the key first (REQ-020 format via `ApiKeyManager`),
rejecting empty, whitespace-only, or malformed input with a human-readable
stderr error and non-zero exit before any write (REQ-137); persists the key
as the settings `apiKey` field atomically (REQ-136, DES-023); then runs the
install operation for every enabled CLI with REQ-116 and REQ-119 semantics
(REQ-138). Prints a human-readable
operation report on stdout (REQ-139,
human-readable exception to PRJ-008): the configured-key confirmation with
the DES-016 masked key, then one line per processed CLI with its install
result, or the enable hint when zero CLIs are enabled.
- @param key {string | undefined} Raw key argument from the command line.
- @param options {object} `{ home?, streams?, launcher?, absoluteLauncher? }`; streams default to process streams.
- @return {number} Exit code: 0 on success or zero enabled CLIs, 1 on validation, persistence, or install failure.
- @see loadCliSettings
- @see saveCliSettings
- @see installEnabledCliResources
- @satisfies REQ-136, REQ-137, REQ-138, REQ-139

### fn `export function runAutoUpdateCommand(rawState: string | undefined, options: { home?: string; streams?: ExecStreams } = {}` (L787-789)
- @brief Enables or disables the automatic update check in the persisted settings.
- @details Accepts `enable`, `disable`, `1`, `0` case-insensitively (REQ-148)
and persists the resolved boolean into the settings `autoUpdate` field
atomically before printing any result (REQ-149, DES-024). Prints a
human-readable confirmation on stdout (REQ-150, human-readable exception to
PRJ-008). A missing or non-accepted value prints a human-readable stderr
error listing the accepted values and persists nothing (REQ-151).
- @param rawState {string | undefined} Raw state argument from the command line.
- @param options {object} `{ home?, streams? }`; streams default to process streams.
- @return {number} Exit code: 0 on success, 1 on an invalid value or persistence failure.
- @see loadCliSettings
- @see saveCliSettings
- @satisfies REQ-148, REQ-149, REQ-150, REQ-151

### fn `export function runToolsCommand(raw: string | undefined, options: { home?: string; streams?: ExecStreams } = {}` (L832-834)
- @brief Persists the enabled-tool allowlist via the `tools` command.
- @details Accepts a comma-separated tool-name list or the literal `*`
(full set). Unknown names, empty items only, or a missing value print a
human-readable stderr error listing the accepted names and exit 1 without
persisting anything (REQ-167); a valid value is persisted atomically into
the settings `enabledTools` field before the human-readable stdout
confirmation is printed. Complexity O(n + m).
- @param raw {string | undefined} Raw positional argument from the command line.
- @param options {object} `{ home?, streams? }`; streams default to process streams.
- @return {number} Exit code: 0 on success, 1 on invalid input or persistence failure.
- @see loadCliSettings
- @see saveCliSettings
- @satisfies REQ-167

### fn `export function runHostCommand(raw: string | undefined, options: { home?: string; streams?: ExecStreams } = {}` (L889-891)
- @brief Persists the HTTP bind host via the `host` command.
- @details Rejects missing or whitespace-only values with a human-readable
stderr error, persisting nothing (REQ-168); a valid non-empty hostname is
persisted atomically into the settings `host` field before the
human-readable stdout confirmation is printed. Complexity O(1).
- @param raw {string | undefined} Raw positional argument from the command line.
- @param options {object} `{ home?, streams? }`; streams default to process streams.
- @return {number} Exit code: 0 on success, 1 on invalid input or persistence failure.
- @see loadCliSettings
- @see saveCliSettings
- @satisfies REQ-168

### fn `export function runPortCommand(raw: string | undefined, options: { home?: string; streams?: ExecStreams } = {}` (L925-927)
- @brief Persists the HTTP listen port via the `port` command.
- @details Rejects missing or non-integer values outside 1..65535 with a
human-readable stderr error, persisting nothing (REQ-169); a valid port is
persisted atomically into the settings `port` field before the
human-readable stdout confirmation is printed. Complexity O(1).
- @param raw {string | undefined} Raw positional argument from the command line.
- @param options {object} `{ home?, streams? }`; streams default to process streams.
- @return {number} Exit code: 0 on success, 1 on invalid input or persistence failure.
- @see loadCliSettings
- @see saveCliSettings
- @satisfies REQ-169

### fn `function resolveGlobalInstallLauncher():` (L965-979)
- @brief Resolve the global launcher required by install-kind commands.
- @details Runs `resolveInstalledLauncher` and then classifies the running
package root (`<module dir>/..`) through `describeEntrypointBinding`: a
source checkout or an npm `_npx` cache copy refuses registration
(REQ-235), and an unresolvable or absent global root refuses as well
(REQ-236). Every refusal names `npm install -g mcp-google-api@latest`. The
resolved launcher is returned in both path forms so the opencode entry
keeps absolute paths whatever `--home` overrides the configuration root
(REQ-238).
- @return {{ launcher?: McpServerRegistration; absoluteLauncher?: McpServerRegistration; error?: string }} Launcher in both path forms or refusal diagnostic.
- @note Complexity O(1) plus one child round-trip. Pure decision logic.
- @see resolveInstalledLauncher
- @see describeEntrypointBinding
- @satisfies REQ-235, REQ-236, REQ-238

### fn `function reportLauncherRefusal(error: string): number` (L991-994)
- @brief Report an install-kind launcher refusal on stderr.
- @details Writes exactly one JSON object carrying the diagnostic and the
global-refresh remediation command, reserving stdout for the normal report,
and returns exit code 1 (REQ-235, REQ-236).
- @param error {string} Refusal diagnostic produced by the launcher resolution.
- @return {number} Exit code 1.
- @note Complexity O(n) in message length.
- @satisfies REQ-235, REQ-236

### fn `export function runInstallUninstallCommand(operation: "install" | "uninstall", options: { home?: string; streams?: ExecStreams; launcher?: McpServerRegistration; absoluteLauncher?: McpServerRegistration; }` (L1012-1019)
- @brief Shared handler for the `install` and `uninstall` commands.
- @details Runs the requested operation over every enabled CLI and prints a
human-readable per-CLI activity report on stdout (REQ-166): one header
line `mcp-google-api <operation> report:`, one indented line per processed
CLI stating the server registration outcome, and an `Errors:` block
listing every collected diagnostic; exits 1 when any per-CLI failure was
collected (REQ-116). With zero enabled CLIs prints the enable hint and
exits 0 (REQ-119).
- @param operation {"install" | "uninstall"} Requested reciprocal operation.
- @param options {object} `{ home?, streams?, launcher?, absoluteLauncher? }`.
- @return {number} Exit code: 0 on success or zero enabled CLIs, 1 on failures.
- @see installEnabledCliResources
- @see uninstallEnabledCliResources
- @satisfies REQ-114, REQ-115, REQ-116, REQ-119, REQ-166

### fn `export function runShowCommand(options: { home?: string; streams?: ExecStreams; launcher?: McpServerRegistration }` (L1067-1068)
- @brief Prints the CLI Configuration and Installation Status tables.
- @details Delegates rendering to `buildCliShowReport` and writes the report
text to stdout (human-readable exception to PRJ-008). Render failures
surface as a JSON stderr error with exit code 1.
- @param options {object} `{ home?, streams? }`.
- @return {number} Exit code: 0 on success, 1 on a report failure.
- @see buildCliShowReport
- @satisfies REQ-117, REQ-118, REQ-119

### fn `function isEntryMainModule(): boolean` (L1104-1114)
- @brief Detects whether this module is the process main module.
- @details Compares the REAL paths of both sides after symlink resolution:
`realpathSync(process.argv[1])` versus the real path of this module
derived from `import.meta.url`. Node resolves the main module through
symlinks (preserve-symlinks off), so `import.meta.url` carries the real
path while `process.argv[1]` keeps the invocation path; resolving BOTH
sides makes every symlinked launcher (npm global `bin/` links, `_npx`
`.bin` shims, user aliases, renamed distribution bins) match regardless
of the launcher basename. The previous string-concatenated comparison
`import.meta.url === `file://${process.argv[1]}`` was false for every
symlinked launch, silently skipping the whole CLI dispatch (exit 0 with
no output; MCP stdio clients report "MCP connection closed"). Returns
false when `process.argv[1]` is missing, empty, or not an existing path
(plain module import, REPL); never throws. Complexity O(1) filesystem
metadata lookups; no side effects.
- @return {boolean} True when this module was launched as the main module.
- @satisfies PRJ-003

### fn `export function describeUndispatchedServerStart(args: readonly string[]): string | undefined` (L1132-1143)
- @brief Detects a stdio server-start argv shape that the entry gate skipped.
- @details Matches the registered MCP-client stdio launch shape (REQ-114
launcher `npx -y mcp-google-api start --stdio`): the post-entry argument
vector contains the `start` or `run` command token (REQ-079) together with
the `--stdio` flag. This shape reaching the skipped-dispatch branch means
the running artifact is not the current entrypoint — the stale-build
signature of a renamed distribution, which previously exited 0 with no
output and surfaced to MCP clients as "MCP connection closed". Pure;
complexity O(n) in argument count; no side effects.
- @param args {readonly string[]} Post-entry process arguments (argv slice 2).
- @return {string | undefined} Build-remediation guidance text (REQ-094)
naming the local rebuild and the global-refresh commands; undefined for
any other argv shape (plain module imports, unrelated commands).
- @satisfies REQ-094

### fn `export function handleUndispatchedEntry(args: readonly string[], streams: { stderr: { write: (text: string) => unknown } } = process` (L1160-1162)
- @brief Reports an undispatched server-start launch on stderr and exits non-zero.
- @details Detects the server-start argv shape via
`describeUndispatchedServerStart`; when present, writes exactly one JSON
diagnostic object (`error`, `requestedEntry`, `modulePath`, `remediation`)
to the injected stderr sink and returns exit code 1. stdout is never
touched, preserving JSON-RPC framing in stdio mode (CTN-003, REQ-015).
Non-server-start argv shapes keep the legacy silent exit-0 no-op so plain
module imports and unrelated tooling are unaffected (PRJ-003). The exit
code is returned, never exited inline.
- @param args {readonly string[]} Post-entry process arguments (argv slice 2).
- @param streams {object} Injectable stderr sink; defaults to `process.stderr`.
- @return {number} 1 when the remediation diagnostic was emitted; 0 otherwise.
- @satisfies REQ-094, REQ-015, CTN-003

### fn `function wrapHelpText(text: string, width: number): string` (L1209-1236)
- @brief Wraps one logical help-text block at word boundaries, preserving indentation.
- @details Extracts each line's leading whitespace as its indentation, then greedily packs
whitespace-separated tokens so every emitted line stays within `width` characters;
continuation lines reuse the same indentation, and a token longer than the available width
stays intact on its own line so no word is ever split (REQ-224). Empty input lines are kept
as hard breaks. Pure; complexity O(n) in token count.
- @param text {string} Logical help-text block; embedded newlines are hard line breaks.
- @param width {number} Maximum output line width in characters; at least 1.
- @return {string} Wrapped block joined with `\n`.
- @satisfies REQ-224

### fn `function formatHelpEntry(label: string, description: string): string[]` (L1249-1269)
- @brief Renders one epilog entry with a hanging indent at word boundaries.
- @details Emits the padded label plus the first wrapped description line, then pads every
continuation line to `HELP_EPILOG_LABEL_WIDTH`, so the description column stays aligned while
no token is split (REQ-224). An empty label renders a continuation-only entry. Pure;
complexity O(n) in description length.
- @param label {string} Entry label such as ` --ver`; MUST be shorter than the label width.
- @param description {string} Entry description text.
- @return {string[]} Rendered lines in output order.
- @satisfies REQ-224

### fn `const buildServerCommandOptions = (yargs: Argv) =>` (L1334-1359)
- @brief Applies the shared server-start options to a yargs builder.
- @details Declares `--port`, `--host`, and `--stdio` with defaults taken
from the persisted settings (DES-015) plus the server-mode examples.
Shared verbatim by the `start` and `run` commands so both expose an
identical option surface (PRJ-003). Complexity O(1).
- @param yargs {Argv} Builder of the command being configured.
- @return {Argv} The same builder instance with the typed server options attached.
- @satisfies REQ-079, REQ-008

- type `type ServerCommandArgs = BuilderArguments<typeof buildServerCommandOptions>;` (L1362)
### fn `const runServerCommand = async (argv: ServerCommandArgs): Promise<void> =>` (L1381-1440)
- @brief Server-start handler shared by the `start` and `run` commands.
- @details Resolves the effective API key exclusively from the persisted
settings key (REQ-142) and injects it into `ApiKeyManager` (DES-006);
fires the idle-gated automatic update check fire-and-forget only when
the persisted `autoUpdate` setting enables it (REQ-082, REQ-083,
DES-024; never blocks startup), then starts stdio mode when `--stdio`
is passed — exiting 1 with a stderr JSON error naming the `api-key`
command when no key resolves (REQ-143) — otherwise HTTP mode via
`startServer` with the flag-or-settings host and port (REQ-008),
exiting 1 when zero instances listen (REQ-095). The HTTP banner
identifies the application as `MCP Google API server` (REQ-165).
HTTP mode without an API key logs a warning and still starts (REQ-080).
- @param argv {ServerCommandArgs} Parsed options: `--port`, `--host`, `--stdio`.
- @return {Promise<void>} Resolves when stdio mode stops; HTTP mode persists.
- @satisfies REQ-079, REQ-080, REQ-082, REQ-095, REQ-142, REQ-143, REQ-165

### fn `const semaphore = async (tasks: (() => Promise<void>)[], limit: number) =>` (L1900-1912)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ServerStartupOutcome`|iface||52-56|export interface ServerStartupOutcome|
|`startServer`|fn||76-133|export async function startServer(port: number, apiKey?: ...|
|`ShutdownExitHook`|type||136||
|`createShutdownHandler`|fn||150-164|export function createShutdownHandler(servers: readonly B...|
|`installShutdownHandlers`|fn||176-180|export function installShutdownHandlers(servers: readonly...|
|`ExecFailureResponse`|type||205||
|`ExecOutput`|iface||210-212|interface ExecOutput|
|`ExecStreams`|iface||214-217|interface ExecStreams|
|`ExecToolRunner`|type||219||
|`DoctorCheck`|type||221||
|`DoctorReport`|type||227||
|`DoctorToolRunner`|type||234||
|`isExecFailureResponse`|fn||236-243|function isExecFailureResponse(result: unknown): result i...|
|`getExecFailureMessage`|fn||245-253|function getExecFailureMessage(toolName: string, result: ...|
|`execTool`|fn||255-369|export async function execTool(toolName: string, params: ...|
|`runExecCommand`|fn||379-384|export async function runExecCommand(toolName: string, pa...|
|`DoctorProbeId`|type||404||
|`DoctorLiveProbe`|iface||407-412|export interface DoctorLiveProbe|
|`DoctorProbesParseResult`|iface||444-447|export interface DoctorProbesParseResult|
|`parseDoctorProbes`|fn||459-481|export function parseDoctorProbes(raw: string | undefined...|
|`DoctorOptions`|iface||489-494|export interface DoctorOptions|
|`runDoctor`|fn||518-523|export async function runDoctor(packageVersion: string, a...|
|`runSnippetCommand`|fn||633-635|export function runSnippetCommand(options: SnippetOptions...|
|`runEnableDisableCliCommand`|fn||670-673|export function runEnableDisableCliCommand(name: string, ...|
|`runApiKeyCommand`|fn||717-724|export function runApiKeyCommand(key: string | undefined,...|
|`runAutoUpdateCommand`|fn||787-789|export function runAutoUpdateCommand(rawState: string | u...|
|`runToolsCommand`|fn||832-834|export function runToolsCommand(raw: string | undefined, ...|
|`runHostCommand`|fn||889-891|export function runHostCommand(raw: string | undefined, o...|
|`runPortCommand`|fn||925-927|export function runPortCommand(raw: string | undefined, o...|
|`resolveGlobalInstallLauncher`|fn||965-979|function resolveGlobalInstallLauncher():|
|`reportLauncherRefusal`|fn||991-994|function reportLauncherRefusal(error: string): number|
|`runInstallUninstallCommand`|fn||1012-1019|export function runInstallUninstallCommand(operation: "in...|
|`runShowCommand`|fn||1067-1068|export function runShowCommand(options: { home?: string; ...|
|`isEntryMainModule`|fn||1104-1114|function isEntryMainModule(): boolean|
|`describeUndispatchedServerStart`|fn||1132-1143|export function describeUndispatchedServerStart(args: rea...|
|`handleUndispatchedEntry`|fn||1160-1162|export function handleUndispatchedEntry(args: readonly st...|
|`wrapHelpText`|fn||1209-1236|function wrapHelpText(text: string, width: number): string|
|`formatHelpEntry`|fn||1249-1269|function formatHelpEntry(label: string, description: stri...|
|`buildServerCommandOptions`|fn||1334-1359|const buildServerCommandOptions = (yargs: Argv) =>|
|`ServerCommandArgs`|type||1362||
|`runServerCommand`|fn||1381-1440|const runServerCommand = async (argv: ServerCommandArgs):...|
|`semaphore`|fn||1900-1912|const semaphore = async (tasks: (() => Promise<void>)[], ...|


---

# config.ts | TypeScript | 206L | 2 symbols | 22 imports | 3 comments
> Path: `src/config.ts`

## Imports
```
import { resolveEnabledToolNames } from "./utils/configResolver.js";
import { loadCliSettings } from "./utils/cliSettings.js";
import { Logger } from "./index.js";
import { ToolConfig } from "./core/BaseMcpServer.js";
import { SearchNearby, SearchNearbyParams } from "./tools/maps/searchNearby.js";
import { PlaceDetails, PlaceDetailsParams } from "./tools/maps/placeDetails.js";
import { Geocode, GeocodeParams } from "./tools/maps/geocode.js";
import { ReverseGeocode, ReverseGeocodeParams } from "./tools/maps/reverseGeocode.js";
import { DistanceMatrix, DistanceMatrixParams } from "./tools/maps/distanceMatrix.js";
import { Directions, DirectionsParams } from "./tools/maps/directions.js";
import { Elevation, ElevationParams } from "./tools/maps/elevation.js";
import { SearchPlaces, SearchPlacesParams } from "./tools/maps/searchPlaces.js";
import { Timezone, TimezoneParams } from "./tools/maps/timezone.js";
import { Weather, WeatherParams } from "./tools/maps/weather.js";
import { ExploreArea, ExploreAreaParams } from "./tools/maps/exploreArea.js";
import { PlanRoute, PlanRouteParams } from "./tools/maps/planRoute.js";
import { ComparePlaces, ComparePlacesParams } from "./tools/maps/comparePlaces.js";
import { AirQuality, AirQualityParams } from "./tools/maps/airQuality.js";
import { StaticMap, StaticMapParams } from "./tools/maps/staticMap.js";
import { BatchGeocode, BatchGeocodeParams } from "./tools/maps/batchGeocode.js";
import { SearchAlongRoute, SearchAlongRouteParams } from "./tools/maps/searchAlongRoute.js";
import { LocalRankTracker, LocalRankTrackerParams } from "./tools/maps/localRankTracker.js";
```

## Definitions

### iface `interface ServerInstanceConfig` (L34-37)

### fn `export function filterTools(tools: ToolConfig[], raw: string | undefined = loadCliSettings().enabledTools): ToolConfig[]` (L187-204)
- @brief Applies the persisted `enabledTools` allowlist to a tool registry.
- @details Delegates allowlist semantics to `resolveEnabledToolNames` (unset,
empty, or `*` -> full set; >=1 match -> subset; 0 matches -> full set plus
stderr error). The raw allowlist defaults to the persisted settings
`enabledTools` field (DES-015, REQ-167); callers may pass an explicit
value for testing. Logs the active-count line only when a strict subset is
selected, preserving legacy output. Complexity O(n + m).
- @param tools {ToolConfig[]} Full tool registry.
- @param raw {string | undefined} Raw allowlist string; defaults to the persisted settings value.
- @return {ToolConfig[]} Effective tool list (never empty for a non-empty input).
- @see resolveEnabledToolNames
- @satisfies PRJ-006, REQ-010, REQ-011, REQ-012

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ServerInstanceConfig`|iface||34-37|interface ServerInstanceConfig|
|`filterTools`|fn||187-204|export function filterTools(tools: ToolConfig[], raw: str...|


---

# BaseMcpServer.ts | TypeScript | 245L | 10 symbols | 12 imports | 22 comments
> Path: `src/core/BaseMcpServer.ts`

## Imports
```
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { isInitializeRequest, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import express, { Request, Response } from "express";
import { Server } from "http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Logger } from "../index.js";
import { ApiKeyManager } from "../utils/apiKeyManager.js";
import { runWithContext } from "../utils/requestContext.js";
```

## Definitions

### iface `export interface ToolConfig` (L17-23)

### iface `export interface SessionContext` (L25-28)

### class `export class BaseMcpServer` (L30-245)
- fn `constructor(name: string, tools: ToolConfig[])` (L37-41)
- fn `private createMcpServer(): McpServer` (L43-60)
- fn `async connect(transport: Transport): Promise<void>` (L62-75)
- fn `async startHttpServer(port: number, host: string = "127.0.0.1"): Promise<void>` (L90-199)
  - @brief Starts the Streamable HTTP listener and resolves once it is accepting connections.
  - @details Builds the Express app with the `/mcp` POST/GET/DELETE handlers,
then wraps `app.listen` in a Promise that resolves from the listen callback
and rejects on the server `error` event (e.g. EADDRINUSE), so callers get
a reliable startup outcome instead of an unhandled error. Default host is
loopback `127.0.0.1` (REQ-008); pass `0.0.0.0` to bind all interfaces.
  - @param port {number} TCP port to listen on (1-65535).
  - @param host {string} Bind address; defaults to `127.0.0.1`.
  - @return {Promise<void>} Resolves when listening; rejects with the listen error.
  - @throws {Error} Rejects when the HTTP listener emits an error (port in use, permission denied).
  - @satisfies REQ-008, REQ-095
- fn `const handleSessionRequest = async (req: Request, res: Response) =>` (L162-182)
- fn `async startStdio(): Promise<void>` (L201-204)
- fn `async stopHttpServer(): Promise<void>` (L217-244)
  - @brief Stops the HTTP listener and closes every session transport in order.
  - @details Idempotent: when no listener exists it logs and resolves. Otherwise
it detaches the server reference, clears the session map, awaits
`transport.close()` for every session (errors tolerated via allSettled),
calls `closeAllConnections` when available, and finally closes the socket.
Wired to SIGINT/SIGTERM through `installShutdownHandlers` (REQ-096).
  - @return {Promise<void>} Resolves after the socket closes; rejects when `server.close` errors.
  - @throws {Error} Rejects with the `server.close` error.
  - @satisfies REQ-096

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ToolConfig`|iface||17-23|export interface ToolConfig|
|`SessionContext`|iface||25-28|export interface SessionContext|
|`BaseMcpServer`|class||30-245|export class BaseMcpServer|
|`BaseMcpServer.constructor`|fn||37-41|constructor(name: string, tools: ToolConfig[])|
|`BaseMcpServer.createMcpServer`|fn||43-60|private createMcpServer(): McpServer|
|`BaseMcpServer.connect`|fn||62-75|async connect(transport: Transport): Promise<void>|
|`BaseMcpServer.startHttpServer`|fn||90-199|async startHttpServer(port: number, host: string = "127.0...|
|`BaseMcpServer.handleSessionRequest`|fn||162-182|const handleSessionRequest = async (req: Request, res: Re...|
|`BaseMcpServer.startStdio`|fn||201-204|async startStdio(): Promise<void>|
|`BaseMcpServer.stopHttpServer`|fn||217-244|async stopHttpServer(): Promise<void>|


---

# index.ts | TypeScript | 20L | 0 symbols | 0 imports | 1 comments
> Path: `src/index.ts`
- @brief Internal shared module: stderr `Logger` plus the facade re-exports used by module tests.
- @details Not a package entry point: `package.json` declares no `main` or `exports` map, so the
published artifact is the single CLI bundle `dist/cli.js` (PKG-035, PKG-129). This module
exists only for in-repository imports: `Logger` is consumed by most modules and
`PlacesSearcher`/`NewPlacesService` by the unit suites.
- @satisfies PKG-035, PKG-129, REQ-015


---

# NewPlacesService.ts | TypeScript | 661L | 13 symbols | 2 imports | 31 comments
> Path: `src/services/NewPlacesService.ts`

## Imports
```
import { PlacesClient } from "@googlemaps/places";
import { Logger } from "../index.js";
```

## Definitions

### class `export class NewPlacesService` (L4-661)
- fn `constructor(apiKey?: string)` (L126-134)
- fn `async getPhotoUri(photoName: string, maxWidthPx: number = 800): Promise<string>` (L309-321)
- fn `async getPlaceDetails(placeId: string, includeRaw: boolean = false): Promise<any>` (L323-349)
- fn `private transformSearchResult(place: any)` (L351-378)
- fn `private transformPlaceResponse(place: any)` (L380-516)
- fn `private extractLegacyPlaceId(place: any): string` (L518-529)
- fn `private isCurrentlyOpen(openingHours: any, utcOffsetMinutes?: number, currentOpeningHours?: any): boolean` (L531-624)
- fn `const toDayNumber = (value: any): number | undefined =>` (L562-573)
- fn `const toMinutes = (time: any): number | undefined =>` (L575-588)
- fn `private getLocalTimeComponents(utcOffsetMinutes?: number): { day: number; minutes: number }` (L626-642)
- fn `private formatOpeningHours(openingHours: any): string[]` (L644-646)
- fn `private extractErrorMessage(error: any): string` (L648-660)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`NewPlacesService`|class||4-661|export class NewPlacesService|
|`NewPlacesService.constructor`|fn||126-134|constructor(apiKey?: string)|
|`NewPlacesService.getPhotoUri`|fn||309-321|async getPhotoUri(photoName: string, maxWidthPx: number =...|
|`NewPlacesService.getPlaceDetails`|fn||323-349|async getPlaceDetails(placeId: string, includeRaw: boolea...|
|`NewPlacesService.transformSearchResult`|fn||351-378|private transformSearchResult(place: any)|
|`NewPlacesService.transformPlaceResponse`|fn||380-516|private transformPlaceResponse(place: any)|
|`NewPlacesService.extractLegacyPlaceId`|fn||518-529|private extractLegacyPlaceId(place: any): string|
|`NewPlacesService.isCurrentlyOpen`|fn||531-624|private isCurrentlyOpen(openingHours: any, utcOffsetMinut...|
|`NewPlacesService.toDayNumber`|fn||562-573|const toDayNumber = (value: any): number | undefined =>|
|`NewPlacesService.toMinutes`|fn||575-588|const toMinutes = (time: any): number | undefined =>|
|`NewPlacesService.getLocalTimeComponents`|fn||626-642|private getLocalTimeComponents(utcOffsetMinutes?: number)...|
|`NewPlacesService.formatOpeningHours`|fn||644-646|private formatOpeningHours(openingHours: any): string[]|
|`NewPlacesService.extractErrorMessage`|fn||648-660|private extractErrorMessage(error: any): string|


---

# PlacesSearcher.ts | TypeScript | 996L | 22 symbols | 3 imports | 33 comments
> Path: `src/services/PlacesSearcher.ts`

## Imports
```
import { GoogleMapsTools } from "./toolclass.js";
import { NewPlacesService } from "./NewPlacesService.js";
import {
```

## Definitions

### iface `interface SearchResponse` (L12-20)

### iface `interface PlaceDetailsResponse` (L22-27)

### iface `interface GeocodeResponse` (L29-37)

### iface `interface ReverseGeocodeResponse` (L39-47)

### iface `interface DistanceMatrixResponse` (L49-58)

### iface `interface DirectionsResponse` (L60-69)

### iface `interface TimezoneResponse` (L71-81)

### iface `interface WeatherResponse` (L83-87)

### iface `interface StaticMapResponse` (L89-97)

### iface `interface AirQualityResponse` (L99-103)

### iface `interface ElevationResponse` (L105-112)

### iface `interface ResolvedLocation` (L114-120)

### fn `function parseCoordinateInput(input: string): { lat: number; lng: number } | null` (L125-139)

### fn `function toRouteWaypoint(loc: ResolvedLocation): RouteWaypoint` (L145-150)

### class `export class PlacesSearcher` (L152-996)
- fn `constructor(apiKey?: string)` (L157-161)
- fn `async geocode(address: string): Promise<GeocodeResponse>` (L374-388)
- fn `async reverseGeocode(latitude: number, longitude: number): Promise<ReverseGeocodeResponse>` (L390-404)
- fn `async getTimezone(latitude: number, longitude: number, timestamp?: number): Promise<TimezoneResponse>` (L470-480)
- fn `private async resolveLocation(input: string): Promise<ResolvedLocation>` (L569-618)
- fn `async exploreArea(params: { location: string; types?: string[]; radius?: number; topN?: number }): Promise<any>` (L620-668)
- fn `async getElevation(locations: Array<{ latitude: number; longitude: number }>): Promise<ElevationResponse>` (L817-831)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`SearchResponse`|iface||12-20|interface SearchResponse|
|`PlaceDetailsResponse`|iface||22-27|interface PlaceDetailsResponse|
|`GeocodeResponse`|iface||29-37|interface GeocodeResponse|
|`ReverseGeocodeResponse`|iface||39-47|interface ReverseGeocodeResponse|
|`DistanceMatrixResponse`|iface||49-58|interface DistanceMatrixResponse|
|`DirectionsResponse`|iface||60-69|interface DirectionsResponse|
|`TimezoneResponse`|iface||71-81|interface TimezoneResponse|
|`WeatherResponse`|iface||83-87|interface WeatherResponse|
|`StaticMapResponse`|iface||89-97|interface StaticMapResponse|
|`AirQualityResponse`|iface||99-103|interface AirQualityResponse|
|`ElevationResponse`|iface||105-112|interface ElevationResponse|
|`ResolvedLocation`|iface||114-120|interface ResolvedLocation|
|`parseCoordinateInput`|fn||125-139|function parseCoordinateInput(input: string): { lat: numb...|
|`toRouteWaypoint`|fn||145-150|function toRouteWaypoint(loc: ResolvedLocation): RouteWay...|
|`PlacesSearcher`|class||152-996|export class PlacesSearcher|
|`PlacesSearcher.constructor`|fn||157-161|constructor(apiKey?: string)|
|`PlacesSearcher.geocode`|fn||374-388|async geocode(address: string): Promise<GeocodeResponse>|
|`PlacesSearcher.reverseGeocode`|fn||390-404|async reverseGeocode(latitude: number, longitude: number)...|
|`PlacesSearcher.getTimezone`|fn||470-480|async getTimezone(latitude: number, longitude: number, ti...|
|`PlacesSearcher.resolveLocation`|fn||569-618|private async resolveLocation(input: string): Promise<Res...|
|`PlacesSearcher.exploreArea`|fn||620-668|async exploreArea(params: { location: string; types?: str...|
|`PlacesSearcher.getElevation`|fn||817-831|async getElevation(locations: Array<{ latitude: number; l...|


---

# RoutesService.ts | TypeScript | 386L | 10 symbols | 1 imports | 21 comments
> Path: `src/services/RoutesService.ts`

## Imports
```
import { Logger } from "../index.js";
```

## Definitions

### fn `export function parseDuration(duration: string | undefined): number` (L39-43)

### fn `export function formatDistance(meters: number): string` (L48-53)

### fn `export function formatDuration(seconds: number): string` (L58-68)

- type `export type RouteWaypoint = { latLng: { latitude: number; longitude: number } } | { placeId: string };` (L72)
- type `export type WaypointInput = string | RouteWaypoint;` (L73)
### fn `function describeWaypoint(waypoint: WaypointInput): string` (L78-86)

### fn `function toWaypoint(location: WaypointInput): any` (L95-111)

### fn `function buildRouteModifiers(params: { avoidTolls?: boolean; avoidHighways?: boolean }, travelMode: string): any` (L113-132)

### class `export class RoutesService` (L140-386)
- fn `constructor(apiKey?: string)` (L143-149)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`parseDuration`|fn||39-43|export function parseDuration(duration: string | undefine...|
|`formatDistance`|fn||48-53|export function formatDistance(meters: number): string|
|`formatDuration`|fn||58-68|export function formatDuration(seconds: number): string|
|`RouteWaypoint`|type||72||
|`WaypointInput`|type||73||
|`describeWaypoint`|fn||78-86|function describeWaypoint(waypoint: WaypointInput): string|
|`toWaypoint`|fn||95-111|function toWaypoint(location: WaypointInput): any|
|`buildRouteModifiers`|fn||113-132|function buildRouteModifiers(params: { avoidTolls?: boole...|
|`RoutesService`|class||140-386|export class RoutesService|
|`RoutesService.constructor`|fn||143-149|constructor(apiKey?: string)|


---

# toolclass.ts | TypeScript | 528L | 8 symbols | 3 imports | 12 comments
> Path: `src/services/toolclass.ts`

## Imports
```
import { Client, Language } from "@googlemaps/google-maps-services-js";
import { Logger } from "../index.js";
import { RoutesService } from "./RoutesService.js";
```

## Definitions

### iface `interface GeocodeResult` (L5-10)

### fn `function extractErrorMessage(error: any): string` (L15-47)

### class `export class GoogleMapsTools` (L49-528)
- fn `constructor(apiKey?: string)` (L54-61)
- fn `private async geocodeAddress(address: string): Promise<GeocodeResult>` (L63-89)
- fn `private parseCoordinates(coordString: string): GeocodeResult` (L91-99)
- fn `async getLocation(center: { value: string; isCoordinates: boolean }): Promise<GeocodeResult>` (L101-106)
- fn `async geocode(address: string): Promise<` (L108-124)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`GeocodeResult`|iface||5-10|interface GeocodeResult|
|`extractErrorMessage`|fn||15-47|function extractErrorMessage(error: any): string|
|`GoogleMapsTools`|class||49-528|export class GoogleMapsTools|
|`GoogleMapsTools.constructor`|fn||54-61|constructor(apiKey?: string)|
|`GoogleMapsTools.geocodeAddress`|fn||63-89|private async geocodeAddress(address: string): Promise<Ge...|
|`GoogleMapsTools.parseCoordinates`|fn||91-99|private parseCoordinates(coordString: string): GeocodeResult|
|`GoogleMapsTools.getLocation`|fn||101-106|async getLocation(center: { value: string; isCoordinates:...|
|`GoogleMapsTools.geocode`|fn||108-124|async geocode(address: string): Promise<|


---

# airQuality.ts | TypeScript | 60L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/airQuality.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type AirQualityParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L22)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L24-53)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`AirQualityParams`|type||22||
|`ACTION`|fn||24-53|async function ACTION(params: any): Promise<{ content: an...|


---

# batchGeocode.ts | TypeScript | 58L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/batchGeocode.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type BatchGeocodeParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L13)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L15-51)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`BatchGeocodeParams`|type||13||
|`ACTION`|fn||15-51|async function ACTION(params: any): Promise<{ content: an...|


---

# comparePlaces.ts | TypeScript | 41L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/comparePlaces.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type ComparePlacesParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L21)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L23-39)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ComparePlacesParams`|type||21||
|`ACTION`|fn||23-39|async function ACTION(params: any): Promise<{ content: an...|


---

# directions.ts | TypeScript | 75L | 2 symbols | 3 imports | 1 comments
> Path: `src/tools/maps/directions.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type DirectionsParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L28)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L30-68)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`DirectionsParams`|type||28||
|`ACTION`|fn||30-68|async function ACTION(params: any): Promise<{ content: an...|


---

# distanceMatrix.ts | TypeScript | 78L | 2 symbols | 3 imports | 1 comments
> Path: `src/tools/maps/distanceMatrix.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type DistanceMatrixParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L32)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L34-71)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`DistanceMatrixParams`|type||32||
|`ACTION`|fn||34-71|async function ACTION(params: any): Promise<{ content: an...|


---

# elevation.ts | TypeScript | 59L | 2 symbols | 3 imports | 1 comments
> Path: `src/tools/maps/elevation.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type ElevationParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L20)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L22-52)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ElevationParams`|type||20||
|`ACTION`|fn||22-52|async function ACTION(params: any): Promise<{ content: an...|


---

# exploreArea.ts | TypeScript | 41L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/exploreArea.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type ExploreAreaParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L21)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L23-39)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ExploreAreaParams`|type||21||
|`ACTION`|fn||23-39|async function ACTION(params: any): Promise<{ content: an...|


---

# geocode.ts | TypeScript | 52L | 2 symbols | 3 imports | 1 comments
> Path: `src/tools/maps/geocode.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type GeocodeParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L13)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L15-45)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`GeocodeParams`|type||13||
|`ACTION`|fn||15-45|async function ACTION(params: any): Promise<{ content: an...|


---

# localRankTracker.ts | TypeScript | 91L | 2 symbols | 3 imports | 1 comments
> Path: `src/tools/maps/localRankTracker.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type LocalRankTrackerParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L44)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L46-84)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`LocalRankTrackerParams`|type||44||
|`ACTION`|fn||46-84|async function ACTION(params: any): Promise<{ content: an...|


---

# placeDetails.ts | TypeScript | 67L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/placeDetails.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type PlaceDetailsParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L26)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L28-60)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`PlaceDetailsParams`|type||26||
|`ACTION`|fn||28-60|async function ACTION(params: any): Promise<{ content: an...|


---

# planRoute.ts | TypeScript | 52L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/planRoute.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type PlanRouteParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L32)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L34-50)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`PlanRouteParams`|type||32||
|`ACTION`|fn||34-50|async function ACTION(params: any): Promise<{ content: an...|


---

# reverseGeocode.ts | TypeScript | 53L | 2 symbols | 3 imports | 1 comments
> Path: `src/tools/maps/reverseGeocode.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type ReverseGeocodeParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L14)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L16-46)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ReverseGeocodeParams`|type||14||
|`ACTION`|fn||16-46|async function ACTION(params: any): Promise<{ content: an...|


---

# searchAlongRoute.ts | TypeScript | 53L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/searchAlongRoute.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type SearchAlongRouteParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L20)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L22-46)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`SearchAlongRouteParams`|type||20||
|`ACTION`|fn||22-46|async function ACTION(params: any): Promise<{ content: an...|


---

# searchNearby.ts | TypeScript | 64L | 2 symbols | 3 imports | 1 comments
> Path: `src/tools/maps/searchNearby.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type SearchNearbyParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L25)
### fn `async function ACTION(params: SearchNearbyParams): Promise<{ content: any[]; isError?: boolean }>` (L27-57)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`SearchNearbyParams`|type||25||
|`ACTION`|fn||27-57|async function ACTION(params: SearchNearbyParams): Promis...|


---

# searchPlaces.ts | TypeScript | 124L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/searchPlaces.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type SearchPlacesParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L67)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L69-117)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`SearchPlacesParams`|type||67||
|`ACTION`|fn||69-117|async function ACTION(params: any): Promise<{ content: an...|


---

# staticMap.ts | TypeScript | 74L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/staticMap.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type StaticMapParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L31)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L33-67)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`StaticMapParams`|type||31||
|`ACTION`|fn||33-67|async function ACTION(params: any): Promise<{ content: an...|


---

# timezone.ts | TypeScript | 51L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/timezone.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type TimezoneParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L18)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L20-44)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`TimezoneParams`|type||18||
|`ACTION`|fn||20-44|async function ACTION(params: any): Promise<{ content: an...|


---

# weather.ts | TypeScript | 62L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/weather.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type WeatherParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L23)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L25-55)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`WeatherParams`|type||23||
|`ACTION`|fn||25-55|async function ACTION(params: any): Promise<{ content: an...|


---

# apiKeyManager.ts | TypeScript | 108L | 7 symbols | 1 imports | 13 comments
> Path: `src/utils/apiKeyManager.ts`

## Imports
```
import { Request } from "express";
```

## Definitions

### class `export class ApiKeyManager` (L13-108)
- @brief Singleton resolver of the effective API key for each request.
- @details Resolution priority (`getApiKey`): `X-Google-Maps-API-Key` header,
then `Authorization: Bearer` token, then session key, then the startup
default key injected via `setDefaultApiKey` (DES-005). The default key is
configured exclusively from the persisted settings by the server-start path
(REQ-142); no environment variable is consulted or written (CTN-002,
DES-006).
- @satisfies DES-005, DES-006, REQ-016, REQ-017, REQ-018, REQ-019, REQ-020
- fn `private constructor()` (L17-20)
- fn `public static getInstance(): ApiKeyManager` (L29-34)
  - @brief Returns the process-wide singleton instance.
  - @details Lazily constructs the manager; the default key starts unset and
MUST be injected by the server-start path before serving requests.
Complexity O(1).
  - @return {ApiKeyManager} The singleton instance.
- fn `public setDefaultApiKey(key: string | undefined): void` (L46-48)
  - @brief Injects the startup default API key.
  - @details Called by the server-start command with the key resolved from
the persisted settings (REQ-142); undefined clears the default so
requests without header/session keys resolve no key (REQ-018, DES-006).
Pure in-memory mutation; no environment writes.
  - @param key {string | undefined} Default key from the persisted settings; undefined clears it.
  - @return {void}
  - @satisfies DES-006, REQ-142
- fn `public getApiKey(req?: Request, sessionApiKey?: string): string | undefined` (L60-82)
  - @brief Resolves the effective API key for one request.
  - @details Priority: `X-Google-Maps-API-Key` header, then `Authorization:
Bearer` token, then the session key, then the injected default key
(DES-005, REQ-016, REQ-017, REQ-018). Complexity O(1).
  - @param req {Request | undefined} Incoming HTTP request; undefined skips header resolution.
  - @param sessionApiKey {string | undefined} Session-scoped key; consulted before the default.
  - @return {string | undefined} Effective key; undefined when nothing resolves.
  - @satisfies DES-005, REQ-016, REQ-017, REQ-018
- fn `public hasApiKey(req?: Request, sessionApiKey?: string): boolean` (L91-93)
  - @brief Reports whether any API key is resolvable for a request.
  - @details Delegates to `getApiKey` truthiness. Complexity O(1).
  - @param req {Request | undefined} Incoming HTTP request.
  - @param sessionApiKey {string | undefined} Session-scoped key.
  - @return {boolean} True when a key resolves.
- fn `public isValidApiKeyFormat(key: string): boolean` (L103-107)
  - @brief Validates the API key format.
  - @details Accepts 20-50 characters of `[A-Za-z0-9_-]` (REQ-020). Pure;
complexity O(n) in key length.
  - @param key {string} Candidate key.
  - @return {boolean} True when the format is valid.
  - @satisfies REQ-020

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ApiKeyManager`|class||13-108|export class ApiKeyManager|
|`ApiKeyManager.constructor`|fn||17-20|private constructor()|
|`ApiKeyManager.getInstance`|fn||29-34|public static getInstance(): ApiKeyManager|
|`ApiKeyManager.setDefaultApiKey`|fn||46-48|public setDefaultApiKey(key: string | undefined): void|
|`ApiKeyManager.getApiKey`|fn||60-82|public getApiKey(req?: Request, sessionApiKey?: string): ...|
|`ApiKeyManager.hasApiKey`|fn||91-93|public hasApiKey(req?: Request, sessionApiKey?: string): ...|
|`ApiKeyManager.isValidApiKeyFormat`|fn||103-107|public isValidApiKeyFormat(key: string): boolean|


---

# autoUpdate.ts | TypeScript | 459L | 15 symbols | 1 imports | 35 comments
> Path: `src/utils/autoUpdate.ts`

## Imports
```
import { Logger } from "../index.js";
```

## Definitions

### iface `export interface AutoUpdateLogger` (L45-50)
- @brief Minimal logger contract consumed by the update check.
- @details Structural subset of `Logger` (`src/index.ts`); injectable so tests
capture diagnostics without touching stderr.
- @param args {unknown[]} Diagnostic fragments joined for stderr output.
- @param args {unknown[]} Error diagnostic fragments for stderr output.

### iface `export interface AutoUpdateCheckerDeps` (L59-74)
- @brief Dependency injection surface of `checkForUpdates`.
- @details Every field is optional; omitted fields resolve to production
defaults (global `fetch`, `Logger`; no environment input is consulted by
default, REQ-083). Injection exists to keep unit tests deterministic and
network-free (TST-011).

### iface `export interface AutoUpdateResult` (L77-82)

- type `export type LatestVersionProbe =` (L95)
- @brief Discriminated outcome of one registry probe without side effects.
- @details Logging-free core result consumed by `checkForUpdates` (legacy
notice contract, TST-011) and by the idle-gated `checkVersionIdle` wrapper
(`src/utils/upgradeManager.ts`) which needs to distinguish "registry
reached, no newer version" from failure paths to pick its idle window.
The `current` variant carries the probed `latestVersion` alongside
`currentVersion` so manual version reporting always renders the published
latest version, including when it is equal to or older than the running
version (REQ-162, REQ-134, REQ-164).
### fn `export async function probeLatestVersion(deps: AutoUpdateCheckerDeps = {}` (L120-121)
- @brief Probes the npm registry for the latest published package version.
- @details Logging-free resolution order: disable-injection short-circuit
(only when an explicit `deps.env` disable map is supplied; production
supplies none, so the effective gate is the persisted settings field,
REQ-083, DES-024; zero network calls) -> running-version guard (missing
`currentVersion` ->
`unknown-version`, zero network calls) -> single
`GET {registry}/{package}/latest` with `timeoutMs` deadline ->
`response.ok` and `payload.version` validation -> `isNewerVersion` gate.
Every failure is returned as `{ status: "error", message }`; never throws.
- @param deps {AutoUpdateCheckerDeps} Optional dependency overrides; production defaults when omitted.
- @return {Promise<LatestVersionProbe>} Discriminated probe outcome; `message` carries the final diagnostic text without logging.
- @note Complexity: O(k) in version segments plus one HTTP round-trip bounded by `timeoutMs`.
- @see isNewerVersion
- @see checkForUpdates
- @satisfies REQ-082, REQ-083

### fn `export async function probeLatestManifestVersion(deps: AutoUpdateCheckerDeps = {}` (L183-184)
- @brief Probes the npm registry packument manifest for the latest published package version.
- @details Logging-free resolution order mirroring `probeLatestVersion`:
disable-injection short-circuit (only when an explicit `deps.env` disable
map is supplied; production call sites pass none, REQ-083) ->
running-version guard (missing `currentVersion` -> `unknown-version`, zero
network calls) -> single `GET {registry}/{package}` fetching the packument
manifest listing every published version, negotiated with the
abbreviated-manifest Accept header (`DEFAULT_PACKUMENT_ACCEPT_HEADER`) and
bounded by `timeoutMs` -> `response.ok` and `payload["dist-tags"].latest`
validation -> `isNewerVersion` gate. The npmjs latest version is resolved
exclusively from the manifest `dist-tags.latest` field (REQ-179, REQ-180).
Every failure is returned as `{ status: "error", message }`; never throws.
- @param deps {AutoUpdateCheckerDeps} Optional dependency overrides; production defaults when omitted.
- @return {Promise<LatestVersionProbe>} Discriminated probe outcome; `message` carries the final diagnostic text without logging.
- @note Complexity: O(k) in version segments plus one HTTP round-trip bounded by `timeoutMs`.
- @see probeLatestVersion
- @see isNewerVersion
- @satisfies REQ-179, REQ-180, REQ-161

### fn `export function isAutoUpdateDisabled(env: Record<string, string | undefined> = process.env): boolean` (L244-249)
- @brief Evaluates an explicitly injected disable map for the automatic update check.
- @details Reads `AUTO_UPDATE_DISABLED_ENV` from the given map and matches
values `1`, `true`, `yes` case-insensitively after trimming; any other
value (including unset, empty, `0`, `false`) keeps the check enabled.
Injection seam only: production call sites never pass a map, so the
effective disable decision is the persisted settings `autoUpdate` field
(REQ-083, DES-024).
- @param env {Record<string, string | undefined>} Explicitly injected map; tests supply it, production MUST NOT.
- @return {boolean} True when the update check is disabled; false when enabled.
- @note Complexity: O(1). Pure; no side effects.
- @satisfies REQ-083

### fn `export function isNewerVersion(candidate: string, current: string): boolean` (L263-286)
- @brief Compares two dotted numeric version strings.
- @details Splits both inputs on `.` into integer segments, right-pads the
shorter sequence with zeroes, and returns on the first differing segment.
Any non-integer segment (e.g. prerelease suffix `3-beta.1`) forces False, so
unparseable or prerelease candidates never trigger an update notice.
- @param candidate {string} Version reported as available (latest).
- @param current {string} Version currently running.
- @return {boolean} True only when `candidate` is strictly newer than `current`.
- @note Complexity: O(k) where k is the number of dotted segments. Pure; no side effects.
- @satisfies REQ-084

### fn `const toSegments = (version: string): number[] =>` (L264-276)

### fn `export async function checkForUpdates(deps: AutoUpdateCheckerDeps = {}` (L305-306)
- @brief Runs the automatic update check against the npm registry.
- @details Resolution order: disabled-flag short-circuit (REQ-083, zero
network calls) → running-version guard (missing `currentVersion` aborts with
an stderr diagnostic, zero network calls) → single `GET {registry}/{package}/latest`
with `timeoutMs` deadline → `response.ok` and `payload.version` validation →
`isNewerVersion` gate → stderr upgrade notice (REQ-084). Every failure path
(disabled, missing version, non-OK status, malformed payload, network error)
returns null, logs to stderr only, and never throws (REQ-085).
- @param deps {AutoUpdateCheckerDeps} Optional dependency overrides; production defaults when omitted.
- @return {Promise<AutoUpdateResult | null>} `{ currentVersion, latestVersion }` when a strictly newer version is published; null otherwise.
- @warning Must be invoked fire-and-forget (`void checkForUpdates(...)`) so server startup is never awaited on it (REQ-085).
- @note Complexity: O(k) in version segments plus one HTTP round-trip bounded by `timeoutMs`.
- @see isAutoUpdateDisabled
- @see isNewerVersion
- @satisfies REQ-082, REQ-083, REQ-084, REQ-085

### iface `export interface GitHubProbeDeps` (L346-353)
- @brief Dependency injection surface of `probeLatestGitHubVersion`.
- @details Every field is optional; omitted fields resolve to production
defaults (global `fetch`, `DEFAULT_GITHUB_RELEASES_API_URL`,
`DEFAULT_UPDATE_CHECK_TIMEOUT_MS`). Injection keeps unit tests
deterministic and network-free.

- type `export type GitHubLatestVersionProbe =` (L363)
- @brief Discriminated outcome of one GitHub latest-release probe without side effects.
- @details Logging-free core result consumed by the `--ver`/`--version`
command (`runVersionCommand`, `src/utils/upgradeManager.ts`), which renders
`error` as `unknown (<message>)` on the `Latest @ GitHub` stdout line
(REQ-164, REQ-181), and by the develop-channel `--upgrade` flow, which
installs the raw `tag` ref (REQ-171, REQ-177).
### fn `function stripReleaseTagPrefix(tag: string): string` (L375-377)
- @brief Strips the release-tag prefix from a GitHub release tag.
- @details Trims surrounding whitespace, removes one leading `v`/`V`, and
returns the remaining text.
- @param tag {string} Raw `tag_name` value from the GitHub releases API.
- @return {string} Version text without the leading `v`; possibly empty.
- @note Complexity: O(n) in tag length. Pure; no side effects.

### fn `async function readGitHubErrorDetail(response: Response): Promise<string | undefined>` (L393-401)
- @brief Extracts the human-readable failure cause from a failed GitHub API response body.
- @details Reads the unconsumed response body as JSON and returns its
`message` field when it is a non-empty string (GitHub error payloads carry
the actual failure cause, e.g. HTTP 404 rate-limit exhaustion, in
`message`). Returns undefined for any non-JSON body, malformed payload,
missing or empty `message`, or body-read failure; never throws.
- @param response {Response} Failed HTTP response whose body has not been consumed.
- @return {Promise<string | undefined>} Trimmed `message` text, or undefined when unavailable.
- @note Complexity: O(n) in body size. Tolerates partial `Response` injection
stubs lacking a `json` method (the failed-body read is caught).
- @see probeLatestGitHubVersion
- @satisfies REQ-181

### fn `export async function probeLatestGitHubVersion(deps: GitHubProbeDeps = {}` (L421-422)
- @brief Probes the GitHub releases API for the latest published release version.
- @details Logging-free resolution order: single `GET {releasesUrl}` with the
`timeoutMs` deadline and the GitHub-mandatory `user-agent` header ->
`response.ok` validation -> `payload.tag_name` validation -> leading `v`
prefix strip. Never consults the idle cache and never gates on the
persisted settings `autoUpdate` field: callers own the manual-command
context (REQ-161, REQ-177). Every failure (non-OK status, malformed payload,
network error) is returned as `{ status: "error", message }`; the non-OK
status message embeds the API error `message` body field when parseable so
the rendered `unknown (<reason>)` reflects the actual failure (REQ-181);
never throws.
- @param deps {GitHubProbeDeps} Optional dependency overrides; production defaults when omitted.
- @return {Promise<GitHubLatestVersionProbe>} `ok` with the stripped version text plus the raw `tag_name`, or `error` with the diagnostic message.
- @note Complexity: O(n) in tag length plus one HTTP round-trip bounded by `timeoutMs`.
- @see probeLatestVersion
- @satisfies REQ-161, REQ-163, REQ-171, REQ-177, REQ-181

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`AutoUpdateLogger`|iface||45-50|export interface AutoUpdateLogger|
|`AutoUpdateCheckerDeps`|iface||59-74|export interface AutoUpdateCheckerDeps|
|`AutoUpdateResult`|iface||77-82|export interface AutoUpdateResult|
|`LatestVersionProbe`|type||95||
|`probeLatestVersion`|fn||120-121|export async function probeLatestVersion(deps: AutoUpdate...|
|`probeLatestManifestVersion`|fn||183-184|export async function probeLatestManifestVersion(deps: Au...|
|`isAutoUpdateDisabled`|fn||244-249|export function isAutoUpdateDisabled(env: Record<string, ...|
|`isNewerVersion`|fn||263-286|export function isNewerVersion(candidate: string, current...|
|`toSegments`|fn||264-276|const toSegments = (version: string): number[] =>|
|`checkForUpdates`|fn||305-306|export async function checkForUpdates(deps: AutoUpdateChe...|
|`GitHubProbeDeps`|iface||346-353|export interface GitHubProbeDeps|
|`GitHubLatestVersionProbe`|type||363||
|`stripReleaseTagPrefix`|fn||375-377|function stripReleaseTagPrefix(tag: string): string|
|`readGitHubErrorDetail`|fn||393-401|async function readGitHubErrorDetail(response: Response):...|
|`probeLatestGitHubVersion`|fn||421-422|export async function probeLatestGitHubVersion(deps: GitH...|


---

# cliInstaller.ts | TypeScript | 192L | 8 symbols | 3 imports | 11 comments
> Path: `src/utils/cliInstaller.ts`
- @brief Orchestrate MCP-server registration for enabled CLIs.
- @details Loads the enabled-CLI settings and, for each enabled CLI, registers
the stdio `mcp-google-api` entry in that CLI's MCP configuration: the
home-referenced launcher for the six clients that expand `~/`, and the
absolute launcher for opencode, whose OpenCode V2 configuration passes
command elements verbatim (REQ-238, LIM-010). Uninstallation is the exact
reciprocal operation. Per-CLI failures are collected without stopping the
remaining CLIs.
- @satisfies PRJ-015, REQ-114, REQ-115, REQ-116, REQ-238

## Imports
```
import { loadCliSettings, MCP_SERVER_NAME } from "./cliSettings.js";
import {
import {
```

## Definitions

### iface `export interface CliOperationSummary` (L34-37)
- @brief Per-CLI outcome of one install or uninstall run.
- @details `server` counts the MCP registration written (1) or removed (0)
for that CLI.
- @satisfies REQ-116, REQ-166

### iface `export interface CliOperationResult` (L43-46)
- @brief Aggregate outcome of one install or uninstall run.
- @details Both lists are empty when no CLI is enabled (REQ-116, REQ-119).

### iface `export interface ServerRegistrationEntry` (L54-59)
- @brief Resolved stdio registration entry in both path forms.
- @details Both forms launch the same Node.js executable plus the same
global launcher with `start --stdio` and carry no `env` payload (REQ-114).
- @satisfies REQ-114, REQ-238

### iface `export interface ServerRegistrationOptions` (L67-72)
- @brief Injection surface of one install run.
- @details `launcher` and `absoluteLauncher` are pre-resolved entries; the
resolver runs only when `launcher` is omitted. `home` is the injectable
home root of the CLI configurations.

### fn `export function buildServerRegistration(options: ServerRegistrationOptions = {}): ServerRegistrationEntry` (L93-106)
- @brief Build the stdio MCP-server registration entry in both path forms.
- @details Returns the injected entries when supplied; an injected
home-referenced `launcher` without its `absoluteLauncher` twin is expanded
against the effective home. Otherwise resolves the global installation
through `resolveInstalledLauncher` (DES-030). The entries carry no `env`
payload: the registered server reads its API key from its own
configuration file at startup (REQ-142), so CLI registrations never embed
keys or environment setup (REQ-114). Resolution failures propagate the
remediation diagnostic so no name-only spec is ever persisted (REQ-234,
REQ-236). Complexity O(1) plus one `npm prefix -g` child round-trip when
the launcher is not injected.
- @param options {ServerRegistrationOptions} Optional launcher, absolute launcher, home, and resolver dependency overrides.
- @return {ServerRegistrationEntry} Home-referenced and absolute stdio registration entries.
- @throws {Error} When the global launcher cannot be resolved (REQ-236).
- @see resolveInstalledLauncher
- @see toAbsoluteRegistration
- @satisfies REQ-114, REQ-232, REQ-234, REQ-236, REQ-238

### fn `export function entryForTarget(target: CliTarget, registration: ServerRegistrationEntry): McpServerRegistration` (L119-126)
- @brief Select the registration entry matching the launcher path style of a CLI target.
- @details Targets that pass command elements verbatim, such as OpenCode V2,
receive the absolute entry because they never expand `~/` (LIM-010); every
other target receives the home-referenced entry (REQ-238, REQ-239).
- @param target {CliTarget} CLI adapter.
- @param registration {ServerRegistrationEntry} Resolved registration entry in both path forms.
- @return {McpServerRegistration} Entry to write for the target.
- @note Complexity O(1). Pure; no side effects.
- @satisfies REQ-238, LIM-010

### fn `export function installEnabledCliResources(options: ServerRegistrationOptions = {}): CliOperationResult` (L145-162)
- @brief Install the MCP server entry per enabled CLI.
- @details For each enabled CLI in settings order: registers the stdio entry
via `applyServerRegistration` (no key or environment payload; the server
reads its configuration file at startup, REQ-142), rewriting any legacy
entry with the resolved launcher (REQ-232) and, for opencode, removing the
deprecated `mcp.<name>` entry written by earlier versions. Failures are
collected per CLI and remaining CLIs still run. Complexity O(C) over the
enabled CLI set with one configuration read-modify-write per CLI.
- @param options {ServerRegistrationOptions} `{ home?, launcher?, absoluteLauncher?, launcherResolutionDeps? }`.
- @return {CliOperationResult} Per-CLI summaries and failure diagnostics.
- @throws {Error} When the global launcher cannot be resolved (REQ-236).
- @see buildServerRegistration
- @see entryForTarget
- @see applyServerRegistration
- @satisfies REQ-114, REQ-116, REQ-232, REQ-234, REQ-236, REQ-238

### fn `export function uninstallEnabledCliResources(options: { home?: string }): CliOperationResult` (L176-192)
- @brief Remove the MCP server entry per enabled CLI.
- @details Reciprocal of `installEnabledCliResources`: removes the managed
server entry from every enabled CLI, including both opencode positions
(REQ-115). Missing entries count as removed without failure; per-CLI
failures are collected and remaining CLIs still run. Complexity O(C) over
the enabled CLI set with one configuration read-modify-write per CLI.
- @param options {object} `{ home? }`.
- @return {CliOperationResult} Per-CLI summaries and failure diagnostics.
- @see applyServerRegistration
- @satisfies REQ-115, REQ-116

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`CliOperationSummary`|iface||34-37|export interface CliOperationSummary|
|`CliOperationResult`|iface||43-46|export interface CliOperationResult|
|`ServerRegistrationEntry`|iface||54-59|export interface ServerRegistrationEntry|
|`ServerRegistrationOptions`|iface||67-72|export interface ServerRegistrationOptions|
|`buildServerRegistration`|fn||93-106|export function buildServerRegistration(options: ServerRe...|
|`entryForTarget`|fn||119-126|export function entryForTarget(target: CliTarget, registr...|
|`installEnabledCliResources`|fn||145-162|export function installEnabledCliResources(options: Serve...|
|`uninstallEnabledCliResources`|fn||176-192|export function uninstallEnabledCliResources(options: { h...|


---

# cliSettings.ts | TypeScript | 340L | 13 symbols | 3 imports | 20 comments
> Path: `src/utils/cliSettings.ts`
- @brief Persist the program configuration file for the CLI configuration-management commands.
- @details Stores `{"enabled": ["<cli>", ...], "apiKey": "<key>", "autoUpdate": true, "enabledTools": "*", "host": "127.0.0.1", "port": 3000}` at
`<home>/.config/<SETTINGS_PROGRAM_NAME>/config.json`. The settings directory
segment is the distribution program name `mcp-google-api` (DES-021):
program-owned, never a shared or generic directory such as `skills`.
Loading tolerates missing, unreadable, non-object, or malformed content by
returning normalized defaults; saving serializes with two-space
indentation plus a trailing newline, writes a sibling temporary file,
and replaces the target atomically.
- @satisfies DES-018, DES-021, DES-023, DES-024, DES-026, REQ-167, REQ-168, REQ-169

## Imports
```
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CONFIG_DEFAULTS, CONFIG_SECTION, type ConfigDocument } from "./configSchema.js";
```

## Definitions

- iface `export interface CliSettings extends ConfigDocument {}` (L55)
- @brief Program configuration shape loaded at bootstrap and persisted by the configuration commands.
- @details `enabled` lists canonical CLI names in persistence order; `apiKey`
is the Google Maps API key (DES-023) and defaults to the empty string;
`autoUpdate` gates the automatic update check (DES-024) and defaults to
true; `enabledTools` is the tool allowlist (`*` = full set, REQ-167);
`host` is the HTTP bind address (REQ-168); `port` is the HTTP port
(REQ-169). The configuration file is the only configuration source
(CTN-002, DES-015, REQ-083, REQ-142).
- @satisfies DES-018, DES-023, DES-024, DES-025, REQ-167, REQ-168, REQ-169, REQ-193
### fn `export function resolveCliSettingsPath(home?: string): string` (L66-69)
- @brief Resolve the user settings file path for a home root.
- @details Joins the effective home directory with
`.config/<SETTINGS_PROGRAM_NAME>/config.json` — the program-owned path
derived from the distribution name, never a shared directory (DES-021).
- @param home {string | undefined} Home-directory override; defaults to `os.homedir()`.
- @return {string} Absolute settings file path.
- @satisfies DES-018, DES-021

### fn `function normalizeEnabledTools(value: unknown): string` (L79-85)
- @brief Normalize an arbitrary parsed `enabledTools` value.
- @details Accepts only strings; trims surrounding whitespace; collapses an
empty result to the `"*"` full-set default so hand-edited files never
disable every tool by omission (DES-018, REQ-167). Pure; complexity O(n).
- @param value {unknown} Candidate JSON value.
- @return {string} Normalized allowlist string.

### fn `function normalizeHost(value: unknown): string` (L95-101)
- @brief Normalize an arbitrary parsed `host` value.
- @details Accepts only non-empty strings after trimming; any other value
(missing, empty, non-string) yields the loopback default (DES-018,
REQ-168). Pure; complexity O(n).
- @param value {unknown} Candidate JSON value.
- @return {string} Normalized bind hostname.

### fn `function normalizePort(value: unknown): number` (L111-116)
- @brief Normalize an arbitrary parsed `port` value.
- @details Accepts finite integers in 1..65535; any other value (missing,
fractional, out-of-range, non-number) yields the default port 3000
(DES-018, REQ-169). Pure; complexity O(1).
- @param value {unknown} Candidate JSON value.
- @return {number} Normalized HTTP port.

### fn `function defaultSettings(): CliSettings` (L124-133)
- @brief Build the normalized default configuration.
- @details Single source of the load-time defaults shared by every error and
miss path of `loadCliSettings` (DES-018). Complexity O(1); pure.
- @return {CliSettings} Default settings object.

### fn `export function readCliSettingsDocument(home?: string): { readonly ok: true; readonly document: Record<string, unknown>; readonly exists: boolean } | { readonly ok: false; readonly error: string }` (L148-173)
- @brief Read the persisted settings document without normalizing it.
- @details Returns the parsed JSON object so configuration mutations can
validate the whole document strictly before writing (REQ-204, REQ-206). A
missing file yields an empty object with `exists: false`; unreadable or
malformed content yields a diagnostic instead of silent defaults, so a
`--set`/`--unset` never rewrites a file it could not parse.
- @param home {string | undefined} Home-directory override.
- @return {{ ok: true; document: Record<string, unknown>; exists: boolean } | { ok: false; error: string }} Parsed document or diagnostic.
- @note Complexity O(file size).
- @see validateConfigDocument
- @satisfies DES-018, DES-025, REQ-206

### fn `export function bootstrapCliSettings(home?: string): string` (L186-192)
- @brief Initialize the settings file from schema defaults when it is missing.
- @details Creates the program-owned directory and writes the canonical
default document only when the file does not exist, so an existing user file
is never rewritten (REQ-199). Every configuration display and mutation
command calls this first.
- @param home {string | undefined} Home-directory override.
- @return {string} Absolute settings file path.
- @throws {Error} When the default document cannot be persisted.
- @satisfies DES-018, REQ-199

### fn `export function isUnsetApiKey(value: string | undefined | null): boolean` (L202-204)
- @brief Classify a candidate API key value as unset.
- @details True for undefined/null and empty or whitespace-only strings
(REQ-142). Pure; complexity O(1).
- @param value {string | undefined | null} Candidate key from the settings file or another injection source.
- @return {boolean} True when the value must be treated as no key.
- @satisfies REQ-142

### fn `function uniqueStrings(value: unknown): string[]` (L211-220)
- @brief Normalize an arbitrary parsed value into unique non-empty strings.
- @param value {unknown} Candidate JSON value.
- @return {string[]} Unique strings in first-seen order; empty for non-lists.

### fn `export function loadCliSettings(home?: string): CliSettings` (L234-252)
- @brief Load the program configuration with normalized defaults.
- @details Reads JSON from `resolveCliSettingsPath`; missing, unreadable,
malformed, or non-object content yields the normalized defaults. `apiKey`
is accepted only as a string, defaulting to the empty string
(DES-023); `autoUpdate` is accepted only as a boolean, defaulting to true
(DES-024); `enabledTools`, `host`, and `port` are normalized per their
dedicated helpers (REQ-167, REQ-168, REQ-169). Never throws.
- @param home {string | undefined} Home-directory override.
- @return {CliSettings} Normalized configuration object.
- @satisfies DES-018, DES-021, DES-023, DES-024, REQ-167, REQ-168, REQ-169

### fn `export function loadConfiguredApiKey(home?: string): string | undefined` (L264-267)
- @brief Load the user-configured API key from the persisted configuration.
- @details Reads `loadCliSettings().apiKey` and normalizes empty values to
undefined so callers receive only a usable key (DES-023, REQ-142).
Tolerates any malformed configuration content by delegation.
- @param home {string | undefined} Home-directory override.
- @return {string | undefined} Configured key; undefined when unset.
- @see isUnsetApiKey
- @satisfies DES-023, REQ-142

### fn `export function saveCliSettings(settings: CliSettings, home?: string): string` (L286-340)
- @brief Persist the program configuration to the configuration file atomically.
- @details Creates parent directories, serializes the schema fields in
declaration order with two-space indentation plus a trailing newline, writes a
sibling temporary file, flushes and fsyncs it, renames it over the target, and
fsyncs the containing directory so the replacement is durable (DES-026). The
mode of an existing target is preserved; a new file is created with `0600`
because it may hold the plaintext API key. A failed write leaves the previous
valid file untouched and removes the temporary file (REQ-206).
- @param settings {CliSettings} Settings object to persist.
- @param home {string | undefined} Home-directory override.
- @return {string} Written settings file path.
- @throws {Error} With descriptive message when directory creation, writing,
flushing, or replacement fails; the temporary file is best-effort removed.
- @satisfies DES-018, DES-021, DES-023, DES-024, DES-026, REQ-167, REQ-168, REQ-169, REQ-206
- @post The configuration file contains the serialized `settings` object.

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`CliSettings`|iface||55|export interface CliSettings extends ConfigDocument {}|
|`resolveCliSettingsPath`|fn||66-69|export function resolveCliSettingsPath(home?: string): st...|
|`normalizeEnabledTools`|fn||79-85|function normalizeEnabledTools(value: unknown): string|
|`normalizeHost`|fn||95-101|function normalizeHost(value: unknown): string|
|`normalizePort`|fn||111-116|function normalizePort(value: unknown): number|
|`defaultSettings`|fn||124-133|function defaultSettings(): CliSettings|
|`readCliSettingsDocument`|fn||148-173|export function readCliSettingsDocument(home?: string): {...|
|`bootstrapCliSettings`|fn||186-192|export function bootstrapCliSettings(home?: string): string|
|`isUnsetApiKey`|fn||202-204|export function isUnsetApiKey(value: string | undefined |...|
|`uniqueStrings`|fn||211-220|function uniqueStrings(value: unknown): string[]|
|`loadCliSettings`|fn||234-252|export function loadCliSettings(home?: string): CliSettings|
|`loadConfiguredApiKey`|fn||264-267|export function loadConfiguredApiKey(home?: string): stri...|
|`saveCliSettings`|fn||286-340|export function saveCliSettings(settings: CliSettings, ho...|


---

# cliShow.ts | TypeScript | 222L | 8 symbols | 3 imports | 11 comments
> Path: `src/utils/cliShow.ts`
- @brief Render the CLI Configuration and Installation Status report tables.
- @details Builds the human-readable `show` output: a CLI Configuration
table covering every supported CLI (enabled state, MCP configuration
path) and an Installation Status table listing the managed MCP server per
enabled CLI with OK / MISSING / STALE detection. Both tables render as
box-drawing grids (REQ-185, REQ-186).
- @satisfies REQ-117, REQ-118, REQ-119, REQ-185, REQ-186

## Imports
```
import { loadCliSettings, MCP_SERVER_NAME } from "./cliSettings.js";
import { CLI_TARGETS, readStoredServerRegistration, type CliTargetId, type McpServerRegistration } from "./cliTargets.js";
import {
```

## Definitions

### fn `function wrapCell(text: string, width: number): string[]` (L47-72)
- @brief Wrap one cell value into fixed-width lines on word boundaries.
- @details Collapses whitespace, splits overlong tokens into `width`-sized
chunks, and greedily packs words without exceeding `width`. Complexity
O(n) in the cell text length.
- @param text {string} Cell value to wrap.
- @param width {number} Maximum line width in characters; MUST be positive.
- @return {string[]} Rendered lines; `[""]` for an empty value.

### fn `export function renderAsciiTable(headers: string[], rows: string[][], maxWidth = MAX_CELL_WIDTH): string` (L89-112)
- @brief Render a box-drawing grid table with aligned and wrapped cells.
- @details Column widths are the longest cell capped by `maxWidth`; the
header row is framed by the rounded `╭─┬╮` top border and the double-line
`╞═╪═╡` header separator,
data rows are emitted as `│`-delimited lines without inter-row borders,
the table closes with the rounded `╰─┴╯` bottom border, and multi-line cells are
padded to the row height (REQ-185, REQ-186, REQ-242, REQ-243). Complexity
O(R * C * W) over rows, columns, and cell width.
- @param headers {string[]} Column header labels.
- @param rows {string[][]} Row cell values.
- @param maxWidth {number} Maximum column width in characters.
- @return {string} Rendered table text without trailing newline.
- @satisfies REQ-185, REQ-186, REQ-242, REQ-243

### fn `const borderLine = (left: string, middle: string, right: string, fill: string = "─"): string =>` (L94-105)

### fn `const renderRow = (cells: string[]): string[] =>` (L96-105)

### fn `function buildCliRows(home?: string): string[][]` (L124-134)
- @brief Build the CLI Configuration table rows.
- @details One row per supported CLI in alphabetical registry order
(antigravity, claude, codex, copilot, openclaw, opencode, pi; REQ-117):
enabled yes/no and `~/`-rooted MCP configuration path (REQ-240).
Complexity O(1) per supported CLI.
- @param home {string | undefined} Home-directory override.
- @return {string[][]} `(CLI, Enabled, MCP Config Path)` rows.
- @satisfies REQ-117, REQ-240

### fn `function buildInstallRows(home: string | undefined, expected: McpServerRegistration | undefined): string[][]` (L150-169)
- @brief Build the Installation Status table rows.
- @details Emits one `mcp-google-api` server row per enabled CLI with
OK / MISSING / STALE detection: the stored launcher is decoded from either
stored shape, compared with the resolved global launcher, and reported
`STALE` whenever it was read from a deprecated legacy position (REQ-237,
REQ-241); the stored command line is rendered in the `Launcher` column
with `~/`-rooted home references (REQ-118, REQ-240). Complexity O(C) over
the enabled CLI set.
- @param home {string | undefined} Home-directory override.
- @param expected {McpServerRegistration | undefined} Resolved global launcher; omitted when unresolvable.
- @return {string[][]} `(Name, CLI, Enabled, Installed, Launcher)` rows.
- @satisfies REQ-118, REQ-237, REQ-240, REQ-241

### fn `function resolveExpectedLauncher(options: { launcher?: McpServerRegistration; launcherResolutionDeps?: InstalledLauncherDeps; }): McpServerRegistration | undefined` (L181-190)
- @brief Resolve the launcher `show` compares stored bindings against.
- @details Returns the injected launcher unchanged, otherwise resolves the
global installation tolerantly: an unresolvable root yields undefined so
the table degrades to presence-only status instead of failing (REQ-237).
- @param options {object} `{ launcher?, launcherResolutionDeps? }`.
- @return {McpServerRegistration | undefined} Expected global launcher, when available.
- @note Complexity O(1) plus one child round-trip on the resolution path.
- @satisfies REQ-237

### fn `export function buildCliShowReport(options: { home?: string; launcher?: McpServerRegistration; launcherResolutionDeps?: InstalledLauncherDeps; }): string` (L204-220)
- @brief Build the complete `show` report text.
- @details Renders the CLI Configuration table (always, REQ-119) and the
Installation Status table (empty when no CLI is enabled), in this order,
separated by a blank line. The Installation Status table carries the
`Launcher` column and marks a stored binding `STALE` when it differs from
the resolved global launcher (REQ-118, REQ-237). Pure; no filesystem
writes.
- @param options {object} `{ home?, launcher?, launcherResolutionDeps? }`.
- @return {string} Report text with two titled tables.
- @satisfies REQ-117, REQ-118, REQ-119, REQ-237

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`wrapCell`|fn||47-72|function wrapCell(text: string, width: number): string[]|
|`renderAsciiTable`|fn||89-112|export function renderAsciiTable(headers: string[], rows:...|
|`borderLine`|fn||94-105|const borderLine = (left: string, middle: string, right: ...|
|`renderRow`|fn||96-105|const renderRow = (cells: string[]): string[] =>|
|`buildCliRows`|fn||124-134|function buildCliRows(home?: string): string[][]|
|`buildInstallRows`|fn||150-169|function buildInstallRows(home: string | undefined, expec...|
|`resolveExpectedLauncher`|fn||181-190|function resolveExpectedLauncher(options: { launcher?: Mc...|
|`buildCliShowReport`|fn||204-220|export function buildCliShowReport(options: { home?: stri...|


---

# cliTargets.ts | TypeScript | 906L | 40 symbols | 2 imports | 55 comments
> Path: `src/utils/cliTargets.ts`
- @brief Provide per-CLI MCP-configuration adapters.
- @details Defines one adapter for each supported CLI agent
(`antigravity`, `claude`, `codex`, `copilot`, `openclaw`, `opencode`,
`pi`) resolving the MCP configuration file from an injectable home root.
Registry iteration order is alphabetical, driving every printed CLI list
(REQ-110, REQ-117). MCP registration applies read-modify-write: JSON
targets merge the managed entry inside the target's MCP map (the key path
`jsonMcpMapKeys`: `mcpServers` by default, `mcp.servers` for opencode,
REQ-112) preserving every unrelated key; the TOML target (codex) appends
or removes the `[mcp_servers.<name>]` table without touching other
tables. The opencode adapter stores the OpenCode V2 local entry
`{ "type": "local", "command": [<command>, ...<args>] }` (REQ-114) and
removes the deprecated `mcp.<name>` entry written by earlier versions
surgically (REQ-232, REQ-115).
- @satisfies DES-017, DES-019, REQ-110, REQ-112, REQ-114

## Imports
```
import {
import { join } from "node:path";
```

## Definitions

- type `export type CliTargetId =` (L34)
- @brief Canonical identifiers of the supported CLI agents.
- @details Registry order is alphabetical: antigravity, claude, codex,
copilot, openclaw, opencode, pi (REQ-110, REQ-117).
### iface `export interface McpServerRegistration` (L50-54)
- @brief Canonical MCP-server registration entry shared by every supported CLI agent.
- @details In-memory stdio launcher shape `{ command, args }` produced by the
launcher resolver and consumed by the `show` comparison. Each JSON target
serializes it into its own stored shape (`serializeRegistrationEntry`,
REQ-114).

### iface `export interface LocalCommandArrayMcpEntry` (L62-65)
- @brief OpenCode V2 local MCP entry stored under `mcp.servers.<name>`.
- @details `command` holds the executable followed by every argument; the
OpenCode V2 schema accepts no other required key and rejects unknown keys
(REQ-114).

- type `export type StoredMcpServerEntry = McpServerRegistration | LocalCommandArrayMcpEntry;` (L68)
- @brief JSON value of one managed server entry in either supported stored shape.
- type `export type JsonEntryShape = "commandArgs" | "localCommandArray";` (L76)
- @brief Stored JSON shape of one managed server entry.
- @details `commandArgs` stores the canonical `{ command, args }` object;
`localCommandArray` stores the OpenCode V2 local shape
`{ "type": "local", "command": [<command>, ...<args>] }` (REQ-114).
- type `export type LauncherPathStyle = "homeReference" | "absolute";` (L84)
- @brief Path form of the registered launcher executable and script.
- @details `homeReference` renders every home-rooted path as `~/...`
(REQ-238, REQ-239); `absolute` keeps every path absolute because the
client passes command elements verbatim (LIM-010, REQ-238).
- type `export type CliConfigFormat = "json" | "toml";` (L92)
- @brief Configuration format of one CLI's MCP configuration file.
- @details `json` targets expose an MCP object map at the adapter key path
(`mcpServers` by default; `mcp.servers` for opencode, REQ-112); `toml`
targets expose `mcp_servers` tables (codex `config.toml`).
### iface `export interface CliTarget` (L99-128)
- @brief Adapter describing one supported CLI installation target.
- @details Pure path/format descriptor; all operations are module functions
parameterized by the adapter so each CLI stays data-driven.

### fn `function homeRoot(home?: string): string` (L131-133)
- @brief Resolve the effective home root.

### fn `export function resolveCliTarget(name: string): CliTarget | undefined` (L222-224)
- @brief Resolve a CLI adapter by user-supplied name.
- @details Trims surrounding whitespace and lowercases before the registry
lookup, matching `antigravity`, `claude`, `codex`, `copilot`, `openclaw`,
`opencode`, `pi` case-insensitively (REQ-110).
- @param name {string} CLI name from the command line.
- @return {CliTarget | undefined} Matching adapter; undefined when unsupported.
- @satisfies REQ-110

### fn `export function supportedCliNames(): string` (L231-233)
- @brief Comma-separated list of supported CLI names for diagnostics.
- @return {string} Alphabetically ordered `antigravity, claude, codex, copilot, openclaw, opencode, pi` (REQ-110).
- @satisfies REQ-110

### fn `function readJsonConfig(configPath: string): Record<string, unknown>` (L243-250)
- @brief Read and parse a JSON MCP configuration file.
- @details Missing files yield `{}`; malformed JSON throws so the caller can
fail that CLI without ever overwriting the user's file.
- @param configPath {string} Target configuration file path.
- @return {Record<string, unknown>} Parsed JSON object.
- @throws {Error} When the file exists but is not valid JSON.

### fn `function writeJsonConfig(configPath: string, value: Record<string, unknown>): void` (L262-267)
- @brief Serialize and atomically write a JSON object to a file.
- @details Two-space indentation, trailing newline, sibling `.tmp` write
followed by rename; parent directories are created on demand.
- @param configPath {string} Target file path.
- @param value {Record<string, unknown>} Object to serialize.
- @return {void}
- @throws {Error} When serialization, writing, or renaming fails.
- @satisfies DES-019

### fn `function jsonMcpMapKeys(target: CliTarget): readonly string[]` (L281-283)
- @brief Resolve the JSON key path holding the MCP-server map of a `json` target.
- @param target {CliTarget} CLI adapter.
- @return {readonly string[]} Key path from the configuration root; `["mcpServers"]` by default.
- @note Complexity O(1). Pure; no side effects.

### fn `function readJsonObjectPath(config: Record<string, unknown>, mapKeys: readonly string[]): Record<string, unknown> | undefined` (L295-307)
- @brief Read the object stored at a JSON key path.
- @details Walks the path through plain objects only and returns undefined as
soon as a level is missing, null, an array, or not an object, so a
hand-edited file degrades to "absent" instead of throwing.
- @param config {Record<string, unknown>} Parsed configuration object.
- @param mapKeys {readonly string[]} Key path from the configuration root.
- @return {Record<string, unknown> | undefined} Object at the path; undefined when absent or malformed.
- @note Complexity O(path length). Pure; no side effects.

### fn `function findJsonMap(config: Record<string, unknown>, mapKeys: readonly string[], configPath: string): Record<string, unknown> | undefined` (L321-335)
- @brief Locate the MCP-server map of a JSON configuration for reading or removal.
- @details Returns undefined when a path level is absent; throws naming the
offending key when a present level is null or not a plain object, so a
malformed file is never overwritten.
- @param config {Record<string, unknown>} Parsed configuration object.
- @param mapKeys {readonly string[]} Key path from the configuration root.
- @param configPath {string} Target configuration file path, used in diagnostics.
- @return {Record<string, unknown> | undefined} Existing map object; undefined when absent.
- @throws {Error} When a present path level is not a plain object.
- @note Complexity O(path length). Pure; no side effects.

### fn `function ensureJsonMap(config: Record<string, unknown>, mapKeys: readonly string[], configPath: string): Record<string, unknown>` (L349-365)
- @brief Locate or create the MCP-server map of a JSON configuration for an upsert.
- @details Every missing level is created as an empty object in place; a
present level that is not a plain object throws naming the offending key,
so a malformed file is never overwritten.
- @param config {Record<string, unknown>} Parsed configuration object; mutated in place.
- @param mapKeys {readonly string[]} Key path from the configuration root.
- @param configPath {string} Target configuration file path, used in diagnostics.
- @return {Record<string, unknown>} Existing or newly created map object.
- @throws {Error} When a present path level is not a plain object.
- @note Complexity O(path length). Side effects: creates missing path levels inside `config`.

### fn `function isLegacyCommandArgsEntry(value: unknown): value is Record<string, unknown>` (L378-384)
- @brief Detect the legacy `{ command, args }` entry written by versions <= 0.28.0.
- @details Matches a plain object carrying a string `command`, an `args`
array, and no `type` key: exactly the shape earlier releases wrote at the
deprecated opencode `mcp` position. Any other content at that key is left
untouched (REQ-232).
- @param value {unknown} Stored JSON value of the managed server key.
- @return {boolean} True when the value matches the legacy shape.
- @note Complexity O(1). Pure; no side effects.
- @satisfies REQ-232

### fn `function asStringArray(value: unknown): string[] | undefined` (L392-395)
- @brief Accept an array holding strings only.
- @param value {unknown} Candidate array.
- @return {string[] | undefined} The array when every element is a string; undefined otherwise.
- @note Complexity O(n). Pure; no side effects.

### fn `function serializeRegistrationEntry(target: CliTarget, entry: McpServerRegistration): StoredMcpServerEntry` (L410-415)
- @brief Serialize one canonical registration entry into the stored JSON shape of a target.
- @details `commandArgs` targets store the entry verbatim. The OpenCode
`localCommandArray` target stores `{ "type": "local", "command": [<command>, ...<args>] }`
and nothing else, because the OpenCode V2 schema rejects additional keys;
`env` is never serialized because managed registrations carry none
(REQ-114).
- @param target {CliTarget} CLI adapter.
- @param entry {McpServerRegistration} Canonical `{ command, args }` registration entry.
- @return {StoredMcpServerEntry} JSON value to store under the managed server key.
- @note Complexity O(arguments). Pure; no side effects.
- @satisfies REQ-114

### fn `function decodeRegistrationEntry(target: CliTarget, value: unknown): McpServerRegistration | undefined` (L431-451)
- @brief Decode one stored JSON entry into the canonical `{ command, args }` shape.
- @details `commandArgs` targets return the stored value unchanged. The
OpenCode `localCommandArray` target accepts both stored shapes: the V2
entry (`"type": "local"` plus a non-empty `command` string array) splits
into `command` and `args`, and the legacy object (`command` string plus
optional `args` string array) passes through; anything else yields
undefined (REQ-237, REQ-241).
- @param target {CliTarget} CLI adapter.
- @param value {unknown} Stored JSON value of the managed server key.
- @return {McpServerRegistration | undefined} Canonical registration entry; undefined when absent or unrecognized.
- @note Complexity O(arguments). Pure; no side effects.
- @satisfies REQ-237, REQ-241

### fn `export function writeJsonMcpServerEntry(configPath: string, serverName: string, entry: StoredMcpServerEntry, mapKeys: readonly string[] = DEFAULT_JSON_MCP_MAP_KEYS, legacyMapKeys?: readonly string[]): void` (L470-487)
- @brief Register an MCP-server entry in a JSON MCP-map configuration.
- @details Read-modify-write: parses the file (missing files start as `{}`),
upserts the entry at `<mapKeys>.<serverName>` (default `mcpServers`;
`mcp.servers` for opencode, REQ-112) leaving every unrelated key untouched,
removes the managed entry from the deprecated `legacyMapKeys` position when
it matches the legacy shape written by earlier versions (REQ-232), and
replaces the file atomically in one write.
- @param configPath {string} JSON configuration file path.
- @param serverName {string} Server key inside the MCP map.
- @param entry {StoredMcpServerEntry} Stored registration value to upsert.
- @param mapKeys {readonly string[]} JSON key path to the MCP map; defaults to `["mcpServers"]`.
- @param legacyMapKeys {readonly string[] | undefined} JSON key path of the deprecated MCP map to clean.
- @return {void}
- @throws {Error} When the existing file is malformed or the write fails.
- @satisfies DES-019, REQ-112, REQ-232

### fn `export function removeJsonMcpServerEntry(configPath: string, serverName: string, mapKeys: readonly string[] = DEFAULT_JSON_MCP_MAP_KEYS, legacyMapKeys?: readonly string[]): boolean` (L504-527)
- @brief Remove an MCP-server entry from a JSON MCP-map configuration.
- @details Deletes `<mapKeys>.<serverName>` (default `mcpServers`;
`mcp.servers` for opencode, REQ-112) and the same key at the deprecated
`legacyMapKeys` position (`mcp` for opencode, REQ-115) when present, then
rewrites the file atomically once; an empty map object is kept to minimize
disruption. Missing files and absent entries are a successful no-op.
- @param configPath {string} JSON configuration file path.
- @param serverName {string} Server key inside the MCP map.
- @param mapKeys {readonly string[]} JSON key path to the MCP map; defaults to `["mcpServers"]`.
- @param legacyMapKeys {readonly string[] | undefined} JSON key path of the deprecated MCP map to clean.
- @return {boolean} True when an entry was removed; false when absent.
- @throws {Error} When the existing file is malformed or the write fails.
- @satisfies DES-019, REQ-115

### fn `export function readJsonMcpServerEntry(configPath: string, serverName: string, mapKeys: readonly string[] = DEFAULT_JSON_MCP_MAP_KEYS): StoredMcpServerEntry | undefined` (L538-549)
- @brief Read one MCP-server entry from a JSON MCP-map configuration.
- @details Tolerant presence read: a missing file, malformed JSON, or a
non-object map level yields undefined instead of throwing.
- @param configPath {string} JSON configuration file path.
- @param serverName {string} Server key inside the MCP map.
- @param mapKeys {readonly string[]} JSON key path to the MCP map; defaults to `["mcpServers"]`.
- @return {StoredMcpServerEntry | undefined} Stored value when present; undefined otherwise.

### fn `function tomlString(value: string): string` (L557-559)
- @brief Escape a value as a TOML basic string.
- @details Escapes backslash and double-quote characters.
- @param value {string} Raw string value.
- @return {string} Quoted TOML basic string.

### fn `function tomlSectionHeader(serverName: string): string` (L566-568)
- @brief Header line of one managed server's TOML table.
- @param serverName {string} Server key inside `mcp_servers`.
- @return {string} Exact `[mcp_servers.<serverName>]` header line.

### fn `function removeTomlSection(content: string, serverName: string): string` (L579-604)
- @brief Remove one managed server's TOML table from raw content.
- @details Deletes the `[mcp_servers.<name>]` header line plus its body up to
the next top-level `[` table header or EOF, collapsing the resulting
duplicate blank separators. Other tables are preserved byte-for-byte.
- @param content {string} Raw TOML document content.
- @param serverName {string} Server key inside `mcp_servers`.
- @return {string} Content with the managed table removed.

### fn `function hasTomlSection(content: string, serverName: string): boolean` (L612-614)
- @brief Detect one managed server's TOML table in raw content.
- @param content {string} Raw TOML document content.
- @param serverName {string} Server key inside `mcp_servers`.
- @return {boolean} True when the `[mcp_servers.<name>]` header line exists.

### fn `function registrationToTomlLines(entry: McpServerRegistration): string[]` (L621-631)
- @brief Serialize a registration entry as TOML table lines.
- @param entry {McpServerRegistration} Registration entry.
- @return {string[]} `command`, optional `args`, and optional `env` lines.

### fn `export function writeTomlMcpServerSection(configPath: string, serverName: string, entry: McpServerRegistration): void` (L645-658)
- @brief Register an MCP-server table in a TOML configuration file.
- @details Reads the file (missing files start empty), removes any existing
managed table, then appends the fresh `[mcp_servers.<name>]` table. Other
tables are preserved; the write is atomic via sibling `.tmp` + rename.
- @param configPath {string} TOML configuration file path.
- @param serverName {string} Server key inside `mcp_servers`.
- @param entry {McpServerRegistration} Registration entry to write.
- @return {void}
- @throws {Error} When reading or writing fails.
- @satisfies DES-019, REQ-112

### fn `export function removeTomlMcpServerSection(configPath: string, serverName: string): boolean` (L670-679)
- @brief Remove an MCP-server table from a TOML configuration file.
- @details Missing files and absent tables are successful no-ops; otherwise
the managed table is removed and the file is rewritten atomically.
- @param configPath {string} TOML configuration file path.
- @param serverName {string} Server key inside `mcp_servers`.
- @return {boolean} True when a table was removed; false when absent.
- @throws {Error} When reading or writing fails.
- @satisfies DES-019, REQ-115

### fn `export function hasTomlMcpServerSection(configPath: string, serverName: string): boolean` (L687-690)
- @brief Detect one managed server's TOML table in a configuration file.
- @param configPath {string} TOML configuration file path.
- @param serverName {string} Server key inside `mcp_servers`.
- @return {boolean} True when the managed table header exists.

### fn `function unescapeTomlString(value: string): string` (L699-701)
- @brief Decode one TOML basic-string token produced by `tomlString`.
- @details Reverses the `\\` and `\"` escapes emitted by the writer only.
- @param value {string} Escaped token body without surrounding quotes.
- @return {string} Decoded text.
- @note Complexity O(n). Pure; no side effects.

### fn `function parseTomlStringArray(raw: string): string[]` (L711-720)
- @brief Parse the body of one TOML string-array literal.
- @details Extracts every quoted item in order; malformed items are skipped so
a hand-edited table degrades to fewer arguments instead of throwing.
- @param raw {string} Text between `[` and `]` of an `args` line.
- @return {string[]} Decoded array items in file order.
- @note Complexity O(n). Pure; no side effects.

### fn `function readTomlSection(content: string, serverName: string): McpServerRegistration | undefined` (L733-757)
- @brief Read one managed server table from raw TOML content.
- @details Locates the `[mcp_servers.<name>]` header, then reads only the
`command` and `args` lines emitted by `registrationToTomlLines` up to the
next table header. `env` is ignored because managed registrations never
carry one (REQ-114).
- @param content {string} Raw TOML document content.
- @param serverName {string} Server key inside `mcp_servers`.
- @return {McpServerRegistration | undefined} Parsed entry; undefined when absent or commandless.
- @note Complexity O(n). Pure; no side effects.

### iface `export interface StoredServerRegistration` (L767-770)
- @brief Managed server entry of one CLI target as stored on disk.
- @details `entry` is the decoded canonical `{ command, args }` shape shared
by the `show` comparison and the Launcher column (REQ-237, REQ-241).
`legacy` marks an entry read from a deprecated position that its client
rejects; `show` always reports such an entry `STALE` (REQ-237).
- @satisfies REQ-237

### fn `export function readStoredServerRegistration(target: CliTarget, serverName: string, home?: string): StoredServerRegistration | undefined` (L787-817)
- @brief Read the managed server entry of one CLI target in either config format.
- @details JSON targets read `<mapKeys>.<serverName>` first and fall back to
the deprecated `legacyMapKeys` position (flagged `legacy`) when the primary
position holds no entry; both stored shapes decode into the canonical
`{ command, args }` entry (REQ-237, REQ-241). TOML targets parse the
managed table through `readTomlSection`. Missing files and unparseable
content yield undefined so `show` reports MISSING instead of failing.
- @param target {CliTarget} CLI adapter.
- @param serverName {string} Managed server key.
- @param home {string | undefined} Home-directory override.
- @return {StoredServerRegistration | undefined} Stored registration entry, when present.
- @note Complexity O(file size). Read-only.
- @satisfies REQ-237, REQ-241

### fn `export function readServerRegistration(target: CliTarget, serverName: string, home?: string): McpServerRegistration | undefined` (L830-836)
- @brief Read the canonical managed server entry of one CLI target in either config format.
- @details Convenience view of `readStoredServerRegistration` returning only
the decoded `{ command, args }` entry.
- @param target {CliTarget} CLI adapter.
- @param serverName {string} Managed server key.
- @param home {string | undefined} Home-directory override.
- @return {McpServerRegistration | undefined} Decoded registration entry, when present.
- @note Complexity O(file size). Read-only.
- @satisfies REQ-237, REQ-241

### fn `export function isServerRegistered(target: CliTarget, serverName: string, home?: string): boolean` (L848-860)
- @brief Detect whether a CLI has the managed server entry registered.
- @details True when the entry/table is present at the primary position or,
for opencode, at the deprecated `mcp.<name>` position (REQ-237).
- @param target {CliTarget} CLI adapter.
- @param serverName {string} Managed server key.
- @param home {string | undefined} Home-directory override.
- @return {boolean} True when the entry/table is present and parseable.
- @satisfies REQ-237

### fn `export function applyServerRegistration(target: CliTarget, serverName: string, entry: McpServerRegistration | undefined, home?: string): void` (L880-906)
- @brief Write or remove the managed server entry for one CLI target.
- @details TOML targets append or remove the managed table. JSON targets
upsert the entry serialized into the target's stored shape at the adapter
key path (`mcp.servers` with the OpenCode V2 local entry for opencode,
REQ-112, REQ-114), which also removes a matching legacy entry from the
deprecated position (REQ-232); removal deletes both positions (REQ-115).
- @param target {CliTarget} CLI adapter.
- @param serverName {string} Managed server key.
- @param entry {McpServerRegistration | undefined} Entry to register;
undefined removes the entry.
- @param home {string | undefined} Home-directory override.
- @return {void}
- @throws {Error} When the configuration read-modify-write fails.
- @satisfies DES-019, REQ-112, REQ-114, REQ-115, REQ-232
- @pre A `localCommandArray` target MUST receive absolute paths: OpenCode V2
passes command elements verbatim and never expands `~/` (LIM-010, REQ-238).

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`CliTargetId`|type||34||
|`McpServerRegistration`|iface||50-54|export interface McpServerRegistration|
|`LocalCommandArrayMcpEntry`|iface||62-65|export interface LocalCommandArrayMcpEntry|
|`StoredMcpServerEntry`|type||68||
|`JsonEntryShape`|type||76||
|`LauncherPathStyle`|type||84||
|`CliConfigFormat`|type||92||
|`CliTarget`|iface||99-128|export interface CliTarget|
|`homeRoot`|fn||131-133|function homeRoot(home?: string): string|
|`resolveCliTarget`|fn||222-224|export function resolveCliTarget(name: string): CliTarget...|
|`supportedCliNames`|fn||231-233|export function supportedCliNames(): string|
|`readJsonConfig`|fn||243-250|function readJsonConfig(configPath: string): Record<strin...|
|`writeJsonConfig`|fn||262-267|function writeJsonConfig(configPath: string, value: Recor...|
|`jsonMcpMapKeys`|fn||281-283|function jsonMcpMapKeys(target: CliTarget): readonly stri...|
|`readJsonObjectPath`|fn||295-307|function readJsonObjectPath(config: Record<string, unknow...|
|`findJsonMap`|fn||321-335|function findJsonMap(config: Record<string, unknown>, map...|
|`ensureJsonMap`|fn||349-365|function ensureJsonMap(config: Record<string, unknown>, m...|
|`isLegacyCommandArgsEntry`|fn||378-384|function isLegacyCommandArgsEntry(value: unknown): value ...|
|`asStringArray`|fn||392-395|function asStringArray(value: unknown): string[] | undefined|
|`serializeRegistrationEntry`|fn||410-415|function serializeRegistrationEntry(target: CliTarget, en...|
|`decodeRegistrationEntry`|fn||431-451|function decodeRegistrationEntry(target: CliTarget, value...|
|`writeJsonMcpServerEntry`|fn||470-487|export function writeJsonMcpServerEntry(configPath: strin...|
|`removeJsonMcpServerEntry`|fn||504-527|export function removeJsonMcpServerEntry(configPath: stri...|
|`readJsonMcpServerEntry`|fn||538-549|export function readJsonMcpServerEntry(configPath: string...|
|`tomlString`|fn||557-559|function tomlString(value: string): string|
|`tomlSectionHeader`|fn||566-568|function tomlSectionHeader(serverName: string): string|
|`removeTomlSection`|fn||579-604|function removeTomlSection(content: string, serverName: s...|
|`hasTomlSection`|fn||612-614|function hasTomlSection(content: string, serverName: stri...|
|`registrationToTomlLines`|fn||621-631|function registrationToTomlLines(entry: McpServerRegistra...|
|`writeTomlMcpServerSection`|fn||645-658|export function writeTomlMcpServerSection(configPath: str...|
|`removeTomlMcpServerSection`|fn||670-679|export function removeTomlMcpServerSection(configPath: st...|
|`hasTomlMcpServerSection`|fn||687-690|export function hasTomlMcpServerSection(configPath: strin...|
|`unescapeTomlString`|fn||699-701|function unescapeTomlString(value: string): string|
|`parseTomlStringArray`|fn||711-720|function parseTomlStringArray(raw: string): string[]|
|`readTomlSection`|fn||733-757|function readTomlSection(content: string, serverName: str...|
|`StoredServerRegistration`|iface||767-770|export interface StoredServerRegistration|
|`readStoredServerRegistration`|fn||787-817|export function readStoredServerRegistration(target: CliT...|
|`readServerRegistration`|fn||830-836|export function readServerRegistration(target: CliTarget,...|
|`isServerRegistered`|fn||848-860|export function isServerRegistered(target: CliTarget, ser...|
|`applyServerRegistration`|fn||880-906|export function applyServerRegistration(target: CliTarget...|


---

# clientSnippets.ts | TypeScript | 105L | 6 symbols | 0 imports | 9 comments
> Path: `src/utils/clientSnippets.ts`

## Definitions

- type `export type SnippetClient = "generic" | "claude" | "cursor" | "pi";` (L2)
- @brief Supported MCP client targets; selects the documented target file.
- type `export type SnippetTransport = "stdio" | "http";` (L5)
- @brief Supported MCP transports for the generated registration entry.
- type `export type SnippetLauncher = "npx" | "node" | "bin";` (L8)
- @brief stdio launcher strategy: `npx` one-shot, `node` with a script path, or the installed `bin`.
### iface `export interface SnippetOptions` (L15-23)
- @brief Options controlling snippet rendering.
- @details All fields optional; defaults: client `generic`, transport `stdio`,
launcher `npx`, serverName `mcp-google-api`, HTTP host `127.0.0.1`, port 3000.

### iface `export interface SnippetResult` (L31-34)
- @brief Rendered snippet plus stderr guidance notes.
- @details `json` is a complete pretty-printed `mcpServers` registration
object (parses with `JSON.parse`); `notes` are human guidance lines the CLI
prints on stderr so stdout stays pure JSON (PRJ-008).

### fn `export function renderClientSnippet(options: SnippetOptions = {}): SnippetResult` (L70-105)
- @brief Renders a valid MCP-client registration snippet without writing files.
- @details stdio transport: launcher `npx` -> `npx -y mcp-google-api start
--stdio`; `bin` -> installed `mcp-google-api start --stdio`; `node` ->
`node <commandPath> start --stdio` and throws when `commandPath` is
missing. HTTP transport: emits `{ url: "http://<host>:<port>/mcp" }`.
Entries embed no API key and no environment payload (REQ-093): the
registered server loads its key at startup from the persisted `api-key`
setting (REQ-142), and the stderr notes say so. Pure: no filesystem or
network access; output is JSON.stringify'd with 2-space indent.
Complexity O(1).
- @param options {SnippetOptions} Rendering options; defaults apply when omitted.
- @return {SnippetResult} Pretty-printed JSON snippet plus stderr notes.
- @throws {Error} When launcher is `node` and `commandPath` is missing.
- @satisfies PRJ-010, REQ-092, REQ-093

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`SnippetClient`|type||2||
|`SnippetTransport`|type||5||
|`SnippetLauncher`|type||8||
|`SnippetOptions`|iface||15-23|export interface SnippetOptions|
|`SnippetResult`|iface||31-34|export interface SnippetResult|
|`renderClientSnippet`|fn||70-105|export function renderClientSnippet(options: SnippetOptio...|


---

# configCli.ts | TypeScript | 489L | 20 symbols | 7 imports | 22 comments
> Path: `src/utils/configCli.ts`
- @brief Command handlers and argument parsing of the configuration interface.
- @details Implements the pre-yargs command surface `--print [Path]`,
`--info [Path]`, `--print-raw`, `--get Path`, `--set Path Value`, and
`--unset Path` (PRJ-023, REQ-200-REQ-208). Every handler bootstraps the
settings file from schema defaults (REQ-199), resolves the canonical path
against the canonical schema (REQ-194), renders through the shared tree and
table renderers (REQ-209, REQ-217), writes valid output to stdout, English
diagnostics to stderr, and returns exit code 0 or 1 (REQ-208, REQ-219).
- @note No business logic of the MCP server, Google API clients, or existing
settings subcommands is changed; they keep writing through the same settings
module (REQ-223).
- @satisfies DES-025, DES-028, PRJ-023, REQ-199, REQ-200, REQ-208

## Imports
```
import { readFileSync } from "node:fs";
import serverConfigs from "../config.js";
import {
import { renderConfigTree } from "./configRenderer.js";
import { buildConfigInfoView, buildConfigPrintView } from "./configView.js";
import {
import { supportedCliNames } from "./cliTargets.js";
```

## Definitions

- type `export type ConfigAction = "--print" | "--info" | "--print-raw" | "--get" | "--set" | "--unset";` (L44)
- @brief Configuration interface action selected by the first argument.
- @details Exactly the six supported flags; no alternate mutation flag is
accepted (PRJ-023).
- @satisfies PRJ-023
### iface `export interface ConfigCommandInvocation` (L59-63)
- @brief Parsed configuration interface invocation.
- @details `path` is present for `--print`, `--info`, `--get`, `--set`, and
`--unset` (optional for the first two); `value` only for `--set`.
- @satisfies PRJ-023

- type `export type ConfigCommandParse =` (L71)
- @brief Result of detecting a configuration interface invocation in argv.
- @details `matched: false` means the argv belongs to yargs; `matched: true`
with `ok: false` carries an English usage diagnostic (REQ-208).
- @satisfies REQ-208
### iface `export interface ConfigOutputStream` (L82-84)
- @brief Configurable output sink accepting text or raw bytes.
- @details `--print-raw` writes the settings file bytes through this sink so the
raw JSON file content is preserved unchanged (REQ-202).
- @satisfies REQ-202

### iface `export interface ConfigCommandStreams` (L91-94)
- @brief Injectable stdout/stderr sinks of the configuration interface.
- @details Defaults to the process streams; tests inject capturing sinks.
- @satisfies REQ-208

### iface `export interface ConfigCommandOptions` (L102-105)
- @brief Options shared by every configuration interface handler.
- @details `home` scopes the settings file to an alternative home root; `streams`
injects the output sinks.
- @satisfies REQ-199

### fn `export function createConfigSchemaContext(): ConfigSchemaContext` (L139-147)
- @brief Builds the schema validation context from the live registries.
- @details Supported CLI names come from the CLI adapter registry (REQ-110,
REQ-221); tool names come from the registered MCP tool registry (PRJ-001,
REQ-222).
- @return {ConfigSchemaContext} Registry inputs for constraint validation.
- @note Complexity O(n) in registry size.
- @satisfies REQ-221, REQ-222

### fn `export function parseConfigCommand(args: readonly string[]): ConfigCommandParse` (L159-194)
- @brief Detects and parses a configuration interface invocation.
- @details Requires the action flag to be the first argument and validates the
exact argument count of each action, so no implicit mutation flag or partial
success is accepted (REQ-208).
- @param args {readonly string[]} Post-entry argument vector (argv slice 2).
- @return {ConfigCommandParse} Not-matched marker, invocation, or usage diagnostic.
- @note Complexity O(n) in argument count. Pure.
- @satisfies PRJ-023, REQ-208

- fn `const reject = (error: string): ConfigCommandParse => ({ matched: true, ok: false, error });` (L165)
### fn `function resolveStreams(options: ConfigCommandOptions): ConfigCommandStreams` (L202-204)
- @brief Resolves the effective output sinks of one handler call.
- @param options {ConfigCommandOptions} Handler options.
- @return {ConfigCommandStreams} Injected or process streams.
- @note Complexity O(1). Pure.

### fn `function reportConfigFailure(streams: ConfigCommandStreams, action: ConfigAction, message: string): number` (L217-220)
- @brief Reports one configuration command failure on stderr.
- @details Diagnostics always go to stderr and the handler returns exit code 1
without stdout output (REQ-208).
- @param streams {ConfigCommandStreams} Output sinks.
- @param action {ConfigAction} Failing action flag.
- @param message {string} English diagnostic.
- @return {number} Exit code 1.
- @note Complexity O(n) in message length.
- @satisfies REQ-208, REQ-219

### fn `function loadConfigurationForRead(home?: string): { readonly ok: true; readonly settings: ConfigDocument } | { readonly ok: false; readonly error: string }` (L231-240)
- @brief Loads the current configuration after bootstrapping the settings file.
- @details Tolerant load used by the read-only commands so a hand-edited file
still renders with schema defaults for invalid fields (DES-018); mutation
commands validate the document strictly instead (REQ-206).
- @param home {string | undefined} Home-directory override.
- @return {{ ok: true; settings: ConfigDocument } | { ok: false; error: string }} Settings or diagnostic.
- @satisfies REQ-199, DES-018

### fn `function loadConfigurationForWrite(home: string | undefined, context: ConfigSchemaContext): { readonly ok: true; readonly settings: ConfigDocument } | { readonly ok: false; readonly error: string }` (L252-270)
- @brief Loads and strictly validates the document targeted by a mutation.
- @details Bootstraps the file, parses it without normalizing, and validates the
whole document against the schema so an invalid file is reported instead of
silently rewritten (REQ-206).
- @param home {string | undefined} Home-directory override.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {{ ok: true; settings: ConfigDocument } | { ok: false; error: string }} Validated settings or diagnostic.
- @satisfies REQ-199, REQ-206

### fn `export function runConfigPrintCommand(options: ConfigCommandOptions & { info: boolean; path?: string }` (L285-286)
- @brief Renders `--print` or `--info` output for the whole tree or one path.
- @details Both modes share `buildConfigPrintView`/`buildConfigInfoView` and the
single renderer, so topology is identical and only headings/details differ
(REQ-200, REQ-201, REQ-209). Output lines are written to stdout with a
trailing newline; failures produce a stderr diagnostic and exit 1 (REQ-208).
- @param options {ConfigCommandOptions & { info: boolean; path?: string }} Mode and optional path.
- @return {number} Exit code 0 on success, 1 on failure.
- @see buildConfigPrintView
- @see buildConfigInfoView
- @see renderConfigTree
- @satisfies REQ-200, REQ-201, REQ-209, REQ-212

### fn `export function runConfigPrintRawCommand(options: ConfigCommandOptions = {}): number` (L320-336)
- @brief Writes the raw settings file bytes to stdout unchanged.
- @details Byte-preserving debug output: no tree formatting, no re-serialization,
no heading, and no trailing text (REQ-202). The file is bootstrapped from
defaults first so the command always has a document to print (REQ-199).
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Exit code 0 on success, 1 on failure.
- @satisfies REQ-199, REQ-202

### fn `export function runConfigGetCommand(path: string, options: ConfigCommandOptions = {}): number` (L348-364)
- @brief Emits one addressed configuration value as bare JSON.
- @details No labels, tree decoration, prompts, or confirmations, so the output
pipes into JSON tooling directly (REQ-203). Section targets yield a JSON
object, parameter targets their typed value, and index targets one element.
- @param path {string} Canonical path argument.
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Exit code 0 on success, 1 on failure.
- @satisfies REQ-194, REQ-203, REQ-208

### fn `export function runConfigSetCommand(path: string, rawValue: string, options: ConfigCommandOptions = {}): number` (L378-400)
- @brief Applies one validated `--set` mutation and persists it atomically.
- @details Parses the value into the schema type, applies the addressed
operation (`value`, `index`, `append`, `insert`), validates the resulting
document, persists it durably, and prints an English confirmation naming the
full canonical path (REQ-196, REQ-204, REQ-206, REQ-207).
- @param path {string} Canonical path argument.
- @param rawValue {string} Raw value argument.
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Exit code 0 on success, 1 on failure.
- @satisfies REQ-196, REQ-204, REQ-206, REQ-207

### fn `export function runConfigUnsetCommand(path: string, options: ConfigCommandOptions = {}): number` (L413-435)
- @brief Applies one validated `--unset` mutation and persists it atomically.
- @details Restores the schema default of a parameter or section, deletes one
array element for an index path and compacts the remaining indices, then
persists durably and prints an English confirmation naming the full canonical
path (REQ-196, REQ-205, REQ-206, REQ-207).
- @param path {string} Canonical path argument.
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Exit code 0 on success, 1 on failure.
- @satisfies REQ-196, REQ-205, REQ-206, REQ-207

### fn `export function runConfigCommandInvocation(invocation: ConfigCommandInvocation, options: ConfigCommandOptions = {}` (L446-448)
- @brief Dispatches one parsed invocation to its handler.
- @details Single dispatch surface of the configuration interface; the returned
code becomes the process exit code (REQ-208).
- @param invocation {ConfigCommandInvocation} Parsed invocation.
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Handler exit code.
- @satisfies PRJ-023, REQ-208

### fn `export function runConfigCommandIfMatched(args: readonly string[], options: ConfigCommandOptions = {}): boolean` (L476-489)
- @brief Handles the configuration interface when the argv matches one action.
- @details Called before yargs dispatch: returns false when the argv belongs to
another command, otherwise executes the action, records the exit code on
`process.exitCode`, and returns true (DES-028, REQ-208).
- @param args {readonly string[]} Post-entry argument vector (argv slice 2).
- @param options {ConfigCommandOptions} Handler options.
- @return {boolean} True when a configuration action handled the invocation.
- @satisfies DES-028, PRJ-023, REQ-208

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ConfigAction`|type||44||
|`ConfigCommandInvocation`|iface||59-63|export interface ConfigCommandInvocation|
|`ConfigCommandParse`|type||71||
|`ConfigOutputStream`|iface||82-84|export interface ConfigOutputStream|
|`ConfigCommandStreams`|iface||91-94|export interface ConfigCommandStreams|
|`ConfigCommandOptions`|iface||102-105|export interface ConfigCommandOptions|
|`createConfigSchemaContext`|fn||139-147|export function createConfigSchemaContext(): ConfigSchema...|
|`parseConfigCommand`|fn||159-194|export function parseConfigCommand(args: readonly string[...|
|`reject`|fn||165|const reject = (error: string): ConfigCommandParse => ({ ...|
|`resolveStreams`|fn||202-204|function resolveStreams(options: ConfigCommandOptions): C...|
|`reportConfigFailure`|fn||217-220|function reportConfigFailure(streams: ConfigCommandStream...|
|`loadConfigurationForRead`|fn||231-240|function loadConfigurationForRead(home?: string): { reado...|
|`loadConfigurationForWrite`|fn||252-270|function loadConfigurationForWrite(home: string | undefin...|
|`runConfigPrintCommand`|fn||285-286|export function runConfigPrintCommand(options: ConfigComm...|
|`runConfigPrintRawCommand`|fn||320-336|export function runConfigPrintRawCommand(options: ConfigC...|
|`runConfigGetCommand`|fn||348-364|export function runConfigGetCommand(path: string, options...|
|`runConfigSetCommand`|fn||378-400|export function runConfigSetCommand(path: string, rawValu...|
|`runConfigUnsetCommand`|fn||413-435|export function runConfigUnsetCommand(path: string, optio...|
|`runConfigCommandInvocation`|fn||446-448|export function runConfigCommandInvocation(invocation: Co...|
|`runConfigCommandIfMatched`|fn||476-489|export function runConfigCommandIfMatched(args: readonly ...|


---

# configRenderer.ts | TypeScript | 285L | 14 symbols | 0 imports | 17 comments
> Path: `src/utils/configRenderer.ts`
- @brief Deterministic renderer for every hierarchical configuration layout.
- @details One recursive tree renderer and one display-width table formatter
shared by `--print` and `--info` (DES-027). Structural topology depends only
on the real node tree: `├── `, `└── `, `│ `, and four-space segments are
derived from sibling positions, never from display column widths, text
length, or hard-coded spacing (REQ-209, REQ-210). Attached details reuse the
owning node continuation prefix and never carry tree edge markers
(REQ-210). Tables are built from column definitions and rows with widths
computed from terminal display width, so borders stay aligned for wide and
combining characters (REQ-217).
- @note Pure module: no I/O, no ANSI output, no environment access.
- @satisfies DES-027, REQ-209, REQ-210, REQ-217

## Definitions

### iface `export interface ConfigDetail` (L23-25)
- @brief One attached detail block of a configuration node.
- @details `lines` are independent logical output lines; the renderer prefixes
each of them with the owning node's continuation prefix (REQ-210).
- @satisfies REQ-210

### iface `export interface ConfigRenderNode` (L33-37)
- @brief One real configuration node of a rendered tree.
- @details `heading` is marker-free; `children` are real configuration nodes
only, so metadata never adds a tree level (REQ-209, REQ-210).
- @satisfies REQ-209, REQ-210

### iface `export interface ConfigTable` (L46-49)
- @brief Tabular payload attached to one configuration parameter.
- @details `headers` and each row share the same column count; an empty `rows`
list is rendered as no output so callers can omit empty collection tables
entirely (REQ-218).
- @satisfies REQ-217, REQ-218

### fn `function codePointWidth(code: number): number` (L76-100)
- @brief Code-point width classification used by the display-width routine.
- @details East Asian Wide/Fullwidth ranges occupy two terminal columns;
combining marks occupy zero (REQ-217). Ranges are intentionally coarse: every
supported range makes border alignment correct for the affected scripts.
- @param code {number} Unicode code point.
- @return {number} 0 for combining marks, 2 for wide code points, else 1.
- @note Complexity O(1). Pure.
- @satisfies REQ-217

### fn `export function displayWidth(text: string): number` (L111-117)
- @brief Computes the terminal display width of one text fragment.
- @details Sums code-point widths so wide (CJK/emoji) characters count as two
and combining marks count as zero (REQ-217). Never assumes byte length.
- @param text {string} Text fragment.
- @return {number} Display width in terminal columns.
- @note Complexity O(n) in code points. Pure.
- @satisfies REQ-217

### fn `export function escapeDetailText(text: string): string` (L129-146)
- @brief Escapes control characters so one physical line stays one logical line.
- @details Tabs, carriage returns, and newlines become the two-character
sequences `\t`, `\r`, and `\n`; other C0/C1 controls become `\uXXXX`
escapes (REQ-210, REQ-218). Escaping happens before width measurement.
- @param text {string} Raw cell text.
- @return {string} Escaped single-line text.
- @note Complexity O(n). Pure.
- @satisfies REQ-210, REQ-217

### fn `function padCell(text: string, width: number): string` (L158-160)
- @brief Pads one escaped cell to a fixed display width.
- @details Right padding only; left padding is contributed by the caller's
uniform cell padding so every border character aligns (REQ-217).
- @param text {string} Escaped cell text.
- @param width {number} Target content width in display columns.
- @return {string} Padded cell text.
- @note Complexity O(n). Pure.
- @satisfies REQ-217

### fn `export function renderConfigTable(table: ConfigTable): string[]` (L178-213)
- @brief Renders one box-drawing table as attached detail lines.
- @details Column widths are the maximum display width of the header and all
cells plus one space of padding on both sides; the top border uses the
rounded corners `╭ ┬ ╮`, the header separator is the double line `╞ ═ ╪ ╡`,
data rows use `│`, and the bottom border uses the rounded corners
`╰ ┴ ╯`, so `┬`, `╪`, and `┴` align with every `│` (REQ-217, REQ-242,
REQ-243). An empty row
list returns no lines so empty collections omit the table entirely (REQ-218).
Cells carrying newlines or control characters are escaped before measuring
widths and are never truncated (REQ-210, REQ-218).
- @param table {ConfigTable} Headers plus rows.
- @return {string[]} Rendered lines without any tree prefix.
- @note Complexity O(rows * columns). Pure.
- @satisfies REQ-217, REQ-218, REQ-242, REQ-243

### fn `const segment = (index: number, fill: string): string => fill.repeat(widths[index] + TABLE_PADDING * 2)` (L198-210)

### fn `const border = (left: string, middle: string, right: string, fill: string = "─"): string =>` (L199-210)

### fn `const line = (cells: readonly string[]): string =>` (L201-210)

### fn `function emitConfigNode(node: ConfigRenderNode, ancestorHasNext: readonly boolean[], isLast: boolean, out: string[]): void` (L230-247)
- @brief Emits one real node and its subtree into a line accumulator.
- @details Prefix segments come exclusively from `ancestorHasNext`: one
`│ ` per ancestor with a later sibling, otherwise four spaces (REQ-209).
The marker is `└── ` for the last real sibling and `├── ` otherwise, and every
attached detail line receives the same ancestor prefix plus exactly one own
continuation segment (REQ-210). Complexity O(nodes + details).
- @param node {ConfigRenderNode} Real configuration node.
- @param ancestorHasNext {boolean[]} Later-sibling flags of the real ancestors.
- @param isLast {boolean} True when this node is the last real sibling.
- @param out {string[]} Line accumulator.
- @return {void}
- @note Complexity O(subtree size). Pure.
- @satisfies REQ-209, REQ-210

### fn `export function renderConfigTree(root: ConfigRenderNode): string[]` (L260-271)
- @brief Renders one configuration tree with an unconnected display root.
- @details The root heading is printed without any tree marker and its own
details use a simple four-space indent, so a requested subtree never invents
ancestors or emits a dangling continuation column (REQ-212). Real children
are emitted through the REQ-209 sibling algorithm (REQ-209, REQ-210).
- @param root {ConfigRenderNode} Display root node.
- @return {string[]} Rendered lines without a trailing newline element.
- @note Complexity O(nodes + details). Pure.
- @satisfies REQ-209, REQ-210, REQ-212

### fn `export function asConfigTableDetail(table: ConfigTable): ConfigDetail[]` (L282-285)
- @brief Attaches one table to a node detail list when it carries rows.
- @details Returns an empty detail list for zero rows so empty collections show
only their no-data action hint (REQ-218).
- @param table {ConfigTable} Candidate table.
- @return {ConfigDetail[]} Zero or one detail block holding the rendered table.
- @note Complexity O(rows * columns). Pure.
- @satisfies REQ-217, REQ-218

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ConfigDetail`|iface||23-25|export interface ConfigDetail|
|`ConfigRenderNode`|iface||33-37|export interface ConfigRenderNode|
|`ConfigTable`|iface||46-49|export interface ConfigTable|
|`codePointWidth`|fn||76-100|function codePointWidth(code: number): number|
|`displayWidth`|fn||111-117|export function displayWidth(text: string): number|
|`escapeDetailText`|fn||129-146|export function escapeDetailText(text: string): string|
|`padCell`|fn||158-160|function padCell(text: string, width: number): string|
|`renderConfigTable`|fn||178-213|export function renderConfigTable(table: ConfigTable): st...|
|`segment`|fn||198-210|const segment = (index: number, fill: string): string => ...|
|`border`|fn||199-210|const border = (left: string, middle: string, right: stri...|
|`line`|fn||201-210|const line = (cells: readonly string[]): string =>|
|`emitConfigNode`|fn||230-247|function emitConfigNode(node: ConfigRenderNode, ancestorH...|
|`renderConfigTree`|fn||260-271|export function renderConfigTree(root: ConfigRenderNode):...|
|`asConfigTableDetail`|fn||282-285|export function asConfigTableDetail(table: ConfigTable): ...|


---

# configResolver.ts | TypeScript | 275L | 12 symbols | 1 imports | 15 comments
> Path: `src/utils/configResolver.ts`

## Imports
```
import { isUnsetApiKey, type CliSettings } from "./cliSettings.js";
```

## Definitions

### iface `export interface RuntimeConfigOverrides` (L35-39)
- @brief Higher-priority values that override settings-derived configuration.
- @details Flags parsed from CLI arguments; every field optional. `flag`
source wins over `settings`.

- type `export type RuntimeConfigSource = "flag" | "settings";` (L42)
- @brief Origin tag attached to each resolved configuration field.
### iface `export interface ResolvedRuntimeConfig` (L51-62)
- @brief Typed snapshot of every runtime configuration field with per-field source.
- @details Produced exclusively by `resolveRuntimeConfig`; consumed by all CLI
commands and `doctor` diagnostics (DES-015). `port` is undefined when the
configured value cannot be used as a listen port; `portRaw` preserves the
original value rendering for remediation messages.

### fn `export function resolveRuntimeConfig(settings: CliSettings, overrides: RuntimeConfigOverrides = {}` (L81-83)
- @brief Resolves runtime configuration from the persisted settings plus flag overrides.
- @details Priority per field: overrides (`flag`) > persisted settings
(`settings`). The persisted settings file is the only non-flag configuration
source (DES-015); no environment variable is consulted. Port handling:
flag port used as-is; settings port kept when it is an integer in 1..65535,
otherwise left undefined with the raw rendering preserved in `portRaw`.
`apiKey` normalizes unset settings values to undefined
(DES-023). `autoUpdateDisabled` is the negation of the persisted
`autoUpdate` field (DES-024). Pure: reads inputs only, mutates nothing.
Complexity O(1).
- @param settings {CliSettings} Persisted settings loaded via `loadCliSettings`.
- @param overrides {RuntimeConfigOverrides} Flag-derived overrides; defaults to none.
- @return {ResolvedRuntimeConfig} Fully typed configuration with per-field sources.
- @see validateHttpEndpoint
- @satisfies DES-015, REQ-008

### fn `export function maskSecret(value: string | undefined): string` (L135-143)
- @brief Masks a secret value for safe inclusion in reports and diagnostics.
- @details `undefined`/empty -> `unset`; length <= 8 -> `****`; otherwise first
four characters + `****` + last four characters. The raw secret never
appears in the output. Pure; complexity O(n) in value length.
- @param value {string | undefined} Secret to mask (e.g. Google Maps API key).
- @return {string} Masked representation safe for stderr/stdout reports.
- @satisfies DES-016, REQ-089

### iface `export interface ConfigDiagnostics` (L151-157)
- @brief Per-field effective-value diagnostic structure with masked secrets.
- @details Every field carries its resolved value (masked when secret) and its
`RuntimeConfigSource`; produced by `describeRuntimeConfig` and embedded in
`doctor` local reports.

### fn `export function describeRuntimeConfig(config: ResolvedRuntimeConfig): ConfigDiagnostics` (L168-180)
- @brief Builds a serializable diagnostic view of a resolved configuration.
- @details Maps `ResolvedRuntimeConfig` to `ConfigDiagnostics`, masking the API
key via `maskSecret` so the result is safe to print. Complexity O(1); pure.
- @param config {ResolvedRuntimeConfig} Configuration produced by `resolveRuntimeConfig`.
- @return {ConfigDiagnostics} Masked, source-annotated diagnostics.
- @see maskSecret
- @satisfies REQ-089, DES-016

### fn `export function formatConfigDiagnostics(diagnostics: ConfigDiagnostics): string` (L191-199)
- @brief Formats config diagnostics as one compact human-readable line.
- @details Joins `key=value (source)` fragments; the API key is pre-masked by
`describeRuntimeConfig`. Used as `doctor` check detail text. Complexity O(1).
- @param diagnostics {ConfigDiagnostics} Output of `describeRuntimeConfig`.
- @return {string} Single-line `;`-separated diagnostic string.
- @see describeRuntimeConfig
- @satisfies REQ-089

### iface `export interface HttpEndpointValidation` (L206-209)
- @brief Outcome of HTTP endpoint validation over a resolved configuration.
- @details `valid` is false when `errors` is non-empty; each error is a
remediation-oriented message.

### fn `export function validateHttpEndpoint(config: ResolvedRuntimeConfig): HttpEndpointValidation` (L220-229)
- @brief Validates the HTTP bind endpoint of a resolved configuration.
- @details Rules: port must be defined, an integer in 1..65535; host must be a
non-empty string. Returns every violated rule as a remediation message.
Pure; complexity O(1).
- @param config {ResolvedRuntimeConfig} Configuration to validate.
- @return {HttpEndpointValidation} `valid` plus per-rule error messages.
- @satisfies REQ-009

### iface `export interface EnabledToolsResolution` (L237-242)
- @brief Result of resolving the persisted `enabledTools` allowlist.
- @details `names` is the effective tool-name list; `matched` counts allowlist
hits; `fallback` is true when the allowlist matched zero tools and the full
set is returned (REQ-012); `requested` lists the parsed allowlist items.

### fn `export function resolveEnabledToolNames(allToolNames: readonly string[], raw: string | undefined): EnabledToolsResolution` (L255-275)
- @brief Resolves the enabled-tool allowlist against the full tool registry.
- @details Semantics: unset, empty, or `*` -> full set (REQ-010); at least one
matching name -> the named subset, items trimmed and empties ignored
(REQ-011); zero matches -> full set with `fallback: true` (REQ-012). Pure;
complexity O(n + m) with n registry names and m allowlist items.
- @param allToolNames {readonly string[]} Full registered tool-name registry.
- @param raw {string | undefined} Raw `enabledTools` settings value.
- @return {EnabledToolsResolution} Effective names plus resolution metadata.
- @satisfies REQ-010, REQ-011, REQ-012, PRJ-006

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`RuntimeConfigOverrides`|iface||35-39|export interface RuntimeConfigOverrides|
|`RuntimeConfigSource`|type||42||
|`ResolvedRuntimeConfig`|iface||51-62|export interface ResolvedRuntimeConfig|
|`resolveRuntimeConfig`|fn||81-83|export function resolveRuntimeConfig(settings: CliSetting...|
|`maskSecret`|fn||135-143|export function maskSecret(value: string | undefined): st...|
|`ConfigDiagnostics`|iface||151-157|export interface ConfigDiagnostics|
|`describeRuntimeConfig`|fn||168-180|export function describeRuntimeConfig(config: ResolvedRun...|
|`formatConfigDiagnostics`|fn||191-199|export function formatConfigDiagnostics(diagnostics: Conf...|
|`HttpEndpointValidation`|iface||206-209|export interface HttpEndpointValidation|
|`validateHttpEndpoint`|fn||220-229|export function validateHttpEndpoint(config: ResolvedRunt...|
|`EnabledToolsResolution`|iface||237-242|export interface EnabledToolsResolution|
|`resolveEnabledToolNames`|fn||255-275|export function resolveEnabledToolNames(allToolNames: rea...|


---

# configSchema.ts | TypeScript | 788L | 24 symbols | 1 imports | 29 comments
> Path: `src/utils/configSchema.ts`
- @brief Canonical configuration schema for the mcp-google-api settings file.
- @details Single source of truth for the configuration section tree, canonical
CLI path grammar, typed value parsing, constraint validation, schema
defaults, and display encoding (DES-025, DES-029). The persisted document is
one flat JSON object; the schema projects it onto the top-level section
`Settings` so every consumer (path resolution, `--print`, `--info`, `--get`,
`--set`, `--unset`, and the CLI help) reads the same node set (REQ-193,
REQ-220). Sections and parameters are declared in the on-disk key order
(`enabled`, `apiKey`, `autoUpdate`, `enabledTools`, `host`, `port`).
- @note Pure module: no filesystem, network, or process access.
- @satisfies DES-025, DES-029, REQ-193, REQ-194

## Imports
```
import { resolveCliTarget } from "./cliTargets.js";
```

## Definitions

- type `export type ConfigParameterType = "String" | "Boolean" | "Integer" | "StringArray";` (L32)
- @brief Scalar/collection type tag of one configuration parameter.
- @details `StringArray` models a primitive array of strings addressed by
`:<Idx>`, `:+`, `:append`, and `:insert:<Idx>` (REQ-198).
- @satisfies DES-025, REQ-198
### iface `export interface ConfigDocument` (L41-48)
- @brief Typed configuration document persisted at the settings path.
- @details Mirrors the DES-018 JSON shape exactly; every field is required and
carries a schema default. `enabled` element order is the persistence order of
enabled CLI agents (REQ-221).
- @satisfies DES-018, DES-025, REQ-193

### iface `export interface ConfigParameter` (L57-63)
- @brief Declaration of one configuration leaf parameter.
- @details `token` is the byte-exact CLI and display identifier (REQ-193);
`constraints` renders the `--info` type badge; `example` is a schema-valid
value used by published `--info` commands (REQ-215).
- @satisfies DES-025, REQ-193, REQ-215

### iface `export interface ConfigSection` (L71-75)
- @brief Declaration of one configuration section node.
- @details Section tokens are canonical CLI path prefixes and carry no
parameters below their direct children (REQ-193, REQ-211).
- @satisfies DES-025, REQ-193, REQ-211

### iface `export interface ConfigSchemaContext` (L163-166)
- @brief Runtime registry inputs required by constraint validation.
- @details `cliNames` lists the supported CLI agents (REQ-110, REQ-221);
`toolNames` lists the registered MCP tool names (PRJ-001, REQ-222). Injected
by the caller so this module stays free of registry/model imports.
- @satisfies REQ-221, REQ-222

- type `export type ConfigPathOperation = "value" | "index" | "append" | "insert";` (L174)
- @brief Address form of one resolved canonical configuration path.
- @details `value` addresses a section or a whole parameter; `index` a single
array element; `append`/`insert` are write-only operations (REQ-198).
- @satisfies DES-025, REQ-194, REQ-198
### iface `export interface ConfigPathTarget` (L183-189)
- @brief Resolved target of one canonical configuration path.
- @details `parameter` is absent for a section target; `index` is present for
`index` and `insert` operations; `canonicalPath` echoes the normalized path
used in confirmations and diagnostics (REQ-207).
- @satisfies DES-025, REQ-194, REQ-207

- type `export type ConfigPathResult =` (L197)
- @brief Result of resolving a canonical configuration path.
- @details `ok: false` carries an English diagnostic naming the offending path
or token (REQ-195).
- @satisfies REQ-195
- type `export type ConfigParseResult<T> =` (L207)
- @brief Result of one typed value parse or document validation.
- @details `ok: false` carries an English diagnostic; callers MUST abort the
mutation without touching the settings file (REQ-206).
- @satisfies REQ-206
- type `export type ConfigMutationResult =` (L217)
- @brief Result of one `--set`/`--unset` mutation over a typed document.
- @details `settings` is a fresh validated document; `description` is the
English confirmation tail naming the canonical path (REQ-207).
- @satisfies REQ-204, REQ-205, REQ-207
### fn `export function formatConfigPath(section: ConfigSection, parameter: ConfigParameter): string` (L229-231)
- @brief Full canonical path of one parameter.
- @details `Section:Parameter`; used by confirmations, help, and errors (REQ-207).
- @param section {ConfigSection} Owning section.
- @param parameter {ConfigParameter} Addressed parameter.
- @return {string} Canonical colon-separated path.
- @note Complexity O(n) in token lengths. Pure.

### fn `export function formatConfigDisplayValue(value: unknown): string` (L243-246)
- @brief Encodes one configuration value for human-readable display.
- @details Strings become JSON-quoted strings (so newlines render as `\n`),
booleans/numbers JSON literals, arrays/objects JSON text (REQ-213, REQ-218).
Never masks or truncates the value (REQ-218).
- @param value {unknown} Typed configuration value.
- @return {string} Single-line display encoding.
- @note Complexity O(n) in the value size. Pure.
- @satisfies REQ-213, REQ-218

### fn `export function describeConfigType(parameter: ConfigParameter): string` (L257-259)
- @brief Renders the `--info` type badge of one parameter.
- @details `[<Type>: <constraints>]` form (REQ-215); the badge follows the
byte-exact parameter token on the heading line (REQ-210).
- @param parameter {ConfigParameter} Addressed parameter.
- @return {string} Type badge without surrounding whitespace.
- @note Complexity O(n). Pure.
- @satisfies REQ-215

### fn `function parseIndexToken(token: string, ownerPath: string): number | string` (L272-281)
- @brief Parses one non-negative array index token.
- @details Accepts only a decimal non-negative integer (REQ-196); rejects
negatives, fractions, empty tokens, and non-numeric text with an English
diagnostic naming the owning path (REQ-195).
- @param token {string} Raw path segment.
- @param ownerPath {string} Canonical path of the owning array parameter.
- @return {number | string} Parsed index, or the diagnostic message.
- @note Complexity O(n) in token length. Pure.
- @satisfies REQ-195, REQ-196

### fn `export function parseConfigPath(path: string): ConfigPathResult` (L296-323)
- @brief Resolves a canonical colon-separated configuration path.
- @details Grammar: `Settings`, `Settings:<Parameter>`, and for the
`StringArray` parameter `Settings:enabled:<Idx>`, `Settings:enabled:+`,
`Settings:enabled:append`, `Settings:enabled:insert:<Idx>` (REQ-194,
REQ-198). Tokens are case-sensitive and matched against the schema only,
never against rendered labels (REQ-194). Unresolvable tokens yield an
English diagnostic listing the valid alternatives (REQ-195).
- @param path {string} Raw path argument from the command line.
- @return {ConfigPathResult} Resolved target, or the diagnostic message.
- @note Complexity O(sections * parameters). Pure.
- @satisfies REQ-194, REQ-195, REQ-198

### fn `export function describeIndexRangeError(ownerPath: string, index: number, length: number, allowEnd: boolean): string` (L382-391)
- @brief Builds the out-of-range diagnostic of one array index path.
- @details Names the full path, the rejected index, the valid range, and the
`:+` append alternative (REQ-197).
- @param ownerPath {string} Canonical path of the owning array parameter.
- @param index {number} Rejected index.
- @param length {number} Current array length.
- @param allowEnd {boolean} True for insertion, where `Idx == length` is valid.
- @return {string} English diagnostic message.
- @note Complexity O(1). Pure.
- @satisfies REQ-197

### fn `export function validateConfigValue(parameter: ConfigParameter, value: unknown, context: ConfigSchemaContext): ConfigParseResult<unknown>` (L407-489)
- @brief Validates one candidate value against its parameter constraints.
- @details Enforces the `enabled` CLI-name allowlist with canonical lowercase
normalization and duplicate rejection (REQ-221), the `enabledTools`
`*`/comma-list tool registry constraint (REQ-222), the `port` integer range
(REQ-222), the non-empty `host` constraint, the boolean `autoUpdate`
constraint, and the plain-string `apiKey` constraint (REQ-193).
- @param parameter {ConfigParameter} Addressed parameter.
- @param value {unknown} Candidate typed value.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {{ ok: true; value: unknown } | { ok: false; error: string }} Normalized value or diagnostic.
- @note Complexity O(n) in list length. Pure.
- @satisfies REQ-206, REQ-221, REQ-222

### fn `export function parseConfigInput(parameter: ConfigParameter, raw: string, context: ConfigSchemaContext): ConfigParseResult<unknown>` (L504-520)
- @brief Parses one raw `--set` argument into the addressed parameter type.
- @details String parameters take the raw argument verbatim (`apiKey` may be
empty); every other type requires a valid JSON literal, so numbers and
booleans stay typed and malformed JSON fails without mutation (REQ-204,
REQ-206). A `StringArray` parameter requires a JSON array.
- @param parameter {ConfigParameter} Addressed parameter.
- @param raw {string} Raw argument text.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {ConfigParseResult<unknown>} Parsed and validated value, or diagnostic.
- @note Complexity O(n) in argument length. Pure.
- @satisfies REQ-204, REQ-206

### fn `export function parseConfigItem(parameter: ConfigParameter, raw: string, context: ConfigSchemaContext): ConfigParseResult<string>` (L533-543)
- @brief Parses one raw `--set` argument as a single array element.
- @details Used by `:+`, `:append`, `:insert:<Idx>`, and `:<Idx>` so a single
item is supplied per operation rather than an array (REQ-216).
- @param parameter {ConfigParameter} Addressed `StringArray` parameter.
- @param raw {string} Raw argument text carrying exactly one CLI name.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {ConfigParseResult<string>} Canonical element, or diagnostic.
- @note Complexity O(n). Pure.
- @satisfies REQ-216, REQ-221

### fn `export function validateConfigDocument(document: unknown, context: ConfigSchemaContext): ConfigParseResult<ConfigDocument>` (L557-585)
- @brief Validates a complete candidate configuration document.
- @details Reads every schema field, applies the schema default when the key is
absent, validates each value, and returns a normalized typed document. Unknown
keys are not part of the schema and are dropped on the next persistence
(REQ-206). Diagnostics name the offending canonical path.
- @param document {unknown} Parsed JSON document.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {ConfigParseResult<ConfigDocument>} Normalized document, or diagnostic.
- @note Complexity O(parameters * value size). Pure.
- @satisfies REQ-204, REQ-206

### fn `function copyConfigDocument(settings: ConfigDocument): ConfigDocument` (L593-602)
- @brief Copies a configuration document into a mutable independent object.
- @param settings {ConfigDocument} Source document.
- @return {ConfigDocument} Shallow copy with a copied `enabled` array.
- @note Complexity O(n) in the `enabled` length. Pure.

### fn `export function readConfigValue(settings: ConfigDocument, target: ConfigPathTarget): ConfigParseResult<unknown>` (L616-642)
- @brief Reads the value addressed by one resolved canonical path.
- @details Section targets yield a JSON object in schema key order; parameter
targets yield the whole typed value; `index` targets yield one element;
`append`/`insert` are write-only and are rejected (REQ-198). Out-of-range
indices produce the REQ-197 diagnostic.
- @param settings {ConfigDocument} Validated configuration document.
- @param target {ConfigPathTarget} Resolved canonical path.
- @return {ConfigParseResult<unknown>} Addressed value, or diagnostic.
- @note Complexity O(1) plus O(n) for the section projection. Pure.
- @satisfies REQ-196, REQ-197, REQ-198, REQ-203

### fn `export function applyConfigSet(settings: ConfigDocument, target: ConfigPathTarget, rawValue: string, context: ConfigSchemaContext): ConfigMutationResult` (L658-735)
- @brief Applies one `--set` operation to a configuration document.
- @details Section targets require a full JSON object validated against the
schema; parameter targets parse the raw argument into the schema type;
`index` replaces one element, `append` appends one element, and `insert`
inserts one element at an in-range position (REQ-196, REQ-204, REQ-216).
- @param settings {ConfigDocument} Currently validated document.
- @param target {ConfigPathTarget} Resolved canonical path.
- @param rawValue {string} Raw command-line value.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {ConfigMutationResult} Mutated document plus confirmation, or diagnostic.
- @note Complexity O(n) in the `enabled` length. Pure.
- @satisfies REQ-196, REQ-197, REQ-204, REQ-216

### fn `export function applyConfigUnset(settings: ConfigDocument, target: ConfigPathTarget, context: ConfigSchemaContext): ConfigMutationResult` (L750-788)
- @brief Applies one `--unset` operation to a configuration document.
- @details Section targets restore every schema default; parameter targets
restore the parameter default; `index` targets delete one element and compact
the remaining indices (REQ-196, REQ-205). Write-only operations are rejected
(REQ-198).
- @param settings {ConfigDocument} Currently validated document.
- @param target {ConfigPathTarget} Resolved canonical path.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {ConfigMutationResult} Mutated document plus confirmation, or diagnostic.
- @note Complexity O(n) in the `enabled` length. Pure.
- @satisfies REQ-196, REQ-197, REQ-198, REQ-205

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ConfigParameterType`|type||32||
|`ConfigDocument`|iface||41-48|export interface ConfigDocument|
|`ConfigParameter`|iface||57-63|export interface ConfigParameter|
|`ConfigSection`|iface||71-75|export interface ConfigSection|
|`ConfigSchemaContext`|iface||163-166|export interface ConfigSchemaContext|
|`ConfigPathOperation`|type||174||
|`ConfigPathTarget`|iface||183-189|export interface ConfigPathTarget|
|`ConfigPathResult`|type||197||
|`ConfigParseResult`|type||207||
|`ConfigMutationResult`|type||217||
|`formatConfigPath`|fn||229-231|export function formatConfigPath(section: ConfigSection, ...|
|`formatConfigDisplayValue`|fn||243-246|export function formatConfigDisplayValue(value: unknown):...|
|`describeConfigType`|fn||257-259|export function describeConfigType(parameter: ConfigParam...|
|`parseIndexToken`|fn||272-281|function parseIndexToken(token: string, ownerPath: string...|
|`parseConfigPath`|fn||296-323|export function parseConfigPath(path: string): ConfigPath...|
|`describeIndexRangeError`|fn||382-391|export function describeIndexRangeError(ownerPath: string...|
|`validateConfigValue`|fn||407-489|export function validateConfigValue(parameter: ConfigPara...|
|`parseConfigInput`|fn||504-520|export function parseConfigInput(parameter: ConfigParamet...|
|`parseConfigItem`|fn||533-543|export function parseConfigItem(parameter: ConfigParamete...|
|`validateConfigDocument`|fn||557-585|export function validateConfigDocument(document: unknown,...|
|`copyConfigDocument`|fn||593-602|function copyConfigDocument(settings: ConfigDocument): Co...|
|`readConfigValue`|fn||616-642|export function readConfigValue(settings: ConfigDocument,...|
|`applyConfigSet`|fn||658-735|export function applyConfigSet(settings: ConfigDocument, ...|
|`applyConfigUnset`|fn||750-788|export function applyConfigUnset(settings: ConfigDocument...|


---

# configView.ts | TypeScript | 381L | 11 symbols | 2 imports | 13 comments
> Path: `src/utils/configView.ts`
- @brief Builds the `--print` and `--info` configuration trees from the schema.
- @details Both views share one node model and one renderer
(`src/utils/configRenderer.ts`); only headings and attached detail formatters
differ (DES-027, DES-029). Trees are built exclusively from schema nodes and
typed values, never from rendered strings or hard-coded fragments
(DES-029). `--print` shows current values (REQ-200, REQ-213, REQ-214);
`--info` shows schema documentation with complete, schema-valid example
commands (REQ-201, REQ-215, REQ-216).
- @note Pure module: no I/O, no process access.
- @satisfies DES-027, DES-029, REQ-200, REQ-201

## Imports
```
import {
import {
```

## Definitions

- type `export type ConfigViewResult =` (L57)
- @brief Result of building one configuration view.
- @details `ok: false` carries an English diagnostic for stderr (REQ-208).
- @satisfies REQ-208
### fn `export function quoteShellLiteral(value: unknown): string` (L72-83)
- @brief Quotes one published `--info` example value for the shell.
- @details JSON arrays/objects are wrapped in single quotes; booleans and
numbers stay bare JSON literals; plain strings are double-quoted with
backslash and quote escapes (REQ-215, REQ-216). Examples never carry prose
notes so every published command is copy/pasteable.
- @param value {unknown} Schema-valid example value.
- @return {string} Shell-quoted literal.
- @note Complexity O(n). Pure.
- @satisfies REQ-215, REQ-216

### fn `function sectionHeading(section: ConfigSection): string` (L95-97)
- @brief Builds the heading of one section node.
- @details `Token - [Path: <canonical path>] Description` keeps the token
byte-identical and places the canonical path badge on the heading line
(REQ-210, REQ-211).
- @param section {ConfigSection} Section node.
- @return {string} Marker-free heading text.
- @note Complexity O(n). Pure.
- @satisfies REQ-210, REQ-211

### fn `function buildPrintSectionNode(settings: ConfigDocument, section: ConfigSection, context: ConfigSchemaContext): ConfigRenderNode` (L111-121)
- @brief Builds the `--print` node of one section and its real children.
- @details Children are the schema parameters in declaration order; each
parameter node carries its own value rendering plus attached tables or action
hints (REQ-200, REQ-213, REQ-214).
- @param settings {ConfigDocument} Current typed configuration.
- @param section {ConfigSection} Section node.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {ConfigRenderNode} Section node with real children.
- @note Complexity O(parameters). Pure.
- @satisfies REQ-200, REQ-213, REQ-214

### fn `function buildPrintParameterNode(settings: ConfigDocument, section: ConfigSection, parameter: ConfigParameter, context: ConfigSchemaContext): ConfigRenderNode` (L138-176)
- @brief Builds the `--print` node of one parameter.
- @details Scalars render `Token = <value> (default)` or
`Token = <value> (custom | default: <JSON default>)` with strings JSON-quoted
(REQ-213). The `enabled` array renders `(N items | row target: ... | add: ...)`
with an `Idx | Value` table, or an empty-list hint carrying a complete `--set`
command when empty (REQ-214, REQ-218).
- @param settings {ConfigDocument} Current typed configuration.
- @param section {ConfigSection} Owning section.
- @param parameter {ConfigParameter} Addressed parameter.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {ConfigRenderNode} Parameter node with attached details.
- @note Complexity O(n) in collection size. Pure.
- @satisfies REQ-213, REQ-214, REQ-218

### fn `function enabledAllowedValuesTable(section: ConfigSection, parameter: ConfigParameter, context: ConfigSchemaContext): { headers: string[]; rows: string[][] }` (L190-205)
- @brief Builds the `Allowed Values` table of the `enabled` parameter.
- @details One row per supported CLI in registry order with the schema token,
whether it belongs to the default set, its English meaning, and a complete
append command (REQ-215, REQ-216, REQ-221).
- @param section {ConfigSection} Owning section.
- @param parameter {ConfigParameter} Addressed parameter.
- @param context {ConfigSchemaContext} Supported CLI name registry.
- @return {ConfigTable} `Value | Default | Meaning | Set cmd` rows.
- @note Complexity O(cli names). Pure.
- @satisfies REQ-215, REQ-216, REQ-221

### fn `function enabledToolsAllowedValuesTable(context: ConfigSchemaContext): { headers: string[]; rows: string[][] }` (L216-224)
- @brief Builds the `Allowed Values` table of the `enabledTools` parameter.
- @details Row `*` documents the full registry and every registered tool name
follows as its own token row (REQ-215, REQ-222).
- @param context {ConfigSchemaContext} Registered tool name registry.
- @return {ConfigTable} `Value | Meaning` rows.
- @note Complexity O(tool names). Pure.
- @satisfies REQ-215, REQ-222

### fn `function buildInfoSectionNode(section: ConfigSection, context: ConfigSchemaContext): ConfigRenderNode` (L236-242)
- @brief Builds the `--info` node of one section and its real children.
- @details The section shows its canonical path badge plus a complete
`Reset block` command before its real children (REQ-211, REQ-215).
- @param section {ConfigSection} Section node.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {ConfigRenderNode} Section node with real children.
- @note Complexity O(parameters). Pure.
- @satisfies REQ-211, REQ-215

### fn `function buildInfoParameterNode(section: ConfigSection, parameter: ConfigParameter, context: ConfigSchemaContext): ConfigRenderNode` (L258-294)
- @brief Builds the `--info` node of one parameter.
- @details Heading `Token - [Type: constraints] description` followed by a
`Default` detail carrying its restoring `--unset` command and a `Set cmd`
detail with a schema-valid shell-quoted example (REQ-215). Array parameters
additionally publish overwrite, append, insert, replace, delete, and reset
commands whose item arguments carry exactly one element (REQ-216).
- @param section {ConfigSection} Owning section.
- @param parameter {ConfigParameter} Addressed parameter.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @return {ConfigRenderNode} Parameter node with attached details.
- @note Complexity O(n) in registry size. Pure.
- @satisfies REQ-215, REQ-216, REQ-222

### fn `export function buildConfigPrintView(settings: ConfigDocument, context: ConfigSchemaContext, path?: string): ConfigViewResult` (L310-341)
- @brief Builds the `--print` view of the whole configuration or one target.
- @details Absent path renders the complete tree under the virtual
`Application_Configuration` heading; a section path renders that section as the
unconnected root; a parameter path renders that parameter alone with its
attached details (REQ-200, REQ-212). Write-only array operations cannot be
printed and yield a diagnostic naming the readable path (REQ-198).
- @param settings {ConfigDocument} Current typed configuration.
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @param path {string | undefined} Raw optional path argument.
- @return {ConfigViewResult} Display root, or diagnostic.
- @note Complexity O(nodes). Pure.
- @satisfies REQ-198, REQ-200, REQ-212

### fn `export function buildConfigInfoView(context: ConfigSchemaContext, path?: string): ConfigViewResult` (L354-381)
- @brief Builds the `--info` view of the whole schema or one target.
- @details Same node set and renderer as `--print`; only headings and details
change (REQ-201, REQ-212). Write-only array operations cannot be documented
directly and yield a diagnostic naming the documented path (REQ-198).
- @param context {ConfigSchemaContext} Supported CLI and tool name registries.
- @param path {string | undefined} Raw optional path argument.
- @return {ConfigViewResult} Display root, or diagnostic.
- @note Complexity O(nodes). Pure.
- @satisfies REQ-198, REQ-201, REQ-212

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ConfigViewResult`|type||57||
|`quoteShellLiteral`|fn||72-83|export function quoteShellLiteral(value: unknown): string|
|`sectionHeading`|fn||95-97|function sectionHeading(section: ConfigSection): string|
|`buildPrintSectionNode`|fn||111-121|function buildPrintSectionNode(settings: ConfigDocument, ...|
|`buildPrintParameterNode`|fn||138-176|function buildPrintParameterNode(settings: ConfigDocument...|
|`enabledAllowedValuesTable`|fn||190-205|function enabledAllowedValuesTable(section: ConfigSection...|
|`enabledToolsAllowedValuesTable`|fn||216-224|function enabledToolsAllowedValuesTable(context: ConfigSc...|
|`buildInfoSectionNode`|fn||236-242|function buildInfoSectionNode(section: ConfigSection, con...|
|`buildInfoParameterNode`|fn||258-294|function buildInfoParameterNode(section: ConfigSection, p...|
|`buildConfigPrintView`|fn||310-341|export function buildConfigPrintView(settings: ConfigDocu...|
|`buildConfigInfoView`|fn||354-381|export function buildConfigInfoView(context: ConfigSchema...|


---

# installedLauncher.ts | TypeScript | 329L | 13 symbols | 6 imports | 18 comments
> Path: `src/utils/installedLauncher.ts`
- @brief Resolve the absolute stdio launcher of the globally installed package.
- @details Single resolver (DES-030) turning the npm global root into the
absolute Node.js executable plus the absolute packaged launcher path used by
every MCP-client registration (REQ-114, REQ-234). The resolved shape is
invariant to the client working directory, so no name-only `npx` spec is
ever persisted (REQ-233, REQ-234). The module also classifies the running
entrypoint against the global package directory (REQ-235) and compares a
stored registration with the expected launcher for `show` (REQ-237).
The resolver yields one launcher in two path forms: home-referenced for
the clients that expand `~/` (REQ-238, REQ-239) and absolute for the
clients that pass command elements verbatim, such as OpenCode V2 (LIM-010).
- @note Pure decision logic plus one captured `npm prefix -g` probe through
`resolveGlobalPackageDir`; no configuration write and no cwd dependence.
- @satisfies DES-030, REQ-114, REQ-233, REQ-234, REQ-235, REQ-236, REQ-237, REQ-238

## Imports
```
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { MCP_SERVER_NAME } from "./cliSettings.js";
import type { McpServerRegistration } from "./cliTargets.js";
import { resolveGlobalPackageDir, type PackageManagerDeps } from "./upgradeManager.js";
```

## Definitions

### iface `export interface InstalledLauncherDeps extends PackageManagerDeps` : PackageManagerDeps (L43-52)
- @brief Dependency surface of the launcher resolver and entrypoint classifier.
- @details Extends the package-manager injection surface (spawner, platform,
logger) with the filesystem probes used to verify the launcher script and to
compare real paths, plus the Node.js executable reported in the registration
(REQ-114, REQ-235). Every field is optional; production calls pass none.
- @satisfies DES-030, REQ-114, REQ-235

### fn `export function resolveUserHome(home?: string): string` (L65-69)
- @brief Resolve the user home root used by every home reference.
- @details Priority: explicit override -> `HOME` environment variable ->
`os.homedir()`. An empty override or empty `HOME` falls through, so a
stripped environment still yields a usable root. The returned root carries
no trailing separator (DES-031).
- @param home {string | undefined} Home-directory override.
- @return {string} Home root without a trailing separator.
- @note Complexity O(1). Pure; no filesystem access.
- @satisfies DES-031, REQ-238, REQ-240

### fn `export function toHomeReference(value: string, home?: string): string` (L85-93)
- @brief Render one path as a `~/`-rooted home reference when it lies inside the user home.
- @details Normalizes both sides to `/` separators and matches on a
path-segment boundary, so `/home/userX` is never treated as inside
`/home/user`. The home root itself renders as `~`, every deeper path as
`~/<rest>`; paths outside the home and plain tokens such as `start` are
returned verbatim (REQ-238, REQ-239, REQ-240).
- @param value {string} Absolute path or plain token to encode.
- @param home {string | undefined} Home-directory override; defaults to `resolveUserHome()`.
- @return {string} Home reference or the unchanged value.
- @note Complexity O(n) in path length. Pure; no filesystem access.
- @see resolveUserHome
- @satisfies DES-031, REQ-238, REQ-239, REQ-240

- type `export type InstalledLauncherResolution =` (L106)
- @brief Discriminated outcome of one global launcher resolution.
- @details `ok: true` carries the registration entry in two path forms plus
the resolved absolute global package directory and launcher path, which
callers reuse for the existence probe and entrypoint classification
(REQ-235, REQ-238): `launcher` renders every home-rooted path as a `~/`
home reference, `absoluteLauncher` keeps every path absolute for clients
that pass command elements verbatim (LIM-010). `ok: false` carries an
English remediation diagnostic (REQ-236).
- @satisfies REQ-114, REQ-236, REQ-238
### fn `function toHomeReferencedRegistration(entry: McpServerRegistration, home?: string): McpServerRegistration` (L128-136)
- @brief Render every path token of one registration entry as a `~/`-rooted home reference.
- @details Applies `toHomeReference` to the command and to every argument;
plain tokens such as `start` and paths outside the home stay verbatim
(REQ-238, REQ-239).
- @param entry {McpServerRegistration} Absolute-path registration entry.
- @param home {string | undefined} Home-directory override.
- @return {McpServerRegistration} Home-referenced registration entry.
- @note Complexity O(arguments). Pure; no filesystem access.
- @see toHomeReference
- @satisfies REQ-238, REQ-239

### fn `export function resolveInstalledLauncher(deps: InstalledLauncherDeps = {}` (L158-159)
- @brief Resolve the stdio launcher of the globally installed package in both path forms.
- @details Resolution order: `resolveGlobalPackageDir(deps)` (captured
`npm prefix -g`, POSIX `<prefix>/lib/node_modules`, win32
`<prefix>/node_modules`) -> `<global package dir>/bin/mcp-google-api.mjs`
existence probe -> absolute entry `{ command: <node executable>, args:
[<global launcher>, "start", "--stdio"] }` (`absoluteLauncher`) and its
home-referenced twin (`launcher`), where every home-rooted path is rendered
as a `~/`-rooted home reference (REQ-238) and every path outside the home
stays absolute (REQ-239). Every failure returns `{ ok: false }` with the
GLOBAL_INSTALL_REMEDIATION command; no name-only spec and no cwd-relative
path is ever produced (REQ-232, REQ-234, REQ-236).
- @param deps {InstalledLauncherDeps} Optional spawner, platform, filesystem, executable, and home overrides.
- @return {InstalledLauncherResolution} Launcher resolution in both path forms or remediation diagnostic.
- @note Complexity O(1) plus one child round-trip. No configuration write.
- @see resolveGlobalPackageDir
- @see toHomeReference
- @see describeEntrypointBinding
- @satisfies DES-030, DES-031, REQ-114, REQ-234, REQ-236, REQ-238, REQ-239, LIM-010

### fn `export function toAbsoluteRegistration(entry: McpServerRegistration, home?: string): McpServerRegistration` (L204-217)
- @brief Expand the `~`-rooted home references of one registration entry back into absolute paths.
- @details Reverse of the home-reference rendering, for callers that inject
a home-referenced launcher without its absolute twin: `~` resolves to the
home root and `~/<rest>` to `<home root>/<rest>`; every other token stays
verbatim (REQ-238). `env` is dropped because managed registrations carry
none (REQ-114).
- @param entry {McpServerRegistration} Registration entry in either path form.
- @param home {string | undefined} Home-directory override; defaults to `resolveUserHome()`.
- @return {McpServerRegistration} Registration entry with absolute paths.
- @note Complexity O(arguments). Pure; no filesystem access.
- @see resolveUserHome
- @see toHomeReference
- @satisfies REQ-238, LIM-010

### fn `const expand = (token: string): string =>` (L209-213)

### fn `export function describeEntrypointBinding(packageRoot: string, globalPackageDir: string, deps: InstalledLauncherDeps = {}` (L233-236)
- @brief Classify a running package root against the global package directory.
- @details Resolves both sides through the injected `realpathSync` (tolerant:
an unresolvable side keeps its literal path) and compares them. A differing
root means the running entrypoint is a source checkout or an npm `_npx`
cache copy, so `install` MUST refuse to register (REQ-235). Returns
undefined when the paths match, i.e. the global installation is running.
- @param packageRoot {string} Absolute root directory of the running package.
- @param globalPackageDir {string} Absolute directory returned by the launcher resolution.
- @param deps {InstalledLauncherDeps} Optional realpath override.
- @return {string | undefined} Refusal diagnostic naming the remediation, or undefined when bound.
- @note Complexity O(1) plus two filesystem metadata lookups. Pure; no side effects.
- @satisfies REQ-235

### fn `const real = (value: string): string =>` (L239-245)

### fn `export function compareServerRegistration(binding: McpServerRegistration | undefined, expected: McpServerRegistration | undefined, home?: string, legacy = false): "OK" | "MISSING" | "STALE"` (L278-303)
- @brief Compare one stored registration with the expected global launcher.
- @details Classifies the binding for `show` (REQ-237): absent entry ->
`MISSING`; entry read from a deprecated legacy position -> `STALE` even
when its command line matches, because its client rejects that position;
no expected launcher (unresolvable global root) -> `OK` because no
comparison is possible; otherwise equal `command` plus element-wise equal
`args` -> `OK`, any difference -> `STALE`. Both sides are normalized through
`toHomeReference` first, so a stored absolute home-prefixed binding and the
resolved `~/`-rooted launcher compare equal in either spelling, and a
binding decoded from either stored shape compares by command line alone
(REQ-241). An expected entry is never subset-matched: extra or reordered
arguments are stale.
- @param binding {McpServerRegistration | undefined} Stored client registration, decoded.
- @param expected {McpServerRegistration | undefined} Resolved global launcher, when available.
- @param home {string | undefined} Home-directory override used for home-reference normalization (DES-031).
- @param legacy {boolean} True when the binding was read from a deprecated legacy position.
- @return {"OK" | "MISSING" | "STALE"} Binding classification.
- @note Complexity O(arguments). Pure; no side effects.
- @see toHomeReference
- @satisfies REQ-237, REQ-241

### fn `const normalizeEntry = (entry: McpServerRegistration): { command: string; args: string[] } => ({ command: toHomeReference(entry.command, home), args: (entry.args ?? []).map((arg) => toHomeReference(arg, home)), })` (L293-296)

### fn `export function formatServerRegistration(entry: McpServerRegistration | undefined, home?: string): string` (L319-329)
- @brief Render one registration entry as a single display line.
- @details Joins `command` and every argument with one space after rendering
every home-rooted token through `toHomeReference`, so the `show` Launcher
column shows `~/...` instead of an absolute home-prefixed path (REQ-240).
Empty entries render as the empty string so table cells stay compact
(REQ-118, REQ-237).
- @param entry {McpServerRegistration | undefined} Registration to render.
- @param home {string | undefined} Home-directory override used for home references (DES-031).
- @return {string} Display text; empty when no entry is given.
- @note Complexity O(arguments). Pure; no side effects.
- @see toHomeReference
- @satisfies REQ-118, REQ-237, REQ-240

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`InstalledLauncherDeps`|iface||43-52|export interface InstalledLauncherDeps extends PackageMan...|
|`resolveUserHome`|fn||65-69|export function resolveUserHome(home?: string): string|
|`toHomeReference`|fn||85-93|export function toHomeReference(value: string, home?: str...|
|`InstalledLauncherResolution`|type||106||
|`toHomeReferencedRegistration`|fn||128-136|function toHomeReferencedRegistration(entry: McpServerReg...|
|`resolveInstalledLauncher`|fn||158-159|export function resolveInstalledLauncher(deps: InstalledL...|
|`toAbsoluteRegistration`|fn||204-217|export function toAbsoluteRegistration(entry: McpServerRe...|
|`expand`|fn||209-213|const expand = (token: string): string =>|
|`describeEntrypointBinding`|fn||233-236|export function describeEntrypointBinding(packageRoot: st...|
|`real`|fn||239-245|const real = (value: string): string =>|
|`compareServerRegistration`|fn||278-303|export function compareServerRegistration(binding: McpSer...|
|`normalizeEntry`|fn||293-296|const normalizeEntry = (entry: McpServerRegistration): { ...|
|`formatServerRegistration`|fn||319-329|export function formatServerRegistration(entry: McpServer...|


---

# requestContext.ts | TypeScript | 42L | 3 symbols | 2 imports | 4 comments
> Path: `src/utils/requestContext.ts`

## Imports
```
import { AsyncLocalStorage } from "node:async_hooks";
import { ApiKeyManager } from "./apiKeyManager.js";
```

## Definitions

### iface `interface RequestContext` (L9-12)
- @brief Per-request context propagated through `AsyncLocalStorage`.
- @details Carries the resolved request API key and the MCP session id
(DES-006).

### fn `export function getCurrentApiKey(): string | undefined` (L26-29)
- @brief Returns the current request's API key.
- @details Reads the `AsyncLocalStorage` store first (per-request/per-session
key, DES-006); when no context exists (stdio transport) falls back to the
startup default key injected into `ApiKeyManager` from the persisted
settings (REQ-018, REQ-142). No environment fallback (CTN-002).
- @return {string | undefined} Effective API key; undefined when unconfigured.
- @satisfies DES-006, REQ-018, REQ-142

### fn `export function runWithContext<T>(context: RequestContext, fn: () => T | Promise<T>): T | Promise<T>` (L40-42)
- @brief Runs a function inside a specific request context.
- @details Opens an `AsyncLocalStorage` scope so nested reads via
`getCurrentApiKey` observe the given key/session pair (DES-006).
- @param context {RequestContext} Context to expose to the executed function.
- @param fn {() => T | Promise<T>} Function executed within the scope.
- @return {T | Promise<T>} The function's own result.
- @satisfies DES-006

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`RequestContext`|iface||9-12|interface RequestContext|
|`getCurrentApiKey`|fn||26-29|export function getCurrentApiKey(): string | undefined|
|`runWithContext`|fn||40-42|export function runWithContext<T>(context: RequestContext...|


---

# toolProfiles.ts | TypeScript | 162L | 5 symbols | 0 imports | 7 comments
> Path: `src/utils/toolProfiles.ts`

## Definitions

- type `export type GoogleApiId =` (L6)
- @brief Identifier of a Google Maps Platform API consumed by a tool.
- @details Stable machine-readable ids used across tool profiles, `doctor`
local reports, and documentation tables.
### iface `export interface ToolApiProfile` (L39-43)
- @brief Dependency profile of one MCP tool.
- @details `apis` lists every Google API the tool can call at runtime
(including dependencies reached through composite resolution such as
address geocoding or text-search fallback); `dependsOnTools` lists the
sibling tools whose operations the composite tool chains internally.

### fn `export function getToolProfile(toolName: string): ToolApiProfile | undefined` (L107-109)
- @brief Looks up the dependency profile of one tool.
- @details Direct registry access; unknown names return undefined so callers
decide whether to skip or report. Complexity O(1).
- @param toolName {string} MCP tool name (e.g. `maps_geocode`).
- @return {ToolApiProfile | undefined} Profile when registered; undefined otherwise.
- @satisfies PRJ-009

### iface `export interface ToolsProfileSummary` (L116-120)
- @brief Aggregated API-dependency summary for a set of enabled tools.
- @details `tools` keeps per-tool ordering of the input; `apis` is the deduped,
registry-order union of required `GoogleApiId`s across all given tools.

### fn `export function describeToolsProfile(toolNames: readonly string[]): ToolsProfileSummary` (L133-162)
- @brief Aggregates tool/API profiles for the enabled tool set.
- @details Maps each name through `TOOL_API_PROFILES` (unknown names and
duplicates are skipped), unions the required APIs in registry order without
duplicates, and echoes per-tool dependencies. No network access.
Complexity O(n) in tool names plus O(n*a) API union work.
- @param toolNames {readonly string[]} Effective enabled tool names.
- @return {ToolsProfileSummary} Per-tool profiles and aggregated API union.
- @see getToolProfile
- @satisfies PRJ-009, REQ-090

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`GoogleApiId`|type||6||
|`ToolApiProfile`|iface||39-43|export interface ToolApiProfile|
|`getToolProfile`|fn||107-109|export function getToolProfile(toolName: string): ToolApi...|
|`ToolsProfileSummary`|iface||116-120|export interface ToolsProfileSummary|
|`describeToolsProfile`|fn||133-162|export function describeToolsProfile(toolNames: readonly ...|


---

# upgradeManager.ts | TypeScript | 1275L | 44 symbols | 7 imports | 99 comments
> Path: `src/utils/upgradeManager.ts`

## Imports
```
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Logger } from "../index.js";
import {
import { loadCliSettings } from "./cliSettings.js";
```

## Definitions

### fn `const green = (text: string): string => `${ANSI_GREEN}${text}${ANSI_RESET}`` (L61-161)
- @brief Wraps diagnostic text in bright-green SGR sequences.
- @brief Wraps diagnostic text in bright-red SGR sequences.
- @param text {string} Plain diagnostic text.
- @param text {string} Plain diagnostic text.
- @return {string} Green-colored text terminated by an SGR reset.
- @return {string} Red-colored text terminated by an SGR reset.

### fn `const red = (text: string): string => `${ANSI_RED}${text}${ANSI_RESET}`` (L68-161)
- @brief Wraps diagnostic text in bright-red SGR sequences.
- @param text {string} Plain diagnostic text.
- @return {string} Red-colored text terminated by an SGR reset.

### fn `export function buildDevelopUpgradeCommand(tag: string, version: string, force = false): readonly string[]` (L153-161)
- @brief Builds the package-manager command installing one GitHub release asset (REQ-171).
- @details Produces `npm install -g <download base>/<tag>/mcp-google-api-<version>.tgz`,
the PKG-012 release asset attached to the tagged commit, where `<tag>` is the
raw `tag_name` probed from the GitHub releases API (REQ-177) and `<version>`
is that tag without its leading `v` (REQ-225). Because the target is an npm
tarball rather than a git ref, npm never runs the dependency `prepare`
install, so the nested global reify that corrupts the destination tree
(LIM-008) cannot occur and the channel installs the tagged release in every
invocation regardless of the branch carrying the tag (REQ-170, REQ-172). When
`force` is true the npm `--force` flag is appended so the asset is
re-downloaded and fully reinstalled (REQ-189); the default invocation carries
no force flag (REQ-190). Child exit-code and spawn-failure semantics are
identical to `PACKAGE_UPGRADE_COMMAND` (REQ-125, REQ-128, REQ-228).
- @param tag {string} Raw GitHub release tag (`tag_name`, e.g. `v1.2.3`); MUST be non-empty.
- @param version {string} Version of that tag without a leading `v` (`1.2.3`); MUST be non-empty (REQ-225).
- @param force {boolean} True to append the npm `--force` reinstall flag (REQ-189). Default: false.
- @return {readonly string[]} Executable-plus-arguments command tuple.
- @note Complexity: O(n) in tag and version length. Pure; no side effects.
- @see probeLatestGitHubVersion
- @satisfies REQ-170, REQ-171, REQ-172, REQ-177, REQ-189, REQ-190, REQ-225

### iface `export interface PostUpgradeCliOutcome` (L196-203)
- @brief Per-CLI result entry of the post-upgrade install consumed by the `--upgrade` summary.
- @details One entry per CLI processed by the child `install` command (REQ-133);
counts are present only when the child activity report was parseable.

### iface `export interface PostUpgradeInstallOutcome` (L210-215)
- @brief Aggregate outcome of the post-upgrade `install` child command (REQ-126, REQ-132).
- @details `clis` is empty only when no CLI is enabled (successful no-op);
`exitCode` is the child exit code, 0 for the no-op and success cases.

### iface `export interface VersionIdleCache` (L222-231)
- @brief Persisted idle-cache shape (snake_case keys, reference-CLI layout).
- @details `*_epoch` fields are POSIX milliseconds since the Unix epoch;
`*_human` fields are their ISO-8601 UTC renderings (REQ-122).

### iface `export interface IdleFsDeps` (L238-245)
- @brief Injectable filesystem surface consumed by the idle check.
- @details Tests substitute in-memory readers/writers so no real cache file
is touched; production defaults map to `node:fs` primitives.

### iface `export interface IdleCheckDeps extends AutoUpdateCheckerDeps` : AutoUpdateCheckerDeps (L252-261)
- @brief Dependency surface of the idle-gated version check.
- @details Extends the registry-probe injection surface with the idle-gate
inputs: forced mode, cache path override, injectable clock, and fs stubs.

- type `export type IdleCheckStatus =` (L264)
### iface `export interface IdleCheckResult` (L278-291)
- @brief Result of one idle-gated version-check attempt.
- @details `checked` is false only when no registry probe ran (idle gate hit
or disabled flag); the remaining fields echo the probe outcome and the
freshly persisted idle deadline for callers and tests.

### fn `export function resolveIdleCachePath(home?: string): string` (L302-304)
- @brief Resolves the program-owned idle-cache file path.
- @details Joins `<home>/.cache/mcp-google-api/check_version_idle-time.json`
(program-owned directory segment per the DES-021 naming rule; never a
shared or generic directory).
- @param home {string | undefined} Home-directory override; defaults to `os.homedir()`.
- @return {string} Absolute idle-cache file path.
- @satisfies REQ-121, REQ-122

### fn `export function loadIdleCache(cachePath: string, fs: IdleFsDeps = {}): VersionIdleCache` (L315-339)
- @brief Loads the idle cache tolerating any missing or malformed content.
- @details Missing files, I/O errors, non-object JSON, and wrong-typed fields
all normalize to `{}`; numeric fields are accepted only when finite numbers.
- @param cachePath {string} Idle-cache file path.
- @param fs {IdleFsDeps} Injectable filesystem surface.
- @return {VersionIdleCache} Parsed cache subset; empty object on any failure.
- @satisfies REQ-122

### fn `const isFiniteNumber = (value: unknown): value is number =>` (L324-335)

### fn `export function persistIdleCache(cachePath: string, lastSuccess: number | undefined, idleUntil: number, fs: IdleFsDeps = {},` (L356-360)
- @brief Persists the idle cache after one executed check.
- @details Serializes `last_success_*` and `idle_time_*` fields with two-space
indentation plus a trailing newline, creating the parent directory on
demand. Write failures are reported on stderr and never propagate (the
check itself already completed).
- @param cachePath {string} Idle-cache file path.
- @param lastSuccess {number | undefined} Epoch of the last successful probe.
- @param idleUntil {number} Epoch of the new idle deadline.
- @param fs {IdleFsDeps} Injectable filesystem surface.
- @param logger {AutoUpdateLogger} Diagnostics sink for cache write errors.
- @return {void}
- @satisfies REQ-122
- @post The cache file contains the serialized deadlines, or a stderr error was emitted.

### fn `const toIso = (epoch: number | undefined): string | null =>` (L363-370)

### fn `export async function checkVersionIdle(deps: IdleCheckDeps = {}): Promise<IdleCheckResult>` (L403-461)
- @brief Runs the idle-gated automatic version check.
- @details Resolution order: disabled-flag short-circuit (REQ-083; zero
network calls, zero cache writes) -> idle gate (skip with `status: "idle"`
while `idle_time_epoch` is in the future and `force` is not set, REQ-121)
-> `probeLatestVersion` registry probe -> outcome reporting and idle-window
selection: newer -> green stderr `Available Version: <latest> | Installed
Version: <current>` plus an upgrade command and a 3600 s window (REQ-123,
REQ-124); registry-reached-but-current -> no output: a current version is
not an error (REQ-124) and still gets an 86400 s window; any failure -> red
stderr error notice and a 86400 s window. The cache is refreshed after every executed probe; cache write
failures never throw. Never blocks the caller's error path: never throws.
- @param deps {IdleCheckDeps} Optional dependency overrides; production defaults when omitted.
- @return {Promise<IdleCheckResult>} Outcome with the persisted idle deadline.
- @warning Startup call sites MUST invoke fire-and-forget (`void checkVersionIdle(...)`) to preserve REQ-085.
- @note Complexity: one HTTP round-trip bounded by `timeoutMs` plus O(1) cache I/O.
- @see probeLatestVersion
- @see loadIdleCache
- @see persistIdleCache
- @satisfies REQ-120, REQ-121, REQ-122, REQ-123, REQ-124

- type `export type ManagementCommandName = "--ver" | "--version" | "--upgrade" | "--uninstall";` (L464)
- type `export type UpgradeChannel = "npm" | "develop";` (L475)
- @brief Install source selected for the `--upgrade` command.
- @details `npm` (default) resolves `mcp-google-api@latest` from the npm
registry (REQ-125); `develop` resolves the latest tagged GitHub release of
`Ogekuri/mcp-google-api` via the releases API (REQ-177) and installs its
release tarball asset (REQ-171, REQ-225), independent of the branch carrying
the tag (REQ-170).
- @satisfies REQ-170, REQ-171
### iface `export interface GlobalPackageTreeFs` (L484-491)
- @brief Injectable filesystem surface of the global-tree recovery.
- @details Every field is optional and defaults to the corresponding
`node:fs` primitive, so the REQ-182 removal is exercised deterministically
without touching a real npm installation (DES-022, REQ-226).
- @satisfies REQ-226

### iface `export interface PackageManagerDeps` (L501-510)
- @brief Injectable child-process surface for package-manager commands.
- @details `spawn` defaults to `node:child_process` `spawnSync`; `logger`
defaults to the stderr `Logger`; `globalTreeFs` and `platform` inject the
global-tree recovery surface and the npm global layout of the running OS
(REQ-226, REQ-227). Injection keeps the management commands deterministic
and side-effect free under test (DES-022).

### iface `export interface ManagementCommandOptions` (L523-532)
- @brief Options consumed by the management command handlers.
- @details `currentVersion` backs the `--ver`/`--version` output, the forced
online check, and the starting version of the `--upgrade` summary; `home`
scopes the enabled-CLI settings read performed by the post-upgrade MCP
registration refresh; `channel` selects the `--upgrade` install source (`npm`
default; `develop` = latest tagged GitHub release, REQ-170, REQ-177);
`force` selects the `--upgrade` forced package re-download and complete
reinstallation via the channel-specific package-manager force flag
(REQ-187, REQ-188, REQ-189).

### iface `export interface ManagementCommandDeps extends PackageManagerDeps` : PackageManagerDeps (L539-546)
- @brief Aggregated dependency surface of the management dispatch.
- @details Combines the package-manager injection surface with the idle-check
injection surface and an injectable stdout sink used by the version print.

### fn `export function parseManagementCommand(args: readonly string[]): ManagementCommandName | undefined` (L562-592)
- @brief Detects an exact management-command argv shape in a raw argv array.
- @details Single-token shape: exactly one of `--ver`, `--version`,
`--upgrade`, `--uninstall` (no options beside them). `--upgrade` shapes:
`--upgrade` alone, or `--upgrade` combined with the `--develop` option, its
equivalent `--dev` alias, and the `--force` auxiliary option (REQ-170,
REQ-187), each option at most once and in any order. Any other shape
(including combined flags or subcommands) yields undefined so normal yargs
dispatch stays untouched.
- @param args {readonly string[]} Raw argv after the Node binary/script tokens.
- @return {ManagementCommandName | undefined} Canonical command name, or undefined.
- @note Complexity: O(n) in argv length. Pure.
- @satisfies PRJ-003, REQ-120, REQ-125, REQ-127, REQ-170, REQ-187

### fn `export function parseUpgradeChannel(args: readonly string[]): UpgradeChannel` (L605-607)
- @brief Resolves the `--upgrade` install channel from a raw argv array.
- @details Returns `"develop"` when the argv contains the `--develop` option
or its equivalent `--dev` alias (both orderings relative to `--upgrade`
accepted by `parseManagementCommand`); returns `"npm"` (default channel)
otherwise. Pure; no side effects.
- @param args {readonly string[]} Raw argv after the Node binary/script tokens.
- @return {UpgradeChannel} `"develop"` or `"npm"`.
- @note Complexity: O(n) in argv length. Pure.
- @satisfies REQ-170

### fn `export function parseUpgradeForce(args: readonly string[]): boolean` (L621-623)
- @brief Detects the `--force` auxiliary upgrade option in a raw argv array.
- @details Returns true when the argv contains `--force` (REQ-187), the
forced-reinstall selector consumed by the `--upgrade` channel update child
(REQ-188, REQ-189). Meaningless beside the other management commands; only
the `--upgrade` dispatch reads it. Pure; no side effects.
- @param args {readonly string[]} Raw argv after the Node binary/script tokens.
- @return {boolean} True when the `--force` option is present.
- @note Complexity: O(n) in argv length. Pure.
- @see parseUpgradeChannel
- @satisfies REQ-187

### fn `export function runPackageManagerCommand(command: readonly string[], deps: PackageManagerDeps = {}` (L644-646)
- @brief Runs one package-manager command as a child process with inherited stdio.
- @details Spawns `command[0]` with the remaining tokens, inheriting stdio so
npm/npx output streams through unchanged; on Windows the spawn runs through
a shell so `npm.cmd` resolves. The child runs with an explicit neutral
working directory (the user home), never the caller's cwd: management
installs are routinely invoked from inside the source checkout of the same
package being replaced, where reconciling a global install against that
same-name local project context corrupts npm reify (observed as
TAR_ENTRY_ERROR ENOENT floods plus lifecycle `spawn sh ENOENT` in a cwd
deleted mid-reify). A spawn failure (missing executable or thrown spawn
error) prints the error plus the exact manual command hint on stderr and
returns exit code 1; otherwise the child exit code propagates (null status
maps to 1).
- @param command {readonly string[]} Executable plus arguments.
- @param deps {PackageManagerDeps} Optional spawner/logger overrides.
- @return {number} Child exit code, or 1 when spawning failed.
- @satisfies REQ-125, REQ-127, REQ-128

### fn `const reportSpawnFailure = (message: string): number =>` (L650-654)

### fn `function toStreamText(value: string | Buffer | undefined): string` (L688-690)
- @brief Renders a captured child-process stream chunk as UTF-8 text.
- @param value {string | Buffer | undefined} Raw `spawnSync` stream chunk.
- @return {string} Decoded text; empty for undefined or null chunks.
- @note Complexity: O(n) in chunk size. Pure.

### fn `export function resolveGlobalPackageDir(deps: PackageManagerDeps = {}): string | undefined` (L706-731)
- @brief Resolves the managed global package directory of the running npm prefix.
- @details Runs one captured `npm prefix -g` child (`NPM_GLOBAL_ROOT_ARGUMENTS`,
neutral home cwd, win32 shell bridge) and derives the global `node_modules`
directory from the printed prefix: `<prefix>/lib/node_modules` on POSIX,
`<prefix>/node_modules` on Windows, then appends the distribution package
name. Returns undefined for a spawn failure, a non-zero child status, or an
empty prefix, so the caller never removes a guessed path (REQ-227).
- @param deps {PackageManagerDeps} Optional spawner/platform overrides; defaults to `spawnSync` and `process.platform`.
- @return {string | undefined} Absolute global package directory; undefined when the global root is unresolvable.
- @note Complexity: O(1) plus one child round-trip.
- @see purgeGlobalPackageTree
- @satisfies REQ-226, REQ-227

### fn `export function purgeGlobalPackageTree(deps: PackageManagerDeps = {}): boolean` (L749-777)
- @brief Force-removes the global package tree and every retired sibling directory.
- @details Resolves the destination through `resolveGlobalPackageDir` (REQ-227),
deletes the package directory, deletes every sibling entry matching
`RETIRED_PACKAGE_DIR_PREFIX` left behind by earlier retired reifications
(REQ-226), and verifies the package directory is absent afterwards so the
REQ-182 retry reifies into a clean destination. Removal failures and an
unresolvable global root are reported on stderr and yield false; nothing is
guessed or deleted outside the resolved global `node_modules` directory.
- @param deps {PackageManagerDeps} Optional spawner, logger, filesystem, and platform overrides.
- @return {boolean} True only when the package directory is verified absent.
- @note Complexity: O(n) in global `node_modules` entries plus one child round-trip.
- @see resolveGlobalPackageDir
- @see runPackageUpdateCommand
- @satisfies REQ-226, REQ-227

### fn `function runCapturedPackageManagerCommand(command: readonly string[], deps: PackageManagerDeps): { code: number; stderr: string }` (L799-833)
- @brief Runs one package-manager child with captured output echoed to stderr.
- @details Spawns `command[0]` with the remaining tokens using
`stdio: ["inherit", "pipe", "pipe"]` (stdin inherited so interactive prompts
stay usable; stdout/stderr captured), the neutral user-home working
directory, and the win32 shell bridge; after completion the captured stdout
fragment goes through `logger.log` and the captured stderr fragment through
`logger.error`, keeping the child output visible on the stderr diagnostic
channel (REQ-125, REQ-171). A spawn failure (missing executable or thrown
spawn error) prints the error plus the exact manual command hint on stderr
and maps to exit code 1 (REQ-128); otherwise the child exit code propagates
(null status maps to 1).
- @param command {readonly string[]} Executable plus arguments.
- @param deps {PackageManagerDeps} Optional spawner/logger overrides.
- @return {{ code: number; stderr: string }} Child exit code (1 on spawn failure) plus the captured stderr text used by the REQ-182 failure-signature match.
- @note Complexity: O(n) in captured output size plus one child round-trip.
- @see runPackageManagerCommand
- @see runPackageUpdateCommand
- @satisfies REQ-125, REQ-128, REQ-171, REQ-228

### fn `const reportSpawnFailure = (message: string): { code: number; stderr: string } =>` (L805-809)

### fn `function runPackageUpdateCommand(command: readonly string[], deps: PackageManagerDeps): number` (L858-878)
- @brief Runs the `--upgrade` package-update child with forced-removal ENOENT recovery.
- @details First attempt runs the captured-stdio child
(`runCapturedPackageManagerCommand`). When it exits non-zero and its captured
stderr matches `REIFY_ENOENT_SIGNATURE` — the `spawn sh ENOENT` class produced
by a destination tree reified more than once, where dependency lifecycle
scripts run against directories removed mid-reify — `purgeGlobalPackageTree`
resolves the npm global root, force-removes the package directory and every
retired `.mcp-google-api-*` sibling, and verifies the destination absent
(REQ-182, REQ-226, REQ-227); the update child then retries exactly once. When
that retry also fails, one bounded restore child (`npm install -g
mcp-google-api@latest`) re-emits a working global installation (REQ-183) and
its outcome is reported on stderr only while the retry exit code propagates
(REQ-229). Any other first-attempt failure propagates immediately.
- @param command {readonly string[]} Executable-plus-arguments update command (`PACKAGE_UPGRADE_COMMAND` or `buildDevelopUpgradeCommand(tag, version, force)`).
- @param deps {PackageManagerDeps} Optional spawner, logger, filesystem, and platform overrides.
- @return {number} Recovery retry exit code when the recovery ran; otherwise the first-attempt exit code.
- @note Complexity: one or two update children, one global-root child, and at most one restore child.
- @see runCapturedPackageManagerCommand
- @see purgeGlobalPackageTree
- @see PACKAGE_UPGRADE_COMMAND
- @satisfies REQ-125, REQ-171, REQ-182, REQ-183, REQ-226, REQ-227, REQ-229

### fn `function parsePostUpgradeCliOutcomes(raw: string | undefined): PostUpgradeCliOutcome[] | undefined` (L894-924)
- @brief Parses the child `install` activity report into per-CLI outcomes.
- @details Accepts the human-readable report emitted by the `install` command
on stdout (REQ-166): lines of the form ` <cli>: <activity>` under the
`mcp-google-api install report:` header, optionally followed by an
`Errors:` block. A CLI is marked `ok: false` when any error diagnostic text
contains its name (case-insensitive). Returns undefined for missing or
unparseable output so callers fall back to the persisted enabled-CLI list
(REQ-135). Pure; never throws.
- @param raw {string | undefined} Captured child stdout text.
- @return {PostUpgradeCliOutcome[] | undefined} Per-CLI entries in report order; undefined when unparseable.
- @note Complexity: O(n + m) with n report lines and m error strings.
- @satisfies REQ-133, REQ-135, REQ-166

### fn `export function runPostUpgradeInstall(options: Pick<ManagementCommandOptions, "home">, deps: PackageManagerDeps = {}` (L946-948)
- @brief Refreshes MCP registrations through the upgraded package after `--upgrade`.
- @details When at least one CLI is enabled in the persisted settings, spawns
`mcp-google-api install` — the globally installed bin of the just-upgraded
package (`POST_UPGRADE_INSTALL_COMMAND`) — with captured child stdout
(stderr stays inherited so child diagnostics remain visible), so the
freshly upgraded package (not the running process, and never a stale npx
cache copy) re-synchronizes its MCP registrations into
every enabled CLI without echoing the child activity report (REQ-126). The captured payload is parsed into per-CLI outcomes;
missing or unparseable output falls back to the persisted enabled-CLI list
carrying the aggregate exit-code outcome (REQ-135). Spawn failures report
the manual command hint on stderr and map to exit code 1 (REQ-128). With
zero enabled CLIs the hook is a successful no-op with an empty CLI list.
- @param options {ManagementCommandOptions} `{ home }` scoping the settings read.
- @param deps {PackageManagerDeps} Optional spawner/logger overrides.
- @return {PostUpgradeInstallOutcome} Child exit code plus one outcome entry per processed CLI.
- @see loadCliSettings
- @see parsePostUpgradeCliOutcomes
- @satisfies REQ-126, REQ-128, REQ-133, REQ-135

### fn `const reportSpawnFailure = (message: string): PostUpgradeInstallOutcome =>` (L956-960)

### fn `export function renderUpgradeSummary(previousVersion: string, updatedVersion: string, outcome: PostUpgradeInstallOutcome): string` (L998-1024)
- @brief Renders the human-readable `--upgrade` summary block.
- @details First line states the version transition `starting -> updated`;
the second line states the post-upgrade install outcome (success, failure
with exit code, or skip when no CLI is enabled); with processed CLIs it
appends one indented entry per CLI with its OK/FAILED result and the
reported server counts when known. Pure; deterministic text.
- @param previousVersion {string} Starting (pre-upgrade) package version.
- @param updatedVersion {string} Updated package version; `unknown` when the registry probe failed (REQ-134).
- @param outcome {PostUpgradeInstallOutcome} Post-upgrade install outcome.
- @return {string} Multi-line summary terminated by one trailing newline.
- @satisfies REQ-132, REQ-133, REQ-134

### fn `function resolveProbeLatestVersion(probe: LatestVersionProbe): string` (L1040-1045)
- @brief Maps one registry probe outcome to its latest-version text.
- @details Both registry-reached outcomes (`newer`, `current`) map to the
probe `latestVersion` — the version actually published on the registry —
so manual version reporting never substitutes the running version when the
published latest version is equal to, or older than, the installed one
(REQ-162, REQ-134). Every other outcome (`disabled`, `unknown-version`,
`error`) maps to `unknown` (REQ-164). Pure; never throws.
- @param probe {LatestVersionProbe} Logging-free registry probe outcome.
- @return {string} Latest npm-published version text, or `unknown`.
- @note Complexity: O(1). Pure; no side effects.
- @see probeLatestVersion
- @satisfies REQ-134, REQ-162, REQ-164

### fn `function renderVersionReportLine(label: string, value: string): string` (L1072-1074)
- @brief Renders one aligned label/value line of the `--ver`/`--version` report.
- @details Right-pads `label` with spaces to `VERSION_REPORT_LABEL_WIDTH`
characters, then appends ` : ` and the value, producing the exact REQ-120
report lines: `Current Installed : <version>` for the installed version
(REQ-192), `Latest @ NPMjs : <version>` for the npm-registry latest
(REQ-162), and `Latest @ GitHub : <version>` for the GitHub latest
release (REQ-163), whose failed-probe value renders as
`unknown (<reason>)` (REQ-181). Pure; never throws.
- @param label {string} Report label (`Current Installed`, `Latest @ NPMjs`, `Latest @ GitHub`); MUST be non-empty.
- @param value {string} Version text, or the `unknown` placeholder carrying the optional `(<reason>)` diagnostic suffix (REQ-164, REQ-181).
- @return {string} One report line without the trailing newline.
- @note Complexity: O(n) in label and value length. Pure; no side effects.
- @see resolveProbeLatestVersion
- @satisfies REQ-120, REQ-192, REQ-162, REQ-163, REQ-181

### fn `async function resolveUpdatedVersion(options: ManagementCommandOptions, deps: ManagementCommandDeps): Promise<string>` (L1093-1102)
- @brief Resolves the updated package version reported by the `--upgrade` summary.
- @details Runs one logging-free `probeLatestVersion` registry probe after the
upgrade child succeeds, forwarding the injected idle-check dependencies, and
delegates the outcome-to-version mapping to `resolveProbeLatestVersion`:
both `newer` and `current` map to the probed registry latest version (the
version installed by `npm install -g mcp-google-api@latest`, including a
downgrade), and every other outcome to `unknown` (REQ-134). Never throws.
Invoked by `runUpgradeCommand` after the package-update child succeeds.
- @param options {ManagementCommandOptions} Options carrying `currentVersion`.
- @param deps {ManagementCommandDeps} Optional idle-check dependency overrides.
- @return {Promise<string>} Updated version string; `unknown` when undeterminable.
- @note Complexity: one HTTP round-trip bounded by the probe timeout.
- @see probeLatestVersion
- @see resolveProbeLatestVersion
- @satisfies REQ-134

### fn `export async function runVersionCommand(options: ManagementCommandOptions, deps: ManagementCommandDeps = {}` (L1126-1128)
- @brief Handles `--ver`/`--version`: dual online probe plus three-line version report.
- @details Runs the npm packument-manifest probe (`probeLatestManifestVersion`,
abbreviated-manifest Accept header, latest resolved from `dist-tags.latest`,
REQ-179, REQ-180) and the GitHub releases probe (`probeLatestGitHubVersion`)
concurrently, both bypassing the idle cache gate (REQ-161: no cache read, no
cache write, no persisted `autoUpdate` gating), then writes exactly three
stdout lines rendered through `renderVersionReportLine` so the ` : `
separators column-align (REQ-120): `Current Installed : <version>`
(REQ-192), `Latest @ NPMjs : <version>` (REQ-162), and
`Latest @ GitHub : <version>` (REQ-163). Any undeterminable version
prints as `unknown` (REQ-164); a failed GitHub probe renders the third
line as `Latest @ GitHub : unknown (<reason>)` with
`<reason>` carrying the probe diagnostic message (REQ-181).
- @param options {ManagementCommandOptions} Options carrying `currentVersion`.
- @param deps {ManagementCommandDeps} Optional idle-check/GitHub-check/stdout overrides.
- @return {Promise<number>} Exit code 0.
- @see probeLatestManifestVersion
- @see probeLatestGitHubVersion
- @see resolveProbeLatestVersion
- @satisfies REQ-120, REQ-161, REQ-162, REQ-163, REQ-164, REQ-179, REQ-180, REQ-181, REQ-192

### fn `export async function runUpgradeCommand(options: ManagementCommandOptions, deps: ManagementCommandDeps = {}` (L1192-1194)
- @brief Handles `--upgrade`: channel selection, package reinstall, then refresh MCP registrations with a stdout summary.
- @details Develop channel (`options.channel === "develop"`, selected by the
`--develop` option or its equivalent `--dev` alias, REQ-170): skips the
registry comparison and the already-latest skip path entirely, always
proceeding with the tagged GitHub update (REQ-172). It first runs one
forced GitHub releases probe bypassing the idle cache gate (REQ-177); on
probe failure it prints a stderr diagnostic carrying the probe message and
returns 1 without spawning any child process (REQ-178); on success it runs
`buildDevelopUpgradeCommand(tag, version)` (REQ-171, REQ-225) installing the
release tarball asset of the probed tag, then the post-upgrade
install and summary with the probed latest GitHub release version as the
updated version (REQ-173). Default npm channel: unconditional flow with no
pre-upgrade version comparison (REQ-146): the update path runs the
package-update child via `runPackageUpdateCommand` with captured output
echoed on stderr; a non-zero exit carrying an ENOENT reify diagnostic
triggers the REQ-182 forced removal of the global package directory plus a
single update retry and, when that retry also fails, one bounded restore
child (REQ-183, REQ-226, REQ-227, REQ-229) while the retry exit code
propagates unchanged without
printing any summary; on success resolves the updated version via one
post-upgrade registry probe (REQ-134), runs the
captured-stdout post-upgrade install (REQ-126), prints the
human-readable stdout summary with starting version, updated version,
install outcome, and per-CLI entries (REQ-132, REQ-133), and returns the
post-upgrade install exit code. When `options.force` is true (`--force`,
REQ-187) the selected channel update child carries the package-manager
force flag — `npm install -g mcp-google-api@latest --force` on the npm
channel (REQ-188) and the appended npm `--force` flag on the develop
channel (REQ-189); without it the standard unforced update child runs
(REQ-190).
- @param options {ManagementCommandOptions} Options carrying `currentVersion`, `home`, `channel`, and `force`.
- @param deps {ManagementCommandDeps} Optional spawner/idle-check/stdout overrides.
- @return {Promise<number>} The upgrade exit code when non-zero, else the post-upgrade install exit code.
- @see probeLatestGitHubVersion
- @see runPackageManagerCommand
- @see runPackageUpdateCommand
- @see buildDevelopUpgradeCommand
- @see resolveUpdatedVersion
- @see runPostUpgradeInstall
- @see renderUpgradeSummary
- @satisfies REQ-125, REQ-126, REQ-132, REQ-133, REQ-134, REQ-135, REQ-146, REQ-170, REQ-171, REQ-172, REQ-173, REQ-177, REQ-178, REQ-182, REQ-183, REQ-187, REQ-188, REQ-189, REQ-190, REQ-225, REQ-226, REQ-227, REQ-229

### fn `export function runUninstallCommand(deps: ManagementCommandDeps = {}): number` (L1241-1243)
- @brief Handles `--uninstall`: remove the globally installed package.
- @details Runs `npm uninstall -g mcp-google-api` with inherited stdio and
returns the child exit code (spawn failures map to 1 with the manual
command hint, REQ-127, REQ-128). Managed MCP removal stays the
responsibility of the existing `uninstall` subcommand.
- @param deps {ManagementCommandDeps} Optional spawner/logger overrides.
- @return {number} Child exit code, or 1 when spawning failed.
- @see runPackageManagerCommand
- @satisfies REQ-127

### fn `export async function runManagementCommand(command: ManagementCommandName, options: ManagementCommandOptions, deps: ManagementCommandDeps = {}` (L1261-1264)
- @brief Dispatches one management command to its handler.
- @details Single dispatch surface for the CLI entry intercept:
`--ver`/`--version` -> `runVersionCommand` (async); `--upgrade` ->
`runUpgradeCommand` (honoring the forwarded develop-channel option and the
forwarded `--force` forced-reinstall option, REQ-187); `--uninstall` ->
`runUninstallCommand`.
- @param command {ManagementCommandName} Canonical management command name.
- @param options {ManagementCommandOptions} Options carrying version, home, upgrade channel, and force.
- @param deps {ManagementCommandDeps} Optional dependency overrides.
- @return {Promise<number>} Handler exit code suitable for `process.exitCode`.
- @see runVersionCommand
- @see runUpgradeCommand
- @see runUninstallCommand
- @satisfies PRJ-003, REQ-120, REQ-125, REQ-126, REQ-127, REQ-132, REQ-133, REQ-134, REQ-135, REQ-170, REQ-187

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`green`|fn||61-161|const green = (text: string): string => `${ANSI_GREEN}${t...|
|`red`|fn||68-161|const red = (text: string): string => `${ANSI_RED}${text}...|
|`buildDevelopUpgradeCommand`|fn||153-161|export function buildDevelopUpgradeCommand(tag: string, v...|
|`PostUpgradeCliOutcome`|iface||196-203|export interface PostUpgradeCliOutcome|
|`PostUpgradeInstallOutcome`|iface||210-215|export interface PostUpgradeInstallOutcome|
|`VersionIdleCache`|iface||222-231|export interface VersionIdleCache|
|`IdleFsDeps`|iface||238-245|export interface IdleFsDeps|
|`IdleCheckDeps`|iface||252-261|export interface IdleCheckDeps extends AutoUpdateCheckerDeps|
|`IdleCheckStatus`|type||264||
|`IdleCheckResult`|iface||278-291|export interface IdleCheckResult|
|`resolveIdleCachePath`|fn||302-304|export function resolveIdleCachePath(home?: string): string|
|`loadIdleCache`|fn||315-339|export function loadIdleCache(cachePath: string, fs: Idle...|
|`isFiniteNumber`|fn||324-335|const isFiniteNumber = (value: unknown): value is number =>|
|`persistIdleCache`|fn||356-360|export function persistIdleCache(cachePath: string, lastS...|
|`toIso`|fn||363-370|const toIso = (epoch: number | undefined): string | null =>|
|`checkVersionIdle`|fn||403-461|export async function checkVersionIdle(deps: IdleCheckDep...|
|`ManagementCommandName`|type||464||
|`UpgradeChannel`|type||475||
|`GlobalPackageTreeFs`|iface||484-491|export interface GlobalPackageTreeFs|
|`PackageManagerDeps`|iface||501-510|export interface PackageManagerDeps|
|`ManagementCommandOptions`|iface||523-532|export interface ManagementCommandOptions|
|`ManagementCommandDeps`|iface||539-546|export interface ManagementCommandDeps extends PackageMan...|
|`parseManagementCommand`|fn||562-592|export function parseManagementCommand(args: readonly str...|
|`parseUpgradeChannel`|fn||605-607|export function parseUpgradeChannel(args: readonly string...|
|`parseUpgradeForce`|fn||621-623|export function parseUpgradeForce(args: readonly string[]...|
|`runPackageManagerCommand`|fn||644-646|export function runPackageManagerCommand(command: readonl...|
|`reportSpawnFailure`|fn||650-654|const reportSpawnFailure = (message: string): number =>|
|`toStreamText`|fn||688-690|function toStreamText(value: string | Buffer | undefined)...|
|`resolveGlobalPackageDir`|fn||706-731|export function resolveGlobalPackageDir(deps: PackageMana...|
|`purgeGlobalPackageTree`|fn||749-777|export function purgeGlobalPackageTree(deps: PackageManag...|
|`runCapturedPackageManagerCommand`|fn||799-833|function runCapturedPackageManagerCommand(command: readon...|
|`reportSpawnFailure`|fn||805-809|const reportSpawnFailure = (message: string): { code: num...|
|`runPackageUpdateCommand`|fn||858-878|function runPackageUpdateCommand(command: readonly string...|
|`parsePostUpgradeCliOutcomes`|fn||894-924|function parsePostUpgradeCliOutcomes(raw: string | undefi...|
|`runPostUpgradeInstall`|fn||946-948|export function runPostUpgradeInstall(options: Pick<Manag...|
|`reportSpawnFailure`|fn||956-960|const reportSpawnFailure = (message: string): PostUpgrade...|
|`renderUpgradeSummary`|fn||998-1024|export function renderUpgradeSummary(previousVersion: str...|
|`resolveProbeLatestVersion`|fn||1040-1045|function resolveProbeLatestVersion(probe: LatestVersionPr...|
|`renderVersionReportLine`|fn||1072-1074|function renderVersionReportLine(label: string, value: st...|
|`resolveUpdatedVersion`|fn||1093-1102|async function resolveUpdatedVersion(options: ManagementC...|
|`runVersionCommand`|fn||1126-1128|export async function runVersionCommand(options: Manageme...|
|`runUpgradeCommand`|fn||1192-1194|export async function runUpgradeCommand(options: Manageme...|
|`runUninstallCommand`|fn||1241-1243|export function runUninstallCommand(deps: ManagementComma...|
|`runManagementCommand`|fn||1261-1264|export async function runManagementCommand(command: Manag...|


---

## Traceability Index (SRS -> Symbols)

| Requirement ID | Symbols |
|---|---|
| **CTN-003** | `src/cli.ts:handleUndispatchedEntry (L1160)` |
| **DES-005** | `src/utils/apiKeyManager.ts:ApiKeyManager (L13)`, `src/utils/apiKeyManager.ts:getApiKey (L60)` |
| **DES-006** | `src/utils/apiKeyManager.ts:ApiKeyManager (L13)`, `src/utils/apiKeyManager.ts:setDefaultApiKey (L46)`, `src/utils/requestContext.ts:getCurrentApiKey (L26)`, `src/utils/requestContext.ts:runWithContext (L40)` |
| **DES-015** | `src/utils/configResolver.ts:resolveRuntimeConfig (L81)` |
| **DES-016** | `src/utils/configResolver.ts:maskSecret (L135)`, `src/utils/configResolver.ts:describeRuntimeConfig (L168)` |
| **DES-017** | `src/utils/cliTargets.ts (file)` |
| **DES-018** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L55)`, `src/utils/cliSettings.ts:resolveCliSettingsPath (L66)`, `src/utils/cliSettings.ts:readCliSettingsDocument (L148)`, `src/utils/cliSettings.ts:bootstrapCliSettings (L186)`, `src/utils/cliSettings.ts:loadCliSettings (L234)`, `src/utils/cliSettings.ts:saveCliSettings (L286)`, `src/utils/configCli.ts:loadConfigurationForRead (L231)`, `src/utils/configSchema.ts:ConfigDocument (L41)` |
| **DES-019** | `src/utils/cliTargets.ts (file)`, `src/utils/cliTargets.ts:writeJsonConfig (L262)`, `src/utils/cliTargets.ts:writeJsonMcpServerEntry (L470)`, `src/utils/cliTargets.ts:removeJsonMcpServerEntry (L504)`, `src/utils/cliTargets.ts:writeTomlMcpServerSection (L645)`, `src/utils/cliTargets.ts:removeTomlMcpServerSection (L670)`, `src/utils/cliTargets.ts:applyServerRegistration (L880)` |
| **DES-021** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:resolveCliSettingsPath (L66)`, `src/utils/cliSettings.ts:loadCliSettings (L234)`, `src/utils/cliSettings.ts:saveCliSettings (L286)` |
| **DES-023** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L55)`, `src/utils/cliSettings.ts:loadCliSettings (L234)`, `src/utils/cliSettings.ts:loadConfiguredApiKey (L264)`, `src/utils/cliSettings.ts:saveCliSettings (L286)` |
| **DES-024** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L55)`, `src/utils/cliSettings.ts:loadCliSettings (L234)`, `src/utils/cliSettings.ts:saveCliSettings (L286)` |
| **DES-025** | `src/utils/cliSettings.ts:CliSettings (L55)`, `src/utils/cliSettings.ts:readCliSettingsDocument (L148)`, `src/utils/configCli.ts (file)`, `src/utils/configSchema.ts (file)`, `src/utils/configSchema.ts:ConfigParameterType (L32)`, `src/utils/configSchema.ts:ConfigDocument (L41)`, `src/utils/configSchema.ts:ConfigParameter (L57)`, `src/utils/configSchema.ts:ConfigSection (L71)`, `src/utils/configSchema.ts:ConfigPathOperation (L174)`, `src/utils/configSchema.ts:ConfigPathTarget (L183)` |
| **DES-026** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:saveCliSettings (L286)` |
| **DES-027** | `src/utils/configRenderer.ts (file)`, `src/utils/configView.ts (file)` |
| **DES-028** | `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:runConfigCommandIfMatched (L476)` |
| **DES-029** | `src/utils/configSchema.ts (file)`, `src/utils/configView.ts (file)` |
| **DES-030** | `src/utils/installedLauncher.ts (file)`, `src/utils/installedLauncher.ts:InstalledLauncherDeps (L43)`, `src/utils/installedLauncher.ts:resolveInstalledLauncher (L158)` |
| **DES-031** | `src/utils/installedLauncher.ts:resolveUserHome (L65)`, `src/utils/installedLauncher.ts:toHomeReference (L85)`, `src/utils/installedLauncher.ts:resolveInstalledLauncher (L158)` |
| **LIM-010** | `src/utils/cliInstaller.ts:entryForTarget (L119)`, `src/utils/installedLauncher.ts:resolveInstalledLauncher (L158)`, `src/utils/installedLauncher.ts:toAbsoluteRegistration (L204)` |
| **PKG-035** | `src/index.ts (file)` |
| **PKG-129** | `src/index.ts (file)` |
| **PRJ-003** | `src/cli.ts:isEntryMainModule (L1104)`, `src/utils/upgradeManager.ts:parseManagementCommand (L562)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **PRJ-006** | `src/config.ts:filterTools (L187)`, `src/utils/configResolver.ts:resolveEnabledToolNames (L255)` |
| **PRJ-009** | `src/utils/toolProfiles.ts:getToolProfile (L107)`, `src/utils/toolProfiles.ts:describeToolsProfile (L133)` |
| **PRJ-010** | `src/cli.ts:runSnippetCommand (L633)`, `src/utils/clientSnippets.ts:renderClientSnippet (L70)` |
| **PRJ-015** | `src/utils/cliInstaller.ts (file)` |
| **PRJ-023** | `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:ConfigAction (L44)`, `src/utils/configCli.ts:ConfigCommandInvocation (L59)`, `src/utils/configCli.ts:parseConfigCommand (L159)`, `src/utils/configCli.ts:runConfigCommandInvocation (L446)`, `src/utils/configCli.ts:runConfigCommandIfMatched (L476)` |
| **REQ-008** | `src/cli.ts:startServer (L76)`, `src/cli.ts:buildServerCommandOptions (L1334)`, `src/core/BaseMcpServer.ts:startHttpServer (L90)`, `src/utils/configResolver.ts:resolveRuntimeConfig (L81)` |
| **REQ-009** | `src/cli.ts:startServer (L76)`, `src/utils/configResolver.ts:validateHttpEndpoint (L220)` |
| **REQ-010** | `src/config.ts:filterTools (L187)`, `src/utils/configResolver.ts:resolveEnabledToolNames (L255)` |
| **REQ-011** | `src/config.ts:filterTools (L187)`, `src/utils/configResolver.ts:resolveEnabledToolNames (L255)` |
| **REQ-012** | `src/config.ts:filterTools (L187)`, `src/utils/configResolver.ts:resolveEnabledToolNames (L255)` |
| **REQ-015** | `src/cli.ts:handleUndispatchedEntry (L1160)`, `src/index.ts (file)` |
| **REQ-016** | `src/utils/apiKeyManager.ts:ApiKeyManager (L13)`, `src/utils/apiKeyManager.ts:getApiKey (L60)` |
| **REQ-017** | `src/utils/apiKeyManager.ts:ApiKeyManager (L13)`, `src/utils/apiKeyManager.ts:getApiKey (L60)` |
| **REQ-018** | `src/utils/apiKeyManager.ts:ApiKeyManager (L13)`, `src/utils/apiKeyManager.ts:getApiKey (L60)`, `src/utils/requestContext.ts:getCurrentApiKey (L26)` |
| **REQ-019** | `src/utils/apiKeyManager.ts:ApiKeyManager (L13)` |
| **REQ-020** | `src/utils/apiKeyManager.ts:ApiKeyManager (L13)`, `src/utils/apiKeyManager.ts:isValidApiKeyFormat (L103)` |
| **REQ-070** | `src/cli.ts:runDoctor (L518)` |
| **REQ-071** | `src/cli.ts:runDoctor (L518)` |
| **REQ-072** | `src/cli.ts:runDoctor (L518)` |
| **REQ-079** | `src/cli.ts:buildServerCommandOptions (L1334)`, `src/cli.ts:runServerCommand (L1381)` |
| **REQ-080** | `src/cli.ts:runServerCommand (L1381)` |
| **REQ-082** | `src/cli.ts:runServerCommand (L1381)`, `src/utils/autoUpdate.ts:probeLatestVersion (L120)`, `src/utils/autoUpdate.ts:checkForUpdates (L305)` |
| **REQ-083** | `src/utils/autoUpdate.ts:probeLatestVersion (L120)`, `src/utils/autoUpdate.ts:isAutoUpdateDisabled (L244)`, `src/utils/autoUpdate.ts:checkForUpdates (L305)` |
| **REQ-084** | `src/utils/autoUpdate.ts:isNewerVersion (L263)`, `src/utils/autoUpdate.ts:checkForUpdates (L305)` |
| **REQ-085** | `src/utils/autoUpdate.ts:checkForUpdates (L305)` |
| **REQ-089** | `src/cli.ts:runDoctor (L518)`, `src/utils/configResolver.ts:maskSecret (L135)`, `src/utils/configResolver.ts:describeRuntimeConfig (L168)`, `src/utils/configResolver.ts:formatConfigDiagnostics (L191)` |
| **REQ-090** | `src/cli.ts:runDoctor (L518)`, `src/utils/toolProfiles.ts:describeToolsProfile (L133)` |
| **REQ-091** | `src/cli.ts:parseDoctorProbes (L459)`, `src/cli.ts:runDoctor (L518)` |
| **REQ-092** | `src/cli.ts:runSnippetCommand (L633)`, `src/utils/clientSnippets.ts:renderClientSnippet (L70)` |
| **REQ-093** | `src/cli.ts:runSnippetCommand (L633)`, `src/utils/clientSnippets.ts:renderClientSnippet (L70)` |
| **REQ-094** | `src/cli.ts:describeUndispatchedServerStart (L1132)`, `src/cli.ts:handleUndispatchedEntry (L1160)` |
| **REQ-095** | `src/cli.ts:runServerCommand (L1381)`, `src/core/BaseMcpServer.ts:startHttpServer (L90)` |
| **REQ-096** | `src/cli.ts:startServer (L76)`, `src/cli.ts:createShutdownHandler (L150)`, `src/cli.ts:installShutdownHandlers (L176)`, `src/core/BaseMcpServer.ts:stopHttpServer (L217)` |
| **REQ-110** | `src/cli.ts:runEnableDisableCliCommand (L670)`, `src/utils/cliTargets.ts (file)`, `src/utils/cliTargets.ts:resolveCliTarget (L222)`, `src/utils/cliTargets.ts:supportedCliNames (L231)` |
| **REQ-111** | `src/cli.ts:runEnableDisableCliCommand (L670)` |
| **REQ-112** | `src/utils/cliTargets.ts (file)`, `src/utils/cliTargets.ts:writeJsonMcpServerEntry (L470)`, `src/utils/cliTargets.ts:writeTomlMcpServerSection (L645)`, `src/utils/cliTargets.ts:applyServerRegistration (L880)` |
| **REQ-114** | `src/cli.ts:runInstallUninstallCommand (L1012)`, `src/utils/cliInstaller.ts (file)`, `src/utils/cliInstaller.ts:ServerRegistrationEntry (L54)`, `src/utils/cliInstaller.ts:buildServerRegistration (L93)`, `src/utils/cliInstaller.ts:installEnabledCliResources (L145)`, `src/utils/cliTargets.ts (file)`, `src/utils/cliTargets.ts:serializeRegistrationEntry (L410)`, `src/utils/cliTargets.ts:applyServerRegistration (L880)`, `src/utils/installedLauncher.ts (file)`, `src/utils/installedLauncher.ts:InstalledLauncherDeps (L43)`, `src/utils/installedLauncher.ts:InstalledLauncherResolution (L106)`, `src/utils/installedLauncher.ts:resolveInstalledLauncher (L158)` |
| **REQ-115** | `src/cli.ts:runInstallUninstallCommand (L1012)`, `src/utils/cliInstaller.ts (file)`, `src/utils/cliInstaller.ts:uninstallEnabledCliResources (L176)`, `src/utils/cliTargets.ts:removeJsonMcpServerEntry (L504)`, `src/utils/cliTargets.ts:removeTomlMcpServerSection (L670)`, `src/utils/cliTargets.ts:applyServerRegistration (L880)` |
| **REQ-116** | `src/cli.ts:runInstallUninstallCommand (L1012)`, `src/utils/cliInstaller.ts (file)`, `src/utils/cliInstaller.ts:CliOperationSummary (L34)`, `src/utils/cliInstaller.ts:installEnabledCliResources (L145)`, `src/utils/cliInstaller.ts:uninstallEnabledCliResources (L176)` |
| **REQ-117** | `src/cli.ts:runShowCommand (L1067)`, `src/utils/cliShow.ts (file)`, `src/utils/cliShow.ts:buildCliRows (L124)`, `src/utils/cliShow.ts:buildCliShowReport (L204)` |
| **REQ-118** | `src/cli.ts:runShowCommand (L1067)`, `src/utils/cliShow.ts (file)`, `src/utils/cliShow.ts:buildInstallRows (L150)`, `src/utils/cliShow.ts:buildCliShowReport (L204)`, `src/utils/installedLauncher.ts:formatServerRegistration (L319)` |
| **REQ-119** | `src/cli.ts:runInstallUninstallCommand (L1012)`, `src/cli.ts:runShowCommand (L1067)`, `src/utils/cliShow.ts (file)`, `src/utils/cliShow.ts:buildCliShowReport (L204)` |
| **REQ-120** | `src/utils/upgradeManager.ts:checkVersionIdle (L403)`, `src/utils/upgradeManager.ts:parseManagementCommand (L562)`, `src/utils/upgradeManager.ts:renderVersionReportLine (L1072)`, `src/utils/upgradeManager.ts:runVersionCommand (L1126)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-121** | `src/utils/upgradeManager.ts:resolveIdleCachePath (L302)`, `src/utils/upgradeManager.ts:checkVersionIdle (L403)` |
| **REQ-122** | `src/utils/upgradeManager.ts:resolveIdleCachePath (L302)`, `src/utils/upgradeManager.ts:loadIdleCache (L315)`, `src/utils/upgradeManager.ts:persistIdleCache (L356)`, `src/utils/upgradeManager.ts:checkVersionIdle (L403)` |
| **REQ-123** | `src/utils/upgradeManager.ts:checkVersionIdle (L403)` |
| **REQ-124** | `src/utils/upgradeManager.ts:checkVersionIdle (L403)` |
| **REQ-125** | `src/utils/upgradeManager.ts:parseManagementCommand (L562)`, `src/utils/upgradeManager.ts:runPackageManagerCommand (L644)`, `src/utils/upgradeManager.ts:runCapturedPackageManagerCommand (L799)`, `src/utils/upgradeManager.ts:runPackageUpdateCommand (L858)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-126** | `src/utils/upgradeManager.ts:runPostUpgradeInstall (L946)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-127** | `src/utils/upgradeManager.ts:parseManagementCommand (L562)`, `src/utils/upgradeManager.ts:runPackageManagerCommand (L644)`, `src/utils/upgradeManager.ts:runUninstallCommand (L1241)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-128** | `src/utils/upgradeManager.ts:runPackageManagerCommand (L644)`, `src/utils/upgradeManager.ts:runCapturedPackageManagerCommand (L799)`, `src/utils/upgradeManager.ts:runPostUpgradeInstall (L946)` |
| **REQ-132** | `src/utils/upgradeManager.ts:renderUpgradeSummary (L998)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-133** | `src/utils/upgradeManager.ts:parsePostUpgradeCliOutcomes (L894)`, `src/utils/upgradeManager.ts:runPostUpgradeInstall (L946)`, `src/utils/upgradeManager.ts:renderUpgradeSummary (L998)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-134** | `src/utils/upgradeManager.ts:renderUpgradeSummary (L998)`, `src/utils/upgradeManager.ts:resolveProbeLatestVersion (L1040)`, `src/utils/upgradeManager.ts:resolveUpdatedVersion (L1093)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-135** | `src/utils/upgradeManager.ts:parsePostUpgradeCliOutcomes (L894)`, `src/utils/upgradeManager.ts:runPostUpgradeInstall (L946)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-136** | `src/cli.ts:runApiKeyCommand (L717)` |
| **REQ-137** | `src/cli.ts:runApiKeyCommand (L717)` |
| **REQ-138** | `src/cli.ts:runApiKeyCommand (L717)` |
| **REQ-139** | `src/cli.ts:runApiKeyCommand (L717)` |
| **REQ-142** | `src/cli.ts:runServerCommand (L1381)`, `src/utils/apiKeyManager.ts:setDefaultApiKey (L46)`, `src/utils/cliSettings.ts:isUnsetApiKey (L202)`, `src/utils/cliSettings.ts:loadConfiguredApiKey (L264)`, `src/utils/requestContext.ts:getCurrentApiKey (L26)` |
| **REQ-143** | `src/cli.ts:runServerCommand (L1381)` |
| **REQ-146** | `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-148** | `src/cli.ts:runAutoUpdateCommand (L787)` |
| **REQ-149** | `src/cli.ts:runAutoUpdateCommand (L787)` |
| **REQ-150** | `src/cli.ts:runAutoUpdateCommand (L787)` |
| **REQ-151** | `src/cli.ts:runAutoUpdateCommand (L787)` |
| **REQ-161** | `src/utils/autoUpdate.ts:probeLatestManifestVersion (L183)`, `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:runVersionCommand (L1126)` |
| **REQ-162** | `src/utils/upgradeManager.ts:resolveProbeLatestVersion (L1040)`, `src/utils/upgradeManager.ts:renderVersionReportLine (L1072)`, `src/utils/upgradeManager.ts:runVersionCommand (L1126)` |
| **REQ-163** | `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:renderVersionReportLine (L1072)`, `src/utils/upgradeManager.ts:runVersionCommand (L1126)` |
| **REQ-164** | `src/utils/upgradeManager.ts:resolveProbeLatestVersion (L1040)`, `src/utils/upgradeManager.ts:runVersionCommand (L1126)` |
| **REQ-165** | `src/cli.ts:startServer (L76)`, `src/cli.ts:runServerCommand (L1381)` |
| **REQ-166** | `src/cli.ts:runInstallUninstallCommand (L1012)`, `src/utils/cliInstaller.ts:CliOperationSummary (L34)`, `src/utils/upgradeManager.ts:parsePostUpgradeCliOutcomes (L894)` |
| **REQ-167** | `src/cli.ts:runToolsCommand (L832)`, `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L55)`, `src/utils/cliSettings.ts:loadCliSettings (L234)`, `src/utils/cliSettings.ts:saveCliSettings (L286)` |
| **REQ-168** | `src/cli.ts:runHostCommand (L889)`, `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L55)`, `src/utils/cliSettings.ts:loadCliSettings (L234)`, `src/utils/cliSettings.ts:saveCliSettings (L286)` |
| **REQ-169** | `src/cli.ts:runPortCommand (L925)`, `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L55)`, `src/utils/cliSettings.ts:loadCliSettings (L234)`, `src/utils/cliSettings.ts:saveCliSettings (L286)` |
| **REQ-170** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L153)`, `src/utils/upgradeManager.ts:UpgradeChannel (L475)`, `src/utils/upgradeManager.ts:parseManagementCommand (L562)`, `src/utils/upgradeManager.ts:parseUpgradeChannel (L605)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-171** | `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L153)`, `src/utils/upgradeManager.ts:UpgradeChannel (L475)`, `src/utils/upgradeManager.ts:runCapturedPackageManagerCommand (L799)`, `src/utils/upgradeManager.ts:runPackageUpdateCommand (L858)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-172** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L153)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-173** | `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-177** | `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L153)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-178** | `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-179** | `src/utils/autoUpdate.ts:probeLatestManifestVersion (L183)`, `src/utils/upgradeManager.ts:runVersionCommand (L1126)` |
| **REQ-180** | `src/utils/autoUpdate.ts:probeLatestManifestVersion (L183)`, `src/utils/upgradeManager.ts:runVersionCommand (L1126)` |
| **REQ-181** | `src/utils/autoUpdate.ts:readGitHubErrorDetail (L393)`, `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:renderVersionReportLine (L1072)`, `src/utils/upgradeManager.ts:runVersionCommand (L1126)` |
| **REQ-182** | `src/utils/upgradeManager.ts:runPackageUpdateCommand (L858)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-183** | `src/utils/upgradeManager.ts:runPackageUpdateCommand (L858)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-184** | `src/cli.ts:runEnableDisableCliCommand (L670)` |
| **REQ-185** | `src/utils/cliShow.ts (file)`, `src/utils/cliShow.ts:renderAsciiTable (L89)` |
| **REQ-186** | `src/utils/cliShow.ts (file)`, `src/utils/cliShow.ts:renderAsciiTable (L89)` |
| **REQ-187** | `src/utils/upgradeManager.ts:parseManagementCommand (L562)`, `src/utils/upgradeManager.ts:parseUpgradeForce (L621)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)`, `src/utils/upgradeManager.ts:runManagementCommand (L1261)` |
| **REQ-188** | `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-189** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L153)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-190** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L153)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-192** | `src/utils/upgradeManager.ts:renderVersionReportLine (L1072)`, `src/utils/upgradeManager.ts:runVersionCommand (L1126)` |
| **REQ-193** | `src/utils/cliSettings.ts:CliSettings (L55)`, `src/utils/configSchema.ts (file)`, `src/utils/configSchema.ts:ConfigDocument (L41)`, `src/utils/configSchema.ts:ConfigParameter (L57)`, `src/utils/configSchema.ts:ConfigSection (L71)` |
| **REQ-194** | `src/utils/configCli.ts:runConfigGetCommand (L348)`, `src/utils/configSchema.ts (file)`, `src/utils/configSchema.ts:ConfigPathOperation (L174)`, `src/utils/configSchema.ts:ConfigPathTarget (L183)`, `src/utils/configSchema.ts:parseConfigPath (L296)` |
| **REQ-195** | `src/utils/configSchema.ts:ConfigPathResult (L197)`, `src/utils/configSchema.ts:parseIndexToken (L272)`, `src/utils/configSchema.ts:parseConfigPath (L296)` |
| **REQ-196** | `src/utils/configCli.ts:runConfigSetCommand (L378)`, `src/utils/configCli.ts:runConfigUnsetCommand (L413)`, `src/utils/configSchema.ts:parseIndexToken (L272)`, `src/utils/configSchema.ts:readConfigValue (L616)`, `src/utils/configSchema.ts:applyConfigSet (L658)`, `src/utils/configSchema.ts:applyConfigUnset (L750)` |
| **REQ-197** | `src/utils/configSchema.ts:describeIndexRangeError (L382)`, `src/utils/configSchema.ts:readConfigValue (L616)`, `src/utils/configSchema.ts:applyConfigSet (L658)`, `src/utils/configSchema.ts:applyConfigUnset (L750)` |
| **REQ-198** | `src/utils/configSchema.ts:ConfigParameterType (L32)`, `src/utils/configSchema.ts:ConfigPathOperation (L174)`, `src/utils/configSchema.ts:parseConfigPath (L296)`, `src/utils/configSchema.ts:readConfigValue (L616)`, `src/utils/configSchema.ts:applyConfigUnset (L750)`, `src/utils/configView.ts:buildConfigPrintView (L310)`, `src/utils/configView.ts:buildConfigInfoView (L354)` |
| **REQ-199** | `src/utils/cliSettings.ts:bootstrapCliSettings (L186)`, `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:ConfigCommandOptions (L102)`, `src/utils/configCli.ts:loadConfigurationForRead (L231)`, `src/utils/configCli.ts:loadConfigurationForWrite (L252)`, `src/utils/configCli.ts:runConfigPrintRawCommand (L320)` |
| **REQ-200** | `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:runConfigPrintCommand (L285)`, `src/utils/configView.ts (file)`, `src/utils/configView.ts:buildPrintSectionNode (L111)`, `src/utils/configView.ts:buildConfigPrintView (L310)` |
| **REQ-201** | `src/utils/configCli.ts:runConfigPrintCommand (L285)`, `src/utils/configView.ts (file)`, `src/utils/configView.ts:buildConfigInfoView (L354)` |
| **REQ-202** | `src/utils/configCli.ts:ConfigOutputStream (L82)`, `src/utils/configCli.ts:runConfigPrintRawCommand (L320)` |
| **REQ-203** | `src/utils/configCli.ts:runConfigGetCommand (L348)`, `src/utils/configSchema.ts:readConfigValue (L616)` |
| **REQ-204** | `src/utils/configCli.ts:runConfigSetCommand (L378)`, `src/utils/configSchema.ts:ConfigMutationResult (L217)`, `src/utils/configSchema.ts:parseConfigInput (L504)`, `src/utils/configSchema.ts:validateConfigDocument (L557)`, `src/utils/configSchema.ts:applyConfigSet (L658)` |
| **REQ-205** | `src/utils/configCli.ts:runConfigUnsetCommand (L413)`, `src/utils/configSchema.ts:ConfigMutationResult (L217)`, `src/utils/configSchema.ts:applyConfigUnset (L750)` |
| **REQ-206** | `src/utils/cliSettings.ts:readCliSettingsDocument (L148)`, `src/utils/cliSettings.ts:saveCliSettings (L286)`, `src/utils/configCli.ts:loadConfigurationForWrite (L252)`, `src/utils/configCli.ts:runConfigSetCommand (L378)`, `src/utils/configCli.ts:runConfigUnsetCommand (L413)`, `src/utils/configSchema.ts:ConfigParseResult (L207)`, `src/utils/configSchema.ts:validateConfigValue (L407)`, `src/utils/configSchema.ts:parseConfigInput (L504)`, `src/utils/configSchema.ts:validateConfigDocument (L557)` |
| **REQ-207** | `src/utils/configCli.ts:runConfigSetCommand (L378)`, `src/utils/configCli.ts:runConfigUnsetCommand (L413)`, `src/utils/configSchema.ts:ConfigPathTarget (L183)`, `src/utils/configSchema.ts:ConfigMutationResult (L217)` |
| **REQ-208** | `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:ConfigCommandParse (L71)`, `src/utils/configCli.ts:ConfigCommandStreams (L91)`, `src/utils/configCli.ts:parseConfigCommand (L159)`, `src/utils/configCli.ts:reportConfigFailure (L217)`, `src/utils/configCli.ts:runConfigGetCommand (L348)`, `src/utils/configCli.ts:runConfigCommandInvocation (L446)`, `src/utils/configCli.ts:runConfigCommandIfMatched (L476)`, `src/utils/configView.ts:ConfigViewResult (L57)` |
| **REQ-209** | `src/utils/configCli.ts:runConfigPrintCommand (L285)`, `src/utils/configRenderer.ts (file)`, `src/utils/configRenderer.ts:ConfigRenderNode (L33)`, `src/utils/configRenderer.ts:emitConfigNode (L230)`, `src/utils/configRenderer.ts:renderConfigTree (L260)` |
| **REQ-210** | `src/utils/configRenderer.ts (file)`, `src/utils/configRenderer.ts:ConfigDetail (L23)`, `src/utils/configRenderer.ts:ConfigRenderNode (L33)`, `src/utils/configRenderer.ts:escapeDetailText (L129)`, `src/utils/configRenderer.ts:emitConfigNode (L230)`, `src/utils/configRenderer.ts:renderConfigTree (L260)`, `src/utils/configView.ts:sectionHeading (L95)` |
| **REQ-211** | `src/utils/configSchema.ts:ConfigSection (L71)`, `src/utils/configView.ts:sectionHeading (L95)`, `src/utils/configView.ts:buildInfoSectionNode (L236)` |
| **REQ-212** | `src/utils/configCli.ts:runConfigPrintCommand (L285)`, `src/utils/configRenderer.ts:renderConfigTree (L260)`, `src/utils/configView.ts:buildConfigPrintView (L310)`, `src/utils/configView.ts:buildConfigInfoView (L354)` |
| **REQ-213** | `src/utils/configSchema.ts:formatConfigDisplayValue (L243)`, `src/utils/configView.ts:buildPrintSectionNode (L111)`, `src/utils/configView.ts:buildPrintParameterNode (L138)` |
| **REQ-214** | `src/utils/configView.ts:buildPrintSectionNode (L111)`, `src/utils/configView.ts:buildPrintParameterNode (L138)` |
| **REQ-215** | `src/utils/configSchema.ts:ConfigParameter (L57)`, `src/utils/configSchema.ts:describeConfigType (L257)`, `src/utils/configView.ts:quoteShellLiteral (L72)`, `src/utils/configView.ts:enabledAllowedValuesTable (L190)`, `src/utils/configView.ts:enabledToolsAllowedValuesTable (L216)`, `src/utils/configView.ts:buildInfoSectionNode (L236)`, `src/utils/configView.ts:buildInfoParameterNode (L258)` |
| **REQ-216** | `src/utils/configSchema.ts:parseConfigItem (L533)`, `src/utils/configSchema.ts:applyConfigSet (L658)`, `src/utils/configView.ts:quoteShellLiteral (L72)`, `src/utils/configView.ts:enabledAllowedValuesTable (L190)`, `src/utils/configView.ts:buildInfoParameterNode (L258)` |
| **REQ-217** | `src/utils/configRenderer.ts (file)`, `src/utils/configRenderer.ts:ConfigTable (L46)`, `src/utils/configRenderer.ts:codePointWidth (L76)`, `src/utils/configRenderer.ts:displayWidth (L111)`, `src/utils/configRenderer.ts:escapeDetailText (L129)`, `src/utils/configRenderer.ts:padCell (L158)`, `src/utils/configRenderer.ts:renderConfigTable (L178)`, `src/utils/configRenderer.ts:asConfigTableDetail (L282)` |
| **REQ-218** | `src/utils/configRenderer.ts:ConfigTable (L46)`, `src/utils/configRenderer.ts:renderConfigTable (L178)`, `src/utils/configRenderer.ts:asConfigTableDetail (L282)`, `src/utils/configSchema.ts:formatConfigDisplayValue (L243)`, `src/utils/configView.ts:buildPrintParameterNode (L138)` |
| **REQ-219** | `src/utils/configCli.ts:reportConfigFailure (L217)` |
| **REQ-221** | `src/utils/configCli.ts:createConfigSchemaContext (L139)`, `src/utils/configSchema.ts:ConfigSchemaContext (L163)`, `src/utils/configSchema.ts:validateConfigValue (L407)`, `src/utils/configSchema.ts:parseConfigItem (L533)`, `src/utils/configView.ts:enabledAllowedValuesTable (L190)` |
| **REQ-222** | `src/utils/configCli.ts:createConfigSchemaContext (L139)`, `src/utils/configSchema.ts:ConfigSchemaContext (L163)`, `src/utils/configSchema.ts:validateConfigValue (L407)`, `src/utils/configView.ts:enabledToolsAllowedValuesTable (L216)`, `src/utils/configView.ts:buildInfoParameterNode (L258)` |
| **REQ-224** | `src/cli.ts:wrapHelpText (L1209)`, `src/cli.ts:formatHelpEntry (L1249)` |
| **REQ-225** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L153)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-226** | `src/utils/upgradeManager.ts:GlobalPackageTreeFs (L484)`, `src/utils/upgradeManager.ts:resolveGlobalPackageDir (L706)`, `src/utils/upgradeManager.ts:purgeGlobalPackageTree (L749)`, `src/utils/upgradeManager.ts:runPackageUpdateCommand (L858)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-227** | `src/utils/upgradeManager.ts:resolveGlobalPackageDir (L706)`, `src/utils/upgradeManager.ts:purgeGlobalPackageTree (L749)`, `src/utils/upgradeManager.ts:runPackageUpdateCommand (L858)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-228** | `src/utils/upgradeManager.ts:runCapturedPackageManagerCommand (L799)` |
| **REQ-229** | `src/utils/upgradeManager.ts:runPackageUpdateCommand (L858)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L1192)` |
| **REQ-232** | `src/utils/cliInstaller.ts:buildServerRegistration (L93)`, `src/utils/cliInstaller.ts:installEnabledCliResources (L145)`, `src/utils/cliTargets.ts:isLegacyCommandArgsEntry (L378)`, `src/utils/cliTargets.ts:writeJsonMcpServerEntry (L470)`, `src/utils/cliTargets.ts:applyServerRegistration (L880)` |
| **REQ-233** | `src/utils/installedLauncher.ts (file)` |
| **REQ-234** | `src/utils/cliInstaller.ts:buildServerRegistration (L93)`, `src/utils/cliInstaller.ts:installEnabledCliResources (L145)`, `src/utils/installedLauncher.ts (file)`, `src/utils/installedLauncher.ts:resolveInstalledLauncher (L158)` |
| **REQ-235** | `src/cli.ts:resolveGlobalInstallLauncher (L965)`, `src/cli.ts:reportLauncherRefusal (L991)`, `src/utils/installedLauncher.ts (file)`, `src/utils/installedLauncher.ts:InstalledLauncherDeps (L43)`, `src/utils/installedLauncher.ts:describeEntrypointBinding (L233)` |
| **REQ-236** | `src/cli.ts:resolveGlobalInstallLauncher (L965)`, `src/cli.ts:reportLauncherRefusal (L991)`, `src/utils/cliInstaller.ts:buildServerRegistration (L93)`, `src/utils/cliInstaller.ts:installEnabledCliResources (L145)`, `src/utils/installedLauncher.ts (file)`, `src/utils/installedLauncher.ts:InstalledLauncherResolution (L106)`, `src/utils/installedLauncher.ts:resolveInstalledLauncher (L158)` |
| **REQ-237** | `src/utils/cliShow.ts:buildInstallRows (L150)`, `src/utils/cliShow.ts:resolveExpectedLauncher (L181)`, `src/utils/cliShow.ts:buildCliShowReport (L204)`, `src/utils/cliTargets.ts:decodeRegistrationEntry (L431)`, `src/utils/cliTargets.ts:StoredServerRegistration (L767)`, `src/utils/cliTargets.ts:readStoredServerRegistration (L787)`, `src/utils/cliTargets.ts:readServerRegistration (L830)`, `src/utils/cliTargets.ts:isServerRegistered (L848)`, `src/utils/installedLauncher.ts (file)`, `src/utils/installedLauncher.ts:compareServerRegistration (L278)`, `src/utils/installedLauncher.ts:formatServerRegistration (L319)` |
| **REQ-238** | `src/cli.ts:resolveGlobalInstallLauncher (L965)`, `src/utils/cliInstaller.ts (file)`, `src/utils/cliInstaller.ts:ServerRegistrationEntry (L54)`, `src/utils/cliInstaller.ts:buildServerRegistration (L93)`, `src/utils/cliInstaller.ts:entryForTarget (L119)`, `src/utils/cliInstaller.ts:installEnabledCliResources (L145)`, `src/utils/installedLauncher.ts (file)`, `src/utils/installedLauncher.ts:resolveUserHome (L65)`, `src/utils/installedLauncher.ts:toHomeReference (L85)`, `src/utils/installedLauncher.ts:InstalledLauncherResolution (L106)`, `src/utils/installedLauncher.ts:toHomeReferencedRegistration (L128)`, `src/utils/installedLauncher.ts:resolveInstalledLauncher (L158)`, `src/utils/installedLauncher.ts:toAbsoluteRegistration (L204)` |
| **REQ-239** | `src/utils/installedLauncher.ts:toHomeReference (L85)`, `src/utils/installedLauncher.ts:toHomeReferencedRegistration (L128)`, `src/utils/installedLauncher.ts:resolveInstalledLauncher (L158)` |
| **REQ-240** | `src/utils/cliShow.ts:buildCliRows (L124)`, `src/utils/cliShow.ts:buildInstallRows (L150)`, `src/utils/installedLauncher.ts:resolveUserHome (L65)`, `src/utils/installedLauncher.ts:toHomeReference (L85)`, `src/utils/installedLauncher.ts:formatServerRegistration (L319)` |
| **REQ-241** | `src/utils/cliShow.ts:buildInstallRows (L150)`, `src/utils/cliTargets.ts:decodeRegistrationEntry (L431)`, `src/utils/cliTargets.ts:readStoredServerRegistration (L787)`, `src/utils/cliTargets.ts:readServerRegistration (L830)`, `src/utils/installedLauncher.ts:compareServerRegistration (L278)` |
| **REQ-242** | `src/utils/cliShow.ts:renderAsciiTable (L89)`, `src/utils/configRenderer.ts:renderConfigTable (L178)` |
| **REQ-243** | `src/utils/cliShow.ts:renderAsciiTable (L89)`, `src/utils/configRenderer.ts:renderConfigTable (L178)` |
