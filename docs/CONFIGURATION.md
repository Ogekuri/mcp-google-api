# Configuration

All `mcp-google-api` configuration is persisted in the user configuration file `~/.config/mcp-google-api/config.json` and managed through dedicated CLI commands or the schema-driven configuration interface. The server reads no environment variables for configuration.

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

## Google Maps API key

Create a key at <https://console.cloud.google.com/apis/credentials>, enable the required Google Maps services on it, and persist it:

```bash
mcp-google-api api-key "AIza..."
```

The persisted key is the only key source read at server startup (masked in every report and log line). On the Streamable HTTP transport each request may override it with the `X-Google-Maps-API-Key` header, and sessions that supply that header retain their own key while keyless sessions inherit live default key reloads. The HTTP `Authorization` header is ignored so OAuth 2.1 or reverse-proxy Bearer tokens never override or leak into Google Maps requests.

## Settings commands

| Field | Command | Default |
| --- | --- | --- |
| `apiKey` | `mcp-google-api api-key <key>` | unset (`""`) |
| `autoUpdate` | `mcp-google-api auto-update <enable\|disable\|1\|0>` | `true` (enabled) |
| `autoUpdateIntervalMinutes` | `mcp-google-api --set Settings:autoUpdateIntervalMinutes <1-1440>` | `5` (minutes) |
| `enabledTools` | `mcp-google-api tools <list\|*>` | `*` (all 21 tools) |
| `host` | `mcp-google-api host <host>` | `127.0.0.1` (loopback) |
| `port` | `mcp-google-api port <port>` | `3000` |
| `logLevel` | `mcp-google-api --set Settings:logLevel <debug\|info\|warn\|error>` | `"info"` |

Invalid values (unknown tool names, non-integer or out-of-range ports or intervals, unsupported log levels, empty hosts) are rejected with a human-readable stderr diagnostic and nothing is persisted.

## Configuration interface

The whole settings file is also reachable through one schema-driven interface. Paths are case-sensitive colon-separated tokens under the `Settings` section; the displayed `Application_Configuration` root label is never part of a path. A missing settings file is initialized from schema defaults before the command runs.

| Command | Effect |
| --- | --- |
| `mcp-google-api --print [Path]` | Print current values as a tree (whole tree when `Path` is absent) |
| `mcp-google-api --info [Path]` | Print the schema documentation tree, including reset and set commands |
| `mcp-google-api --print-raw` | Print the raw `config.json` bytes unchanged |
| `mcp-google-api --get Path` | Print one value as bare JSON (pipeable) |
| `mcp-google-api --set Path Value` | Validate and persist one value atomically |
| `mcp-google-api --unset Path` | Restore a parameter or section to its schema default |

Canonical paths: `Settings`, `Settings:apiKey`, `Settings:autoUpdate`, `Settings:autoUpdateIntervalMinutes`, `Settings:enabledTools`, `Settings:host`, `Settings:port`, `Settings:logLevel`.

```bash
mcp-google-api --print Settings
mcp-google-api --info Settings:logLevel
mcp-google-api --get Settings:port
mcp-google-api --set Settings:port 3100
mcp-google-api --set Settings:autoUpdate true
mcp-google-api --set Settings:autoUpdateIntervalMinutes 15
mcp-google-api --set Settings:logLevel "debug"
mcp-google-api --unset Settings:host
```

Non-string parameters take JSON literals (`true`, `3100`, `15`); string parameters (`apiKey`, `enabledTools`, `host`, `logLevel`) take the raw argument. Rejected values, malformed JSON, and unresolvable paths leave the file untouched and exit 1 with an English stderr diagnostic; successful mutations print one confirmation naming the full canonical path.

## Transports

```bash
mcp-google-api start --stdio      # stdio transport (local MCP clients)
mcp-google-api start              # Streamable HTTP at http://<host>:<port>/mcp
mcp-google-api start --service    # unattended Streamable HTTP service mode (systemd)
```

- **stdio**: stdout is reserved for JSON-RPC frames; all server diagnostics go to stderr. Requires a configured API key (`mcp-google-api api-key <key>`).
- **Streamable HTTP**: serves MCP at `http://<host>:<port>/mcp`. `--host` and `--port` flags override persisted settings for a single run. The default bind address is loopback `127.0.0.1`; use `mcp-google-api host 0.0.0.0` (or `--host 0.0.0.0`) to expose the server on all interfaces.
- **Generic client snippets**: run `mcp-google-api snippet` (for stdio) or `mcp-google-api snippet --transport http` to print copy-pasteable JSON snippets to stdout without modifying any client files.

### Reverse proxy, Cloudflare Tunnel, and Cloudflare Access (OAuth 2.1)

The Streamable HTTP listener is optimized to run behind `cloudflared` (Cloudflare Tunnel) with Cloudflare Access and Managed OAuth (OAuth 2.1):

- **Loopback bind and proxy trust**: keep the default bind address `127.0.0.1` so only the local tunnel daemon reaches the server directly. Express disables `x-powered-by`, sets `trust proxy` to `"loopback"`, and accepts the external `Host` header forwarded by `cloudflared`.
- **Health probe**: `GET /health` responds with `Cache-Control: no-store`, returning HTTP `200` `{"status":"ok"}` while serving and HTTP `503` `{"status":"shutting_down"}` with `Connection: close` during soft-shutdown. It stays open even when origin JWT verification or Host/Origin allowlists are enabled.
- **Authorization header isolation**: `Authorization: Bearer` tokens and Cloudflare Access JWTs are ignored during Google Maps API key resolution (only `X-Google-Maps-API-Key` overrides the configured key) and redacted from stderr diagnostic logs.
- **Keep-alive, SSE heartbeats, timeouts, and session lifecycle**: `keepAliveTimeout` (`95s`) and `headersTimeout` (`96s`) exceed Cloudflare Tunnel's default 90-second origin keep-alive timeout; `requestTimeout` is bounded (`30s`) while socket inactivity timeout is disabled (`0`); SSE streams emit `: keepalive` heartbeats every `15s` (well below Cloudflare's 100s read timeout) with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`. Idle stateful sessions expire after 30 minutes via an unref'd reaper, active stateful sessions are capped at `1000` (returning HTTP `503` JSON-RPC `-32000` when saturated), and unknown or expired `mcp-session-id` headers return HTTP `404` (`-32001`, `"Session not found"`).
- **Redacted Cloudflare request logs**: every `/mcp` request logs a stderr summary containing `CF-Ray`, client IP (`CF-Connecting-IP` or `req.ip`), Access email, HTTP status, session ID, and duration under secret/JWT redaction.
- **Origin-side Cloudflare Access JWT verification**: pass `--cf-access-team-domain <domain>` and `--cf-access-aud <aud>` to `start` or `run` (including `--service`) to cryptographically verify `Cf-Access-Jwt-Assertion` (`RS256`/`ES256`, `iss`, `aud`, `exp`, `nbf`, cached JWKS with key-rotation refresh) on `/mcp`, returning HTTP `401` JSON (`WWW-Authenticate: Bearer`, `Cache-Control: no-store`) on invalid or missing tokens.
- **Origin/Host allowlists and strict CORS**: pass `--allowed-origins <origins>` and/or `--allowed-hosts <hosts>` to reject untrusted `Origin`/`Host` headers on `/mcp` with HTTP `403` JSON (`-32000`, `Cache-Control: no-store`) and serve strict matched-origin CORS plus `OPTIONS /mcp` `204` without wildcard `*`.
- **Stateless mode**: pass `--stateless` to `start` or `run` to disable server-side session storage (`sessionIdGenerator: undefined`) with an isolated per-request `McpServer` and API-key context.
- **Remote endpoint snippets**: run `mcp-google-api snippet --transport http --url https://maps.example.com/mcp` to render a client snippet targeting your Cloudflare Tunnel hostname.

## Systemd user service

`mcp-google-api` supports unattended background execution as a Linux systemd user service (`~/.config/systemd/user/mcp-google-api.service`) running `start --service` over Streamable HTTP.

### Managing the user service

```bash
mcp-google-api service install                  # write unit file and run daemon-reload
mcp-google-api service install --enable --start # install, enable on login, and start immediately
mcp-google-api service status                   # delegate to systemctl --user status
mcp-google-api service start                    # start the service
mcp-google-api service stop                     # graceful soft-shutdown via SIGTERM
mcp-google-api service restart                  # restart the service
mcp-google-api service reload                   # live config reload via SIGHUP
mcp-google-api service unit                     # print the generated unit file without writing
mcp-google-api service uninstall                # stop, disable, remove unit, and daemon-reload
```

You can also control the unit directly with `systemctl --user`:

```bash
systemctl --user enable --now mcp-google-api.service
systemctl --user status mcp-google-api.service
systemctl --user reload mcp-google-api.service
journalctl --user -u mcp-google-api.service -f
```

### Runtime lifecycle, signals, and logging

- **Soft-shutdown (`SIGTERM`, `SIGINT`)**: stops the periodic update timer, rejects new `/mcp` requests with HTTP `503` and `Connection: close`, stops accepting new TCP connections, closes idle keep-alive sockets, drains active in-flight HTTP requests up to a bounded timeout, closes MCP session transports, force-closes any remaining sockets, and exits `0`.
- **Live configuration reload (`SIGHUP` / `systemctl --user reload`)**: reloads `~/.config/mcp-google-api/config.json` strictly through schema validation. Invalid JSON or invalid values are logged as errors and ignored while keeping the previous active configuration running. Valid reloads apply `apiKey`, `enabledTools`, `logLevel`, `autoUpdate`, and `autoUpdateIntervalMinutes` live, and rebind the HTTP listener whenever `host` or `port` changed.
- **Journald-compatible logging**: all diagnostics write to stderr with secret masking and ANSI codes stripped. Under systemd (`JOURNAL_STREAM` set), lines carry syslog severity prefixes (`<7>` debug, `<6>` info, `<4>` warn, `<3>` error) so `journalctl` classifies log priorities accurately; outside journald, lines include UTC ISO-8601 timestamps.

### Transparent periodic auto-update

In `--service` mode, when `autoUpdate` is `true` (default), the service checks the npm registry every `autoUpdateIntervalMinutes` minutes (default `5`, configurable `1..1440`), bypassing the 24-hour startup idle cache.

- If a newer version is published and the service is running from the global npm package root, it runs `npm install -g mcp-google-api@latest` asynchronously (with ENOENT global-tree purge recovery) so active HTTP requests stay unblocked.
- If the service is running from a local source checkout rather than the npm global root, self-installation is skipped with a warning to prevent restart loops.
- After a successful upgrade, the service logs the version transition and performs a soft-shutdown exiting `0`; systemd (`Restart=always`) transparently starts the newly installed version.
- Any network or npm error is logged to stderr while the current service continues serving uninterrupted until the next scheduled interval.

## Diagnostics

```bash
mcp-google-api doctor             # local self-check: Node >= 24, package, key, settings, tools (no network)
mcp-google-api doctor --live      # billable probes against Geocoding, Places (New), and Routes
```
