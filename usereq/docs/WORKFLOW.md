# mcp-google-api Workflow Model

## Execution Units Index
| ID | Type | Parent | Role | Entrypoint(s) | Defining File(s) |
|---|---|---|---|---|---|
| PROC:main | process | - | Single Node.js ESM process hosting all runtime modes: MCP HTTP server, MCP stdio server, systemd user service runtime (`start --service`), `service` CLI, `exec` CLI, `doctor` CLI, `batch-geocode` CLI, `snippet` CLI, `auto-update` CLI, `tools`/`host`/`port`/`api-key` settings CLI, configuration interface CLI (`--print`/`--info`/`--print-raw`/`--get`/`--set`/`--unset`), `--ver`/`--version`/`--upgrade`/`--uninstall` management CLI | `yargs` `cli.parse()` command dispatch (`$0` fallback prints help); `runManagementCommand(...)` pre-parse dispatch; `runConfigCommandIfMatched(...)` pre-parse dispatch; `startServer(...)`; `startServiceRuntime(...)`; `runServiceCommand(...)`; `runExecCommand(...)`; `runDoctor(...)`; `runSnippetCommand(...)`; `runAutoUpdateCommand(...)`; `runToolsCommand(...)`; `runHostCommand(...)`; `runPortCommand(...)`; `runApiKeyCommand(...)`; `start`/`run` command handler; `batch-geocode` command handler; `BaseMcpServer.startStdio()` | `src/cli.ts`, `src/utils/upgradeManager.ts`, `src/utils/configCli.ts`, `src/utils/serviceManager.ts`, `src/utils/serviceRuntime.ts`, `src/utils/serviceUpdater.ts`, `src/utils/cloudflareAccess.ts`, `src/utils/mcpManifest.ts`, `src/assets/iconAssets.ts`, `src/core/BaseMcpServer.ts` |

- Threads: no explicit threads detected for `PROC:main` — `src/` contains no `worker_threads` or `cluster` usage. Child processes are spawned via `node:child_process` (`spawnSync` in `src/utils/upgradeManager.ts` and `src/utils/serviceManager.ts`; async `spawn` in `src/utils/serviceUpdater.ts` and `bin/mcp-google-api.mjs`). All intra-process concurrency is event-loop based (`Promise.all`, `Promise.race`, async/await).

## Execution Units

### PROC:main

- Type: process
- Role: MCP tool server and Google Maps API client facade; all repository logic executes in this process.
- Entrypoint(s):
  - Module load of `src/cli.ts` (yargs command registration, `yargs(...).parse()`).
  - `start` / `run` command handlers → `runServerCommand(...)` (stdio mode, foreground HTTP via `startServer(...)`, or unattended systemd service mode via `startServiceRuntime(...)`).
  - Default `$0` fallback handler → prints the help text (version header + management commands) and starts nothing.
  - `exec <tool> [params]` handler → `runExecCommand(...)`.
  - `doctor` handler → `runDoctor(...)`.
  - `batch-geocode` handler → bounded-concurrency `mapWithConcurrency` pipeline.
  - `snippet` handler → `runSnippetCommand(...)`.
  - `auto-update <state>` / `tools <list|*>` / `host <host>` / `port <port>` / `api-key <key>` handlers → `runAutoUpdateCommand(...)` / `runToolsCommand(...)` / `runHostCommand(...)` / `runPortCommand(...)` / `runApiKeyCommand(...)`.
  - `service <action>` handler → `runServiceCommand(...)` (TRACE-N).
  - Pre-yargs management intercept (`--ver`, `--version`, `--upgrade`, `--uninstall`) → `runManagementCommand(...)` (TRACE-L).
  - Pre-yargs configuration interface intercept (`--print`, `--info`, `--print-raw`, `--get`, `--set`, `--unset`) → `runConfigCommandIfMatched(...)` (TRACE-M).
- Lifecycle / trigger:
  - Start: `node dist/cli.js [command] [options]` (or via `bin/mcp-google-api.mjs` async spawner forwarding `SIGINT`/`SIGTERM`/`SIGHUP`); module scope registers yargs commands (`doctor`, `snippet`, `auto-update`, `tools`, `host`, `port`, `api-key`, `service`, `exec`, `batch-geocode`, `start`, `run`, `$0`).
  - Server modes: HTTP mode persists via `app.listen(port, host)` with `SIGINT`/`SIGTERM` soft-shutdown via `BaseMcpServer.stopHttpServer(...)`; service mode (`--service`) additionally registers `SIGHUP` live configuration reload, `uncaughtException`/`unhandledRejection` fatal containment, and periodic `ServiceUpdater` polling; stdio mode persists via `StdioServerTransport` holding stdin open.
  - CLI modes: run handler to completion; exit code set via `process.exitCode` or `process.exit(...)`.
  - Loops/blocks: event loop blocks on stdin (stdio mode) or on the listening HTTP socket (HTTP/service mode) plus the unref'd stateful idle-session reaper timer (`BaseMcpServer`) and unref'd `ServiceUpdater` interval timer in service mode; tool calls await outbound HTTPS requests; per-session state kept in `BaseMcpServer.sessions` (in-memory, skipped under `--stateless`).
  - Resources: none packaged; non-code files are the user settings file (`~/.config/mcp-google-api/config.json`), the startup idle cache (`~/.cache/mcp-google-api/check_version_idle-time.json`), the optional systemd user unit (`~/.config/systemd/user/mcp-google-api.service`), and the committed release tarball read by the development launcher.

- Internal Call-Trace Tree:

  TRACE-A: module load and command dispatch [`src/cli.ts`]
  - `(module scope)`: computes `__dirname`; builds `serverConfigs` indirectly via import of `src/config.ts`; evaluates the entry gate guarding every dispatch path below
    - external: `fileURLToPath`/`dirname`
    - `isEntryMainModule()`: symlink-aware main-module detection comparing `realpathSync(process.argv[1])` with the real path of this module derived from `import.meta.url`; true for every symlinked launcher (npm global `bin/` links, `_npx` `.bin` shims, renamed aliases) and false for plain module imports, so the CLI never silently no-ops under a renamed bin and never dispatches on import [`src/cli.ts`]
      - external: `realpathSync`
    - `handleUndispatchedEntry(argv.slice(2))`: else-branch guard evaluated when the `isEntryMainModule()` entry gate does not match; for the registered stdio server-start argv shape (`start`/`run` plus `--stdio`) it emits the REQ-094 build-remediation JSON diagnostic on stderr (skipped dispatch, requested entry path, running module path, remediation commands) and returns exit code 1; any other argv shape keeps the legacy silent exit-0 no-op (plain imports, unrelated tooling) [`src/cli.ts`]
      - `describeUndispatchedServerStart(argv)`: pure server-start argv-shape detector returning the build-remediation guidance text (`npm run build` / `npm install -g mcp-google-api@latest`) for the skipped-dispatch case [`src/cli.ts`]
  - `parseManagementCommand(hideBin(process.argv))`: pre-yargs dispatch of the exact management-command argv shapes (single-token flags, or `--upgrade` combined with the `--develop` option, its equivalent `--dev` alias, and the `--force` auxiliary option in any order, each option at most once, REQ-170, REQ-187); a match runs TRACE-L and skips yargs entirely, otherwise [`src/utils/upgradeManager.ts`]
  - `runConfigCommandIfMatched(hideBin(process.argv))`: pre-yargs dispatch of the configuration interface shapes (`--print [Path]`, `--info [Path]`, `--print-raw`, `--get Path`, `--set Path Value`, `--unset Path`) matched by `parseConfigCommand(...)` on the first argument plus its exact argument count; a match runs TRACE-M and skips yargs entirely, otherwise [`src/cli.ts`, `src/utils/configCli.ts`]
  - `cli = yargs(...)` builder: `.scriptName("mcp-google-api")`, `.wrap(null)` (cliui character wrapping disabled), `.usage()` opening with `mcp-google-api v<version>` plus the `start|run` usage lines pre-wrapped by `wrapHelpText(...)`, `.epilog()` documenting the management flags `--ver`/`--version`/`--upgrade`/`--uninstall` (REQ-131), the `--upgrade` `--develop`/`--dev` upgrade-channel option (REQ-175) and `--force` option (REQ-191) through `HELP_EPILOG`/`formatHelpEntry(...)`, so every help line breaks only at whitespace boundaries (REQ-224); then `cli.parse()`: dispatches to the command handler selected by argv; the `$0` fallback handler prints the help text via `showHelp("log")` and starts no server
    - external: yargs/hideBin

  TRACE-B: HTTP-server mode (`start`/`run` command, no `--stdio`) [`src/cli.ts`]
  - server command handler `runServerCommand(argv)`: resolves the effective API key exclusively from the persisted settings key and injects it via `ApiKeyManager.setDefaultApiKey(...)` (REQ-142, DES-006); fires the idle-gated automatic update check only when the persisted `autoUpdate` setting is true (REQ-083, DES-024); announces the `MCP Google API server` banners (warning instead of failure when no key resolves, REQ-080; REQ-165); delegates with the flag-or-settings host and port (REQ-008)
    - `checkVersionIdle(...)`: fire-and-forget idle-gated npm update check (`void ... .catch(() => undefined)`; never blocks startup); not invoked at all when the persisted settings `autoUpdate` field is false (REQ-083, DES-024), otherwise skipped without network while the persisted idle deadline is still in the future [`src/utils/upgradeManager.ts`]
      - `loadIdleCache(cachePath, fs)`: tolerant read of `~/.cache/mcp-google-api/check_version_idle-time.json` (missing/malformed -> empty)
      - `probeLatestVersion(deps)`: logging-free registry probe returning `disabled` / `unknown-version` / `error` / `current` / `newer` [`src/utils/autoUpdate.ts`]
        - `isAutoUpdateDisabled(deps.env)`: injected-seam predicate honored only when the caller explicitly supplies a disable map; production call sites pass no environment, so the effective gate is the persisted settings `autoUpdate` field (REQ-083, DES-024) [`src/utils/autoUpdate.ts`]
        - `isNewerVersion(candidate, current)`: dotted-segment numeric comparison [`src/utils/autoUpdate.ts`]
        - external: `fetch` -> `https://registry.npmjs.org/mcp-google-api/latest` with `AbortSignal.timeout(2000)`
      - inline: idle-window selection (3600 s on newer, 86400 s otherwise) and stderr-only colored reporting (`Available Version: <latest> | Installed Version: <current>` plus upgrade command on newer; red error notices; no output when the installed version is current, REQ-124)
      - `persistIdleCache(cachePath, lastSuccess, idleUntil, fs, logger)`: rewrites the four cache fields (epochs + ISO-8601 UTC); write failures logged to stderr only
    - `startServer(port, apiKey, host, httpOptions?)`: explicit listen port, bind host, and optional Cloudflare/stateless HTTP options (`--stateless`, `--cf-access-team-domain`, `--cf-access-aud`, `--allowed-origins`, `--allowed-hosts`) validated before startup via `validateCloudflareAccessConfig`, `parseAllowedOrigins`, `parseAllowedHosts` (REQ-008, DES-015, REQ-267..REQ-269); injects `ApiKeyManager.setDefaultApiKey(apiKey)` (DES-006); validates the port (integer 1-65535; invalid marks the instance failed with remediation guidance, REQ-009); boots the instance; on success calls `installShutdownHandlers(servers)`; returns `{ started, failed, servers }` and exits 1 when `started === 0`
      - `validateCloudflareAccessConfig(teamDomain?, audience?)` / `normalizeCloudflareTeamDomain(raw)` / `parseAllowedOrigins(raw)` / `parseAllowedHosts(raw)`: strict validation and normalization rejecting unpaired Access flags and wildcard `*` [`src/utils/cloudflareAccess.ts`]
      - `installShutdownHandlers(servers)`: registers SIGINT/SIGTERM wrappers; one-shot orderly stop then exit 0 [`src/cli.ts`]
        - `createShutdownHandler(servers, exitHook?)`: awaits soft-shutdown of every server (tolerant), then exit hook; repeated signals are no-ops
          - `stopHttpServer(options?)`: clears the idle-session reaper timer, marks shutting down (new requests get HTTP 503 + `Connection: close`), stops accepting TCP connections (`server.close`), closes idle connections (`closeIdleConnections`), drains active in-flight HTTP requests up to a bounded timeout (`waitForRequestDrain`), closes every MCP session transport, invokes `closePlacesClientPool()` to close pooled Places API (New) gRPC channels, and force-closes remaining connections (`closeAllConnections`); idempotent [`src/core/BaseMcpServer.ts`, `src/services/NewPlacesService.ts`]
      - `filterTools(tools)`: applies the persisted `enabledTools` settings allowlist; logs active count or zero-match error [`src/config.ts`]
        - `loadCliSettings()`: normalized settings read supplying the default allowlist raw value [`src/utils/cliSettings.ts`]
        - `resolveEnabledToolNames(allToolNames, raw)`: unset/`*` -> full set; >=1 match -> subset; 0 matches -> full set + fallback flag [`src/utils/configResolver.ts`]
          - `Logger.debug/info/log/warn/error(...)`: level-filtered, secret-masked (registered secrets, Bearer tokens, compact JWTs, Google AIza keys) stderr diagnostics with `JOURNAL_STREAM` syslog prefixes (`<7>`..`<3>`) or UTC ISO-8601 timestamps [`src/utils/logger.ts`, `src/index.ts`]
      - `new BaseMcpServer(name, tools, version?, metadata?)`: resolves canonical application metadata (`mcp-google-api` / `Google API MCP Server`, inline PNG icons, concise instructions) via `resolveApplicationMetadata(...)`, resolves package version via `resolvePackageVersion()` (`../package.json` or `../../package.json`, fallback `"0.0.0"`), and builds root MCP server [`src/core/BaseMcpServer.ts`, `src/utils/mcpManifest.ts`]
        - `resolvePackageVersion()`: resolves `package.json` `version` across bundled (`dist/cli.js`) and TypeScript source (`src/core/BaseMcpServer.ts`) layouts [`src/core/BaseMcpServer.ts`]
        - `resolveApplicationMetadata(nameOverride?, overrides?)`: merges optional metadata overrides with canonical `APP_NAME`/`APP_TITLE`/`APP_DESCRIPTION`/`APP_WEBSITE_URL`/`DEFAULT_MCP_INSTRUCTIONS`/`MCP_INLINE_ICONS` defaults [`src/utils/mcpManifest.ts`, `src/assets/iconAssets.ts`]
        - `createMcpServer()`: constructs `McpServer` using `buildServerInfo(version, metadata)` (`name`, `title`, `description`, `version`, `websiteUrl`, inline `48x48`/`128x128` PNG `icons`), `instructions`, and `{ logging: {}, tools: {} }` capabilities, then registers every `ToolConfig` (description, zod inputSchema, annotations, ACTION closure) [`src/core/BaseMcpServer.ts`, `src/utils/mcpManifest.ts`]
          - `buildServerInfo(version, metadata?)`: builds MCP SDK `Implementation` payload with inline `data:image/png;base64,...` icons [`src/utils/mcpManifest.ts`, `src/assets/iconAssets.ts`]
      - `startHttpServer(port, host, options?)`: builds Express app with `x-powered-by` disabled and `trust proxy` set to `"loopback"`; registers open `GET /health` (`Cache-Control: no-store`, 200 `{"status":"ok"}` or 503 `{"status":"shutting_down"}` + `Connection: close` during soft-shutdown), soft-shutdown admission gate, public MCP discovery and embedded binary icon endpoints ahead of `/mcp` auth/Origin/Host middleware (`GET /.well-known/mcp/server-card.json` and `GET /.well-known/mcp.json` via `buildServerCard`, `GET /manifest.webmanifest` via `buildWebAppManifest`, `GET /favicon.ico`, `GET /apple-touch-icon.png`, and `GET /icons/:filename` via `getIconAsset`, with 404 JSON `no-store` for unknown `/icons/*`; DES-039, REQ-282..REQ-287), redacted `/mcp` request summary logger (`CF-Ray`, client IP, Access email, status, session ID, duration; REQ-266), optional `/mcp` Host/Origin allowlist and strict matched-origin CORS + `OPTIONS /mcp` `204` without `*` (REQ-268), optional origin-side `CloudflareAccessVerifier` middleware on `/mcp` returning 401 JSON (`WWW-Authenticate: Bearer`, `no-store`; DES-035, REQ-267), `express.json({ limit: "4mb" })` + `classifyBodyParserError(...)` JSON parse error middleware (400 `-32700` / 413 `-32000`), `/mcp` POST/GET/DELETE handlers (stateful with 30m idle TTL reaper + 1000 max-session 503 cap, or `--stateless` per-request isolated `McpServer` and transport; DES-036, REQ-263, REQ-264, REQ-269), `ALL /mcp` 405 (`Allow: GET, POST, DELETE` by default), catch-all 404 JSON (`Cache-Control: no-store`), and fallback 500 JSON error middleware; configures `httpServer.keepAliveTimeout` (`95000` ms), `headersTimeout` (`96000` ms), `requestTimeout` (`30000` ms), socket inactivity timeout (`0`), and explicit `StreamableHTTPServerTransport` `keepAliveMs` (`15000` ms; REQ-260, REQ-265); starts unref'd `evictExpiredSessions()` interval reaper in stateful mode; resolves only after listener accepts (default host `127.0.0.1`) [`src/core/BaseMcpServer.ts`]
        - `buildServerCard(options)`: generates SEP-1649/SEP-2127 Server Card JSON with sanitized `Host` URL derivation (or relative fallback), SDK protocol versions, `streamable-http` `/mcp` transport/remotes, HTTP icon URLs, and advisory Cloudflare Access authentication state [`src/utils/mcpManifest.ts`, `src/assets/iconAssets.ts`]
          - `sanitizeHostHeader(rawHost)` / `sanitizeProtocol(rawProtocol)` / `resolveDiscoveryUrl(baseOrigin, path)`: validates RFC 1123/IPv4/IPv6 `Host[:port]` and returns absolute or relative discovery URLs [`src/utils/mcpManifest.ts`]
        - `buildWebAppManifest(metadata?)`: generates W3C Web App Manifest JSON with PNG and WebP `/icons/...` entries [`src/utils/mcpManifest.ts`, `src/assets/iconAssets.ts`]
        - `getIconAsset(filename)`: memoized lookup returning cached binary `Buffer` and MIME metadata from `ICON_ASSET_REGISTRY` for the 13 embedded runtime icons [`src/assets/iconAssets.ts`]
        - `CloudflareAccessVerifier.verify(token)`: validates `Cf-Access-Jwt-Assertion` compact structure, `RS256`/`ES256`, `iss`, `aud`, `exp`, `nbf`, and `node:crypto` signature against cached JWKS from `https://<team-domain>/cdn-cgi/access/certs` with single cache-busting refresh on unseen `kid` [`src/utils/cloudflareAccess.ts`]
          - `extractCloudflareAccessJwt(headers)` / `verifySignatureWithKey(...)` [`src/utils/cloudflareAccess.ts`]
          - external: `fetch` -> `https://<team-domain>/cdn-cgi/access/certs`, `node:crypto` (`createPublicKey`, `verify`)
        - `POST /mcp` handler closure (try/catch -> 500 `-32603` when headers unsent): stateless per-request isolated `McpServer`/`StreamableHTTPServerTransport` (`sessionIdGenerator: undefined`) or stateful session + key routing with idle TTL check and max-session cap [`src/core/BaseMcpServer.ts`]
          - `readSessionIdHeader(req)` / `readTrimmedHeader(req, name)` / `sanitizeLogField(value)` / `evictExpiredSessions()` [`src/core/BaseMcpServer.ts`]
          - `ApiKeyManager.getInstance()`: lazily builds the singleton (no environment input; the default key is injected by the server-start path) [`src/utils/apiKeyManager.ts`]
          - `ApiKeyManager.getHeaderApiKey(req)`: extracts explicit trimmed `X-Google-Maps-API-Key` header only, ignoring `Authorization` headers [`src/utils/apiKeyManager.ts`]
          - `ApiKeyManager.getApiKey(req, sessionApiKey)`: `X-Google-Maps-API-Key` header -> session key -> live default key (ignores `Authorization`) [`src/utils/apiKeyManager.ts`]
          - stateless branch (`--stateless`): constructs isolated `McpServer` + `StreamableHTTPServerTransport({ sessionIdGenerator: undefined, keepAliveMs })`, handles request under `runWithContext({ apiKey, sessionId: undefined })`, closes both on response completion/close
          - session-reuse branch: evicts expired sessions (`404` `-32001`), updates `lastActivityAt`, updates `context.apiKey` only when an explicit `X-Google-Maps-API-Key` header is present; unknown/expired `mcp-session-id` replies HTTP 404, JSON-RPC `-32001` ("Session not found")
          - initialize branch (no session id + initialize body): reaps expired sessions, rejects with HTTP 503 `-32000` when active + pending sessions hit `maxSessions` (default 1000), otherwise creates `McpServer` + `StreamableHTTPServerTransport({ sessionIdGenerator, keepAliveMs })`, connects, stores `SessionContext` with `lastActivityAt`, deletes on `onclose`
          - invalid branch (no session id + non-initialize body): replies HTTP 400, JSON-RPC error code -32000
          - `runWithContext(context, fn)`: opens AsyncLocalStorage scope `{ apiKey, sessionId }` around `transport.handleRequest` [`src/utils/requestContext.ts`]
        - `handleSessionRequest` closure (GET + DELETE, try/catch -> 500 `-32603` when headers unsent): returns 405 (`Allow: POST`) in stateless mode; otherwise `readSessionIdHeader(req)` -> 400 `-32000` when missing, 404 `-32001` ("Session not found") when unknown/expired; refreshes `lastActivityAt` and explicit `X-Google-Maps-API-Key`; `runWithContext(...)` -> `transport.handleRequest` [`src/core/BaseMcpServer.ts`]
          - `ApiKeyManager.getInstance()` / `ApiKeyManager.getHeaderApiKey(...)` / `ApiKeyManager.getApiKey(...)` [`src/utils/apiKeyManager.ts`]
          - `runWithContext(...)` [`src/utils/requestContext.ts`]
      - external: `express()`, `app.listen`, `isInitializeRequest`, `StreamableHTTPServerTransport`, `randomUUID`, `Promise.allSettled`

  TRACE-C: stdio-server mode (`start`/`run` command, `--stdio`) [`src/cli.ts`]
  - server command handler `runServerCommand(argv)`: resolves the effective API key exclusively from the persisted settings key and injects it via `ApiKeyManager.setDefaultApiKey(...)` (REQ-142, DES-006); fires the idle-gated automatic update check only when the persisted `autoUpdate` setting is true (same `checkVersionIdle` node as TRACE-B); exits 1 with a stderr JSON error naming the `api-key` command before creating any server when no key resolves (REQ-143)
    - `isUnsetApiKey(value)` / `loadConfiguredApiKey()`: placeholder-aware unset classification and configuration-file key read [`src/utils/cliSettings.ts`]
    - `filterTools(serverConfigs[0].tools)`: allowlist [`src/config.ts`]
    - `new BaseMcpServer(name, tools)` → `createMcpServer()` (as TRACE-B) [`src/core/BaseMcpServer.ts`]
    - `startStdio()`: creates `StdioServerTransport` and connects it; runs directly from the built `dist` artifact (`bin` entry `bin/mcp-google-api.mjs` forwarding every argument to `dist/cli.js` with no implicit builds, PRJ-020, and JSON build-remediation guidance when the artifact is missing, PRJ-021; artifact-missing remediation lives in the launcher scripts and the installed-bin launcher, not `src/`)
      - `connect(transport)`: SDK connect + stdout guard (drops non-`{` stdout writes to protect JSON-RPC framing) [`src/core/BaseMcpServer.ts`]
    - external: `StdioServerTransport`; SDK reads stdin JSON-RPC frames and invokes registered ACTION closures (TRACE-F)

  TRACE-D: exec CLI mode [`src/cli.ts`]
  - `exec` handler: API-key guard (stderr JSON + exit 1); parses JSON params; delegates
    - `runExecCommand(toolName, params, apiKey, runner?, streams?)`: runs tool; classifies result; routes JSON to streams; returns exit code
      - `execTool(toolName, params, apiKey)`: default runner; instantiates facade; switch-dispatches tool aliases to one facade method; throws on unknown tool
        - `new PlacesSearcher(apiKey)`: builds four API clients (TRACE-E) [`src/services/PlacesSearcher.ts`]
        - facade call per tool name (see Tool→Facade Dispatch Map; shared subtrees below)
      - `isExecFailureResponse(result)`: true when result is `{ success: false }`
      - `getExecFailureMessage(toolName, result)`: normalizes failure error text

  TRACE-E: facade construction (shared) [`src/services/PlacesSearcher.ts`]
  - `new PlacesSearcher(apiKey)`:
    - `new GoogleMapsTools(apiKey)`: legacy Maps client; throws "Google Maps API Key is required" when key empty [`src/services/toolclass.ts`]
    - `new NewPlacesService(apiKey)`: Places API (New) client acquiring an API-key-scoped `PlacesClient` from the module-level bounded LRU pool (`acquirePlacesClient`, max size 32, closing evicted gRPC channels); same empty-key throw before touching the pool [`src/services/NewPlacesService.ts`]
    - `new RoutesService(apiKey)`: Routes REST client; same empty-key throw [`src/services/RoutesService.ts`]
    - `new MapsPlatformService(apiKey)`: Address Validation and Area Insights REST client; same empty-key throw [`src/services/MapsPlatformService.ts`]

  TRACE-F: tool ACTION dispatch (both transports) [`src/tools/maps/<tool>.ts`]
  - `ACTION(params)`: per-tool handler registered on the MCP server; uniform contract
    - `getCurrentApiKey()`: reads AsyncLocalStorage store; falls back to the `ApiKeyManager` startup default key configured from the persisted settings (DES-006) [`src/utils/requestContext.ts`]
    - `new PlacesSearcher(apiKey)`: TRACE-E
    - facade method per dispatch map (shared subtrees below)
    - result shaping: `{ success: false }` → `{ content: [text error], isError: true }`; success → `{ content: [text JSON], isError: false }`; thrown error → catch → `isError: true`
    - external: `JSON.stringify`

  Tool→Facade Dispatch Map (21 tools; ACTION files all under `src/tools/maps/`):
  | Tool NAME | Facade method | Backing service path |
  |---|---|---|
  | `maps_geocode` | `PlacesSearcher.geocode` | `GoogleMapsTools.geocode` |
  | `maps_reverse_geocode` | `PlacesSearcher.reverseGeocode` | `GoogleMapsTools.reverseGeocode` |
  | `maps_search_nearby` | `PlacesSearcher.searchNearby` | `GoogleMapsTools.getLocation` + `NewPlacesService.searchNearby` |
  | `maps_search_places` | `PlacesSearcher.searchText` | `NewPlacesService.searchTextFull` |
  | `maps_place_details` | `PlacesSearcher.getPlaceDetails` | `NewPlacesService.getPlaceDetails` + `NewPlacesService.getPhotoUri` |
  | `maps_directions` | `PlacesSearcher.getDirections` | `RoutesService.computeRoutes` |
  | `maps_distance_matrix` | `PlacesSearcher.calculateDistanceMatrix` | `RoutesService.computeRouteMatrix` |
  | `maps_elevation` | `PlacesSearcher.getElevation` | `GoogleMapsTools.getElevation` |
  | `maps_timezone` | `PlacesSearcher.getTimezone` | `GoogleMapsTools.getTimezone` |
  | `maps_weather` | `PlacesSearcher.getWeather` | `GoogleMapsTools.getWeather` |
  | `maps_air_quality` | `PlacesSearcher.getAirQuality` | `GoogleMapsTools.getAirQuality` |
  | `maps_static_map` | `PlacesSearcher.getStaticMap` | `GoogleMapsTools.getStaticMap` |
  | `maps_batch_geocode` | `mapWithConcurrency` (limit 5) → `PlacesSearcher.geocode` ×N | `GoogleMapsTools.geocode` ×N |
  | `maps_search_along_route` | `PlacesSearcher.searchAlongRoute` | `GoogleMapsTools.searchAlongRoute` (→ `RoutesService.computeRoutes` + Places Text Search fetch) |
  | `maps_explore_area` | `PlacesSearcher.exploreArea` | `resolveLocation` + `searchNearby` + `getPlaceDetails` |
  | `maps_plan_route` | `PlacesSearcher.planRoute` | `resolveLocation` + `RoutesService.computeRoutes` |
  | `maps_compare_places` | `PlacesSearcher.comparePlaces` | `searchText` + `getPlaceDetails` + `calculateDistanceMatrix` |
  | `maps_local_rank_tracker` | `PlacesSearcher.localRankTracker` | `getPlaceDetails` + `NewPlacesService.searchText` via `scanKeywordGrid` |
  | `maps_autocomplete` | `PlacesSearcher.autocomplete` | `NewPlacesService.autocomplete` |
  | `maps_validate_address` | `PlacesSearcher.validateAddress` | `MapsPlatformService.validateAddress` |
  | `maps_area_insights` | `PlacesSearcher.computeAreaInsights` | `MapsPlatformService.computeAreaInsights` |

  Note: CLI `exec` accepts exactly the canonical `maps_`-prefixed tool names (PRJ-001) via the `EXEC_TOOLS` switch in `src/cli.ts`, resolving each to its facade method.

  Shared facade subtrees (leaves = external boundaries):
  - `PlacesSearcher.geocode(address)`: wrap legacy geocode [`src/services/PlacesSearcher.ts`]
    - `GoogleMapsTools.geocode(address)`: normalize first geocode result [`src/services/toolclass.ts`]
      - `geocodeAddress(address)`: query + first-result extraction; throws on zero results
        - `retryAsync(...)`: bounded exponential backoff retry on transient HTTP/network errors (`timeout` 10s, `raxConfig.retry = 0`) [`src/utils/httpResilience.ts`]
        - external: `@googlemaps/google-maps-services-js` `Client.geocode`
        - `extractErrorMessage(error)`: HTTP/Google status → actionable message [`src/services/toolclass.ts`]
  - `PlacesSearcher.reverseGeocode(lat, lng)`: wrap legacy reverse geocode [`src/services/PlacesSearcher.ts`]
    - `GoogleMapsTools.reverseGeocode(lat, lng)`: first-result address/components; throws on zero results [`src/services/toolclass.ts`]
      - `retryAsync(...)`: bounded exponential backoff retry (`timeout` 10s, `raxConfig.retry = 0`) [`src/utils/httpResilience.ts`]
      - external: `Client.reverseGeocode`; `extractErrorMessage(error)` on failure
  - `PlacesSearcher.searchNearby(params)`: resolve center + Places nearby + client-side filters [`src/services/PlacesSearcher.ts`]
    - `GoogleMapsTools.getLocation(center)`: coordinates passthrough or geocode [`src/services/toolclass.ts`]
      - `parseCoordinates(coordString)`: split/parse two floats; throws on malformed input
      - `geocodeAddress(value)`: as above (external `Client.geocode`; `extractErrorMessage`)
    - `NewPlacesService.searchNearby(params)`: circle-restricted nearby query, ≤20 results, optional `languageCode` (default `"en"`), `regionCode`, `rankPreference` (`POPULARITY`/`DISTANCE`) [`src/services/NewPlacesService.ts`]
      - external: `@googlemaps/places` `PlacesClient.searchNearby`
      - `transformSearchResult(place)`: snake_case result normalization; `extractLegacyPlaceId(place)`
        - `extractLegacyPlaceId(place)`: parse `places/{id}` resource name, fallback `id`
      - `extractErrorMessage(error)`: gRPC 7/403 → enable-API message; 8/429 → quota message
    - inline: `openNow` / `minRating` filtering and output mapping
  - `PlacesSearcher.searchText(params)`: text search with full filter surface and REST pagination [`src/services/PlacesSearcher.ts`]
    - `NewPlacesService.searchTextFull(params)`: validates mutual exclusion between `locationBias` and rectangular `locationRestriction`, builds REST payload with clamped `pageSize` (1-20, default 10), `pageToken`, `languageCode` (default `"en"`), `regionCode`, `rankPreference`, and server-side filters [`src/services/NewPlacesService.ts`]
      - `fetchWithRetry(...)`: per-attempt timeout (10s) and bounded backoff retry [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://places.googleapis.com/v1/places:searchText` with `X-Goog-Api-Key` and `searchTextFieldMask`
      - `throwRestError(response)` + `extractErrorMessage(error)`: HTTP 403/429 DES-011 mapping
      - `transformSearchResult(place)` per result (as above)
    - inline: output mapping incl. `nextPageToken`, `fieldMask`, optional `raw_response`
  - `PlacesSearcher.autocomplete(params)`: Places Autocomplete (New) suggestions [`src/services/PlacesSearcher.ts`]
    - `NewPlacesService.autocomplete(params)`: enforces mutual exclusion between `locationBias` and `locationRestriction`, serializes area filter via `serializeAutocompleteArea(...)`, sends `autocompleteFieldMask`, normalizes place and query suggestions [`src/services/NewPlacesService.ts`]
      - `fetchWithRetry(...)`: per-attempt timeout (10s) and bounded backoff retry [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://places.googleapis.com/v1/places:autocomplete` with `X-Goog-Api-Key` and `autocompleteFieldMask`
      - `throwRestError(response)` + `extractErrorMessage(error)`: HTTP 403/429 DES-011 mapping
  - `PlacesSearcher.validateAddress(params)`: postal address validation and standardization [`src/services/PlacesSearcher.ts`]
    - `MapsPlatformService.validateAddress(params)`: builds postal address payload with optional regional hints and `enableUspsCass`, normalizes verdict, standardized address, geocode, metadata, and optional `uspsData` [`src/services/MapsPlatformService.ts`]
      - `fetchWithRetry(...)`: per-attempt timeout (10s) and bounded backoff retry [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://addressvalidation.googleapis.com/v1:validateAddress` with `X-Goog-Api-Key`
      - `throwApiError(response, "Address Validation API")`: HTTP 403/429 DES-011 mapping
  - `PlacesSearcher.computeAreaInsights(params)`: aggregate place counts and place IDs in a circle or polygon [`src/services/PlacesSearcher.ts`]
    - `MapsPlatformService.computeAreaInsights(params)`: enforces exclusive `circle` or `polygon` location filter, auto-closes open polygon rings via `ensureClosedPolygonRing(...)` into `locationFilter.customArea.polygon.coordinates`, forwards type/status/price/rating filters, normalizes numeric `count` and `place_insights` [`src/services/MapsPlatformService.ts`]
      - `fetchWithRetry(...)`: per-attempt timeout (10s) and bounded backoff retry [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://areainsights.googleapis.com/v1:computeInsights` with `X-Goog-Api-Key`
      - `throwApiError(response, "Places Aggregate API")`: HTTP 403/429 DES-011 mapping
  - `PlacesSearcher.getPlaceDetails(placeId, maxPhotos, includeRaw, options?)`: details + optional photo URIs and localization [`src/services/PlacesSearcher.ts`]
    - `NewPlacesService.getPlaceDetails(placeId, includeRaw, options?)`: masked getPlace with optional `languageCode` (default `"en"`) and `regionCode` + full transform [`src/services/NewPlacesService.ts`]
      - external: `PlacesClient.getPlace`
      - `transformPlaceResponse(place)`: builds parking/accessibility/dining/serves/atmosphere maps, hours, reviews, photos
        - `extractLegacyPlaceId(place)`
        - `isCurrentlyOpen(openingHours, utcOffsetMinutes, currentOpeningHours)`: open-now flags → period arithmetic fallback
          - `getLocalTimeComponents(utcOffsetMinutes)`: UTC-shifted or machine-local day/minute components
          - `toDayNumber(value)` / `toMinutes(time)`: day-name/number and time → minutes normalization
        - `formatOpeningHours(openingHours)`: weekday description passthrough
      - `extractErrorMessage(error)` on failure
    - per photo when `maxPhotos > 0`: `mapWithConcurrency(..., 5, ...)` → `NewPlacesService.getPhotoUri(photoName)`: photo media URI (maxWidthPx 800); failed photos skipped silently, order preserved [`src/utils/concurrency.ts`, `src/services/NewPlacesService.ts`]
      - external: `PlacesClient.getPhotoMedia`; `extractErrorMessage` on failure
  - `PlacesSearcher.getDirections(...)`: directions via Routes API [`src/services/PlacesSearcher.ts`]
    - `RoutesService.computeRoutes(params)`: waypoint build, driving-only modifiers (`avoidTolls`, `avoidHighways`, `avoidFerries`), optional `computeAlternativeRoutes`, transit-only `transitPreferences`, optional `includeTolls` (`extraComputations: ["TOLLS"]` + `COMPUTE_ROUTES_TOLLS_FIELD_MASK`), single POST via `fetchWithRetry`, totals [`src/services/RoutesService.ts`]
      - `toWaypoint(location)`: string coordinate / address / structured waypoint normalization
      - `buildRouteModifiers(params, travelMode)`: avoid flags (`avoidTolls`/`avoidHighways`/`avoidFerries`), DRIVE-only validation
      - `fetchWithRetry(...)`: per-attempt timeout (10s) and bounded backoff retry on transient HTTP/network failures [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://routes.googleapis.com/directions/v2:computeRoutes`
      - `parseDuration(duration)`: `"1234s"` → seconds
      - `formatDistance(meters)` / `formatDuration(seconds)`: human-readable totals
      - `describeWaypoint(waypoint)`: waypoint labeling for no-route errors (transit regional message path)
  - `PlacesSearcher.calculateDistanceMatrix(...)`: matrix via Routes API [`src/services/PlacesSearcher.ts`]
    - `RoutesService.computeRouteMatrix(params)`: flat element array → 2D distances/durations matrices [`src/services/RoutesService.ts`]
      - `toWaypoint(...)` per origin/destination; `buildRouteModifiers(...)`
      - `fetchWithRetry(...)`: per-attempt timeout (10s) and bounded backoff retry [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix`
      - `parseDuration` / `formatDistance` / `formatDuration` per element; `ROUTE_NOT_FOUND` cells left null; transit warning/throw paths
  - `PlacesSearcher.getTimezone(lat, lng, ts?)`: wrap legacy timezone [`src/services/PlacesSearcher.ts`]
    - `GoogleMapsTools.getTimezone(lat, lng, ts?)`: epoch seconds (default now) + local-time composition [`src/services/toolclass.ts`]
      - `retryAsync(...)`: bounded exponential backoff retry (`timeout` 10s, `raxConfig.retry = 0`) [`src/utils/httpResilience.ts`]
      - external: `Client.timezone`; non-OK status → throw
  - `PlacesSearcher.getWeather(lat, lng, type, days?, hours?)`: wrap weather REST [`src/services/PlacesSearcher.ts`]
    - `GoogleMapsTools.getWeather(...)`: current/forecast URL selection with day/hour clamps; API key sent via `X-Goog-Api-Key` header [`src/services/toolclass.ts`]
      - `fetchWithRetry(...)`: per-attempt timeout (10s) and bounded backoff retry [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://weather.googleapis.com/v1/...`; unsupported-location message path
  - `PlacesSearcher.getAirQuality(lat, lng, health?, pollutants?)`: wrap air quality REST [`src/services/PlacesSearcher.ts`]
    - `GoogleMapsTools.getAirQuality(...)`: extraComputations assembly + primary/secondary index extraction; API key sent via `X-Goog-Api-Key` header [`src/services/toolclass.ts`]
      - `fetchWithRetry(...)`: per-attempt timeout (10s) and bounded backoff retry [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://airquality.googleapis.com/v1/currentConditions:lookup`
  - `PlacesSearcher.getStaticMap(params)`: wrap Static Maps REST [`src/services/PlacesSearcher.ts`]
    - `GoogleMapsTools.getStaticMap(params)`: query assembly (retains `key=` query parameter), 16384-char URL guard, base64 encode [`src/services/toolclass.ts`]
      - `fetchWithRetry(...)`: per-attempt timeout (10s), bounded backoff retry, query-stripped retry diagnostics [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://maps.googleapis.com/maps/api/staticmap`; `Buffer` base64
  - `PlacesSearcher.searchAlongRoute(params)`: route polyline + corridor text search [`src/services/PlacesSearcher.ts`]
    - `GoogleMapsTools.searchAlongRoute(params)`: two-step composite [`src/services/toolclass.ts`]
      - `new RoutesService(apiKey)` + `RoutesService.computeRoutes(...)` (as above) → encoded polyline
      - `fetchWithRetry(...)`: per-attempt timeout (10s) and bounded backoff retry [`src/utils/httpResilience.ts`]
      - external: `fetch` → `https://places.googleapis.com/v1/places:searchText` with `searchAlongRouteParameters`
  - `PlacesSearcher.getElevation(locations)`: wrap legacy elevation [`src/services/PlacesSearcher.ts`]
    - `GoogleMapsTools.getElevation(locations)`: per-point elevation with input-order echo [`src/services/toolclass.ts`]
      - `retryAsync(...)`: bounded exponential backoff retry (`timeout` 10s, `raxConfig.retry = 0`) [`src/utils/httpResilience.ts`]
      - external: `Client.elevation`; non-OK status → throw
  - `PlacesSearcher.resolveLocation(input)`: single-shot location resolution for composites [`src/services/PlacesSearcher.ts`]
    - `parseCoordinateInput(input)`: coordinate regex + lat ±90 / lng ±180 range validation
    - `PlacesSearcher.geocode(input)` (as above; display address; failure tolerated on coordinate path)
    - `PlacesSearcher.searchText({ query })` (as above; fallback when geocoding yields nothing)
    - throws combined geocode+text-search error when both fail
  - `PlacesSearcher.exploreArea(params)`: categorized area overview [`src/services/PlacesSearcher.ts`]
    - `resolveLocation(...)` (as above)
    - per type (strictly sequential): `PlacesSearcher.searchNearby(...)` (as above)
    - per top place with `place_id`: `mapWithConcurrency(..., 5, ...)` → `PlacesSearcher.getPlaceDetails(...)` (as above) [`src/utils/concurrency.ts`]
  - `PlacesSearcher.planRoute(params)`: multi-stop optimized itinerary [`src/services/PlacesSearcher.ts`]
    - synchronous coordinate pre-validation (`COORDINATE_STRING_PATTERN` + `parseCoordinateInput`) before concurrent resolution
    - `mapWithConcurrency(stops, 5, ...)` → `resolveLocation(...)` per stop (as above) [`src/utils/concurrency.ts`]
    - `toRouteWaypoint(loc)`: placeId-preferred waypoint conversion
    - `RoutesService.computeRoutes(...)` (as above; intermediates + optimization flags)
    - `parseDuration` / `formatDistance` / `formatDuration` (imported from `src/services/RoutesService.ts`) for legs and totals
  - `PlacesSearcher.comparePlaces(params)`: search + details + optional drive distances [`src/services/PlacesSearcher.ts`]
    - `PlacesSearcher.searchText(...)` (as above)
    - `mapWithConcurrency(places, 5, ...)` → `PlacesSearcher.getPlaceDetails(...)` per place preserving index alignment (as above) [`src/utils/concurrency.ts`]
    - `PlacesSearcher.calculateDistanceMatrix(...)` when `userLocation` present (as above)
  - `PlacesSearcher.localRankTracker(params)`: grid rank tracking [`src/services/PlacesSearcher.ts`]
    - `PlacesSearcher.getPlaceDetails(placeId)`: target display name (failure tolerated)
    - `scanKeywordGrid(keyword, placeId, gridPoints, spacing)`: grid search + metrics [`src/services/PlacesSearcher.ts`]
      - `mapWithConcurrency(gridPoints, 5, searchOne)` → `NewPlacesService.searchText(params)` per grid point preserving grid order [`src/utils/concurrency.ts`]
        - `NewPlacesService.searchTextFull(...)` (as above)
      - inline: ARP / ATRP / SoLV / `found_in` metric computation

  TRACE-G: doctor CLI mode [`src/cli.ts`]
  - `doctor` handler: reads installed package version from `package.json`; resolves the effective key from the optional `--apikey` flag over the persisted settings key; parses `--probes` before dispatch (invalid input -> JSON stderr error, exit 1)
    - external: `readFileSync`; fallback version `"0.0.0"`
    - `runDoctor(packageVersion, apiKey, live, runner?, options?)`: local checks (node >= `NODE_ENGINE_FLOOR` 24 per `engines`, non-zero version, key presence, settings-derived config diagnostics, tool/API profile); live branch probes three APIs sequentially by default or the selected `--probes` subset; assembles `DoctorReport`
      - `resolveRuntimeConfig(loadCliSettings())`: typed config snapshot from the persisted settings with per-field sources (flag/settings) [`src/utils/configResolver.ts`, `src/utils/cliSettings.ts`]
      - `describeRuntimeConfig(config)` / `formatConfigDiagnostics(diagnostics)`: masked effective-configuration line (raw secret never printed) [`src/utils/configResolver.ts`]
        - `maskSecret(value)`: prefix/suffix masking helper
      - `resolveEnabledToolNames(allToolNames, raw)`: effective tool set + zero-match fallback flag [`src/utils/configResolver.ts`]
      - `describeToolsProfile(names)`: per-tool Google API union incl. composite tool dependencies [`src/utils/toolProfiles.ts`]
      - `parseDoctorProbes(raw)`: alias-mapped, deduped subset of `DOCTOR_PROBES` (undefined -> all three)
      - `execTool(check.tool, check.params, apiKey)`: probe runner (default) → facade subtrees as TRACE-D
      - external: `process.versions.node` read; stdout JSON write; `process.exitCode`

  TRACE-H: batch-geocode CLI mode [`src/cli.ts`]
  - `batch-geocode` handler: API-key guard (`console.error` + `process.exit(1)`); reads address lines; runs bounded-concurrency pipeline; emits summary; exits 1 on any failure
    - external: `createInterface` stdin reading (`--input -`) or `existsSync`/`readFileSync` file reading; empty input → exit 1
    - `new PlacesSearcher(apiKey)`: TRACE-E
    - `mapWithConcurrency(lines, concurrency, ...)`: bounded-concurrency worker pool, limit clamped 1–50 (default 20), preserving input ordering and stderr progress gated on `--output` [`src/utils/concurrency.ts`]
      - mapper closure → `PlacesSearcher.geocode(address)` (as above) per line
    - external: `writeFileSync` (`--output`) or `console.log` stdout summary; `process.exit(failed > 0 ? 1 : 0)`

  TRACE-J: snippet CLI mode [`src/cli.ts`]
  - `snippet` handler: prints generic MCP-client registration snippets; writes no file
    - `runSnippetCommand(options, streams?)`: renders snippet, writes JSON to stdout and `[snippet]` notes to stderr; exit 1 on render error
      - `renderClientSnippet(options)`: generic stdio entry (launchers `npx`/`node`/`bin`; `{ command, args }` with no key or environment payload, REQ-093) or Streamable HTTP `{ url }` entry supporting explicit `--url <https://|http://>` remote endpoints via `validateSnippetHttpUrl` while preserving `--host`/`--port` defaults (REQ-270) [`src/utils/clientSnippets.ts`]
      - external: `JSON.stringify`, process streams

  TRACE-K: CLI settings-management modes (`api-key`/`auto-update`/`tools`/`host`/`port`) [`src/cli.ts`]
  - `api-key <key>` handler: validates the key and persists it into user settings
    - `runApiKeyCommand(key, { home?, streams? })`: invalid input -> human-readable stderr error, exit 1, nothing persisted (REQ-137); success path saves the key atomically (REQ-136, DES-023) and prints the human-readable stdout confirmation with the DES-016 masked key (REQ-139) [`src/cli.ts`]
      - `ApiKeyManager.getInstance().isValidApiKeyFormat(key)`: 20-50 `[A-Za-z0-9_-]` format gate [`src/utils/apiKeyManager.ts`]
      - `loadCliSettings(home)` / `saveCliSettings(settings, home)`: read and atomically persist `{ apiKey, autoUpdate, autoUpdateIntervalMinutes, enabledTools, host, port, logLevel }` at `~/.config/mcp-google-api/config.json` [`src/utils/cliSettings.ts`]
        - `resolveCliSettingsPath(home)` / `resolveUserHome(home)`: resolves `<home>/.config/mcp-google-api/config.json` via explicit override -> `HOME` -> `os.homedir()` (DES-021, DES-031) [`src/utils/cliSettings.ts`]
        - external: `readFileSync`/`openSync`/`writeFileSync`/`fsyncSync`/`renameSync` (atomic `.tmp` replace)
  - `auto-update <state>` handler: resolves `enable|disable|1|0` and persists the boolean into the settings `autoUpdate` field
    - `runAutoUpdateCommand(state, { home?, streams? })`: missing or non-accepted value -> human-readable stderr error listing accepted values, exit 1, nothing persisted (REQ-151); success path saves atomically before printing (REQ-148, REQ-149, DES-024) and prints the human-readable confirmation on stdout (REQ-150) [`src/cli.ts`]
      - `loadCliSettings(home)` / `saveCliSettings(settings, home)` [`src/utils/cliSettings.ts`]
  - `tools <list|*>` / `host <host>` / `port <port>` handlers: persist the enabled-tool allowlist, HTTP bind host, and HTTP listen port into the settings file
    - `runToolsCommand(raw, { home?, streams? })`: validates names against the registered 21-tool registry (`*` = full set); persists `enabledTools` atomically with a human-readable confirmation (REQ-167) [`src/cli.ts`]
    - `runHostCommand(raw, { home?, streams? })`: non-empty hostname check; persists `host` atomically with a human-readable confirmation (REQ-168) [`src/cli.ts`]
    - `runPortCommand(raw, { home?, streams? })`: integer 1-65535 check; persists `port` atomically with a human-readable confirmation (REQ-169) [`src/cli.ts`]
      - `loadCliSettings(home)` / `saveCliSettings(settings, home)` [`src/utils/cliSettings.ts`]

  TRACE-L: management CLI modes (`--ver` / `--version` / `--upgrade` / `--uninstall`) [`src/utils/upgradeManager.ts`, dispatched from `src/cli.ts`]
  - pre-yargs intercept: `parseManagementCommand(hideBin(process.argv))` matches exactly one of the four flags or the `--upgrade` shapes combining the `--develop`/`--dev` channel option and the `--force` auxiliary option in any order, each at most once (REQ-170, REQ-187); `runManagementCommand(command, { currentVersion, channel, force })` — the upgrade channel resolved by `parseUpgradeChannel(hideBin(process.argv))` (`"develop"` when `--develop`/`--dev` is present, `"npm"` otherwise) and the forced-reinstall selector resolved by `parseUpgradeForce(hideBin(process.argv))` (true when `--force` is present, REQ-187) — dispatches and maps the returned code to `process.exitCode` (failures of the async wrapper surface as JSON stderr errors with exit 1) [`src/cli.ts`]
    - `--ver` / `--version` -> `runVersionCommand(options, deps?)`: concurrent dual online probe bypassing the idle cache gate, then the three-line stdout report with column-aligned ` : ` separators (REQ-120): `Current Installed : <installed>` (REQ-192), `Latest @ NPMjs    : <npm-latest>` (REQ-162), `Latest @ GitHub   : <github-latest>` (REQ-163); `unknown` placeholder for any undeterminable version, rendered as `Latest @ GitHub   : unknown (<probe message>)` on the GitHub line when the releases probe fails, REQ-181; always returns 0 (REQ-120, REQ-161, REQ-162, REQ-163, REQ-164, REQ-181, REQ-192)
      - `probeLatestManifestVersion(deps)` with `deps.idleCheck`: logging-free npm packument-manifest probe bypassing the idle cache — `GET {registry}/{package}` with the abbreviated-manifest Accept header, latest resolved from `dist-tags.latest` (REQ-179, REQ-180); same injected `AutoUpdateCheckerDeps` surface and outcome discrimination as TRACE-B, with both registry-reached outcomes (`newer`, `current`) carrying the probed `latestVersion` so the report never substitutes the running version (REQ-162) [`src/utils/autoUpdate.ts`]
      - `probeLatestGitHubVersion(deps.githubCheck)`: logging-free GitHub releases probe (`GET https://api.github.com/repos/Ogekuri/mcp-google-api/releases/latest`, `user-agent` header, `tag_name` leading-`v` strip; non-OK responses embed the API error `message` body field via `readGitHubErrorDetail(response)`; `error` outcome renders as `unknown (<message>)` on the `Latest @ GitHub` report line, REQ-181) [`src/utils/autoUpdate.ts`]
      - `resolveProbeLatestVersion(probe)`: `newer` and `current` -> the probed registry latest version (never the running version, REQ-162), every other outcome -> `unknown` [`src/utils/upgradeManager.ts`]
      - `renderVersionReportLine(label, value)`: right-pads the label column to 17 characters and appends ` : <value>`, rendering the three aligned `--ver`/`--version` report lines (REQ-120, REQ-192, REQ-162, REQ-163, REQ-181) [`src/utils/upgradeManager.ts`]
    - `--upgrade` -> `runUpgradeCommand(options, deps?)`: channel-selected package reinstall — with the optional `--force` forced-reinstall flag applied to either channel update child (REQ-187) — followed by the version-transition stdout summary without invoking any CLI-agent installer (REQ-132, REQ-146)
      - develop channel (`options.channel === "develop"`, from `--develop`/`--dev`): probes GitHub releases (`probeLatestGitHubVersion`), runs `runPackageUpdateCommand(buildDevelopUpgradeCommand(tag, version, force), deps)`, and prints `renderUpgradeSummary(currentVersion, githubProbe.version)` (REQ-171..REQ-173, REQ-177, REQ-178, REQ-189, REQ-225, REQ-228)
        - `buildDevelopUpgradeCommand(tag, version, force)` [`src/utils/upgradeManager.ts`]
      - npm channel (default): unconditional package update (`runPackageUpdateCommand`), post-upgrade latest-version probe (`resolveUpdatedVersion`), and `renderUpgradeSummary(currentVersion, updatedVersion)` (REQ-125, REQ-132, REQ-134, REQ-146, REQ-188, REQ-190)
        - `runPackageUpdateCommand(command, deps)`: captured-stdio spawn with ENOENT global-tree purge recovery (`purgeGlobalPackageTree` -> `resolveGlobalPackageDir`) and bounded restore child (REQ-182, REQ-183, REQ-226, REQ-227, REQ-229) [`src/utils/upgradeManager.ts`]
          - `runCapturedPackageManagerCommand(command, deps)` [`src/utils/upgradeManager.ts`]
          - `purgeGlobalPackageTree(deps)` / `resolveGlobalPackageDir(deps)` [`src/utils/upgradeManager.ts`]
      - `resolveUpdatedVersion(options, deps)` / `resolveProbeLatestVersion(probe)` [`src/utils/upgradeManager.ts`]
      - `renderUpgradeSummary(previousVersion, updatedVersion)`: single-line `starting -> updated` summary on stdout (REQ-132, REQ-134) [`src/utils/upgradeManager.ts`]
    - `--uninstall` -> `runUninstallCommand(deps)`: `runPackageManagerCommand(PACKAGE_UNINSTALL_COMMAND, deps)` spawning `npm uninstall -g mcp-google-api`
    - `runPackageManagerCommand(command, deps)` shared failure path: spawn error or thrown error -> stderr error plus manual-command warning, exit code 1
      - external: `spawnSync` (node:child_process) with `stdio: "inherit"` and neutral `cwd` (user home)

  TRACE-M: configuration interface modes (`--print` / `--info` / `--print-raw` / `--get` / `--set` / `--unset`) [`src/utils/configCli.ts`, dispatched from `src/cli.ts`]
  - pre-yargs intercept: `runConfigCommandIfMatched(hideBin(process.argv))` matches an exact action shape via `parseConfigCommand(...)` and forwards to `runConfigCommandInvocation(...)` [`src/utils/configCli.ts`]
    - `createConfigSchemaContext()`: registered tool names from `serverConfigs[0].tools` [`src/utils/configCli.ts`]
    - `--print [Path]` / `--info [Path]` -> `runConfigPrintCommand({ info, path })` [`src/utils/configCli.ts`]
      - `bootstrapCliSettings(home)` / `loadCliSettings(home)` [`src/utils/cliSettings.ts`]
      - `buildConfigPrintView(settings, context, path)` / `buildConfigInfoView(context, path)` [`src/utils/configView.ts`]
        - `parseConfigPath(path)`: case-sensitive `Settings` / `Settings:<Parameter>` resolution [`src/utils/configSchema.ts`]
        - `buildInfoParameterNode(...)` / `enabledToolsAllowedValuesTable(...)` / `logLevelAllowedValuesTable()` [`src/utils/configView.ts`]
        - `renderConfigTable(table)` / `asConfigTableDetail(table)` / `escapeDetailText(text)` [`src/utils/configRenderer.ts`]
      - `renderConfigTree(root)` [`src/utils/configRenderer.ts`]
    - `--print-raw` -> `runConfigPrintRawCommand(options)` [`src/utils/configCli.ts`]
    - `--get Path` -> `runConfigGetCommand(path, options)`: `parseConfigPath` + `readConfigValue(settings, target)` [`src/utils/configCli.ts`, `src/utils/configSchema.ts`]
    - `--set Path Value` -> `runConfigSetCommand(path, value, options)`; `--unset Path` -> `runConfigUnsetCommand(path, options)` [`src/utils/configCli.ts`]
      - `loadConfigurationForWrite(home, context)`: `bootstrapCliSettings` -> `readCliSettingsDocument` -> `validateConfigDocument` [`src/utils/configCli.ts`, `src/utils/cliSettings.ts`, `src/utils/configSchema.ts`]
      - `applyConfigSet(settings, target, rawValue, context)` / `applyConfigUnset(settings, target, context)` -> `parseConfigInput` -> `validateConfigValue` (`apiKey`, `autoUpdate`, `autoUpdateIntervalMinutes` 1..1440, `enabledTools`, `host`, `port` 1..65535, `logLevel` `debug|info|warn|error`) [`src/utils/configSchema.ts`]
      - `saveCliSettings(settings, home)` [`src/utils/cliSettings.ts`]

  TRACE-N: systemd user service management (`service <action>`) and unattended service runtime (`start --service` / `run --service`) [`src/utils/serviceManager.ts`, `src/utils/serviceRuntime.ts`, `src/utils/serviceUpdater.ts`, dispatched from `src/cli.ts`]
  - `service <action>` handler -> `runServiceCommand(action, options)`: manages `~/.config/systemd/user/mcp-google-api.service` and delegates lifecycle operations to `systemctl --user` (REQ-253, REQ-254) [`src/utils/serviceManager.ts`]
    - `renderServiceUnit(options)` / `buildServicePathEnv(nodePath, envPath)` / `resolveDefaultCliEntryPath()`: renders the `Type=simple` systemd unit (`ExecStart=<node> <dist/cli.js> start --service`, `ExecReload=<kill> -HUP $MAINPID`, `Restart=always`, `TimeoutStopSec=30`, journald output, resolved `PATH`) [`src/utils/serviceManager.ts`]
    - `resolveServiceUnitPath(home)`: resolves unit path via `resolveUserHome(home)` [`src/utils/serviceManager.ts`, `src/utils/cliSettings.ts`]
    - `writeServiceUnitAtomic(unitPath, content)`: sibling temp file + `fsyncSync` + atomic `renameSync` [`src/utils/serviceManager.ts`]
    - `runSystemctl(args, options, captureToStreams)`: invokes `systemctl --user` (`daemon-reload`, `enable`, `disable`, `start`, `stop`, `restart`, `reload`, `status --no-pager`) [`src/utils/serviceManager.ts`]
      - external: `spawnSync` (`node:child_process`) -> `systemctl --user`
  - `start --service` / `run --service` handler -> `runServerCommand(argv)`: rejects `--service --stdio` with exit 1 (REQ-248), otherwise calls `startServiceRuntime(...)` [`src/cli.ts`]
    - `startServiceRuntime(options, deps?)`: configures `Logger` (service mode, `logLevel`, masked secret), validates HTTP endpoint, injects `ApiKeyManager.setDefaultApiKey`, boots `BaseMcpServer.startHttpServer`, starts `ServiceUpdater`, and attaches `SIGTERM`/`SIGINT`/`SIGHUP`/`uncaughtException`/`unhandledRejection` listeners (REQ-248..REQ-252) [`src/utils/serviceRuntime.ts`]
      - `executeReload()` (serialized on `SIGHUP`): strict `readCliSettingsDocument` + `validateConfigDocument` (retains previous active state on error, REQ-250); applies live `apiKey`, `enabledTools` (`BaseMcpServer.updateTools`), `logLevel` (`Logger.setLevel`), `autoUpdate`/`autoUpdateIntervalMinutes` (`ServiceUpdater.reconfigure`), and rebinds HTTP listener on `host`/`port` changes (REQ-251) [`src/utils/serviceRuntime.ts`]
      - `stop(reason, exitCode)` (idempotent on `SIGTERM`/`SIGINT`/fatal error/auto-update): stops `ServiceUpdater`, detaches listeners, executes `BaseMcpServer.stopHttpServer({ timeoutMs })`, exits with `exitCode` (0 on signal/auto-update, 1 on fatal error) [`src/utils/serviceRuntime.ts`]
      - `ServiceUpdater.start()` / `ServiceUpdater.reconfigure(...)` / `ServiceUpdater.checkOnce()`: periodic npm registry poll (`probeLatestVersion`, bypassing 24h idle cache, overlap-guarded), async global-root check (`resolveGlobalPackageDirAsync`), non-blocking async `npm install -g mcp-google-api@latest` (`runAsyncPackageCommand` via `child_process.spawn`) with ENOENT `purgeGlobalPackageTree` recovery, error tolerance, and `onUpgradeReady` soft-shutdown callback (REQ-255..REQ-259) [`src/utils/serviceUpdater.ts`]
        - external: `spawn` (`node:child_process`) -> `npm prefix -g` and `npm install -g mcp-google-api@latest`

- External Boundaries:
  - stdio: stdin/stdout JSON-RPC framing (stdio-server mode); stdout guard installed in `connect(...)`.
  - network (inbound): Express HTTP listener (`x-powered-by` disabled, `trust proxy` `"loopback"`, `keepAliveTimeout` 95s / `headersTimeout` 96s / `requestTimeout` 30s / socket inactivity timeout 0, SSE keep-alive 15s) serving `http://{host}:{port}/mcp` (POST/GET/DELETE plus strict matched-origin `OPTIONS` `204` when `--allowed-origins` is set; stateful idle TTL 30m + 1000 max-session 503 cap or `--stateless` per-request mode; optional Cloudflare Access JWT `401` and Host/Origin `403`; 400/404/405/500 JSON errors; HTTP 503 + `Connection: close` during soft-shutdown), open `GET /health` (`Cache-Control: no-store`, 200 ok / 503 shutting_down), and open discovery/icon routes (`GET /.well-known/mcp/server-card.json`, `GET /.well-known/mcp.json`, `GET /manifest.webmanifest`, `GET /favicon.ico`, `GET /apple-touch-icon.png`, `GET /icons/:filename`).
  - network (outbound): `https://routes.googleapis.com`, `https://registry.npmjs.org` (startup idle-gated check, service periodic check bypassing idle cache, `--ver`/`--version` packument probe, npm-channel `--upgrade` post-update probe), `https://api.github.com/repos/Ogekuri/mcp-google-api/releases/latest`, `https://<cf-access-team-domain>/cdn-cgi/access/certs` (optional cached JWKS fetch when `--cf-access-team-domain` and `--cf-access-aud` are enabled), `https://places.googleapis.com/v1/places:searchText`, `https://places.googleapis.com/v1/places:autocomplete`, `https://addressvalidation.googleapis.com/v1:validateAddress`, `https://areainsights.googleapis.com/v1:computeInsights`, `@googlemaps/places`, `@googlemaps/google-maps-services-js`, `https://weather.googleapis.com`, `https://airquality.googleapis.com`, `https://maps.googleapis.com/maps/api/staticmap`.
  - child processes: `npm install -g mcp-google-api@latest` (synchronous in `--upgrade`, asynchronous non-blocking in `ServiceUpdater`), `npm install -g https://github.com/Ogekuri/mcp-google-api/releases/download/<tag>/mcp-google-api-<version>.tgz` (`--upgrade --develop`/`--dev`), `npm prefix -g`, `npm uninstall -g mcp-google-api` (`--uninstall`), `systemctl --user` (`service <action>`), and async `dist/cli.js` child launched by `bin/mcp-google-api.mjs` with `SIGINT`/`SIGTERM`/`SIGHUP` forwarding.
  - filesystem: `package.json` version read, batch-geocode input/output files, user settings read/validate/atomic write (`~/.config/mcp-google-api/config.json`), startup idle cache (`~/.cache/mcp-google-api/check_version_idle-time.json`), systemd user service unit (`~/.config/systemd/user/mcp-google-api.service`), and ENOENT recovery removal of the global package directory and `.mcp-google-api-*` siblings.
  - OS/runtime: OS signals (`SIGINT`, `SIGTERM`, `SIGHUP`), `JOURNAL_STREAM`, `process.exit`/`process.exitCode`, `process.stdout`/`process.stderr`, `randomUUID`, `AsyncLocalStorage`.

## Communication Edges
| ID | Direction | Mechanism | Endpoint / Channel | Payload / Data Shape | Declaration File Paths |
|---|---|---|---|---|---|
| EDGE-01 | external MCP client process (not modeled; counterpart of `PROC:main`) → `PROC:main` | stdio pipe (stdin), JSON-RPC 2.0 framing | stdin | MCP requests: `initialize`, `tools/list`, `tools/call` with zod-validated params | `src/core/BaseMcpServer.ts` |
| EDGE-02 | `PROC:main` → external MCP client process | stdio pipe (stdout), JSON-RPC 2.0 framing | stdout | MCP responses/notifications; tool results `{ content: [{ type: "text" \| "image", ... }], isError }`; non-`{`-prefixed stdout strings suppressed | `src/core/BaseMcpServer.ts` |
| EDGE-03 | external MCP client / local reverse proxy (`cloudflared`) → `PROC:main` | HTTP POST/GET/DELETE/OPTIONS (Express) + SSE | `http://{host}:{port}/mcp`, `GET /health`, `GET /.well-known/mcp/server-card.json`, `GET /.well-known/mcp.json`, `GET /manifest.webmanifest`, `GET /favicon.ico`, `GET /apple-touch-icon.png`, `GET /icons/:filename` | JSON-RPC 2.0 body (4MB limit); headers `mcp-session-id`, `X-Google-Maps-API-Key` (`Authorization` ignored), `Cf-Access-Jwt-Assertion`, `CF-Ray`, `CF-Connecting-IP`, `Cf-Access-Authenticated-User-Email`, `Origin`, `Host`, `X-Forwarded-Proto`; 401 (`WWW-Authenticate: Bearer`, `no-store`) on Access JWT failure, 403 (`-32000`, `no-store`) on untrusted Origin/Host, 400 (`-32000`) on missing session ID or malformed JSON (`-32700`), 404 (`-32001`) on unknown/expired session ID or unknown `/icons/*` (`no-store`), 405 on unsupported `/mcp` methods, 503 (`-32000`) when max sessions saturated or shutting down | `src/core/BaseMcpServer.ts`, `src/utils/cloudflareAccess.ts`, `src/utils/mcpManifest.ts`, `src/assets/iconAssets.ts` |
| EDGE-04 | `PROC:main` → external MCP client / local reverse proxy | HTTP response / SSE stream | `/mcp`, `/health`, `/.well-known/mcp/server-card.json`, `/.well-known/mcp.json`, `/manifest.webmanifest`, `/favicon.ico`, `/apple-touch-icon.png`, `/icons/:filename` | JSON-RPC responses (with full `serverInfo`, inline PNG icons, and `instructions` on `initialize`); SSE event stream with 15s `: keepalive` heartbeats (`Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`); strict matched-origin CORS + `OPTIONS` `204` without `*` when `--allowed-origins` is set; per-session isolation (or stateless per-request isolation under `--stateless`); `/health` JSON (`{"status":"ok"\|"shutting_down"}`, `Cache-Control: no-store`); public SEP-1649/SEP-2127 Server Card JSON (`Cache-Control: public, max-age=3600`, `Vary: Host, X-Forwarded-Proto`); Web App Manifest (`application/manifest+json`, `max-age=3600`); embedded ICO/PNG/WebP binary icons (`Cache-Control: public, max-age=86400`, `X-Content-Type-Options: nosniff`) | `src/core/BaseMcpServer.ts`, `src/utils/mcpManifest.ts`, `src/assets/iconAssets.ts` |
| EDGE-05 | `PROC:main` request-handling path → `PROC:main` tool-ACTION path (intra-process) | `AsyncLocalStorage` context store | in-process `RequestContext { apiKey?, sessionId? }` | per-request API key + session id; read by `getCurrentApiKey()` inside every tool ACTION | `src/utils/requestContext.ts`, `src/core/BaseMcpServer.ts`, `src/tools/maps/*.ts` |
| EDGE-06 | `PROC:main` → invoking shell / systemd journald (external) | process stdout/stderr | stdout / stderr | CLI JSON outputs (`doctor`, `snippet`, `exec`, `batch-geocode`, `--get`); configuration trees (`--print`, `--info`, `--print-raw`); human-readable confirmations (`api-key`, `auto-update`, `tools`, `host`, `port`, `service`, `--set`, `--unset`, `--upgrade`); `--ver`/`--version` three-line aligned report; level-filtered secret-masked `Logger` stderr diagnostics (`<7>`..`<3>` under `JOURNAL_STREAM`, UTC ISO-8601 timestamps otherwise) | `src/cli.ts`, `src/index.ts`, `src/utils/logger.ts`, `src/utils/upgradeManager.ts`, `src/utils/configCli.ts`, `src/utils/serviceManager.ts` |
| EDGE-07 | `PROC:main` startup / service updater / management paths → external npm registry | HTTPS GET (`fetch`, bounded by `AbortSignal.timeout(2000)`) | `https://registry.npmjs.org/mcp-google-api/latest` and `/mcp-google-api` | Startup idle-gated check (cached at `~/.cache/mcp-google-api/check_version_idle-time.json`); service periodic check every `autoUpdateIntervalMinutes` bypassing idle cache; `--ver`/`--version` abbreviated packument manifest (`dist-tags.latest`); `--upgrade` post-update latest probe | `src/utils/autoUpdate.ts`, `src/utils/upgradeManager.ts`, `src/utils/serviceUpdater.ts`, `src/cli.ts` |
| EDGE-08 | `PROC:main` settings and service-unit paths (TRACE-K, TRACE-M, TRACE-N) → user filesystem | atomic read/validate/write (temp file + fsync + rename) | `~/.config/mcp-google-api/config.json`; `~/.config/systemd/user/mcp-google-api.service` | Settings JSON `{ apiKey, autoUpdate, autoUpdateIntervalMinutes, enabledTools, host, port, logLevel }`; systemd user unit file (`Type=simple`, `ExecStart`, `ExecReload`, `Restart=always`, journald output) | `src/utils/cliSettings.ts`, `src/utils/configSchema.ts`, `src/utils/configCli.ts`, `src/utils/serviceManager.ts` |
| EDGE-09 | `PROC:main` upgrade and service-updater paths (TRACE-L, TRACE-N) → external npm child processes | synchronous `spawnSync` (`--upgrade`/`--uninstall`) and asynchronous `spawn` (`ServiceUpdater`) | `npm install -g mcp-google-api@latest`, GitHub release tarball asset URL, `npm prefix -g`, `npm uninstall -g mcp-google-api` | Captured stdout/stderr echoed on stderr (`--upgrade`) or logged in service mode (`ServiceUpdater`), ENOENT global-tree purge recovery + single retry, bounded restore child (`--upgrade`), exit status propagation | `src/utils/upgradeManager.ts`, `src/utils/serviceUpdater.ts`, `src/cli.ts` |
| EDGE-10 | `PROC:main` management path (TRACE-L) → external GitHub Releases API | HTTPS GET, awaited, bounded by `AbortSignal.timeout(2000)` | `https://api.github.com/repos/Ogekuri/mcp-google-api/releases/latest` | JSON `{ tag_name }` with leading `v` stripped for `--ver`/`--version` and develop-channel `--upgrade` | `src/utils/autoUpdate.ts`, `src/utils/upgradeManager.ts` |
| EDGE-11 | `PROC:main` service CLI / systemd user manager ↔ `PROC:main` service runtime | `systemctl --user` subprocess (`spawnSync`) and POSIX signals (`SIGTERM`, `SIGINT`, `SIGHUP`) | `systemctl --user` / process signal handlers | Unit lifecycle commands (`daemon-reload`, `enable`, `disable`, `start`, `stop`, `restart`, `reload`, `status`); `SIGTERM`/`SIGINT` trigger idempotent soft-shutdown exiting 0; `SIGHUP` triggers serialized strict live config reload; `bin/mcp-google-api.mjs` forwards signals to `dist/cli.js` | `src/utils/serviceManager.ts`, `src/utils/serviceRuntime.ts`, `bin/mcp-google-api.mjs` |
| EDGE-12 | `PROC:main` origin JWT verifier → external Cloudflare Access JWKS endpoint | HTTPS GET (`fetch`, bounded by `AbortSignal.timeout(5000)`, cached 5m with single-retry rotation refresh) | `https://<cf-access-team-domain>/cdn-cgi/access/certs` | JSON JWKS `{ keys: JsonWebKey[] }` compiled into `node:crypto` `KeyObject`s for `RS256`/`ES256` signature verification of `Cf-Access-Jwt-Assertion` | `src/utils/cloudflareAccess.ts`, `src/core/BaseMcpServer.ts` |
