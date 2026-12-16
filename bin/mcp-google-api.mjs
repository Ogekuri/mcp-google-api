#!/usr/bin/env node
/**
 * @file mcp-google-api.mjs
 * @brief Installed distribution bin launcher executing the mcp-google-api Node.js CLI (PRJ-020, REQ-244).
 * @details Mirrors `scripts/mcp-google-api.sh` for the installed package: resolves the
 * real package root from this script's own location (realpath-safe against npm's
 * symlinked global `bin/` links and renamed launchers), verifies the packaged
 * `dist/cli.js` entry exists, and spawns `dist/cli.js` asynchronously with inherited
 * stdio, forwarding every argument and OS signal (`SIGINT`, `SIGTERM`, `SIGHUP`)
 * unchanged to the child and propagating its exit status (PRJ-020, REQ-244). When
 * `dist/cli.js` is missing, prints one JSON build-remediation diagnostic on stderr
 * naming the package root and build/refresh commands, exiting non-zero (PRJ-021).
 * No implicit install or build steps are ever executed.
 * @satisfies PRJ-016, PRJ-020, PRJ-021, REQ-244
 * @note stdout is reserved for the launched CLI; this launcher writes only to
 * stderr, and only on the missing-artifact or spawn-error path.
 */
import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const launcherPath = realpathSync(fileURLToPath(import.meta.url));
const packageRoot = dirname(dirname(launcherPath));
const cliEntry = join(packageRoot, "dist", "cli.js");

if (!existsSync(cliEntry)) {
  process.stderr.write(
    JSON.stringify(
      {
        error: "dist/cli.js missing",
        packageRoot,
        remediation:
          "build first: npm ci && npm run build (source checkout) or refresh the global install: npm install -g mcp-google-api@latest",
      },
      null,
      2,
    ) + "\n",
  );
  process.exit(1);
}

const SIGNAL_EXIT_CODES = {
  SIGHUP: 129,
  SIGINT: 130,
  SIGTERM: 143,
};

const child = spawn(process.execPath, [cliEntry, ...process.argv.slice(2)], {
  stdio: "inherit",
});

const forwardSignal = (signal) => {
  if (child.exitCode === null && child.signalCode === null) {
    try {
      child.kill(signal);
    } catch {
      // Child already exited between the state check and kill delivery.
    }
  }
};

process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));
process.on("SIGHUP", () => forwardSignal("SIGHUP"));

child.on("error", (error) => {
  process.stderr.write(
    JSON.stringify(
      {
        error: `failed to launch dist/cli.js: ${error instanceof Error ? error.message : String(error)}`,
        cliEntry,
      },
      null,
      2,
    ) + "\n",
  );
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (code !== null) {
    process.exit(code);
  }
  if (signal !== null) {
    process.exit(SIGNAL_EXIT_CODES[signal] ?? 1);
  }
  process.exit(1);
});
