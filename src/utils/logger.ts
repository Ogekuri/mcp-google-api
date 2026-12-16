/**
 * @file logger.ts
 * @brief Structured stderr logger with level filtering, secret masking, and systemd journald support.
 * @details Single diagnostic logging surface shared by CLI, HTTP, stdio, and systemd service
 * modes (REQ-015, REQ-245). All log output is written strictly to stderr so stdout remains
 * clean for JSON-RPC frames and machine-readable CLI JSON (CTN-003, PRJ-008). Supports
 * severity filtering (`debug`, `info`, `warn`, `error`), DES-016 secret masking of registered
 * secrets and Google API key tokens, ANSI escape stripping in service/journald mode,
 * `JOURNAL_STREAM`-aware syslog priority prefixes (`<7>`, `<6>`, `<4>`, `<3>`), and
 * UTC ISO-8601 timestamps when running outside systemd journald.
 * @satisfies DES-016, REQ-015, REQ-245
 */

import { format } from "node:util";

/**
 * @brief Supported diagnostic log verbosity levels in ascending severity order.
 * @details Shared by the configuration schema (`Settings:logLevel`) and `Logger`
 * filtering (REQ-015, REQ-222, REQ-245).
 * @satisfies REQ-015, REQ-222, REQ-245
 */
export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

/**
 * @brief Union type of supported diagnostic log levels.
 * @satisfies REQ-015, REQ-222, REQ-245
 */
export type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * @brief Output sink interface for writing formatted log lines to stderr.
 * @satisfies REQ-015, REQ-245
 */
export interface LoggerStream {
  write(chunk: string): unknown;
}

/**
 * @brief Injectable runtime configuration options for `Logger`.
 * @details All fields optional; omitted fields preserve current values. Used by
 * service runtime startup/reload and deterministic unit tests.
 * @satisfies REQ-015, REQ-245
 */
export interface LoggerConfig {
  level?: LogLevel;
  serviceMode?: boolean;
  journalStream?: boolean;
  stderr?: LoggerStream;
  now?: () => Date;
}

/** Numeric severity weights for threshold comparisons. */
const LOG_LEVEL_WEIGHT: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

/** Systemd sd-daemon / syslog severity prefixes for journald stderr capture (REQ-245). */
const JOURNAL_PREFIX: Readonly<Record<LogLevel, string>> = {
  debug: "<7>",
  info: "<6>",
  warn: "<4>",
  error: "<3>",
};

/** ANSI SGR / CSI escape sequence pattern stripped in service and journald modes. */
const ANSI_ESCAPE_PATTERN = /\u001b\[[0-9;]*[A-Za-z]/g;

/** Pattern matching Google API key tokens (AIza...) for defensive redaction. */
const GOOGLE_API_KEY_PATTERN = /\bAIza[A-Za-z0-9_-]{16,}\b/g;

/** Pattern matching HTTP Bearer authorization credentials for defensive redaction (DES-016, REQ-245). */
const BEARER_TOKEN_PATTERN = /\b(Bearer[ \t]+)([A-Za-z0-9_~+/-]+(?:\.[A-Za-z0-9_~+/-]+)*=*)/gi;

/** Pattern matching compact JWT tokens (three base64url segments starting with eyJ) for defensive redaction (DES-016, REQ-245). */
const COMPACT_JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g;

/**
 * @brief Masks a secret value for safe inclusion in reports, logs, and diagnostics.
 * @details `undefined`/empty -> `unset`; length <= 8 -> `****`; otherwise first
 * four characters + `****` + last four characters. The raw secret never
 * appears in the output. Pure; complexity O(n) in value length.
 * @param value {string | undefined} Secret to mask (e.g. Google Maps API key).
 * @return {string} Masked representation safe for stderr/stdout reports.
 * @satisfies DES-016, REQ-089, REQ-245
 */
export function maskSecret(value: string | undefined): string {
  if (!value) {
    return "unset";
  }
  if (value.length <= 8) {
    return "****";
  }
  return `${value.slice(0, 4)}****${value.slice(-4)}`;
}

/**
 * @brief Validates whether an arbitrary string is a supported `LogLevel`.
 * @details Pure membership test against `LOG_LEVELS`. Complexity O(1).
 * @param value {string} Candidate level string.
 * @return {boolean} True when `value` is a valid `LogLevel`.
 * @satisfies REQ-222, REQ-245
 */
export function isLogLevel(value: string): value is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value);
}

/** Internal mutable state of the process-wide stderr logger. */
let currentLevel: LogLevel = "info";
let currentServiceMode = false;
let journalStreamOverride: boolean | undefined;
let stderrSink: LoggerStream | undefined;
let clockFn: () => Date = () => new Date();
const registeredSecrets = new Set<string>();

/**
 * @brief Detects whether stderr is attached to a systemd journal stream.
 * @details Honors explicit test override first, otherwise inspects `process.env.JOURNAL_STREAM`.
 * Complexity O(1).
 * @return {boolean} True when journald syslog prefixes should be emitted.
 * @satisfies REQ-245
 */
function isJournalActive(): boolean {
  if (journalStreamOverride !== undefined) {
    return journalStreamOverride;
  }
  const stream = process.env.JOURNAL_STREAM;
  return typeof stream === "string" && stream.trim().length > 0;
}

/**
 * @brief Sanitizes a formatted log message by masking secrets and stripping ANSI codes when required.
 * @details Replaces every registered secret, HTTP `Bearer` token, compact JWT (`eyJ...`), and
 * Google API key token (`AIza...`) with its `maskSecret` rendering (DES-016, REQ-245). Strips
 * ANSI escape codes when in service mode or attached to journald. Complexity O(n * s) where s
 * is the registered secret count.
 * @param text {string} Raw formatted log message.
 * @param stripAnsi {boolean} True to strip ANSI SGR escape sequences.
 * @return {string} Sanitized message text.
 * @satisfies DES-016, REQ-245
 */
function sanitizeLogText(text: string, stripAnsi: boolean): string {
  let result = stripAnsi ? text.replace(ANSI_ESCAPE_PATTERN, "") : text;
  for (const secret of registeredSecrets) {
    if (secret.length >= 8 && result.includes(secret)) {
      result = result.split(secret).join(maskSecret(secret));
    }
  }
  result = result.replace(BEARER_TOKEN_PATTERN, (_match, prefix: string, token: string) => `${prefix}${maskSecret(token)}`);
  result = result.replace(COMPACT_JWT_PATTERN, (match) => maskSecret(match));
  result = result.replace(GOOGLE_API_KEY_PATTERN, (match) => maskSecret(match));
  return result;
}

/**
 * @brief Formats and writes one log entry to stderr if its severity meets `currentLevel`.
 * @details Emits `<priority>[LEVEL] message` under `JOURNAL_STREAM`, or
 * `<ISO-8601-UTC> [LEVEL] message` otherwise (REQ-245). Multi-line messages carry the
 * journald severity prefix on every emitted line so journalctl classifies each line
 * consistently. Complexity O(n) in message length.
 * @param level {LogLevel} Severity level of the entry.
 * @param args {unknown[]} Message arguments formatted with `node:util` `format`.
 * @return {void}
 * @satisfies REQ-015, REQ-245
 */
function emit(level: LogLevel, args: unknown[]): void {
  if (LOG_LEVEL_WEIGHT[level] < LOG_LEVEL_WEIGHT[currentLevel]) {
    return;
  }
  const journal = isJournalActive();
  const stripAnsi = currentServiceMode || journal;
  const rawMessage = args.length === 0 ? "" : format(...args);
  const safeMessage = sanitizeLogText(rawMessage, stripAnsi);
  const tag = `[${level.toUpperCase()}]`;
  const sink = stderrSink ?? process.stderr;

  if (journal) {
    const prefix = JOURNAL_PREFIX[level];
    const lines = safeMessage.split(/\r?\n/);
    const payload = lines
      .map((line) => (line.length > 0 ? `${prefix}${tag} ${line}` : `${prefix}${tag}`))
      .join("\n");
    sink.write(`${payload}\n`);
    return;
  }

  const timestamp = clockFn().toISOString();
  sink.write(safeMessage.length > 0 ? `${timestamp} ${tag} ${safeMessage}\n` : `${timestamp} ${tag}\n`);
}

/**
 * @brief Process-wide stderr diagnostic logger.
 * @details Exposes `debug`, `info`, `log` (alias of `info`), `warn`, and `error`
 * severity methods plus runtime reconfiguration helpers (`setLevel`, `getLevel`,
 * `setServiceMode`, `registerSecret`, `clearSecrets`, `configure`) consumed by CLI
 * commands, HTTP servers, and the systemd service runtime (REQ-015, REQ-245).
 * @satisfies DES-016, REQ-015, REQ-245
 */
export const Logger = {
  /**
   * @brief Emits a debug-level diagnostic line to stderr.
   * @param args {unknown[]} Message arguments.
   * @return {void}
   * @satisfies REQ-015, REQ-245
   */
  debug: (...args: unknown[]): void => {
    emit("debug", args);
  },

  /**
   * @brief Emits an info-level diagnostic line to stderr.
   * @param args {unknown[]} Message arguments.
   * @return {void}
   * @satisfies REQ-015, REQ-245
   */
  info: (...args: unknown[]): void => {
    emit("info", args);
  },

  /**
   * @brief Emits an info-level diagnostic line to stderr (alias of `info`).
   * @param args {unknown[]} Message arguments.
   * @return {void}
   * @satisfies REQ-015, REQ-245
   */
  log: (...args: unknown[]): void => {
    emit("info", args);
  },

  /**
   * @brief Emits a warning-level diagnostic line to stderr.
   * @param args {unknown[]} Message arguments.
   * @return {void}
   * @satisfies REQ-015, REQ-245
   */
  warn: (...args: unknown[]): void => {
    emit("warn", args);
  },

  /**
   * @brief Emits an error-level diagnostic line to stderr.
   * @param args {unknown[]} Message arguments.
   * @return {void}
   * @satisfies REQ-015, REQ-245
   */
  error: (...args: unknown[]): void => {
    emit("error", args);
  },

  /**
   * @brief Updates the active minimum log severity level.
   * @param level {LogLevel} New minimum severity (`debug`, `info`, `warn`, `error`).
   * @return {void}
   * @satisfies REQ-245, REQ-251
   */
  setLevel: (level: LogLevel): void => {
    currentLevel = level;
  },

  /**
   * @brief Returns the active minimum log severity level.
   * @return {LogLevel} Current log level.
   * @satisfies REQ-245
   */
  getLevel: (): LogLevel => currentLevel,

  /**
   * @brief Enables or disables ANSI-free service formatting mode.
   * @param enabled {boolean} True for unattended service mode.
   * @return {void}
   * @satisfies REQ-015, REQ-245
   */
  setServiceMode: (enabled: boolean): void => {
    currentServiceMode = enabled;
  },

  /**
   * @brief Registers a secret string for automatic masking in all log output.
   * @details Ignores empty or short (< 8 chars) values so common words are never redacted.
   * @param secret {string | undefined} Secret value to mask.
   * @return {void}
   * @satisfies DES-016, REQ-245
   */
  registerSecret: (secret: string | undefined): void => {
    if (typeof secret === "string" && secret.trim().length >= 8) {
      registeredSecrets.add(secret.trim());
    }
  },

  /**
   * @brief Clears all registered secrets (primarily for test isolation).
   * @return {void}
   */
  clearSecrets: (): void => {
    registeredSecrets.clear();
  },

  /**
   * @brief Applies multiple logger configuration fields in one call.
   * @param options {LoggerConfig} Fields to update; pass `undefined` values explicitly only via reset.
   * @return {void}
   * @satisfies REQ-015, REQ-245
   */
  configure: (options: LoggerConfig): void => {
    if (options.level !== undefined) {
      currentLevel = options.level;
    }
    if (options.serviceMode !== undefined) {
      currentServiceMode = options.serviceMode;
    }
    if ("journalStream" in options) {
      journalStreamOverride = options.journalStream;
    }
    if ("stderr" in options) {
      stderrSink = options.stderr;
    }
    if (options.now !== undefined) {
      clockFn = options.now;
    }
  },

  /**
   * @brief Restores default logger configuration and sinks (for deterministic tests).
   * @return {void}
   */
  reset: (): void => {
    currentLevel = "info";
    currentServiceMode = false;
    journalStreamOverride = undefined;
    stderrSink = undefined;
    clockFn = () => new Date();
    registeredSecrets.clear();
  },
};
