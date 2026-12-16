import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { isInitializeRequest, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import express, { NextFunction, Request, Response } from "express";
import { Server } from "http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Logger } from "../index.js";
import { ApiKeyManager } from "../utils/apiKeyManager.js";
import { runWithContext } from "../utils/requestContext.js";

const VERSION = "0.0.1";

/** Default bounded drain timeout during HTTP soft-shutdown (ms). */
export const DEFAULT_HTTP_SHUTDOWN_TIMEOUT_MS = 10_000;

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
   * @details Builds the Express app with soft-shutdown admission control (HTTP 503 +
   * `Connection: close` while shutting down, REQ-246) and `/mcp` POST/GET/DELETE handlers,
   * then wraps `app.listen` in a Promise that resolves from the listen callback and rejects
   * on the server `error` event (e.g. EADDRINUSE). Default host is loopback `127.0.0.1`
   * (REQ-008); pass `0.0.0.0` to bind all interfaces.
   * @param port {number} TCP port to listen on (1-65535; 0 for ephemeral in tests).
   * @param host {string} Bind address; defaults to `127.0.0.1`.
   * @return {Promise<void>} Resolves when listening; rejects with the listen error.
   * @throws {Error} Rejects when the HTTP listener emits an error (port in use, permission denied).
   * @satisfies REQ-008, REQ-095, REQ-246, REQ-247
   */
  async startHttpServer(port: number, host: string = "127.0.0.1"): Promise<void> {
    this.shuttingDown = false;
    this.activeRequests = 0;
    const app = express();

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

    app.use(express.json());

    // Handle POST requests for client-to-server communication
    app.post("/mcp", async (req: Request, res: Response) => {
      const sessionId = req.headers["mcp-session-id"] as string | undefined;
      let context: SessionContext;

      // Extract API key from headers if provided
      const apiKeyManager = ApiKeyManager.getInstance();
      const requestApiKey = apiKeyManager.getApiKey(req, sessionId ? this.sessions[sessionId]?.apiKey : undefined);

      Logger.debug(`${this.serverName} API key received from request context`);

      if (sessionId && this.sessions[sessionId]) {
        // Reuse existing session
        context = this.sessions[sessionId];
        // Update API key if provided in this request
        if (requestApiKey) {
          context.apiKey = requestApiKey;
        }
      } else if (!sessionId && isInitializeRequest(req.body)) {
        // New initialization request
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (initializedSessionId) => {
            this.sessions[initializedSessionId] = context;
            Logger.log(`[${this.serverName}] New session initialized: ${initializedSessionId}`);
          },
        });

        // Create session context
        context = {
          transport,
          apiKey: requestApiKey,
        };

        // Clean up transport when closed
        transport.onclose = () => {
          if (transport.sessionId) {
            delete this.sessions[transport.sessionId];
            Logger.log(`[${this.serverName}] Session closed: ${transport.sessionId}`);
          }
        };

        const sessionServer = this.createMcpServer();
        await sessionServer.connect(transport);
      } else {
        // Invalid request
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

      // Run the request handler with the API key in context
      await runWithContext({ apiKey: context.apiKey, sessionId }, async () => {
        await context.transport.handleRequest(req, res, req.body);
      });
    });

    // Reusable handler for GET and DELETE requests
    const handleSessionRequest = async (req: Request, res: Response) => {
      const sessionId = req.headers["mcp-session-id"] as string | undefined;
      if (!sessionId || !this.sessions[sessionId]) {
        res.status(400).send("Invalid or missing session ID");
        return;
      }

      const context = this.sessions[sessionId];

      // Check for updated API key in headers
      const apiKeyManager = ApiKeyManager.getInstance();
      const requestApiKey = apiKeyManager.getApiKey(req, context.apiKey);
      if (requestApiKey) {
        context.apiKey = requestApiKey;
      }

      // Run the request handler with the API key in context
      await runWithContext({ apiKey: context.apiKey, sessionId }, async () => {
        await context.transport.handleRequest(req, res);
      });
    };

    // Handle GET requests for server-to-client notifications via SSE
    app.get("/mcp", handleSessionRequest);

    // Handle DELETE requests for session termination
    app.delete("/mcp", handleSessionRequest);

    const displayHost = host === "0.0.0.0" ? "localhost" : host;
    await new Promise<void>((resolve, reject) => {
      this.httpServer = app.listen(port, host, () => {
        const bound = this.getBoundAddress();
        const effectivePort = bound?.port ?? port;
        Logger.log(`[${this.serverName}] HTTP server listening on ${host}:${effectivePort}`);
        Logger.log(`[${this.serverName}] MCP endpoint available at http://${displayHost}:${effectivePort}/mcp`);
        resolve();
      });
      this.httpServer!.on("error", (error: Error) => reject(error));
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
        this.shuttingDown = false;
        this.shutdownPromise = null;
      }
    };

    this.shutdownPromise = runShutdown();
    return this.shutdownPromise;
  }
}
