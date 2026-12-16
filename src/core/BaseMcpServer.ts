import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { isInitializeRequest, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import express, { Express, NextFunction, Request, Response } from "express";
import { Server } from "http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Logger } from "../index.js";
import { ApiKeyManager } from "../utils/apiKeyManager.js";
import { runWithContext } from "../utils/requestContext.js";

const VERSION = "0.0.1";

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

/** Maximum accepted JSON request body size for `/mcp` requests (REQ-261). */
const DEFAULT_HTTP_JSON_BODY_LIMIT = "4mb";

/**
 * @brief Extracts a trimmed, non-empty `mcp-session-id` header value from an HTTP request.
 * @details Handles string and array header representations, treating blank values as absent.
 * Complexity O(1).
 * @param req {Request} Incoming HTTP request.
 * @return {string | undefined} Trimmed session identifier, or undefined when missing/blank.
 * @satisfies REQ-003, REQ-004
 */
function readSessionIdHeader(req: Request): string | undefined {
  const raw = req.headers["mcp-session-id"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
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
}

export class BaseMcpServer {
  protected server: McpServer;
  private sessions: { [sessionId: string]: SessionContext } = {};
  private httpServer: Server | null = null;
  private expressApp: Express | null = null;
  private serverName: string;
  private tools: ToolConfig[];
  private shuttingDown = false;
  private activeRequests = 0;
  private drainResolvers: Array<() => void> = [];
  private shutdownPromise: Promise<void> | null = null;

  constructor(name: string, tools: ToolConfig[]) {
    this.serverName = name;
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

  private createMcpServer(): McpServer {
    const server = new McpServer(
      { name: this.serverName, version: VERSION },
      { capabilities: { logging: {}, tools: {} } }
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
   * @details Configures Express for local reverse-proxy interoperability (`x-powered-by` disabled,
   * `trust proxy` set to `"loopback"`, `keepAliveTimeout` >= 95s and `headersTimeout` >
   * `keepAliveTimeout`, REQ-260), exposes `GET /health` with `Cache-Control: no-store` (200 ok /
   * 503 shutting_down, REQ-262), enforces soft-shutdown admission control (HTTP 503 +
   * `Connection: close`, REQ-246), parses JSON bodies with 4MB limit and JSON error responses
   * (400 `-32700`, 405 with `Allow: GET, POST, DELETE`, 404 with `Cache-Control: no-store`,
   * caught async 500 `-32603`, REQ-261), and routes `/mcp` POST/GET/DELETE with distinct 400
   * (missing session ID) vs 404 (`-32001` unknown/expired session ID) handling (REQ-003, REQ-004).
   * Default host is loopback `127.0.0.1` (REQ-008); pass `0.0.0.0` to bind all interfaces.
   * @param port {number} TCP port to listen on (1-65535; 0 for ephemeral in tests).
   * @param host {string} Bind address; defaults to `127.0.0.1`.
   * @return {Promise<void>} Resolves when listening; rejects with the listen error.
   * @throws {Error} Rejects when the HTTP listener emits an error (port in use, permission denied).
   * @satisfies DES-005, REQ-002, REQ-003, REQ-004, REQ-005, REQ-006, REQ-007, REQ-008, REQ-016, REQ-017, REQ-018, REQ-095, REQ-246, REQ-247, REQ-260, REQ-261, REQ-262
   */
  async startHttpServer(port: number, host: string = "127.0.0.1"): Promise<void> {
    this.shuttingDown = false;
    this.activeRequests = 0;
    const app = express();
    this.expressApp = app;

    // Reverse-proxy interoperability and header hardening (REQ-260).
    app.disable("x-powered-by");
    app.set("trust proxy", "loopback");

    // Health probe endpoint registered ahead of soft-shutdown JSON-RPC gate (REQ-262).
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

    // Handle POST requests for client-to-server communication (REQ-002, REQ-003, REQ-006, REQ-261).
    app.post("/mcp", async (req: Request, res: Response) => {
      try {
        const sessionId = readSessionIdHeader(req);
        let context: SessionContext;

        // Only explicit X-Google-Maps-API-Key header sets or overwrites session keys (REQ-006, REQ-016, REQ-017).
        const apiKeyManager = ApiKeyManager.getInstance();
        const headerApiKey = apiKeyManager.getHeaderApiKey(req);

        Logger.debug(`${this.serverName} API key received from request context`);

        if (sessionId) {
          const existing = this.sessions[sessionId];
          if (!existing) {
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
          context = existing;
          if (headerApiKey) {
            context.apiKey = headerApiKey;
          }
        } else if (isInitializeRequest(req.body)) {
          // New initialization request (REQ-002).
          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (initializedSessionId) => {
              this.sessions[initializedSessionId] = context;
              Logger.log(`[${this.serverName}] New session initialized: ${initializedSessionId}`);
            },
          });

          // Store only explicit header API key so keyless sessions inherit live default reloads (REQ-006, REQ-251).
          context = {
            transport,
            apiKey: headerApiKey,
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

    // Reusable handler for GET and DELETE requests (REQ-004, REQ-006, REQ-007, REQ-261).
    const handleSessionRequest = async (req: Request, res: Response) => {
      try {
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
        if (!context) {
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

    // Reject unsupported HTTP methods on /mcp with 405 JSON and Allow header (REQ-261).
    app.all("/mcp", (_req: Request, res: Response) => {
      res.setHeader("Allow", "GET, POST, DELETE");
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
        Logger.log(`[${this.serverName}] HTTP server listening on ${host}:${effectivePort}`);
        Logger.log(`[${this.serverName}] MCP endpoint available at http://${displayHost}:${effectivePort}/mcp`);
        resolve();
      });
      this.httpServer.keepAliveTimeout = DEFAULT_HTTP_KEEP_ALIVE_TIMEOUT_MS;
      this.httpServer.headersTimeout = DEFAULT_HTTP_HEADERS_TIMEOUT_MS;
      this.httpServer.on("error", (error: Error) => reject(error));
    });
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

      // Force-close any remaining connections (e.g. SSE streams or stuck sockets) (REQ-247).
      server.closeAllConnections?.();

      try {
        await closePromise;
        Logger.log(`[${this.serverName}] HTTP server stopped.`);
      } finally {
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
