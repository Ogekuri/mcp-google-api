# Files Structure
```
.
└── src
    ├── assets
    │   └── iconAssets.ts
    ├── cli.ts
    ├── config.ts
    ├── core
    │   └── BaseMcpServer.ts
    ├── index.ts
    ├── services
    │   ├── MapsPlatformService.ts
    │   ├── NewPlacesService.ts
    │   ├── PlacesSearcher.ts
    │   ├── RoutesService.ts
    │   └── toolclass.ts
    ├── tools
    │   └── maps
    │       ├── airQuality.ts
    │       ├── areaInsights.ts
    │       ├── autocomplete.ts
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
    │       ├── validateAddress.ts
    │       └── weather.ts
    └── utils
        ├── apiKeyManager.ts
        ├── autoUpdate.ts
        ├── cliSettings.ts
        ├── clientSnippets.ts
        ├── cloudflareAccess.ts
        ├── concurrency.ts
        ├── configCli.ts
        ├── configRenderer.ts
        ├── configResolver.ts
        ├── configSchema.ts
        ├── configView.ts
        ├── httpResilience.ts
        ├── logger.ts
        ├── mcpManifest.ts
        ├── requestContext.ts
        ├── serviceManager.ts
        ├── serviceRuntime.ts
        ├── serviceUpdater.ts
        ├── toolProfiles.ts
        └── upgradeManager.ts
```

# iconAssets.ts | TypeScript | 222L | 4 symbols | 0 imports | 23 comments
> Path: `src/assets/iconAssets.ts`

## Definitions

### iface `export interface IconAssetEntry` (L12-23)
- @brief Metadata and embedded base64 payload for a single runtime icon asset.

### iface `export interface ResolvedIconAsset` (L26-37)
- @brief Decoded runtime icon asset ready for HTTP response transmission.

### iface `export interface McpIconDescriptor` (L40-47)
- @brief MCP `Implementation.icons` entry compatible with `@modelcontextprotocol/sdk`.

### fn `export function getIconAsset(filename: string): ResolvedIconAsset | undefined` (L159-177)
- @brief Resolves an embedded runtime icon asset by filename with memoized `Buffer` decoding.
- @details Uses own-property lookup against `ICON_ASSET_REGISTRY` so inherited prototype
keys never resolve. Decodes base64 once per filename and caches the resulting `Buffer`.
Complexity: O(1) amortized (O(n) on first decode per filename).
- @param filename {string} Requested icon filename (e.g. `"favicon.ico"`, `"icon-192x192.png"`).
- @return {ResolvedIconAsset | undefined} Cached binary asset metadata, or undefined when unknown.
- @satisfies DES-039, REQ-286, REQ-287

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`IconAssetEntry`|iface||12-23|export interface IconAssetEntry|
|`ResolvedIconAsset`|iface||26-37|export interface ResolvedIconAsset|
|`McpIconDescriptor`|iface||40-47|export interface McpIconDescriptor|
|`getIconAsset`|fn||159-177|export function getIconAsset(filename: string): ResolvedI...|


---

# cli.ts | TypeScript | 1804L | 36 symbols | 22 imports | 65 comments
> Path: `src/cli.ts`

## Imports
```
import yargs from "yargs";
import type { Argv, BuilderArguments } from "yargs";
import { hideBin } from "yargs/helpers";
import serverConfigs, { filterTools } from "./config.js";
import { BaseMcpServer, type BaseMcpServerHttpOptions } from "./core/BaseMcpServer.js";
import { Logger } from "./index.js";
import { PlacesSearcher } from "./services/PlacesSearcher.js";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";
import { readFileSync, writeFileSync, existsSync, realpathSync } from "fs";
import { createInterface } from "readline";
import { checkVersionIdle, parseManagementCommand, parseUpgradeChannel, parseUpgradeForce, runManagementCommand } from "./utils/upgradeManager.js";
import {
import { describeToolsProfile } from "./utils/toolProfiles.js";
import { renderClientSnippet, type SnippetOptions } from "./utils/clientSnippets.js";
import { ApiKeyManager } from "./utils/apiKeyManager.js";
import { loadCliSettings, loadConfiguredApiKey, saveCliSettings } from "./utils/cliSettings.js";
import { CONFIG_CLI_USAGE, runConfigCommandIfMatched } from "./utils/configCli.js";
import { SERVICE_ACTIONS, runServiceCommand, type ServiceAction } from "./utils/serviceManager.js";
import { startServiceRuntime } from "./utils/serviceRuntime.js";
import {
import { mapWithConcurrency } from "./utils/concurrency.js";
```

## Definitions

### iface `export interface ServerStartupOutcome` (L48-52)
- @brief Aggregated HTTP startup result across all configured server instances.
- @details `started`/`failed` count per instance; `servers` holds only the
instances that are listening, so a zero-length array with `started === 0`
is the reliable-failure signal consumed by the default command (REQ-095).

### fn `export async function startServer(port: number, apiKey?: string, host: string = "127.0.0.1", httpOptions?: BaseMcpServerHttpOptions): Promise<ServerStartupOutcome>` (L74-136)
- @brief Starts every configured HTTP MCP server instance and reports the outcome.
- @details Validates the requested listen port (integer 1-65535), skips the
invalid instance with remediation guidance while marking it failed
(REQ-009), awaits `startHttpServer` so listen errors are caught, installs
SIGINT/SIGTERM handlers on success (REQ-096), and returns the aggregate
outcome. The port and host are resolved by the caller from CLI flags over
the persisted settings (REQ-008, DES-015); the startup API key is injected
into `ApiKeyManager`, never into the environment (DES-006). Startup
diagnostics identify the application as `MCP Google API server`
(REQ-165). Optional `httpOptions` configure stateless mode, Cloudflare Access
JWT verification, and Origin/Host allowlists (REQ-267..REQ-269). Complexity O(instances).
- @param port {number} Effective HTTP listen port (flag or persisted setting).
- @param apiKey {string | undefined} Startup API key injected into `ApiKeyManager` from the persisted settings (REQ-142).
- @param host {string} Effective HTTP bind host (flag or persisted setting; default loopback).
- @param httpOptions {BaseMcpServerHttpOptions} Optional HTTP transport and Cloudflare hardening options.
- @return {Promise<ServerStartupOutcome>} Per-run counts plus listening servers.
- @see installShutdownHandlers
- @satisfies REQ-008, REQ-009, REQ-096, REQ-165, REQ-267, REQ-268, REQ-269

- type `export type ShutdownExitHook = (code: number) => void;` (L139)
- @brief Exit hook signature used by the shutdown handler.
### fn `export function createShutdownHandler(servers: readonly BaseMcpServer[], exitHook: ShutdownExitHook = (code) => process.exit(code)): (signal: string) => Promise<void>` (L153-167)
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

### fn `export function installShutdownHandlers(servers: readonly BaseMcpServer[]): void` (L179-183)
- @brief Registers SIGINT/SIGTERM handlers that orderly-stop the given servers.
- @details Wraps `createShutdownHandler` and attaches it to both signals so
Ctrl-C and terminate requests close all HTTP sessions and the listening
socket before process exit (REQ-096). Complexity O(1).
- @param servers {readonly BaseMcpServer[]} Listening server instances.
- @return {void}
- @see createShutdownHandler
- @satisfies REQ-096

- type `type ExecFailureResponse = {` (L215)
- @brief Canonical list of all 21 Google Maps MCP tools exposed via CLI `exec`.
- @satisfies PRJ-001, REQ-073, REQ-279
### iface `interface ExecOutput` (L220-222)

### iface `interface ExecStreams` (L224-227)

- type `type ExecToolRunner = (toolName: string, params: any, apiKey: string) => Promise<unknown>;` (L229)
- type `export type DoctorCheck = {` (L231)
- type `export type DoctorReport = {` (L237)
- type `type DoctorToolRunner = (toolName: string, params: any, apiKey: string) => Promise<unknown>;` (L244)
### fn `function isExecFailureResponse(result: unknown): result is ExecFailureResponse` (L246-253)

### fn `function getExecFailureMessage(toolName: string, result: ExecFailureResponse): string` (L255-263)

### fn `export async function execTool(toolName: string, params: any, apiKey: string): Promise<any>` (L265-400)

### fn `export async function runExecCommand(toolName: string, params: any, apiKey: string, runner: ExecToolRunner = execTool, streams: ExecStreams = { stdout: process.stdout, stderr: process.stderr }` (L410-415)

- type `export type DoctorProbeId = "geocoding" | "places-new" | "routes";` (L435)
- @brief Selectable live-probe identifier used by `doctor --live --probes`.
### iface `export interface DoctorLiveProbe` (L438-443)
- @brief Static definition of one billable live probe executed by doctor.

### iface `export interface DoctorProbesParseResult` (L475-478)
- @brief Parsed `--probes` CLI value: either valid probe ids or an error.

### fn `export function parseDoctorProbes(raw: string | undefined): DoctorProbesParseResult` (L490-512)
- @brief Parses the raw `--probes` CLI string into validated probe ids.
- @details `undefined` input -> `{ probes: undefined }` (probe all three,
legacy `--live` behavior). Splits on commas, trims, lowercases, maps through
`DOCTOR_PROBE_ALIASES`, dedupes, and rejects unknown names or an empty list
with a remediation error. Complexity O(n) in items; pure.
- @param raw {string | undefined} Raw option value from argv.
- @return {DoctorProbesParseResult} Validated ids, or `error` describing the invalid input.
- @satisfies REQ-091

### iface `export interface DoctorOptions` (L520-525)
- @brief Injectable doctor dependencies for deterministic testing.
- @details `nodeVersion` overrides `process.versions.node`; `config` overrides
environment-derived runtime configuration; `allToolNames` overrides the
registered tool-name registry used by the profile check.

### fn `export async function runDoctor(packageVersion: string, apiKey: string | undefined, live = false, runner: DoctorToolRunner = execTool, options: DoctorOptions = {}` (L549-554)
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

### fn `export function runSnippetCommand(options: SnippetOptions, streams: ExecStreams = { stdout: process.stdout, stderr: process.stderr }` (L664-666)
- @brief Renders a client registration snippet and routes output per PRJ-008.
- @details Delegates JSON construction to `renderClientSnippet`, writes the
snippet JSON to `stdout` and each guidance note to `stderr` so stdout stays
pure JSON; never writes or edits any file. Rendering errors surface as a
JSON stderr error with exit code 1. Complexity O(1).
- @param options {SnippetOptions} Rendering options forwarded to `renderClientSnippet`.
- @param streams {ExecStreams} Injectable stdout/stderr sinks; defaults to process streams.
- @return {number} Exit code: 0 on success, 1 on a rendering error.
- @see renderClientSnippet
- @satisfies PRJ-010, REQ-092, REQ-093, REQ-270

### fn `export function runApiKeyCommand(key: string | undefined, options: { home?: string; streams?: ExecStreams; } = {}` (L700-705)
- @brief Saves the Google Maps API key in the persisted settings file.
- @details Validates the key first (REQ-020 format via `ApiKeyManager`),
rejecting empty, whitespace-only, or malformed input with a human-readable
stderr error and non-zero exit before any write (REQ-137); persists the key
as the settings `apiKey` field atomically (REQ-136, DES-023); then prints a
human-readable confirmation stating the DES-016 masked key on stdout (REQ-139,
human-readable exception to PRJ-008).
- @param key {string | undefined} Raw key argument from the command line.
- @param options {object} `{ home?, streams? }`; streams default to process streams.
- @return {number} Exit code: 0 on success, 1 on validation or persistence failure.
- @see loadCliSettings
- @see saveCliSettings
- @satisfies REQ-136, REQ-137, REQ-139

### fn `export function runAutoUpdateCommand(rawState: string | undefined, options: { home?: string; streams?: ExecStreams } = {}` (L744-746)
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

### fn `export function runToolsCommand(raw: string | undefined, options: { home?: string; streams?: ExecStreams } = {}` (L789-791)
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

### fn `export function runHostCommand(raw: string | undefined, options: { home?: string; streams?: ExecStreams } = {}` (L846-848)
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

### fn `export function runPortCommand(raw: string | undefined, options: { home?: string; streams?: ExecStreams } = {}` (L882-884)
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

### fn `function isEntryMainModule(): boolean` (L928-938)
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

### fn `export function describeUndispatchedServerStart(args: readonly string[]): string | undefined` (L955-966)
- @brief Detects a stdio server-start argv shape that the entry gate skipped.
- @details Matches the MCP-client stdio launch shape: the post-entry argument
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

### fn `export function handleUndispatchedEntry(args: readonly string[], streams: { stderr: { write: (text: string) => unknown } } = process` (L983-985)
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

### fn `function wrapHelpText(text: string, width: number): string` (L1032-1059)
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

### fn `function formatHelpEntry(label: string, description: string): string[]` (L1072-1092)
- @brief Renders one epilog entry with a hanging indent at word boundaries.
- @details Emits the padded label plus the first wrapped description line, then pads every
continuation line to `HELP_EPILOG_LABEL_WIDTH`, so the description column stays aligned while
no token is split (REQ-224). An empty label renders a continuation-only entry. Pure;
complexity O(n) in description length.
- @param label {string} Entry label such as ` --ver`; MUST be shorter than the label width.
- @param description {string} Entry description text.
- @return {string[]} Rendered lines in output order.
- @satisfies REQ-224

### fn `const buildServerCommandOptions = (yargs: Argv) =>` (L1158-1211)
- @brief Applies the shared server-start options to a yargs builder.
- @details Declares `--port`, `--host`, `--stdio`, `--service`, `--stateless`,
`--cf-access-team-domain`, `--cf-access-aud`, `--allowed-origins`, and
`--allowed-hosts` with defaults taken from the persisted settings (DES-015) plus
server-mode examples. Shared verbatim by the `start` and `run` commands so both
expose an identical option surface (PRJ-003). Complexity O(1).
- @param yargs {Argv} Builder of the command being configured.
- @return {Argv} The same builder instance with the typed server options attached.
- @satisfies REQ-079, REQ-008, REQ-248, REQ-267, REQ-268, REQ-269

- type `type ServerCommandArgs = BuilderArguments<typeof buildServerCommandOptions>;` (L1214)
### fn `const runServerCommand = async (argv: ServerCommandArgs): Promise<void> =>` (L1230-1356)
- @brief Server-start handler shared by the `start` and `run` commands.
- @details Resolves the effective API key exclusively from the persisted
settings key (REQ-142) and injects it into `ApiKeyManager` (DES-006).
Rejects `--service --stdio` with exit code 1 (REQ-248) and validates
Cloudflare Access / Origin / Host CLI flags before opening any listener
(REQ-267, REQ-268, REQ-269). In `--service` mode, launches
`startServiceRuntime`. In non-service mode, fires the idle-gated update
check fire-and-forget when `autoUpdate` is true (REQ-082, REQ-083) and
starts either stdio or foreground HTTP serving.
- @param argv {ServerCommandArgs} Parsed server command options.
- @return {Promise<void>} Resolves when stdio mode stops; HTTP/service mode persists.
- @satisfies REQ-079, REQ-080, REQ-082, REQ-095, REQ-142, REQ-143, REQ-165, REQ-248, REQ-267, REQ-268, REQ-269

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ServerStartupOutcome`|iface||48-52|export interface ServerStartupOutcome|
|`startServer`|fn||74-136|export async function startServer(port: number, apiKey?: ...|
|`ShutdownExitHook`|type||139||
|`createShutdownHandler`|fn||153-167|export function createShutdownHandler(servers: readonly B...|
|`installShutdownHandlers`|fn||179-183|export function installShutdownHandlers(servers: readonly...|
|`ExecFailureResponse`|type||215||
|`ExecOutput`|iface||220-222|interface ExecOutput|
|`ExecStreams`|iface||224-227|interface ExecStreams|
|`ExecToolRunner`|type||229||
|`DoctorCheck`|type||231||
|`DoctorReport`|type||237||
|`DoctorToolRunner`|type||244||
|`isExecFailureResponse`|fn||246-253|function isExecFailureResponse(result: unknown): result i...|
|`getExecFailureMessage`|fn||255-263|function getExecFailureMessage(toolName: string, result: ...|
|`execTool`|fn||265-400|export async function execTool(toolName: string, params: ...|
|`runExecCommand`|fn||410-415|export async function runExecCommand(toolName: string, pa...|
|`DoctorProbeId`|type||435||
|`DoctorLiveProbe`|iface||438-443|export interface DoctorLiveProbe|
|`DoctorProbesParseResult`|iface||475-478|export interface DoctorProbesParseResult|
|`parseDoctorProbes`|fn||490-512|export function parseDoctorProbes(raw: string | undefined...|
|`DoctorOptions`|iface||520-525|export interface DoctorOptions|
|`runDoctor`|fn||549-554|export async function runDoctor(packageVersion: string, a...|
|`runSnippetCommand`|fn||664-666|export function runSnippetCommand(options: SnippetOptions...|
|`runApiKeyCommand`|fn||700-705|export function runApiKeyCommand(key: string | undefined,...|
|`runAutoUpdateCommand`|fn||744-746|export function runAutoUpdateCommand(rawState: string | u...|
|`runToolsCommand`|fn||789-791|export function runToolsCommand(raw: string | undefined, ...|
|`runHostCommand`|fn||846-848|export function runHostCommand(raw: string | undefined, o...|
|`runPortCommand`|fn||882-884|export function runPortCommand(raw: string | undefined, o...|
|`isEntryMainModule`|fn||928-938|function isEntryMainModule(): boolean|
|`describeUndispatchedServerStart`|fn||955-966|export function describeUndispatchedServerStart(args: rea...|
|`handleUndispatchedEntry`|fn||983-985|export function handleUndispatchedEntry(args: readonly st...|
|`wrapHelpText`|fn||1032-1059|function wrapHelpText(text: string, width: number): string|
|`formatHelpEntry`|fn||1072-1092|function formatHelpEntry(label: string, description: stri...|
|`buildServerCommandOptions`|fn||1158-1211|const buildServerCommandOptions = (yargs: Argv) =>|
|`ServerCommandArgs`|type||1214||
|`runServerCommand`|fn||1230-1356|const runServerCommand = async (argv: ServerCommandArgs):...|


---

# config.ts | TypeScript | 235L | 2 symbols | 26 imports | 4 comments
> Path: `src/config.ts`

## Imports
```
import { resolveEnabledToolNames } from "./utils/configResolver.js";
import { loadCliSettings } from "./utils/cliSettings.js";
import { Logger } from "./index.js";
import { ToolConfig } from "./core/BaseMcpServer.js";
import { APP_NAME } from "./utils/mcpManifest.js";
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
import { Autocomplete, AutocompleteParams } from "./tools/maps/autocomplete.js";
import { ValidateAddress, ValidateAddressParams } from "./tools/maps/validateAddress.js";
import { AreaInsights, AreaInsightsParams } from "./tools/maps/areaInsights.js";
```

## Definitions

### iface `interface ServerInstanceConfig` (L38-41)

### fn `export function filterTools(tools: ToolConfig[], raw: string | undefined = loadCliSettings().enabledTools): ToolConfig[]` (L216-233)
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
|`ServerInstanceConfig`|iface||38-41|interface ServerInstanceConfig|
|`filterTools`|fn||216-233|export function filterTools(tools: ToolConfig[], raw: str...|


---

# BaseMcpServer.ts | TypeScript | 1250L | 34 symbols | 19 imports | 82 comments
> Path: `src/core/BaseMcpServer.ts`

## Imports
```
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { isInitializeRequest, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import express, { Express, NextFunction, Request, Response } from "express";
import { Server } from "http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { Logger } from "../index.js";
import { getIconAsset } from "../assets/iconAssets.js";
import { closePlacesClientPool } from "../services/NewPlacesService.js";
import { ApiKeyManager } from "../utils/apiKeyManager.js";
import {
import {
import { runWithContext } from "../utils/requestContext.js";
```

## Definitions

### fn `function resolvePackageVersion(): string` (L42-59)
- @brief Resolves the package version from `package.json` across both source and bundled layouts.
- @details Inspects `../package.json` (bundled `dist/cli.js`) and `../../package.json` (source
`src/core/BaseMcpServer.ts`) relative to this module, returning a non-empty trimmed `version`
string or the safe fallback `"0.0.0"`. Complexity O(1).
- @return {string} Resolved package version string, or `"0.0.0"` on lookup failure.
- @satisfies PKG-006, REQ-001

### fn `function readTrimmedHeader(req: Request, headerName: string): string | undefined` (L143-151)
- @brief Extracts a trimmed, non-empty HTTP header value by lowercased name.
- @param req {Request} Incoming HTTP request.
- @param headerName {string} Lowercased HTTP header name.
- @return {string | undefined} Trimmed header value, or undefined when missing/blank.
- @satisfies REQ-266, REQ-268

### fn `function sanitizeLogField(value: string | undefined): string` (L159-165)
- @brief Removes CR/LF control characters from header values before logging to stderr.
- @param value {string | undefined} Candidate header or metadata string.
- @return {string} Single-line safe string, or `"-"` when absent.
- @satisfies REQ-266

### fn `function readSessionIdHeader(req: Request): string | undefined` (L175-177)
- @brief Extracts a trimmed, non-empty `mcp-session-id` header value from an HTTP request.
- @details Handles string and array header representations, treating blank values as absent.
Complexity O(1).
- @param req {Request} Incoming HTTP request.
- @return {string | undefined} Trimmed session identifier, or undefined when missing/blank.
- @satisfies REQ-003, REQ-004

### fn `function normalizeRequestOrigin(rawOrigin: string): string | null` (L185-195)
- @brief Normalizes a runtime `Origin` header value to its canonical `scheme://host[:port]` form.
- @param rawOrigin {string} Raw `Origin` header string.
- @return {string | null} Canonical origin for `http:`/`https:`, or null when malformed.
- @satisfies REQ-268

### fn `function classifyBodyParserError(error: unknown): "parse" | "too-large" | null` (L205-220)
- @brief Classifies body-parser errors emitted by `express.json()`.
- @details Detects JSON syntax errors (`entity.parse.failed` / HTTP 400 SyntaxError)
and oversized bodies (`entity.too.large` / HTTP 413). Complexity O(1).
- @param error {unknown} Error forwarded by Express middleware.
- @return {"parse" | "too-large" | null} Classified body-parser error kind, or null.
- @satisfies REQ-261

### iface `export interface StopHttpServerOptions` (L223-226)
- @brief Options controlling bounded HTTP soft-shutdown.

### iface `export interface BaseMcpServerHttpOptions` (L233-258)
- @brief Optional HTTP transport, Cloudflare Tunnel/Access, and hardening settings for `BaseMcpServer`.
- @details All fields are optional so existing callers retain backward-compatible defaults.
- @satisfies DES-035, DES-036, REQ-263, REQ-264, REQ-265, REQ-266, REQ-267, REQ-268, REQ-269

### iface `export interface ToolConfig` (L261-267)

### iface `export interface SessionContext` (L269-273)

### class `export class BaseMcpServer` (L275-1250)
- fn `updateTools(tools: ToolConfig[]): void` (L326-329)
  - @brief Replaces the active tool set for subsequent MCP sessions and stdio connections.
  - @details Used by service-mode `SIGHUP` live configuration reload so newly initialized
HTTP sessions expose the updated `enabledTools` allowlist without restarting the process
(REQ-251). Complexity O(n) in tool count.
  - @param tools {ToolConfig[]} New filtered tool configuration list.
  - @return {void}
  - @satisfies REQ-251
- fn `getTools(): readonly ToolConfig[]` (L335-337)
  - @brief Returns the active tool definitions currently registered on this server.
  - @return {readonly ToolConfig[]} Active tool definitions.
- fn `getBoundAddress(): { host: string; port: number } | null` (L343-349)
  - @brief Returns the currently bound HTTP host and port when listening.
  - @return {{ host: string; port: number } | null} Bound address, or null if not listening.
- fn `getHttpServer(): Server | null` (L357-359)
  - @brief Returns the active Node.js `http.Server` instance when running.
  - @details Exposed for deterministic lifecycle and timeout verification (REQ-260).
  - @return {Server | null} Active HTTP server, or null when not listening.
  - @satisfies REQ-260
- fn `getExpressApp(): Express | null` (L368-370)
  - @brief Returns the active Express application instance when running.
  - @details Exposed for deterministic Express configuration verification (`x-powered-by`,
`trust proxy`, REQ-260).
  - @return {Express | null} Active Express application, or null when not listening.
  - @satisfies REQ-260
- fn `getActiveSessionCount(): number` (L377-379)
  - @brief Returns the count of currently tracked active stateful HTTP sessions.
  - @return {number} Number of active sessions in memory.
  - @satisfies REQ-263, REQ-264
- fn `private clearSessionReaper(): void` (L386-391)
  - @brief Stops and clears the idle session reaper timer if active.
  - @return {void}
  - @satisfies REQ-263
- fn `private isSessionExpired(context: SessionContext, nowMs: number): boolean` (L400-402)
  - @brief Checks whether a stateful session has exceeded the configured idle TTL.
  - @param context {SessionContext} Tracked session context.
  - @param nowMs {number} Current timestamp in epoch milliseconds.
  - @return {boolean} True when the session is idle beyond `sessionIdleTtlMs`.
  - @satisfies REQ-263
- fn `evictExpiredSessions(): number` (L411-426)
  - @brief Evicts and closes all stateful HTTP sessions whose idle duration exceeds `sessionIdleTtlMs`.
  - @details Invoked periodically by the unref'd reaper and opportunistically prior to
session-cap enforcement on new initialize requests (REQ-263, REQ-264). Complexity O(sessions).
  - @return {number} Count of sessions evicted in this sweep.
  - @satisfies REQ-263, REQ-264
- fn `private createMcpServer(): McpServer` (L437-457)
  - @brief Creates a dedicated `McpServer` instance with all active tools registered.
  - @details Configures `logging` and `tools` capabilities, passes full application `serverInfo`
(`name`, `title`, `description`, `version`, `websiteUrl`, inline PNG `icons`) and concise
`instructions` to `McpServer`, and registers each tool's zod-derived schema and annotations.
Complexity O(tools).
  - @return {McpServer} Configured MCP server instance.
  - @satisfies REQ-001, PKG-006, DES-004, DES-036, DES-039, REQ-280, REQ-281
- fn `async connect(transport: Transport): Promise<void>` (L459-472)
- fn `private notifyDrainIfIdle(): void` (L478-485)
  - @brief Signals any waiters blocked on in-flight request drain once count hits zero.
  - @return {void}
- fn `private waitForRequestDrain(timeoutMs: number): Promise<boolean>` (L495-520)
  - @brief Waits until all in-flight non-SSE HTTP requests complete or `timeoutMs` elapses.
  - @details Bounded by a timer with `.unref()` so a hung request never blocks shutdown
indefinitely (REQ-247).
  - @param timeoutMs {number} Maximum drain wait in milliseconds.
  - @return {Promise<boolean>} True if drained cleanly; false if timed out.
  - @satisfies REQ-247
- fn `const onDrained = () =>` (L502-507)
- fn `const onDone = () =>` (L618-623)
  - @brief Starts the Streamable HTTP listener and resolves once it is accepting connections.
  - @details Configures Express for local reverse-proxy and Cloudflare Tunnel interoperability
(`x-powered-by` disabled, `trust proxy` set to `"loopback"`, `keepAliveTimeout` >= 95s,
`headersTimeout` > `keepAliveTimeout`, `requestTimeout` 30s, socket inactivity timeout 0,
explicit SSE keep-alive heartbeats at 15s, REQ-260, REQ-265), exposes `GET /health`
unconditionally with `Cache-Control: no-store` (200 ok / 503 shutting_down, REQ-262),
enforces optional Origin/Host allowlisting with strict matched-origin CORS and `OPTIONS /mcp`
204 without `*` (REQ-268), verifies optional Cloudflare Access `Cf-Access-Jwt-Assertion`
JWTs on `/mcp` returning 401 JSON with `WWW-Authenticate: Bearer` and `no-store` (DES-035,
REQ-267), logs redacted `/mcp` request summaries including `CF-Ray`, client IP, and Access
email (REQ-266), enforces idle session TTL eviction via an unref'd reaper (REQ-263) and a
bounded active session cap returning 503 `-32000` (REQ-264), and supports selectable
stateful or `--stateless` per-request isolated MCP transports (DES-036, REQ-269).
Default host is loopback `127.0.0.1` (REQ-008); pass `0.0.0.0` to bind all interfaces.
  - @param port {number} TCP port to listen on (1-65535; 0 for ephemeral in tests).
  - @param host {string} Bind address; defaults to `127.0.0.1`.
  - @param options {BaseMcpServerHttpOptions} Optional transport, Cloudflare Access, CORS, and timeout settings.
  - @return {Promise<void>} Resolves when listening; rejects with the listen error.
  - @throws {Error} Rejects when option validation fails or the HTTP listener emits an error.
  - @satisfies DES-005, DES-035, DES-036, DES-039, REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007, REQ-008, REQ-016, REQ-017, REQ-018, REQ-095, REQ-246, REQ-247, REQ-260, REQ-261, REQ-262, REQ-263, REQ-264, REQ-265, REQ-266, REQ-267, REQ-268, REQ-269, REQ-282, REQ-283, REQ-284, REQ-285, REQ-286, REQ-287
- fn `const handleServerCard = (req: Request, res: Response): void =>` (L631-643)
- fn `const sendEmbeddedIcon = (res: Response, filename: string, expectedPath?: string): void =>` (L654-666)
- fn `const emitSummary = () =>` (L684-709)
- fn `const cleanup = () =>` (L866-873)
- fn `const handleSessionRequest = async (req: Request, res: Response) =>` (L1013-1087)
- fn `async startStdio(): Promise<void>` (L1166-1169)
- fn `async stopHttpServer(options: StopHttpServerOptions = {}): Promise<void>` (L1185-1249)
  - @brief Performs bounded HTTP soft-shutdown: reject new traffic, drain active requests, close transports and sockets.
  - @details Idempotent: concurrent or repeated invocations share the active shutdown promise
or return immediately when already stopped. Sequence (REQ-096, REQ-246, REQ-247):
1. Mark `shuttingDown = true` so new `/mcp` requests receive HTTP 503 with `Connection: close`.
2. Stop accepting new TCP connections (`server.close`) and close idle keep-alive sockets (`closeIdleConnections`).
3. Wait for in-flight HTTP requests to drain up to `timeoutMs` (default 10s).
4. Close all active MCP session transports (`transport.close()`).
5. Force-close any remaining open sockets (`closeAllConnections`) and await socket close.
  - @param options {StopHttpServerOptions} Optional bounded drain timeout override.
  - @return {Promise<void>} Resolves once the listener has closed; rejects when `server.close` errors.
  - @throws {Error} Rejects with the `server.close` error.
  - @satisfies REQ-096, REQ-246, REQ-247
- fn `const runShutdown = async (): Promise<void> =>` (L1199-1245)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`resolvePackageVersion`|fn||42-59|function resolvePackageVersion(): string|
|`readTrimmedHeader`|fn||143-151|function readTrimmedHeader(req: Request, headerName: stri...|
|`sanitizeLogField`|fn||159-165|function sanitizeLogField(value: string | undefined): string|
|`readSessionIdHeader`|fn||175-177|function readSessionIdHeader(req: Request): string | unde...|
|`normalizeRequestOrigin`|fn||185-195|function normalizeRequestOrigin(rawOrigin: string): strin...|
|`classifyBodyParserError`|fn||205-220|function classifyBodyParserError(error: unknown): "parse"...|
|`StopHttpServerOptions`|iface||223-226|export interface StopHttpServerOptions|
|`BaseMcpServerHttpOptions`|iface||233-258|export interface BaseMcpServerHttpOptions|
|`ToolConfig`|iface||261-267|export interface ToolConfig|
|`SessionContext`|iface||269-273|export interface SessionContext|
|`BaseMcpServer`|class||275-1250|export class BaseMcpServer|
|`BaseMcpServer.updateTools`|fn||326-329|updateTools(tools: ToolConfig[]): void|
|`BaseMcpServer.getTools`|fn||335-337|getTools(): readonly ToolConfig[]|
|`BaseMcpServer.getBoundAddress`|fn||343-349|getBoundAddress(): { host: string; port: number } | null|
|`BaseMcpServer.getHttpServer`|fn||357-359|getHttpServer(): Server | null|
|`BaseMcpServer.getExpressApp`|fn||368-370|getExpressApp(): Express | null|
|`BaseMcpServer.getActiveSessionCount`|fn||377-379|getActiveSessionCount(): number|
|`BaseMcpServer.clearSessionReaper`|fn||386-391|private clearSessionReaper(): void|
|`BaseMcpServer.isSessionExpired`|fn||400-402|private isSessionExpired(context: SessionContext, nowMs: ...|
|`BaseMcpServer.evictExpiredSessions`|fn||411-426|evictExpiredSessions(): number|
|`BaseMcpServer.createMcpServer`|fn||437-457|private createMcpServer(): McpServer|
|`BaseMcpServer.connect`|fn||459-472|async connect(transport: Transport): Promise<void>|
|`BaseMcpServer.notifyDrainIfIdle`|fn||478-485|private notifyDrainIfIdle(): void|
|`BaseMcpServer.waitForRequestDrain`|fn||495-520|private waitForRequestDrain(timeoutMs: number): Promise<b...|
|`BaseMcpServer.onDrained`|fn||502-507|const onDrained = () =>|
|`BaseMcpServer.onDone`|fn||618-623|const onDone = () =>|
|`BaseMcpServer.handleServerCard`|fn||631-643|const handleServerCard = (req: Request, res: Response): v...|
|`BaseMcpServer.sendEmbeddedIcon`|fn||654-666|const sendEmbeddedIcon = (res: Response, filename: string...|
|`BaseMcpServer.emitSummary`|fn||684-709|const emitSummary = () =>|
|`BaseMcpServer.cleanup`|fn||866-873|const cleanup = () =>|
|`BaseMcpServer.handleSessionRequest`|fn||1013-1087|const handleSessionRequest = async (req: Request, res: Re...|
|`BaseMcpServer.startStdio`|fn||1166-1169|async startStdio(): Promise<void>|
|`BaseMcpServer.stopHttpServer`|fn||1185-1249|async stopHttpServer(options: StopHttpServerOptions = {})...|
|`BaseMcpServer.runShutdown`|fn||1199-1245|const runShutdown = async (): Promise<void> =>|


---

# index.ts | TypeScript | 21L | 0 symbols | 0 imports | 1 comments
> Path: `src/index.ts`
- @brief Internal shared module: stderr `Logger` plus the facade re-exports used by module tests.
- @details Not a package entry point: `package.json` declares no `main` or `exports` map, so the
published artifact is the single CLI bundle `dist/cli.js` (PKG-035, PKG-129). This module
exists only for in-repository imports: `Logger` is consumed by most modules and
`PlacesSearcher`/`NewPlacesService` by the unit suites.
- @satisfies PKG-035, PKG-129, REQ-015, REQ-245


---

# MapsPlatformService.ts | TypeScript | 377L | 13 symbols | 2 imports | 13 comments
> Path: `src/services/MapsPlatformService.ts`

## Imports
```
import { Logger } from "../index.js";
import { fetchWithRetry } from "../utils/httpResilience.js";
```

## Definitions

### iface `export interface ValidateAddressParams` (L11-18)
- @brief Request parameters for Google Address Validation API (`maps_validate_address`).
- @satisfies REQ-273

### iface `export interface ValidateAddressResult` (L24-44)
- @brief Normalized response payload returned by `MapsPlatformService.validateAddress`.
- @satisfies REQ-273

- type `export type AreaInsightType = "INSIGHT_COUNT" | "INSIGHT_PLACES";` (L50)
- @brief Insight types supported by the Google Places Aggregate (Area Insights) API.
- @satisfies REQ-274
- type `export type AreaOperatingStatus =` (L56)
- @brief Operating status filter values supported by the Area Insights API.
- @satisfies REQ-274
- type `export type AreaPriceLevel =` (L65)
- @brief Price level filter values supported by the Area Insights API.
- @satisfies REQ-274
### iface `export interface AreaInsightsParams` (L76-95)
- @brief Request parameters for Google Places Aggregate / Area Insights API (`maps_area_insights`).
- @satisfies REQ-274, REQ-275

### iface `export interface AreaInsightsResult` (L101-107)
- @brief Normalized response payload returned by `MapsPlatformService.computeAreaInsights`.
- @satisfies REQ-274

### fn `function ensureClosedPolygonRing(points: ReadonlyArray<{ latitude: number; longitude: number }>` (L118-119)
- @brief Ensures a polygon coordinate ring is closed without mutating the input array.
- @details Copies coordinate points and appends the first point at the end when the last
coordinate does not match the first coordinate. Complexity: O(N) over polygon vertices.
- @param points {ReadonlyArray<{ latitude: number; longitude: number }>} Input polygon vertices (at least 3).
- @return {Array<{ latitude: number; longitude: number }>} Closed polygon coordinate ring.
- @throws {Error} When fewer than 3 coordinate points are provided.
- @satisfies REQ-275

### class `export class MapsPlatformService` (L139-377)
- @brief REST client for Google Address Validation API and Places Aggregate (Area Insights) API.
- @brief Constructs a `MapsPlatformService` bound to an explicit Google Maps API key.
- @details Executes outbound POST requests through `fetchWithRetry` with `X-Goog-Api-Key` header
authentication and maps HTTP 403/429 responses to actionable enablement/quota errors per DES-011.
- @details Validates that `apiKey` is non-empty before storing it (REQ-019). Complexity: O(1).
- @param apiKey {string | undefined} Explicit Google Maps API key.
- @throws {Error} When `apiKey` is empty or undefined (`"Google Maps API Key is required"`).
- @satisfies DES-011, DES-038, REQ-019, REQ-273, REQ-274, REQ-275
- @satisfies DES-038, REQ-019
- fn `constructor(apiKey?: string)` (L149-154)
  - @brief Constructs a `MapsPlatformService` bound to an explicit Google Maps API key.
  - @details Validates that `apiKey` is non-empty before storing it (REQ-019). Complexity: O(1).
  - @param apiKey {string | undefined} Explicit Google Maps API key.
  - @throws {Error} When `apiKey` is empty or undefined (`"Google Maps API Key is required"`).
  - @satisfies DES-038, REQ-019
- fn `private async throwApiError(response: Response, apiDisplayName: string): Promise<never>` (L166-178)
  - @brief Maps non-OK HTTP responses from Google Maps Platform APIs to actionable errors.
  - @details Translates HTTP 403 and 429 per DES-011 and falls back to the API JSON error message
or status line. Complexity: O(1).
  - @param response {Response} Failed HTTP response object.
  - @param apiDisplayName {string} Human-readable Google Cloud API name for 403 remediation.
  - @return {Promise<never>} Always throws an Error.
  - @throws {Error} Mapped actionable error describing the failure.
  - @satisfies DES-011, DES-038
- fn `async validateAddress(params: ValidateAddressParams): Promise<ValidateAddressResult>` (L190-267)
  - @brief Validates and standardizes a postal address via Google Address Validation API.
  - @details Sends `POST https://addressvalidation.googleapis.com/v1:validateAddress` via
`fetchWithRetry` with `X-Goog-Api-Key` and normalizes verdict, standardized address, geocode,
metadata, and optional `uspsData`. Complexity: O(components). Side effects: outbound HTTPS POST.
  - @param params {ValidateAddressParams} Postal address lines, optional regional hints, and `enableUspsCass`.
  - @return {Promise<ValidateAddressResult>} Normalized address validation result.
  - @throws {Error} When `addressLines` is empty or the Address Validation API returns an error.
  - @satisfies DES-011, DES-038, REQ-273
- fn `async computeAreaInsights(params: AreaInsightsParams): Promise<AreaInsightsResult>` (L280-376)
  - @brief Computes aggregate place counts or place resource IDs in a circle or polygon via Area Insights API.
  - @details Enforces mutual exclusion between `circle` and `polygon`, auto-closes open polygon rings into
`locationFilter.customArea.polygon.coordinates`, and posts to
`https://areainsights.googleapis.com/v1:computeInsights` via `fetchWithRetry`. Complexity: O(places + vertices).
Side effects: outbound HTTPS POST.
  - @param params {AreaInsightsParams} Requested insights, place type/status/price/rating filters, and location filter.
  - @return {Promise<AreaInsightsResult>} Normalized count and/or `place_insights` list.
  - @throws {Error} When `circle`/`polygon` mutual exclusion is violated, polygon has <3 points, or the API fails.
  - @satisfies DES-011, DES-038, REQ-274, REQ-275

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ValidateAddressParams`|iface||11-18|export interface ValidateAddressParams|
|`ValidateAddressResult`|iface||24-44|export interface ValidateAddressResult|
|`AreaInsightType`|type||50||
|`AreaOperatingStatus`|type||56||
|`AreaPriceLevel`|type||65||
|`AreaInsightsParams`|iface||76-95|export interface AreaInsightsParams|
|`AreaInsightsResult`|iface||101-107|export interface AreaInsightsResult|
|`ensureClosedPolygonRing`|fn||118-119|function ensureClosedPolygonRing(points: ReadonlyArray<{ ...|
|`MapsPlatformService`|class||139-377|export class MapsPlatformService|
|`MapsPlatformService.constructor`|fn||149-154|constructor(apiKey?: string)|
|`MapsPlatformService.throwApiError`|fn||166-178|private async throwApiError(response: Response, apiDispla...|
|`MapsPlatformService.validateAddress`|fn||190-267|async validateAddress(params: ValidateAddressParams): Pro...|
|`MapsPlatformService.computeAreaInsights`|fn||280-376|async computeAreaInsights(params: AreaInsightsParams): Pr...|


---

# NewPlacesService.ts | TypeScript | 1126L | 27 symbols | 3 imports | 42 comments
> Path: `src/services/NewPlacesService.ts`

## Imports
```
import { PlacesClient } from "@googlemaps/places";
import { Logger } from "../index.js";
import { fetchWithRetry } from "../utils/httpResilience.js";
```

## Definitions

### iface `export interface LocationRectangle` (L11-14)
- @brief Rectangular geographic bounds used by Places API (New) `locationRestriction` and autocomplete filters.
- @satisfies REQ-271, REQ-276

### iface `export interface LocationCircle` (L20-24)
- @brief Circular geographic area used by Places Autocomplete `locationBias` or `locationRestriction`.
- @satisfies REQ-271

### iface `export interface AutocompleteLocationFilter` (L30-33)
- @brief Exclusive circular or rectangular area filter for Places Autocomplete.
- @satisfies REQ-271, REQ-272

### iface `export interface AutocompleteParams` (L39-49)
- @brief Request parameters for Places API (New) Autocomplete (`maps_autocomplete`).
- @satisfies REQ-271, REQ-272

### iface `export interface AutocompleteSuggestion` (L55-64)
- @brief Normalized place or query prediction item returned by `NewPlacesService.autocomplete`.
- @satisfies REQ-272

- type `export type PlacesClientFactory = (apiKey: string) => PlacesClient;` (L78)
- @brief Factory signature for instantiating a `PlacesClient` bound to one API key.
- @satisfies DES-003, REQ-019
- fn `const defaultPlacesClientFactory: PlacesClientFactory = (apiKey: string) => new PlacesClient({ apiKey });` (L80)
### fn `function closeClientSafely(client: PlacesClient): Promise<void>` (L94-99)
- @brief Safely initiates closing an evicted or drained `PlacesClient` gRPC channel.
- @details Tolerates mock clients without `close()` and suppresses async close rejections so
eviction and shutdown remain fault-tolerant. Complexity O(1).
- @param client {PlacesClient} Target client instance to close.
- @return {Promise<void>} Resolves once `close()` settles or immediately if unavailable.
- @satisfies REQ-096, REQ-247

### fn `function acquirePlacesClient(apiKey: string): PlacesClient` (L112-136)
- @brief Acquires or creates a `PlacesClient` bound to the exact `apiKey` from the bounded LRU pool.
- @details Refreshes LRU recency on hit via delete+set; on miss creates via `placesClientFactory`,
inserts into the pool, and evicts + closes the least-recently-used client whenever size exceeds
`placesClientPoolMaxSize`. Preserves strict multi-key isolation because entries are keyed by exact
`apiKey`. Complexity: O(1) amortized. Side effects: mutates module-level `placesClientPool` and
closes evicted gRPC channels.
- @param apiKey {string} Validated non-empty Google Maps API key.
- @return {PlacesClient} Pooled `PlacesClient` instance scoped exclusively to `apiKey`.
- @satisfies DES-003, DES-005, DES-006, REQ-016, REQ-017, REQ-018, REQ-019

### fn `export async function closePlacesClientPool(): Promise<void>` (L147-154)
- @brief Closes and clears every pooled `PlacesClient` gRPC channel.
- @details Snapshots active pool entries, clears the pool map immediately so concurrent callers
never observe closing channels, and awaits `close()` settlement for all entries. Invoked during
`BaseMcpServer.stopHttpServer()` so foreground HTTP and `--service` shut down cleanly without
leaking gRPC channels (REQ-096, REQ-247). Complexity: O(K) over pooled keys.
- @return {Promise<void>} Resolves once all pooled client channels finish closing.
- @satisfies REQ-096, REQ-247

### fn `export function getPlacesClientPoolSize(): number` (L163-165)
- @brief Returns the current number of cached `PlacesClient` entries in the LRU pool.
- @details Read-only inspection helper primarily for deterministic unit tests and diagnostics.
Complexity: O(1).
- @return {number} Current pool entry count.
- @satisfies DES-003, REQ-096

### fn `export function configurePlacesClientPool(options: { maxSize?: number; factory?: PlacesClientFactory; }): void` (L176-197)
- @brief Configures the `PlacesClient` LRU pool capacity and/or client factory for deterministic testing.
- @details Clamps `maxSize` to at least 1 and immediately evicts excess oldest entries (closing them)
when shrinking the pool. Complexity: O(evicted). Side effects: updates pool configuration and may
evict/close existing entries.
- @param options {{ maxSize?: number; factory?: PlacesClientFactory }} Optional pool capacity and factory overrides.
- @return {void}
- @satisfies DES-003, DES-005, REQ-016, REQ-096

### fn `export async function resetPlacesClientPool(): Promise<void>` (L205-209)
- @brief Closes all pooled `PlacesClient` instances and restores default pool capacity and factory.
- @details Test teardown helper ensuring complete isolation between test cases. Complexity: O(K).
- @return {Promise<void>} Resolves after all previously pooled clients have closed.
- @satisfies DES-003, REQ-096

### class `export class NewPlacesService` (L211-1126)
- fn `constructor(apiKey?: string)` (L359-366)
  - @brief Constructs a Google Places API (New) client bound to an explicit API key.
  - @details Validates that `apiKey` is non-empty before acquiring a pooled `PlacesClient` so
missing-key failures abort immediately without touching the LRU pool (REQ-019). Keeps
`this.client` as an instance reference so instance-level test overrides never mutate the pool.
Complexity O(1) amortized.
  - @param apiKey {string | undefined} Explicit Google Maps API key.
  - @throws {Error} When `apiKey` is empty or omitted (`"Google Maps API Key is required"`).
  - @satisfies DES-003, DES-005, DES-006, REQ-016, REQ-017, REQ-018, REQ-019
- fn `private serializeAutocompleteArea(area: AutocompleteLocationFilter): Record<string, any>` (L602-631)
  - @brief Serializes an autocomplete circle or rectangle area filter into Places REST shape.
  - @details Rejects filters that specify both or neither of `circle` and `rectangle`. Complexity: O(1).
  - @param area {AutocompleteLocationFilter} Circle or rectangle area specification.
  - @return {Record<string, any>} Places API (New) `locationBias`/`locationRestriction` object.
  - @throws {Error} When both or neither of `circle` and `rectangle` are provided.
  - @satisfies REQ-271, REQ-272
- fn `private async throwRestError(response: Response): Promise<never>` (L749-755)
  - @brief Parses a non-OK Places REST HTTP response into an error carrying HTTP status `code`.
  - @details Enables `extractErrorMessage` to apply uniform DES-011 403/429 mapping across REST and gRPC.
Complexity: O(1).
  - @param response {Response} Failed HTTP response object.
  - @return {Promise<never>} Always throws an Error with `.code` set to `response.status`.
  - @throws {Error} Structured error with HTTP status `code`.
  - @satisfies DES-011, DES-037
- fn `async getPhotoUri(photoName: string, maxWidthPx: number = 800): Promise<string>` (L757-769)
- fn `private transformSearchResult(place: any)` (L816-843)
  - @brief Retrieves full place details using Places API (New) `getPlace`.
  - @details Preserves positional `(placeId, includeRaw = false)` signature while supporting optional
`languageCode` (default `"en"`) and `regionCode` localization controls. Complexity: O(reviews + photos).
Side effects: outbound Places API gRPC request.
  - @param placeId {string} Google Maps place ID.
  - @param includeRaw {boolean} Attach raw API payload and field mask when true (default `false`).
  - @param options {{ languageCode?: string; regionCode?: string } | undefined} Optional localization parameters.
  - @return {Promise<any>} Normalized place details object.
  - @throws {Error} When the Places API `getPlace` call fails.
  - @satisfies DES-010, DES-011, REQ-031, REQ-033, REQ-277
- fn `private transformPlaceResponse(place: any)` (L845-981)
- fn `private extractLegacyPlaceId(place: any): string` (L983-994)
- fn `private isCurrentlyOpen(openingHours: any, utcOffsetMinutes?: number, currentOpeningHours?: any): boolean` (L996-1089)
- fn `const toDayNumber = (value: any): number | undefined =>` (L1027-1038)
- fn `const toMinutes = (time: any): number | undefined =>` (L1040-1053)
- fn `private getLocalTimeComponents(utcOffsetMinutes?: number): { day: number; minutes: number }` (L1091-1107)
- fn `private formatOpeningHours(openingHours: any): string[]` (L1109-1111)
- fn `private extractErrorMessage(error: any): string` (L1113-1125)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`LocationRectangle`|iface||11-14|export interface LocationRectangle|
|`LocationCircle`|iface||20-24|export interface LocationCircle|
|`AutocompleteLocationFilter`|iface||30-33|export interface AutocompleteLocationFilter|
|`AutocompleteParams`|iface||39-49|export interface AutocompleteParams|
|`AutocompleteSuggestion`|iface||55-64|export interface AutocompleteSuggestion|
|`PlacesClientFactory`|type||78||
|`defaultPlacesClientFactory`|fn||80|const defaultPlacesClientFactory: PlacesClientFactory = (...|
|`closeClientSafely`|fn||94-99|function closeClientSafely(client: PlacesClient): Promise...|
|`acquirePlacesClient`|fn||112-136|function acquirePlacesClient(apiKey: string): PlacesClient|
|`closePlacesClientPool`|fn||147-154|export async function closePlacesClientPool(): Promise<void>|
|`getPlacesClientPoolSize`|fn||163-165|export function getPlacesClientPoolSize(): number|
|`configurePlacesClientPool`|fn||176-197|export function configurePlacesClientPool(options: { maxS...|
|`resetPlacesClientPool`|fn||205-209|export async function resetPlacesClientPool(): Promise<void>|
|`NewPlacesService`|class||211-1126|export class NewPlacesService|
|`NewPlacesService.constructor`|fn||359-366|constructor(apiKey?: string)|
|`NewPlacesService.serializeAutocompleteArea`|fn||602-631|private serializeAutocompleteArea(area: AutocompleteLocat...|
|`NewPlacesService.throwRestError`|fn||749-755|private async throwRestError(response: Response): Promise...|
|`NewPlacesService.getPhotoUri`|fn||757-769|async getPhotoUri(photoName: string, maxWidthPx: number =...|
|`NewPlacesService.transformSearchResult`|fn||816-843|private transformSearchResult(place: any)|
|`NewPlacesService.transformPlaceResponse`|fn||845-981|private transformPlaceResponse(place: any)|
|`NewPlacesService.extractLegacyPlaceId`|fn||983-994|private extractLegacyPlaceId(place: any): string|
|`NewPlacesService.isCurrentlyOpen`|fn||996-1089|private isCurrentlyOpen(openingHours: any, utcOffsetMinut...|
|`NewPlacesService.toDayNumber`|fn||1027-1038|const toDayNumber = (value: any): number | undefined =>|
|`NewPlacesService.toMinutes`|fn||1040-1053|const toMinutes = (time: any): number | undefined =>|
|`NewPlacesService.getLocalTimeComponents`|fn||1091-1107|private getLocalTimeComponents(utcOffsetMinutes?: number)...|
|`NewPlacesService.formatOpeningHours`|fn||1109-1111|private formatOpeningHours(openingHours: any): string[]|
|`NewPlacesService.extractErrorMessage`|fn||1113-1125|private extractErrorMessage(error: any): string|


---

# PlacesSearcher.ts | TypeScript | 1165L | 28 symbols | 5 imports | 41 comments
> Path: `src/services/PlacesSearcher.ts`

## Imports
```
import { GoogleMapsTools } from "./toolclass.js";
import {
import {
import {
import { mapWithConcurrency } from "../utils/concurrency.js";
```

## Definitions

### iface `interface SearchResponse` (L26-34)

### iface `interface PlaceDetailsResponse` (L36-41)

### iface `interface GeocodeResponse` (L43-51)

### iface `interface ReverseGeocodeResponse` (L53-61)

### iface `interface DistanceMatrixResponse` (L63-72)

### iface `interface DirectionsResponse` (L74-83)

### iface `interface TimezoneResponse` (L85-95)

### iface `interface WeatherResponse` (L97-101)

### iface `interface StaticMapResponse` (L103-111)

### iface `interface AirQualityResponse` (L113-117)

### iface `interface ElevationResponse` (L119-126)

### iface `interface AutocompleteResponse` (L128-135)

### iface `interface ValidateAddressResponse` (L137-141)

### iface `interface AreaInsightsResponse` (L143-147)

### iface `interface ResolvedLocation` (L149-155)

### fn `function parseCoordinateInput(input: string): { lat: number; lng: number } | null` (L160-174)

### fn `function toRouteWaypoint(loc: ResolvedLocation): RouteWaypoint` (L180-185)

### class `export class PlacesSearcher` (L187-1165)
- fn `constructor(apiKey?: string)` (L193-198)
- fn `async geocode(address: string): Promise<GeocodeResponse>` (L454-468)
  - @brief Retrieves place details and optional resolved photo URLs with localization controls.
  - @details Preserves positional `(placeId, maxPhotos = 0, includeRaw = false)` arguments and forwards
optional `languageCode` and `regionCode` to `NewPlacesService.getPlaceDetails`. Complexity: O(photos + reviews).
  - @param placeId {string} Google Maps place ID.
  - @param maxPhotos {number} Maximum number of photo URLs to resolve (default `0`).
  - @param includeRaw {boolean} Attach raw API payload when true (default `false`).
  - @param options {{ languageCode?: string; regionCode?: string } | undefined} Optional localization parameters.
  - @return {Promise<PlaceDetailsResponse>} Success envelope with place details or `{ success: false, error }`.
  - @satisfies DES-007, REQ-031, REQ-032, REQ-033, REQ-277
- fn `async reverseGeocode(latitude: number, longitude: number): Promise<ReverseGeocodeResponse>` (L470-484)
- fn `async autocomplete(params: AutocompleteParams): Promise<AutocompleteResponse>` (L586-602)
  - @brief Autocompletes place names and search queries via Places API (New).
  - @details Wraps `NewPlacesService.autocomplete` and returns `{ success: false, error }` on error per DES-007.
Complexity: O(suggestions).
  - @param params {AutocompleteParams} Input text and optional bias/restriction/type/region/session controls.
  - @return {Promise<AutocompleteResponse>} Success envelope with `suggestions` and `field_mask`, or error envelope.
  - @satisfies DES-007, DES-037, REQ-271, REQ-272
- fn `async validateAddress(params: ValidateAddressParams): Promise<ValidateAddressResponse>` (L612-625)
  - @brief Validates and standardizes a postal address via Google Address Validation API.
  - @details Wraps `MapsPlatformService.validateAddress` and returns `{ success: false, error }` on error per DES-007.
Complexity: O(components).
  - @param params {ValidateAddressParams} Postal address lines and optional regional/USPS CASS options.
  - @return {Promise<ValidateAddressResponse>} Success envelope with normalized validation data or error envelope.
  - @satisfies DES-007, DES-038, REQ-273
- fn `async computeAreaInsights(params: AreaInsightsParams): Promise<AreaInsightsResponse>` (L635-648)
  - @brief Computes place counts or place resource IDs within a circle or polygon via Area Insights API.
  - @details Wraps `MapsPlatformService.computeAreaInsights` and returns `{ success: false, error }` on error per DES-007.
Complexity: O(places + vertices).
  - @param params {AreaInsightsParams} Insights selection, type/status/price/rating filters, and circle/polygon area.
  - @return {Promise<AreaInsightsResponse>} Success envelope with normalized insights or error envelope.
  - @satisfies DES-007, DES-038, REQ-274, REQ-275
- fn `async getTimezone(latitude: number, longitude: number, timestamp?: number): Promise<TimezoneResponse>` (L650-660)
- fn `private async resolveLocation(input: string): Promise<ResolvedLocation>` (L749-798)
- fn `async exploreArea(params: { location: string; types?: string[]; radius?: number; topN?: number }): Promise<any>` (L800-846)
- fn `async getElevation(locations: Array<{ latitude: number; longitude: number }>): Promise<ElevationResponse>` (L998-1012)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`SearchResponse`|iface||26-34|interface SearchResponse|
|`PlaceDetailsResponse`|iface||36-41|interface PlaceDetailsResponse|
|`GeocodeResponse`|iface||43-51|interface GeocodeResponse|
|`ReverseGeocodeResponse`|iface||53-61|interface ReverseGeocodeResponse|
|`DistanceMatrixResponse`|iface||63-72|interface DistanceMatrixResponse|
|`DirectionsResponse`|iface||74-83|interface DirectionsResponse|
|`TimezoneResponse`|iface||85-95|interface TimezoneResponse|
|`WeatherResponse`|iface||97-101|interface WeatherResponse|
|`StaticMapResponse`|iface||103-111|interface StaticMapResponse|
|`AirQualityResponse`|iface||113-117|interface AirQualityResponse|
|`ElevationResponse`|iface||119-126|interface ElevationResponse|
|`AutocompleteResponse`|iface||128-135|interface AutocompleteResponse|
|`ValidateAddressResponse`|iface||137-141|interface ValidateAddressResponse|
|`AreaInsightsResponse`|iface||143-147|interface AreaInsightsResponse|
|`ResolvedLocation`|iface||149-155|interface ResolvedLocation|
|`parseCoordinateInput`|fn||160-174|function parseCoordinateInput(input: string): { lat: numb...|
|`toRouteWaypoint`|fn||180-185|function toRouteWaypoint(loc: ResolvedLocation): RouteWay...|
|`PlacesSearcher`|class||187-1165|export class PlacesSearcher|
|`PlacesSearcher.constructor`|fn||193-198|constructor(apiKey?: string)|
|`PlacesSearcher.geocode`|fn||454-468|async geocode(address: string): Promise<GeocodeResponse>|
|`PlacesSearcher.reverseGeocode`|fn||470-484|async reverseGeocode(latitude: number, longitude: number)...|
|`PlacesSearcher.autocomplete`|fn||586-602|async autocomplete(params: AutocompleteParams): Promise<A...|
|`PlacesSearcher.validateAddress`|fn||612-625|async validateAddress(params: ValidateAddressParams): Pro...|
|`PlacesSearcher.computeAreaInsights`|fn||635-648|async computeAreaInsights(params: AreaInsightsParams): Pr...|
|`PlacesSearcher.getTimezone`|fn||650-660|async getTimezone(latitude: number, longitude: number, ti...|
|`PlacesSearcher.resolveLocation`|fn||749-798|private async resolveLocation(input: string): Promise<Res...|
|`PlacesSearcher.exploreArea`|fn||800-846|async exploreArea(params: { location: string; types?: str...|
|`PlacesSearcher.getElevation`|fn||998-1012|async getElevation(locations: Array<{ latitude: number; l...|


---

# RoutesService.ts | TypeScript | 450L | 11 symbols | 2 imports | 24 comments
> Path: `src/services/RoutesService.ts`

## Imports
```
import { Logger } from "../index.js";
import { fetchWithRetry } from "../utils/httpResilience.js";
```

## Definitions

### iface `export interface TransitPreferences` (L44-47)
- @brief Transit routing preferences supported by Routes API `computeRoutes` in TRANSIT mode.
- @satisfies REQ-278

### fn `export function parseDuration(duration: string | undefined): number` (L52-56)

### fn `export function formatDistance(meters: number): string` (L61-66)

### fn `export function formatDuration(seconds: number): string` (L71-81)

- type `export type RouteWaypoint = { latLng: { latitude: number; longitude: number } } | { placeId: string };` (L85)
- type `export type WaypointInput = string | RouteWaypoint;` (L86)
### fn `function describeWaypoint(waypoint: WaypointInput): string` (L91-99)

### fn `function toWaypoint(location: WaypointInput): any` (L108-124)

### fn `function buildRouteModifiers(params: { avoidTolls?: boolean; avoidHighways?: boolean; avoidFerries?: boolean },` (L136-137)
- @brief Builds driving-only Routes API `routeModifiers` from caller avoidance flags.
- @details Validates that `avoidTolls`, `avoidHighways`, and `avoidFerries` are only used in
`DRIVE` mode (REQ-038, REQ-278). Complexity: O(1).
- @param params {{ avoidTolls?: boolean; avoidHighways?: boolean; avoidFerries?: boolean }} Route avoidance flags.
- @param travelMode {string} Normalized Routes API travel mode.
- @return {Record<string, boolean> | undefined} Route modifiers object or `undefined` when empty.
- @throws {Error} When any avoidance flag is requested for a non-driving travel mode.
- @satisfies REQ-038, REQ-278

### class `export class RoutesService` (L171-450)
- fn `constructor(apiKey?: string)` (L174-180)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`TransitPreferences`|iface||44-47|export interface TransitPreferences|
|`parseDuration`|fn||52-56|export function parseDuration(duration: string | undefine...|
|`formatDistance`|fn||61-66|export function formatDistance(meters: number): string|
|`formatDuration`|fn||71-81|export function formatDuration(seconds: number): string|
|`RouteWaypoint`|type||85||
|`WaypointInput`|type||86||
|`describeWaypoint`|fn||91-99|function describeWaypoint(waypoint: WaypointInput): string|
|`toWaypoint`|fn||108-124|function toWaypoint(location: WaypointInput): any|
|`buildRouteModifiers`|fn||136-137|function buildRouteModifiers(params: { avoidTolls?: boole...|
|`RoutesService`|class||171-450|export class RoutesService|
|`RoutesService.constructor`|fn||174-180|constructor(apiKey?: string)|


---

# toolclass.ts | TypeScript | 625L | 8 symbols | 4 imports | 16 comments
> Path: `src/services/toolclass.ts`

## Imports
```
import { Client, Language } from "@googlemaps/google-maps-services-js";
import { Logger } from "../index.js";
import { RoutesService } from "./RoutesService.js";
import {
```

## Definitions

### iface `interface GeocodeResult` (L11-16)

### fn `function extractErrorMessage(error: any): string` (L21-53)

### class `export class GoogleMapsTools` (L55-625)
- fn `constructor(apiKey?: string)` (L61-68)
- fn `private async geocodeAddress(address: string): Promise<GeocodeResult>` (L70-102)
- fn `private parseCoordinates(coordString: string): GeocodeResult` (L113-121)
  - @brief Parses a `"latitude,longitude"` coordinate string into numeric coordinates.
  - @details Validates numeric parsing only; geographic range validation is performed in composite
location resolution (LIM-002). Complexity O(1).
  - @param coordString {string} Coordinate string in `"latitude,longitude"` format.
  - @return {GeocodeResult} Parsed latitude and longitude pair.
  - @throws {Error} When the coordinate string cannot be parsed into two numeric values.
  - @satisfies LIM-002
- fn `async getLocation(center: { value: string; isCoordinates: boolean }): Promise<GeocodeResult>` (L123-128)
- fn `async geocode(address: string): Promise<` (L130-146)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`GeocodeResult`|iface||11-16|interface GeocodeResult|
|`extractErrorMessage`|fn||21-53|function extractErrorMessage(error: any): string|
|`GoogleMapsTools`|class||55-625|export class GoogleMapsTools|
|`GoogleMapsTools.constructor`|fn||61-68|constructor(apiKey?: string)|
|`GoogleMapsTools.geocodeAddress`|fn||70-102|private async geocodeAddress(address: string): Promise<Ge...|
|`GoogleMapsTools.parseCoordinates`|fn||113-121|private parseCoordinates(coordString: string): GeocodeResult|
|`GoogleMapsTools.getLocation`|fn||123-128|async getLocation(center: { value: string; isCoordinates:...|
|`GoogleMapsTools.geocode`|fn||130-146|async geocode(address: string): Promise<|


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

# areaInsights.ts | TypeScript | 127L | 2 symbols | 3 imports | 3 comments
> Path: `src/tools/maps/areaInsights.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type AreaInsightsParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L77)
- @brief Zod-inferred parameter type for `maps_area_insights`.
- @satisfies DES-002, REQ-274, REQ-275
### fn `async function ACTION(params: AreaInsightsParams): Promise<{ content: any[]; isError?: boolean }>` (L87-116)
- @brief MCP tool handler executing Google Area Insights for the active request context.
- @details Instantiates a fresh `PlacesSearcher` with `getCurrentApiKey()` (DES-003), delegates to
`computeAreaInsights`, and returns formatted JSON or `isError: true` per DES-008. Complexity: O(places + vertices).
- @param params {AreaInsightsParams} Validated area insights parameters.
- @return {Promise<{ content: any[]; isError?: boolean }>} Standard MCP text response payload.
- @satisfies DES-002, DES-003, DES-008, REQ-274, REQ-275

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`AreaInsightsParams`|type||77||
|`ACTION`|fn||87-116|async function ACTION(params: AreaInsightsParams): Promis...|


---

# autocomplete.ts | TypeScript | 120L | 2 symbols | 3 imports | 3 comments
> Path: `src/tools/maps/autocomplete.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type AutocompleteParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L70)
- @brief Zod-inferred parameter type for `maps_autocomplete`.
- @satisfies DES-002, REQ-271
### fn `async function ACTION(params: AutocompleteParams): Promise<{ content: any[]; isError?: boolean }>` (L80-109)
- @brief MCP tool handler executing Places Autocomplete (New) for the active request context.
- @details Instantiates a fresh `PlacesSearcher` with `getCurrentApiKey()` (DES-003), delegates to
`autocomplete`, and formats JSON or `isError: true` responses per DES-008. Complexity: O(suggestions).
- @param params {AutocompleteParams} Validated autocomplete parameters.
- @return {Promise<{ content: any[]; isError?: boolean }>} Standard MCP text response payload.
- @satisfies DES-002, DES-003, DES-008, REQ-271, REQ-272

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`AutocompleteParams`|type||70||
|`ACTION`|fn||80-109|async function ACTION(params: AutocompleteParams): Promis...|


---

# batchGeocode.ts | TypeScript | 57L | 2 symbols | 4 imports | 0 comments
> Path: `src/tools/maps/batchGeocode.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { mapWithConcurrency } from "../../utils/concurrency.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type BatchGeocodeParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L14)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L16-50)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`BatchGeocodeParams`|type||14||
|`ACTION`|fn||16-50|async function ACTION(params: any): Promise<{ content: an...|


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

# directions.ts | TypeScript | 106L | 2 symbols | 3 imports | 1 comments
> Path: `src/tools/maps/directions.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type DirectionsParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L53)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L55-99)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`DirectionsParams`|type||53||
|`ACTION`|fn||55-99|async function ACTION(params: any): Promise<{ content: an...|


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

# placeDetails.ts | TypeScript | 77L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/placeDetails.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type PlaceDetailsParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L28)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L30-70)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`PlaceDetailsParams`|type||28||
|`ACTION`|fn||30-70|async function ACTION(params: any): Promise<{ content: an...|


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

# searchNearby.ts | TypeScript | 70L | 2 symbols | 3 imports | 1 comments
> Path: `src/tools/maps/searchNearby.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type SearchNearbyParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L31)
### fn `async function ACTION(params: SearchNearbyParams): Promise<{ content: any[]; isError?: boolean }>` (L33-63)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`SearchNearbyParams`|type||31||
|`ACTION`|fn||33-63|async function ACTION(params: SearchNearbyParams): Promis...|


---

# searchPlaces.ts | TypeScript | 149L | 2 symbols | 3 imports | 0 comments
> Path: `src/tools/maps/searchPlaces.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type SearchPlacesParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L89)
### fn `async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }>` (L91-142)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`SearchPlacesParams`|type||89||
|`ACTION`|fn||91-142|async function ACTION(params: any): Promise<{ content: an...|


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

# validateAddress.ts | TypeScript | 78L | 2 symbols | 3 imports | 3 comments
> Path: `src/tools/maps/validateAddress.ts`

## Imports
```
import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";
```

## Definitions

- type `export type ValidateAddressParams = z.infer<z.ZodObject<typeof SCHEMA>>;` (L28)
- @brief Zod-inferred parameter type for `maps_validate_address`.
- @satisfies DES-002, REQ-273
### fn `async function ACTION(params: ValidateAddressParams): Promise<{ content: any[]; isError?: boolean }>` (L38-67)
- @brief MCP tool handler executing Google Address Validation for the active request context.
- @details Instantiates a fresh `PlacesSearcher` with `getCurrentApiKey()` (DES-003), delegates to
`validateAddress`, and returns standardized JSON or `isError: true` per DES-008. Complexity: O(components).
- @param params {ValidateAddressParams} Validated address validation parameters.
- @return {Promise<{ content: any[]; isError?: boolean }>} Standard MCP text response payload.
- @satisfies DES-002, DES-003, DES-008, REQ-273

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ValidateAddressParams`|type||28||
|`ACTION`|fn||38-67|async function ACTION(params: ValidateAddressParams): Pro...|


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

# apiKeyManager.ts | TypeScript | 129L | 8 symbols | 1 imports | 12 comments
> Path: `src/utils/apiKeyManager.ts`

## Imports
```
import { Request } from "express";
```

## Definitions

### class `export class ApiKeyManager` (L14-129)
- @brief Singleton resolver of the effective API key for each request.
- @details Resolution priority (`getApiKey`): `X-Google-Maps-API-Key` header,
then session key, then the startup default key injected via
`setDefaultApiKey` (DES-005). The HTTP `Authorization` header is ignored so
OAuth 2.1 or reverse-proxy Bearer tokens never override or leak into Google
Maps API requests (REQ-017). The default key is configured exclusively from
the persisted settings by the server-start path (REQ-142); no environment
variable is consulted or written (CTN-002, DES-006).
- @satisfies DES-005, DES-006, REQ-016, REQ-017, REQ-018, REQ-019, REQ-020
- fn `private constructor()` (L18-21)
- fn `public static getInstance(): ApiKeyManager` (L30-35)
  - @brief Returns the process-wide singleton instance.
  - @details Lazily constructs the manager; the default key starts unset and
MUST be injected by the server-start path before serving requests.
Complexity O(1).
  - @return {ApiKeyManager} The singleton instance.
- fn `public setDefaultApiKey(key: string | undefined): void` (L47-49)
  - @brief Injects the startup default API key.
  - @details Called by the server-start command with the key resolved from
the persisted settings (REQ-142); undefined clears the default so
requests without header/session keys resolve no key (REQ-018, DES-006).
Pure in-memory mutation; no environment writes.
  - @param key {string | undefined} Default key from the persisted settings; undefined clears it.
  - @return {void}
  - @satisfies DES-006, REQ-142
- fn `public getHeaderApiKey(req?: Request): string | undefined` (L61-78)
  - @brief Extracts an explicit Google Maps API key from the `X-Google-Maps-API-Key` header.
  - @details Reads only `X-Google-Maps-API-Key` (supporting `string | string[]`, trimming
whitespace, and ignoring blank values) while ignoring the `Authorization` header so
OAuth 2.1 or reverse-proxy Bearer tokens never act as Google Maps API keys
(DES-005, REQ-016, REQ-017). Complexity O(n) in header entry count.
  - @param req {Request | undefined} Incoming HTTP request; undefined returns undefined.
  - @return {string | undefined} Explicit trimmed header API key, or undefined when absent/blank.
  - @satisfies DES-005, REQ-016, REQ-017
- fn `public getApiKey(req?: Request, sessionApiKey?: string): string | undefined` (L90-103)
  - @brief Resolves the effective API key for one request.
  - @details Priority: `X-Google-Maps-API-Key` header (`getHeaderApiKey`), then the
session key, then the injected default key (DES-005, REQ-016, REQ-018). Always
ignores the `Authorization` header (REQ-017). Complexity O(1).
  - @param req {Request | undefined} Incoming HTTP request; undefined skips header resolution.
  - @param sessionApiKey {string | undefined} Session-scoped key; consulted before the default.
  - @return {string | undefined} Effective key; undefined when nothing resolves.
  - @satisfies DES-005, REQ-016, REQ-017, REQ-018
- fn `public hasApiKey(req?: Request, sessionApiKey?: string): boolean` (L112-114)
  - @brief Reports whether any API key is resolvable for a request.
  - @details Delegates to `getApiKey` truthiness. Complexity O(1).
  - @param req {Request | undefined} Incoming HTTP request.
  - @param sessionApiKey {string | undefined} Session-scoped key.
  - @return {boolean} True when a key resolves.
- fn `public isValidApiKeyFormat(key: string): boolean` (L124-128)
  - @brief Validates the API key format.
  - @details Accepts 20-50 characters of `[A-Za-z0-9_-]` (REQ-020). Pure;
complexity O(n) in key length.
  - @param key {string} Candidate key.
  - @return {boolean} True when the format is valid.
  - @satisfies REQ-020

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ApiKeyManager`|class||14-129|export class ApiKeyManager|
|`ApiKeyManager.constructor`|fn||18-21|private constructor()|
|`ApiKeyManager.getInstance`|fn||30-35|public static getInstance(): ApiKeyManager|
|`ApiKeyManager.setDefaultApiKey`|fn||47-49|public setDefaultApiKey(key: string | undefined): void|
|`ApiKeyManager.getHeaderApiKey`|fn||61-78|public getHeaderApiKey(req?: Request): string | undefined|
|`ApiKeyManager.getApiKey`|fn||90-103|public getApiKey(req?: Request, sessionApiKey?: string): ...|
|`ApiKeyManager.hasApiKey`|fn||112-114|public hasApiKey(req?: Request, sessionApiKey?: string): ...|
|`ApiKeyManager.isValidApiKeyFormat`|fn||124-128|public isValidApiKeyFormat(key: string): boolean|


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

# cliSettings.ts | TypeScript | 359L | 15 symbols | 5 imports | 21 comments
> Path: `src/utils/cliSettings.ts`
- @brief Persist the program configuration file for the CLI and service runtime.
- @details Stores `{"apiKey": "", "autoUpdate": true, "autoUpdateIntervalMinutes": 5, "enabledTools": "*", "host": "127.0.0.1", "port": 3000, "logLevel": "info"}`
at `<home>/.config/<SETTINGS_PROGRAM_NAME>/config.json`. The settings directory
segment is the distribution program name `mcp-google-api` (DES-021):
program-owned, never a shared or generic directory such as `skills`.
Loading tolerates missing, unreadable, non-object, or malformed content by
returning normalized defaults; saving serializes with two-space
indentation plus a trailing newline, writes a sibling temporary file,
fsyncs, and replaces the target atomically (DES-026).
- @satisfies DES-018, DES-021, DES-023, DES-024, DES-026, DES-031, REQ-167, REQ-168, REQ-169

## Imports
```
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { CONFIG_DEFAULTS, CONFIG_SECTION, type ConfigDocument } from "./configSchema.js";
import { isLogLevel, type LogLevel } from "./logger.js";
```

## Definitions

- type `export type CliSettings = ConfigDocument;` (L49)
- @brief Program configuration shape loaded at bootstrap and persisted by configuration commands.
- @details `apiKey` is the Google Maps API key (DES-023, default `""`);
`autoUpdate` gates automatic update checks (DES-024, default `true`);
`autoUpdateIntervalMinutes` sets the service periodic update interval (1..1440,
default 5); `enabledTools` is the tool allowlist (`*` = full set, REQ-167);
`host` is the HTTP bind address (REQ-168); `port` is the HTTP port (REQ-169);
`logLevel` sets the stderr log verbosity (`debug|info|warn|error`, default `"info"`).
- @satisfies DES-018, DES-023, DES-024, DES-025, REQ-167, REQ-168, REQ-169, REQ-193
### fn `export function resolveUserHome(home?: string): string` (L60-64)
- @brief Resolves the user home root used by settings, cache, and systemd unit paths.
- @details Priority: explicit non-empty override -> `HOME` environment variable ->
`os.homedir()`. Strips trailing path separators so path joins stay clean (DES-031).
- @param home {string | undefined} Optional home-directory override.
- @return {string} Home root without a trailing separator.
- @note Complexity O(1). Pure; no filesystem access.
- @satisfies DES-031

### fn `export function resolveCliSettingsPath(home?: string): string` (L75-77)
- @brief Resolve the user settings file path for a home root.
- @details Joins the effective home directory (`resolveUserHome`) with
`.config/<SETTINGS_PROGRAM_NAME>/config.json` — the program-owned path
derived from the distribution name, never a shared directory (DES-021, DES-031).
- @param home {string | undefined} Home-directory override; defaults to `resolveUserHome()`.
- @return {string} Absolute settings file path.
- @satisfies DES-018, DES-021, DES-031

### fn `function normalizeEnabledTools(value: unknown): string` (L87-93)
- @brief Normalize an arbitrary parsed `enabledTools` value.
- @details Accepts only strings; trims surrounding whitespace; collapses an
empty result to the `"*"` full-set default so hand-edited files never
disable every tool by omission (DES-018, REQ-167). Pure; complexity O(n).
- @param value {unknown} Candidate JSON value.
- @return {string} Normalized allowlist string.

### fn `function normalizeHost(value: unknown): string` (L103-109)
- @brief Normalize an arbitrary parsed `host` value.
- @details Accepts only non-empty strings after trimming; any other value
(missing, empty, non-string) yields the loopback default (DES-018,
REQ-168). Pure; complexity O(n).
- @param value {unknown} Candidate JSON value.
- @return {string} Normalized bind hostname.

### fn `function normalizePort(value: unknown): number` (L119-124)
- @brief Normalize an arbitrary parsed `port` value.
- @details Accepts finite integers in 1..65535; any other value (missing,
fractional, out-of-range, non-number) yields the default port 3000
(DES-018, REQ-169). Pure; complexity O(1).
- @param value {unknown} Candidate JSON value.
- @return {number} Normalized HTTP port.

### fn `function normalizeAutoUpdateIntervalMinutes(value: unknown): number` (L133-138)
- @brief Normalize an arbitrary parsed `autoUpdateIntervalMinutes` value.
- @details Accepts finite integers in 1..1440; any other value yields the
default 5-minute interval (DES-018, DES-024). Pure; complexity O(1).
- @param value {unknown} Candidate JSON value.
- @return {number} Normalized interval in minutes.

### fn `function normalizeLogLevel(value: unknown): LogLevel` (L147-153)
- @brief Normalize an arbitrary parsed `logLevel` value.
- @details Accepts case-insensitive `debug`, `info`, `warn`, `error`; any other
value yields the default `"info"` (DES-018, REQ-222). Pure; complexity O(1).
- @param value {unknown} Candidate JSON value.
- @return {LogLevel} Normalized log level.

### fn `function defaultSettings(): CliSettings` (L161-171)
- @brief Build the normalized default configuration.
- @details Single source of the load-time defaults shared by every error and
miss path of `loadCliSettings` (DES-018). Complexity O(1); pure.
- @return {CliSettings} Default settings object.

### fn `export function readCliSettingsDocument(home?: string): { readonly ok: true; readonly document: Record<string, unknown>; readonly exists: boolean } | { readonly ok: false; readonly error: string }` (L185-210)
- @brief Read the persisted settings document without normalizing it.
- @details Returns the parsed JSON object so configuration mutations and SIGHUP
reloads can validate the whole document strictly (REQ-204, REQ-206, REQ-250).
A missing file yields an empty object with `exists: false`; unreadable or
malformed content yields a diagnostic instead of silent defaults.
- @param home {string | undefined} Home-directory override.
- @return {{ ok: true; document: Record<string, unknown>; exists: boolean } | { ok: false; error: string }} Parsed document or diagnostic.
- @note Complexity O(file size).
- @see validateConfigDocument
- @satisfies DES-018, DES-025, REQ-206, REQ-250

### fn `export function bootstrapCliSettings(home?: string): string` (L223-229)
- @brief Initialize the settings file from schema defaults when it is missing.
- @details Creates the program-owned directory and writes the canonical
default document only when the file does not exist, so an existing user file
is never rewritten (REQ-199). Every configuration display and mutation
command calls this first.
- @param home {string | undefined} Home-directory override.
- @return {string} Absolute settings file path.
- @throws {Error} When the default document cannot be persisted.
- @satisfies DES-018, REQ-199

### fn `export function isUnsetApiKey(value: string | undefined | null): boolean` (L239-241)
- @brief Classify a candidate API key value as unset.
- @details True for undefined/null and empty or whitespace-only strings
(REQ-142). Pure; complexity O(1).
- @param value {string | undefined | null} Candidate key from the settings file or another injection source.
- @return {boolean} True when the value must be treated as no key.
- @satisfies REQ-142

### fn `export function loadCliSettings(home?: string): CliSettings` (L251-270)
- @brief Load the program configuration with normalized defaults.
- @details Reads JSON from `resolveCliSettingsPath`; missing, unreadable,
malformed, or non-object content yields the normalized defaults. Never throws.
- @param home {string | undefined} Home-directory override.
- @return {CliSettings} Normalized configuration object.
- @satisfies DES-018, DES-021, DES-023, DES-024, REQ-167, REQ-168, REQ-169

### fn `export function loadConfiguredApiKey(home?: string): string | undefined` (L282-285)
- @brief Load the user-configured API key from the persisted configuration.
- @details Reads `loadCliSettings().apiKey` and normalizes empty values to
undefined so callers receive only a usable key (DES-023, REQ-142).
Tolerates any malformed configuration content by delegation.
- @param home {string | undefined} Home-directory override.
- @return {string | undefined} Configured key; undefined when unset.
- @see isUnsetApiKey
- @satisfies DES-023, REQ-142

### fn `export function saveCliSettings(settings: CliSettings, home?: string): string` (L304-359)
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
|`CliSettings`|type||49||
|`resolveUserHome`|fn||60-64|export function resolveUserHome(home?: string): string|
|`resolveCliSettingsPath`|fn||75-77|export function resolveCliSettingsPath(home?: string): st...|
|`normalizeEnabledTools`|fn||87-93|function normalizeEnabledTools(value: unknown): string|
|`normalizeHost`|fn||103-109|function normalizeHost(value: unknown): string|
|`normalizePort`|fn||119-124|function normalizePort(value: unknown): number|
|`normalizeAutoUpdateIntervalMinutes`|fn||133-138|function normalizeAutoUpdateIntervalMinutes(value: unknow...|
|`normalizeLogLevel`|fn||147-153|function normalizeLogLevel(value: unknown): LogLevel|
|`defaultSettings`|fn||161-171|function defaultSettings(): CliSettings|
|`readCliSettingsDocument`|fn||185-210|export function readCliSettingsDocument(home?: string): {...|
|`bootstrapCliSettings`|fn||223-229|export function bootstrapCliSettings(home?: string): string|
|`isUnsetApiKey`|fn||239-241|export function isUnsetApiKey(value: string | undefined |...|
|`loadCliSettings`|fn||251-270|export function loadCliSettings(home?: string): CliSettings|
|`loadConfiguredApiKey`|fn||282-285|export function loadConfiguredApiKey(home?: string): stri...|
|`saveCliSettings`|fn||304-359|export function saveCliSettings(settings: CliSettings, ho...|


---

# clientSnippets.ts | TypeScript | 143L | 6 symbols | 0 imports | 9 comments
> Path: `src/utils/clientSnippets.ts`
- @brief Generic MCP-client registration snippet renderer for stdio and Streamable HTTP.
- @details Produces valid JSON `mcpServers` registration snippets without targeting
specific CLI agents or modifying any file on disk (PRJ-010, REQ-092, REQ-093, REQ-270).
- @satisfies PRJ-010, REQ-092, REQ-093, REQ-270

## Definitions

- type `export type SnippetTransport = "stdio" | "http";` (L10)
- @brief Supported MCP transports for the generated registration entry.
- type `export type SnippetLauncher = "npx" | "node" | "bin";` (L13)
- @brief stdio launcher strategy: `npx` one-shot, `node` with a script path, or the installed `bin`.
### iface `export interface SnippetOptions` (L22-30)
- @brief Options controlling generic snippet rendering.
- @details All fields optional; defaults: transport `stdio`, launcher `npx`,
serverName `mcp-google-api`, HTTP host `127.0.0.1`, port 3000. When `url` is
set under HTTP transport, it overrides `host`/`port` after `http:`/`https:` validation.
- @satisfies REQ-092, REQ-270

### iface `export interface SnippetResult` (L38-41)
- @brief Rendered snippet plus stderr guidance notes.
- @details `json` is a complete pretty-printed `mcpServers` registration
object (parses with `JSON.parse`); `notes` are human guidance lines the CLI
prints on stderr so stdout stays pure JSON (PRJ-008).

### fn `export function validateSnippetHttpUrl(rawUrl: string): string` (L59-80)
- @brief Validates an explicit HTTP/HTTPS endpoint URL for `snippet --transport http --url`.
- @details Trims input, verifies it parses with `URL`, enforces `http:` or `https:` protocol,
rejects embedded credentials or whitespace, and returns the exact trimmed URL string
(REQ-270). Pure; complexity O(n).
- @param rawUrl {string} Raw `--url` argument from the CLI or caller.
- @return {string} Validated remote endpoint URL string.
- @throws {Error} When the URL is empty, malformed, contains credentials, or is not `http:`/`https:`.
- @satisfies REQ-270

### fn `export function renderClientSnippet(options: SnippetOptions = {}): SnippetResult` (L99-143)
- @brief Renders a valid generic MCP-client registration snippet without writing files.
- @details stdio transport: launcher `npx` -> `npx -y mcp-google-api start
--stdio`; `bin` -> installed `mcp-google-api start --stdio`; `node` ->
`node <commandPath> start --stdio` and throws when `commandPath` is
missing. HTTP transport: when `options.url` is provided, validates it as an
`https://` or `http://` URL (REQ-270) and emits `{ url }`; otherwise emits
`{ url: "http://<host>:<port>/mcp" }`. Entries embed no API key and no
environment payload (REQ-093): the registered server loads its key at startup
from the persisted `api-key` setting (REQ-142), and the stderr notes say so.
Pure: no filesystem or network access; output is JSON.stringify'd with 2-space indent.
Complexity O(1).
- @param options {SnippetOptions} Rendering options; defaults apply when omitted.
- @return {SnippetResult} Pretty-printed JSON snippet plus stderr notes.
- @throws {Error} When launcher is `node` without `commandPath`, or `--url` is invalid.
- @satisfies PRJ-010, REQ-092, REQ-093, REQ-270

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`SnippetTransport`|type||10||
|`SnippetLauncher`|type||13||
|`SnippetOptions`|iface||22-30|export interface SnippetOptions|
|`SnippetResult`|iface||38-41|export interface SnippetResult|
|`validateSnippetHttpUrl`|fn||59-80|export function validateSnippetHttpUrl(rawUrl: string): s...|
|`renderClientSnippet`|fn||99-143|export function renderClientSnippet(options: SnippetOptio...|


---

# cloudflareAccess.ts | TypeScript | 635L | 24 symbols | 1 imports | 45 comments
> Path: `src/utils/cloudflareAccess.ts`
- @brief Origin-side Cloudflare Access JWT verification and Origin/Host allowlist parsing.
- @details Implements zero-dependency Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`)
verification using Node.js `node:crypto` (`RS256`, `ES256`) and cached JWKS fetches
from `https://<team-domain>/cdn-cgi/access/certs` with single-retry key-rotation
refresh (DES-035, REQ-267). Also provides strict `--allowed-origins` and
`--allowed-hosts` CLI/runtime parsers rejecting wildcard `*` (REQ-268).
- @satisfies DES-035, REQ-267, REQ-268

## Imports
```
import { createPublicKey, verify as cryptoVerify, type JsonWebKey, type KeyObject } from "node:crypto";
```

## Definitions

### iface `export interface CloudflareAccessConfig` (L33-38)
- @brief Validated Cloudflare Access origin verification settings.

### iface `export interface CloudflareAccessClaims` (L41-50)
- @brief Decoded JWT payload claims validated by `CloudflareAccessVerifier`.

- type `export type CloudflareAccessVerifyResult =` (L53)
- @brief Discriminated outcome returned by `CloudflareAccessVerifier.verify`.
### iface `export interface CloudflareAccessVerifierLike` (L65-67)
- @brief Minimal verifier contract accepted by `BaseMcpServer` for dependency injection.

### iface `export interface CloudflareAccessVerifierOptions` (L70-85)
- @brief Constructor options for `CloudflareAccessVerifier`.

### iface `interface ParsedJwtHeader` (L88-91)

### iface `interface CachedJwksKey` (L94-98)

### iface `interface CachedJwks` (L101-105)

### fn `export function normalizeCloudflareTeamDomain(raw: string): string` (L118-141)
- @brief Normalizes and validates a Cloudflare Access team domain.
- @details Accepts either a bare hostname (`myteam.cloudflareaccess.com`) or an
`https://` origin (`https://myteam.cloudflareaccess.com/`), strips the `https://`
scheme and trailing slash, lowercases the hostname, and rejects non-HTTPS schemes,
paths, ports, credentials, or malformed DNS names. Pure; complexity O(n).
- @param raw {string} Raw team domain value from CLI or configuration.
- @return {string} Normalized lowercase team domain hostname.
- @throws {Error} When the value is empty, uses non-HTTPS, or is not a valid hostname.
- @satisfies DES-035, REQ-267

### fn `export function validateCloudflareAccessConfig(teamDomain?: string, audience?: string): CloudflareAccessConfig | undefined` (L161-182)
- @brief Validates paired `--cf-access-team-domain` and `--cf-access-aud` inputs.
- @details Returns `undefined` when both are omitted so origin verification stays
opt-in. Throws when only one of the pair is supplied or when either value is invalid.
Pure; complexity O(n).
- @param teamDomain {string | undefined} Raw `--cf-access-team-domain` argument.
- @param audience {string | undefined} Raw `--cf-access-aud` argument.
- @return {CloudflareAccessConfig | undefined} Validated config pair, or undefined when disabled.
- @throws {Error} When only one option is provided or validation fails.
- @satisfies DES-035, REQ-267

### fn `export function parseAllowedOrigins(raw: string | readonly string[] | undefined): string[]` (L195-229)
- @brief Parses and validates `--allowed-origins` entries for strict CORS enforcement.
- @details Accepts a comma-separated string or string array, validates every item as a
concrete `http://` or `https://` origin without paths/queries/fragments, deduplicates,
and rejects wildcard `*` so `Access-Control-Allow-Origin: *` is never emitted (REQ-268).
Pure; complexity O(n).
- @param raw {string | readonly string[] | undefined} Raw origin allowlist input.
- @return {string[]} Deduplicated normalized origin list (empty when undefined).
- @throws {Error} On wildcard `*`, empty list when flag was explicitly passed, or invalid origin URL.
- @satisfies REQ-268

### fn `export function parseAllowedHosts(raw: string | readonly string[] | undefined): string[]` (L241-273)
- @brief Parses and validates `--allowed-hosts` entries for HTTP `Host` header allowlisting.
- @details Accepts a comma-separated string or string array, trims and lowercases each
`host` or `host:port` token, deduplicates, and rejects wildcards, schemes, or paths
(REQ-268). Pure; complexity O(n).
- @param raw {string | readonly string[] | undefined} Raw host allowlist input.
- @return {string[]} Deduplicated lowercase host list (empty when undefined).
- @throws {Error} On wildcard `*`, empty list when flag was explicitly passed, or malformed host token.
- @satisfies REQ-268

### fn `export function extractCloudflareAccessJwt(headers: Record<string, string | string[] | undefined>): string | undefined` (L283-293)
- @brief Extracts the trimmed `Cf-Access-Jwt-Assertion` header value from HTTP headers.
- @details Handles both string and string-array representations, returning undefined when
absent or blank. Pure; complexity O(1).
- @param headers {Record<string, string | string[] | undefined>} Incoming HTTP request headers.
- @return {string | undefined} Raw compact JWT string, or undefined if absent.
- @satisfies DES-035, REQ-267

### fn `function decodeJwtJsonSegment(segment: string): Record<string, unknown> | null` (L301-315)
- @brief Decodes one base64url-encoded JSON object segment from a compact JWT.
- @param segment {string} Base64url-encoded header or payload segment.
- @return {Record<string, unknown> | null} Parsed plain object, or null when invalid.
- @satisfies DES-035

### fn `function verifySignatureWithKey(alg: string, signingInput: Buffer, signature: Buffer, key: CachedJwksKey): boolean` (L328-356)
- @brief Verifies a compact JWS signature against a candidate `KeyObject`.
- @details Supports `RS256` (`RSA-SHA256`) and `ES256` (`SHA256` with IEEE P1363 encoding
as mandated by RFC 7515). Pure; complexity O(1) cryptographic verify.
- @param alg {string} JWS algorithm identifier (`RS256` or `ES256`).
- @param signingInput {Buffer} ASCII bytes of `<header>.<payload>`.
- @param signature {Buffer} Raw decoded signature bytes.
- @param key {CachedJwksKey} Candidate JWK public key object.
- @return {boolean} True when the signature is cryptographically valid.
- @satisfies DES-035, REQ-267

### class `export class CloudflareAccessVerifier implements CloudflareAccessVerifierLike` : CloudflareAccessVerifierLike (L367-635)
- @brief Origin-side Cloudflare Access JWT verifier backed by cached JWKS and `node:crypto`.
- @details Verifies `Cf-Access-Jwt-Assertion` tokens (`RS256` and `ES256`), validates
`iss`, `aud`, `exp`, and `nbf` claims with bounded clock skew, caches JWKS from
`https://<team-domain>/cdn-cgi/access/certs`, deduplicates concurrent certificate
fetches, and performs a single cache-busting refresh when an unseen `kid` appears
during Cloudflare Access key rotation (DES-035, REQ-267). Zero external dependencies.
- @satisfies DES-035, REQ-267
- fn `constructor(options: CloudflareAccessVerifierOptions)` (L386-400)
  - @brief Constructs a verifier for one Cloudflare Access team domain and application AUD.
  - @param options {CloudflareAccessVerifierOptions} Team domain, AUD tag, and injectable seams.
  - @throws {Error} When `teamDomain` or `audience` is invalid.
  - @satisfies DES-035, REQ-267
- fn `getIssuer(): string` (L407-409)
  - @brief Returns the normalized Cloudflare Access issuer URL (`https://<team-domain>`).
  - @return {string} Expected JWT `iss` claim value.
  - @satisfies DES-035, REQ-267
- fn `getCertsUrl(): string` (L416-418)
  - @brief Returns the Cloudflare Access JWKS endpoint URL.
  - @return {string} `https://<team-domain>/cdn-cgi/access/certs`.
  - @satisfies DES-035, REQ-267
- fn `clearCache(): void` (L425-427)
  - @brief Clears the cached JWKS key set.
  - @return {void}
  - @satisfies DES-035
- fn `private async getJwks(forceRefresh: boolean): Promise<{ jwks: CachedJwks; fromCache: boolean }>` (L438-460)
  - @brief Fetches and parses the Cloudflare Access JWKS document, honoring TTL caching.
  - @details Shares concurrent in-flight refreshes to prevent thundering-herd requests.
Side effects: outbound HTTPS GET to `certsUrl` on cache miss or forced rotation refresh.
  - @param forceRefresh {boolean} True to bypass a fresh cache entry (key rotation retry).
  - @return {Promise<{ jwks: CachedJwks; fromCache: boolean }>} Resolved key set and cache hit flag.
  - @throws {Error} When the HTTP fetch fails or returns an invalid JWKS payload.
  - @satisfies DES-035, REQ-267
- fn `private async fetchJwksFromOrigin(): Promise<CachedJwks>` (L468-514)
  - @brief Executes one HTTP fetch against `certsUrl` and compiles valid JWK public keys.
  - @return {Promise<CachedJwks>} Compiled `KeyObject` index keyed by `kid`.
  - @throws {Error} On network error, non-2xx HTTP status, or malformed JWKS JSON.
  - @satisfies DES-035, REQ-267
- fn `async verify(token: string): Promise<CloudflareAccessVerifyResult>` (L526-619)
  - @brief Verifies a compact `Cf-Access-Jwt-Assertion` JWT string.
  - @details Validates compact 3-part syntax, `RS256`/`ES256` algorithm, `iss`, `aud`,
`exp`, `nbf`, and cryptographic signature against cached JWKS (retrying once with
cache refresh on an unknown `kid`). Never throws; failures return `{ ok: false, reason }`
without echoing the raw token. Complexity O(k) in JWKS key count (O(1) with `kid`).
  - @param token {string} Compact JWT from `Cf-Access-Jwt-Assertion`.
  - @return {Promise<CloudflareAccessVerifyResult>} Verified claims/email or failure reason.
  - @satisfies DES-035, REQ-267
- fn `private selectCandidateKeys(jwks: CachedJwks, kid?: string): CachedJwksKey[]` (L628-634)
  - @brief Selects candidate JWKS keys matching the JWT header `kid` (or all keys if `kid` is absent).
  - @param jwks {CachedJwks} Loaded JWKS snapshot.
  - @param kid {string | undefined} Optional JWT header key identifier.
  - @return {CachedJwksKey[]} Candidate public keys for signature verification.
  - @satisfies DES-035

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`CloudflareAccessConfig`|iface||33-38|export interface CloudflareAccessConfig|
|`CloudflareAccessClaims`|iface||41-50|export interface CloudflareAccessClaims|
|`CloudflareAccessVerifyResult`|type||53||
|`CloudflareAccessVerifierLike`|iface||65-67|export interface CloudflareAccessVerifierLike|
|`CloudflareAccessVerifierOptions`|iface||70-85|export interface CloudflareAccessVerifierOptions|
|`ParsedJwtHeader`|iface||88-91|interface ParsedJwtHeader|
|`CachedJwksKey`|iface||94-98|interface CachedJwksKey|
|`CachedJwks`|iface||101-105|interface CachedJwks|
|`normalizeCloudflareTeamDomain`|fn||118-141|export function normalizeCloudflareTeamDomain(raw: string...|
|`validateCloudflareAccessConfig`|fn||161-182|export function validateCloudflareAccessConfig(teamDomain...|
|`parseAllowedOrigins`|fn||195-229|export function parseAllowedOrigins(raw: string | readonl...|
|`parseAllowedHosts`|fn||241-273|export function parseAllowedHosts(raw: string | readonly ...|
|`extractCloudflareAccessJwt`|fn||283-293|export function extractCloudflareAccessJwt(headers: Recor...|
|`decodeJwtJsonSegment`|fn||301-315|function decodeJwtJsonSegment(segment: string): Record<st...|
|`verifySignatureWithKey`|fn||328-356|function verifySignatureWithKey(alg: string, signingInput...|
|`CloudflareAccessVerifier`|class||367-635|export class CloudflareAccessVerifier implements Cloudfla...|
|`CloudflareAccessVerifier.constructor`|fn||386-400|constructor(options: CloudflareAccessVerifierOptions)|
|`CloudflareAccessVerifier.getIssuer`|fn||407-409|getIssuer(): string|
|`CloudflareAccessVerifier.getCertsUrl`|fn||416-418|getCertsUrl(): string|
|`CloudflareAccessVerifier.clearCache`|fn||425-427|clearCache(): void|
|`CloudflareAccessVerifier.getJwks`|fn||438-460|private async getJwks(forceRefresh: boolean): Promise<{ j...|
|`CloudflareAccessVerifier.fetchJwksFromOrigin`|fn||468-514|private async fetchJwksFromOrigin(): Promise<CachedJwks>|
|`CloudflareAccessVerifier.verify`|fn||526-619|async verify(token: string): Promise<CloudflareAccessVeri...|
|`CloudflareAccessVerifier.selectCandidateKeys`|fn||628-634|private selectCandidateKeys(jwks: CachedJwks, kid?: strin...|


---

# concurrency.ts | TypeScript | 71L | 2 symbols | 0 imports | 2 comments
> Path: `src/utils/concurrency.ts`
- @brief Shared bounded-concurrency asynchronous mapping utility.
- @details Executes async work over an input sequence using a fixed-size worker
pool so outbound API fan-out remains bounded while preserving exact input
ordering and fail-fast error propagation. Complexity: O(N) time overhead,
O(N) output space, O(concurrency) active promises.
- @satisfies REQ-023, REQ-032, REQ-056, REQ-062, REQ-066, REQ-077, LIM-006

## Definitions

### fn `export async function mapWithConcurrency<T, R>(items: readonly T[], concurrency: number, mapper: (item: T, index: number) => Promise<R>): Promise<R[]>` (L26-71)
- @brief Maps an input sequence asynchronously with a strict upper bound on concurrent in-flight promises.
- @details Normalizes `concurrency` to at least 1 (`Math.max(1, Math.floor(concurrency))`, or 1 when
non-finite/non-positive; `Infinity` spawns up to `items.length` workers) and starts at most
`Math.min(limit, items.length)` workers that pull the next unclaimed index in order. Output slots
mirror input indices regardless of completion order. On the first mapper rejection, workers stop
claiming new indices and the returned promise rejects fail-fast with that error.
Complexity: O(N) scheduling overhead, O(N) output storage. Side effects: invokes `mapper` for each item.
- @param items {readonly T[]} Input items to process.
- @param concurrency {number} Maximum number of concurrent mapper executions (clamped to >= 1).
- @param mapper {(item: T, index: number) => Promise<R>} Async transform function applied to each item.
- @return {Promise<R[]>} Mapped results in exact input order.
- @throws {unknown} Re-throws the first rejection produced by `mapper`.
- @satisfies REQ-023, REQ-032, REQ-056, REQ-062, REQ-066, REQ-077, LIM-006

### fn `const runWorker = async (): Promise<void> =>` (L48-62)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`mapWithConcurrency`|fn||26-71|export async function mapWithConcurrency<T, R>(items: rea...|
|`runWorker`|fn||48-62|const runWorker = async (): Promise<void> =>|


---

# configCli.ts | TypeScript | 480L | 20 symbols | 6 imports | 22 comments
> Path: `src/utils/configCli.ts`
- @brief Command handlers and argument parsing of the configuration interface.
- @details Implements the pre-yargs command surface `--print [Path]`,
`--info [Path]`, `--print-raw`, `--get Path`, `--set Path Value`, and
`--unset Path` (PRJ-023, REQ-200-REQ-208). Every handler bootstraps the
settings file from schema defaults (REQ-199), resolves the canonical path
against the canonical schema (REQ-194), renders through the shared tree and
table renderers (REQ-209, REQ-217), writes valid output to stdout, English
diagnostics to stderr, and returns exit code 0 or 1 (REQ-208, REQ-219).
- @note Existing settings subcommands (`tools`, `host`, `port`, `auto-update`,
`api-key`) keep writing through the same settings module (REQ-223).
- @satisfies DES-025, DES-028, PRJ-023, REQ-199, REQ-200, REQ-208, REQ-223

## Imports
```
import { readFileSync } from "node:fs";
import serverConfigs from "../config.js";
import {
import { renderConfigTree } from "./configRenderer.js";
import { buildConfigInfoView, buildConfigPrintView } from "./configView.js";
import {
```

## Definitions

- type `export type ConfigAction = "--print" | "--info" | "--print-raw" | "--get" | "--set" | "--unset";` (L42)
- @brief Configuration interface action selected by the first argument.
- @details Exactly the six supported flags; no alternate mutation flag is
accepted (PRJ-023).
- @satisfies PRJ-023
### iface `export interface ConfigCommandInvocation` (L57-61)
- @brief Parsed configuration interface invocation.
- @details `path` is present for `--print`, `--info`, `--get`, `--set`, and
`--unset` (optional for the first two); `value` only for `--set`.
- @satisfies PRJ-023

- type `export type ConfigCommandParse =` (L69)
- @brief Result of detecting a configuration interface invocation in argv.
- @details `matched: false` means the argv belongs to yargs; `matched: true`
with `ok: false` carries an English usage diagnostic (REQ-208).
- @satisfies REQ-208
### iface `export interface ConfigOutputStream` (L80-82)
- @brief Configurable output sink accepting text or raw bytes.
- @details `--print-raw` writes the settings file bytes through this sink so the
raw JSON file content is preserved unchanged (REQ-202).
- @satisfies REQ-202

### iface `export interface ConfigCommandStreams` (L89-92)
- @brief Injectable stdout/stderr sinks of the configuration interface.
- @details Defaults to the process streams; tests inject capturing sinks.
- @satisfies REQ-208

### iface `export interface ConfigCommandOptions` (L100-103)
- @brief Options shared by every configuration interface handler.
- @details `home` scopes the settings file to an alternative home root; `streams`
injects the output sinks.
- @satisfies REQ-199

### fn `export function createConfigSchemaContext(): ConfigSchemaContext` (L136-140)
- @brief Builds the schema validation context from the live MCP tool registry.
- @details Tool names come from the registered MCP tool registry (PRJ-001,
REQ-222).
- @return {ConfigSchemaContext} Registry inputs for constraint validation.
- @note Complexity O(n) in registry size.
- @satisfies REQ-222

### fn `export function parseConfigCommand(args: readonly string[]): ConfigCommandParse` (L152-187)
- @brief Detects and parses a configuration interface invocation.
- @details Requires the action flag to be the first argument and validates the
exact argument count of each action, so no implicit mutation flag or partial
success is accepted (REQ-208).
- @param args {readonly string[]} Post-entry argument vector (argv slice 2).
- @return {ConfigCommandParse} Not-matched marker, invocation, or usage diagnostic.
- @note Complexity O(n) in argument count. Pure.
- @satisfies PRJ-023, REQ-208

- fn `const reject = (error: string): ConfigCommandParse => ({ matched: true, ok: false, error });` (L158)
### fn `function resolveStreams(options: ConfigCommandOptions): ConfigCommandStreams` (L195-197)
- @brief Resolves the effective output sinks of one handler call.
- @param options {ConfigCommandOptions} Handler options.
- @return {ConfigCommandStreams} Injected or process streams.
- @note Complexity O(1). Pure.

### fn `function reportConfigFailure(streams: ConfigCommandStreams, action: ConfigAction, message: string): number` (L210-213)
- @brief Reports one configuration command failure on stderr.
- @details Diagnostics always go to stderr and the handler returns exit code 1
without stdout output (REQ-208).
- @param streams {ConfigCommandStreams} Output sinks.
- @param action {ConfigAction} Failing action flag.
- @param message {string} English diagnostic.
- @return {number} Exit code 1.
- @note Complexity O(n) in message length.
- @satisfies REQ-208, REQ-219

### fn `function loadConfigurationForRead(home?: string): { readonly ok: true; readonly settings: ConfigDocument } | { readonly ok: false; readonly error: string }` (L224-233)
- @brief Loads the current configuration after bootstrapping the settings file.
- @details Tolerant load used by the read-only commands so a hand-edited file
still renders with schema defaults for invalid fields (DES-018); mutation
commands validate the document strictly instead (REQ-206).
- @param home {string | undefined} Home-directory override.
- @return {{ ok: true; settings: ConfigDocument } | { ok: false; error: string }} Settings or diagnostic.
- @satisfies REQ-199, DES-018

### fn `function loadConfigurationForWrite(home: string | undefined, context: ConfigSchemaContext): { readonly ok: true; readonly settings: ConfigDocument } | { readonly ok: false; readonly error: string }` (L245-263)
- @brief Loads and strictly validates the document targeted by a mutation.
- @details Bootstraps the file, parses it without normalizing, and validates the
whole document against the schema so an invalid file is reported instead of
silently rewritten (REQ-206).
- @param home {string | undefined} Home-directory override.
- @param context {ConfigSchemaContext} Registered tool name registry.
- @return {{ ok: true; settings: ConfigDocument } | { ok: false; error: string }} Validated settings or diagnostic.
- @satisfies REQ-199, REQ-206

### fn `export function runConfigPrintCommand(options: ConfigCommandOptions & { info: boolean; path?: string }` (L278-279)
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

### fn `export function runConfigPrintRawCommand(options: ConfigCommandOptions = {}): number` (L313-329)
- @brief Writes the raw settings file bytes to stdout unchanged.
- @details Byte-preserving debug output: no tree formatting, no re-serialization,
no heading, and no trailing text (REQ-202). The file is bootstrapped from
defaults first so the command always has a document to print (REQ-199).
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Exit code 0 on success, 1 on failure.
- @satisfies REQ-199, REQ-202

### fn `export function runConfigGetCommand(path: string, options: ConfigCommandOptions = {}): number` (L341-357)
- @brief Emits one addressed configuration value as bare JSON.
- @details No labels, tree decoration, prompts, or confirmations, so the output
pipes into JSON tooling directly (REQ-203). Section targets yield a JSON
object; parameter targets yield their typed value.
- @param path {string} Canonical path argument.
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Exit code 0 on success, 1 on failure.
- @satisfies REQ-194, REQ-203, REQ-208

### fn `export function runConfigSetCommand(path: string, rawValue: string, options: ConfigCommandOptions = {}): number` (L370-392)
- @brief Applies one validated `--set` mutation and persists it atomically.
- @details Parses the value into the schema type, validates the resulting
document, persists it durably, and prints an English confirmation naming the
full canonical path (REQ-204, REQ-206, REQ-207).
- @param path {string} Canonical path argument.
- @param rawValue {string} Raw value argument.
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Exit code 0 on success, 1 on failure.
- @satisfies REQ-204, REQ-206, REQ-207

### fn `export function runConfigUnsetCommand(path: string, options: ConfigCommandOptions = {}): number` (L404-426)
- @brief Applies one validated `--unset` mutation and persists it atomically.
- @details Restores the schema default of a parameter or section, persists it
durably, and prints an English confirmation naming the full canonical path
(REQ-205, REQ-206, REQ-207).
- @param path {string} Canonical path argument.
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Exit code 0 on success, 1 on failure.
- @satisfies REQ-205, REQ-206, REQ-207

### fn `export function runConfigCommandInvocation(invocation: ConfigCommandInvocation, options: ConfigCommandOptions = {}` (L437-439)
- @brief Dispatches one parsed invocation to its handler.
- @details Single dispatch surface of the configuration interface; the returned
code becomes the process exit code (REQ-208).
- @param invocation {ConfigCommandInvocation} Parsed invocation.
- @param options {ConfigCommandOptions} Handler options.
- @return {number} Handler exit code.
- @satisfies PRJ-023, REQ-208

### fn `export function runConfigCommandIfMatched(args: readonly string[], options: ConfigCommandOptions = {}): boolean` (L467-480)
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
|`ConfigAction`|type||42||
|`ConfigCommandInvocation`|iface||57-61|export interface ConfigCommandInvocation|
|`ConfigCommandParse`|type||69||
|`ConfigOutputStream`|iface||80-82|export interface ConfigOutputStream|
|`ConfigCommandStreams`|iface||89-92|export interface ConfigCommandStreams|
|`ConfigCommandOptions`|iface||100-103|export interface ConfigCommandOptions|
|`createConfigSchemaContext`|fn||136-140|export function createConfigSchemaContext(): ConfigSchema...|
|`parseConfigCommand`|fn||152-187|export function parseConfigCommand(args: readonly string[...|
|`reject`|fn||158|const reject = (error: string): ConfigCommandParse => ({ ...|
|`resolveStreams`|fn||195-197|function resolveStreams(options: ConfigCommandOptions): C...|
|`reportConfigFailure`|fn||210-213|function reportConfigFailure(streams: ConfigCommandStream...|
|`loadConfigurationForRead`|fn||224-233|function loadConfigurationForRead(home?: string): { reado...|
|`loadConfigurationForWrite`|fn||245-263|function loadConfigurationForWrite(home: string | undefin...|
|`runConfigPrintCommand`|fn||278-279|export function runConfigPrintCommand(options: ConfigComm...|
|`runConfigPrintRawCommand`|fn||313-329|export function runConfigPrintRawCommand(options: ConfigC...|
|`runConfigGetCommand`|fn||341-357|export function runConfigGetCommand(path: string, options...|
|`runConfigSetCommand`|fn||370-392|export function runConfigSetCommand(path: string, rawValu...|
|`runConfigUnsetCommand`|fn||404-426|export function runConfigUnsetCommand(path: string, optio...|
|`runConfigCommandInvocation`|fn||437-439|export function runConfigCommandInvocation(invocation: Co...|
|`runConfigCommandIfMatched`|fn||467-480|export function runConfigCommandIfMatched(args: readonly ...|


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

# configResolver.ts | TypeScript | 273L | 11 symbols | 2 imports | 14 comments
> Path: `src/utils/configResolver.ts`

## Imports
```
import { isUnsetApiKey, type CliSettings } from "./cliSettings.js";
import { maskSecret, type LogLevel } from "./logger.js";
```

## Definitions

### iface `export interface RuntimeConfigOverrides` (L38-43)
- @brief Higher-priority values that override settings-derived configuration.
- @details Flags parsed from CLI arguments; every field optional. `flag`
source wins over `settings`.

- type `export type RuntimeConfigSource = "flag" | "settings";` (L46)
- @brief Origin tag attached to each resolved configuration field.
### iface `export interface ResolvedRuntimeConfig` (L56-70)
- @brief Typed snapshot of every runtime configuration field with per-field source.
- @details Produced exclusively by `resolveRuntimeConfig`; consumed by all CLI
commands, service runtime, and `doctor` diagnostics (DES-015). `port` is
undefined when the configured value cannot be used as a listen port;
`portRaw` preserves the original value rendering for remediation messages.
- @satisfies DES-015

### fn `export function resolveRuntimeConfig(settings: CliSettings, overrides: RuntimeConfigOverrides = {}` (L88-90)
- @brief Resolves runtime configuration from the persisted settings plus flag overrides.
- @details Priority per field: overrides (`flag`) > persisted settings
(`settings`). The persisted settings file is the only non-flag configuration
source (DES-015); no environment variable is consulted. Port handling:
flag port used as-is; settings port kept when it is an integer in 1..65535,
otherwise left undefined with the raw rendering preserved in `portRaw`.
`apiKey` normalizes unset settings values to undefined (DES-023).
`autoUpdateDisabled` is the negation of the persisted `autoUpdate` field
(DES-024). Pure: reads inputs only, mutates nothing. Complexity O(1).
- @param settings {CliSettings} Persisted settings loaded via `loadCliSettings`.
- @param overrides {RuntimeConfigOverrides} Flag-derived overrides; defaults to none.
- @return {ResolvedRuntimeConfig} Fully typed configuration with per-field sources.
- @see validateHttpEndpoint
- @satisfies DES-015, REQ-008

### iface `export interface ConfigDiagnostics` (L143-150)
- @brief Per-field effective-value diagnostic structure with masked secrets.
- @details Every field carries its resolved value (masked when secret) and its
`RuntimeConfigSource`; produced by `describeRuntimeConfig` and embedded in
`doctor` local reports.

### fn `export function describeRuntimeConfig(config: ResolvedRuntimeConfig): ConfigDiagnostics` (L161-177)
- @brief Builds a serializable diagnostic view of a resolved configuration.
- @details Maps `ResolvedRuntimeConfig` to `ConfigDiagnostics`, masking the API
key via `maskSecret` so the result is safe to print. Complexity O(1); pure.
- @param config {ResolvedRuntimeConfig} Configuration produced by `resolveRuntimeConfig`.
- @return {ConfigDiagnostics} Masked, source-annotated diagnostics.
- @see maskSecret
- @satisfies REQ-089, DES-016

### fn `export function formatConfigDiagnostics(diagnostics: ConfigDiagnostics): string` (L188-197)
- @brief Formats config diagnostics as one compact human-readable line.
- @details Joins `key=value (source)` fragments; the API key is pre-masked by
`describeRuntimeConfig`. Used as `doctor` check detail text. Complexity O(1).
- @param diagnostics {ConfigDiagnostics} Output of `describeRuntimeConfig`.
- @return {string} Single-line `;`-separated diagnostic string.
- @see describeRuntimeConfig
- @satisfies REQ-089

### iface `export interface HttpEndpointValidation` (L204-207)
- @brief Outcome of HTTP endpoint validation over a resolved configuration.
- @details `valid` is false when `errors` is non-empty; each error is a
remediation-oriented message.

### fn `export function validateHttpEndpoint(config: ResolvedRuntimeConfig): HttpEndpointValidation` (L218-227)
- @brief Validates the HTTP bind endpoint of a resolved configuration.
- @details Rules: port must be defined, an integer in 1..65535; host must be a
non-empty string. Returns every violated rule as a remediation message.
Pure; complexity O(1).
- @param config {ResolvedRuntimeConfig} Configuration to validate.
- @return {HttpEndpointValidation} `valid` plus per-rule error messages.
- @satisfies REQ-009

### iface `export interface EnabledToolsResolution` (L235-240)
- @brief Result of resolving the persisted `enabledTools` allowlist.
- @details `names` is the effective tool-name list; `matched` counts allowlist
hits; `fallback` is true when the allowlist matched zero tools and the full
set is returned (REQ-012); `requested` lists the parsed allowlist items.

### fn `export function resolveEnabledToolNames(allToolNames: readonly string[], raw: string | undefined): EnabledToolsResolution` (L253-273)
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
|`RuntimeConfigOverrides`|iface||38-43|export interface RuntimeConfigOverrides|
|`RuntimeConfigSource`|type||46||
|`ResolvedRuntimeConfig`|iface||56-70|export interface ResolvedRuntimeConfig|
|`resolveRuntimeConfig`|fn||88-90|export function resolveRuntimeConfig(settings: CliSetting...|
|`ConfigDiagnostics`|iface||143-150|export interface ConfigDiagnostics|
|`describeRuntimeConfig`|fn||161-177|export function describeRuntimeConfig(config: ResolvedRun...|
|`formatConfigDiagnostics`|fn||188-197|export function formatConfigDiagnostics(diagnostics: Conf...|
|`HttpEndpointValidation`|iface||204-207|export interface HttpEndpointValidation|
|`validateHttpEndpoint`|fn||218-227|export function validateHttpEndpoint(config: ResolvedRunt...|
|`EnabledToolsResolution`|iface||235-240|export interface EnabledToolsResolution|
|`resolveEnabledToolNames`|fn||253-273|export function resolveEnabledToolNames(allToolNames: rea...|


---

# configSchema.ts | TypeScript | 593L | 21 symbols | 1 imports | 26 comments
> Path: `src/utils/configSchema.ts`
- @brief Canonical configuration schema for the mcp-google-api settings file.
- @details Single source of truth for the configuration section tree, canonical
CLI path grammar, typed value parsing, constraint validation, schema
defaults, and display encoding (DES-025, DES-029). The persisted document is
one flat JSON object; the schema projects it onto the top-level section
`Settings` so every consumer (path resolution, `--print`, `--info`, `--get`,
`--set`, `--unset`, and the CLI help) reads the same node set (REQ-193,
REQ-220). Sections and parameters are declared in the on-disk key order
(`apiKey`, `autoUpdate`, `autoUpdateIntervalMinutes`, `enabledTools`, `host`,
`port`, `logLevel`).
- @note Pure module: no filesystem, network, or process access.
- @satisfies DES-025, DES-029, REQ-193, REQ-194

## Imports
```
import { LOG_LEVELS, isLogLevel, type LogLevel } from "./logger.js";
```

## Definitions

- type `export type ConfigParameterType = "String" | "Boolean" | "Integer";` (L31)
- @brief Scalar type tag of one configuration parameter.
- @satisfies DES-025, REQ-193
### iface `export interface ConfigDocument` (L39-47)
- @brief Typed configuration document persisted at the settings path.
- @details Mirrors the DES-018 JSON shape exactly; every field is required and
carries a schema default (DES-018, DES-024, DES-025, REQ-193).
- @satisfies DES-018, DES-024, DES-025, REQ-193

### iface `export interface ConfigParameter` (L56-62)
- @brief Declaration of one configuration leaf parameter.
- @details `token` is the byte-exact CLI and display identifier (REQ-193);
`constraints` renders the `--info` type badge; `example` is a schema-valid
value used by published `--info` commands (REQ-215).
- @satisfies DES-025, REQ-193, REQ-215

### iface `export interface ConfigSection` (L70-74)
- @brief Declaration of one configuration section node.
- @details Section tokens are canonical CLI path prefixes and carry no
parameters below their direct children (REQ-193, REQ-211).
- @satisfies DES-025, REQ-193, REQ-211

### iface `export interface ConfigSchemaContext` (L169-171)
- @brief Runtime registry inputs required by constraint validation.
- @details `toolNames` lists the registered MCP tool names (PRJ-001, REQ-222).
Injected by the caller so this module stays free of registry/model imports.
- @satisfies REQ-222

- type `export type ConfigPathOperation = "value";` (L178)
- @brief Address form of one resolved canonical configuration path.
- @details `value` addresses a section or a whole scalar parameter (REQ-194).
- @satisfies DES-025, REQ-194
### iface `export interface ConfigPathTarget` (L186-191)
- @brief Resolved target of one canonical configuration path.
- @details `parameter` is absent for a section target; `canonicalPath` echoes
the normalized path used in confirmations and diagnostics (REQ-207).
- @satisfies DES-025, REQ-194, REQ-207

- type `export type ConfigPathResult =` (L199)
- @brief Result of resolving a canonical configuration path.
- @details `ok: false` carries an English diagnostic naming the offending path
or token (REQ-195).
- @satisfies REQ-195
- type `export type ConfigParseResult<T> =` (L209)
- @brief Result of one typed value parse or document validation.
- @details `ok: false` carries an English diagnostic; callers MUST abort the
mutation without touching the settings file (REQ-206).
- @satisfies REQ-206
- type `export type ConfigMutationResult =` (L219)
- @brief Result of one `--set`/`--unset` mutation over a typed document.
- @details `settings` is a fresh validated document; `description` is the
English confirmation tail naming the canonical path (REQ-207).
- @satisfies REQ-204, REQ-205, REQ-207
### fn `export function formatConfigPath(section: ConfigSection, parameter: ConfigParameter): string` (L231-233)
- @brief Full canonical path of one parameter.
- @details `Section:Parameter`; used by confirmations, help, and errors (REQ-207).
- @param section {ConfigSection} Owning section.
- @param parameter {ConfigParameter} Addressed parameter.
- @return {string} Canonical colon-separated path.
- @note Complexity O(n) in token lengths. Pure.

### fn `export function formatConfigDisplayValue(value: unknown): string` (L245-248)
- @brief Encodes one configuration value for human-readable display.
- @details Strings become JSON-quoted strings (so newlines render as `\n`),
booleans/numbers JSON literals, objects JSON text (REQ-213, REQ-218).
Never masks or truncates the value (REQ-218).
- @param value {unknown} Typed configuration value.
- @return {string} Single-line display encoding.
- @note Complexity O(n) in the value size. Pure.
- @satisfies REQ-213, REQ-218

### fn `export function describeConfigType(parameter: ConfigParameter): string` (L259-261)
- @brief Renders the `--info` type badge of one parameter.
- @details `[<Type>: <constraints>]` form (REQ-215); the badge follows the
byte-exact parameter token on the heading line (REQ-210).
- @param parameter {ConfigParameter} Addressed parameter.
- @return {string} Type badge without surrounding whitespace.
- @note Complexity O(n). Pure.
- @satisfies REQ-215

### fn `export function parseConfigPath(path: string): ConfigPathResult` (L274-301)
- @brief Resolves a canonical colon-separated configuration path.
- @details Grammar: `Settings` or `Settings:<Parameter>` (REQ-194). Tokens are
case-sensitive and matched against the schema only, never against rendered
labels (REQ-194). Unresolvable tokens or extra path segments yield an English
diagnostic listing the valid alternatives (REQ-195).
- @param path {string} Raw path argument from the command line.
- @return {ConfigPathResult} Resolved target, or the diagnostic message.
- @note Complexity O(sections * parameters). Pure.
- @satisfies REQ-194, REQ-195

### fn `export function validateConfigValue(parameter: ConfigParameter, value: unknown, context: ConfigSchemaContext): ConfigParseResult<unknown>` (L325-399)
- @brief Validates one candidate value against its parameter constraints.
- @details Enforces the `enabledTools` `*`/comma-list tool registry constraint,
`port` integer range 1..65535, `autoUpdateIntervalMinutes` integer range
1..1440, `logLevel` enum (`debug|info|warn|error`), non-empty `host`,
boolean `autoUpdate`, and plain-string `apiKey` (REQ-193, REQ-206, REQ-222).
- @param parameter {ConfigParameter} Addressed parameter.
- @param value {unknown} Candidate typed value.
- @param context {ConfigSchemaContext} Registered MCP tool name registry.
- @return {ConfigParseResult<unknown>} Normalized value or diagnostic.
- @note Complexity O(n) in list length. Pure.
- @satisfies REQ-206, REQ-222

### fn `export function parseConfigInput(parameter: ConfigParameter, raw: string, context: ConfigSchemaContext): ConfigParseResult<unknown>` (L414-430)
- @brief Parses one raw `--set` argument into the addressed parameter type.
- @details String parameters take the raw argument verbatim (`apiKey` may be
empty); every other type requires a valid JSON literal, so numbers and
booleans stay typed and malformed JSON fails without mutation (REQ-204,
REQ-206).
- @param parameter {ConfigParameter} Addressed parameter.
- @param raw {string} Raw argument text.
- @param context {ConfigSchemaContext} Registered MCP tool name registry.
- @return {ConfigParseResult<unknown>} Parsed and validated value, or diagnostic.
- @note Complexity O(n) in argument length. Pure.
- @satisfies REQ-204, REQ-206

### fn `export function validateConfigDocument(document: unknown, context: ConfigSchemaContext): ConfigParseResult<ConfigDocument>` (L444-473)
- @brief Validates a complete candidate configuration document.
- @details Reads every schema field, applies the schema default when the key is
absent, validates each value, and returns a normalized typed document. Unknown
keys are not part of the schema and are dropped on the next persistence
(REQ-206, REQ-250). Diagnostics name the offending canonical path.
- @param document {unknown} Parsed JSON document.
- @param context {ConfigSchemaContext} Registered MCP tool name registry.
- @return {ConfigParseResult<ConfigDocument>} Normalized document, or diagnostic.
- @note Complexity O(parameters * value size). Pure.
- @satisfies REQ-204, REQ-206, REQ-250

### fn `function copyConfigDocument(settings: ConfigDocument): ConfigDocument` (L481-491)
- @brief Copies a configuration document into a mutable independent object.
- @param settings {ConfigDocument} Source document.
- @return {ConfigDocument} Independent copy of the configuration document.
- @note Complexity O(1). Pure.

### fn `export function readConfigValue(settings: ConfigDocument, target: ConfigPathTarget): ConfigParseResult<unknown>` (L503-512)
- @brief Reads the value addressed by one resolved canonical path.
- @details Section targets yield a JSON object in schema key order; parameter
targets yield the whole typed value (REQ-203).
- @param settings {ConfigDocument} Validated configuration document.
- @param target {ConfigPathTarget} Resolved canonical path.
- @return {ConfigParseResult<unknown>} Addressed value.
- @note Complexity O(parameters) for section projection; O(1) for parameter. Pure.
- @satisfies REQ-203

### fn `export function applyConfigSet(settings: ConfigDocument, target: ConfigPathTarget, rawValue: string, context: ConfigSchemaContext): ConfigMutationResult` (L527-559)
- @brief Applies one `--set` operation to a configuration document.
- @details Section targets require a full JSON object validated against the
schema; parameter targets parse the raw argument into the schema type
(REQ-204, REQ-206).
- @param settings {ConfigDocument} Currently validated document.
- @param target {ConfigPathTarget} Resolved canonical path.
- @param rawValue {string} Raw command-line value.
- @param context {ConfigSchemaContext} Registered MCP tool name registry.
- @return {ConfigMutationResult} Mutated document plus confirmation, or diagnostic.
- @note Complexity O(parameters). Pure.
- @satisfies REQ-204, REQ-206

### fn `export function applyConfigUnset(settings: ConfigDocument, target: ConfigPathTarget, context: ConfigSchemaContext): ConfigMutationResult` (L572-593)
- @brief Applies one `--unset` operation to a configuration document.
- @details Section targets restore every schema default; parameter targets
restore the parameter default (REQ-205).
- @param settings {ConfigDocument} Currently validated document.
- @param target {ConfigPathTarget} Resolved canonical path.
- @param context {ConfigSchemaContext} Registered MCP tool name registry.
- @return {ConfigMutationResult} Mutated document plus confirmation, or diagnostic.
- @note Complexity O(parameters). Pure.
- @satisfies REQ-205

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ConfigParameterType`|type||31||
|`ConfigDocument`|iface||39-47|export interface ConfigDocument|
|`ConfigParameter`|iface||56-62|export interface ConfigParameter|
|`ConfigSection`|iface||70-74|export interface ConfigSection|
|`ConfigSchemaContext`|iface||169-171|export interface ConfigSchemaContext|
|`ConfigPathOperation`|type||178||
|`ConfigPathTarget`|iface||186-191|export interface ConfigPathTarget|
|`ConfigPathResult`|type||199||
|`ConfigParseResult`|type||209||
|`ConfigMutationResult`|type||219||
|`formatConfigPath`|fn||231-233|export function formatConfigPath(section: ConfigSection, ...|
|`formatConfigDisplayValue`|fn||245-248|export function formatConfigDisplayValue(value: unknown):...|
|`describeConfigType`|fn||259-261|export function describeConfigType(parameter: ConfigParam...|
|`parseConfigPath`|fn||274-301|export function parseConfigPath(path: string): ConfigPath...|
|`validateConfigValue`|fn||325-399|export function validateConfigValue(parameter: ConfigPara...|
|`parseConfigInput`|fn||414-430|export function parseConfigInput(parameter: ConfigParamet...|
|`validateConfigDocument`|fn||444-473|export function validateConfigDocument(document: unknown,...|
|`copyConfigDocument`|fn||481-491|function copyConfigDocument(settings: ConfigDocument): Co...|
|`readConfigValue`|fn||503-512|export function readConfigValue(settings: ConfigDocument,...|
|`applyConfigSet`|fn||527-559|export function applyConfigSet(settings: ConfigDocument, ...|
|`applyConfigUnset`|fn||572-593|export function applyConfigUnset(settings: ConfigDocument...|


---

# configView.ts | TypeScript | 311L | 11 symbols | 3 imports | 12 comments
> Path: `src/utils/configView.ts`
- @brief Builds the `--print` and `--info` configuration trees from the schema.
- @details Both views share one node model and one renderer
(`src/utils/configRenderer.ts`); only headings and attached detail formatters
differ (DES-027, DES-029). Trees are built exclusively from schema nodes and
typed values, never from rendered strings or hard-coded fragments
(DES-029). `--print` shows current values (REQ-200, REQ-213); `--info` shows
schema documentation with complete, schema-valid example commands and
`Allowed Values` tables rendered through `renderConfigTable` (REQ-201,
REQ-215, REQ-217).
- @note Pure module: no I/O, no process access.
- @satisfies DES-027, DES-029, REQ-200, REQ-201

## Imports
```
import {
import {
import { LOG_LEVELS } from "./logger.js";
```

## Definitions

- type `export type ConfigViewResult =` (L41)
- @brief Result of building one configuration view.
- @details `ok: false` carries an English diagnostic for stderr (REQ-208).
- @satisfies REQ-208
### fn `export function quoteShellLiteral(value: unknown): string` (L55-66)
- @brief Quotes one published `--info` example value for the shell.
- @details Booleans and numbers stay bare JSON literals; plain strings are
double-quoted with backslash and quote escapes (REQ-215). Examples never
carry prose notes so every published command is copy/pasteable.
- @param value {unknown} Schema-valid example value.
- @return {string} Shell-quoted literal.
- @note Complexity O(n). Pure.
- @satisfies REQ-215

### fn `function sectionHeading(section: ConfigSection): string` (L78-80)
- @brief Builds the heading of one section node.
- @details `Token - [Path: <canonical path>] Description` keeps the token
byte-identical and places the canonical path badge on the heading line
(REQ-210, REQ-211).
- @param section {ConfigSection} Section node.
- @return {string} Marker-free heading text.
- @note Complexity O(n). Pure.
- @satisfies REQ-210, REQ-211

### fn `function buildPrintSectionNode(settings: ConfigDocument, section: ConfigSection, context: ConfigSchemaContext): ConfigRenderNode` (L93-103)
- @brief Builds the `--print` node of one section and its real children.
- @details Children are the schema parameters in declaration order; each
parameter node carries its own scalar value rendering (REQ-200, REQ-213).
- @param settings {ConfigDocument} Current typed configuration.
- @param section {ConfigSection} Section node.
- @param context {ConfigSchemaContext} Registered tool name registry.
- @return {ConfigRenderNode} Section node with real children.
- @note Complexity O(parameters). Pure.
- @satisfies REQ-200, REQ-213

### fn `function buildPrintParameterNode(settings: ConfigDocument, section: ConfigSection, parameter: ConfigParameter, context: ConfigSchemaContext): ConfigRenderNode` (L118-137)
- @brief Builds the `--print` node of one scalar parameter.
- @details Renders `Token = <value> (default)` or
`Token = <value> (custom | default: <JSON default>)` with strings JSON-quoted
and unmasked (REQ-213, REQ-218).
- @param settings {ConfigDocument} Current typed configuration.
- @param section {ConfigSection} Owning section.
- @param parameter {ConfigParameter} Addressed parameter.
- @param context {ConfigSchemaContext} Registered tool name registry.
- @return {ConfigRenderNode} Parameter node.
- @note Complexity O(1). Pure.
- @satisfies REQ-213, REQ-218

### fn `function enabledToolsAllowedValuesTable(context: ConfigSchemaContext): { headers: string[]; rows: string[][] }` (L148-156)
- @brief Builds the `Allowed Values` table of the `enabledTools` parameter.
- @details Row `*` documents the full registry and every registered tool name
follows as its own token row (REQ-215, REQ-222).
- @param context {ConfigSchemaContext} Registered tool name registry.
- @return {{ headers: string[]; rows: string[][] }} `Value | Meaning` rows.
- @note Complexity O(tool names). Pure.
- @satisfies REQ-215, REQ-222

### fn `function logLevelAllowedValuesTable(): { headers: string[]; rows: string[][] }` (L166-181)
- @brief Builds the `Allowed Values` table of the `logLevel` parameter.
- @details Documents every supported log verbosity level with its default marker
and meaning (REQ-215, REQ-222).
- @return {{ headers: string[]; rows: string[][] }} `Value | Default | Meaning` rows.
- @note Complexity O(1). Pure.
- @satisfies REQ-215, REQ-222

### fn `function buildInfoSectionNode(section: ConfigSection, context: ConfigSchemaContext): ConfigRenderNode` (L193-199)
- @brief Builds the `--info` node of one section and its real children.
- @details The section shows its canonical path badge plus a complete
`Reset block` command before its real children (REQ-211, REQ-215).
- @param section {ConfigSection} Section node.
- @param context {ConfigSchemaContext} Registered tool name registry.
- @return {ConfigRenderNode} Section node with real children.
- @note Complexity O(parameters). Pure.
- @satisfies REQ-211, REQ-215

### fn `function buildInfoParameterNode(section: ConfigSection, parameter: ConfigParameter, context: ConfigSchemaContext): ConfigRenderNode` (L215-238)
- @brief Builds the `--info` node of one parameter.
- @details Heading `Token - [Type: constraints] description` followed by a
`Default` detail carrying its restoring `--unset` command and a `Set cmd`
detail with a schema-valid shell-quoted example (REQ-215). `enabledTools`
and `logLevel` attach `Allowed Values` tables rendered through
`renderConfigTable` (REQ-217, REQ-222, REQ-242, REQ-243).
- @param section {ConfigSection} Owning section.
- @param parameter {ConfigParameter} Addressed parameter.
- @param context {ConfigSchemaContext} Registered tool name registry.
- @return {ConfigRenderNode} Parameter node with attached details.
- @note Complexity O(n) in registry size. Pure.
- @satisfies REQ-215, REQ-217, REQ-222

### fn `export function buildConfigPrintView(settings: ConfigDocument, context: ConfigSchemaContext, path?: string): ConfigViewResult` (L253-278)
- @brief Builds the `--print` view of the whole configuration or one target.
- @details Absent path renders the complete tree under the virtual
`Application_Configuration` heading; a section path renders that section as the
unconnected root; a parameter path renders that parameter alone (REQ-200,
REQ-212).
- @param settings {ConfigDocument} Current typed configuration.
- @param context {ConfigSchemaContext} Registered tool name registry.
- @param path {string | undefined} Raw optional path argument.
- @return {ConfigViewResult} Display root, or diagnostic.
- @note Complexity O(nodes). Pure.
- @satisfies REQ-200, REQ-212

### fn `export function buildConfigInfoView(context: ConfigSchemaContext, path?: string): ConfigViewResult` (L290-311)
- @brief Builds the `--info` view of the whole schema or one target.
- @details Same node set and renderer as `--print`; only headings and details
change (REQ-201, REQ-212).
- @param context {ConfigSchemaContext} Registered tool name registry.
- @param path {string | undefined} Raw optional path argument.
- @return {ConfigViewResult} Display root, or diagnostic.
- @note Complexity O(nodes). Pure.
- @satisfies REQ-201, REQ-212

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ConfigViewResult`|type||41||
|`quoteShellLiteral`|fn||55-66|export function quoteShellLiteral(value: unknown): string|
|`sectionHeading`|fn||78-80|function sectionHeading(section: ConfigSection): string|
|`buildPrintSectionNode`|fn||93-103|function buildPrintSectionNode(settings: ConfigDocument, ...|
|`buildPrintParameterNode`|fn||118-137|function buildPrintParameterNode(settings: ConfigDocument...|
|`enabledToolsAllowedValuesTable`|fn||148-156|function enabledToolsAllowedValuesTable(context: ConfigSc...|
|`logLevelAllowedValuesTable`|fn||166-181|function logLevelAllowedValuesTable(): { headers: string[...|
|`buildInfoSectionNode`|fn||193-199|function buildInfoSectionNode(section: ConfigSection, con...|
|`buildInfoParameterNode`|fn||215-238|function buildInfoParameterNode(section: ConfigSection, p...|
|`buildConfigPrintView`|fn||253-278|export function buildConfigPrintView(settings: ConfigDocu...|
|`buildConfigInfoView`|fn||290-311|export function buildConfigInfoView(context: ConfigSchema...|


---

# httpResilience.ts | TypeScript | 461L | 16 symbols | 1 imports | 21 comments
> Path: `src/utils/httpResilience.ts`
- @brief Bounded timeout and exponential backoff retry helpers for outbound HTTP and SDK requests.
- @details Provides zero-dependency `fetchWithRetry` and `retryAsync` primitives that enforce
per-attempt request timeouts, retry only transient HTTP statuses (429/500/502/503/504) and
transient network/timeout errors, honor capped `Retry-After` headers, drain/cancel retried
response bodies, and keep all diagnostic logging free of query parameters or API keys (DES-016).
- @satisfies DES-009, DES-016, REQ-265

## Imports
```
import { Logger } from "../index.js";
```

## Definitions

### iface `export interface RetryOptions` (L63-73)
- @brief Configuration options shared by `retryAsync` and `fetchWithRetry`.
- @details Supports deterministic testing via injectable `sleep`, `random`, and `now` hooks.
- @satisfies DES-016, REQ-265

### iface `export interface FetchWithRetryOptions extends RetryOptions` : RetryOptions (L79-81)
- @brief Configuration options for `fetchWithRetry`, extending `RetryOptions` with per-attempt timeout.
- @satisfies DES-009, DES-016, REQ-265

### fn `function sanitizeTargetForLog(input: string | URL | Request): string` (L91-99)
- @brief Returns a query-stripped URL representation safe for stderr diagnostics (DES-016).
- @details Strips query strings and fragments so credentials such as Static Maps `key=...` never
appear in retry logs. Pure; complexity O(n) in URL length.
- @param input {string | URL | Request} Fetch target input.
- @return {string} Origin and pathname only, or `"[url]"` if unparseable.
- @satisfies DES-016

### fn `export function isRetryableHttpStatus(status: number): boolean` (L109-111)
- @brief Determines whether an HTTP status code represents a retryable transient condition.
- @details Retries only `{429, 500, 502, 503, 504}`; never retries 400/401/403/404 or 2xx/3xx.
Pure; complexity O(1).
- @param status {number} HTTP status code.
- @return {boolean} True when retryable.
- @satisfies DES-009

### fn `export function parseRetryAfterMs(headerValue: string | null | undefined, nowMs: number, maxDelayMs: number): number | undefined` (L123-149)
- @brief Parses an HTTP `Retry-After` header value (delta-seconds or HTTP-date) into bounded milliseconds.
- @details Supports non-negative numeric seconds and RFC 9110 HTTP-date strings, clamped to
`[0, maxDelayMs]`. Returns `undefined` when missing or unparseable. Pure; complexity O(1).
- @param headerValue {string | null | undefined} Raw `Retry-After` header value.
- @param nowMs {number} Current epoch time in milliseconds.
- @param maxDelayMs {number} Upper cap in milliseconds.
- @return {number | undefined} Bounded retry delay in milliseconds, or `undefined`.
- @satisfies REQ-265

### fn `function computeBackoffDelayMs(attempt: number, baseDelayMs: number, maxDelayMs: number, random: () => number, retryAfterMs?: number): number` (L164-177)
- @brief Computes bounded exponential backoff delay with jitter, preferring explicit `Retry-After`.
- @details When `retryAfterMs` is provided, clamps it to `[0, maxDelayMs]`. Otherwise calculates
`cap = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt)` and applies bounded jitter in
`[0.5 * cap, cap]` using `random()`. Pure; complexity O(1).
- @param attempt {number} Zero-based failed attempt index.
- @param baseDelayMs {number} Base delay in milliseconds.
- @param maxDelayMs {number} Maximum delay cap in milliseconds.
- @param random {() => number} Random number generator returning `[0, 1)`.
- @param retryAfterMs {number | undefined} Optional parsed `Retry-After` delay in milliseconds.
- @return {number} Computed delay in milliseconds.
- @satisfies REQ-265

### fn `function defaultSleep(ms: number, signal?: AbortSignal): Promise<void>` (L188-206)
- @brief Sleeps for `ms` milliseconds while respecting an optional `AbortSignal`.
- @details Cleans up abort listeners and timers on settlement so aborted callers never leak handles.
Complexity O(1).
- @param ms {number} Duration to sleep in milliseconds.
- @param signal {AbortSignal | undefined} Optional caller cancellation signal.
- @return {Promise<void>} Resolves after `ms` milliseconds or rejects immediately if aborted.
- @throws {unknown} Rejects with the abort reason when `signal` is aborted.

### fn `const onAbort = (): void =>` (L196-199)

### fn `function extractErrorCode(error: unknown): string | undefined` (L214-226)
- @brief Extracts a structured network/system error code from an error or its `cause`.
- @details Pure; complexity O(1).
- @param error {unknown} Thrown error object.
- @return {string | undefined} Uppercase error code if present.

### fn `function extractHttpStatus(error: unknown): number | undefined` (L234-246)
- @brief Extracts an HTTP response status code from Axios-like or structured errors.
- @details Pure; complexity O(1).
- @param error {unknown} Thrown error object.
- @return {number | undefined} HTTP status code if present.

### fn `function extractRetryAfterHeader(error: unknown): string | undefined` (L254-275)
- @brief Extracts a `Retry-After` header value from an Axios-like error response if present.
- @details Pure; complexity O(1).
- @param error {unknown} Thrown error object.
- @return {string | undefined} Raw `Retry-After` header string if present.

- fn `const val = (headers as { get: (name: string) => string | null }).get("retry-after");` (L263)
### fn `export function isRetryableError(error: unknown, callerSignal?: AbortSignal): boolean` (L289-334)
- @brief Classifies whether an error thrown by `fetch` or an HTTP/Axios SDK call is transient and retryable.
- @details Never retries caller-initiated aborts, non-429 4xx HTTP errors (`400/401/403/404`), or
HTTP 200 application errors. Retries HTTP `{429, 500, 502, 503, 504}`, `TimeoutError`,
transient network error codes (`ECONNRESET`, `ETIMEDOUT`, `ECONNABORTED`, `ENOTFOUND`,
`EAI_AGAIN`, `EPIPE`, `ERR_NETWORK`, Undici socket/timeout codes), and native fetch `TypeError`
network failures. Pure; complexity O(1).
- @param error {unknown} Caught error to classify.
- @param callerSignal {AbortSignal | undefined} Optional caller cancellation signal.
- @return {boolean} True when the failure is transient and safe to retry.
- @satisfies DES-009, REQ-265

### fn `function buildAttemptSignal(timeoutMs: number, callerSignal?: AbortSignal): AbortSignal` (L344-350)
- @brief Builds a per-attempt `AbortSignal` combining a timeout with an optional caller signal.
- @details Uses `AbortSignal.timeout(timeoutMs)` and `AbortSignal.any([callerSignal, timeoutSignal])`
when a caller signal is provided. Complexity O(1).
- @param timeoutMs {number} Per-attempt timeout in milliseconds.
- @param callerSignal {AbortSignal | undefined} Optional caller cancellation signal.
- @return {AbortSignal} Active abort signal for the fetch attempt.

### fn `export async function fetchWithRetry(input: string | URL | Request, init?: RequestInit, options: FetchWithRetryOptions = {}` (L366-369)
- @brief Executes a native `globalThis.fetch` request with per-attempt timeout and bounded exponential backoff retry.
- @details Preserves dynamic `globalThis.fetch` lookup (DES-009) so test stubs intercept outbound
requests transparently. Retries only transient HTTP statuses `{429, 500, 502, 503, 504}` (draining
or cancelling `response.body` before retrying) and transient network/timeout errors. Honors capped
`Retry-After` headers (seconds or HTTP-date) and strips query strings from diagnostic logs (DES-016).
Complexity: O(maxRetries) attempts. Side effects: performs outbound HTTP requests.
- @param input {string | URL | Request} Target URL or Request object.
- @param init {RequestInit | undefined} Optional standard fetch init parameters.
- @param options {FetchWithRetryOptions | undefined} Optional timeout, retry, and test-injection settings.
- @return {Promise<Response>} Final HTTP `Response` (either non-retryable or final retry attempt).
- @throws {unknown} Throws the last network/timeout/abort error when retries are exhausted or non-retryable.
- @satisfies DES-009, DES-016, REQ-265

### fn `export async function retryAsync<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T>` (L430-461)
- @brief Executes an async operation with bounded exponential backoff retry on transient failures.
- @details Intended for Google Maps SDK calls (`@googlemaps/google-maps-services-js`) where Axios
errors surface transient HTTP `{429, 500, 502, 503, 504}` statuses or transient network/timeout
error codes (`ECONNRESET`, `ETIMEDOUT`, `ECONNABORTED`, `ENOTFOUND`, `EAI_AGAIN`, `EPIPE`,
`ERR_NETWORK`). Never retries non-429 4xx errors or HTTP 200 application status errors.
Complexity: O(maxRetries) attempts. Side effects: invokes `fn` up to `1 + maxRetries` times.
- @param fn {(attempt: number) => Promise<T>} Async operation to execute.
- @param options {RetryOptions | undefined} Optional retry bounds, cancellation signal, and test hooks.
- @return {Promise<T>} Resolved result from `fn`.
- @throws {unknown} Re-throws the last error when non-retryable or when retry attempts are exhausted.
- @satisfies DES-016, REQ-265

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`RetryOptions`|iface||63-73|export interface RetryOptions|
|`FetchWithRetryOptions`|iface||79-81|export interface FetchWithRetryOptions extends RetryOptions|
|`sanitizeTargetForLog`|fn||91-99|function sanitizeTargetForLog(input: string | URL | Reque...|
|`isRetryableHttpStatus`|fn||109-111|export function isRetryableHttpStatus(status: number): bo...|
|`parseRetryAfterMs`|fn||123-149|export function parseRetryAfterMs(headerValue: string | n...|
|`computeBackoffDelayMs`|fn||164-177|function computeBackoffDelayMs(attempt: number, baseDelay...|
|`defaultSleep`|fn||188-206|function defaultSleep(ms: number, signal?: AbortSignal): ...|
|`onAbort`|fn||196-199|const onAbort = (): void =>|
|`extractErrorCode`|fn||214-226|function extractErrorCode(error: unknown): string | undef...|
|`extractHttpStatus`|fn||234-246|function extractHttpStatus(error: unknown): number | unde...|
|`extractRetryAfterHeader`|fn||254-275|function extractRetryAfterHeader(error: unknown): string ...|
|`val`|fn||263|const val = (headers as { get: (name: string) => string |...|
|`isRetryableError`|fn||289-334|export function isRetryableError(error: unknown, callerSi...|
|`buildAttemptSignal`|fn||344-350|function buildAttemptSignal(timeoutMs: number, callerSign...|
|`fetchWithRetry`|fn||366-369|export async function fetchWithRetry(input: string | URL ...|
|`retryAsync`|fn||430-461|export async function retryAsync<T>(fn: (attempt: number)...|


---

# logger.ts | TypeScript | 336L | 8 symbols | 1 imports | 30 comments
> Path: `src/utils/logger.ts`
- @brief Structured stderr logger with level filtering, secret masking, and systemd journald support.
- @details Single diagnostic logging surface shared by CLI, HTTP, stdio, and systemd service
modes (REQ-015, REQ-245). All log output is written strictly to stderr so stdout remains
clean for JSON-RPC frames and machine-readable CLI JSON (CTN-003, PRJ-008). Supports
severity filtering (`debug`, `info`, `warn`, `error`), DES-016 secret masking of registered
secrets and Google API key tokens, ANSI escape stripping in service/journald mode,
`JOURNAL_STREAM`-aware syslog priority prefixes (`<7>`, `<6>`, `<4>`, `<3>`), and
UTC ISO-8601 timestamps when running outside systemd journald.
- @satisfies DES-016, REQ-015, REQ-245

## Imports
```
import { format } from "node:util";
```

## Definitions

- type `export type LogLevel = (typeof LOG_LEVELS)[number];` (L28)
- @brief Union type of supported diagnostic log levels.
- @satisfies REQ-015, REQ-222, REQ-245
### iface `export interface LoggerStream` (L34-36)
- @brief Output sink interface for writing formatted log lines to stderr.
- @satisfies REQ-015, REQ-245

### iface `export interface LoggerConfig` (L44-50)
- @brief Injectable runtime configuration options for `Logger`.
- @details All fields optional; omitted fields preserve current values. Used by
service runtime startup/reload and deterministic unit tests.
- @satisfies REQ-015, REQ-245

### fn `export function maskSecret(value: string | undefined): string` (L89-97)
- @brief Masks a secret value for safe inclusion in reports, logs, and diagnostics.
- @details `undefined`/empty -> `unset`; length <= 8 -> `****`; otherwise first
four characters + `****` + last four characters. The raw secret never
appears in the output. Pure; complexity O(n) in value length.
- @param value {string | undefined} Secret to mask (e.g. Google Maps API key).
- @return {string} Masked representation safe for stderr/stdout reports.
- @satisfies DES-016, REQ-089, REQ-245

### fn `export function isLogLevel(value: string): value is LogLevel` (L106-108)
- @brief Validates whether an arbitrary string is a supported `LogLevel`.
- @details Pure membership test against `LOG_LEVELS`. Complexity O(1).
- @param value {string} Candidate level string.
- @return {boolean} True when `value` is a valid `LogLevel`.
- @satisfies REQ-222, REQ-245

### fn `function isJournalActive(): boolean` (L125-131)
- @brief Detects whether stderr is attached to a systemd journal stream.
- @details Honors explicit test override first, otherwise inspects `process.env.JOURNAL_STREAM`.
Complexity O(1).
- @return {boolean} True when journald syslog prefixes should be emitted.
- @satisfies REQ-245

### fn `function sanitizeLogText(text: string, stripAnsi: boolean): string` (L144-155)
- @brief Sanitizes a formatted log message by masking secrets and stripping ANSI codes when required.
- @details Replaces every registered secret, HTTP `Bearer` token, compact JWT (`eyJ...`), and
Google API key token (`AIza...`) with its `maskSecret` rendering (DES-016, REQ-245). Strips
ANSI escape codes when in service mode or attached to journald. Complexity O(n * s) where s
is the registered secret count.
- @param text {string} Raw formatted log message.
- @param stripAnsi {boolean} True to strip ANSI SGR escape sequences.
- @return {string} Sanitized message text.
- @satisfies DES-016, REQ-245

### fn `function emit(level: LogLevel, args: unknown[]): void` (L168-191)
- @brief Formats and writes one log entry to stderr if its severity meets `currentLevel`.
- @details Emits `<priority>[LEVEL] message` under `JOURNAL_STREAM`, or
`<ISO-8601-UTC> [LEVEL] message` otherwise (REQ-245). Multi-line messages carry the
journald severity prefix on every emitted line so journalctl classifies each line
consistently. Complexity O(n) in message length.
- @param level {LogLevel} Severity level of the entry.
- @param args {unknown[]} Message arguments formatted with `node:util` `format`.
- @return {void}
- @satisfies REQ-015, REQ-245

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`LogLevel`|type||28||
|`LoggerStream`|iface||34-36|export interface LoggerStream|
|`LoggerConfig`|iface||44-50|export interface LoggerConfig|
|`maskSecret`|fn||89-97|export function maskSecret(value: string | undefined): st...|
|`isLogLevel`|fn||106-108|export function isLogLevel(value: string): value is LogLevel|
|`isJournalActive`|fn||125-131|function isJournalActive(): boolean|
|`sanitizeLogText`|fn||144-155|function sanitizeLogText(text: string, stripAnsi: boolean...|
|`emit`|fn||168-191|function emit(level: LogLevel, args: unknown[]): void|


---

# mcpManifest.ts | TypeScript | 442L | 13 symbols | 2 imports | 62 comments
> Path: `src/utils/mcpManifest.ts`

## Imports
```
import {
import {
```

## Definitions

### iface `export interface McpApplicationMetadata` (L43-56)
- @brief Application metadata overrides accepted by `BaseMcpServer` and manifest builders.

### iface `export interface BuildServerCardOptions` (L59-70)
- @brief Input options for constructing a SEP-1649/SEP-2127 MCP Server Card (`REQ-282..REQ-284`).

### iface `export interface McpServerCardAuthentication` (L73-80)
- @brief Advisory authentication block in the MCP Server Card (`REQ-283`).

### iface `export interface McpServerCard` (L83-121)
- @brief SEP-1649 / SEP-2127 MCP Server Card document (`REQ-282`, `REQ-283`).

### iface `export interface WebAppManifestIcon` (L124-133)
- @brief Web App Manifest icon entry (`REQ-285`).

### iface `export interface WebAppManifest` (L136-153)
- @brief W3C Web App Manifest document served at `/manifest.webmanifest` (`REQ-285`).

### fn `export function resolveApplicationMetadata(nameOverride?: string, overrides?: Partial<McpApplicationMetadata>): McpApplicationMetadata` (L174-191)
- @brief Merges partial metadata overrides with canonical `mcp-google-api` defaults.
- @details Pure helper cloning icon arrays so callers cannot mutate shared constants.
Complexity: O(icons).
- @param nameOverride {string | undefined} Optional explicit server name override.
- @param overrides {Partial<McpApplicationMetadata> | undefined} Optional partial metadata overrides.
- @return {McpApplicationMetadata} Complete immutable-safe metadata object.
- @satisfies DES-039, REQ-280, REQ-281

### fn `export function buildServerInfo(version: string, metadata?: Partial<McpApplicationMetadata>): Implementation` (L202-219)
- @brief Constructs the MCP `Implementation` object passed to `McpServer` for `initialize` responses.
- @details Populates `name`, `title`, `description`, `version`, `websiteUrl`, and inline
`data:image/png;base64,...` `icons` (`48x48`, `128x128`). Complexity: O(icons).
- @param version {string} Resolved server version string.
- @param metadata {Partial<McpApplicationMetadata> | undefined} Optional metadata overrides.
- @return {Implementation} MCP SDK `Implementation` payload for `serverInfo`.
- @satisfies DES-039, REQ-280, REQ-281

### fn `export function sanitizeHostHeader(rawHost: string | undefined): string | null` (L232-309)
- @brief Sanitizes an incoming HTTP `Host` header for safe discovery URL construction.
- @details Rejects empty values, overlong values (> 255 chars), whitespace, control characters,
path/query/fragment/userinfo delimiters (`@`, `/`, `\`, `?`, `#`), invalid host syntax, and
out-of-range ports (`< 1` or `> 65535`). Accepts RFC 1123 hostnames, IPv4 addresses, and
bracketed IPv6 literals with optional `:port`, validated against WHATWG `URL` parsing.
Complexity: O(n) in header length.
- @param rawHost {string | undefined} Raw HTTP `Host` header value.
- @return {string | null} Normalized lowercase `host[:port]`, or `null` when absent or invalid.
- @satisfies DES-039, REQ-284

### fn `function sanitizeProtocol(rawProtocol: string | undefined): "http" | "https"` (L317-325)
- @brief Normalizes a candidate request protocol to `"http"` or `"https"`.
- @param rawProtocol {string | undefined} Candidate protocol token.
- @return {"http" | "https"} Sanitized protocol string defaulting to `"http"`.
- @satisfies REQ-284

### fn `function resolveDiscoveryUrl(baseOrigin: string | null, path: string): string` (L334-336)
- @brief Resolves a discovery path to an absolute URL when `baseOrigin` is valid, or returns the relative path.
- @param baseOrigin {string | null} Validated `<scheme>://<host[:port]>` origin or null.
- @param path {string} Leading-slash relative endpoint path.
- @return {string} Absolute URL or relative path.
- @satisfies REQ-284

### fn `export function buildServerCard(options: BuildServerCardOptions): McpServerCard` (L348-410)
- @brief Builds the SEP-1649 / SEP-2127 MCP Server Card JSON document.
- @details Derives absolute `transport.url`, `remotes[0].url`, and HTTP icon URLs from a
sanitized `Host` header + protocol, falling back to relative paths when `Host` is absent
or invalid (REQ-284). Exposes only public metadata and advisory authentication state; never
includes API keys, tokens, or internal secrets (REQ-282, REQ-283). Complexity: O(icons).
- @param options {BuildServerCardOptions} Version, metadata, request host/protocol, and auth state.
- @return {McpServerCard} Serializable MCP Server Card document.
- @satisfies DES-039, REQ-282, REQ-283, REQ-284

### fn `export function buildWebAppManifest(metadata?: Partial<McpApplicationMetadata>): WebAppManifest` (L420-442)
- @brief Builds the W3C Web App Manifest JSON document served at `/manifest.webmanifest`.
- @details Advertises `name`, `short_name`, `description`, `start_url: "/mcp"`, and all
PNG/WebP icon entries under `/icons/...` (REQ-285). Complexity: O(icons).
- @param metadata {Partial<McpApplicationMetadata> | undefined} Optional metadata overrides.
- @return {WebAppManifest} Serializable Web App Manifest document.
- @satisfies DES-039, REQ-285

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`McpApplicationMetadata`|iface||43-56|export interface McpApplicationMetadata|
|`BuildServerCardOptions`|iface||59-70|export interface BuildServerCardOptions|
|`McpServerCardAuthentication`|iface||73-80|export interface McpServerCardAuthentication|
|`McpServerCard`|iface||83-121|export interface McpServerCard|
|`WebAppManifestIcon`|iface||124-133|export interface WebAppManifestIcon|
|`WebAppManifest`|iface||136-153|export interface WebAppManifest|
|`resolveApplicationMetadata`|fn||174-191|export function resolveApplicationMetadata(nameOverride?:...|
|`buildServerInfo`|fn||202-219|export function buildServerInfo(version: string, metadata...|
|`sanitizeHostHeader`|fn||232-309|export function sanitizeHostHeader(rawHost: string | unde...|
|`sanitizeProtocol`|fn||317-325|function sanitizeProtocol(rawProtocol: string | undefined...|
|`resolveDiscoveryUrl`|fn||334-336|function resolveDiscoveryUrl(baseOrigin: string | null, p...|
|`buildServerCard`|fn||348-410|export function buildServerCard(options: BuildServerCardO...|
|`buildWebAppManifest`|fn||420-442|export function buildWebAppManifest(metadata?: Partial<Mc...|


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

# serviceManager.ts | TypeScript | 449L | 14 symbols | 5 imports | 33 comments
> Path: `src/utils/serviceManager.ts`
- @brief Systemd user service unit generation, atomic installation, and `systemctl --user` lifecycle delegation.
- @details Manages `~/.config/systemd/user/mcp-google-api.service` with direct `ExecStart`
targeting `<node> <dist/cli.js> start --service`, `ExecReload=<kill> -HUP $MAINPID`,
`Restart=always`, `TimeoutStopSec=30`, journald stdout/stderr logging, and a resolved
`PATH` containing Node.js and npm (PRJ-030, DES-032, REQ-253, REQ-254). All filesystem
and child-process dependencies are injectable for deterministic unit testing.
- @satisfies PRJ-030, DES-031, DES-032, REQ-253, REQ-254

## Imports
```
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveUserHome } from "./cliSettings.js";
```

## Definitions

- type `export type ServiceAction = (typeof SERVICE_ACTIONS)[number];` (L34)
- @brief Union type of supported `service` CLI subcommands.
- @satisfies REQ-254
### iface `export interface ServiceOutputStream` (L37-39)
- @brief Output stream sink for `service` command reports.

### iface `export interface ServiceCommandStreams` (L42-45)
- @brief Injectable stdout/stderr stream pair for `service` commands.

### iface `export interface ServiceUnitOptions` (L53-64)
- @brief Injectable options for rendering a systemd user unit file.
- @details All fields are optional; defaults resolve from the running Node.js
process, package layout, and current `PATH`.
- @satisfies DES-032, REQ-253

### iface `export interface ServiceCommandOptions extends ServiceUnitOptions` : ServiceUnitOptions (L72-89)
- @brief Injectable dependencies and options for `runServiceCommand`.
- @details Allows unit tests to assert exact unit contents, atomic writes, and
`systemctl --user` invocations without touching `$HOME` or systemd.
- @satisfies DES-032, REQ-253, REQ-254

### fn `export function resolveServiceUnitPath(home?: string): string` (L98-100)
- @brief Resolves the user systemd unit file path under `$HOME/.config/systemd/user/`.
- @details Uses the shared `resolveUserHome` helper (DES-031). Pure; complexity O(1).
- @param home {string | undefined} Optional home-directory override.
- @return {string} Absolute unit file path.
- @satisfies DES-031, DES-032, REQ-253

### fn `export function resolveDefaultCliEntryPath(moduleUrl: string = import.meta.url): string` (L111-125)
- @brief Resolves the absolute `dist/cli.js` path for the running package.
- @details When running from the bundled `dist/cli.js`, returns that file directly;
when running from TypeScript sources (`src/utils/serviceManager.ts`), resolves
`<packageRoot>/dist/cli.js`. Complexity O(1).
- @param moduleUrl {string} Module URL (defaults to `import.meta.url`).
- @return {string} Absolute path to `dist/cli.js`.
- @satisfies DES-032, REQ-253

### fn `function quoteSystemdToken(token: string): string` (L134-137)
- @brief Quotes one argument token for systemd `ExecStart`/`ExecReload` lines when needed.
- @details Wraps tokens containing whitespace or quote characters in double quotes with
internal backslashes and double quotes escaped. Complexity O(n). Pure.
- @param token {string} Raw executable path or argument.
- @return {string} Systemd-safe argument token.

### fn `export function buildServicePathEnv(nodePath: string, envPath?: string): string` (L150-163)
- @brief Builds a deduplicated `PATH` value ensuring Node.js and npm remain discoverable under systemd.
- @details Prepends the directory of `nodePath` before existing `envPath` entries (falling
back to `/usr/local/bin:/usr/bin:/bin` when empty). Pure; complexity O(n).
- @param nodePath {string} Absolute path to the Node.js executable.
- @param envPath {string | undefined} Ambient `PATH` environment string.
- @return {string} Colon-separated `PATH` value for the systemd unit.
- @satisfies REQ-253

### fn `function resolveKillBinary(existsImpl: (path: string) => boolean): string` (L172-180)
- @brief Resolves the `kill` binary path used by systemd `ExecReload`.
- @details Prefers `/bin/kill` when present, falling back to `/usr/bin/kill`.
- @param existsImpl {(path: string) => boolean} Injectable file existence probe.
- @return {string} Absolute path to `kill`.
- @satisfies REQ-253

### fn `export function renderServiceUnit(options: ServiceUnitOptions = {}): string` (L195-229)
- @brief Renders the canonical systemd user unit file for `mcp-google-api.service`.
- @details Produces a `Type=simple` unit running `<node> <dist/cli.js> start --service`
directly (no shell wrapper, so `$MAINPID` is the Node.js server process), with
`ExecReload=<kill> -HUP $MAINPID` for live configuration reload, `Restart=always`,
`RestartSec=3`, `TimeoutStopSec=30`, `KillSignal=SIGTERM`, `KillMode=mixed`,
journald output (`StandardOutput=journal`, `StandardError=journal`,
`SyslogIdentifier=mcp-google-api`), and a resolved `PATH` containing Node.js and npm
(REQ-253). Pure when all options are supplied; complexity O(n).
- @param options {ServiceUnitOptions} Optional executable and environment overrides.
- @return {string} Complete unit file content terminated by a trailing newline.
- @satisfies DES-032, REQ-253

### fn `export function writeServiceUnitAtomic(unitPath: string, content: string): void` (L241-262)
- @brief Atomically writes the systemd unit file using sibling temp-file, fsync, and rename.
- @details Creates parent directories recursively, writes `<unitPath>.tmp` with mode `0644`,
fsyncs, renames over `unitPath`, and cleans up the temporary file on any failure (REQ-253).
- @param unitPath {string} Absolute target unit file path.
- @param content {string} UTF-8 unit file text.
- @return {void}
- @throws {Error} When directory creation, writing, fsync, or rename fails.
- @satisfies DES-032, REQ-253

### fn `function runSystemctl(args: readonly string[], options: ServiceCommandOptions, captureToStreams: boolean): { code: number; spawnError?: string; stdout: string; stderr: string }` (L272-306)
- @brief Executes one `systemctl --user` invocation and routes captured or inherited output.
- @param args {readonly string[]} Arguments passed after `systemctl --user`.
- @param options {ServiceCommandOptions} Injectable spawner and streams.
- @param captureToStreams {boolean} When true, captures output and writes to injected streams.
- @return {{ code: number; spawnError?: string; stdout: string; stderr: string }} Exit status and captured output.
- @satisfies DES-032, REQ-253, REQ-254

### fn `export function runServiceCommand(action: ServiceAction, options: ServiceCommandOptions = {}` (L321-323)
- @brief Executes a `service <action>` CLI subcommand.
- @details Dispatches `unit` (prints rendered unit without writing), `install` (writes
`~/.config/systemd/user/mcp-google-api.service` atomically, runs `systemctl --user daemon-reload`,
and optionally enables/starts the unit), `uninstall` (best-effort stops/disables, removes
unit file idempotently, and runs `daemon-reload`), and `status|start|stop|restart|reload`
(delegates directly to `systemctl --user` and propagates its exit code) (REQ-253, REQ-254).
Rejects non-Linux platforms for systemd operations other than `unit`.
- @param action {ServiceAction} Requested service subcommand.
- @param options {ServiceCommandOptions} Optional home, flags, streams, and mockable deps.
- @return {number} Process exit code (0 on success, non-zero on failure).
- @satisfies PRJ-030, DES-032, REQ-253, REQ-254

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ServiceAction`|type||34||
|`ServiceOutputStream`|iface||37-39|export interface ServiceOutputStream|
|`ServiceCommandStreams`|iface||42-45|export interface ServiceCommandStreams|
|`ServiceUnitOptions`|iface||53-64|export interface ServiceUnitOptions|
|`ServiceCommandOptions`|iface||72-89|export interface ServiceCommandOptions extends ServiceUni...|
|`resolveServiceUnitPath`|fn||98-100|export function resolveServiceUnitPath(home?: string): st...|
|`resolveDefaultCliEntryPath`|fn||111-125|export function resolveDefaultCliEntryPath(moduleUrl: str...|
|`quoteSystemdToken`|fn||134-137|function quoteSystemdToken(token: string): string|
|`buildServicePathEnv`|fn||150-163|export function buildServicePathEnv(nodePath: string, env...|
|`resolveKillBinary`|fn||172-180|function resolveKillBinary(existsImpl: (path: string) => ...|
|`renderServiceUnit`|fn||195-229|export function renderServiceUnit(options: ServiceUnitOpt...|
|`writeServiceUnitAtomic`|fn||241-262|export function writeServiceUnitAtomic(unitPath: string, ...|
|`runSystemctl`|fn||272-306|function runSystemctl(args: readonly string[], options: S...|
|`runServiceCommand`|fn||321-323|export function runServiceCommand(action: ServiceAction, ...|


---

# serviceRuntime.ts | TypeScript | 400L | 19 symbols | 8 imports | 26 comments
> Path: `src/utils/serviceRuntime.ts`
- @brief Unattended systemd service runtime loop: HTTP serving, OS signals, live SIGHUP reload, and fatal error containment.
- @details Coordinates `BaseMcpServer`, `Logger`, `ApiKeyManager`, and `ServiceUpdater`
for `mcp-google-api start --service` / `run --service` (PRJ-030, DES-033,
REQ-248..REQ-252). Handles:
- Idempotent `SIGTERM` and `SIGINT` soft-shutdown exiting 0 (REQ-249).
- Serialized `SIGHUP` live configuration reload validated strictly via
`validateConfigDocument`; invalid reloads keep previous state active (REQ-250).
- Live application of `apiKey`, `enabledTools`, `logLevel`, `autoUpdate`,
`autoUpdateIntervalMinutes`, and HTTP listener rebind when `host` or `port`
changes (REQ-251).
- `uncaughtException` and `unhandledRejection` fatal logging (masked), bounded
soft-shutdown, and non-zero exit (REQ-252).
- @satisfies PRJ-030, DES-033, REQ-248, REQ-249, REQ-250, REQ-251, REQ-252

## Imports
```
import serverConfigs, { filterTools } from "../config.js";
import {
import { Logger, maskSecret, type LogLevel } from "../index.js";
import { ApiKeyManager } from "./apiKeyManager.js";
import {
import { resolveRuntimeConfig, validateHttpEndpoint } from "./configResolver.js";
import { validateConfigDocument } from "./configSchema.js";
import { ServiceUpdater, type ServiceUpdaterConfig } from "./serviceUpdater.js";
```

## Definitions

### iface `export interface ServiceHttpServerLike` (L39-43)
- @brief Minimal HTTP server interface consumed by `startServiceRuntime` for testability.

### iface `export interface ServiceUpdaterLike` (L46-50)
- @brief Minimal periodic updater interface consumed by `startServiceRuntime`.

### iface `export interface ServiceRuntimeLogger` (L53-61)
- @brief Minimal logger interface consumed by `startServiceRuntime`.

### iface `export interface ServiceRuntimeOptions` (L64-77)
- @brief Options controlling service runtime startup.

### iface `export interface ServiceRuntimeDeps` (L80-94)
- @brief Injectable dependencies for deterministic `serviceRuntime` unit tests.

### iface `export interface ActiveServiceState` (L97-106)
- @brief Active configuration snapshot exposed by `ServiceRuntimeHandle`.

### iface `export interface ServiceRuntimeHandle` (L109-118)
- @brief Control handle returned by `startServiceRuntime`.

### fn `export async function startServiceRuntime(options: ServiceRuntimeOptions, deps: ServiceRuntimeDeps = {}` (L133-135)
- @brief Starts the unattended MCP Google API systemd service runtime.
- @details Configures ANSI-free stderr logging at the configured `logLevel`, validates the
HTTP bind endpoint, boots Streamable HTTP serving, starts periodic transparent
auto-update checks (`ServiceUpdater`), and attaches OS signal (`SIGTERM`, `SIGINT`,
`SIGHUP`) and fatal error (`uncaughtException`, `unhandledRejection`) handlers
(PRJ-030, DES-033, REQ-248..REQ-252).
- @param options {ServiceRuntimeOptions} Version, home, optional flag overrides, and timeout.
- @param deps {ServiceRuntimeDeps} Injectable runtime collaborators for testing.
- @return {Promise<ServiceRuntimeHandle>} Control handle for lifecycle management and inspection.
- @throws {Error} When initial HTTP endpoint validation or initial listener bind fails.
- @satisfies PRJ-030, DES-033, REQ-248, REQ-249, REQ-250, REQ-251, REQ-252

### fn `const startListener = (server: ServiceHttpServerLike, port: number, host: string): Promise<void> =>` (L183-201)

### fn `const stop = async (reason: string, exitCode = 0): Promise<void> =>` (L205-224)

### fn `const executeShutdown = async (): Promise<void> =>` (L210-221)

### fn `const executeReload = async (): Promise<boolean> =>` (L242-342)
- @brief Executes one live configuration reload cycle (REQ-250, REQ-251).
- @return {Promise<boolean>} True when the new configuration was validated and applied.

### fn `const reload = (): Promise<boolean> =>` (L344-348)

### fn `const onSigTerm = () =>` (L351-353)

### fn `const onSigInt = () =>` (L354-356)

### fn `const onSigHup = () =>` (L357-359)

### fn `const onUncaughtException = (error: unknown) =>` (L360-364)

### fn `const onUnhandledRejection = (reason: unknown) =>` (L365-369)

### fn `const disposeListeners = (): void =>` (L371-377)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ServiceHttpServerLike`|iface||39-43|export interface ServiceHttpServerLike|
|`ServiceUpdaterLike`|iface||46-50|export interface ServiceUpdaterLike|
|`ServiceRuntimeLogger`|iface||53-61|export interface ServiceRuntimeLogger|
|`ServiceRuntimeOptions`|iface||64-77|export interface ServiceRuntimeOptions|
|`ServiceRuntimeDeps`|iface||80-94|export interface ServiceRuntimeDeps|
|`ActiveServiceState`|iface||97-106|export interface ActiveServiceState|
|`ServiceRuntimeHandle`|iface||109-118|export interface ServiceRuntimeHandle|
|`startServiceRuntime`|fn||133-135|export async function startServiceRuntime(options: Servic...|
|`startListener`|fn||183-201|const startListener = (server: ServiceHttpServerLike, por...|
|`stop`|fn||205-224|const stop = async (reason: string, exitCode = 0): Promis...|
|`executeShutdown`|fn||210-221|const executeShutdown = async (): Promise<void> =>|
|`executeReload`|fn||242-342|const executeReload = async (): Promise<boolean> =>|
|`reload`|fn||344-348|const reload = (): Promise<boolean> =>|
|`onSigTerm`|fn||351-353|const onSigTerm = () =>|
|`onSigInt`|fn||354-356|const onSigInt = () =>|
|`onSigHup`|fn||357-359|const onSigHup = () =>|
|`onUncaughtException`|fn||360-364|const onUncaughtException = (error: unknown) =>|
|`onUnhandledRejection`|fn||365-369|const onUnhandledRejection = (reason: unknown) =>|
|`disposeListeners`|fn||371-377|const disposeListeners = (): void =>|


---

# serviceUpdater.ts | TypeScript | 395L | 19 symbols | 8 imports | 29 comments
> Path: `src/utils/serviceUpdater.ts`
- @brief Periodic transparent auto-updater for unattended systemd service mode.
- @details Runs only when service mode is active and `autoUpdate === true`. Polls the
npm registry every `autoUpdateIntervalMinutes` minutes (default 5, bypassing the
24-hour startup idle cache) with an overlap guard, verifies execution from the npm
global package root (preventing dev-checkout restart loops), runs
`npm install -g mcp-google-api@latest` asynchronously with ENOENT global-tree purge
recovery so active HTTP requests stay unblocked, keeps serving uninterrupted on any
error, and invokes soft-shutdown exiting 0 on upgrade success so systemd
`Restart=always` boots the new version transparently (PRJ-031, DES-034, REQ-255..REQ-259).
- @satisfies PRJ-031, DES-034, REQ-255, REQ-256, REQ-257, REQ-258, REQ-259

## Imports
```
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Logger } from "../index.js";
import {
import {
```

## Definitions

### iface `export interface ServiceUpdaterLogger` (L35-40)
- @brief Minimal logger contract consumed by `ServiceUpdater`.

### iface `export interface AsyncCommandResult` (L43-48)
- @brief Result of one asynchronous child-process command execution.

### iface `export interface ServiceUpdaterConfig` (L51-55)
- @brief Active configuration snapshot for `ServiceUpdater`.

- type `export type ServiceUpdateCheckOutcome =` (L58)
- @brief Discriminated outcome returned by `ServiceUpdater.checkOnce()`.
### iface `export interface IntervalHandle` (L68-70)
- @brief Timer handle returned by `setInterval`.

### iface `export interface ServiceUpdaterDeps` (L79-100)
- @brief Dependency injection surface of `ServiceUpdater`.
- @details Every I/O, timer, network, and subprocess boundary is injectable so
unit tests run deterministically without real timers, network calls, or npm
mutations (DES-034, TST-043).
- @satisfies DES-034

### fn `export function runAsyncPackageCommand(command: readonly string[]): Promise<AsyncCommandResult>` (L110-143)
- @brief Executes a command asynchronously via `child_process.spawn` without blocking the event loop.
- @details Uses the user home directory as neutral cwd and collects stdout/stderr in memory
so active HTTP requests continue being served while npm installs the update (REQ-257).
- @param command {readonly string[]} Executable plus arguments.
- @return {Promise<AsyncCommandResult>} Exit code, captured streams, and optional spawn error.
- @satisfies REQ-257

### fn `const finish = (result: AsyncCommandResult) =>` (L115-119)

### fn `export async function resolveGlobalPackageDirAsync(runCommand: (command: readonly string[]) => Promise<AsyncCommandResult> = runAsyncPackageCommand, platform: NodeJS.Platform = process.platform): Promise<string | undefined>` (L154-169)
- @brief Resolves the npm global package directory asynchronously via `npm prefix -g`.
- @details Mirrors `resolveGlobalPackageDir` without blocking the HTTP server event loop
(REQ-256, REQ-257).
- @param runCommand {(command: readonly string[]) => Promise<AsyncCommandResult>} Async command runner.
- @param platform {NodeJS.Platform} Target platform (default `process.platform`).
- @return {Promise<string | undefined>} Global package directory, or undefined on failure.
- @satisfies REQ-256

### fn `function resolveDefaultPackageRoot(moduleUrl: string = import.meta.url): string` (L176-183)
- @brief Resolves the running package root directory from the current module URL.
- @param moduleUrl {string} Module URL (defaults to `import.meta.url`).
- @return {string} Absolute package root directory.

### class `export class ServiceUpdater` (L194-395)
- @brief Periodic transparent auto-updater for unattended service mode.
- @details Schedules periodic npm registry checks, guards against concurrent overlap,
verifies global npm installation eligibility, executes non-blocking async upgrades
with ENOENT global-tree purge recovery, survives transient check/upgrade errors
without interrupting traffic, and supports live start/stop/reschedule on `SIGHUP`
configuration reload (PRJ-031, DES-034, REQ-255..REQ-259).
- @satisfies PRJ-031, DES-034, REQ-255, REQ-256, REQ-257, REQ-258, REQ-259
- fn `constructor(config: ServiceUpdaterConfig, deps: ServiceUpdaterDeps)` (L204-212)
- fn `start(): void` (L221-236)
  - @brief Starts the periodic update check timer when enabled.
  - @details Idempotent: clears any previous timer before scheduling. Uses `.unref()`
so the timer does not prevent orderly process exit.
  - @return {void}
  - @satisfies REQ-255
- fn `stop(): void` (L243-246)
  - @brief Stops any active update timer and suppresses further checks.
  - @return {void}
  - @satisfies REQ-249, REQ-255
- fn `reconfigure(next: { enabled: boolean; intervalMinutes: number }): void` (L256-277)
  - @brief Dynamically updates enablement and check interval on live `SIGHUP` reload.
  - @details Starts, stops, or reschedules the timer only when effective settings change
(REQ-251, REQ-255).
  - @param next {{ enabled: boolean; intervalMinutes: number }} Updated settings.
  - @return {void}
  - @satisfies REQ-251, REQ-255
- fn `isScheduled(): boolean` (L283-285)
  - @brief Returns whether a periodic update timer is currently scheduled.
  - @return {boolean} True when the timer is active.
- fn `async checkOnce(): Promise<ServiceUpdateCheckOutcome>` (L296-387)
  - @brief Executes one check-and-upgrade cycle with overlap, eligibility, and error guards.
  - @details Bypasses the 24-hour startup idle cache (REQ-255), checks global npm package-root
eligibility (REQ-256), performs non-blocking async `npm install -g mcp-google-api@latest`
with ENOENT purge recovery (REQ-257), triggers soft-shutdown on success (REQ-258), and
tolerates every network/upgrade failure without throwing (REQ-259).
  - @return {Promise<ServiceUpdateCheckOutcome>} Structured cycle outcome.
  - @satisfies REQ-255, REQ-256, REQ-257, REQ-258, REQ-259
- fn `const normalizeReal = (p: string): string =>` (L337-343)
- fn `private clearTimer(): void` (L389-394)

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`ServiceUpdaterLogger`|iface||35-40|export interface ServiceUpdaterLogger|
|`AsyncCommandResult`|iface||43-48|export interface AsyncCommandResult|
|`ServiceUpdaterConfig`|iface||51-55|export interface ServiceUpdaterConfig|
|`ServiceUpdateCheckOutcome`|type||58||
|`IntervalHandle`|iface||68-70|export interface IntervalHandle|
|`ServiceUpdaterDeps`|iface||79-100|export interface ServiceUpdaterDeps|
|`runAsyncPackageCommand`|fn||110-143|export function runAsyncPackageCommand(command: readonly ...|
|`finish`|fn||115-119|const finish = (result: AsyncCommandResult) =>|
|`resolveGlobalPackageDirAsync`|fn||154-169|export async function resolveGlobalPackageDirAsync(runCom...|
|`resolveDefaultPackageRoot`|fn||176-183|function resolveDefaultPackageRoot(moduleUrl: string = im...|
|`ServiceUpdater`|class||194-395|export class ServiceUpdater|
|`ServiceUpdater.constructor`|fn||204-212|constructor(config: ServiceUpdaterConfig, deps: ServiceUp...|
|`ServiceUpdater.start`|fn||221-236|start(): void|
|`ServiceUpdater.stop`|fn||243-246|stop(): void|
|`ServiceUpdater.reconfigure`|fn||256-277|reconfigure(next: { enabled: boolean; intervalMinutes: nu...|
|`ServiceUpdater.isScheduled`|fn||283-285|isScheduled(): boolean|
|`ServiceUpdater.checkOnce`|fn||296-387|async checkOnce(): Promise<ServiceUpdateCheckOutcome>|
|`ServiceUpdater.normalizeReal`|fn||337-343|const normalizeReal = (p: string): string =>|
|`ServiceUpdater.clearTimer`|fn||389-394|private clearTimer(): void|


---

# toolProfiles.ts | TypeScript | 170L | 5 symbols | 0 imports | 7 comments
> Path: `src/utils/toolProfiles.ts`

## Definitions

- type `export type GoogleApiId =` (L6)
- @brief Identifier of a Google Maps Platform API consumed by a tool.
- @details Stable machine-readable ids used across tool profiles, `doctor`
local reports, and documentation tables.
### iface `export interface ToolApiProfile` (L44-48)
- @brief Dependency profile of one MCP tool.
- @details `apis` lists every Google API the tool can call at runtime
(including dependencies reached through composite resolution such as
address geocoding or text-search fallback); `dependsOnTools` lists the
sibling tools whose operations the composite tool chains internally.

### fn `export function getToolProfile(toolName: string): ToolApiProfile | undefined` (L115-117)
- @brief Looks up the dependency profile of one tool.
- @details Direct registry access; unknown names return undefined so callers
decide whether to skip or report. Complexity O(1).
- @param toolName {string} MCP tool name (e.g. `maps_geocode`).
- @return {ToolApiProfile | undefined} Profile when registered; undefined otherwise.
- @satisfies PRJ-009

### iface `export interface ToolsProfileSummary` (L124-128)
- @brief Aggregated API-dependency summary for a set of enabled tools.
- @details `tools` keeps per-tool ordering of the input; `apis` is the deduped,
registry-order union of required `GoogleApiId`s across all given tools.

### fn `export function describeToolsProfile(toolNames: readonly string[]): ToolsProfileSummary` (L141-170)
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
|`ToolApiProfile`|iface||44-48|export interface ToolApiProfile|
|`getToolProfile`|fn||115-117|export function getToolProfile(toolName: string): ToolApi...|
|`ToolsProfileSummary`|iface||124-128|export interface ToolsProfileSummary|
|`describeToolsProfile`|fn||141-170|export function describeToolsProfile(toolNames: readonly ...|


---

# upgradeManager.ts | TypeScript | 1072L | 39 symbols | 7 imports | 89 comments
> Path: `src/utils/upgradeManager.ts`

## Imports
```
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Logger } from "../index.js";
import {
import { resolveUserHome } from "./cliSettings.js";
```

## Definitions

### fn `const green = (text: string): string => `${ANSI_GREEN}${text}${ANSI_RESET}`` (L58-158)
- @brief Wraps diagnostic text in bright-green SGR sequences.
- @brief Wraps diagnostic text in bright-red SGR sequences.
- @param text {string} Plain diagnostic text.
- @param text {string} Plain diagnostic text.
- @return {string} Green-colored text terminated by an SGR reset.
- @return {string} Red-colored text terminated by an SGR reset.

### fn `const red = (text: string): string => `${ANSI_RED}${text}${ANSI_RESET}`` (L65-158)
- @brief Wraps diagnostic text in bright-red SGR sequences.
- @param text {string} Plain diagnostic text.
- @return {string} Red-colored text terminated by an SGR reset.

### fn `export function buildDevelopUpgradeCommand(tag: string, version: string, force = false): readonly string[]` (L150-158)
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

### iface `export interface VersionIdleCache` (L173-182)
- @brief Persisted idle-cache shape (snake_case keys, reference-CLI layout).
- @details `*_epoch` fields are POSIX milliseconds since the Unix epoch;
`*_human` fields are their ISO-8601 UTC renderings (REQ-122).

### iface `export interface IdleFsDeps` (L189-196)
- @brief Injectable filesystem surface consumed by the idle check.
- @details Tests substitute in-memory readers/writers so no real cache file
is touched; production defaults map to `node:fs` primitives.

### iface `export interface IdleCheckDeps extends AutoUpdateCheckerDeps` : AutoUpdateCheckerDeps (L203-212)
- @brief Dependency surface of the idle-gated version check.
- @details Extends the registry-probe injection surface with the idle-gate
inputs: forced mode, cache path override, injectable clock, and fs stubs.

- type `export type IdleCheckStatus =` (L215)
### iface `export interface IdleCheckResult` (L229-242)
- @brief Result of one idle-gated version-check attempt.
- @details `checked` is false only when no registry probe ran (idle gate hit
or disabled flag); the remaining fields echo the probe outcome and the
freshly persisted idle deadline for callers and tests.

### fn `export function resolveIdleCachePath(home?: string): string` (L253-255)
- @brief Resolves the program-owned idle-cache file path.
- @details Joins `<home>/.cache/mcp-google-api/check_version_idle-time.json`
(program-owned directory segment per the DES-021 naming rule; never a
shared or generic directory).
- @param home {string | undefined} Home-directory override; defaults to `os.homedir()`.
- @return {string} Absolute idle-cache file path.
- @satisfies REQ-121, REQ-122

### fn `export function loadIdleCache(cachePath: string, fs: IdleFsDeps = {}): VersionIdleCache` (L266-290)
- @brief Loads the idle cache tolerating any missing or malformed content.
- @details Missing files, I/O errors, non-object JSON, and wrong-typed fields
all normalize to `{}`; numeric fields are accepted only when finite numbers.
- @param cachePath {string} Idle-cache file path.
- @param fs {IdleFsDeps} Injectable filesystem surface.
- @return {VersionIdleCache} Parsed cache subset; empty object on any failure.
- @satisfies REQ-122

### fn `const isFiniteNumber = (value: unknown): value is number =>` (L275-286)

### fn `export function persistIdleCache(cachePath: string, lastSuccess: number | undefined, idleUntil: number, fs: IdleFsDeps = {},` (L307-311)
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

### fn `const toIso = (epoch: number | undefined): string | null =>` (L314-321)

### fn `export async function checkVersionIdle(deps: IdleCheckDeps = {}): Promise<IdleCheckResult>` (L354-412)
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

- type `export type ManagementCommandName = "--ver" | "--version" | "--upgrade" | "--uninstall";` (L415)
- type `export type UpgradeChannel = "npm" | "develop";` (L426)
- @brief Install source selected for the `--upgrade` command.
- @details `npm` (default) resolves `mcp-google-api@latest` from the npm
registry (REQ-125); `develop` resolves the latest tagged GitHub release of
`Ogekuri/mcp-google-api` via the releases API (REQ-177) and installs its
release tarball asset (REQ-171, REQ-225), independent of the branch carrying
the tag (REQ-170).
- @satisfies REQ-170, REQ-171
### iface `export interface GlobalPackageTreeFs` (L435-442)
- @brief Injectable filesystem surface of the global-tree recovery.
- @details Every field is optional and defaults to the corresponding
`node:fs` primitive, so the REQ-182 removal is exercised deterministically
without touching a real npm installation (DES-022, REQ-226).
- @satisfies REQ-226

### iface `export interface PackageManagerDeps` (L452-461)
- @brief Injectable child-process surface for package-manager commands.
- @details `spawn` defaults to `node:child_process` `spawnSync`; `logger`
defaults to the stderr `Logger`; `globalTreeFs` and `platform` inject the
global-tree recovery surface and the npm global layout of the running OS
(REQ-226, REQ-227). Injection keeps the management commands deterministic
and side-effect free under test (DES-022).

### iface `export interface ManagementCommandOptions` (L472-481)
- @brief Options consumed by the management command handlers.
- @details `currentVersion` backs the `--ver`/`--version` output, the forced
online check, and the starting version of the `--upgrade` summary;
`channel` selects the `--upgrade` install source (`npm` default; `develop` =
latest tagged GitHub release, REQ-170, REQ-177); `force` selects the
`--upgrade` forced package re-download and complete reinstallation via the
channel-specific package-manager force flag (REQ-187, REQ-188, REQ-189).

### iface `export interface ManagementCommandDeps extends PackageManagerDeps` : PackageManagerDeps (L488-495)
- @brief Aggregated dependency surface of the management dispatch.
- @details Combines the package-manager injection surface with the idle-check
injection surface and an injectable stdout sink used by the version print.

### fn `export function parseManagementCommand(args: readonly string[]): ManagementCommandName | undefined` (L511-541)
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

### fn `export function parseUpgradeChannel(args: readonly string[]): UpgradeChannel` (L554-556)
- @brief Resolves the `--upgrade` install channel from a raw argv array.
- @details Returns `"develop"` when the argv contains the `--develop` option
or its equivalent `--dev` alias (both orderings relative to `--upgrade`
accepted by `parseManagementCommand`); returns `"npm"` (default channel)
otherwise. Pure; no side effects.
- @param args {readonly string[]} Raw argv after the Node binary/script tokens.
- @return {UpgradeChannel} `"develop"` or `"npm"`.
- @note Complexity: O(n) in argv length. Pure.
- @satisfies REQ-170

### fn `export function parseUpgradeForce(args: readonly string[]): boolean` (L570-572)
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

### fn `export function runPackageManagerCommand(command: readonly string[], deps: PackageManagerDeps = {}` (L593-595)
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

### fn `const reportSpawnFailure = (message: string): number =>` (L599-603)

### fn `function toStreamText(value: string | Buffer | undefined): string` (L637-639)
- @brief Renders a captured child-process stream chunk as UTF-8 text.
- @param value {string | Buffer | undefined} Raw `spawnSync` stream chunk.
- @return {string} Decoded text; empty for undefined or null chunks.
- @note Complexity: O(n) in chunk size. Pure.

### fn `export function resolveGlobalPackageDir(deps: PackageManagerDeps = {}): string | undefined` (L655-680)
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

### fn `export function purgeGlobalPackageTree(deps: PackageManagerDeps = {}): boolean` (L698-726)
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

### fn `function runCapturedPackageManagerCommand(command: readonly string[], deps: PackageManagerDeps): { code: number; stderr: string }` (L748-782)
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

### fn `const reportSpawnFailure = (message: string): { code: number; stderr: string } =>` (L754-758)

### fn `function runPackageUpdateCommand(command: readonly string[], deps: PackageManagerDeps): number` (L807-827)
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

### fn `export function renderUpgradeSummary(previousVersion: string, updatedVersion: string): string` (L838-843)
- @brief Renders the human-readable `--upgrade` summary block.
- @details States the version transition `starting -> updated` on stdout
(REQ-132, REQ-134). Pure; deterministic text.
- @param previousVersion {string} Starting (pre-upgrade) package version.
- @param updatedVersion {string} Updated package version; `unknown` when the registry probe failed (REQ-134).
- @return {string} Single-line summary terminated by one trailing newline.
- @satisfies REQ-132, REQ-134

### fn `function resolveProbeLatestVersion(probe: LatestVersionProbe): string` (L859-864)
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

### fn `function renderVersionReportLine(label: string, value: string): string` (L891-893)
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

### fn `async function resolveUpdatedVersion(options: ManagementCommandOptions, deps: ManagementCommandDeps): Promise<string>` (L912-921)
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

### fn `export async function runVersionCommand(options: ManagementCommandOptions, deps: ManagementCommandDeps = {}` (L945-947)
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

### fn `export async function runUpgradeCommand(options: ManagementCommandOptions, deps: ManagementCommandDeps = {}` (L992-994)
- @brief Handles `--upgrade`: channel selection, package reinstall, and stdout summary.
- @details Develop channel (`options.channel === "develop"`, selected by `--develop`
or `--dev`, REQ-170): probes the GitHub releases API bypassing the idle cache
(REQ-177), installs the release tarball asset via `buildDevelopUpgradeCommand`
(REQ-171, REQ-172, REQ-225), and prints the version-transition summary (REQ-173).
Default npm channel: runs `runPackageUpdateCommand` unconditionally (REQ-146)
with ENOENT global-tree recovery (REQ-182, REQ-183, REQ-226, REQ-227, REQ-229),
resolves the updated version via one post-upgrade registry probe (REQ-134), and
prints the summary on stdout without invoking any CLI-agent installer (REQ-132,
REQ-146). When `options.force` is true (`--force`, REQ-187), appends `--force`
to the channel update command (REQ-188, REQ-189); without it runs the standard
command (REQ-190).
- @param options {ManagementCommandOptions} Options carrying `currentVersion`, `channel`, and `force`.
- @param deps {ManagementCommandDeps} Optional spawner/idle-check/stdout overrides.
- @return {Promise<number>} The upgrade exit code (0 on success, non-zero on failure).
- @see probeLatestGitHubVersion
- @see runPackageManagerCommand
- @see runPackageUpdateCommand
- @see buildDevelopUpgradeCommand
- @see resolveUpdatedVersion
- @see renderUpgradeSummary
- @satisfies REQ-125, REQ-132, REQ-134, REQ-146, REQ-170, REQ-171, REQ-172, REQ-173, REQ-177, REQ-178, REQ-182, REQ-183, REQ-187, REQ-188, REQ-189, REQ-190, REQ-225, REQ-226, REQ-227, REQ-229

### fn `export function runUninstallCommand(deps: ManagementCommandDeps = {}): number` (L1038-1040)
- @brief Handles `--uninstall`: remove the globally installed package.
- @details Runs `npm uninstall -g mcp-google-api` with inherited stdio and
returns the child exit code (spawn failures map to 1 with the manual
command hint, REQ-127, REQ-128).
- @param deps {ManagementCommandDeps} Optional spawner/logger overrides.
- @return {number} Child exit code, or 1 when spawning failed.
- @see runPackageManagerCommand
- @satisfies REQ-127

### fn `export async function runManagementCommand(command: ManagementCommandName, options: ManagementCommandOptions, deps: ManagementCommandDeps = {}` (L1058-1061)
- @brief Dispatches one management command to its handler.
- @details Single dispatch surface for the CLI entry intercept:
`--ver`/`--version` -> `runVersionCommand` (async); `--upgrade` ->
`runUpgradeCommand` (honoring the forwarded develop-channel option and the
forwarded `--force` forced-reinstall option, REQ-187); `--uninstall` ->
`runUninstallCommand`.
- @param command {ManagementCommandName} Canonical management command name.
- @param options {ManagementCommandOptions} Options carrying version, upgrade channel, and force.
- @param deps {ManagementCommandDeps} Optional dependency overrides.
- @return {Promise<number>} Handler exit code suitable for `process.exitCode`.
- @see runVersionCommand
- @see runUpgradeCommand
- @see runUninstallCommand
- @satisfies PRJ-003, REQ-120, REQ-125, REQ-127, REQ-132, REQ-134, REQ-170, REQ-187

## Symbol Index
|Symbol|Kind|Vis|Lines|Sig|
|---|---|---|---|---|
|`green`|fn||58-158|const green = (text: string): string => `${ANSI_GREEN}${t...|
|`red`|fn||65-158|const red = (text: string): string => `${ANSI_RED}${text}...|
|`buildDevelopUpgradeCommand`|fn||150-158|export function buildDevelopUpgradeCommand(tag: string, v...|
|`VersionIdleCache`|iface||173-182|export interface VersionIdleCache|
|`IdleFsDeps`|iface||189-196|export interface IdleFsDeps|
|`IdleCheckDeps`|iface||203-212|export interface IdleCheckDeps extends AutoUpdateCheckerDeps|
|`IdleCheckStatus`|type||215||
|`IdleCheckResult`|iface||229-242|export interface IdleCheckResult|
|`resolveIdleCachePath`|fn||253-255|export function resolveIdleCachePath(home?: string): string|
|`loadIdleCache`|fn||266-290|export function loadIdleCache(cachePath: string, fs: Idle...|
|`isFiniteNumber`|fn||275-286|const isFiniteNumber = (value: unknown): value is number =>|
|`persistIdleCache`|fn||307-311|export function persistIdleCache(cachePath: string, lastS...|
|`toIso`|fn||314-321|const toIso = (epoch: number | undefined): string | null =>|
|`checkVersionIdle`|fn||354-412|export async function checkVersionIdle(deps: IdleCheckDep...|
|`ManagementCommandName`|type||415||
|`UpgradeChannel`|type||426||
|`GlobalPackageTreeFs`|iface||435-442|export interface GlobalPackageTreeFs|
|`PackageManagerDeps`|iface||452-461|export interface PackageManagerDeps|
|`ManagementCommandOptions`|iface||472-481|export interface ManagementCommandOptions|
|`ManagementCommandDeps`|iface||488-495|export interface ManagementCommandDeps extends PackageMan...|
|`parseManagementCommand`|fn||511-541|export function parseManagementCommand(args: readonly str...|
|`parseUpgradeChannel`|fn||554-556|export function parseUpgradeChannel(args: readonly string...|
|`parseUpgradeForce`|fn||570-572|export function parseUpgradeForce(args: readonly string[]...|
|`runPackageManagerCommand`|fn||593-595|export function runPackageManagerCommand(command: readonl...|
|`reportSpawnFailure`|fn||599-603|const reportSpawnFailure = (message: string): number =>|
|`toStreamText`|fn||637-639|function toStreamText(value: string | Buffer | undefined)...|
|`resolveGlobalPackageDir`|fn||655-680|export function resolveGlobalPackageDir(deps: PackageMana...|
|`purgeGlobalPackageTree`|fn||698-726|export function purgeGlobalPackageTree(deps: PackageManag...|
|`runCapturedPackageManagerCommand`|fn||748-782|function runCapturedPackageManagerCommand(command: readon...|
|`reportSpawnFailure`|fn||754-758|const reportSpawnFailure = (message: string): { code: num...|
|`runPackageUpdateCommand`|fn||807-827|function runPackageUpdateCommand(command: readonly string...|
|`renderUpgradeSummary`|fn||838-843|export function renderUpgradeSummary(previousVersion: str...|
|`resolveProbeLatestVersion`|fn||859-864|function resolveProbeLatestVersion(probe: LatestVersionPr...|
|`renderVersionReportLine`|fn||891-893|function renderVersionReportLine(label: string, value: st...|
|`resolveUpdatedVersion`|fn||912-921|async function resolveUpdatedVersion(options: ManagementC...|
|`runVersionCommand`|fn||945-947|export async function runVersionCommand(options: Manageme...|
|`runUpgradeCommand`|fn||992-994|export async function runUpgradeCommand(options: Manageme...|
|`runUninstallCommand`|fn||1038-1040|export function runUninstallCommand(deps: ManagementComma...|
|`runManagementCommand`|fn||1058-1061|export async function runManagementCommand(command: Manag...|


---

## Traceability Index (SRS -> Symbols)

| Requirement ID | Symbols |
|---|---|
| **CTN-003** | `src/cli.ts:handleUndispatchedEntry (L983)` |
| **DES-002** | `src/tools/maps/areaInsights.ts:AreaInsightsParams (L77)`, `src/tools/maps/areaInsights.ts:ACTION (L87)`, `src/tools/maps/autocomplete.ts:AutocompleteParams (L70)`, `src/tools/maps/autocomplete.ts:ACTION (L80)`, `src/tools/maps/validateAddress.ts:ValidateAddressParams (L28)`, `src/tools/maps/validateAddress.ts:ACTION (L38)` |
| **DES-003** | `src/services/NewPlacesService.ts:PlacesClientFactory (L78)`, `src/services/NewPlacesService.ts:acquirePlacesClient (L112)`, `src/services/NewPlacesService.ts:getPlacesClientPoolSize (L163)`, `src/services/NewPlacesService.ts:configurePlacesClientPool (L176)`, `src/services/NewPlacesService.ts:resetPlacesClientPool (L205)`, `src/services/NewPlacesService.ts:constructor (L359)`, `src/tools/maps/areaInsights.ts:ACTION (L87)`, `src/tools/maps/autocomplete.ts:ACTION (L80)`, `src/tools/maps/validateAddress.ts:ACTION (L38)` |
| **DES-004** | `src/core/BaseMcpServer.ts:createMcpServer (L437)` |
| **DES-005** | `src/core/BaseMcpServer.ts:onDone (L618)`, `src/services/NewPlacesService.ts:acquirePlacesClient (L112)`, `src/services/NewPlacesService.ts:configurePlacesClientPool (L176)`, `src/services/NewPlacesService.ts:constructor (L359)`, `src/utils/apiKeyManager.ts:ApiKeyManager (L14)`, `src/utils/apiKeyManager.ts:getHeaderApiKey (L61)`, `src/utils/apiKeyManager.ts:getApiKey (L90)` |
| **DES-006** | `src/services/NewPlacesService.ts:acquirePlacesClient (L112)`, `src/services/NewPlacesService.ts:constructor (L359)`, `src/utils/apiKeyManager.ts:ApiKeyManager (L14)`, `src/utils/apiKeyManager.ts:setDefaultApiKey (L47)`, `src/utils/requestContext.ts:getCurrentApiKey (L26)`, `src/utils/requestContext.ts:runWithContext (L40)` |
| **DES-007** | `src/services/PlacesSearcher.ts:geocode (L454)`, `src/services/PlacesSearcher.ts:autocomplete (L586)`, `src/services/PlacesSearcher.ts:validateAddress (L612)`, `src/services/PlacesSearcher.ts:computeAreaInsights (L635)` |
| **DES-008** | `src/tools/maps/areaInsights.ts:ACTION (L87)`, `src/tools/maps/autocomplete.ts:ACTION (L80)`, `src/tools/maps/validateAddress.ts:ACTION (L38)` |
| **DES-009** | `src/utils/httpResilience.ts (file)`, `src/utils/httpResilience.ts:FetchWithRetryOptions (L79)`, `src/utils/httpResilience.ts:isRetryableHttpStatus (L109)`, `src/utils/httpResilience.ts:isRetryableError (L289)`, `src/utils/httpResilience.ts:fetchWithRetry (L366)` |
| **DES-010** | `src/services/NewPlacesService.ts:transformSearchResult (L816)` |
| **DES-011** | `src/services/MapsPlatformService.ts:MapsPlatformService (L139)`, `src/services/MapsPlatformService.ts:throwApiError (L166)`, `src/services/MapsPlatformService.ts:validateAddress (L190)`, `src/services/MapsPlatformService.ts:computeAreaInsights (L280)`, `src/services/NewPlacesService.ts:throwRestError (L749)`, `src/services/NewPlacesService.ts:transformSearchResult (L816)` |
| **DES-015** | `src/utils/configResolver.ts:ResolvedRuntimeConfig (L56)`, `src/utils/configResolver.ts:resolveRuntimeConfig (L88)` |
| **DES-016** | `src/utils/configResolver.ts:describeRuntimeConfig (L161)`, `src/utils/httpResilience.ts (file)`, `src/utils/httpResilience.ts:RetryOptions (L63)`, `src/utils/httpResilience.ts:FetchWithRetryOptions (L79)`, `src/utils/httpResilience.ts:sanitizeTargetForLog (L91)`, `src/utils/httpResilience.ts:fetchWithRetry (L366)`, `src/utils/httpResilience.ts:retryAsync (L430)`, `src/utils/logger.ts (file)`, `src/utils/logger.ts:maskSecret (L89)`, `src/utils/logger.ts:sanitizeLogText (L144)` |
| **DES-018** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L49)`, `src/utils/cliSettings.ts:resolveCliSettingsPath (L75)`, `src/utils/cliSettings.ts:readCliSettingsDocument (L185)`, `src/utils/cliSettings.ts:bootstrapCliSettings (L223)`, `src/utils/cliSettings.ts:loadCliSettings (L251)`, `src/utils/cliSettings.ts:saveCliSettings (L304)`, `src/utils/configCli.ts:loadConfigurationForRead (L224)`, `src/utils/configSchema.ts:ConfigDocument (L39)` |
| **DES-021** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:resolveCliSettingsPath (L75)`, `src/utils/cliSettings.ts:loadCliSettings (L251)`, `src/utils/cliSettings.ts:saveCliSettings (L304)` |
| **DES-023** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L49)`, `src/utils/cliSettings.ts:loadCliSettings (L251)`, `src/utils/cliSettings.ts:loadConfiguredApiKey (L282)`, `src/utils/cliSettings.ts:saveCliSettings (L304)` |
| **DES-024** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L49)`, `src/utils/cliSettings.ts:loadCliSettings (L251)`, `src/utils/cliSettings.ts:saveCliSettings (L304)`, `src/utils/configSchema.ts:ConfigDocument (L39)` |
| **DES-025** | `src/utils/cliSettings.ts:CliSettings (L49)`, `src/utils/cliSettings.ts:readCliSettingsDocument (L185)`, `src/utils/configCli.ts (file)`, `src/utils/configSchema.ts (file)`, `src/utils/configSchema.ts:ConfigParameterType (L31)`, `src/utils/configSchema.ts:ConfigDocument (L39)`, `src/utils/configSchema.ts:ConfigParameter (L56)`, `src/utils/configSchema.ts:ConfigSection (L70)`, `src/utils/configSchema.ts:ConfigPathOperation (L178)`, `src/utils/configSchema.ts:ConfigPathTarget (L186)` |
| **DES-026** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:saveCliSettings (L304)` |
| **DES-027** | `src/utils/configRenderer.ts (file)`, `src/utils/configView.ts (file)` |
| **DES-028** | `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:runConfigCommandIfMatched (L467)` |
| **DES-029** | `src/utils/configSchema.ts (file)`, `src/utils/configView.ts (file)` |
| **DES-031** | `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:resolveUserHome (L60)`, `src/utils/cliSettings.ts:resolveCliSettingsPath (L75)`, `src/utils/serviceManager.ts (file)`, `src/utils/serviceManager.ts:resolveServiceUnitPath (L98)` |
| **DES-032** | `src/utils/serviceManager.ts (file)`, `src/utils/serviceManager.ts:ServiceUnitOptions (L53)`, `src/utils/serviceManager.ts:ServiceCommandOptions (L72)`, `src/utils/serviceManager.ts:resolveServiceUnitPath (L98)`, `src/utils/serviceManager.ts:resolveDefaultCliEntryPath (L111)`, `src/utils/serviceManager.ts:renderServiceUnit (L195)`, `src/utils/serviceManager.ts:writeServiceUnitAtomic (L241)`, `src/utils/serviceManager.ts:runSystemctl (L272)`, `src/utils/serviceManager.ts:runServiceCommand (L321)` |
| **DES-033** | `src/utils/serviceRuntime.ts (file)`, `src/utils/serviceRuntime.ts:startServiceRuntime (L133)` |
| **DES-034** | `src/utils/serviceUpdater.ts (file)`, `src/utils/serviceUpdater.ts:ServiceUpdaterDeps (L79)`, `src/utils/serviceUpdater.ts:ServiceUpdater (L194)` |
| **DES-035** | `src/core/BaseMcpServer.ts:BaseMcpServerHttpOptions (L233)`, `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/cloudflareAccess.ts (file)`, `src/utils/cloudflareAccess.ts:normalizeCloudflareTeamDomain (L118)`, `src/utils/cloudflareAccess.ts:validateCloudflareAccessConfig (L161)`, `src/utils/cloudflareAccess.ts:extractCloudflareAccessJwt (L283)`, `src/utils/cloudflareAccess.ts:decodeJwtJsonSegment (L301)`, `src/utils/cloudflareAccess.ts:verifySignatureWithKey (L328)`, `src/utils/cloudflareAccess.ts:CloudflareAccessVerifier (L367)`, `src/utils/cloudflareAccess.ts:constructor (L386)`, `src/utils/cloudflareAccess.ts:getIssuer (L407)`, `src/utils/cloudflareAccess.ts:getCertsUrl (L416)`, `src/utils/cloudflareAccess.ts:clearCache (L425)`, `src/utils/cloudflareAccess.ts:getJwks (L438)`, `src/utils/cloudflareAccess.ts:fetchJwksFromOrigin (L468)`, `src/utils/cloudflareAccess.ts:verify (L526)`, `src/utils/cloudflareAccess.ts:selectCandidateKeys (L628)` |
| **DES-036** | `src/core/BaseMcpServer.ts:BaseMcpServerHttpOptions (L233)`, `src/core/BaseMcpServer.ts:createMcpServer (L437)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **DES-037** | `src/services/NewPlacesService.ts:throwRestError (L749)`, `src/services/PlacesSearcher.ts:autocomplete (L586)` |
| **DES-038** | `src/services/MapsPlatformService.ts:MapsPlatformService (L139)`, `src/services/MapsPlatformService.ts:constructor (L149)`, `src/services/MapsPlatformService.ts:throwApiError (L166)`, `src/services/MapsPlatformService.ts:validateAddress (L190)`, `src/services/MapsPlatformService.ts:computeAreaInsights (L280)`, `src/services/PlacesSearcher.ts:validateAddress (L612)`, `src/services/PlacesSearcher.ts:computeAreaInsights (L635)` |
| **DES-039** | `src/assets/iconAssets.ts:getIconAsset (L159)`, `src/core/BaseMcpServer.ts:createMcpServer (L437)`, `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/mcpManifest.ts:resolveApplicationMetadata (L174)`, `src/utils/mcpManifest.ts:buildServerInfo (L202)`, `src/utils/mcpManifest.ts:sanitizeHostHeader (L232)`, `src/utils/mcpManifest.ts:buildServerCard (L348)`, `src/utils/mcpManifest.ts:buildWebAppManifest (L420)` |
| **LIM-002** | `src/services/toolclass.ts:parseCoordinates (L113)` |
| **LIM-006** | `src/utils/concurrency.ts (file)`, `src/utils/concurrency.ts:mapWithConcurrency (L26)` |
| **PKG-006** | `src/core/BaseMcpServer.ts:resolvePackageVersion (L42)`, `src/core/BaseMcpServer.ts:createMcpServer (L437)` |
| **PKG-035** | `src/index.ts (file)` |
| **PKG-129** | `src/index.ts (file)` |
| **PRJ-001** | `src/cli.ts:ExecFailureResponse (L215)` |
| **PRJ-003** | `src/cli.ts:isEntryMainModule (L928)`, `src/utils/upgradeManager.ts:parseManagementCommand (L511)`, `src/utils/upgradeManager.ts:runManagementCommand (L1058)` |
| **PRJ-006** | `src/config.ts:filterTools (L216)`, `src/utils/configResolver.ts:resolveEnabledToolNames (L253)` |
| **PRJ-009** | `src/utils/toolProfiles.ts:getToolProfile (L115)`, `src/utils/toolProfiles.ts:describeToolsProfile (L141)` |
| **PRJ-010** | `src/cli.ts:runSnippetCommand (L664)`, `src/utils/clientSnippets.ts (file)`, `src/utils/clientSnippets.ts:renderClientSnippet (L99)` |
| **PRJ-023** | `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:ConfigAction (L42)`, `src/utils/configCli.ts:ConfigCommandInvocation (L57)`, `src/utils/configCli.ts:parseConfigCommand (L152)`, `src/utils/configCli.ts:runConfigCommandInvocation (L437)`, `src/utils/configCli.ts:runConfigCommandIfMatched (L467)` |
| **PRJ-030** | `src/utils/serviceManager.ts (file)`, `src/utils/serviceManager.ts:runServiceCommand (L321)`, `src/utils/serviceRuntime.ts (file)`, `src/utils/serviceRuntime.ts:startServiceRuntime (L133)` |
| **PRJ-031** | `src/utils/serviceUpdater.ts (file)`, `src/utils/serviceUpdater.ts:ServiceUpdater (L194)` |
| **REQ-001** | `src/core/BaseMcpServer.ts:resolvePackageVersion (L42)`, `src/core/BaseMcpServer.ts:createMcpServer (L437)` |
| **REQ-002** | `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-003** | `src/core/BaseMcpServer.ts:readSessionIdHeader (L175)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-004** | `src/core/BaseMcpServer.ts:readSessionIdHeader (L175)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-005** | `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-006** | `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-007** | `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-008** | `src/cli.ts:startServer (L74)`, `src/cli.ts:buildServerCommandOptions (L1158)`, `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/configResolver.ts:resolveRuntimeConfig (L88)` |
| **REQ-009** | `src/cli.ts:startServer (L74)`, `src/utils/configResolver.ts:validateHttpEndpoint (L218)` |
| **REQ-010** | `src/config.ts:filterTools (L216)`, `src/utils/configResolver.ts:resolveEnabledToolNames (L253)` |
| **REQ-011** | `src/config.ts:filterTools (L216)`, `src/utils/configResolver.ts:resolveEnabledToolNames (L253)` |
| **REQ-012** | `src/config.ts:filterTools (L216)`, `src/utils/configResolver.ts:resolveEnabledToolNames (L253)` |
| **REQ-015** | `src/cli.ts:handleUndispatchedEntry (L983)`, `src/index.ts (file)`, `src/utils/logger.ts (file)`, `src/utils/logger.ts:LogLevel (L28)`, `src/utils/logger.ts:LoggerStream (L34)`, `src/utils/logger.ts:LoggerConfig (L44)`, `src/utils/logger.ts:emit (L168)` |
| **REQ-016** | `src/core/BaseMcpServer.ts:onDone (L618)`, `src/services/NewPlacesService.ts:acquirePlacesClient (L112)`, `src/services/NewPlacesService.ts:configurePlacesClientPool (L176)`, `src/services/NewPlacesService.ts:constructor (L359)`, `src/utils/apiKeyManager.ts:ApiKeyManager (L14)`, `src/utils/apiKeyManager.ts:getHeaderApiKey (L61)`, `src/utils/apiKeyManager.ts:getApiKey (L90)` |
| **REQ-017** | `src/core/BaseMcpServer.ts:onDone (L618)`, `src/services/NewPlacesService.ts:acquirePlacesClient (L112)`, `src/services/NewPlacesService.ts:constructor (L359)`, `src/utils/apiKeyManager.ts:ApiKeyManager (L14)`, `src/utils/apiKeyManager.ts:getHeaderApiKey (L61)`, `src/utils/apiKeyManager.ts:getApiKey (L90)` |
| **REQ-018** | `src/core/BaseMcpServer.ts:onDone (L618)`, `src/services/NewPlacesService.ts:acquirePlacesClient (L112)`, `src/services/NewPlacesService.ts:constructor (L359)`, `src/utils/apiKeyManager.ts:ApiKeyManager (L14)`, `src/utils/apiKeyManager.ts:getApiKey (L90)`, `src/utils/requestContext.ts:getCurrentApiKey (L26)` |
| **REQ-019** | `src/services/MapsPlatformService.ts:MapsPlatformService (L139)`, `src/services/MapsPlatformService.ts:constructor (L149)`, `src/services/NewPlacesService.ts:PlacesClientFactory (L78)`, `src/services/NewPlacesService.ts:acquirePlacesClient (L112)`, `src/services/NewPlacesService.ts:constructor (L359)`, `src/utils/apiKeyManager.ts:ApiKeyManager (L14)` |
| **REQ-020** | `src/utils/apiKeyManager.ts:ApiKeyManager (L14)`, `src/utils/apiKeyManager.ts:isValidApiKeyFormat (L124)` |
| **REQ-023** | `src/utils/concurrency.ts (file)`, `src/utils/concurrency.ts:mapWithConcurrency (L26)` |
| **REQ-031** | `src/services/NewPlacesService.ts:transformSearchResult (L816)`, `src/services/PlacesSearcher.ts:geocode (L454)` |
| **REQ-032** | `src/services/PlacesSearcher.ts:geocode (L454)`, `src/utils/concurrency.ts (file)`, `src/utils/concurrency.ts:mapWithConcurrency (L26)` |
| **REQ-033** | `src/services/NewPlacesService.ts:transformSearchResult (L816)`, `src/services/PlacesSearcher.ts:geocode (L454)` |
| **REQ-038** | `src/services/RoutesService.ts:buildRouteModifiers (L136)` |
| **REQ-056** | `src/utils/concurrency.ts (file)`, `src/utils/concurrency.ts:mapWithConcurrency (L26)` |
| **REQ-062** | `src/utils/concurrency.ts (file)`, `src/utils/concurrency.ts:mapWithConcurrency (L26)` |
| **REQ-066** | `src/utils/concurrency.ts (file)`, `src/utils/concurrency.ts:mapWithConcurrency (L26)` |
| **REQ-070** | `src/cli.ts:runDoctor (L549)` |
| **REQ-071** | `src/cli.ts:runDoctor (L549)` |
| **REQ-072** | `src/cli.ts:runDoctor (L549)` |
| **REQ-073** | `src/cli.ts:ExecFailureResponse (L215)` |
| **REQ-077** | `src/utils/concurrency.ts (file)`, `src/utils/concurrency.ts:mapWithConcurrency (L26)` |
| **REQ-079** | `src/cli.ts:buildServerCommandOptions (L1158)`, `src/cli.ts:runServerCommand (L1230)` |
| **REQ-080** | `src/cli.ts:runServerCommand (L1230)` |
| **REQ-082** | `src/cli.ts:runServerCommand (L1230)`, `src/utils/autoUpdate.ts:probeLatestVersion (L120)`, `src/utils/autoUpdate.ts:checkForUpdates (L305)` |
| **REQ-083** | `src/utils/autoUpdate.ts:probeLatestVersion (L120)`, `src/utils/autoUpdate.ts:isAutoUpdateDisabled (L244)`, `src/utils/autoUpdate.ts:checkForUpdates (L305)` |
| **REQ-084** | `src/utils/autoUpdate.ts:isNewerVersion (L263)`, `src/utils/autoUpdate.ts:checkForUpdates (L305)` |
| **REQ-085** | `src/utils/autoUpdate.ts:checkForUpdates (L305)` |
| **REQ-089** | `src/cli.ts:runDoctor (L549)`, `src/utils/configResolver.ts:describeRuntimeConfig (L161)`, `src/utils/configResolver.ts:formatConfigDiagnostics (L188)`, `src/utils/logger.ts:maskSecret (L89)` |
| **REQ-090** | `src/cli.ts:runDoctor (L549)`, `src/utils/toolProfiles.ts:describeToolsProfile (L141)` |
| **REQ-091** | `src/cli.ts:parseDoctorProbes (L490)`, `src/cli.ts:runDoctor (L549)` |
| **REQ-092** | `src/cli.ts:runSnippetCommand (L664)`, `src/utils/clientSnippets.ts (file)`, `src/utils/clientSnippets.ts:SnippetOptions (L22)`, `src/utils/clientSnippets.ts:renderClientSnippet (L99)` |
| **REQ-093** | `src/cli.ts:runSnippetCommand (L664)`, `src/utils/clientSnippets.ts (file)`, `src/utils/clientSnippets.ts:renderClientSnippet (L99)` |
| **REQ-094** | `src/cli.ts:describeUndispatchedServerStart (L955)`, `src/cli.ts:handleUndispatchedEntry (L983)` |
| **REQ-095** | `src/cli.ts:runServerCommand (L1230)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-096** | `src/cli.ts:startServer (L74)`, `src/cli.ts:createShutdownHandler (L153)`, `src/cli.ts:installShutdownHandlers (L179)`, `src/core/BaseMcpServer.ts:stopHttpServer (L1185)`, `src/services/NewPlacesService.ts:closeClientSafely (L94)`, `src/services/NewPlacesService.ts:closePlacesClientPool (L147)`, `src/services/NewPlacesService.ts:getPlacesClientPoolSize (L163)`, `src/services/NewPlacesService.ts:configurePlacesClientPool (L176)`, `src/services/NewPlacesService.ts:resetPlacesClientPool (L205)` |
| **REQ-120** | `src/utils/upgradeManager.ts:checkVersionIdle (L354)`, `src/utils/upgradeManager.ts:parseManagementCommand (L511)`, `src/utils/upgradeManager.ts:renderVersionReportLine (L891)`, `src/utils/upgradeManager.ts:runVersionCommand (L945)`, `src/utils/upgradeManager.ts:runManagementCommand (L1058)` |
| **REQ-121** | `src/utils/upgradeManager.ts:resolveIdleCachePath (L253)`, `src/utils/upgradeManager.ts:checkVersionIdle (L354)` |
| **REQ-122** | `src/utils/upgradeManager.ts:resolveIdleCachePath (L253)`, `src/utils/upgradeManager.ts:loadIdleCache (L266)`, `src/utils/upgradeManager.ts:persistIdleCache (L307)`, `src/utils/upgradeManager.ts:checkVersionIdle (L354)` |
| **REQ-123** | `src/utils/upgradeManager.ts:checkVersionIdle (L354)` |
| **REQ-124** | `src/utils/upgradeManager.ts:checkVersionIdle (L354)` |
| **REQ-125** | `src/utils/upgradeManager.ts:parseManagementCommand (L511)`, `src/utils/upgradeManager.ts:runPackageManagerCommand (L593)`, `src/utils/upgradeManager.ts:runCapturedPackageManagerCommand (L748)`, `src/utils/upgradeManager.ts:runPackageUpdateCommand (L807)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)`, `src/utils/upgradeManager.ts:runManagementCommand (L1058)` |
| **REQ-127** | `src/utils/upgradeManager.ts:parseManagementCommand (L511)`, `src/utils/upgradeManager.ts:runPackageManagerCommand (L593)`, `src/utils/upgradeManager.ts:runUninstallCommand (L1038)`, `src/utils/upgradeManager.ts:runManagementCommand (L1058)` |
| **REQ-128** | `src/utils/upgradeManager.ts:runPackageManagerCommand (L593)`, `src/utils/upgradeManager.ts:runCapturedPackageManagerCommand (L748)` |
| **REQ-132** | `src/utils/upgradeManager.ts:renderUpgradeSummary (L838)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)`, `src/utils/upgradeManager.ts:runManagementCommand (L1058)` |
| **REQ-134** | `src/utils/upgradeManager.ts:renderUpgradeSummary (L838)`, `src/utils/upgradeManager.ts:resolveProbeLatestVersion (L859)`, `src/utils/upgradeManager.ts:resolveUpdatedVersion (L912)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)`, `src/utils/upgradeManager.ts:runManagementCommand (L1058)` |
| **REQ-136** | `src/cli.ts:runApiKeyCommand (L700)` |
| **REQ-137** | `src/cli.ts:runApiKeyCommand (L700)` |
| **REQ-139** | `src/cli.ts:runApiKeyCommand (L700)` |
| **REQ-142** | `src/cli.ts:runServerCommand (L1230)`, `src/utils/apiKeyManager.ts:setDefaultApiKey (L47)`, `src/utils/cliSettings.ts:isUnsetApiKey (L239)`, `src/utils/cliSettings.ts:loadConfiguredApiKey (L282)`, `src/utils/requestContext.ts:getCurrentApiKey (L26)` |
| **REQ-143** | `src/cli.ts:runServerCommand (L1230)` |
| **REQ-146** | `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-148** | `src/cli.ts:runAutoUpdateCommand (L744)` |
| **REQ-149** | `src/cli.ts:runAutoUpdateCommand (L744)` |
| **REQ-150** | `src/cli.ts:runAutoUpdateCommand (L744)` |
| **REQ-151** | `src/cli.ts:runAutoUpdateCommand (L744)` |
| **REQ-161** | `src/utils/autoUpdate.ts:probeLatestManifestVersion (L183)`, `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:runVersionCommand (L945)` |
| **REQ-162** | `src/utils/upgradeManager.ts:resolveProbeLatestVersion (L859)`, `src/utils/upgradeManager.ts:renderVersionReportLine (L891)`, `src/utils/upgradeManager.ts:runVersionCommand (L945)` |
| **REQ-163** | `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:renderVersionReportLine (L891)`, `src/utils/upgradeManager.ts:runVersionCommand (L945)` |
| **REQ-164** | `src/utils/upgradeManager.ts:resolveProbeLatestVersion (L859)`, `src/utils/upgradeManager.ts:runVersionCommand (L945)` |
| **REQ-165** | `src/cli.ts:startServer (L74)`, `src/cli.ts:runServerCommand (L1230)` |
| **REQ-167** | `src/cli.ts:runToolsCommand (L789)`, `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L49)`, `src/utils/cliSettings.ts:loadCliSettings (L251)`, `src/utils/cliSettings.ts:saveCliSettings (L304)` |
| **REQ-168** | `src/cli.ts:runHostCommand (L846)`, `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L49)`, `src/utils/cliSettings.ts:loadCliSettings (L251)`, `src/utils/cliSettings.ts:saveCliSettings (L304)` |
| **REQ-169** | `src/cli.ts:runPortCommand (L882)`, `src/utils/cliSettings.ts (file)`, `src/utils/cliSettings.ts:CliSettings (L49)`, `src/utils/cliSettings.ts:loadCliSettings (L251)`, `src/utils/cliSettings.ts:saveCliSettings (L304)` |
| **REQ-170** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L150)`, `src/utils/upgradeManager.ts:UpgradeChannel (L426)`, `src/utils/upgradeManager.ts:parseManagementCommand (L511)`, `src/utils/upgradeManager.ts:parseUpgradeChannel (L554)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)`, `src/utils/upgradeManager.ts:runManagementCommand (L1058)` |
| **REQ-171** | `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L150)`, `src/utils/upgradeManager.ts:UpgradeChannel (L426)`, `src/utils/upgradeManager.ts:runCapturedPackageManagerCommand (L748)`, `src/utils/upgradeManager.ts:runPackageUpdateCommand (L807)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-172** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L150)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-173** | `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-177** | `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L150)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-178** | `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-179** | `src/utils/autoUpdate.ts:probeLatestManifestVersion (L183)`, `src/utils/upgradeManager.ts:runVersionCommand (L945)` |
| **REQ-180** | `src/utils/autoUpdate.ts:probeLatestManifestVersion (L183)`, `src/utils/upgradeManager.ts:runVersionCommand (L945)` |
| **REQ-181** | `src/utils/autoUpdate.ts:readGitHubErrorDetail (L393)`, `src/utils/autoUpdate.ts:probeLatestGitHubVersion (L421)`, `src/utils/upgradeManager.ts:renderVersionReportLine (L891)`, `src/utils/upgradeManager.ts:runVersionCommand (L945)` |
| **REQ-182** | `src/utils/upgradeManager.ts:runPackageUpdateCommand (L807)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-183** | `src/utils/upgradeManager.ts:runPackageUpdateCommand (L807)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-187** | `src/utils/upgradeManager.ts:parseManagementCommand (L511)`, `src/utils/upgradeManager.ts:parseUpgradeForce (L570)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)`, `src/utils/upgradeManager.ts:runManagementCommand (L1058)` |
| **REQ-188** | `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-189** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L150)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-190** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L150)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-192** | `src/utils/upgradeManager.ts:renderVersionReportLine (L891)`, `src/utils/upgradeManager.ts:runVersionCommand (L945)` |
| **REQ-193** | `src/utils/cliSettings.ts:CliSettings (L49)`, `src/utils/configSchema.ts (file)`, `src/utils/configSchema.ts:ConfigParameterType (L31)`, `src/utils/configSchema.ts:ConfigDocument (L39)`, `src/utils/configSchema.ts:ConfigParameter (L56)`, `src/utils/configSchema.ts:ConfigSection (L70)` |
| **REQ-194** | `src/utils/configCli.ts:runConfigGetCommand (L341)`, `src/utils/configSchema.ts (file)`, `src/utils/configSchema.ts:ConfigPathOperation (L178)`, `src/utils/configSchema.ts:ConfigPathTarget (L186)`, `src/utils/configSchema.ts:parseConfigPath (L274)` |
| **REQ-195** | `src/utils/configSchema.ts:ConfigPathResult (L199)`, `src/utils/configSchema.ts:parseConfigPath (L274)` |
| **REQ-199** | `src/utils/cliSettings.ts:bootstrapCliSettings (L223)`, `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:ConfigCommandOptions (L100)`, `src/utils/configCli.ts:loadConfigurationForRead (L224)`, `src/utils/configCli.ts:loadConfigurationForWrite (L245)`, `src/utils/configCli.ts:runConfigPrintRawCommand (L313)` |
| **REQ-200** | `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:runConfigPrintCommand (L278)`, `src/utils/configView.ts (file)`, `src/utils/configView.ts:buildPrintSectionNode (L93)`, `src/utils/configView.ts:buildConfigPrintView (L253)` |
| **REQ-201** | `src/utils/configCli.ts:runConfigPrintCommand (L278)`, `src/utils/configView.ts (file)`, `src/utils/configView.ts:buildConfigInfoView (L290)` |
| **REQ-202** | `src/utils/configCli.ts:ConfigOutputStream (L80)`, `src/utils/configCli.ts:runConfigPrintRawCommand (L313)` |
| **REQ-203** | `src/utils/configCli.ts:runConfigGetCommand (L341)`, `src/utils/configSchema.ts:readConfigValue (L503)` |
| **REQ-204** | `src/utils/configCli.ts:runConfigSetCommand (L370)`, `src/utils/configSchema.ts:ConfigMutationResult (L219)`, `src/utils/configSchema.ts:parseConfigInput (L414)`, `src/utils/configSchema.ts:validateConfigDocument (L444)`, `src/utils/configSchema.ts:applyConfigSet (L527)` |
| **REQ-205** | `src/utils/configCli.ts:runConfigUnsetCommand (L404)`, `src/utils/configSchema.ts:ConfigMutationResult (L219)`, `src/utils/configSchema.ts:applyConfigUnset (L572)` |
| **REQ-206** | `src/utils/cliSettings.ts:readCliSettingsDocument (L185)`, `src/utils/cliSettings.ts:saveCliSettings (L304)`, `src/utils/configCli.ts:loadConfigurationForWrite (L245)`, `src/utils/configCli.ts:runConfigSetCommand (L370)`, `src/utils/configCli.ts:runConfigUnsetCommand (L404)`, `src/utils/configSchema.ts:ConfigParseResult (L209)`, `src/utils/configSchema.ts:validateConfigValue (L325)`, `src/utils/configSchema.ts:parseConfigInput (L414)`, `src/utils/configSchema.ts:validateConfigDocument (L444)`, `src/utils/configSchema.ts:applyConfigSet (L527)` |
| **REQ-207** | `src/utils/configCli.ts:runConfigSetCommand (L370)`, `src/utils/configCli.ts:runConfigUnsetCommand (L404)`, `src/utils/configSchema.ts:ConfigPathTarget (L186)`, `src/utils/configSchema.ts:ConfigMutationResult (L219)` |
| **REQ-208** | `src/utils/configCli.ts (file)`, `src/utils/configCli.ts:ConfigCommandParse (L69)`, `src/utils/configCli.ts:ConfigCommandStreams (L89)`, `src/utils/configCli.ts:parseConfigCommand (L152)`, `src/utils/configCli.ts:reportConfigFailure (L210)`, `src/utils/configCli.ts:runConfigGetCommand (L341)`, `src/utils/configCli.ts:runConfigCommandInvocation (L437)`, `src/utils/configCli.ts:runConfigCommandIfMatched (L467)`, `src/utils/configView.ts:ConfigViewResult (L41)` |
| **REQ-209** | `src/utils/configCli.ts:runConfigPrintCommand (L278)`, `src/utils/configRenderer.ts (file)`, `src/utils/configRenderer.ts:ConfigRenderNode (L33)`, `src/utils/configRenderer.ts:emitConfigNode (L230)`, `src/utils/configRenderer.ts:renderConfigTree (L260)` |
| **REQ-210** | `src/utils/configRenderer.ts (file)`, `src/utils/configRenderer.ts:ConfigDetail (L23)`, `src/utils/configRenderer.ts:ConfigRenderNode (L33)`, `src/utils/configRenderer.ts:escapeDetailText (L129)`, `src/utils/configRenderer.ts:emitConfigNode (L230)`, `src/utils/configRenderer.ts:renderConfigTree (L260)`, `src/utils/configView.ts:sectionHeading (L78)` |
| **REQ-211** | `src/utils/configSchema.ts:ConfigSection (L70)`, `src/utils/configView.ts:sectionHeading (L78)`, `src/utils/configView.ts:buildInfoSectionNode (L193)` |
| **REQ-212** | `src/utils/configCli.ts:runConfigPrintCommand (L278)`, `src/utils/configRenderer.ts:renderConfigTree (L260)`, `src/utils/configView.ts:buildConfigPrintView (L253)`, `src/utils/configView.ts:buildConfigInfoView (L290)` |
| **REQ-213** | `src/utils/configSchema.ts:formatConfigDisplayValue (L245)`, `src/utils/configView.ts:buildPrintSectionNode (L93)`, `src/utils/configView.ts:buildPrintParameterNode (L118)` |
| **REQ-215** | `src/utils/configSchema.ts:ConfigParameter (L56)`, `src/utils/configSchema.ts:describeConfigType (L259)`, `src/utils/configView.ts:quoteShellLiteral (L55)`, `src/utils/configView.ts:enabledToolsAllowedValuesTable (L148)`, `src/utils/configView.ts:logLevelAllowedValuesTable (L166)`, `src/utils/configView.ts:buildInfoSectionNode (L193)`, `src/utils/configView.ts:buildInfoParameterNode (L215)` |
| **REQ-217** | `src/utils/configRenderer.ts (file)`, `src/utils/configRenderer.ts:ConfigTable (L46)`, `src/utils/configRenderer.ts:codePointWidth (L76)`, `src/utils/configRenderer.ts:displayWidth (L111)`, `src/utils/configRenderer.ts:escapeDetailText (L129)`, `src/utils/configRenderer.ts:padCell (L158)`, `src/utils/configRenderer.ts:renderConfigTable (L178)`, `src/utils/configRenderer.ts:asConfigTableDetail (L282)`, `src/utils/configView.ts:buildInfoParameterNode (L215)` |
| **REQ-218** | `src/utils/configRenderer.ts:ConfigTable (L46)`, `src/utils/configRenderer.ts:renderConfigTable (L178)`, `src/utils/configRenderer.ts:asConfigTableDetail (L282)`, `src/utils/configSchema.ts:formatConfigDisplayValue (L245)`, `src/utils/configView.ts:buildPrintParameterNode (L118)` |
| **REQ-219** | `src/utils/configCli.ts:reportConfigFailure (L210)` |
| **REQ-222** | `src/utils/configCli.ts:createConfigSchemaContext (L136)`, `src/utils/configSchema.ts:ConfigSchemaContext (L169)`, `src/utils/configSchema.ts:validateConfigValue (L325)`, `src/utils/configView.ts:enabledToolsAllowedValuesTable (L148)`, `src/utils/configView.ts:logLevelAllowedValuesTable (L166)`, `src/utils/configView.ts:buildInfoParameterNode (L215)`, `src/utils/logger.ts:LogLevel (L28)`, `src/utils/logger.ts:isLogLevel (L106)` |
| **REQ-223** | `src/utils/configCli.ts (file)` |
| **REQ-224** | `src/cli.ts:wrapHelpText (L1032)`, `src/cli.ts:formatHelpEntry (L1072)` |
| **REQ-225** | `src/utils/upgradeManager.ts:buildDevelopUpgradeCommand (L150)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-226** | `src/utils/upgradeManager.ts:GlobalPackageTreeFs (L435)`, `src/utils/upgradeManager.ts:resolveGlobalPackageDir (L655)`, `src/utils/upgradeManager.ts:purgeGlobalPackageTree (L698)`, `src/utils/upgradeManager.ts:runPackageUpdateCommand (L807)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-227** | `src/utils/upgradeManager.ts:resolveGlobalPackageDir (L655)`, `src/utils/upgradeManager.ts:purgeGlobalPackageTree (L698)`, `src/utils/upgradeManager.ts:runPackageUpdateCommand (L807)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-228** | `src/utils/upgradeManager.ts:runCapturedPackageManagerCommand (L748)` |
| **REQ-229** | `src/utils/upgradeManager.ts:runPackageUpdateCommand (L807)`, `src/utils/upgradeManager.ts:runUpgradeCommand (L992)` |
| **REQ-242** | `src/utils/configRenderer.ts:renderConfigTable (L178)` |
| **REQ-243** | `src/utils/configRenderer.ts:renderConfigTable (L178)` |
| **REQ-245** | `src/index.ts (file)`, `src/utils/logger.ts (file)`, `src/utils/logger.ts:LogLevel (L28)`, `src/utils/logger.ts:LoggerStream (L34)`, `src/utils/logger.ts:LoggerConfig (L44)`, `src/utils/logger.ts:maskSecret (L89)`, `src/utils/logger.ts:isLogLevel (L106)`, `src/utils/logger.ts:isJournalActive (L125)`, `src/utils/logger.ts:sanitizeLogText (L144)`, `src/utils/logger.ts:emit (L168)` |
| **REQ-246** | `src/core/BaseMcpServer.ts:onDone (L618)`, `src/core/BaseMcpServer.ts:stopHttpServer (L1185)` |
| **REQ-247** | `src/core/BaseMcpServer.ts:waitForRequestDrain (L495)`, `src/core/BaseMcpServer.ts:onDone (L618)`, `src/core/BaseMcpServer.ts:stopHttpServer (L1185)`, `src/services/NewPlacesService.ts:closeClientSafely (L94)`, `src/services/NewPlacesService.ts:closePlacesClientPool (L147)` |
| **REQ-248** | `src/cli.ts:buildServerCommandOptions (L1158)`, `src/cli.ts:runServerCommand (L1230)`, `src/utils/serviceRuntime.ts (file)`, `src/utils/serviceRuntime.ts:startServiceRuntime (L133)` |
| **REQ-249** | `src/utils/serviceRuntime.ts (file)`, `src/utils/serviceRuntime.ts:startServiceRuntime (L133)`, `src/utils/serviceUpdater.ts:stop (L243)` |
| **REQ-250** | `src/utils/cliSettings.ts:readCliSettingsDocument (L185)`, `src/utils/configSchema.ts:validateConfigDocument (L444)`, `src/utils/serviceRuntime.ts (file)`, `src/utils/serviceRuntime.ts:startServiceRuntime (L133)` |
| **REQ-251** | `src/core/BaseMcpServer.ts:updateTools (L326)`, `src/utils/serviceRuntime.ts (file)`, `src/utils/serviceRuntime.ts:startServiceRuntime (L133)`, `src/utils/serviceUpdater.ts:reconfigure (L256)` |
| **REQ-252** | `src/utils/serviceRuntime.ts (file)`, `src/utils/serviceRuntime.ts:startServiceRuntime (L133)` |
| **REQ-253** | `src/utils/serviceManager.ts (file)`, `src/utils/serviceManager.ts:ServiceUnitOptions (L53)`, `src/utils/serviceManager.ts:ServiceCommandOptions (L72)`, `src/utils/serviceManager.ts:resolveServiceUnitPath (L98)`, `src/utils/serviceManager.ts:resolveDefaultCliEntryPath (L111)`, `src/utils/serviceManager.ts:buildServicePathEnv (L150)`, `src/utils/serviceManager.ts:resolveKillBinary (L172)`, `src/utils/serviceManager.ts:renderServiceUnit (L195)`, `src/utils/serviceManager.ts:writeServiceUnitAtomic (L241)`, `src/utils/serviceManager.ts:runSystemctl (L272)`, `src/utils/serviceManager.ts:runServiceCommand (L321)` |
| **REQ-254** | `src/utils/serviceManager.ts (file)`, `src/utils/serviceManager.ts:ServiceAction (L34)`, `src/utils/serviceManager.ts:ServiceCommandOptions (L72)`, `src/utils/serviceManager.ts:runSystemctl (L272)`, `src/utils/serviceManager.ts:runServiceCommand (L321)` |
| **REQ-255** | `src/utils/serviceUpdater.ts (file)`, `src/utils/serviceUpdater.ts:ServiceUpdater (L194)`, `src/utils/serviceUpdater.ts:start (L221)`, `src/utils/serviceUpdater.ts:stop (L243)`, `src/utils/serviceUpdater.ts:reconfigure (L256)`, `src/utils/serviceUpdater.ts:checkOnce (L296)` |
| **REQ-256** | `src/utils/serviceUpdater.ts (file)`, `src/utils/serviceUpdater.ts:resolveGlobalPackageDirAsync (L154)`, `src/utils/serviceUpdater.ts:ServiceUpdater (L194)`, `src/utils/serviceUpdater.ts:checkOnce (L296)` |
| **REQ-257** | `src/utils/serviceUpdater.ts (file)`, `src/utils/serviceUpdater.ts:runAsyncPackageCommand (L110)`, `src/utils/serviceUpdater.ts:ServiceUpdater (L194)`, `src/utils/serviceUpdater.ts:checkOnce (L296)` |
| **REQ-258** | `src/utils/serviceUpdater.ts (file)`, `src/utils/serviceUpdater.ts:ServiceUpdater (L194)`, `src/utils/serviceUpdater.ts:checkOnce (L296)` |
| **REQ-259** | `src/utils/serviceUpdater.ts (file)`, `src/utils/serviceUpdater.ts:ServiceUpdater (L194)`, `src/utils/serviceUpdater.ts:checkOnce (L296)` |
| **REQ-260** | `src/core/BaseMcpServer.ts:getHttpServer (L357)`, `src/core/BaseMcpServer.ts:getExpressApp (L368)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-261** | `src/core/BaseMcpServer.ts:classifyBodyParserError (L205)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-262** | `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-263** | `src/core/BaseMcpServer.ts:BaseMcpServerHttpOptions (L233)`, `src/core/BaseMcpServer.ts:getActiveSessionCount (L377)`, `src/core/BaseMcpServer.ts:clearSessionReaper (L386)`, `src/core/BaseMcpServer.ts:isSessionExpired (L400)`, `src/core/BaseMcpServer.ts:evictExpiredSessions (L411)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-264** | `src/core/BaseMcpServer.ts:BaseMcpServerHttpOptions (L233)`, `src/core/BaseMcpServer.ts:getActiveSessionCount (L377)`, `src/core/BaseMcpServer.ts:evictExpiredSessions (L411)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-265** | `src/core/BaseMcpServer.ts:BaseMcpServerHttpOptions (L233)`, `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/httpResilience.ts (file)`, `src/utils/httpResilience.ts:RetryOptions (L63)`, `src/utils/httpResilience.ts:FetchWithRetryOptions (L79)`, `src/utils/httpResilience.ts:parseRetryAfterMs (L123)`, `src/utils/httpResilience.ts:computeBackoffDelayMs (L164)`, `src/utils/httpResilience.ts:isRetryableError (L289)`, `src/utils/httpResilience.ts:fetchWithRetry (L366)`, `src/utils/httpResilience.ts:retryAsync (L430)` |
| **REQ-266** | `src/core/BaseMcpServer.ts:readTrimmedHeader (L143)`, `src/core/BaseMcpServer.ts:sanitizeLogField (L159)`, `src/core/BaseMcpServer.ts:BaseMcpServerHttpOptions (L233)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-267** | `src/cli.ts:startServer (L74)`, `src/cli.ts:buildServerCommandOptions (L1158)`, `src/cli.ts:runServerCommand (L1230)`, `src/core/BaseMcpServer.ts:BaseMcpServerHttpOptions (L233)`, `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/cloudflareAccess.ts (file)`, `src/utils/cloudflareAccess.ts:normalizeCloudflareTeamDomain (L118)`, `src/utils/cloudflareAccess.ts:validateCloudflareAccessConfig (L161)`, `src/utils/cloudflareAccess.ts:extractCloudflareAccessJwt (L283)`, `src/utils/cloudflareAccess.ts:verifySignatureWithKey (L328)`, `src/utils/cloudflareAccess.ts:CloudflareAccessVerifier (L367)`, `src/utils/cloudflareAccess.ts:constructor (L386)`, `src/utils/cloudflareAccess.ts:getIssuer (L407)`, `src/utils/cloudflareAccess.ts:getCertsUrl (L416)`, `src/utils/cloudflareAccess.ts:getJwks (L438)`, `src/utils/cloudflareAccess.ts:fetchJwksFromOrigin (L468)`, `src/utils/cloudflareAccess.ts:verify (L526)` |
| **REQ-268** | `src/cli.ts:startServer (L74)`, `src/cli.ts:buildServerCommandOptions (L1158)`, `src/cli.ts:runServerCommand (L1230)`, `src/core/BaseMcpServer.ts:readTrimmedHeader (L143)`, `src/core/BaseMcpServer.ts:normalizeRequestOrigin (L185)`, `src/core/BaseMcpServer.ts:BaseMcpServerHttpOptions (L233)`, `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/cloudflareAccess.ts (file)`, `src/utils/cloudflareAccess.ts:parseAllowedOrigins (L195)`, `src/utils/cloudflareAccess.ts:parseAllowedHosts (L241)` |
| **REQ-269** | `src/cli.ts:startServer (L74)`, `src/cli.ts:buildServerCommandOptions (L1158)`, `src/cli.ts:runServerCommand (L1230)`, `src/core/BaseMcpServer.ts:BaseMcpServerHttpOptions (L233)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-270** | `src/cli.ts:runSnippetCommand (L664)`, `src/utils/clientSnippets.ts (file)`, `src/utils/clientSnippets.ts:SnippetOptions (L22)`, `src/utils/clientSnippets.ts:validateSnippetHttpUrl (L59)`, `src/utils/clientSnippets.ts:renderClientSnippet (L99)` |
| **REQ-271** | `src/services/NewPlacesService.ts:LocationRectangle (L11)`, `src/services/NewPlacesService.ts:LocationCircle (L20)`, `src/services/NewPlacesService.ts:AutocompleteLocationFilter (L30)`, `src/services/NewPlacesService.ts:AutocompleteParams (L39)`, `src/services/NewPlacesService.ts:serializeAutocompleteArea (L602)`, `src/services/PlacesSearcher.ts:autocomplete (L586)`, `src/tools/maps/autocomplete.ts:AutocompleteParams (L70)`, `src/tools/maps/autocomplete.ts:ACTION (L80)` |
| **REQ-272** | `src/services/NewPlacesService.ts:AutocompleteLocationFilter (L30)`, `src/services/NewPlacesService.ts:AutocompleteParams (L39)`, `src/services/NewPlacesService.ts:AutocompleteSuggestion (L55)`, `src/services/NewPlacesService.ts:serializeAutocompleteArea (L602)`, `src/services/PlacesSearcher.ts:autocomplete (L586)`, `src/tools/maps/autocomplete.ts:ACTION (L80)` |
| **REQ-273** | `src/services/MapsPlatformService.ts:ValidateAddressParams (L11)`, `src/services/MapsPlatformService.ts:ValidateAddressResult (L24)`, `src/services/MapsPlatformService.ts:MapsPlatformService (L139)`, `src/services/MapsPlatformService.ts:validateAddress (L190)`, `src/services/PlacesSearcher.ts:validateAddress (L612)`, `src/tools/maps/validateAddress.ts:ValidateAddressParams (L28)`, `src/tools/maps/validateAddress.ts:ACTION (L38)` |
| **REQ-274** | `src/services/MapsPlatformService.ts:AreaInsightType (L50)`, `src/services/MapsPlatformService.ts:AreaOperatingStatus (L56)`, `src/services/MapsPlatformService.ts:AreaPriceLevel (L65)`, `src/services/MapsPlatformService.ts:AreaInsightsParams (L76)`, `src/services/MapsPlatformService.ts:AreaInsightsResult (L101)`, `src/services/MapsPlatformService.ts:MapsPlatformService (L139)`, `src/services/MapsPlatformService.ts:computeAreaInsights (L280)`, `src/services/PlacesSearcher.ts:computeAreaInsights (L635)`, `src/tools/maps/areaInsights.ts:AreaInsightsParams (L77)`, `src/tools/maps/areaInsights.ts:ACTION (L87)` |
| **REQ-275** | `src/services/MapsPlatformService.ts:AreaInsightsParams (L76)`, `src/services/MapsPlatformService.ts:ensureClosedPolygonRing (L118)`, `src/services/MapsPlatformService.ts:MapsPlatformService (L139)`, `src/services/MapsPlatformService.ts:computeAreaInsights (L280)`, `src/services/PlacesSearcher.ts:computeAreaInsights (L635)`, `src/tools/maps/areaInsights.ts:AreaInsightsParams (L77)`, `src/tools/maps/areaInsights.ts:ACTION (L87)` |
| **REQ-276** | `src/services/NewPlacesService.ts:LocationRectangle (L11)` |
| **REQ-277** | `src/services/NewPlacesService.ts:transformSearchResult (L816)`, `src/services/PlacesSearcher.ts:geocode (L454)` |
| **REQ-278** | `src/services/RoutesService.ts:TransitPreferences (L44)`, `src/services/RoutesService.ts:buildRouteModifiers (L136)` |
| **REQ-279** | `src/cli.ts:ExecFailureResponse (L215)` |
| **REQ-280** | `src/core/BaseMcpServer.ts:createMcpServer (L437)`, `src/utils/mcpManifest.ts:resolveApplicationMetadata (L174)`, `src/utils/mcpManifest.ts:buildServerInfo (L202)` |
| **REQ-281** | `src/core/BaseMcpServer.ts:createMcpServer (L437)`, `src/utils/mcpManifest.ts:resolveApplicationMetadata (L174)`, `src/utils/mcpManifest.ts:buildServerInfo (L202)` |
| **REQ-282** | `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/mcpManifest.ts:buildServerCard (L348)` |
| **REQ-283** | `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/mcpManifest.ts:buildServerCard (L348)` |
| **REQ-284** | `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/mcpManifest.ts:sanitizeHostHeader (L232)`, `src/utils/mcpManifest.ts:sanitizeProtocol (L317)`, `src/utils/mcpManifest.ts:resolveDiscoveryUrl (L334)`, `src/utils/mcpManifest.ts:buildServerCard (L348)` |
| **REQ-285** | `src/core/BaseMcpServer.ts:onDone (L618)`, `src/utils/mcpManifest.ts:buildWebAppManifest (L420)` |
| **REQ-286** | `src/assets/iconAssets.ts:getIconAsset (L159)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
| **REQ-287** | `src/assets/iconAssets.ts:getIconAsset (L159)`, `src/core/BaseMcpServer.ts:onDone (L618)` |
