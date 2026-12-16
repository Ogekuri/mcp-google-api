/**
 * @file serviceRuntime.ts
 * @brief Unattended systemd service runtime loop: HTTP serving, OS signals, live SIGHUP reload, and fatal error containment.
 * @details Coordinates `BaseMcpServer`, `Logger`, `ApiKeyManager`, and `ServiceUpdater`
 * for `mcp-google-api start --service` / `run --service` (PRJ-030, DES-033,
 * REQ-248..REQ-252). Handles:
 * - Idempotent `SIGTERM` and `SIGINT` soft-shutdown exiting 0 (REQ-249).
 * - Serialized `SIGHUP` live configuration reload validated strictly via
 *   `validateConfigDocument`; invalid reloads keep previous state active (REQ-250).
 * - Live application of `apiKey`, `enabledTools`, `logLevel`, `autoUpdate`,
 *   `autoUpdateIntervalMinutes`, and HTTP listener rebind when `host` or `port`
 *   changes (REQ-251).
 * - `uncaughtException` and `unhandledRejection` fatal logging (masked), bounded
 *   soft-shutdown, and non-zero exit (REQ-252).
 * @satisfies PRJ-030, DES-033, REQ-248, REQ-249, REQ-250, REQ-251, REQ-252
 */

import serverConfigs, { filterTools } from "../config.js";
import {
  BaseMcpServer,
  DEFAULT_HTTP_SHUTDOWN_TIMEOUT_MS,
  type BaseMcpServerHttpOptions,
  type StopHttpServerOptions,
  type ToolConfig,
} from "../core/BaseMcpServer.js";
import { Logger, maskSecret, type LogLevel } from "../index.js";
import { ApiKeyManager } from "./apiKeyManager.js";
import {
  isUnsetApiKey,
  loadCliSettings,
  readCliSettingsDocument,
  type CliSettings,
} from "./cliSettings.js";
import { resolveRuntimeConfig, validateHttpEndpoint } from "./configResolver.js";
import { validateConfigDocument } from "./configSchema.js";
import { ServiceUpdater, type ServiceUpdaterConfig } from "./serviceUpdater.js";

/** @brief Minimal HTTP server interface consumed by `startServiceRuntime` for testability. */
export interface ServiceHttpServerLike {
  startHttpServer(port: number, host?: string, options?: BaseMcpServerHttpOptions): Promise<void>;
  stopHttpServer(options?: StopHttpServerOptions): Promise<void>;
  updateTools(tools: ToolConfig[]): void;
}

/** @brief Minimal periodic updater interface consumed by `startServiceRuntime`. */
export interface ServiceUpdaterLike {
  start(): void;
  stop(): void;
  reconfigure(next: { enabled: boolean; intervalMinutes: number }): void;
}

/** @brief Minimal logger interface consumed by `startServiceRuntime`. */
export interface ServiceRuntimeLogger {
  debug: (...args: unknown[]) => void;
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
  setLevel: (level: LogLevel) => void;
  setServiceMode: (enabled: boolean) => void;
  registerSecret: (secret: string | undefined) => void;
}

/** @brief Options controlling service runtime startup. */
export interface ServiceRuntimeOptions {
  /** Running package version passed to `ServiceUpdater` and startup logs. */
  packageVersion: string;
  /** Home-directory override isolating config reads. */
  home?: string;
  /** Optional explicit CLI `--host` override (takes precedence over reloaded config when set). */
  hostOverride?: string;
  /** Optional explicit CLI `--port` override (takes precedence over reloaded config when set). */
  portOverride?: number;
  /** Bounded HTTP soft-shutdown drain timeout in milliseconds (default 10000). */
  shutdownTimeoutMs?: number;
  /** Optional HTTP transport, Cloudflare Access, CORS, and stateless mode options. */
  httpOptions?: BaseMcpServerHttpOptions;
}

/** @brief Injectable dependencies for deterministic `serviceRuntime` unit tests. */
export interface ServiceRuntimeDeps {
  loadSettings?: (home?: string) => CliSettings;
  readSettingsDocument?: (home?: string) => ReturnType<typeof readCliSettingsDocument>;
  createServer?: (name: string, tools: ToolConfig[]) => ServiceHttpServerLike;
  createUpdater?: (
    config: ServiceUpdaterConfig,
    onUpgradeReady: (fromVersion: string, toVersion: string) => Promise<void>
  ) => ServiceUpdaterLike;
  logger?: ServiceRuntimeLogger;
  processEvents?: NodeJS.EventEmitter;
  exit?: (code: number) => void;
  allTools?: ToolConfig[];
  serverName?: string;
  apiKeyManager?: { setDefaultApiKey: (key: string | undefined) => void };
}

/** @brief Active configuration snapshot exposed by `ServiceRuntimeHandle`. */
export interface ActiveServiceState {
  host: string;
  port: number;
  logLevel: LogLevel;
  autoUpdate: boolean;
  autoUpdateIntervalMinutes: number;
  enabledTools: string;
  toolCount: number;
  apiKeyConfigured: boolean;
}

/** @brief Control handle returned by `startServiceRuntime`. */
export interface ServiceRuntimeHandle {
  /** Initiates idempotent soft-shutdown and invokes the exit hook. */
  stop: (reason: string, exitCode?: number) => Promise<void>;
  /** Executes one serialized live configuration reload (same path as `SIGHUP`). */
  reload: () => Promise<boolean>;
  /** Returns a copy of the currently active service state. */
  getActiveState: () => ActiveServiceState;
  /** Detaches all signal and fatal-error listeners from `processEvents`. */
  disposeListeners: () => void;
}

/**
 * @brief Starts the unattended MCP Google API systemd service runtime.
 * @details Configures ANSI-free stderr logging at the configured `logLevel`, validates the
 * HTTP bind endpoint, boots Streamable HTTP serving, starts periodic transparent
 * auto-update checks (`ServiceUpdater`), and attaches OS signal (`SIGTERM`, `SIGINT`,
 * `SIGHUP`) and fatal error (`uncaughtException`, `unhandledRejection`) handlers
 * (PRJ-030, DES-033, REQ-248..REQ-252).
 * @param options {ServiceRuntimeOptions} Version, home, optional flag overrides, and timeout.
 * @param deps {ServiceRuntimeDeps} Injectable runtime collaborators for testing.
 * @return {Promise<ServiceRuntimeHandle>} Control handle for lifecycle management and inspection.
 * @throws {Error} When initial HTTP endpoint validation or initial listener bind fails.
 * @satisfies PRJ-030, DES-033, REQ-248, REQ-249, REQ-250, REQ-251, REQ-252
 */
export async function startServiceRuntime(
  options: ServiceRuntimeOptions,
  deps: ServiceRuntimeDeps = {}
): Promise<ServiceRuntimeHandle> {
  const logger = deps.logger ?? Logger;
  const loadSettings = deps.loadSettings ?? loadCliSettings;
  const readSettingsDocument = deps.readSettingsDocument ?? readCliSettingsDocument;
  const createServer = deps.createServer ?? ((name, tools) => new BaseMcpServer(name, tools));
  const processEvents = deps.processEvents ?? process;
  const exitFn = deps.exit ?? ((code: number) => process.exit(code));
  const allTools = deps.allTools ?? serverConfigs[0].tools;
  const serverName = deps.serverName ?? serverConfigs[0].name;
  const apiKeyManager = deps.apiKeyManager ?? ApiKeyManager.getInstance();
  const shutdownTimeoutMs = options.shutdownTimeoutMs ?? DEFAULT_HTTP_SHUTDOWN_TIMEOUT_MS;
  const allToolNames = allTools.map((tool) => tool.name);

  // Initial settings load and logger configuration (REQ-015, REQ-245, REQ-248).
  const initialSettings = loadSettings(options.home);
  const initialConfig = resolveRuntimeConfig(initialSettings, {
    ...(options.hostOverride !== undefined ? { host: options.hostOverride } : {}),
    ...(options.portOverride !== undefined ? { port: options.portOverride } : {}),
  });

  logger.setServiceMode(true);
  logger.setLevel(initialConfig.logLevel);
  logger.registerSecret(initialConfig.apiKey);

  const endpointValidation = validateHttpEndpoint(initialConfig);
  if (!endpointValidation.valid || initialConfig.port === undefined) {
    const message = `Invalid HTTP endpoint configuration: ${endpointValidation.errors.join("; ")}`;
    logger.error(message);
    throw new Error(message);
  }

  let activeSettings: CliSettings = { ...initialSettings };
  let activeHost = initialConfig.host;
  let activePort = initialConfig.port;
  let activeTools = filterTools(allTools, initialSettings.enabledTools);

  apiKeyManager.setDefaultApiKey(initialConfig.apiKey);

  logger.info(
    `Starting MCP Google API server v${options.packageVersion} in systemd service mode (host=${activeHost}, port=${activePort}, logLevel=${initialConfig.logLevel}, tools=${activeTools.length}).`
  );
  if (initialConfig.apiKey === undefined) {
    logger.warn("Google Maps API key is not configured; clients must supply per-request key headers or configure one via 'mcp-google-api api-key <key>'.");
  } else {
    logger.info(`Configured Google Maps API key: ${maskSecret(initialConfig.apiKey)}.`);
  }

  const startListener = (server: ServiceHttpServerLike, port: number, host: string): Promise<void> =>
    options.httpOptions !== undefined
      ? server.startHttpServer(port, host, options.httpOptions)
      : server.startHttpServer(port, host);

  let activeServer = createServer(serverName, activeTools);
  await startListener(activeServer, activePort, activeHost);

  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;
  let reloadQueue: Promise<boolean> = Promise.resolve(true);

  const createUpdater =
    deps.createUpdater ??
    ((config, onUpgradeReady) =>
      new ServiceUpdater(config, {
        onUpgradeReady,
        logger,
      }));

  let updater: ServiceUpdaterLike;

  const stop = async (reason: string, exitCode = 0): Promise<void> => {
    if (shutdownPromise !== null) {
      return shutdownPromise;
    }
    shuttingDown = true;
    const executeShutdown = async (): Promise<void> => {
      logger.info(`Initiating soft-shutdown (reason=${reason}, exitCode=${exitCode})...`);
      updater.stop();
      disposeListeners();
      try {
        await activeServer.stopHttpServer({ timeoutMs: shutdownTimeoutMs });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error(`Error during HTTP soft-shutdown: ${message}`);
      }
      exitFn(exitCode);
    };
    shutdownPromise = executeShutdown();
    return shutdownPromise;
  };

  updater = createUpdater(
    {
      enabled: activeSettings.autoUpdate,
      intervalMinutes: activeSettings.autoUpdateIntervalMinutes,
      currentVersion: options.packageVersion,
    },
    async (_fromVersion, _toVersion) => {
      await stop("auto-update", 0);
    }
  );
  updater.start();

  /**
   * @brief Executes one live configuration reload cycle (REQ-250, REQ-251).
   * @return {Promise<boolean>} True when the new configuration was validated and applied.
   */
  const executeReload = async (): Promise<boolean> => {
    if (shuttingDown) {
      logger.warn("Ignoring configuration reload request during shutdown.");
      return false;
    }
    logger.info("Reloading configuration on SIGHUP...");
    const read = readSettingsDocument(options.home);
    if (!read.ok) {
      logger.error(`Configuration reload rejected (keeping previous active configuration): ${read.error}`);
      return false;
    }
    const validated = validateConfigDocument(read.document, { toolNames: allToolNames });
    if (!validated.ok) {
      logger.error(`Configuration reload rejected (keeping previous active configuration): ${validated.error}`);
      return false;
    }

    const nextSettings = validated.value;
    const nextConfig = resolveRuntimeConfig(nextSettings, {
      ...(options.hostOverride !== undefined ? { host: options.hostOverride } : {}),
      ...(options.portOverride !== undefined ? { port: options.portOverride } : {}),
    });
    const nextEndpoint = validateHttpEndpoint(nextConfig);
    if (!nextEndpoint.valid || nextConfig.port === undefined) {
      logger.error(
        `Configuration reload rejected (keeping previous active configuration): ${nextEndpoint.errors.join("; ")}`
      );
      return false;
    }

    const nextHost = nextConfig.host;
    const nextPort = nextConfig.port;
    const nextApiKey = isUnsetApiKey(nextSettings.apiKey) ? undefined : nextSettings.apiKey;
    const nextTools = filterTools(allTools, nextSettings.enabledTools);

    // Handle HTTP listener rebind when host or port changed (REQ-251).
    const endpointChanged = nextHost !== activeHost || nextPort !== activePort;
    if (endpointChanged) {
      logger.info(`HTTP bind endpoint changed (${activeHost}:${activePort} -> ${nextHost}:${nextPort}); rebinding listener...`);
      const replacementServer = createServer(serverName, nextTools);
      if (nextPort !== activePort) {
        // Different port: bind replacement first so failed binds leave previous listener untouched.
        try {
          await startListener(replacementServer, nextPort, nextHost);
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          logger.error(
            `Configuration reload failed to bind ${nextHost}:${nextPort} (keeping previous listener on ${activeHost}:${activePort}): ${message}`
          );
          return false;
        }
        const previousServer = activeServer;
        activeServer = replacementServer;
        activeHost = nextHost;
        activePort = nextPort;
        await previousServer.stopHttpServer({ timeoutMs: shutdownTimeoutMs }).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          logger.warn(`Previous HTTP listener shutdown reported error after rebind: ${message}`);
        });
      } else {
        // Same port, different host: stop old listener first to avoid EADDRINUSE, rolling back on bind error.
        const previousHost = activeHost;
        const previousPort = activePort;
        await activeServer.stopHttpServer({ timeoutMs: shutdownTimeoutMs }).catch(() => undefined);
        try {
          await startListener(replacementServer, nextPort, nextHost);
          activeServer = replacementServer;
          activeHost = nextHost;
          activePort = nextPort;
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          logger.error(`Failed to rebind HTTP listener to ${nextHost}:${nextPort}: ${message}; restoring ${previousHost}:${previousPort}.`);
          const rollbackServer = createServer(serverName, activeTools);
          await startListener(rollbackServer, previousPort, previousHost).catch((rollbackErr: unknown) => {
            const rbMsg = rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr);
            logger.error(`Failed to restore previous HTTP listener on ${previousHost}:${previousPort}: ${rbMsg}`);
          });
          activeServer = rollbackServer;
          return false;
        }
      }
    } else if (nextSettings.enabledTools !== activeSettings.enabledTools) {
      activeServer.updateTools(nextTools);
    }

    // Apply live non-network updates (REQ-251).
    activeSettings = { ...nextSettings };
    activeTools = nextTools;
    logger.setLevel(nextSettings.logLevel);
    logger.registerSecret(nextApiKey);
    apiKeyManager.setDefaultApiKey(nextApiKey);
    updater.reconfigure({
      enabled: nextSettings.autoUpdate,
      intervalMinutes: nextSettings.autoUpdateIntervalMinutes,
    });

    logger.info(
      `Configuration reloaded successfully (host=${activeHost}, port=${activePort}, logLevel=${activeSettings.logLevel}, tools=${activeTools.length}, apiKey=${maskSecret(nextApiKey)}, autoUpdate=${activeSettings.autoUpdate ? `${activeSettings.autoUpdateIntervalMinutes}m` : "disabled"}).`
    );
    return true;
  };

  const reload = (): Promise<boolean> => {
    const next = reloadQueue.then(() => executeReload());
    reloadQueue = next.catch(() => false);
    return next;
  };

  // Signal and fatal-error listeners (REQ-249, REQ-250, REQ-252).
  const onSigTerm = () => {
    void stop("SIGTERM", 0);
  };
  const onSigInt = () => {
    void stop("SIGINT", 0);
  };
  const onSigHup = () => {
    void reload();
  };
  const onUncaughtException = (error: unknown) => {
    const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
    logger.error(`Fatal uncaughtException in service runtime: ${detail}`);
    void stop("uncaughtException", 1);
  };
  const onUnhandledRejection = (reason: unknown) => {
    const detail = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason);
    logger.error(`Fatal unhandledRejection in service runtime: ${detail}`);
    void stop("unhandledRejection", 1);
  };

  const disposeListeners = (): void => {
    processEvents.off("SIGTERM", onSigTerm);
    processEvents.off("SIGINT", onSigInt);
    processEvents.off("SIGHUP", onSigHup);
    processEvents.off("uncaughtException", onUncaughtException);
    processEvents.off("unhandledRejection", onUnhandledRejection);
  };

  processEvents.on("SIGTERM", onSigTerm);
  processEvents.on("SIGINT", onSigInt);
  processEvents.on("SIGHUP", onSigHup);
  processEvents.on("uncaughtException", onUncaughtException);
  processEvents.on("unhandledRejection", onUnhandledRejection);

  return {
    stop,
    reload,
    getActiveState: (): ActiveServiceState => ({
      host: activeHost,
      port: activePort,
      logLevel: activeSettings.logLevel,
      autoUpdate: activeSettings.autoUpdate,
      autoUpdateIntervalMinutes: activeSettings.autoUpdateIntervalMinutes,
      enabledTools: activeSettings.enabledTools,
      toolCount: activeTools.length,
      apiKeyConfigured: !isUnsetApiKey(activeSettings.apiKey),
    }),
    disposeListeners,
  };
}
