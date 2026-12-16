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
  CloudflareAccessVerifier,
  extractCloudflareAccessJwt,
  parseAllowedHosts,
  parseAllowedOrigins,
  type CloudflareAccessConfig,
  type CloudflareAccessVerifierLike,
} from "../utils/cloudflareAccess.js";
import {
  buildServerCard,
  buildServerInfo,
  buildWebAppManifest,
  resolveApplicationMetadata,
  type McpApplicationMetadata,
} from "../utils/mcpManifest.js";
import { runWithContext } from "../utils/requestContext.js";

/**
 * @brief Resolves the package version from `package.json` across both source and bundled layouts.
 * @details Inspects `../package.json` (bundled `dist/cli.js`) and `../../package.json` (source
 * `src/core/BaseMcpServer.ts`) relative to this module, returning a non-empty trimmed `version`
 * string or the safe fallback `"0.0.0"`. Complexity O(1).
 * @return {string} Resolved package version string, or `"0.0.0"` on lookup failure.
 * @satisfies PKG-006, REQ-001
 */
function resolvePackageVersion(): string {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(moduleDir, "../package.json"),
    resolve(moduleDir, "../../package.json"),
  ];
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf-8")) as { version?: unknown };
      if (typeof parsed.version === "string" && parsed.version.trim().length > 0) {
        return parsed.version.trim();
      }
    } catch {
      // Try next candidate path.
    }
  }
  return "0.0.0";
}

const PACKAGE_VERSION = resolvePackageVersion();

/** Default bounded drain timeout during HTTP soft-shutdown (ms). */
export const DEFAULT_HTTP_SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * @brief Default HTTP server keep-alive timeout in milliseconds.
 * @details Exceeds Cloudflare Tunnel's default 90-second origin keep-alive window
 * to prevent half-closed keep-alive race HTTP 502 errors while preserving
 * `closeIdleConnections()` during soft-shutdown (REQ-260, REQ-246).
 * @satisfies REQ-260
 */
export const DEFAULT_HTTP_KEEP_ALIVE_TIMEOUT_MS = 95_000;

/**
 * @brief Default HTTP server headers timeout in milliseconds.
 * @details Strictly exceeds `DEFAULT_HTTP_KEEP_ALIVE_TIMEOUT_MS` as required by
 * Node.js `http.Server` to prevent premature header timeout disconnects (REQ-260).
 * @satisfies REQ-260
 */
export const DEFAULT_HTTP_HEADERS_TIMEOUT_MS = 96_000;

/**
 * @brief Default HTTP server request timeout in milliseconds.
 * @details Bounds slow or stalled incoming request reads while remaining separate from
 * long-lived SSE response streaming (REQ-265).
 * @satisfies REQ-265
 */
export const DEFAULT_HTTP_REQUEST_TIMEOUT_MS = 30_000;

/**
 * @brief Default HTTP server socket inactivity timeout in milliseconds.
 * @details Disabled (`0`) so long-lived Streamable HTTP SSE connections behind
 * Cloudflare Tunnel are never killed by Node.js idle socket timeouts (REQ-265).
 * @satisfies REQ-265
 */
export const DEFAULT_HTTP_SOCKET_TIMEOUT_MS = 0;

/**
 * @brief Default SSE keep-alive comment heartbeat interval in milliseconds.
 * @details Keeps Streamable HTTP SSE streams alive well below Cloudflare's 100-second
 * proxy read timeout (`15000` ms, REQ-265).
 * @satisfies REQ-265
 */
export const DEFAULT_SSE_KEEP_ALIVE_MS = 15_000;

/**
 * @brief Default idle TTL for stateful Streamable HTTP sessions in milliseconds (30 minutes).
 * @details Sessions without activity for this duration are evicted by the unref'd reaper
 * and on subsequent lookup (REQ-263).
 * @satisfies REQ-263
 */
export const DEFAULT_SESSION_IDLE_TTL_MS = 30 * 60 * 1000;

/**
 * @brief Default interval in milliseconds for the unref'd idle session reaper (60 seconds).
 * @satisfies REQ-263
 */
export const DEFAULT_SESSION_REAP_INTERVAL_MS = 60 * 1000;

/**
 * @brief Default maximum number of concurrent active stateful HTTP sessions.
 * @details New initialize requests beyond this cap are rejected with HTTP 503 JSON-RPC
 * `-32000` (REQ-264).
 * @satisfies REQ-264
 */
export const DEFAULT_MAX_SESSIONS = 1_000;

/** CORS headers allowed on strict matched-origin `OPTIONS /mcp` preflight responses (REQ-268). */
const CORS_ALLOWED_HEADERS =
  "Content-Type, Accept, Mcp-Session-Id, Last-Event-ID, Authorization, X-Google-Maps-API-Key, X-Api-Key, Cf-Access-Jwt-Assertion";

/** Maximum accepted JSON request body size for `/mcp` requests (REQ-261). */
const DEFAULT_HTTP_JSON_BODY_LIMIT = "4mb";

/**
 * @brief Extracts a trimmed, non-empty HTTP header value by lowercased name.
 * @param req {Request} Incoming HTTP request.
 * @param headerName {string} Lowercased HTTP header name.
 * @return {string | undefined} Trimmed header value, or undefined when missing/blank.
 * @satisfies REQ-266, REQ-268
 */
function readTrimmedHeader(req: Request, headerName: string): string | undefined {
  const raw = req.headers[headerName];
  const value = Array.isArray(raw) ? raw.find((item) => item.trim().length > 0) : raw;
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * @brief Removes CR/LF control characters from header values before logging to stderr.
 * @param value {string | undefined} Candidate header or metadata string.
 * @return {string} Single-line safe string, or `"-"` when absent.
 * @satisfies REQ-266
 */
function sanitizeLogField(value: string | undefined): string {
  if (!value) {
    return "-";
  }
  const cleaned = value.replace(/[\r\n]+/g, " ").trim();
  return cleaned.length > 0 ? cleaned : "-";
}

/**
 * @brief Extracts a trimmed, non-empty `mcp-session-id` header value from an HTTP request.
 * @details Handles string and array header representations, treating blank values as absent.
 * Complexity O(1).
 * @param req {Request} Incoming HTTP request.
 * @return {string | undefined} Trimmed session identifier, or undefined when missing/blank.
 * @satisfies REQ-003, REQ-004
 */
function readSessionIdHeader(req: Request): string | undefined {
  return readTrimmedHeader(req, "mcp-session-id");
}

/**
 * @brief Normalizes a runtime `Origin` header value to its canonical `scheme://host[:port]` form.
 * @param rawOrigin {string} Raw `Origin` header string.
 * @return {string | null} Canonical origin for `http:`/`https:`, or null when malformed.
 * @satisfies REQ-268
 */
function normalizeRequestOrigin(rawOrigin: string): string | null {
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * @brief Classifies body-parser errors emitted by `express.json()`.
 * @details Detects JSON syntax errors (`entity.parse.failed` / HTTP 400 SyntaxError)
 * and oversized bodies (`entity.too.large` / HTTP 413). Complexity O(1).
 * @param error {unknown} Error forwarded by Express middleware.
 * @return {"parse" | "too-large" | null} Classified body-parser error kind, or null.
 * @satisfies REQ-261
 */
function classifyBodyParserError(error: unknown): "parse" | "too-large" | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const candidate = error as { type?: unknown; status?: unknown; statusCode?: unknown };
  if (candidate.type === "entity.parse.failed") {
    return "parse";
  }
  if (candidate.type === "entity.too.large" || candidate.status === 413 || candidate.statusCode === 413) {
    return "too-large";
  }
  if (error instanceof SyntaxError && (candidate.status === 400 || candidate.statusCode === 400)) {
    return "parse";
  }
  return null;
}

/** @brief Options controlling bounded HTTP soft-shutdown. */
export interface StopHttpServerOptions {
  /** Maximum time in milliseconds to wait for in-flight HTTP requests to drain before closing transports. */
  timeoutMs?: number;
}

/**
 * @brief Optional HTTP transport, Cloudflare Tunnel/Access, and hardening settings for `BaseMcpServer`.
 * @details All fields are optional so existing callers retain backward-compatible defaults.
 * @satisfies DES-035, DES-036, REQ-263, REQ-264, REQ-265, REQ-266, REQ-267, REQ-268, REQ-269
 */
export interface BaseMcpServerHttpOptions {
  /** Enable stateless Streamable HTTP mode with isolated per-request `McpServer` and no session storage. */
  stateless?: boolean;
  /** Idle TTL for stateful sessions in milliseconds (default 30 minutes). */
  sessionIdleTtlMs?: number;
  /** Interval in milliseconds for the unref'd idle session reaper (default 60 seconds). */
  sessionReapIntervalMs?: number;
  /** Maximum concurrent active stateful sessions (default 1000). */
  maxSessions?: number;
  /** SSE keep-alive comment heartbeat interval in milliseconds (default 15000). */
  sseKeepAliveMs?: number;
  /** Node.js `httpServer.requestTimeout` in milliseconds (default 30000). */
  requestTimeoutMs?: number;
  /** Node.js socket inactivity timeout in milliseconds (default 0 = disabled). */
  socketTimeoutMs?: number;
  /** Cloudflare Access origin JWT verification config (`teamDomain` + `audience`). */
  cloudflareAccess?: CloudflareAccessConfig;
  /** Injectable Cloudflare Access JWT verifier (primarily for deterministic unit tests). */
  cloudflareAccessVerifier?: CloudflareAccessVerifierLike;
  /** Allowed HTTP `Origin` values (enables strict matched-origin CORS and `OPTIONS /mcp` 204 without `*`). */
  allowedOrigins?: readonly string[];
  /** Allowed HTTP `Host` values (case-insensitive hostname or host:port matching). */
  allowedHosts?: readonly string[];
  /** Injectable epoch-millisecond clock for deterministic TTL and duration tests. */
  now?: () => number;
}

// Define a structure for tool configurations
export interface ToolConfig {
  name: string;
  description: string;
  schema: Record<string, z.ZodTypeAny>;
  annotations?: ToolAnnotations;
  action: (params: any) => Promise<any>;
}

export interface SessionContext {
  apiKey?: string;
  transport: StreamableHTTPServerTransport;
  lastActivityAt: number;
}

export class BaseMcpServer {
  protected server: McpServer;
  private sessions: { [sessionId: string]: SessionContext } = {};
  private httpServer: Server | null = null;
  private expressApp: Express | null = null;
  private serverName: string;
  private serverVersion: string;
  private serverMetadata: McpApplicationMetadata;
  private tools: ToolConfig[];
  private shuttingDown = false;
  private activeRequests = 0;
  private pendingInitializations = 0;
  private drainResolvers: Array<() => void> = [];
  private shutdownPromise: Promise<void> | null = null;
  private sessionReaperTimer: ReturnType<typeof setInterval> | null = null;
  private sessionIdleTtlMs: number = DEFAULT_SESSION_IDLE_TTL_MS;
  private clock: () => number = () => Date.now();

  /**
   * @brief Constructs a BaseMcpServer with the given name, tool registry, and optional version/metadata overrides.
   * @details Defaults `version` to the dynamically resolved `package.json` version and merges
   * optional `metadata` overrides with canonical `mcp-google-api` application metadata so backward
   * compatibility of `new BaseMcpServer(name, tools)` is preserved. Complexity O(tools).
   * @param name {string} Server name advertised in MCP `serverInfo`.
   * @param tools {ToolConfig[]} Initial tool configuration list.
   * @param version {string} Optional server version string (defaults to `package.json` version).
   * @param metadata {Partial<McpApplicationMetadata> | undefined} Optional application metadata overrides.
   * @satisfies REQ-001, PKG-006, DES-004, DES-036, DES-039, REQ-280, REQ-281
   */
  constructor(
    name: string,
    tools: ToolConfig[],
    version: string = PACKAGE_VERSION,
    metadata?: Partial<McpApplicationMetadata>
  ) {
    this.serverMetadata = resolveApplicationMetadata(name, metadata);
    this.serverName = this.serverMetadata.name;
    this.serverVersion = version;
    this.tools = [...tools];
    this.server = this.createMcpServer();
  }

  /**
   * @brief Replaces the active tool set for subsequent MCP sessions and stdio connections.
   * @details Used by service-mode `SIGHUP` live configuration reload so newly initialized
   * HTTP sessions expose the updated `enabledTools` allowlist without restarting the process
   * (REQ-251). Complexity O(n) in tool count.
   * @param tools {ToolConfig[]} New filtered tool configuration list.
   * @return {void}
   * @satisfies REQ-251
   */
  updateTools(tools: ToolConfig[]): void {
    this.tools = [...tools];
    Logger.info(`[${this.serverName}] Active tool set updated (${this.tools.length} tool(s)).`);
  }

  /**
   * @brief Returns the active tool definitions currently registered on this server.
   * @return {readonly ToolConfig[]} Active tool definitions.
   */
  getTools(): readonly ToolConfig[] {
    return this.tools;
  }

  /**
   * @brief Returns the currently bound HTTP host and port when listening.
   * @return {{ host: string; port: number } | null} Bound address, or null if not listening.
   */
  getBoundAddress(): { host: string; port: number } | null {
    const address = this.httpServer?.address();
    if (!address || typeof address === "string") {
      return null;
    }
    return { host: address.address, port: address.port };
  }

  /**
   * @brief Returns the active Node.js `http.Server` instance when running.
   * @details Exposed for deterministic lifecycle and timeout verification (REQ-260).
   * @return {Server | null} Active HTTP server, or null when not listening.
   * @satisfies REQ-260
   */
  getHttpServer(): Server | null {
    return this.httpServer;
  }

  /**
   * @brief Returns the active Express application instance when running.
   * @details Exposed for deterministic Express configuration verification (`x-powered-by`,
   * `trust proxy`, REQ-260).
   * @return {Express | null} Active Express application, or null when not listening.
   * @satisfies REQ-260
   */
  getExpressApp(): Express | null {
    return this.expressApp;
  }

  /**
   * @brief Returns the count of currently tracked active stateful HTTP sessions.
   * @return {number} Number of active sessions in memory.
   * @satisfies REQ-263, REQ-264
   */
  getActiveSessionCount(): number {
    return Object.keys(this.sessions).length;
  }

  /**
   * @brief Stops and clears the idle session reaper timer if active.
   * @return {void}
   * @satisfies REQ-263
   */
  private clearSessionReaper(): void {
    if (this.sessionReaperTimer !== null) {
      clearInterval(this.sessionReaperTimer);
      this.sessionReaperTimer = null;
    }
  }

  /**
   * @brief Checks whether a stateful session has exceeded the configured idle TTL.
   * @param context {SessionContext} Tracked session context.
   * @param nowMs {number} Current timestamp in epoch milliseconds.
   * @return {boolean} True when the session is idle beyond `sessionIdleTtlMs`.
   * @satisfies REQ-263
   */
  private isSessionExpired(context: SessionContext, nowMs: number): boolean {
    return this.sessionIdleTtlMs > 0 && nowMs - context.lastActivityAt >= this.sessionIdleTtlMs;
  }

  /**
   * @brief Evicts and closes all stateful HTTP sessions whose idle duration exceeds `sessionIdleTtlMs`.
   * @details Invoked periodically by the unref'd reaper and opportunistically prior to
   * session-cap enforcement on new initialize requests (REQ-263, REQ-264). Complexity O(sessions).
   * @return {number} Count of sessions evicted in this sweep.
   * @satisfies REQ-263, REQ-264
   */
  evictExpiredSessions(): number {
    if (this.sessionIdleTtlMs <= 0) {
      return 0;
    }
    const nowMs = this.clock();
    let evicted = 0;
    for (const [sessionId, context] of Object.entries(this.sessions)) {
      if (this.isSessionExpired(context, nowMs)) {
        delete this.sessions[sessionId];
        evicted += 1;
        void context.transport.close().catch(() => undefined);
        Logger.info(`[${this.serverName}] Evicted idle session: ${sessionId}`);
      }
    }
    return evicted;
  }

  /**
   * @brief Creates a dedicated `McpServer` instance with all active tools registered.
   * @details Configures `logging` and `tools` capabilities, passes full application `serverInfo`
   * (`name`, `title`, `description`, `version`, `websiteUrl`, inline PNG `icons`) and concise
   * `instructions` to `McpServer`, and registers each tool's zod-derived schema and annotations.
   * Complexity O(tools).
   * @return {McpServer} Configured MCP server instance.
   * @satisfies REQ-001, PKG-006, DES-004, DES-036, DES-039, REQ-280, REQ-281
   */
  private createMcpServer(): McpServer {
    const server = new McpServer(
      buildServerInfo(this.serverVersion, this.serverMetadata),
      {
        capabilities: { logging: {}, tools: {} },
        instructions: this.serverMetadata.instructions,
      }
    );
    this.tools.forEach((tool) => {
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: z.object(tool.schema),
          annotations: tool.annotations,
        },
        async (params: any) => tool.action(params)
      );
    });
    return server;
  }

  async connect(transport: Transport): Promise<void> {
    await this.server.connect(transport);

    // Ensure stdout is only used for JSON messages
    const originalStdoutWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = (chunk: any, encoding?: any, callback?: any) => {
      if (typeof chunk === "string" && !chunk.startsWith("{")) {
        return true; // Silently skip non-JSON messages
      }
      return originalStdoutWrite(chunk, encoding, callback);
    };

    Logger.log(`${this.serverName} connected and ready to process requests`);
  }

  /**
   * @brief Signals any waiters blocked on in-flight request drain once count hits zero.
   * @return {void}
   */
  private notifyDrainIfIdle(): void {
    if (this.activeRequests === 0 && this.drainResolvers.length > 0) {
      const resolvers = this.drainResolvers.splice(0);
      for (const resolve of resolvers) {
        resolve();
      }
    }
  }

  /**
   * @brief Waits until all in-flight non-SSE HTTP requests complete or `timeoutMs` elapses.
   * @details Bounded by a timer with `.unref()` so a hung request never blocks shutdown
   * indefinitely (REQ-247).
   * @param timeoutMs {number} Maximum drain wait in milliseconds.
   * @return {Promise<boolean>} True if drained cleanly; false if timed out.
   * @satisfies REQ-247
   */
  private waitForRequestDrain(timeoutMs: number): Promise<boolean> {
    if (this.activeRequests === 0) {
      return Promise.resolve(true);
    }
    const effectiveTimeout = Math.max(0, timeoutMs);
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const onDrained = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        const index = this.drainResolvers.indexOf(onDrained);
        if (index >= 0) {
          this.drainResolvers.splice(index, 1);
        }
        resolve(false);
      }, effectiveTimeout);
      timer.unref?.();
      this.drainResolvers.push(onDrained);
    });
  }

  /**
   * @brief Starts the Streamable HTTP listener and resolves once it is accepting connections.
   * @details Configures Express for local reverse-proxy and Cloudflare Tunnel interoperability
   * (`x-powered-by` disabled, `trust proxy` set to `"loopback"`, `keepAliveTimeout` >= 95s,
   * `headersTimeout` > `keepAliveTimeout`, `requestTimeout` 30s, socket inactivity timeout 0,
   * explicit SSE keep-alive heartbeats at 15s, REQ-260, REQ-265), exposes `GET /health`
   * unconditionally with `Cache-Control: no-store` (200 ok / 503 shutting_down, REQ-262),
   * enforces optional Origin/Host allowlisting with strict matched-origin CORS and `OPTIONS /mcp`
   * 204 without `*` (REQ-268), verifies optional Cloudflare Access `Cf-Access-Jwt-Assertion`
   * JWTs on `/mcp` returning 401 JSON with `WWW-Authenticate: Bearer` and `no-store` (DES-035,
   * REQ-267), logs redacted `/mcp` request summaries including `CF-Ray`, client IP, and Access
   * email (REQ-266), enforces idle session TTL eviction via an unref'd reaper (REQ-263) and a
   * bounded active session cap returning 503 `-32000` (REQ-264), and supports selectable
   * stateful or `--stateless` per-request isolated MCP transports (DES-036, REQ-269).
   * Default host is loopback `127.0.0.1` (REQ-008); pass `0.0.0.0` to bind all interfaces.
   * @param port {number} TCP port to listen on (1-65535; 0 for ephemeral in tests).
   * @param host {string} Bind address; defaults to `127.0.0.1`.
   * @param options {BaseMcpServerHttpOptions} Optional transport, Cloudflare Access, CORS, and timeout settings.
   * @return {Promise<void>} Resolves when listening; rejects with the listen error.
   * @throws {Error} Rejects when option validation fails or the HTTP listener emits an error.
   * @satisfies DES-005, DES-035, DES-036, DES-039, REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007, REQ-008, REQ-016, REQ-017, REQ-018, REQ-095, REQ-246, REQ-247, REQ-260, REQ-261, REQ-262, REQ-263, REQ-264, REQ-265, REQ-266, REQ-267, REQ-268, REQ-269, REQ-282, REQ-283, REQ-284, REQ-285, REQ-286, REQ-287
   */
  async startHttpServer(
    port: number,
    host: string = "127.0.0.1",
    options: BaseMcpServerHttpOptions = {}
  ): Promise<void> {
    this.clearSessionReaper();
    this.shuttingDown = false;
    this.activeRequests = 0;
    this.pendingInitializations = 0;

    const stateless = options.stateless ?? false;
    const sessionIdleTtlMs = options.sessionIdleTtlMs ?? DEFAULT_SESSION_IDLE_TTL_MS;
    const sessionReapIntervalMs = options.sessionReapIntervalMs ?? DEFAULT_SESSION_REAP_INTERVAL_MS;
    const maxSessions = options.maxSessions ?? DEFAULT_MAX_SESSIONS;
    const sseKeepAliveMs = options.sseKeepAliveMs ?? DEFAULT_SSE_KEEP_ALIVE_MS;
    const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_HTTP_REQUEST_TIMEOUT_MS;
    const socketTimeoutMs = options.socketTimeoutMs ?? DEFAULT_HTTP_SOCKET_TIMEOUT_MS;
    const now = options.now ?? (() => Date.now());
    this.sessionIdleTtlMs = sessionIdleTtlMs;
    this.clock = now;

    const allowedOrigins = options.allowedOrigins ? parseAllowedOrigins(options.allowedOrigins) : [];
    const allowedHosts = options.allowedHosts ? parseAllowedHosts(options.allowedHosts) : [];
    const allowedOriginsSet = new Set(allowedOrigins);
    const allowedHostsSet = new Set(allowedHosts);
    const cfVerifier: CloudflareAccessVerifierLike | null =
      options.cloudflareAccessVerifier ??
      (options.cloudflareAccess
        ? new CloudflareAccessVerifier({
            teamDomain: options.cloudflareAccess.teamDomain,
            audience: options.cloudflareAccess.audience,
            now,
          })
        : null);

    const app = express();
    this.expressApp = app;

    // Reverse-proxy interoperability and header hardening (REQ-260).
    app.disable("x-powered-by");
    app.set("trust proxy", "loopback");

    // Health probe endpoint registered ahead of auth, Origin/Host, and soft-shutdown gates (REQ-262, REQ-267).
    app.get("/health", (_req: Request, res: Response) => {
      res.setHeader("Cache-Control", "no-store");
      if (this.shuttingDown) {
        res.setHeader("Connection", "close");
        res.status(503).json({ status: "shutting_down" });
        return;
      }
      res.status(200).json({ status: "ok" });
    });

    // Soft-shutdown admission gate and in-flight request tracker (REQ-246, REQ-247).
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (this.shuttingDown) {
        res.setHeader("Connection", "close");
        res.status(503).json({
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message: "Server is shutting down",
          },
          id: null,
        });
        return;
      }

      // Long-lived GET SSE streams are torn down when transports close; track
      // request/response traffic (POST/DELETE/etc.) for graceful drain.
      const trackForDrain = req.method !== "GET";
      if (trackForDrain) {
        this.activeRequests += 1;
        let finished = false;
        const onDone = () => {
          if (finished) return;
          finished = true;
          this.activeRequests = Math.max(0, this.activeRequests - 1);
          this.notifyDrainIfIdle();
        };
        res.once("finish", onDone);
        res.once("close", onDone);
      }
      next();
    });

    // Public MCP discovery and icon endpoints registered ahead of /mcp auth and Origin/Host middleware (REQ-282..REQ-287).
    const handleServerCard = (req: Request, res: Response): void => {
      const card = buildServerCard({
        version: this.serverVersion,
        metadata: this.serverMetadata,
        hostHeader: readTrimmedHeader(req, "host"),
        protocol: req.protocol,
        cloudflareAccessActive: cfVerifier !== null,
      });
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.setHeader("Vary", "Host, X-Forwarded-Proto");
      res.status(200).send(JSON.stringify(card));
    };
    app.get("/.well-known/mcp/server-card.json", handleServerCard);
    app.get("/.well-known/mcp.json", handleServerCard);

    app.get("/manifest.webmanifest", (_req: Request, res: Response) => {
      const manifest = buildWebAppManifest(this.serverMetadata);
      res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.status(200).send(JSON.stringify(manifest));
    });

    const sendEmbeddedIcon = (res: Response, filename: string, expectedPath?: string): void => {
      const asset = getIconAsset(filename);
      if (!asset || (expectedPath !== undefined && asset.path !== expectedPath)) {
        res.setHeader("Cache-Control", "no-store");
        res.status(404).json({ error: "Not Found" });
        return;
      }
      res.setHeader("Content-Type", asset.mimeType);
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Length", String(asset.data.length));
      res.status(200).send(asset.data);
    };

    app.get("/favicon.ico", (_req: Request, res: Response) => {
      sendEmbeddedIcon(res, "favicon.ico", "/favicon.ico");
    });
    app.get("/apple-touch-icon.png", (_req: Request, res: Response) => {
      sendEmbeddedIcon(res, "apple-touch-icon.png", "/apple-touch-icon.png");
    });
    app.get("/icons/:filename", (req: Request, res: Response) => {
      const rawParam = req.params.filename;
      const filename = typeof rawParam === "string" ? rawParam : "";
      sendEmbeddedIcon(res, filename, `/icons/${filename}`);
    });

    // Redacted /mcp request summary logging with Cloudflare metadata (REQ-266, DES-016).
    app.use("/mcp", (req: Request, res: Response, next: NextFunction) => {
      const startedAt = now();
      let logged = false;
      const emitSummary = () => {
        if (logged) {
          return;
        }
        logged = true;
        const durationMs = Math.max(0, Math.round(now() - startedAt));
        const responseSessionHeader = res.getHeader("mcp-session-id");
        const responseSessionId =
          typeof responseSessionHeader === "string"
            ? responseSessionHeader
            : Array.isArray(responseSessionHeader)
              ? responseSessionHeader[0]
              : undefined;
        const locals = res.locals as { cfAccessEmail?: string; initializedSessionId?: string };
        const sessionId = sanitizeLogField(
          readSessionIdHeader(req) ?? locals.initializedSessionId ?? responseSessionId ?? (stateless ? "stateless" : undefined)
        );
        const cfRay = sanitizeLogField(readTrimmedHeader(req, "cf-ray"));
        const clientIp = sanitizeLogField(readTrimmedHeader(req, "cf-connecting-ip") ?? req.ip);
        const accessEmail = sanitizeLogField(
          locals.cfAccessEmail ?? readTrimmedHeader(req, "cf-access-authenticated-user-email")
        );
        Logger.info(
          `[${this.serverName}] ${req.method} /mcp status=${res.statusCode} durationMs=${durationMs} sessionId=${sessionId} cfRay=${cfRay} clientIp=${clientIp} accessEmail=${accessEmail}`
        );
      };
      res.once("finish", emitSummary);
      res.once("close", emitSummary);
      next();
    });

    // Strict Host/Origin allowlisting and matched-origin CORS on /mcp (REQ-268).
    if (allowedHostsSet.size > 0 || allowedOriginsSet.size > 0) {
      app.use("/mcp", (req: Request, res: Response, next: NextFunction) => {
        if (allowedHostsSet.size > 0) {
          const hostHeader = readTrimmedHeader(req, "host")?.toLowerCase();
          if (!hostHeader || !allowedHostsSet.has(hostHeader)) {
            res.setHeader("Cache-Control", "no-store");
            res.status(403).json({
              jsonrpc: "2.0",
              error: {
                code: -32000,
                message: "Forbidden: Untrusted Host header",
              },
              id: null,
            });
            return;
          }
        }

        if (allowedOriginsSet.size > 0) {
          const rawOrigin = readTrimmedHeader(req, "origin");
          if (rawOrigin !== undefined) {
            const normalizedOrigin = normalizeRequestOrigin(rawOrigin);
            if (!normalizedOrigin || !allowedOriginsSet.has(normalizedOrigin)) {
              res.setHeader("Cache-Control", "no-store");
              res.status(403).json({
                jsonrpc: "2.0",
                error: {
                  code: -32000,
                  message: "Forbidden: Untrusted Origin header",
                },
                id: null,
              });
              return;
            }
            res.setHeader("Access-Control-Allow-Origin", normalizedOrigin);
            res.setHeader("Vary", "Origin");
            res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
            if (req.method === "OPTIONS") {
              res.setHeader(
                "Access-Control-Allow-Methods",
                stateless ? "POST, OPTIONS" : "GET, POST, DELETE, OPTIONS"
              );
              res.setHeader("Access-Control-Allow-Headers", CORS_ALLOWED_HEADERS);
              res.setHeader("Access-Control-Max-Age", "600");
              res.status(204).end();
              return;
            }
          } else if (req.method === "OPTIONS") {
            res.setHeader("Cache-Control", "no-store");
            res.status(403).json({
              jsonrpc: "2.0",
              error: {
                code: -32000,
                message: "Forbidden: Missing Origin header",
              },
              id: null,
            });
            return;
          }
        }

        next();
      });
    }

    // Origin-side Cloudflare Access JWT verification on /mcp (DES-035, REQ-267).
    if (cfVerifier !== null) {
      app.use("/mcp", async (req: Request, res: Response, next: NextFunction) => {
        try {
          const token = extractCloudflareAccessJwt(req.headers);
          if (!token) {
            res.setHeader("Cache-Control", "no-store");
            res.setHeader("WWW-Authenticate", 'Bearer error="invalid_token"');
            res.status(401).json({
              jsonrpc: "2.0",
              error: {
                code: -32000,
                message: "Unauthorized: Missing Cf-Access-Jwt-Assertion header",
              },
              id: null,
            });
            return;
          }
          const verification = await cfVerifier.verify(token);
          if (!verification.ok) {
            Logger.warn(`[${this.serverName}] Cloudflare Access JWT verification failed: ${verification.reason}`);
            res.setHeader("Cache-Control", "no-store");
            res.setHeader("WWW-Authenticate", 'Bearer error="invalid_token"');
            res.status(401).json({
              jsonrpc: "2.0",
              error: {
                code: -32000,
                message: "Unauthorized: Invalid Cloudflare Access JWT",
              },
              id: null,
            });
            return;
          }
          if (verification.email) {
            (res.locals as { cfAccessEmail?: string }).cfAccessEmail = verification.email;
          }
          next();
        } catch (error: unknown) {
          next(error);
        }
      });
    }

    // Bounded JSON parser and JSON-RPC error responder for malformed payloads (REQ-261).
    app.use(express.json({ limit: DEFAULT_HTTP_JSON_BODY_LIMIT }));
    app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
      const parserError = classifyBodyParserError(err);
      if (parserError === "parse") {
        res.status(400).json({
          jsonrpc: "2.0",
          error: {
            code: -32700,
            message: "Parse error: Invalid JSON",
          },
          id: null,
        });
        return;
      }
      if (parserError === "too-large") {
        res.status(413).json({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message: "Payload Too Large",
          },
          id: null,
        });
        return;
      }
      next(err);
    });

    // Handle POST requests for client-to-server communication (DES-036, REQ-002, REQ-003, REQ-006, REQ-261, REQ-263..REQ-265, REQ-269).
    app.post("/mcp", async (req: Request, res: Response) => {
      try {
        const apiKeyManager = ApiKeyManager.getInstance();

        if (stateless) {
          // Stateless mode: isolated per-request McpServer & transport, zero server-side session storage (DES-036, REQ-269).
          const requestServer = this.createMcpServer();
          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: undefined,
            keepAliveMs: sseKeepAliveMs,
          });
          let cleanedUp = false;
          const cleanup = () => {
            if (cleanedUp) {
              return;
            }
            cleanedUp = true;
            void transport.close().catch(() => undefined);
            void requestServer.close().catch(() => undefined);
          };
          res.once("close", cleanup);
          try {
            await requestServer.connect(transport);
            const effectiveApiKey = apiKeyManager.getApiKey(req, undefined);
            await runWithContext({ apiKey: effectiveApiKey, sessionId: undefined }, async () => {
              await transport.handleRequest(req, res, req.body);
            });
            if (res.writableEnded) {
              cleanup();
            }
          } catch (error: unknown) {
            cleanup();
            throw error;
          }
          return;
        }

        const sessionId = readSessionIdHeader(req);
        let context: SessionContext;

        // Only explicit X-Google-Maps-API-Key header sets or overwrites session keys (REQ-006, REQ-016, REQ-017).
        const headerApiKey = apiKeyManager.getHeaderApiKey(req);

        Logger.debug(`${this.serverName} API key received from request context`);

        if (sessionId) {
          const existing = this.sessions[sessionId];
          if (!existing || this.isSessionExpired(existing, now())) {
            if (existing) {
              delete this.sessions[sessionId];
              void existing.transport.close().catch(() => undefined);
              Logger.info(`[${this.serverName}] Evicted idle session on access: ${sessionId}`);
            }
            res.status(404).json({
              jsonrpc: "2.0",
              error: {
                code: -32001,
                message: "Session not found",
              },
              id: null,
            });
            return;
          }
          existing.lastActivityAt = now();
          context = existing;
          if (headerApiKey) {
            context.apiKey = headerApiKey;
          }
        } else if (isInitializeRequest(req.body)) {
          // Opportunistically reap expired sessions before enforcing maxSessions cap (REQ-263, REQ-264).
          this.evictExpiredSessions();
          if (Object.keys(this.sessions).length + this.pendingInitializations >= maxSessions) {
            res.setHeader("Cache-Control", "no-store");
            res.status(503).json({
              jsonrpc: "2.0",
              error: {
                code: -32000,
                message: "Server busy: maximum active sessions reached",
              },
              id: null,
            });
            return;
          }

          this.pendingInitializations += 1;
          try {
            // New initialization request (REQ-002, REQ-265).
            const transport = new StreamableHTTPServerTransport({
              sessionIdGenerator: () => randomUUID(),
              keepAliveMs: sseKeepAliveMs,
              onsessioninitialized: (initializedSessionId) => {
                this.sessions[initializedSessionId] = context;
                (res.locals as { initializedSessionId?: string }).initializedSessionId = initializedSessionId;
                Logger.log(`[${this.serverName}] New session initialized: ${initializedSessionId}`);
              },
            });

            // Store only explicit header API key so keyless sessions inherit live default reloads (REQ-006, REQ-251).
            context = {
              transport,
              apiKey: headerApiKey,
              lastActivityAt: now(),
            };

            // Clean up transport when closed (REQ-005).
            transport.onclose = () => {
              if (transport.sessionId) {
                delete this.sessions[transport.sessionId];
                Logger.log(`[${this.serverName}] Session closed: ${transport.sessionId}`);
              }
            };

            const sessionServer = this.createMcpServer();
            await sessionServer.connect(transport);

            const effectiveApiKey = apiKeyManager.getApiKey(req, context.apiKey);
            await runWithContext({ apiKey: effectiveApiKey, sessionId: undefined }, async () => {
              await context.transport.handleRequest(req, res, req.body);
            });
          } finally {
            this.pendingInitializations = Math.max(0, this.pendingInitializations - 1);
          }
          return;
        } else {
          // Non-initialize request missing mcp-session-id (REQ-003).
          res.status(400).json({
            jsonrpc: "2.0",
            error: {
              code: -32000,
              message: "Bad Request: No valid session ID provided",
            },
            id: null,
          });
          return;
        }

        // Resolve effective API key (header -> session -> live default; ignores Authorization) (DES-005, REQ-017, REQ-018).
        const effectiveApiKey = apiKeyManager.getApiKey(req, context.apiKey);
        await runWithContext({ apiKey: effectiveApiKey, sessionId }, async () => {
          await context.transport.handleRequest(req, res, req.body);
        });
      } catch (error: unknown) {
        Logger.error(`[${this.serverName}] Unhandled error in POST /mcp:`, error);
        if (!res.headersSent) {
          res.status(500).json({
            jsonrpc: "2.0",
            error: {
              code: -32603,
              message: "Internal server error",
            },
            id: null,
          });
        } else if (!res.writableEnded) {
          res.end();
        }
      }
    });

    // Reusable handler for GET and DELETE requests (REQ-004, REQ-006, REQ-007, REQ-261, REQ-263, REQ-269).
    const handleSessionRequest = async (req: Request, res: Response) => {
      try {
        if (stateless) {
          res.setHeader("Allow", allowedOriginsSet.size > 0 ? "POST, OPTIONS" : "POST");
          res.status(405).json({
            jsonrpc: "2.0",
            error: {
              code: -32000,
              message: "Method Not Allowed: Session streaming and deletion are disabled in stateless mode",
            },
            id: null,
          });
          return;
        }

        const sessionId = readSessionIdHeader(req);
        if (!sessionId) {
          res.status(400).json({
            jsonrpc: "2.0",
            error: {
              code: -32000,
              message: "Bad Request: Missing mcp-session-id header",
            },
            id: null,
          });
          return;
        }

        const context = this.sessions[sessionId];
        if (!context || this.isSessionExpired(context, now())) {
          if (context) {
            delete this.sessions[sessionId];
            void context.transport.close().catch(() => undefined);
            Logger.info(`[${this.serverName}] Evicted idle session on access: ${sessionId}`);
          }
          res.status(404).json({
            jsonrpc: "2.0",
            error: {
              code: -32001,
              message: "Session not found",
            },
            id: null,
          });
          return;
        }

        context.lastActivityAt = now();

        // Update session API key only when an explicit X-Google-Maps-API-Key header is supplied (REQ-006, REQ-017).
        const apiKeyManager = ApiKeyManager.getInstance();
        const headerApiKey = apiKeyManager.getHeaderApiKey(req);
        if (headerApiKey) {
          context.apiKey = headerApiKey;
        }

        const effectiveApiKey = apiKeyManager.getApiKey(req, context.apiKey);
        await runWithContext({ apiKey: effectiveApiKey, sessionId }, async () => {
          await context.transport.handleRequest(req, res);
        });
      } catch (error: unknown) {
        Logger.error(`[${this.serverName}] Unhandled error in ${req.method} /mcp:`, error);
        if (!res.headersSent) {
          res.status(500).json({
            jsonrpc: "2.0",
            error: {
              code: -32603,
              message: "Internal server error",
            },
            id: null,
          });
        } else if (!res.writableEnded) {
          res.end();
        }
      }
    };

    // Handle GET requests for server-to-client notifications via SSE
    app.get("/mcp", handleSessionRequest);

    // Handle DELETE requests for session termination
    app.delete("/mcp", handleSessionRequest);

    // Reject unsupported HTTP methods on /mcp with 405 JSON and Allow header (REQ-261, REQ-268).
    const allowMethodsHeader = stateless
      ? allowedOriginsSet.size > 0
        ? "POST, OPTIONS"
        : "POST"
      : allowedOriginsSet.size > 0
        ? "GET, POST, DELETE, OPTIONS"
        : "GET, POST, DELETE";
    app.all("/mcp", (_req: Request, res: Response) => {
      res.setHeader("Allow", allowMethodsHeader);
      res.status(405).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message: "Method Not Allowed",
        },
        id: null,
      });
    });

    // Catch-all 404 JSON response with Cache-Control: no-store for unknown routes (REQ-261).
    app.use((_req: Request, res: Response) => {
      res.setHeader("Cache-Control", "no-store");
      res.status(404).json({
        error: "Not Found",
      });
    });

    // Final fallback Express error handler preventing HTML stack responses or unhandled rejections (REQ-261).
    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      Logger.error(`[${this.serverName}] Unhandled HTTP middleware error:`, err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: "Internal server error",
          },
          id: null,
        });
      }
    });

    const displayHost = host === "0.0.0.0" ? "localhost" : host;
    await new Promise<void>((resolve, reject) => {
      this.httpServer = app.listen(port, host, () => {
        const bound = this.getBoundAddress();
        const effectivePort = bound?.port ?? port;
        Logger.log(
          `[${this.serverName}] HTTP server listening on ${host}:${effectivePort} (mode=${stateless ? "stateless" : "stateful"})`
        );
        Logger.log(`[${this.serverName}] MCP endpoint available at http://${displayHost}:${effectivePort}/mcp`);
        resolve();
      });
      this.httpServer.keepAliveTimeout = DEFAULT_HTTP_KEEP_ALIVE_TIMEOUT_MS;
      this.httpServer.headersTimeout = DEFAULT_HTTP_HEADERS_TIMEOUT_MS;
      this.httpServer.requestTimeout = requestTimeoutMs;
      this.httpServer.setTimeout(socketTimeoutMs);
      this.httpServer.on("error", (error: Error) => reject(error));
    });

    // Start unref'd idle session reaper for stateful mode (REQ-263).
    if (!stateless && sessionIdleTtlMs > 0) {
      const effectiveReapInterval = Math.min(sessionReapIntervalMs, Math.max(10, Math.floor(sessionIdleTtlMs / 2)));
      this.sessionReaperTimer = setInterval(() => {
        this.evictExpiredSessions();
      }, effectiveReapInterval);
      this.sessionReaperTimer.unref?.();
    }
  }

  async startStdio(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.connect(transport);
  }

  /**
   * @brief Performs bounded HTTP soft-shutdown: reject new traffic, drain active requests, close transports and sockets.
   * @details Idempotent: concurrent or repeated invocations share the active shutdown promise
   * or return immediately when already stopped. Sequence (REQ-096, REQ-246, REQ-247):
   * 1. Mark `shuttingDown = true` so new `/mcp` requests receive HTTP 503 with `Connection: close`.
   * 2. Stop accepting new TCP connections (`server.close`) and close idle keep-alive sockets (`closeIdleConnections`).
   * 3. Wait for in-flight HTTP requests to drain up to `timeoutMs` (default 10s).
   * 4. Close all active MCP session transports (`transport.close()`).
   * 5. Force-close any remaining open sockets (`closeAllConnections`) and await socket close.
   * @param options {StopHttpServerOptions} Optional bounded drain timeout override.
   * @return {Promise<void>} Resolves once the listener has closed; rejects when `server.close` errors.
   * @throws {Error} Rejects with the `server.close` error.
   * @satisfies REQ-096, REQ-246, REQ-247
   */
  async stopHttpServer(options: StopHttpServerOptions = {}): Promise<void> {
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }
    const server = this.httpServer;
    if (!server) {
      Logger.warn(`[${this.serverName}] HTTP server is not running or already stopped.`);
      return;
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_SHUTDOWN_TIMEOUT_MS;
    this.shuttingDown = true;
    this.clearSessionReaper();

    const runShutdown = async (): Promise<void> => {
      // Stop accepting new TCP connections immediately and drop idle keep-alive sockets (REQ-246).
      const closePromise = new Promise<void>((resolve, reject) => {
        server.close((err: Error | undefined) => {
          if (err) {
            Logger.error(`[${this.serverName}] Error stopping HTTP server:`, err);
            reject(err);
            return;
          }
          resolve();
        });
      });
      server.closeIdleConnections?.();

      // Drain in-flight HTTP requests up to the bounded timeout (REQ-247).
      const drained = await this.waitForRequestDrain(timeoutMs);
      if (!drained) {
        Logger.warn(
          `[${this.serverName}] Soft-shutdown drain timed out after ${timeoutMs}ms with ${this.activeRequests} active request(s).`
        );
      }

      // Close every active MCP session transport (REQ-247).
      const closingSessions = Object.values(this.sessions);
      this.sessions = {};
      await Promise.allSettled(closingSessions.map((context) => context.transport.close()));
      if (closingSessions.length > 0) {
        Logger.log(`[${this.serverName}] All transports closed.`);
      }

      // Close pooled Places API (New) gRPC channels after draining requests and transports (REQ-096, REQ-247).
      await closePlacesClientPool().catch(() => undefined);

      // Force-close any remaining connections (e.g. SSE streams or stuck sockets) (REQ-247).
      server.closeAllConnections?.();

      try {
        await closePromise;
        Logger.log(`[${this.serverName}] HTTP server stopped.`);
      } finally {
        this.clearSessionReaper();
        this.httpServer = null;
        this.expressApp = null;
        this.shuttingDown = false;
        this.shutdownPromise = null;
      }
    };

    this.shutdownPromise = runShutdown();
    return this.shutdownPromise;
  }
}
