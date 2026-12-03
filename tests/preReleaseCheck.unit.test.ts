/**
 * @fileoverview Pre-release check contract suite for `scripts/pre-release-check.sh`.
 *
 * @brief Guards the release-gating pipeline script declared by PKG-058: stage
 * inventory and order, fail-fast abort wiring, temporary-directory build output, complete
 * independence from the repository `dist/` directory, and the no-install/no-publication constraint.
 * @details UUT: the tracked shell script `scripts/pre-release-check.sh` itself plus sandboxed runs
 * against temp-dir copies. Enforced contract: the script declares exactly the six release-gating
 * stages in mandatory order — the pre-flight static source-code check (`cli-usereq static-check
 * --prj-base <PROJECT BASE>` with stdout discarded to `/dev/null`, PKG-147, PKG-148), the
 * publish-version guard (`npm run check:publish-version`), typecheck
 * (`npm run typecheck`), unit tests (`npm test`), temporary-directory build, and temporary-artifact
 * verification — with the static source-code check first (PKG-059); the fail-fast shell wiring
 * (`set -euo pipefail`, `exit 1` on the first failed stage) is present; the script changes into the
 * repository root resolved from its own location; no dependency install or package publication
 * command appears anywhere (PKG-060); every test-build output is directed into a private temporary
 * directory proven to live outside the repository working tree (PKG-061); and no executable
 * statement reads, lists, compares, validates, creates, modifies, or deletes any repository `dist/`
 * entry, `scripts/build.sh` invocation, or `tools/check-release-artifacts.mjs` invocation
 * (PKG-062, PKG-123, PKG-124).
 * @note HDT level 0 (atomic) for the static contract tests; the sandbox tests isolate their only
 * external interaction (one offline `bash` child on a temp-dir script copy) and prove the outcome is
 * independent of the `dist/` state it seeds (populated or absent).
 * @satisfies PKG-058, PKG-059, PKG-060, PKG-061, PKG-062, PKG-080, PKG-081, PKG-123, PKG-124, PKG-140,
 *            PKG-141, PKG-142, PKG-143, PKG-144, PKG-145, PKG-147, PKG-148, PKG-019, TST-024, TST-038
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { delimiter, dirname, join } from "node:path";

const PROJECT_ROOT: string = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT_RELATIVE_PATH = "scripts/pre-release-check.sh";

/** Release-gating stages in mandatory execution order (PKG-059, PKG-080). */
const REQUIRED_STAGE_LINES: readonly string[] = [
  "run_stage 'static-source check' run_static_source_check",
  "run_stage 'publish-version guard' npm run check:publish-version",
  "run_stage 'typecheck' npm run typecheck",
  "run_stage 'unit tests' npm test",
  "run_stage 'build' build_into_temp_dir",
  "run_stage 'artifact verification' verify_temp_build",
];

/** Remediation command that restores the missing toolchain binaries (PKG-081, PKG-140). */
const DEPENDENCY_INSTALL_COMMAND = "npm ci";

/** Dependency binaries the preflight validates and the `npm` stub materializes (PKG-081, PKG-144). */
const TOOLCHAIN_BINARIES: readonly string[] = ["tsc", "tsup", "tsx"];

/** Statement proving the opt-in provisioning is disabled by default (PKG-141). */
const PROVISION_DEFAULT_STATEMENT = "PROVISION_TOOLCHAIN=0";

/** Guard statement that keeps the provisioning step off unless `--install` was parsed (PKG-141). */
const PROVISION_GUARD_STATEMENT = 'if [ "$PROVISION_TOOLCHAIN" -ne 1 ]';

/** Directory name of the PATH-injected `npm` stub inside a sandbox. */
const STUB_BIN_DIRNAME = "stubbin";

/** Marker file recording every `npm` invocation performed inside a sandbox. */
const NPM_INVOCATION_MARKER = "npm-invocations.log";

/**
 * @brief Collects executable statements that invoke a dependency install or publication command.
 * @details A command runs only in command position: every executable line is trimmed, leading shell
 * keywords and negations are stripped, and the remainder is matched against the `npm install`,
 * `npm ci`, `npm publish`, and `npx` prefixes. Command text that merely appears inside a diagnostic
 * string literal — for example the PKG-081 remediation hint printed by
 * `report_missing_prerequisites` — is not an invocation, so the PKG-141 guard inspects real
 * executions only.
 * @param script {string} Raw script content.
 * @return {string[]} Executable statements occupying command position; empty when nothing installs.
 * @note Complexity O(lines). Pure.
 * @satisfies PKG-141
 */
function installInvocations(script: string): string[] {
  const invocationPattern =
    /^(?:(?:if|then|else|elif|while|do)\s+|!\s+|\{\s+)*(?:npm\s+(?:ci|install|publish)\b|npx\s)/;
  return executableStatements(script)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => invocationPattern.test(line));
}

/** Tokens that MUST NOT appear in any executable statement (PKG-062, PKG-123, PKG-124). */
const FORBIDDEN_EXECUTABLE_TOKENS: readonly string[] = [
  "dist",
  "scripts/build.sh",
  "check-release-artifacts",
];

/** Statement proving the build output lands in the private temporary directory (PKG-061). */
const TEMP_BUILD_DIR_STATEMENT = 'BUILD_DIR="$WORKDIR/build"';

/** Statement directing the compiler output into the private temporary directory (PKG-061). */
const TEMP_BUILD_OUTPUT_STATEMENT = '--out-dir "$BUILD_DIR"';

/** Stage label injected as the first (failing) stage in the sandbox runs. */
const SANDBOX_INJECTED_STAGE_LINE = "run_stage 'injected failure' false";

/** Stage line of the pre-flight static source-code check, first in mandatory order (PKG-147, PKG-148). */
const STATIC_CHECK_STAGE_LINE = REQUIRED_STAGE_LINES[0];

/** Directory name of the minimal PATH directory that deliberately omits `cli-usereq` (PKG-148). */
const STATIC_CHECK_ABSENT_DIRNAME = "emptybin";

/** Marker file recording every `cli-usereq` invocation performed inside a sandbox. */
const STATIC_CHECK_INVOCATION_MARKER = "usereq-invocations.log";

/** Verbose stdout marker the `cli-usereq` stub emits so a test can prove stdout discarding (PKG-147). */
const STATIC_CHECK_VERBOSE_MARKER = "STATIC_CHECK_VERBOSE_OUTPUT";

/** Basename the sandbox copy keeps so the script resolves the sandbox as repository root. */
const SANDBOX_SCRIPT_BASENAME = "pre-release-check.sh";

/** Upper bound in milliseconds for one sandboxed script run. */
const SANDBOX_TIMEOUT_MS = 30000;

/**
 * @brief Loads the tracked pre-release check script.
 * @details Synchronous read of the repository-root script; parse-free raw text.
 * Complexity: O(file size).
 * @pre `scripts/pre-release-check.sh` exists at the repository root.
 * @return {string} Raw script content.
 * @throws {Error} When the script is missing or unreadable.
 */
function loadPreReleaseCheckScript(): string {
  return readFileSync(join(PROJECT_ROOT, SCRIPT_RELATIVE_PATH), "utf8");
}

/**
 * @brief Extracts the executable statements of the script, dropping comment-only lines.
 * @details Keeps every line whose first non-space character is not `#`, so Doxygen banners and
 * inline documentation never mask an executable reference. Complexity O(lines).
 * @param script {string} Raw script content.
 * @return {string} Executable statements joined with newlines.
 */
function executableStatements(script: string): string {
  return script
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
}

/**
 * @brief Writes one sandbox copy of the pre-release check script with injected stage lines.
 * @details Creates a unique temp directory, initializes it as a git work tree so the PKG-083
 * precondition holds, copies the tracked script content under `<sandbox>/scripts/` so the copy
 * resolves the sandbox as its repository root, and injects the given stage lines immediately before
 * the first release-gating stage. Complexity O(file size); the caller MUST remove the returned
 * directory.
 * @param injectedLines {readonly string[] | ((sandboxDir: string) => readonly string[])} Stage lines
 *        inserted before the anchor stage, or a factory receiving the sandbox directory for
 *        injections that need its path.
 * @param anchorIndex {number} Index of the release-gating stage line the injection precedes;
 *        defaults to the first stage.
 * @return {{ dir: string; scriptPath: string }} Sandbox directory and script path.
 * @throws {Error} When the sandbox cannot be initialized as a git work tree.
 */
function writeSandboxScript(
  injectedLines: readonly string[] | ((sandboxDir: string) => readonly string[]),
  anchorIndex = 0,
): { dir: string; scriptPath: string } {
  const dir = mkdtempSync(join(tmpdir(), "pre-release-check-"));
  const scriptPath = join(dir, "scripts", SANDBOX_SCRIPT_BASENAME);
  const resolvedLines = typeof injectedLines === "function" ? injectedLines(dir) : injectedLines;
  const anchorStageLine = REQUIRED_STAGE_LINES[anchorIndex];
  const injectedScript = loadPreReleaseCheckScript().replace(
    anchorStageLine,
    `${resolvedLines.join("\n")}\n${anchorStageLine}`,
  );
  mkdirSync(dirname(scriptPath), { recursive: true });
  writeFileSync(scriptPath, injectedScript, "utf8");
  const init = spawnSync("git", ["init", "-q"], { cwd: dir, encoding: "utf8", timeout: SANDBOX_TIMEOUT_MS });
  if (init.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`could not initialize the sandbox git work tree: ${init.stderr ?? ""}`);
  }
  return { dir, scriptPath };
}

/**
 * @brief Installs an offline `npm` stub into a sandbox and returns its PATH directory.
 * @details The stub logs every invocation into `<sandbox>/npm-invocations.log`; on a zero exit status
 * it also materializes the three toolchain binaries under `<sandbox>/node_modules/.bin/`, emulating a
 * successful `npm ci`. Prepending the returned directory to `PATH` keeps sandbox provisioning
 * deterministic, offline, and observable (PKG-141, PKG-142, PKG-144).
 * @param sandboxDir {string} Sandbox root directory.
 * @param exitCode {number} Exit status the stub reports.
 * @return {string} Absolute directory to prepend to `PATH`.
 */
function writeStubNpm(sandboxDir: string, exitCode: number): string {
  const stubDir = join(sandboxDir, STUB_BIN_DIRNAME);
  const binDir = join(sandboxDir, "node_modules", ".bin");
  mkdirSync(stubDir, { recursive: true });
  const lines = [
    "#!/bin/sh",
    `printf '%s\\n' "$*" >>"${join(sandboxDir, NPM_INVOCATION_MARKER)}"`,
  ];
  if (exitCode === 0) {
    lines.push(`mkdir -p "${binDir}"`);
    for (const binary of TOOLCHAIN_BINARIES) {
      const binaryPath = join(binDir, binary);
      lines.push(`printf '#!/bin/sh\\nexit 0\\n' >"${binaryPath}"`);
      lines.push(`chmod +x "${binaryPath}"`);
    }
  }
  lines.push(`exit ${exitCode}`, "");
  const stubPath = join(stubDir, "npm");
  writeFileSync(stubPath, lines.join("\n"), "utf8");
  chmodSync(stubPath, 0o755);
  return stubDir;
}

/**
 * @brief Materializes the dependency binaries a successful provisioning would create.
 * @details Writes executable `exit 0` shims for `tsc`, `tsup`, and `tsx` under
 * `<sandbox>/node_modules/.bin/` so a sandboxed run passes the PKG-081 preflight binary validation
 * without invoking any package manager. Complexity O(binaries); caller MUST remove the sandbox.
 * @param sandboxDir {string} Sandbox root directory.
 * @return {void}
 * @satisfies PKG-081
 */
function materializeToolchainBinaries(sandboxDir: string): void {
  const binDir = join(sandboxDir, "node_modules", ".bin");
  mkdirSync(binDir, { recursive: true });
  for (const binary of TOOLCHAIN_BINARIES) {
    const binaryPath = join(binDir, binary);
    writeFileSync(binaryPath, "#!/bin/sh\nexit 0\n", "utf8");
    chmodSync(binaryPath, 0o755);
  }
}

/**
 * @brief Installs a `cli-usereq` stub into a sandbox and returns its PATH directory.
 * @details The stub logs every invocation into `<sandbox>/usereq-invocations.log`; on exit code 0 it
 * also prints a verbose marker on stdout, which the script must discard to `/dev/null` (PKG-147).
 * Prepending the returned directory to `PATH` keeps the static source-code check deterministic and
 * shadows any host `cli-usereq` installation. Complexity O(1) plus one file write.
 * @param sandboxDir {string} Sandbox root directory.
 * @param exitCode {number} Exit status the stub reports.
 * @return {string} Absolute directory to prepend to `PATH`.
 * @satisfies PKG-147
 */
function writeStubCliUsereq(sandboxDir: string, exitCode: number): string {
  const stubDir = join(sandboxDir, STUB_BIN_DIRNAME);
  mkdirSync(stubDir, { recursive: true });
  const lines = [
    "#!/bin/sh",
    `printf '%s\\n' "$*" >>"${join(sandboxDir, STATIC_CHECK_INVOCATION_MARKER)}"`,
  ];
  if (exitCode === 0) {
    lines.push(`printf '${STATIC_CHECK_VERBOSE_MARKER}\\n'`);
  }
  lines.push(`exit ${exitCode}`, "");
  const stubPath = join(stubDir, "cli-usereq");
  writeFileSync(stubPath, lines.join("\n"), "utf8");
  chmodSync(stubPath, 0o755);
  return stubDir;
}

/**
 * @brief Resolves one host command to its absolute PATH entry.
 * @details Probes through `bash -c 'command -v <name>'`, matching the resolution semantics the
 * script itself relies on. Throws when the host lacks the command; the suite already requires
 * `bash`, `git`, Node.js, and coreutils. Complexity O(1) plus one child round-trip.
 * @param name {string} Command name to resolve.
 * @return {string} Absolute command path.
 * @throws {Error} When the command cannot be resolved on the host.
 */
function resolveHostBinary(name: string): string {
  const probe = spawnSync("bash", ["-c", `command -v ${name}`], { encoding: "utf8" });
  const resolved = (probe.stdout ?? "").trim();
  if (probe.status !== 0 || !resolved) {
    throw new Error(`could not resolve the host binary "${name}" for the sandbox shim`);
  }
  return resolved;
}

/**
 * @brief Builds the minimal PATH directory used to prove the PKG-148 absence abort.
 * @details The directory deliberately omits `cli-usereq` while shimming every command the preflight
 * and the EXIT trap need (`dirname`, `node`, `npm`, `mktemp`, `git`, `cmp`, `diff`, `rm`) through
 * absolute-path `exec` forwards, so a sandboxed run with this PATH reaches the static-source check
 * phase, aborts naming the missing program, and still verifies integrity and cleanup without noise
 * or temporary-directory leakage. Complexity O(shims) plus one child round-trip per shim.
 * @param sandboxDir {string} Sandbox root directory.
 * @return {string} Absolute PATH replacement directory without `cli-usereq`.
 * @satisfies PKG-148
 */
function writeUsereqAbsentPathDir(sandboxDir: string): string {
  const absentDir = join(sandboxDir, STATIC_CHECK_ABSENT_DIRNAME);
  mkdirSync(absentDir, { recursive: true });
  const shimmedCommands: readonly string[] = ["dirname", "node", "npm", "mktemp", "git", "cmp", "diff", "rm"];
  for (const name of shimmedCommands) {
    const shimPath = join(absentDir, name);
    writeFileSync(shimPath, `#!/bin/sh\nexec '${resolveHostBinary(name)}' "$@"\n`, "utf8");
    chmodSync(shimPath, 0o755);
  }
  return absentDir;
}

/**
 * @brief Runs one sandbox copy of the script with an optional PATH-prefixed stub directory.
 * @details Executes the script offline under the sandbox working directory and captures both streams,
 * so assertions never depend on the host toolchain beyond `bash`, `git`, `node`, `diff`, and `cmp`
 * (PKG-140..PKG-145). Bash spawns through its absolute host path because `spawnSync` resolves the
 * executable through the child `PATH` option, which the PKG-148 absence run replaces with a
 * directory that holds no bash. The child environment strips `BASH_ENV` and every exported
 * `BASH_FUNC_*` function so non-interactive bash children never source the host shell rc and never
 * resolve a command through an inherited function: PATH lookup and stub shadowing stay hermetic
 * (HDT OS-state isolation).
 * @param sandbox {{ dir: string; scriptPath: string }} Sandbox returned by `writeSandboxScript`.
 * @param args {readonly string[]} Script arguments.
 * @param stubDir {string | undefined} Directory prepended to `PATH`; omitted when unused.
 * @param replacePath {string | undefined} Absolute PATH replacement taking precedence over `stubDir`.
 * @return {{ status: number | null; stdout: string; stderr: string }} Captured child outcome.
 */
function runSandboxScript(
  sandbox: { dir: string; scriptPath: string },
  args: readonly string[],
  stubDir?: string,
  replacePath?: string,
): { status: number | null; stdout: string; stderr: string } {
  const basePath = process.env.PATH ?? "";
  const childEnv: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key === "BASH_ENV" || key.startsWith("BASH_FUNC_")) {
      continue;
    }
    childEnv[key] = value;
  }
  const run = spawnSync(resolveHostBinary("bash"), [sandbox.scriptPath, ...args], {
    encoding: "utf8",
    timeout: SANDBOX_TIMEOUT_MS,
    cwd: sandbox.dir,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...childEnv,
      PATH: replacePath ?? (stubDir ? `${stubDir}${delimiter}${basePath}` : basePath),
    },
  });
  return { status: run.status, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

test("test_pre_release_check_declares_release_gating_stages_in_order", () => {
  // PKG-058/PKG-059/PKG-080: all five release-gating stages declared, version guard first, fixed order.
  // Arrange
  const script = loadPreReleaseCheckScript();
  // Act
  const stageOffsets = REQUIRED_STAGE_LINES.map((stageLine) => script.indexOf(stageLine));
  // Assert
  const expected_output = REQUIRED_STAGE_LINES.length;
  assert.equal(stageOffsets.filter((offset) => offset >= 0).length, expected_output);
  for (let index = 1; index < stageOffsets.length; index += 1) {
    assert.equal(
      stageOffsets[index] > stageOffsets[index - 1],
      true,
      `stage "${REQUIRED_STAGE_LINES[index]}" must run after "${REQUIRED_STAGE_LINES[index - 1]}" (PKG-059)`,
    );
  }
});

test("test_pre_release_check_aborts_at_first_failed_stage", () => {
  // PKG-059/PKG-060: fail-fast shell wiring — strict mode plus exit 1 on the first failed stage.
  // Arrange
  const script = loadPreReleaseCheckScript();
  // Act
  const hasStrictMode = script.includes("set -euo pipefail");
  const failureBranchIndex = script.indexOf("FAILED (exit");
  const failureExitIndex = failureBranchIndex >= 0 ? script.indexOf("exit 1", failureBranchIndex) : -1;
  // Assert
  const expected_output = { strict: true, failureExitAfterFailureBranch: true };
  assert.equal(hasStrictMode, expected_output.strict);
  assert.equal(failureExitIndex > failureBranchIndex, expected_output.failureExitAfterFailureBranch);
});

test("test_pre_release_check_runs_stages_from_repository_root", () => {
  // PKG-058: the pipeline must execute against the repository root regardless of caller cwd.
  // Arrange
  const script = loadPreReleaseCheckScript();
  // Act
  const resolvesRepoRootFromScriptLocation = script.includes('cd "$(dirname "$0")/.."');
  // Assert
  const expected_output = true;
  assert.equal(resolvesRepoRootFromScriptLocation, expected_output);
});

test("test_pre_release_check_static_source_check_stage_contract", () => {
  // PKG-147/PKG-148/PKG-059: the pre-flight stage PATH-gates cli-usereq, then runs the checker on
  // the repository base path with stdout discarded, before every build verification stage.
  // Arrange
  const script = loadPreReleaseCheckScript();
  // Act
  const guardIndex = script.indexOf("command -v cli-usereq >/dev/null 2>&1");
  const invocationIndex = script.indexOf('cli-usereq static-check --prj-base "$REPO_ROOT" >/dev/null');
  const stageIndex = script.indexOf(STATIC_CHECK_STAGE_LINE);
  const buildStageIndex = script.indexOf("run_stage 'build' build_into_temp_dir");
  // Assert
  const expected_output = {
    guardPresent: true,
    invocationPresent: true,
    guardBeforeInvocation: true,
    stageBeforeBuildVerification: true,
  };
  assert.equal(guardIndex >= 0, expected_output.guardPresent);
  assert.equal(invocationIndex >= 0, expected_output.invocationPresent);
  assert.equal(guardIndex >= 0 && guardIndex < invocationIndex, expected_output.guardBeforeInvocation);
  assert.equal(
    stageIndex >= 0 && stageIndex < buildStageIndex,
    expected_output.stageBeforeBuildVerification,
    "the static source-code check must run before the build verification stages (PKG-059)",
  );
});

/**
 * @brief Sandbox proof that one preflight run names every missing toolchain prerequisite.
 * @details Runs a temp-dir script copy whose sandbox root carries no `node_modules/.bin` directory, so
 * the `tsc`, `tsup`, and `tsx` dependency binaries are all absent simultaneously, and asserts that the
 * single run reports each of them before aborting (PKG-081: validate the toolchain naming each missing
 * item). The fail-fast `require_binary` shape this test rejects named only the first absent binary,
 * forcing one rerun per missing prerequisite. Deterministic: offline `bash` child on a temp-dir copy,
 * bounded timeout, no repository `dist/` or `node_modules` dependence.
 * @satisfies PKG-081, TST-024
 */
test("test_pre_release_check_preflight_names_every_missing_prerequisite", () => {
  // PKG-081: every missing toolchain item must be named by a single preflight run.
  // Arrange
  const sandbox = writeSandboxScript([]);
  const expectedMissingBinaries: readonly string[] = ["tsc", "tsup", "tsx"];
  try {
    // Act
    const run = spawnSync("bash", [sandbox.scriptPath], {
      encoding: "utf8",
      timeout: SANDBOX_TIMEOUT_MS,
      cwd: sandbox.dir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stderr = run.stderr ?? "";
    // Assert
    const expected_output = { status: 1, unnamedBinaries: [] as string[] };
    assert.equal(run.status, expected_output.status);
    const unnamedBinaries = expectedMissingBinaries.filter(
      (binary) => !stderr.includes(`node_modules/.bin/${binary}`),
    );
    assert.deepEqual(unnamedBinaries, expected_output.unnamedBinaries);
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

test("test_pre_release_check_preflight_names_the_toolchain_remediation", () => {
  // PKG-081: a toolchain-gate failure must name the command that restores the prerequisites.
  // Arrange
  const sandbox = writeSandboxScript([]);
  try {
    // Act
    const run = spawnSync("bash", [sandbox.scriptPath], {
      encoding: "utf8",
      timeout: SANDBOX_TIMEOUT_MS,
      cwd: sandbox.dir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stderr = run.stderr ?? "";
    // Assert
    const expected_output = { status: 1, namesInstallCommand: true };
    assert.equal(run.status, expected_output.status);
    assert.equal(
      stderr.includes(DEPENDENCY_INSTALL_COMMAND),
      expected_output.namesInstallCommand,
      `the preflight failure must name the remediation command "${DEPENDENCY_INSTALL_COMMAND}" (PKG-081)`,
    );
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

/**
 * @brief Static proof that dependency install runs only through the opt-in `--install` step.
 * @details Asserts that the pipeline carries exactly one command-position install invocation, that it
 * is the `npm ci` provisioning command, that it sits behind the `PROVISION_TOOLCHAIN` guard which
 * defaults to 0, and that no `npm publish`, `npm install`, or `npx` invocation exists anywhere
 * (PKG-060, PKG-140, PKG-141, PKG-145). Pure string analysis; no filesystem or process access.
 * @satisfies PKG-060, PKG-140, PKG-141, PKG-145, TST-038
 */
test("test_pre_release_check_installs_only_through_the_opt_in_flag", () => {
  // PKG-140/PKG-141: provisioning is the single install path and it is opt-in.
  // Arrange
  const script = loadPreReleaseCheckScript();
  // Act
  const invocations = installInvocations(script);
  const guardIndex = script.indexOf(PROVISION_GUARD_STATEMENT);
  const invocationIndex = script.indexOf(`${DEPENDENCY_INSTALL_COMMAND};`);
  // Assert
  const expected_output = {
    invocations: 1,
    onlyNpmCi: true,
    defaultDisabled: true,
    guardBeforeInvocation: true,
    publicationFree: true,
  };
  assert.equal(invocations.length, expected_output.invocations);
  assert.equal(
    invocations.every((line) => line.includes(DEPENDENCY_INSTALL_COMMAND)),
    expected_output.onlyNpmCi,
    "the only dependency install must be the npm ci provisioning command (PKG-140)",
  );
  assert.equal(script.includes(PROVISION_DEFAULT_STATEMENT), expected_output.defaultDisabled);
  assert.equal(
    guardIndex >= 0 && invocationIndex > guardIndex,
    expected_output.guardBeforeInvocation,
    "npm ci must sit behind the PROVISION_TOOLCHAIN guard (PKG-141)",
  );
  assert.equal(
    invocations.some((line) => /npm\s+(?:install|publish)\b|npx\s/.test(line)),
    !expected_output.publicationFree,
    "no npm install and no package publication may run (PKG-060, PKG-141)",
  );
});

/**
 * @brief Sandbox proof that the default invocation performs no dependency install.
 * @details Runs a script copy with a PATH-injected `npm` stub that records every invocation and would
 * create the toolchain binaries on success, then asserts the stub was never called, the run aborts
 * non-zero on the missing binaries, and the skipped-provisioning hint is logged (PKG-141). The
 * sandbox is offline and removed afterwards.
 * @satisfies PKG-141, TST-038
 */
test("test_pre_release_check_default_mode_runs_no_dependency_install", () => {
  // PKG-141: without --install the gate must not execute any dependency install.
  // Arrange
  const sandbox = writeSandboxScript([]);
  const stubDir = writeStubNpm(sandbox.dir, 0);
  try {
    // Act
    const run = runSandboxScript(sandbox, [], stubDir);
    const npmInvoked = existsSync(join(sandbox.dir, NPM_INVOCATION_MARKER));
    // Assert
    const expected_output = { status: 1, npmInvoked: false, skipLogged: true, binariesNamed: true };
    assert.equal(run.status, expected_output.status);
    assert.equal(npmInvoked, expected_output.npmInvoked, "the default gate must not run npm (PKG-141)");
    assert.equal(run.stdout.includes("provisioning: skipped"), expected_output.skipLogged);
    assert.equal(
      run.stderr.includes(`node_modules/.bin/${TOOLCHAIN_BINARIES[0]}`),
      expected_output.binariesNamed,
      "the default gate must still name the missing binaries (PKG-081)",
    );
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

/**
 * @brief Sandbox proof that `--install` provisions the toolchain and keeps the baseline intact.
 * @details Runs a script copy with `--install`, a PATH-injected `npm` stub that materializes the three
 * toolchain binaries, and an injected failing stage. Asserts that `npm ci` was the single install
 * invocation, provisioning is reported, no binary is reported missing afterwards, the provisioned
 * untracked tree never trips the integrity comparison because the snapshot is recorded afterwards,
 * and the run still aborts at the injected stage (PKG-140, PKG-142, PKG-143, PKG-144).
 * @satisfies PKG-140, PKG-142, PKG-143, PKG-144, TST-038
 */
test("test_pre_release_check_install_flag_provisions_the_toolchain", () => {
  // PKG-140/PKG-142/PKG-143/PKG-144: opt-in provisioning precedes validation and the snapshot.
  // Arrange
  const sandbox = writeSandboxScript([SANDBOX_INJECTED_STAGE_LINE]);
  const stubDir = writeStubNpm(sandbox.dir, 0);
  try {
    // Act
    const run = runSandboxScript(sandbox, ["--install"], stubDir);
    const invocations = readFileSync(join(sandbox.dir, NPM_INVOCATION_MARKER), "utf8").trim().split("\n");
    // Assert
    const expected_output = {
      status: 1,
      invocations: ["ci"],
      provisioningReported: true,
      missingReported: false,
      integrityHeld: true,
      failedPhase: 'RESULT: FAILED in phase "injected failure"',
    };
    assert.equal(run.status, expected_output.status);
    assert.deepEqual(invocations, expected_output.invocations);
    assert.equal(run.stdout.includes("provisioning: npm ci completed"), expected_output.provisioningReported);
    assert.equal(run.stderr.includes("MISSING:"), expected_output.missingReported);
    assert.equal(
      run.stdout.includes("repository state differs") || run.stderr.includes("repository state differs"),
      !expected_output.integrityHeld,
      "provisioning must not change the integrity baseline (PKG-143)",
    );
    assert.equal(run.stdout.includes(expected_output.failedPhase), true);
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

/**
 * @brief Sandbox proof that a failing `npm ci` aborts the run in the provisioning phase.
 * @details Runs a script copy with `--install` and a `npm` stub exiting 7, then asserts a non-zero
 * status, the FAILED `provisioning` phase result line, and that no release-gating stage executed
 * (PKG-142).
 * @satisfies PKG-142, TST-038
 */
test("test_pre_release_check_install_flag_aborts_when_provisioning_fails", () => {
  // PKG-142: a failing npm ci terminates the run before the first stage.
  // Arrange
  const sandbox = writeSandboxScript([]);
  const stubDir = writeStubNpm(sandbox.dir, 7);
  try {
    // Act
    const run = runSandboxScript(sandbox, ["--install"], stubDir);
    // Assert
    const expected_output = {
      status: 1,
      failedPhase: 'RESULT: FAILED in phase "provisioning"',
      diagnostic: "npm ci exited non-zero",
      stageRan: false,
    };
    assert.equal(run.status, expected_output.status);
    assert.equal(run.stdout.includes(expected_output.failedPhase), true);
    assert.equal(run.stderr.includes(expected_output.diagnostic), true);
    assert.equal(run.stdout.includes("publish-version guard"), expected_output.stageRan);
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

/**
 * @brief Sandbox proof that unsupported arguments are rejected before any prerequisite work.
 * @details Runs a script copy with an unsupported token and asserts a non-zero status, the `usage`
 * FAILED phase result line naming the offending argument, and that no `npm` child was spawned
 * (PKG-145).
 * @satisfies PKG-145, TST-038
 */
test("test_pre_release_check_rejects_unsupported_arguments", () => {
  // PKG-145: only the explicit --install flag is accepted.
  // Arrange
  const sandbox = writeSandboxScript([]);
  const stubDir = writeStubNpm(sandbox.dir, 0);
  try {
    // Act
    const run = runSandboxScript(sandbox, ["--force"], stubDir);
    const npmInvoked = existsSync(join(sandbox.dir, NPM_INVOCATION_MARKER));
    // Assert
    const expected_output = {
      status: 1,
      usagePhase: 'RESULT: FAILED in phase "usage"',
      namesArgument: "unsupported argument: --force",
      npmInvoked: false,
    };
    assert.equal(run.status, expected_output.status);
    assert.equal(run.stdout.includes(expected_output.usagePhase), true);
    assert.equal(run.stderr.includes(expected_output.namesArgument), true);
    assert.equal(npmInvoked, expected_output.npmInvoked);
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

test("test_pre_release_check_builds_into_temporary_directory_outside_repository", () => {
  // PKG-061: the test build output directory is a private temp directory proven to be outside the repo.
  // Arrange
  const script = loadPreReleaseCheckScript();
  // Act
  const declaresTempBuildDir = script.includes(TEMP_BUILD_DIR_STATEMENT);
  const directsCompilerOutput = script.includes(TEMP_BUILD_OUTPUT_STATEMENT);
  const provesOutsideRepository = script.includes('is_outside_repository "$WORKDIR"');
  // Assert
  const expected_output = { declaresTempBuildDir: true, directsCompilerOutput: true, provesOutsideRepository: true };
  assert.deepEqual(
    { declaresTempBuildDir, directsCompilerOutput, provesOutsideRepository },
    expected_output,
  );
});

test("test_pre_release_check_executable_statements_reference_no_dist_entry", () => {
  // PKG-062/PKG-123/PKG-124: no executable statement creates, modifies, deletes, reads, or validates
  // any repository dist/ entry, and no dist-oriented release stage is invoked.
  // Arrange
  const script = loadPreReleaseCheckScript();
  // Act
  const statements = executableStatements(script);
  const forbiddenHits = FORBIDDEN_EXECUTABLE_TOKENS.filter((forbidden) => statements.includes(forbidden));
  // Assert
  const expected_output: string[] = [];
  assert.deepEqual(forbiddenHits, expected_output);
});

test("test_pre_release_check_sandbox_run_fails_fast_on_injected_failing_stage", () => {
  // PKG-059/PKG-060 (TST-024 runtime evidence): an injected first-stage failure stops the
  // pipeline with exit 1 before any later stage can pass.
  // Arrange
  const sandbox = writeSandboxScript([SANDBOX_INJECTED_STAGE_LINE]);
  try {
    // Act
    const run = spawnSync("bash", [sandbox.scriptPath], {
      encoding: "utf8",
      timeout: SANDBOX_TIMEOUT_MS,
      cwd: sandbox.dir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    // Assert
    const expected_output = { status: 1, passesEmitted: false, failureReported: true };
    assert.equal(run.status, expected_output.status);
    assert.equal(
      (run.stdout ?? "").includes("PASS"),
      expected_output.passesEmitted,
      "no later stage may pass after the first failed stage (PKG-059)",
    );
    assert.equal(
      (run.stderr ?? "").includes("FAILED"),
      expected_output.failureReported,
      "the failing stage must report FAILED on stderr (PKG-059)",
    );
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

/**
 * @brief Sandbox proof that a populated `dist/` directory is never touched by the pipeline.
 * @details Seeds a `dist` directory with a sentinel file before running a temp-dir script copy with
 * an injected failing stage, then asserts fail-fast exit 1 with the sentinel byte-identical and the
 * directory listing unchanged, proving complete independence from a populated `dist/` (PKG-062,
 * PKG-124). Deterministic: offline child run, bounded timeout, temp-dir only.
 * @satisfies PKG-062, PKG-124, PKG-059, TST-024
 */
test("test_pre_release_check_sandbox_preserves_populated_dist_untouched", () => {
  // PKG-062/PKG-124: a populated dist directory survives the run byte-identically.
  // Arrange
  const sandbox = writeSandboxScript([SANDBOX_INJECTED_STAGE_LINE]);
  const artifactDir = join(sandbox.dir, "dist");
  mkdirSync(artifactDir, { recursive: true });
  const sentinelPath = join(artifactDir, "pre-existing.marker");
  writeFileSync(sentinelPath, "pre-existing", "utf8");
  try {
    // Act
    const run = spawnSync("bash", [sandbox.scriptPath], {
      encoding: "utf8",
      timeout: SANDBOX_TIMEOUT_MS,
      cwd: sandbox.dir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    // Assert
    const expected_output = { status: 1, sentinel: "pre-existing", entries: ["pre-existing.marker"] };
    assert.equal(run.status, expected_output.status);
    assert.equal(readFileSync(sentinelPath, "utf8"), expected_output.sentinel);
    assert.deepEqual(readdirSync(artifactDir), expected_output.entries);
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

/**
 * @brief Sandbox proof that the pipeline outcome is independent of an absent `dist/` directory.
 * @details Runs a temp-dir script copy without any `dist` directory and asserts fail-fast exit 1 with
 * no `dist` directory created afterwards (PKG-062, PKG-124). Deterministic: offline child run,
 * bounded timeout, temp-dir only.
 * @satisfies PKG-062, PKG-124, PKG-059, TST-024
 */
test("test_pre_release_check_sandbox_never_creates_dist", () => {
  // PKG-062/PKG-124: an absent dist directory stays absent after the run.
  // Arrange
  const sandbox = writeSandboxScript([SANDBOX_INJECTED_STAGE_LINE]);
  const artifactDir = join(sandbox.dir, "dist");
  try {
    // Act
    const run = spawnSync("bash", [sandbox.scriptPath], {
      encoding: "utf8",
      timeout: SANDBOX_TIMEOUT_MS,
      cwd: sandbox.dir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    // Assert
    const expected_output = { status: 1, artifactCreated: false };
    assert.equal(run.status, expected_output.status);
    assert.equal(existsSync(artifactDir), expected_output.artifactCreated);
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

/**
 * @brief Sandbox proof of the passing static source-code check stage.
 * @details Runs a script copy whose sandbox root carries materialized toolchain binaries and a
 * PATH-injected `cli-usereq` stub; the stub records the invocation and prints a verbose stdout
 * marker, and a failing stage is injected immediately after the static source-code check. Asserts
 * the recorded invocation is exactly `static-check --prj-base <sandbox root>` (the repository base
 * path, PKG-147), the verbose marker never reaches stdout (discarded to `/dev/null`), the stage
 * passes, and the pipeline continues to the injected failure.
 * @satisfies PKG-147, PKG-059, TST-024
 */
test("test_pre_release_check_static_source_check_runs_checker_with_discarded_stdout", () => {
  // PKG-147: the stage runs cli-usereq on the repository base path and discards its stdout.
  // Arrange
  const sandbox = writeSandboxScript([SANDBOX_INJECTED_STAGE_LINE], 1);
  materializeToolchainBinaries(sandbox.dir);
  const stubDir = writeStubCliUsereq(sandbox.dir, 0);
  try {
    // Act
    const run = runSandboxScript(sandbox, [], stubDir);
    const invocations = readFileSync(join(sandbox.dir, STATIC_CHECK_INVOCATION_MARKER), "utf8").trim().split("\n");
    // Assert
    const expected_output = {
      status: 1,
      invocation: `static-check --prj-base ${sandbox.dir}`,
      verboseDiscarded: false,
      stagePassed: true,
      failedPhase: 'RESULT: FAILED in phase "injected failure"',
    };
    assert.equal(run.status, expected_output.status);
    assert.deepEqual(invocations, [expected_output.invocation]);
    assert.equal(
      run.stdout.includes(STATIC_CHECK_VERBOSE_MARKER),
      expected_output.verboseDiscarded,
      "the checker stdout must be discarded to /dev/null (PKG-147)",
    );
    assert.equal(run.stdout.includes("static-source check: PASS"), expected_output.stagePassed);
    assert.equal(run.stdout.includes(expected_output.failedPhase), true);
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

/**
 * @brief Sandbox proof that a failing static source-code check aborts the gate.
 * @details Runs a script copy with a PATH-injected `cli-usereq` stub exiting 7 and materialized
 * toolchain binaries. Asserts exit 1, the FAILED `static-source check` phase result, the stderr
 * diagnostic naming the failed static check, and that no later release-gating stage ran (PKG-059).
 * @satisfies PKG-147, PKG-059, TST-024
 */
test("test_pre_release_check_static_source_check_aborts_when_checker_fails", () => {
  // PKG-147: a non-zero static check terminates the run in the static-source check phase.
  // Arrange
  const sandbox = writeSandboxScript([]);
  materializeToolchainBinaries(sandbox.dir);
  const stubDir = writeStubCliUsereq(sandbox.dir, 7);
  try {
    // Act
    const run = runSandboxScript(sandbox, [], stubDir);
    // Assert
    const expected_output = {
      status: 1,
      failedPhase: 'RESULT: FAILED in phase "static-source check"',
      diagnostic: "cli-usereq static-check exited non-zero",
      laterStageRan: false,
    };
    assert.equal(run.status, expected_output.status);
    assert.equal(run.stdout.includes(expected_output.failedPhase), true);
    assert.equal(run.stderr.includes(expected_output.diagnostic), true);
    assert.equal(run.stdout.includes("publish-version guard"), expected_output.laterStageRan);
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});

/**
 * @brief Sandbox proof that a PATH without `cli-usereq` aborts the gate naming it.
 * @details Runs a script copy whose PATH is replaced by a minimal directory omitting `cli-usereq`
 * while shimming the preflight and EXIT-trap commands through absolute-path forwards. Asserts exit
 * 1, the FAILED `static-source check` phase result, the diagnostic naming the missing program, no
 * later stage, and a clean trap (integrity verified, work directory removed, PKG-082, PKG-084).
 * @satisfies PKG-148, PKG-059, TST-024
 */
test("test_pre_release_check_static_source_check_aborts_when_cli_usereq_missing", () => {
  // PKG-148: a PATH without cli-usereq aborts the gate in the static-source check phase.
  // Arrange
  const sandbox = writeSandboxScript([]);
  const absentDir = writeUsereqAbsentPathDir(sandbox.dir);
  materializeToolchainBinaries(sandbox.dir);
  try {
    // Act
    const run = runSandboxScript(sandbox, [], undefined, absentDir);
    // Assert
    const expected_output = {
      status: 1,
      failedPhase: 'RESULT: FAILED in phase "static-source check"',
      diagnostic: "required command not found on PATH: cli-usereq",
      laterStageRan: false,
      cleanTrap: true,
    };
    assert.equal(run.status, expected_output.status);
    assert.equal(run.stdout.includes(expected_output.failedPhase), true);
    assert.equal(run.stderr.includes(expected_output.diagnostic), true);
    assert.equal(run.stdout.includes("publish-version guard"), expected_output.laterStageRan);
    assert.equal(
      run.stderr.includes("cleanup or integrity"),
      !expected_output.cleanTrap,
      "the absence abort must keep integrity and cleanup intact (PKG-082, PKG-084)",
    );
  } finally {
    rmSync(sandbox.dir, { recursive: true, force: true });
  }
});
