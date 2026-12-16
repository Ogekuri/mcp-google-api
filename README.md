> [!CAUTION]
> ### 🚨 STRICTLY EXPERIMENTAL — PROOF OF CONCEPT (PRE-ALPHA)
>
> ![Status: Proof of Concept](https://img.shields.io/badge/Status-Proof_of_Concept-red?style=flat-square) ![Stage: Pre-Alpha](https://img.shields.io/badge/Stage-Pre--Alpha-critical?style=flat-square) ![Maintenance: Personal Use Only](https://img.shields.io/badge/Scope-Personal_Use_Only-important?style=flat-square) ![Issues: Closed](https://img.shields.io/badge/Issues_%26_PRs-Not_Accepted-inactive?style=flat-square)
>
> **PLEASE READ CAREFULLY BEFORE USING THIS SOFTWARE:**
>
> * **Very Early Stage:** this project is a raw **Proof of Concept (PoC)** in a **pre-alpha** state. It is nowhere near production-ready and may contain severe bugs, breaking changes, or incomplete logic.
> * **Personal Use Only:** this repository is developed, maintained, and shared strictly for **personal use**.
> * **No Support or Feature Requests:** please **do not** open issues, bug reports, or feature requests. They will not be addressed or accepted at this stage.
> * **No Warranty:** this software is provided **"AS IS"**, without warranty of any kind, express or implied. Use it strictly for testing and evaluation purposes at your own sole risk.

# mcp-google-api / MCP Google API server (0.31.0)

<p align="center">
  <img src="https://img.shields.io/badge/node-%3E%3D24-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js >= 24">
  <img src="https://img.shields.io/badge/typescript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.7">
  <img src="https://img.shields.io/badge/license-GPL--3.0--only-491?style=flat-square" alt="License: GPL-3.0-only">
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6A7EC2?style=flat-square&logo=terminal&logoColor=white" alt="Platforms">
</p>

<p align="center">
  <strong>MCP Google API server — Google APIs for AI agents over the <a href="https://modelcontextprotocol.io">Model Context Protocol</a></strong>
  <br>
  The server exposes Google API families to AI agents over stdio or Streamable HTTP. The currently implemented family is <strong>Google Maps</strong>, providing 21 read-only tools: geocoding and reverse geocoding, Places API (New) text search over REST with <code>pageSize</code>/<code>pageToken</code> pagination and server-side filters (<code>priceLevels</code>, <code>minRating</code>, <code>strictTypeFiltering</code>, <code>locationRestriction</code>, <code>rankPreference</code>, <code>regionCode</code>), autocomplete (<code>maps_autocomplete</code>), nearby search (with <code>languageCode</code>, <code>regionCode</code>, <code>rankPreference</code>, plus client-side <code>openNow</code> and <code>minRating</code> post-filters), place details (with <code>languageCode</code> and <code>regionCode</code>), address validation (<code>maps_validate_address</code>), area insights (<code>maps_area_insights</code>), directions (with <code>avoid_ferries</code>, <code>computeAlternativeRoutes</code>, <code>transitPreferences</code>, and <code>includeTolls</code>), distance matrix, timezone, elevation, weather, air quality, static maps, batch geocode, and the composite tools explore-area, plan-route, compare-places, search-along-route, and local-rank-tracker. Tools are declared read-only, non-destructive, idempotent, and open-world via MCP annotations. On Linux, the server also runs unattended as a <code>systemd --user</code> HTTP service with live configuration reload and transparent periodic auto-updates.
</p>

<p align="center">
  <a href="#feature-highlights">Feature Highlights</a> |
  <a href="#quick-start">Quick Start</a> |
  <a href="#requirements">Requirements</a> |
  <a href="#users-guide">User's Guide</a> |
  <a href="#acknowledgments">Acknowledgments</a>
</p>

<p align="center">
  🚧 <strong>STAGE:</strong> PRE-ALPHA 📝 — Proof-of-Concept (PoC), Work in Progress 🏗️ 🚧
  <br>
  ⚠️ <strong>IMPORTANT NOTICE</strong>: Created with <a href="https://www.npmjs.com/package/pi-usereq"><strong>PI-useReq/pi-usereq</strong></a> 🤖✨ ⚠️
</p>

# Feature Highlights

One configuration file holds every setting; run locally over stdio, share over Streamable HTTP, or deploy unattended as a Linux `systemd --user` service.

- **21 Google Maps tools** — geocoding, Places API (New) paginated REST text search (`pageSize`/`pageToken`, `locationRestriction`, `rankPreference`, `regionCode`), autocomplete (`maps_autocomplete`), nearby search (`languageCode`, `regionCode`, `rankPreference`), and place details (`languageCode`, `regionCode`), Address Validation (`maps_validate_address`), Places Aggregate / Area Insights (`maps_area_insights`), directions (`avoid_ferries`, `computeAlternativeRoutes`, `transitPreferences`, `includeTolls`), distance matrix, weather, air quality, timezone, elevation, static maps, batch geocode, plus composite tools that chain geocoding, search, details, and routing (full catalog: [docs/TOOLS.md](https://github.com/Ogekuri/mcp-google-api/blob/main/docs/TOOLS.md)).
- **Two transports** — stdio for locally registered MCP clients and Streamable HTTP at `/mcp` with stateful per-session isolation (or `--stateless` mode) and built-in Cloudflare Tunnel and Cloudflare Access hardening.
- **MCP identity, discovery, and icons** — advertises canonical `mcp-google-api` (`Google API MCP Server`) metadata with inline PNG icons and concise `instructions` on `initialize` across all transports, serves public MCP Server Card, Web App Manifest, and embedded icon endpoints on HTTP, and ships an MCP Registry manifest ([server.json](https://github.com/Ogekuri/mcp-google-api/blob/main/server.json)).
- **Linux systemd user service** — `mcp-google-api service` manages `~/.config/systemd/user/mcp-google-api.service` running `start --service`, with `SIGHUP` live configuration reload, `SIGTERM`/`SIGINT` soft-shutdown, `journalctl`-compatible syslog-prefixed logging, and transparent periodic auto-updates (default every 5 minutes).
- **Single-file configuration** — the Google Maps API key, exposed tools, HTTP host and port, log level, and update settings live in `~/.config/mcp-google-api/config.json`, managed through dedicated commands or the configuration interface; no environment variables.
- **Per-request credentials** — HTTP requests may override the configured key with the `X-Google-Maps-API-Key` header; sessions that supply it keep their own key, while `Authorization: Bearer` headers are ignored so OAuth 2.1 and reverse-proxy tokens (such as Cloudflare Access Managed OAuth) never collide with or override the Google Maps API key.
- **Standalone CLI** — `doctor` self-checks, `exec` one-shot tool calls, `batch-geocode` with bounded concurrency, and generic `snippet` registration JSON (stdio or Streamable HTTP).
- **Automatic updates** — compares the running version against the npm registry at startup (stderr only, never blocks startup, on by default), polls periodically in `--service` mode for transparent self-updates, plus `--ver`, `--upgrade`, and `--uninstall` management commands.

# Quick Start

Install the package, configure the API key, run the server. Optional configuration lives in the [User's Guide](#users-guide).

**1. Install** (Node.js >= 24):

```bash
npm install -g mcp-google-api
```

**2. Configure** — create a Google Maps API key at <https://console.cloud.google.com/apis/credentials>, enable the APIs for the tools you use ([Requirements](#requirements)), then persist the key:

```bash
mcp-google-api api-key "AIza..."
mcp-google-api doctor          # local self-check: Node, package, key, settings (no network)
```

**3. Run** — start over stdio, Streamable HTTP, or as a Linux systemd user service (and optionally print a generic MCP client registration snippet):

```bash
mcp-google-api start --stdio                    # stdio transport (for locally registered MCP clients)
mcp-google-api start                            # Streamable HTTP at http://127.0.0.1:3000/mcp
mcp-google-api service install --enable --start # Linux systemd user service (unattended HTTP mode)
mcp-google-api snippet                          # print a generic stdio MCP registration JSON snippet
```

# Requirements

- **Node.js >= 24** (enforced by `doctor` and the release pipeline) and **npm** for installation.
- A **Google Cloud project** and one **Google Maps API key** (<https://console.cloud.google.com/apis/credentials>).
- **Google APIs enabled for the key.** Enable only the APIs used by the tools you run. `doctor` lists the Google APIs required by each enabled tool; `doctor --live` probes Geocoding, Places (New), and Routes.

| API to enable | Needed for |
| --- | --- |
| **Places API (New)** | `maps_search_places`, `maps_autocomplete`, `maps_search_nearby`, `maps_place_details`, and the composite tools that use them |
| **Address Validation API** | `maps_validate_address` |
| **Places Aggregate API** | `maps_area_insights` |
| **Geocoding API** | `maps_geocode`, `maps_reverse_geocode`, `maps_batch_geocode`, and address resolution |
| **Routes API** | `maps_directions`, `maps_distance_matrix`, `maps_plan_route`, `maps_compare_places`, `maps_search_along_route` |
| **Time Zone API** | `maps_timezone` |
| **Maps Elevation API** | `maps_elevation` |
| **Maps Static API** | `maps_static_map` |
| **Weather API** | `maps_weather` (unsupported locations return a dedicated error) |
| **Air Quality API** | `maps_air_quality` |

- **MCP client** (optional): any Model Context Protocol client using stdio or Streamable HTTP. Use `mcp-google-api snippet` to generate copy-pasteable registration JSON without modifying client files.
- **Linux systemd** (optional): required only for the `mcp-google-api service` user-service lifecycle commands (`service unit` prints the unit template on any platform).

After installation verify the setup with `mcp-google-api doctor` (no network calls) and optionally `mcp-google-api doctor --live` (billable probes). Restrict the exposed tool set with `mcp-google-api tools` (see [User's Guide](#users-guide)).

# User's Guide

## Configuration file

Every setting is persisted in `~/.config/mcp-google-api/config.json` through dedicated commands or the configuration interface; **no environment variables are used**. `api-key` is the only API-key configuration path.

```json
{
  "apiKey": "AIza...",
  "autoUpdate": true,
  "autoUpdateIntervalMinutes": 5,
  "enabledTools": "*",
  "host": "127.0.0.1",
  "port": 3000,
  "logLevel": "info"
}
```

| Command | Field | Purpose |
| --- | --- | --- |
| `mcp-google-api api-key <key>` | `apiKey` | Validate (20-50 characters: letters, digits, hyphens, underscores) and persist the Google Maps API key; masked in every report and log line |
| `mcp-google-api tools <names\|*>` | `enabledTools` | Restrict the exposed tools with a comma-separated list, e.g. `maps_geocode,maps_search_places`; `*` exposes all 21 tools; unknown names are rejected; a persisted list matching zero tools falls back to the full set with an error log |
| `mcp-google-api host <host>` | `host` | HTTP bind host (default `127.0.0.1` loopback; `0.0.0.0` for all interfaces) |
| `mcp-google-api port <port>` | `port` | HTTP listen port, integer 1-65535 (default `3000`) |
| `mcp-google-api auto-update <enable\|disable\|1\|0>` | `autoUpdate` | Enable or disable startup update checks and periodic `--service` auto-updates (default `true`) |
| `mcp-google-api --set Settings:autoUpdateIntervalMinutes <1-1440>` | `autoUpdateIntervalMinutes` | Polling interval in minutes for periodic `--service` auto-updates, integer 1-1440 (default `5`) |
| `mcp-google-api --set Settings:logLevel <debug\|info\|warn\|error>` | `logLevel` | Diagnostic log verbosity threshold on stderr (default `"info"`) |

The `--host` and `--port` flags (`-p`) override the persisted settings for a single `start` or `run` invocation. Missing or malformed settings content loads with normalized defaults. The settings and service commands (`auto-update`, `tools`, `host`, `port`, `api-key`, `service`) accept `--home <dir>` to target an alternative home root.

## Configuration interface

The settings file is also readable and writable through canonical paths. The root section is `Settings` with parameters `apiKey`, `autoUpdate`, `autoUpdateIntervalMinutes`, `enabledTools`, `host`, `port`, and `logLevel`. Path segments are separated by `:` and are case-sensitive.

| Flag | Purpose |
| --- | --- |
| `--print [Path]` | Print current values as a tree (whole file, one section, or one parameter) |
| `--info [Path]` | Print the schema documentation as a tree |
| `--print-raw` | Print the settings file bytes unchanged |
| `--get Path` | Print one value as bare JSON (pipeable) |
| `--set Path Value` | Set a value; non-string parameters take a JSON literal |
| `--unset Path` | Restore the schema default for a parameter or section |

```bash
mcp-google-api --print
mcp-google-api --info Settings:logLevel
mcp-google-api --get Settings:port
mcp-google-api --set Settings:port 3100
mcp-google-api --set Settings:autoUpdateIntervalMinutes 15
mcp-google-api --set Settings:logLevel "debug"
mcp-google-api --unset Settings:host
```

- The settings file and its directory are created from defaults when missing; an existing file is never rewritten by display commands.
- `--set` and `--unset` validate the whole document. Malformed JSON, wrong types, violated constraints, or invalid existing content exit 1 with a stderr diagnostic and leave the file unchanged.
- Successful `--set` and `--unset` print one confirmation naming the full canonical path.

## Running the server

```bash
mcp-google-api start --stdio                    # stdio transport (stdout reserved for JSON-RPC; logs on stderr)
mcp-google-api start                            # Streamable HTTP at http://127.0.0.1:3000/mcp
mcp-google-api start --stateless                # stateless Streamable HTTP (no server-side session storage)
mcp-google-api start --host 0.0.0.0 --port 3100 # override host and port for one run
mcp-google-api start --service                  # unattended Streamable HTTP service mode (Linux systemd)
mcp-google-api run --stdio                      # alias of start
```

- **Loopback default**: the HTTP server binds to `127.0.0.1`. The default was migrated from `0.0.0.0`; pass `--host 0.0.0.0` for one run, or persist it with `mcp-google-api host 0.0.0.0`, to listen on all interfaces.
- `SIGINT` and `SIGTERM` perform an orderly soft-shutdown: draining active requests and closing all HTTP sessions and the listening socket before exit. The process exits non-zero when no instance can listen (invalid or taken port).
- stdio mode refuses to start without a configured key: it exits 1 with a stderr JSON error naming the `api-key` command. HTTP mode starts anyway and logs a warning; per-request header keys remain usable. `--service` and `--stdio` cannot be combined.
- In foreground `start`/`run` mode, the automatic update check runs at startup (on by default): a newer npm version is reported on stderr only, with the current version, the latest version, and an upgrade command. It never blocks startup.

### stdio vs Streamable HTTP

| | stdio | Streamable HTTP |
|---|---|---|
| Launch | `mcp-google-api start --stdio` (or `run --stdio`) | `mcp-google-api start` (or `run`), with optional `--host`, `--port`, `--service`, `--stateless`, and Cloudflare/allowlist flags |
| Channel | JSON-RPC 2.0 frames over stdin and stdout; stdout carries only protocol traffic, diagnostics go to stderr | HTTP POST, GET, and DELETE on `http://<host>:<port>/mcp` (POST-only in `--stateless` mode; GET serves SSE for server-to-client notifications in stateful mode) |
| API key | resolved once at startup from the persisted `apiKey` setting; startup fails without one | per-request `X-Google-Maps-API-Key` header, then the session key, then the configured setting (`Authorization: Bearer` headers are ignored for OAuth 2.1 / reverse-proxy compatibility); startup only warns without one |
| Typical use | locally registered MCP clients launching the server directly | remote, multi-client, or unattended background (`--service`) access to one shared server, isolated per `mcp-session-id` or per request (`--stateless`) |

Use **stdio** when a local MCP client launches the server from its own configuration. Use **Streamable HTTP** when several clients, local or remote, share one server instance. Both transports expose the same 21 tools.

## Systemd user service (Linux)

On Linux, `mcp-google-api` can run unattended in the background as a `systemd --user` service (`~/.config/systemd/user/mcp-google-api.service`) executing `start --service` over Streamable HTTP.

### Managing the user service

```bash
mcp-google-api service install                  # write unit file and run systemctl --user daemon-reload
mcp-google-api service install --enable --start # install, enable on login, and start immediately
mcp-google-api service status                   # delegate to systemctl --user status
mcp-google-api service start                    # start the service
mcp-google-api service stop                     # graceful soft-shutdown via SIGTERM
mcp-google-api service restart                  # restart the service
mcp-google-api service reload                   # live config reload via SIGHUP
mcp-google-api service unit                     # print the generated unit file without writing
mcp-google-api service uninstall                # stop, disable, remove unit, and daemon-reload
```

You can also control the unit and inspect logs directly with `systemctl --user` and `journalctl`:

```bash
systemctl --user status mcp-google-api
systemctl --user start mcp-google-api
systemctl --user stop mcp-google-api
systemctl --user reload mcp-google-api
journalctl --user -u mcp-google-api -f
```

### Runtime signals, logging, and periodic auto-update

- **Live configuration reload (`SIGHUP`)**: `mcp-google-api service reload` (or `systemctl --user reload mcp-google-api`) reloads `~/.config/mcp-google-api/config.json` strictly through schema validation. Valid reloads apply `apiKey`, `enabledTools`, `logLevel`, `autoUpdate`, and `autoUpdateIntervalMinutes` live, and rebind the HTTP listener whenever `host` or `port` changed. Invalid JSON or values are logged as errors while keeping the previous active configuration running.
- **Graceful soft-shutdown (`SIGTERM`, `SIGINT`)**: stops the periodic update timer, rejects new `/mcp` requests with HTTP `503` and `Connection: close`, stops accepting new TCP connections, closes idle keep-alive connections, drains active in-flight HTTP requests up to a bounded timeout, closes active MCP session transports, and exits `0`.
- **Journald logging**: all diagnostics write to stderr with secret masking and ANSI codes stripped. Under systemd (`JOURNAL_STREAM` set), log lines carry syslog severity prefixes (`<7>` debug, `<6>` info, `<4>` warn, `<3>` error) so `journalctl` classifies severities accurately; outside journald, lines carry UTC ISO-8601 timestamps.
- **Transparent periodic auto-update**: in `--service` mode, when `autoUpdate` is `true` (default), the service checks the npm registry every `autoUpdateIntervalMinutes` minutes (default `5`, configurable `1-1440`), bypassing the 24-hour startup idle cache. When running from a global npm install and a newer version is published, it runs `npm install -g mcp-google-api@latest` asynchronously without blocking active HTTP requests, logs the version transition, and performs a soft-shutdown exiting `0` so systemd (`Restart=always`) starts the newly installed version automatically. Local source checkouts skip self-installation with a warning; network or npm failures are logged while the current service continues serving uninterrupted.

### Reverse proxy, Cloudflare Tunnel, and Cloudflare Access (OAuth 2.1)

The Streamable HTTP listener is ready to sit behind `cloudflared` (Cloudflare Tunnel) with Cloudflare Access and Managed OAuth (OAuth 2.1). Both `start` and `run` (including `--service`) accept optional hardening flags:

```bash
mcp-google-api start \
  --cf-access-team-domain myteam.cloudflareaccess.com \
  --cf-access-aud <application-aud-tag> \
  --allowed-hosts maps.example.com \
  --allowed-origins https://client.example.com
```

| Flag | Purpose |
| --- | --- |
| `--stateless` | Disable server-side session storage (`sessionIdGenerator: undefined`), handling each `POST /mcp` request with an isolated `McpServer` and API-key context (`GET` and `DELETE /mcp` return HTTP `405` with `Allow: POST`) |
| `--cf-access-team-domain <domain>` | Cloudflare Access team domain for origin-side `Cf-Access-Jwt-Assertion` JWT verification (`RS256`/`ES256`, `iss`, `aud`, `exp`, `nbf`, cached JWKS with key-rotation refresh) on `/mcp`; requires `--cf-access-aud` |
| `--cf-access-aud <aud>` | Cloudflare Access Application AUD tag for origin JWT verification on `/mcp`; requires `--cf-access-team-domain` (invalid or missing tokens receive HTTP `401` JSON with `WWW-Authenticate: Bearer` and `Cache-Control: no-store`) |
| `--allowed-origins <origins>` | Comma-separated allowlist of `http://` or `https://` `Origin` values for `/mcp` (no `*` wildcard); rejects untrusted origins with HTTP `403` JSON (`-32000`, `Cache-Control: no-store`) and serves strict matched-origin CORS plus `OPTIONS /mcp` `204` |
| `--allowed-hosts <hosts>` | Comma-separated allowlist of `Host` values for `/mcp` (no `*` wildcard) for DNS rebinding protection; rejects untrusted hosts with HTTP `403` JSON (`-32000`, `Cache-Control: no-store`) |

- **Loopback bind and ingress**: keep the default `127.0.0.1` loopback bind so only the local tunnel daemon reaches the server directly, and point tunnel ingress to `http://127.0.0.1:<port>` (for example `http://127.0.0.1:3000`). Express disables `x-powered-by`, trusts loopback proxy headers (`trust proxy = "loopback"`), accepts the external `Host` header forwarded by `cloudflared`, enforces a `4mb` JSON body limit (`400` `-32700` / `413` `-32000`), and returns structured JSON for `404`/`405`/`500` responses.
- **Origin health probes**: `GET /health` responds with `Cache-Control: no-store`, returning HTTP `200` (`{"status":"ok"}`) while serving and HTTP `503` (`{"status":"shutting_down"}` with `Connection: close`) during soft-shutdown. It stays open even when Cloudflare Access JWT verification or Origin/Host allowlists are enabled.
- **Keep-alive, timeouts, and SSE heartbeats**: `keepAliveTimeout` (`95s`) and `headersTimeout` (`96s`) exceed Cloudflare Tunnel's default 90-second origin keep-alive timeout to avoid keep-alive race HTTP `502` errors; `requestTimeout` is `30s` with socket inactivity timeout disabled (`0`); `GET /mcp` SSE streams emit `: keepalive` heartbeats every `15s` (below Cloudflare's 100-second proxy read timeout) with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`.
- **Session lifecycle and auto-recovery**: idle stateful sessions expire after 30 minutes, concurrent stateful sessions are capped at `1000` (returning HTTP `503` JSON-RPC `-32000` when saturated), and unknown or expired `mcp-session-id` headers return HTTP `404` (JSON-RPC `-32001`, `"Session not found"`), signaling remote MCP clients to automatically reinitialize a fresh session after service restarts or periodic auto-updates.
- **OAuth 2.1 token isolation and redacted request logs**: `Authorization: Bearer` tokens and Cloudflare Access JWTs are ignored during Google Maps API key resolution and redacted from stderr logs; every `/mcp` request logs a redacted stderr summary (`CF-Ray`, client IP, Access email, status, session ID, duration).

## MCP identity, discovery, and manifest

Across stdio, stateful Streamable HTTP, and `--stateless` HTTP, the server identifies itself as `mcp-google-api` (`Google API MCP Server`). On MCP `initialize`, it returns:

- **`serverInfo`**: `name` (`"mcp-google-api"`), `title` (`"Google API MCP Server"`), `description`, runtime `version`, `websiteUrl`, and inline base64 PNG `icons` (`48x48` and `128x128` `data:image/png;base64,...` URIs) so clients can render icons without extra HTTP fetches or filesystem reads.
- **`instructions`**: a concise summary of the read-only Google Maps Platform tools exposed by the server.

### Public HTTP discovery and icon endpoints

The Streamable HTTP listener registers public discovery and embedded icon routes ahead of `/mcp` Cloudflare Access JWT verification and `--allowed-origins` / `--allowed-hosts` middleware, so MCP clients, reverse proxies, and browsers can inspect metadata and load icons without authentication:

| Endpoint | Content type & caching | Purpose |
| --- | --- | --- |
| `GET /.well-known/mcp/server-card.json` | `application/json`, `public, max-age=3600`, `Vary: Host, X-Forwarded-Proto` | SEP-1649 / SEP-2127 MCP Server Card advertising `serverInfo`, supported MCP protocol versions, `instructions`, Streamable HTTP `/mcp` transport/remotes, `capabilities`, HTTP PNG icon URLs (`48x48`, `128x128`, `192x192`, `512x512`), and advisory `authentication` state |
| `GET /.well-known/mcp.json` | `application/json`, `public, max-age=3600`, `Vary: Host, X-Forwarded-Proto` | Compatibility alias returning the same MCP Server Card payload |
| `GET /manifest.webmanifest` | `application/manifest+json`, `public, max-age=3600` | W3C Web App Manifest (`name`: `"Google API MCP Server"`, `short_name`: `"mcp-google-api"`, `start_url: "/mcp"`, `display: "standalone"`, PNG and WebP icons under `/icons/...`) |
| `GET /favicon.ico` | `image/x-icon`, `public, max-age=86400`, `nosniff` | Multi-resolution favicon (`16x16`, `32x32`, `48x48`) |
| `GET /apple-touch-icon.png` | `image/png`, `public, max-age=86400`, `nosniff` | Apple touch icon (`180x180`) |
| `GET /icons/:filename` | `image/png` or `image/webp`, `public, max-age=86400`, `nosniff` | Embedded runtime icons (`icon-{16,32,48,64,96,128,192,256,512}x*.png`, `icon-{192,512}x*.webp`); unknown filenames return HTTP `404` JSON with `Cache-Control: no-store` |

- **Safe URL derivation and advisory auth**: Server Card `transport.url`, `remotes[0].url`, and icon URLs are derived from the sanitized `Host` header and request protocol (falling back to relative paths such as `/mcp` when `Host` is absent or invalid). When Cloudflare Access JWT verification is active on `/mcp`, `authentication` reports `required: true`, `schemes: ["cloudflare-access"]`, and `header: "Cf-Access-Jwt-Assertion"`; otherwise `required: false` and `schemes: []`. Discovery responses never include API keys or secrets.
- **Self-contained runtime icons**: all 13 runtime icon variants are embedded in the server bundle and served from memory without filesystem reads. Source icons (including the `1024x1024` master) live in `images/icons/`.
- **MCP Registry manifest (`server.json`)**: the repository root includes [server.json](https://github.com/Ogekuri/mcp-google-api/blob/main/server.json) declaring the MCP Registry entry `io.github.ogekuri/mcp-google-api` (`Google API MCP Server`), PNG icon URLs pointing to `images/icons/`, the `mcp-google-api` npm `npx` stdio package descriptor, and the default local Streamable HTTP remote (`http://127.0.0.1:3000/mcp`).

## Per-request API keys

On the HTTP transport each request may supply its own Google Maps API key with top priority via the `X-Google-Maps-API-Key` header. Sessions (`mcp-session-id`) that supply `X-Google-Maps-API-Key` keep their session key, while keyless sessions fall back to the configured `apiKey` setting (inheriting live `SIGHUP` reloads). Concurrent clients can therefore use isolated credentials against one server.

HTTP `Authorization` headers (including `Authorization: Bearer <token>`) are intentionally ignored during Google Maps API key resolution and redacted from stderr logs, so OAuth 2.1 or reverse-proxy authentication tokens (such as Cloudflare Access Managed OAuth) never collide with or override the configured Google Maps API key.

## Diagnostics

```bash
mcp-google-api doctor                                    # local: Node >= 24, package version, key presence, effective settings (masked, with per-field source), Google APIs required per enabled tool
mcp-google-api doctor --live                             # billable probes: Geocoding, Places (New), Routes
mcp-google-api doctor --live --probes geocoding,routes   # probe only the selected subset
mcp-google-api doctor --live --apikey "AIza..."          # override the configured key for this run (alias -k)
```

`doctor` prints a machine-readable JSON report on stdout and diagnostics on stderr. It exits 0 only when no check fails.

## One-shot CLI tools

```bash
mcp-google-api exec maps_geocode '{"address":"Tokyo Tower"}'    # run one tool by its canonical maps_ name
mcp-google-api batch-geocode -i addresses.txt -o results.json   # one address per line; summary written to the file
cat addresses.txt | mcp-google-api batch-geocode -i -           # read addresses from stdin
```

- `exec` prints the tool result as pretty-printed JSON on stdout. It exits 1 with a JSON error on stderr when no key is configured, when the tool reports failure, when the parameters are not valid JSON, or when the tool name is unknown.
- `batch-geocode` requires `-i`/`--input` (`-` for stdin). `-c`/`--concurrency` sets the parallel request count (default 20, clamped 1-50). It writes a JSON summary `{ total, succeeded, failed, results }` to `-o`/`--output` or stdout, and exits 1 when any address failed.
- Both commands resolve the API key from the persisted `api-key` setting only.

## Registration snippets

```bash
mcp-google-api snippet                                                          # generic stdio snippet (npx launcher)
mcp-google-api snippet --launcher bin                                           # stdio snippet using the global binary
mcp-google-api snippet --launcher node --command /abs/path/dist/cli.js          # stdio snippet with an explicit script path
mcp-google-api snippet --transport http --port 3100                             # generic Streamable HTTP URL snippet
mcp-google-api snippet --transport http --url https://maps.example.com/mcp      # remote Streamable HTTP URL (e.g. Cloudflare Tunnel)
```

- `--transport` accepts `stdio` (default) or `http`; `--launcher` accepts `npx` (default), `node`, or `bin`.
- `--host` and `--port` shape the local HTTP URL (defaults `127.0.0.1` and `3000`); `--url <url>` overrides them with a validated `https://` or `http://` remote endpoint URL (embedded credentials are rejected). `--name` sets the server key inside `mcpServers` (default `mcp-google-api`).
- `snippet` prints a valid `mcpServers` JSON registration on stdout and guidance notes on stderr. It never writes files. Entries embed no API key and no environment payload; configure the key with `api-key`.

## Version management and removal

```bash
mcp-google-api --ver                        # installed, npm latest, and GitHub latest versions (three lines)
mcp-google-api --upgrade                    # npm install -g mcp-google-api@latest
mcp-google-api --upgrade --develop          # install the latest tagged GitHub release (alias --dev)
mcp-google-api --upgrade --force            # force package re-download and complete reinstallation
mcp-google-api --upgrade --develop --force  # forced reinstall of the latest tagged GitHub release
mcp-google-api --uninstall                  # npm uninstall -g mcp-google-api
```

- `--upgrade` reinstalls the package on every invocation, with no pre-upgrade version comparison, and prints the starting and updated version summary.
- `--develop` (alias `--dev`) selects the latest tagged GitHub release regardless of the branch carrying the tag.
- `--force` can be combined with either channel, in any option order. Standard runs stay unforced.
- If the Linux systemd user service is installed, run `mcp-google-api service uninstall` before `--uninstall` to remove the user unit file as well.

# Documentation

## Reference documents

- [docs/TOOLS.md](https://github.com/Ogekuri/mcp-google-api/blob/main/docs/TOOLS.md) — catalog and parameters of the 21 exposed tools.
- [docs/CONFIGURATION.md](https://github.com/Ogekuri/mcp-google-api/blob/main/docs/CONFIGURATION.md) — configuration reference: settings file, commands, transports, systemd user service, per-request keys.
- [server.json](https://github.com/Ogekuri/mcp-google-api/blob/main/server.json) — MCP Registry server manifest (`io.github.ogekuri/mcp-google-api`).

## Data locations

- `~/.config/mcp-google-api/config.json` — settings file, created with mode `0600` because it holds the API key.
- `~/.cache/mcp-google-api/check_version_idle-time.json` — idle cache of the startup automatic update check.
- `~/.config/systemd/user/mcp-google-api.service` — optional Linux systemd user service unit managed by `mcp-google-api service`.
- The server keeps tool results and session state in memory only.

## Known limitations

- `maps_search_nearby` may return fewer than 20 results when the client-side `openNow` and `minRating` filters discard matches after the query.
- `maps_static_map` does not enforce the documented 640x640 maximum size; only the 16384-character URL limit is enforced.
- Transit routing has regional coverage gaps (notably Japan and India), surfaced as errors or warnings rather than fallbacks.

# License

GPL-3.0-only — see [LICENSE](https://github.com/Ogekuri/mcp-google-api/blob/main/LICENSE). The SPDX identifier `GPL-3.0-only` matches the `package.json` `license` field.

# Acknowledgments

Special thanks to **CabLate** for the upstream contribution that seeded this project.
