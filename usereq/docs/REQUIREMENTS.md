# mcp-google-api Requirements

## 1. Introduction

### 1.1 Document Rules
This document MUST follow these authoring rules (LLM-first, normative SRS):
- This document MUST be written and maintained in English.
- Use RFC 2119 keywords exclusively (MUST, MUST NOT, SHOULD, SHOULD NOT, MAY). Do not use "shall".
- In requirements sections, every bullet MUST be a requirement and MUST start with a unique, stable Requirement ID (e.g., **REQ-001**).
- Requirement IDs MUST be stable: never renumber, reuse, or repurpose an ID. Only the dedicated reorganization workflow may renumber and it MUST emit an old→new ID mapping.
- Requirement ID prefixes MUST be consistent; this document uses: PRJ (project function), CTN (project constraint), DES (design/implementation constraint), REQ (observable function), TST (test requirement), PKG (packaging and publication).
- Each requirement MUST be atomic, single-sentence, and testable; target <= 35 words per requirement; split any compound behavior into separate IDs.
- Write for other LLM Agents and automated parsers (high semantic density; no filler).
- On every change to this document:
  - Keep the first line as a level-1 title beginning with `# `.
  - Do NOT add YAML front matter or in-document revision history; use git history / CHANGELOG.md for change tracking.

### 1.2 Project Scope
`mcp-google-api` (v0.0.0, GPL-3.0-only) is a Model Context Protocol (MCP) server exposing Google APIs to AI agents over stdio or Streamable HTTP (standalone or as a systemd user service); the currently implemented family is Google Maps with 21 tools (geocoding, Places API (New), Address Validation, Area Insights, Routes, Weather, Air Quality, Time Zone, Elevation, Static Maps), plus a standalone CLI (`doctor`, `exec`, `batch-geocode`, `snippet`, `auto-update <enable|disable|1|0>`, `tools <list|*>`, `host <host>`, `port <port>`, `api-key`, `service <install|uninstall|status|start|stop|restart|reload|unit>`, `start`/`run` with `--stdio` or `--service`) and a schema-driven configuration interface (`--print [Path]`, `--info [Path]`, `--print-raw`, `--get Path`, `--set Path Value`, `--unset Path`). Boundaries: read-only Google API queries only; no persistence beyond user-authorized settings/cache/systemd unit files, no caching layer, no user management, no write operations.

Project file/folder structure (evidence: repository tree):

```
mcp-google-api/
├── .github/workflows/           # GitHub Actions: release-npm.yml (tag release: publish the committed dist tarball)
├── bin/                         # mcp-google-api.mjs installed-bin launcher
├── dist/                        # Committed release artifact: mcp-google-api-<version>.tgz
├── docs/                        # Usage docs (CONFIGURATION.md, TOOLS.md)
├── scripts/                     # mcp-google-api.sh launcher + build.sh release-artifact generator and obsolete-build cleaner + pre-release-check.sh release gate
├── tools/                       # check-publish-version.mjs publish guard + check-release-artifacts.mjs artifact validator
├── src/
│   ├── cli.ts                   # yargs entry: doctor, exec, batch-geocode, server start
│   ├── config.ts                # serverConfigs registry, tool annotations, filterTools()
│   ├── index.ts                 # Logger (stderr) + internal shared exports
│   ├── core/
│   │   └── BaseMcpServer.ts     # MCP server: stdio + Streamable HTTP, per-session state
│   ├── services/
│   │   ├── MapsPlatformService.ts # Address Validation and Area Insights REST client
│   │   ├── NewPlacesService.ts  # Places API (New) client + response transforms
│   │   ├── PlacesSearcher.ts    # Facade: 21 operations incl. composite tools
│   │   ├── RoutesService.ts     # Routes API REST client (fetch)
│   │   └── toolclass.ts         # Legacy GoogleMapsTools client (other Maps APIs)
│   ├── tools/
│   │   └── maps/                # 21 MCP tool modules (NAME/DESCRIPTION/SCHEMA/ACTION)
│   └── utils/
│       ├── apiKeyManager.ts     # ApiKeyManager singleton (key resolution priority)
│       ├── autoUpdate.ts        # npm registry update check (stderr-only)
│       ├── clientSnippets.ts    # Generic MCP-client registration snippet renderer
│       ├── configResolver.ts    # typed runtime config resolution + secret masking
│       ├── requestContext.ts    # AsyncLocalStorage request context (apiKey, sessionId)
│       ├── serviceManager.ts    # systemd user service unit generation & systemctl wrapper
│       ├── serviceRuntime.ts    # service mode runtime, signals, SIGHUP live reload
│       ├── serviceUpdater.ts    # periodic service auto-updater (non-blocking npm upgrade)
│       └── toolProfiles.ts      # tool -> Google API dependency profiles
├── tests/                       # node:test unit suites + smoke.test.ts (live e2e)
├── package.json
├── eslint.config.js             # ESLint flat config (typescript-eslint base; checks src/ and tests/)
├── tsconfig.json
└── tsup.config.ts
```

Components and libraries (evidence: `package.json` `dependencies`/`devDependencies`, direct imports in `src/`):
- `@modelcontextprotocol/sdk` ^1.32.0 — McpServer, StdioServerTransport, StreamableHTTPServerTransport (`src/core/BaseMcpServer.ts`).
- `@googlemaps/places` ^3.1.0 — PlacesClient for Places API (New) (`src/services/NewPlacesService.ts`).
- `@googlemaps/google-maps-services-js` ^3.4.0 — legacy Client for geocode/reverse-geocode/timezone/elevation (`src/services/toolclass.ts`).
- `express` ^4.21.2 — HTTP server hosting `/mcp` (`src/core/BaseMcpServer.ts`).
- `yargs` ^17.7.2 — CLI command parsing (`src/cli.ts`).
- `zod` ^3.25.0 — tool input schemas (`src/tools/maps/*.ts`, `src/config.ts`).
- Dev toolchain: `typescript` ^5.7.3, `tsup` ^8.4.0 (ESM build), `tsx` ^4.19.2 (test runner), `typescript-eslint` ^8.72.1 (ESLint linting via `eslint.config.js`).

## 2. Project Requirements

### 2.1 Project Functions
- **PRJ-001**: MUST expose 21 Google Maps MCP tools: maps_geocode, maps_reverse_geocode, maps_search_nearby, maps_search_places, maps_place_details, maps_directions, maps_distance_matrix, maps_elevation, maps_timezone, maps_weather, maps_explore_area, maps_plan_route, maps_compare_places, maps_air_quality, maps_static_map, maps_batch_geocode, maps_search_along_route, maps_local_rank_tracker, maps_autocomplete, maps_validate_address, maps_area_insights.
- **PRJ-002**: MUST serve tool calls over both stdio transport and Streamable HTTP transport at endpoint path `/mcp`.
- **PRJ-003**: MUST provide a standalone CLI with commands: `doctor`, `exec`, `batch-geocode`, `snippet`, `auto-update`, `tools`, `host`, `port`, `api-key`, `service`, `start`/`run`, and `--upgrade`/`--uninstall`/`--ver`/`--version`.
- **PRJ-004**: MUST provide composite tools (explore-area, plan-route, compare-places, search-along-route, local-rank-tracker) that chain geocoding, search, details, and routing calls internally.
- **PRJ-005**: MUST support per-request and per-session Google Maps API keys so concurrent HTTP clients use isolated credentials.
- **PRJ-006**: MUST allow restricting exposed tools via the persisted `enabledTools` settings field configured through the `tools` CLI command and resolved through the central typed configuration.
- **PRJ-007**: MUST provide CLI batch geocoding of address files or stdin with bounded concurrency and JSON summary output.
- **PRJ-008**: MUST report machine-readable JSON on stdout and diagnostics on stderr in all CLI modes except human-readable `api-key`, `auto-update`, `tools`, `host`, `port`, and `service` operation reports.
- **PRJ-009**: MUST provide machine-readable tool/API dependency profiles covering all 21 tools, including the tool dependencies of composite tools.
- **PRJ-010**: MUST provide a `snippet` CLI command that prints generic stdio and Streamable HTTP MCP-client JSON snippets without modifying any client configuration file.
- **PRJ-016**: MUST identify the distribution package, bin, CLI script name, and user-facing messages as `mcp-google-api` with no references to the superseded `mcp-google-map` name.
- **PRJ-017**: MUST scope the server to Google APIs at large, with Google Maps as the currently implemented API family (PRJ-001).
- **PRJ-018**: MUST ship `scripts/mcp-google-api.sh`, named after the installed `mcp-google-api` distribution bin, launching the local repository copy.
- **PRJ-019**: `scripts/mcp-google-api.sh` MUST rebuild the runtime bundle from the current repository sources into a private temporary build directory outside the repository working tree when `node_modules/.bin/tsup` is executable.
- **PRJ-020**: The installed `mcp-google-api` bin MUST execute packaged `dist/cli.js`, forwarding arguments and OS signals (`SIGINT`, `SIGTERM`, `SIGHUP`) unchanged with no implicit install or build steps.
- **PRJ-021**: When the packaged `dist/cli.js` artifact is missing, the installed `mcp-google-api` bin MUST print JSON build-remediation guidance on stderr and exit non-zero.
- **PRJ-022**: `scripts/mcp-google-api.sh` MUST forward every argument unchanged to the resolved temporary runtime bundle and propagate its exit code.
- **PRJ-023**: MUST expose the persisted configuration through the command flags `--print [Path]`, `--info [Path]`, `--print-raw`, `--get Path`, `--set Path Value`, and `--unset Path`.
- **PRJ-024**: When neither the linked compiler nor the committed release tarball is available, `scripts/mcp-google-api.sh` MUST abort non-zero naming every missing bundle source and the manual remediation commands.
- **PRJ-025**: `scripts/mcp-google-api.sh` MUST NOT create, modify, or delete any `dist/` entry, including the committed release tarball.
- **PRJ-026**: `scripts/mcp-google-api.sh` MUST ignore every repository `dist/` entry other than the committed `<package name>-<version>.tgz` release artifact.
- **PRJ-027**: `scripts/mcp-google-api.sh` MUST remove its private temporary build directory on exit, on success and failure, preserving the original exit status.
- **PRJ-028**: `scripts/mcp-google-api.sh` MUST leave the repository working tree and index unchanged after execution.
- **PRJ-029**: When `node_modules/.bin/tsup` is not executable, `scripts/mcp-google-api.sh` MUST materialize the runtime bundle from the committed `dist/<package name>-<version>.tgz` release artifact into the private temporary build directory.
- **PRJ-030**: MUST support unattended background execution as a systemd user service (`mcp-google-api.service`) managed via `systemctl --user` and `mcp-google-api service` subcommands.
- **PRJ-031**: MUST transparently auto-update the running systemd user service on a configurable interval (default 5 minutes) via non-blocking upgrade and soft-shutdown restart.

### 2.2 Project Constraints
- **CTN-001**: MUST declare all tools read-only, non-destructive, idempotent, and open-world via MCP tool annotations (evidence: `MAPS_TOOL_ANNOTATIONS`, `src/config.ts`).
- **CTN-002**: MUST require a Google Maps API key from the persisted user settings (REQ-142) or a per-request HTTP header before any tool call executes; environment variables MUST NOT supply the API key.
- **CTN-003**: MUST reserve stdio-mode stdout exclusively for JSON-RPC frames, dropping non-JSON stdout writes.
- **CTN-004**: MUST default Places API result language to English (`languageCode: "en"`).
- **CTN-005**: MUST run on Node.js `>= 24`, declared in `package.json` `engines` and enforced identically by the `doctor` local check.
- **CTN-006**: MUST build and run as ECMAScript Modules only (`"type": "module"`, tsup ESM output).
- **CTN-008**: MUST NOT use any database or file-based persistence; all state is in-memory per process, except user-authorized local configuration files and the automatic-update idle cache under `~/.cache/mcp-google-api/`.
- **CTN-009**: MUST keep `tools/` version-controlled via `!tools/` and `!tools/**/*` exceptions appended at the tail of the `.gitignore` included-paths section.
- **CTN-010**: MUST keep `bin/` version-controlled via `!bin/` and `!bin/**/*` exceptions appended at the tail of the `.gitignore` included-paths section.

### 2.3 Packaging and Publication
- **PKG-001**: MUST keep `README.md` free of placeholder markers and of badges that do not match the Node.js runtime declared in `package.json` `engines`.
- **PKG-002**: MUST resolve every `README.md` navigation-menu anchor to an existing section heading in the same document.
- **PKG-003**: MUST document in `README.md` the standard flow: package installation, `api-key` configuration, server execution (stdio, Streamable HTTP, and systemd user service), and `doctor` verification.
- **PKG-005**: MUST define a `prepublishOnly` script in `package.json` that runs the version guard and build whenever `npm publish` executes lifecycle scripts.
- **PKG-006**: MUST set one identical non-`0.0.0` semantic version across `package.json`, `package-lock.json`, and the `README.md` title for every published release.
- **PKG-007**: MUST print only the distribution package name `mcp-google-api` in user-facing doctor messages.
- **PKG-008**: MUST trigger the release workflow only on pushed tags matching `v[0-9]+.[0-9]+.[0-9]+` whose commit is reachable from `master` or `develop`.
- **PKG-009**: MUST resolve the tagged commit's reachability from `origin/master` and `origin/develop` in one gate step preceding every install, build, pack, and publish step.
- **PKG-010**: MUST publish the package to npm from the release workflow via npm OIDC Trusted Publishing with provenance attestation and `--access public`, without long-lived npm tokens.
- **PKG-011**: MUST generate the GitHub Release body from a commit-based changelog (`mode: COMMIT`) categorizing commits by conventional-commit title prefix, with the category set, ignore labels, transformer, ASC `mergedAt` sort, and compare-link template.
- **PKG-012**: MUST attach the npm package tarball (not raw sources) as the GitHub Release asset, failing the release on unmatched files.
- **PKG-013**: MUST disable GitHub auto-generated release notes when the commit-based changelog is used.
- **PKG-014**: MUST pin the release workflow Node.js runtime to major 24 (CTN-005 floor) and disable dependency caching in the release workflow.
- **PKG-016**: MUST document configuration prerequisites in `README.md` and `docs/CONFIGURATION.md`: single Google Maps API key configured via `api-key`, enabled Google services, minimal operational subset, `tools` command restriction, and post-install `doctor` verification.
- **PKG-017**: MUST fail `npm publish` via the `prepublishOnly` guard when the `package.json` version is `0.0.0`-based or carries a prerelease or build suffix.
- **PKG-018**: MUST document in `README.md` the migration of the HTTP default bind from `0.0.0.0` to loopback `127.0.0.1`, including the `--host 0.0.0.0` opt-in.
- **PKG-019**: MUST provide a single `npm run verify` pipeline (typecheck, unit tests, build) and keep helper scripts other than the PRJ-018 development launcher free of implicit chained install/build steps.
- **PKG-022**: MUST keep every documented example, including stdio, Streamable HTTP, and systemd user service usage, consistent with supported CLI flags, headers, and transports.
- **PKG-025**: MUST document the `api-key` command as the only API-key configuration path and the stdio startup key guard in README.md.
- **PKG-026**: MUST restrict GitHub Actions to packing and publishing the release artifacts committed in the tagged commit, triggered by a version tag passing the branch gate (PKG-008, PKG-009).
- **PKG-027**: MUST run the release pipeline (branch gate, artifact packing, publish, changelog, GitHub Release) in exactly one workflow job with no parallel or separate release jobs.
- **PKG-028**: MUST fail the release job before any pack, publish, or release-creation step when the tagged commit is reachable from neither `origin/master` nor `origin/develop`, so foreign-branch tags never release.
- **PKG-029**: MUST define the npm release workflow in the file `.github/workflows/release-npm.yml` implementing the PKG-008 tag-triggered release pipeline.
- **PKG-030**: MUST grant the release job `id-token: write` permission so `npm publish` authenticates through the GitHub Actions OIDC token.
- **PKG-031**: MUST NOT reference the `NPM_TOKEN` secret or set `NODE_AUTH_TOKEN` anywhere in the release workflow.
- **PKG-032**: MUST run the release `npm publish` step on the pinned release Node.js runtime bundling npm >= 11.5.1, the minimum version supporting OIDC Trusted Publishing.
- **PKG-033**: MUST declare the `package.json` `license` field as the SPDX expression `GPL-3.0-only`, not the deprecated SPDX identifier `GPL-3.0`.
- **PKG-034**: MUST state SPDX identifier `GPL-3.0-only` in the README.md license badge and License section, matching the `package.json` `license` value.
- **PKG-035**: MUST declare no `package.json` `main` or `exports` library entry; the only runtime entry is the `bin` launcher forwarding to `dist/cli.js` (PRJ-020).
- **PKG-036**: MUST include `CHANGELOG.md` in the published tarball via the `package.json` `files` allowlist.
- **PKG-037**: MUST keep the `package-lock.json` root `name` and `version` fields identical to the `package.json` values.
- **PKG-038**: MUST restrict packed tarball contents to the runtime paths `bin/` and `dist/` plus npm-invariant metadata files, excluding tests, local configuration, and secret files.
- **PKG-039**: MUST NOT declare `"private": true` in `package.json`, keeping the package publishable under npm registry policy.
- **PKG-040**: MUST declare one registry-valid package name (lowercase, URL-safe, max 214 characters) in `package.json` and `package-lock.json`.
- **PKG-041**: MUST run GitHub Actions workflow steps on the Node.js 24 runner runtime using action versions built for Node.js 24.
- **PKG-042**: MUST run the release `npm publish` step only when the gate resolves the tagged commit as reachable from `origin/master`.
- **PKG-043**: MUST run artifact packing, changelog, and GitHub Release creation with the tarball asset for tags reachable from `origin/develop` but not `origin/master`, skipping only npm publication.
- **PKG-044**: MUST append an `Acknowledgments` section as the last section of `README.md`, thanking CabLate for the upstream contribution without naming the superseded project.
- **PKG-045**: MUST derive the published npm package, packed tarball name, and GitHub-Release asset glob from the distribution package name `mcp-google-api` (PRJ-016, PKG-040).
- **PKG-046**: MUST open README.md with a `[!CAUTION]` pre-header disclaimer marking the project as strictly experimental, pre-alpha, and personal-use-only.
- **PKG-047**: MUST format the README.md title exactly as `# mcp-google-api / MCP Google API server (<version>)` with `<version>` matching the `package.json` version.
- **PKG-048**: MUST group the README.md badges in one `<p align="center">` block placed immediately below the title.
- **PKG-049**: MUST place the README.md description in a `<p align="center">` block starting with an HTML `<strong>` one-line summary followed by `<br>` and a detailed explanation.
- **PKG-050**: MUST place the README.md quick index in a `<p align="center">` block as `<a href="#anchor">` links to Feature Highlights, Quick Start, Requirements, User's Guide, and Acknowledgments separated by `|`.
- **PKG-051**: MUST place the README.md status line and IMPORTANT NOTICE line in one final header `<p align="center">` block separated by `<br>`.
- **PKG-052**: After its title, README.md MUST contain exactly these level-1 sections in order: Feature Highlights, Quick Start, Requirements, User's Guide, Documentation, License, Acknowledgments.
- **PKG-053**: MUST present README.md Quick Start steps in the order installation, configuration, execution, deferring optional configuration details to the User's Guide.
- **PKG-054**: README.md MUST document the stdio transport as the MCP-client launch mode: `mcp-google-api start --stdio`, JSON-RPC over stdin/stdout, stdout reserved for protocol frames.
- **PKG-055**: README.md MUST document the Streamable HTTP transport serving MCP at `http://<host>:<port>/mcp` with `--host`/`--port` overrides and per-request API-key headers.
- **PKG-056**: README.md MUST state per-transport applicability: stdio for locally registered MCP clients, Streamable HTTP for remote or multi-client access with per-session isolation.
- **PKG-057**: The PKG-005 version guard MUST be implemented as `tools/check-publish-version.mjs`, wired as the first `prepublishOnly` stage via the `check:publish-version` script.
- **PKG-058**: MUST ship `scripts/pre-release-check.sh` running the release-gating stages: a `cli-usereq` static source-code check, the `check:publish-version` guard, typecheck, unit tests, a production build into a temporary directory outside the repository, and verification of those temporary build artifacts.
- **PKG-059**: `scripts/pre-release-check.sh` MUST execute the release-gating stages in order: static source-code check, publish-version guard, typecheck, unit tests, temporary-directory build, temporary-artifact verification, aborting at the first failed stage.
- **PKG-060**: `scripts/pre-release-check.sh` MUST exit 0 only when every stage passes, MUST exit non-zero otherwise, and MUST NOT run package publication.
- **PKG-061**: `scripts/pre-release-check.sh` MUST write every test-build output into a private temporary directory located outside the repository working tree.
- **PKG-062**: `scripts/pre-release-check.sh` MUST NOT create, modify, delete, chmod, or clean any entry of the repository `dist/` directory.
- **PKG-123**: `scripts/pre-release-check.sh` MUST NOT read, list, compare, or validate any repository `dist/` entry or repository release tarball.
- **PKG-124**: The `scripts/pre-release-check.sh` outcome MUST be independent of the repository `dist/` content in every state: absent, empty, and populated.
- **PKG-064**: README.md MUST document the `--upgrade` command with its `--develop`/`--dev` channel options and its `--force` forced-reinstall option.
- **PKG-065**: MUST ship `scripts/build.sh` as the standalone release artifact generator and obsolete-build cleaner, runnable without any prior execution of `scripts/pre-release-check.sh`.
- **PKG-066**: `scripts/build.sh` MUST resolve the repository root from its own location and MUST produce identical outputs regardless of the invocation working directory.
- **PKG-067**: `scripts/build.sh` MUST abort non-zero before any build step when Node.js major version is below 24, when `node` or `npm` is absent, or when `node_modules/.bin/tsup` is absent, naming the missing prerequisite.
- **PKG-068**: `scripts/build.sh` MUST NOT install dependencies and MUST NOT publish packages.
- **PKG-069**: `scripts/build.sh` MUST generate the single ESM runtime bundle through the `build` npm script, writing `dist/cli.js` and no other JavaScript artifact.
- **PKG-071**: `scripts/build.sh` MUST remove before the first build step every generated output and every version-stamped artifact of earlier builds in `dist/`, without removing version-free non-generated entries.
- **PKG-072**: `scripts/build.sh` MUST classify as generated every file in `dist/` matching `*.js`, `*.js.map`, `*.d.ts`, `*.d.ts.map`, `*.tgz`, `*.tsbuildinfo`, or `*.tmp`; every other entry is non-generated.
- **PKG-073**: `scripts/build.sh` MUST exit non-zero naming the failing phase when any build phase fails.
- **PKG-074**: `scripts/build.sh` MUST print the path and byte size of every generated artifact in `dist/` on success, and MUST exit 0 only after every generation and verification step passes.
- **PKG-075**: `tools/check-release-artifacts.mjs` MUST validate the packed tarball contents: every entry MUST be an npm invariant file or lie under `bin/` or `dist/` (PKG-038), and required entries MUST exist.
- **PKG-076**: `tools/check-release-artifacts.mjs` MUST verify that the tarball `package/package.json` `name` and `version` equal the repository `package.json` values and that every `bin` target exists in the tarball.
- **PKG-078**: `tools/check-release-artifacts.mjs` MUST verify that the packed `dist/` tree holds exactly the single runtime bundle `dist/cli.js` and no other JavaScript artifact.
- **PKG-079**: `tools/check-release-artifacts.mjs` MUST verify syntax of the packed `dist/cli.js` and MUST execute the repository `dist/cli.js --help` with exit code 0 and `mcp-google-api` on stdout while that build artifact still exists.
- **PKG-080**: `scripts/pre-release-check.sh` MUST verify the temporary build artifacts after the build stage: each emitted entry exists, is non-empty, and passes `node --check`.
- **PKG-081**: `scripts/pre-release-check.sh` MUST validate the toolchain before the first stage: Node.js >= 24, `git`, `npm`, `diff`, `cmp`, and the installed binaries `node_modules/.bin/tsc`, `tsup`, and `tsx`, naming each missing item.
- **PKG-082**: `scripts/pre-release-check.sh` MUST snapshot `git status --porcelain --ignored` before the first stage and MUST exit non-zero when the post-run snapshot differs, covering tracked, untracked, and git-ignored leftovers.
- **PKG-083**: `scripts/pre-release-check.sh` MUST exit non-zero before any stage when the working directory is not a git work tree, because repository integrity cannot be verified.
- **PKG-084**: `scripts/pre-release-check.sh` MUST remove its private temporary build directory on exit, on success and failure.
- **PKG-085**: `scripts/pre-release-check.sh` MUST run its cleanup in an EXIT trap and MUST preserve the original failing exit status when cleanup or integrity verification also fails.
- **PKG-086**: `scripts/pre-release-check.sh` MUST exit non-zero when every stage passes but cleanup or integrity verification fails.
- **PKG-087**: `scripts/pre-release-check.sh` MUST handle SIGINT, SIGTERM, and SIGHUP by exiting through the EXIT trap with status 130, 143, and 129 respectively.
- **PKG-088**: `scripts/pre-release-check.sh` MUST NOT invoke destructive git commands (`git clean`, `git reset`, `git stash`, `git checkout`, `git restore`).
- **PKG-089**: `scripts/pre-release-check.sh` MUST print a final result line naming `PASS` on success, or `FAILED` with the failing phase name and exit status otherwise.
- **PKG-090**: `.gitignore` MUST version-control exactly the `dist/` release tarball `<package name>-<version>.tgz` and MUST NOT version-control any other `dist/` output.
- **PKG-091**: MUST commit the current-version release tarball `dist/<package name>-<version>.tgz` so the release workflow resolves it from the tagged commit (PKG-111).
- **PKG-092**: `.gitignore` MUST keep the CTN-009 `!tools/` and CTN-010 `!bin/` exceptions at the tail of the included-paths section.
- **PKG-093**: `tools/check-release-artifacts.mjs` MUST reject every packed `*.tgz` entry at any path, so no package archive is nested inside the packed package.
- **PKG-102**: `scripts/build.sh` MUST pack the release tarball `dist/<package name>-<version>.tgz` through `npm pack --ignore-scripts` from the compiled tree.
- **PKG-103**: `tools/check-release-artifacts.mjs` MUST validate the tarball path given as its argument, defaulting to `dist/<package name>-<version>.tgz`, by extracting it into a private OS-temp directory outside `dist/` and removing it before exit.
- **PKG-104**: `scripts/build.sh` MUST run the obsolete-build cleanup of `dist/` as the first phase, before any compile step.
- **PKG-105**: The `scripts/build.sh` cleanup phase MUST remove every `dist/` file classified as generated by PKG-072, covering all package version numbers of earlier builds.
- **PKG-106**: The `scripts/build.sh` cleanup phase MUST prune emptied ancestor directories of removed artifacts, including `dist/` itself when empty, preserving every directory that still holds any entry.
- **PKG-107**: `scripts/build.sh` MUST exit non-zero with a `FAILED` diagnostic naming the failed entry when the cleanup phase cannot enumerate or remove a generated artifact.
- **PKG-108**: After every generation and verification step, `scripts/build.sh` MUST remove every `*.tsbuildinfo` and `*.tmp` file from `dist/` and delete its private work directory.
- **PKG-109**: `scripts/build.sh` MUST exit non-zero when `dist/` holds any entry beyond the current release tarball or when its private work directory survives the final cleanup.
- **PKG-110**: The release workflow MUST NOT install dependencies, build, pack, or run any verification script; it MUST resolve the pre-built `dist/<package name>-<version>.tgz` artifact.
- **PKG-111**: The release workflow MUST verify that the pre-built artifact exists, is non-empty, and belongs to the tagged commit before any publish or release step.
- **PKG-112**: The release workflow MUST publish with lifecycle scripts disabled, so no `prepublishOnly` or `prepare` build runs during publication.
- **PKG-113**: The release workflow MUST publish and release exactly the committed tarball and MUST NOT regenerate, repack, or revalidate it.
- **PKG-114**: `README.md` MUST resolve every documentation link from the published package by referencing absolute repository URLs for documents excluded from the tarball (PKG-038).
- **PKG-115**: Every Markdown document of the project (`README.md`, `CHANGELOG.md`, `docs/**`) MUST be written in English.
- **PKG-116**: `package.json` `files` MUST allowlist `bin` and `dist` and MUST exclude the committed `dist/*.tgz` archive from any repacking.
- **PKG-125**: The release pipeline MUST execute the ordered chain local `scripts/build.sh`, committed `dist/<package name>-<version>.tgz` tarball, release-job artifact resolution, then published package.
- **PKG-126**: The GitHub Release MUST attach exactly one asset, the committed `dist/<package name>-<version>.tgz` tarball.
- **PKG-127**: `tools/check-release-artifacts.mjs` MUST report a release failure naming every packed entry outside the publication allowlist, because repository sources are not release artifacts.
- **PKG-128**: The release workflow MUST verify exactly one committed tarball at `dist/<package name>-<version>.tgz` and zero source-archive artifacts before creating the GitHub Release.
- **PKG-129**: `package.json` `build` MUST invoke the installed `tsup` compiler directly for the single runtime entry `src/cli.ts`, emitting only `dist/cli.js`.
- **PKG-130**: The `build` lifecycle MUST remove every stale output of an earlier build from `dist/` before compiling.
- **PKG-131**: The `build` lifecycle MUST exit non-zero when the compile step fails.
- **PKG-132**: `scripts/build.sh` MUST treat every `dist/` file whose path carries a `MAJOR.MINOR.PATCH` token differing from the `package.json` version as an obsolete-build artifact.
- **PKG-133**: `scripts/build.sh` MUST exit non-zero naming every `dist/` entry that still carries a foreign version token after the compile step.
- **PKG-134**: `scripts/build.sh` MUST leave `dist/` holding exactly the current release tarball and no other entry after the final cleanup.
- **PKG-135**: `scripts/build.sh` MUST validate the packed tarball through `tools/check-release-artifacts.mjs` before removing the compiled bundle and reporting success.
- **PKG-136**: `scripts/build.sh` MUST remove the compiled `dist/cli.js` bundle after packing so `dist/` holds only the release tarball.
- **PKG-137**: `tools/check-release-artifacts.mjs` MUST reject a tarball whose basename differs from `<package name>-<package version>.tgz`.
- **PKG-140**: `scripts/pre-release-check.sh` MUST accept an explicit `--install` flag that provisions the dependency toolchain with `npm ci` before the first stage.
- **PKG-141**: The `--install` provisioning MUST be disabled by default and MUST execute no dependency install when the flag is absent.
- **PKG-142**: The `--install` provisioning MUST run `npm ci` in the repository root and MUST abort with a FAILED `provisioning` phase diagnostic when it exits non-zero.
- **PKG-143**: `scripts/pre-release-check.sh` MUST record the pre-run `git status --porcelain --ignored` snapshot after `--install` provisioning, so provisioning never changes the integrity baseline.
- **PKG-144**: After `--install` provisioning, the PKG-081 toolchain validation MUST run unchanged and MUST name every prerequisite that is still missing.
- **PKG-145**: `scripts/pre-release-check.sh` MUST reject every argument other than `--install` with a FAILED usage diagnostic on stderr and a non-zero exit status.
- **PKG-146**: `package.json` MUST define a `lint` script that runs ESLint over `src/` and `tests/` through the `eslint.config.js` flat configuration and MUST exit non-zero on any lint finding.
- **PKG-147**: `scripts/pre-release-check.sh` MUST run a static source-code check stage executing `cli-usereq static-check --prj-base <PROJECT BASE>` with stdout redirected to `/dev/null`, where `<PROJECT BASE>` is the repository base path.
- **PKG-148**: The static source-code check stage MUST abort the release gate with a FAILED diagnostic when the `cli-usereq` program is not available in `PATH`.

## 3. Requirements

### 3.1 Design and Implementation
- **DES-001**: MUST organize code in three layers: tool modules (`src/tools/maps/`), facade (`PlacesSearcher`), and API clients (`GoogleMapsTools`, `NewPlacesService`, `RoutesService`).
- **DES-002**: MUST export each tool module as `{ NAME, DESCRIPTION, SCHEMA, ACTION }` where SCHEMA is a zod object record and ACTION is an async handler.
- **DES-003**: MUST instantiate a new `PlacesSearcher` per tool invocation using `getCurrentApiKey()` from the request context.
- **DES-004**: MUST create a dedicated `McpServer` instance and `StreamableHTTPServerTransport` per HTTP session initialization (`src/core/BaseMcpServer.ts`).
- **DES-005**: MUST resolve API keys with priority `X-Google-Maps-API-Key` header, then session key, then default key (`ApiKeyManager.getApiKey`), ignoring `Authorization` headers.
- **DES-006**: MUST propagate per-request API keys via `AsyncLocalStorage` (`runWithContext`/`getCurrentApiKey`) with fallback to the startup default key configured from the persisted settings.
- **DES-007**: MUST have facade methods return `{ success: false, error }` objects instead of throwing, except composite methods (`resolveLocation`, `planRoute`, `comparePlaces`, `exploreArea` data errors) which throw.
- **DES-008**: MUST have every tool ACTION return `{ content: [{ type: "text", ... }], isError }`; failures set `isError: true` with the error text.
- **DES-009**: MUST call Routes API via native `fetch` against `https://routes.googleapis.com` with `X-Goog-Api-Key` and `X-Goog-FieldMask` headers (`RoutesService`).
- **DES-010**: MUST restrict Google API responses via explicit field-mask constants per operation (`NewPlacesService.placeFieldMask`, `searchNearbyFieldMask`, `searchTextFieldMask`, `RoutesService.COMPUTE_ROUTES_FIELD_MASK`, `COMPUTE_ROUTE_MATRIX_FIELD_MASK`).
- **DES-011**: MUST map Google API error codes 403/gRPC-7 to an "API key invalid or API not enabled" message and 429/gRPC-8 to a quota-exceeded message.
- **DES-012**: MUST map legacy travel-mode names driving/walking/bicycling/transit to Routes API DRIVE/WALK/BICYCLE/TRANSIT, defaulting unknown modes to DRIVE.
- **DES-013**: MUST prefer place IDs over coordinates when converting resolved locations to Routes waypoints, because Routes snaps coordinates to roads (`toRouteWaypoint`, `src/services/PlacesSearcher.ts`).
- **DES-014**: MUST implement doctor self-checks decoupled from server startup with injectable tool runner, Node version, and configuration dependencies for testing (`runDoctor`, `src/cli.ts`).
- **DES-015**: MUST resolve runtime configuration (`host`, `port`, `enabledTools`, `logLevel`, `autoUpdate`, `autoUpdateIntervalMinutes`, `apiKey`) in one typed resolver merging persisted settings and CLI overrides.
- **DES-016**: MUST mask secret values via a single masking helper in every diagnostic and command report.
- **DES-018**: MUST persist `{ "apiKey", "autoUpdate", "autoUpdateIntervalMinutes", "enabledTools", "host", "port", "logLevel" }` JSON at `~/.config/mcp-google-api/config.json` with atomic writes and default-normalizing loaders.
- **DES-021**: MUST derive the user settings directory from the distribution program name `mcp-google-api` (`~/.config/mcp-google-api`); shared or generic directories MUST NOT be used.
- **DES-022**: MUST implement the idle-gated version check and self-upgrade commands in a dedicated module with injectable clock, filesystem, fetch, logger, and child-process dependencies.
- **DES-023**: MUST persist the user-configured Google Maps API key as the `apiKey` field of the DES-018 settings file, reusing atomic write and malformed-content tolerance; unset keys persist and load as the empty string.
- **DES-024**: MUST persist automatic-update enablement (`autoUpdate`, default `true`) and service check interval (`autoUpdateIntervalMinutes`, integer 1..1440, default 5) in the DES-018 settings file.
- **DES-025**: MUST define the canonical configuration schema, path grammar, typed parsing, validation, and defaults in one module (`src/utils/configSchema.ts`) driving display, help, and persistence.
- **DES-026**: MUST implement configuration persistence as sibling temporary-file write, file flush and fsync, atomic rename, and directory fsync, preserving the existing file mode.
- **DES-027**: MUST implement one recursive tree renderer and one display-width-based table formatter in a module shared by `--print` and `--info` (`src/utils/configRenderer.ts`).
- **DES-028**: MUST implement configuration CLI argument parsing, tree view building, and command handlers in dedicated modules (`src/utils/configCli.ts`, `src/utils/configView.ts`) dispatched before yargs parsing.
- **DES-029**: MUST build every `--print` and `--info` tree from schema nodes and typed values, never from rendered strings hard-coded tree fragments, or display column widths.
- **DES-031**: MUST resolve the user home root from `HOME` falling back to `os.homedir()` in one shared helper used by configuration, cache, and systemd user unit paths.
- **DES-032**: MUST implement systemd user unit generation, atomic unit persistence, and `systemctl --user` lifecycle delegation in a dedicated injectable module (`src/utils/serviceManager.ts`).
- **DES-033**: MUST implement the service runtime loop, OS signal handlers (`SIGTERM`, `SIGINT`, `SIGHUP`), live configuration reload, and fatal error handling in a dedicated injectable module (`src/utils/serviceRuntime.ts`).
- **DES-034**: MUST implement periodic service auto-update checks, global-install verification, and asynchronous non-blocking npm upgrades in a dedicated injectable module (`src/utils/serviceUpdater.ts`).
- **DES-035**: MUST implement origin-side Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`) verification in `src/utils/cloudflareAccess.ts` using Node.js `node:crypto` and cached JWKS fetch with zero external runtime dependencies.
- **DES-036**: MUST support selectable stateful and stateless Streamable HTTP session modes in `BaseMcpServer`, creating and closing an isolated per-request `McpServer` and transport when stateless mode is enabled.
- **DES-037**: MUST call Places REST `places:searchText` and `places:autocomplete` via `fetchWithRetry` with `X-Goog-Api-Key` and explicit `X-Goog-FieldMask` constants in `NewPlacesService`, mapping 403/429 errors per DES-011.
- **DES-038**: MUST implement Address Validation and Area Insights REST clients in `src/services/MapsPlatformService.ts` using `fetchWithRetry`, `X-Goog-Api-Key`, DES-011 error mapping, and `PlacesSearcher` facade integration.
- **DES-039**: MUST centralize MCP application metadata (`name`, `title`, `description`, `websiteUrl`, `instructions`, `icons`) and manifest builders in `src/utils/mcpManifest.ts` with embedded icon payloads in `src/assets/iconAssets.ts` compiled into `dist/cli.js`.
- **DES-040**: MUST keep binary icon assets under `images/icons/` and the official MCP Registry `server.json` at repository root outside the npm tarball so `PKG-038` and `PKG-078` single-bundle constraints remain invariant.

### 3.2 Functions

#### HTTP Server, Sessions, and Tool Registry
- **REQ-001**: MUST register all configured tools on `tools/list` with zod-derived JSON input schemas and their annotations (`BaseMcpServer.createMcpServer`).
- **REQ-002**: MUST create a new session with `randomUUID()` when POST `/mcp` receives an initialize request without a session ID.
- **REQ-003**: MUST respond to non-initialize POST `/mcp` requests with HTTP 400 (`-32000`) when `mcp-session-id` is missing and HTTP 404 (`-32001`, "Session not found") when unknown or expired.
- **REQ-004**: MUST respond to GET or DELETE `/mcp` requests with HTTP 400 (`-32000`) when `mcp-session-id` is missing and HTTP 404 (`-32001`, "Session not found") when unknown or expired.
- **REQ-005**: MUST delete the stored session context when the session transport emits `onclose`.
- **REQ-006**: MUST set or overwrite the stored session API key only from an explicit `X-Google-Maps-API-Key` header so keyless sessions inherit live default key reloads (REQ-251).
- **REQ-007**: MUST serve GET `/mcp` for server-to-client SSE notifications and DELETE `/mcp` for session termination through one shared handler.
- **REQ-008**: MUST bind the HTTP server to `--host` (default: persisted `host` setting or `127.0.0.1`) and port `--port` (default: persisted `port` setting or 3000).
- **REQ-009**: MUST skip starting a server instance, log remediation guidance, and mark startup failed when its port value is unset or invalid.
- **REQ-094**: MUST start stdio mode directly from the built `dist` artifact, failing with build remediation guidance instead of implicit builds.
- **REQ-095**: MUST exit non-zero from HTTP startup when zero server instances are listening.
- **REQ-096**: MUST perform soft-shutdown closing HTTP sessions and the listening socket on SIGINT or SIGTERM before exiting.
- **REQ-010**: MUST return the full tool set when the persisted `enabledTools` setting is unset, empty, or `*`.
- **REQ-011**: MUST return the named tool subset when the persisted `enabledTools` setting matches at least one tool name, trimming whitespace and ignoring empty items.
- **REQ-012**: MUST return the full tool set and log an error when the persisted `enabledTools` setting matches zero tools.
- **REQ-013**: MUST attach annotations `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` to every registered tool.
- **REQ-014**: MUST suppress stdout string writes not beginning with `{` after any transport connect, preserving JSON-RPC framing in stdio mode.
- **REQ-015**: MUST log all diagnostics to stderr via `Logger`, supporting `debug|info|warn|error` levels, ANSI-free service output, and `JOURNAL_STREAM`-aware syslog severity prefixes (`<7>`..`<3>`).

#### API Key Handling
- **REQ-016**: MUST resolve the request API key from the `X-Google-Maps-API-Key` header with top priority when present.
- **REQ-017**: MUST ignore the HTTP `Authorization` header during API key resolution so OAuth 2.1 or reverse-proxy Bearer tokens never override or leak into Google Maps requests.
- **REQ-018**: MUST fall back to the session API key, then the startup default key configured from the persisted settings, when no header key is supplied.
- **REQ-019**: MUST abort tool construction with error "Google Maps API Key is required" when the resolved key is empty in any API client constructor.
- **REQ-020**: SHOULD validate API key format as 20-50 characters of `[A-Za-z0-9_-]` via `ApiKeyManager.isValidApiKeyFormat`.

#### Geocoding Tools
- **REQ-021**: MUST return `{ location, formatted_address, place_id }` of the first geocoding result for `maps_geocode`, failing when zero results are returned.
- **REQ-022**: MUST return `{ formatted_address, place_id, address_components }` of the first reverse-geocoding result for `maps_reverse_geocode`, failing when zero results are returned.
- **REQ-023**: MUST geocode 1-50 addresses concurrently for `maps_batch_geocode`, returning per-address success/error entries plus `total`, `succeeded`, `failed` counts.

#### Places Tools
- **REQ-024**: MUST search nearby places inside a circle restriction of radius (default 1000 m) with `maxResultCount` capped at 20 for `maps_search_nearby`.
- **REQ-025**: MUST treat the `maps_search_nearby` `keyword` parameter as a single Places API (New) included type, not free text (`NewPlacesService.searchNearby` sets `includedTypes`).
- **REQ-026**: MUST apply `openNow` and `minRating` filters for `maps_search_nearby` client-side after the API response, not server-side (`PlacesSearcher.searchNearby`).
- **REQ-027**: MUST forward `openNow`, `minRating`, `includedType`, `strictTypeFiltering`, and `priceLevels` as server-side Places Text Search filters for `maps_search_places`.
- **REQ-028**: MUST apply location bias for `maps_search_places` as a circle with radius defaulting to 5000 m when unspecified.
- **REQ-029**: MUST execute `maps_search_places` via Places API (New) REST `places:searchText` forwarding clamped `pageSize` (1-20, default 10) and `pageToken` for up to 60 paginated results.
- **REQ-030**: MUST attach `raw_place` per result and the full `raw_response` when `maps_search_places` runs with `includeRaw: true`.
- **REQ-031**: MUST return place details with contact info, hours, price data, parking, accessibility, dining, serves, atmosphere, payment, review and generative summaries, reviews with attribution URIs, and photo metadata for `maps_place_details`.
- **REQ-032**: MUST resolve at most `maxPhotos` photo URLs via Places photo media (maxWidthPx 800) for `maps_place_details`, silently skipping failed photos, and omit photos when `maxPhotos` is 0.
- **REQ-033**: MUST include `raw_place` and the applied field mask when `maps_place_details` runs with `includeRaw: true`.
- **REQ-034**: MUST derive the legacy place ID from the `places/{id}` resource name, falling back to the `id` field (`extractLegacyPlaceId`).
- **REQ-035**: MUST compute open-now status from `currentOpeningHours.openNow`, then `regularOpeningHours.openNow`, then period arithmetic using `utcOffsetMinutes` when available, else machine local time (`isCurrentlyOpen`).
- **REQ-081**: MUST return `nextPageToken` in `maps_search_places` output when the Places API response includes one.

#### Routing Tools
- **REQ-036**: MUST compute directions for `maps_directions` via Routes `computeRoutes`, returning routes, summary, and total distance/duration in value and text form.
- **REQ-037**: MUST set `routingPreference: "TRAFFIC_AWARE"` only for DRIVE mode in route and matrix requests.
- **REQ-038**: MUST reject `avoid_tolls`/`avoid_highways` with an error unless travel mode is driving (`buildRouteModifiers`).
- **REQ-039**: MUST send `arrivalTime` instead of `departureTime` when both are provided to Routes (`computeRoutes` else-branch).
- **REQ-040**: MUST report a transit-specific regional-coverage error naming Japan and India when a transit route is not found.
- **REQ-041**: MUST rebuild the Routes distance matrix from flat elements into 2D `distances`/`durations` arrays indexed by origin/destination, leaving `ROUTE_NOT_FOUND` cells null.
- **REQ-042**: MUST fail the whole distance-matrix request when every origin/destination pair is `ROUTE_NOT_FOUND` in transit mode, and add a `warning` field for partial transit failures.
- **REQ-043**: MUST echo the input origin/destination strings as `origin_addresses`/`destination_addresses` in distance-matrix results because Routes does not resolve addresses.

#### Environment Tools
- **REQ-044**: MUST return current weather conditions (temperature, feels-like, humidity, wind, conditions, UV, precipitation, visibility, pressure, cloud cover, day/night) by default for `maps_weather`.
- **REQ-045**: MUST clamp daily forecast days to 1-10 (default 5) and hourly forecast hours to 1-240 (default 24) for `maps_weather`.
- **REQ-046**: MUST replace raw errors with an unsupported-location message listing known unsupported countries when the Weather API rejects the location.
- **REQ-047**: MUST include `HEALTH_RECOMMENDATIONS` by default and `POLLUTANT_CONCENTRATION` only when requested for `maps_air_quality`.
- **REQ-048**: MUST return the primary AQI index fields plus all secondary indexes, health recommendations, and pollutant concentrations when present for `maps_air_quality`.
- **REQ-049**: MUST return timezone ID, name, raw offset, DST offset, and ISO local time computed from the requested epoch (default now) for `maps_timezone`, failing on non-OK status.
- **REQ-050**: MUST return elevation plus echoed location per requested point in input order for `maps_elevation`, failing on non-OK status.

#### Static Map Tool
- **REQ-051**: MUST return a PNG image content block (base64) plus a text summary with byte size and dimensions for `maps_static_map`.
- **REQ-052**: MUST default `maps_static_map` size to `600x400` and maptype to `roadmap`, encoding center, markers, and path descriptors as query parameters.
- **REQ-053**: MUST reject static map requests whose assembled URL exceeds 16384 characters with a message advising fewer markers or path points.

#### Composite Tools
- **REQ-054**: MUST resolve each location string at most once for composite tools: coordinate strings pass range validation (lat ±90, lng ±180) and use geocoding only for a display address whose failure is tolerated; other strings try geocoding then Places Text Search (`resolveLocation`).
- **REQ-055**: MUST throw a combined error naming both geocoding and text-search failures when a location string resolves by neither method.
- **REQ-056**: MUST explore an area by searching each type sequentially (default types: restaurant, cafe, tourist_attraction; default radius 1000 m) and enriching the top N (default 3) results with phone and website for `maps_explore_area`.
- **REQ-057**: MUST require at least 2 stops for `maps_plan_route`, throwing otherwise.
- **REQ-058**: MUST enable Routes waypoint optimization for `maps_plan_route` only when `optimize !== false`, stops > 3, and mode is not transit.
- **REQ-059**: MUST reorder `maps_plan_route` output stops according to `optimizedIntermediateWaypointIndex` when optimization applies, keeping first and last stops fixed.
- **REQ-060**: MUST return one leg per ordered stop pair with formatted distance/duration for `maps_plan_route`, substituting `"unknown"` values and an explanatory note when a leg is missing.
- **REQ-061**: MUST report `maps_plan_route` totals as kilometers rounded to one decimal and duration rounded to whole minutes.
- **REQ-062**: MUST compare up to `limit` (default 5) text-search results for `maps_compare_places`, enriching each with details fields including parking, serves, atmosphere, and dining options.
- **REQ-063**: MUST add driving `distance` and `drive_time` per compared place from a distance matrix when `maps_compare_places` receives `userLocation`.
- **REQ-064**: MUST compute routes with default mode walking to obtain the encoded polyline, then run Places Text Search with `searchAlongRouteParameters` for `maps_search_along_route`, capping results at 20 (default 5).
- **REQ-065**: MUST generate a gridSize×gridSize grid (default 3, schema range 3-7) around the center with spacing (default 1000 m, range 100-10000) using 111320 m per latitude degree and cosine-corrected longitude degrees for `maps_local_rank_tracker`.
- **REQ-066**: MUST scan each grid point of `maps_local_rank_tracker` via location-biased Text Search (radius spacing/2, maxResultCount 20) with concurrency 5, recording rank (1-based or null) and top-3 competitor names.
- **REQ-067**: MUST compute `maps_local_rank_tracker` metrics: ARP (mean found rank), ATRP (mean rank counting missing as 21), SoLV (percent of points ranking in top 3), and `found_in` count, each rounded to one decimal.
- **REQ-068**: MUST return a flat single-keyword response for `maps_local_rank_tracker` with one keyword, and a `keywords` array response for two or three keywords.
- **REQ-069**: SHOULD resolve the target business display name for `maps_local_rank_tracker` via place details while tolerating lookup failure with an empty name.

#### CLI
- **REQ-070**: MUST verify Node >= 24 per `package.json` `engines`, non-zero package version, and API key presence in `doctor` local mode without network calls, exiting 0 only when no check fails.
- **REQ-071**: MUST add a skipped `live-api` check in `doctor` when `--live` is absent or no API key is configured, making no billable calls.
- **REQ-072**: MUST probe Geocoding, Places (New), and Routes APIs independently via geocode, search-places, and directions calls in `doctor --live` mode, failing only the probes that error.
- **REQ-089**: MUST report effective configuration with per-field sources and masked secrets in `doctor` local mode.
- **REQ-090**: MUST report the Google APIs required by each enabled tool from the tool/API profiles in `doctor` local mode without network calls.
- **REQ-091**: MUST probe a `--probes`-selected subset of Geocoding, Places (New), and Routes in `doctor --live`, probing all three when `--probes` is absent.
- **REQ-073**: MUST execute a named tool with JSON parameters for `exec`, accepting exactly the canonical `maps_`-prefixed tool names defined by PRJ-001.
- **REQ-074**: MUST exit 1 with a JSON error on stderr for `exec` when no API key is configured, when the tool reports `{ success: false }`, when parameters are not valid JSON, or when the tool name is unknown.
- **REQ-075**: MUST write successful `exec` results as pretty-printed JSON to stdout with exit code 0.
- **REQ-076**: MUST read one address per line for `batch-geocode` from `--input` file or stdin when `--input -`, rejecting empty input with exit 1.
- **REQ-077**: MUST bound `batch-geocode` concurrency between 1 and 50 (default 20), print a JSON summary with counts and per-address results, and write progress to stderr only when `--output` is set.
- **REQ-078**: MUST write `batch-geocode` results to `--output` file when given, otherwise stdout, and exit 1 when any address failed.
- **REQ-079**: MUST start the MCP server via `start`/`run` in stdio mode (`--stdio`), HTTP mode (default), or systemd service mode (`--service`), rejecting `--service --stdio` with exit 1.
- **REQ-080**: MUST log a warning instead of failing when the `start` or `run` server-start command runs in HTTP mode without an API key.
- **REQ-092**: MUST print valid generic JSON MCP-client registration snippets for stdio and Streamable HTTP to stdout in `snippet`, supporting no CLI-agent targets and writing no file.
- **REQ-093**: MUST NOT embed API keys or environment variables in `snippet` output; notes MUST point to `api-key` as the configuration path.
- **REQ-129**: MUST print the `--help` text on stdout and exit 0 when no command argument is supplied, without starting any server.
- **REQ-130**: MUST print the application version adjacent to the first `mcp-google-api` line in help output.
- **REQ-131**: MUST list in the help text the management commands `--upgrade`, `--uninstall`, `--ver`, and `--version`, each with a description.
- **REQ-174**: The `--help` text MUST limit command and option descriptions to user-facing usage (purpose, arguments, defaults, examples) without internal implementation details.
- **REQ-175**: The `--help` text MUST document the `--develop` and `--dev` upgrade-channel options of `--upgrade`.
- **REQ-191**: The `--help` text MUST document the `--force` auxiliary option of `--upgrade` as forcing package re-download and complete reinstallation.
- **REQ-224**: The `--help` text MUST wrap usage, epilog, and description lines at word boundaries without splitting any token mid-word.
- **REQ-176**: The `--help` text MUST describe `--ver`/`--version` as printing the installed, npmjs-latest, and GitHub-latest versions.
- **REQ-142**: `start`/`run` MUST resolve the effective API key exclusively from the persisted settings key (REQ-136), treating empty values as unset.
- **REQ-143**: `start`/`run` with `--stdio` MUST exit 1 before creating any server when REQ-142 resolves no key, printing a stderr JSON error naming the `api-key` command.

#### Automatic Update Check
- **REQ-082**: MUST run a startup npm registry update check in non-service stdio/HTTP modes subject to the idle cache (REQ-121), and periodic checks in service mode (REQ-255).
- **REQ-083**: MUST skip both startup and periodic service automatic update checks without network calls when the persisted `autoUpdate` setting is false (DES-024).
- **REQ-084**: MUST report a newer available npm version on stderr only, including current version, latest version, and an upgrade command.
- **REQ-085**: MUST NOT block server startup on the automatic update check and MUST tolerate registry, network, and malformed-response failures with stderr diagnostics only.
- **REQ-086**: MUST document `auto-update`, `autoUpdate`, `autoUpdateIntervalMinutes`, and periodic service self-update in `README.md` and `docs/CONFIGURATION.md`, stating auto-update defaults to enabled every 5 minutes.

#### Self-Upgrade and Version Reporting
- **REQ-120**: MUST provide top-level `--ver` and `--version` commands that print on stdout exactly three lines with all ` : ` separators column-aligned (REQ-192, REQ-162, REQ-163), exiting 0.
- **REQ-161**: `--ver` and `--version` MUST probe the npm registry and the GitHub releases API online, bypassing the idle cache gate, before printing the REQ-120 lines.
- **REQ-162**: `--ver` and `--version` MUST print the second stdout line exactly `Latest @ NPMjs    : <version>` where `<version>` is the latest `mcp-google-api` version published on the npm registry.
- **REQ-163**: `--ver` and `--version` MUST print the third stdout line exactly `Latest @ GitHub   : <version>` where `<version>` is the latest GitHub release of `Ogekuri/mcp-google-api` with any leading `v` stripped.
- **REQ-164**: `--ver` and `--version` MUST print `unknown` in place of any REQ-120 version that cannot be determined: failed, disabled, or malformed probe result, or undetermined installed version, rendering failed-probe diagnostics per REQ-181.
- **REQ-121**: MUST gate the automatic update check with an idle cache file at `~/.cache/mcp-google-api/check_version_idle-time.json`, skipping the registry request while its `idle_time_epoch` is in the future.
- **REQ-122**: MUST persist cache fields `last_success_epoch`, `last_success_human`, `idle_time_epoch`, and `idle_time_human` (ISO-8601 UTC) after each executed check, tolerating missing or malformed cache content.
- **REQ-123**: MUST set the idle window to 3600 seconds when a newer version is found and 86400 seconds otherwise.
- **REQ-124**: MUST report each executed check on stderr only: `Available Version: <latest> | Installed Version: <current>` plus an upgrade command when newer and an error notice on failure; it MUST emit no output when no newer version exists.
- **REQ-125**: In the default npm channel, `--upgrade` MUST run `npm install -g mcp-google-api@latest` as a child process, echoing its captured output on stderr and propagating its exit code.
- **REQ-127**: MUST implement `--uninstall` to run `npm uninstall -g mcp-google-api` as a child process with inherited stdio, propagating its exit code.
- **REQ-128**: MUST print the manual package-manager command and return exit code 1 when a management child process fails to spawn.
- **REQ-132**: MUST print on stdout a human-readable summary after a successful `--upgrade` package update stating the starting version and the updated version.
- **REQ-134**: MUST print `unknown` as the updated version in the `--upgrade` summary when the post-upgrade latest-version probe fails.
- **REQ-146**: `--upgrade` MUST run the REQ-125 package update and the REQ-132 summary in every default-channel invocation without invoking any CLI-agent installer.
- **REQ-170**: `--upgrade` MUST accept a `--develop` option and its equivalent alias `--dev`, selecting the latest tagged GitHub release as the package install source.
- **REQ-171**: With `--develop` or `--dev` selected, `--upgrade` MUST run `npm install -g https://github.com/Ogekuri/mcp-google-api/releases/download/<tag>/mcp-google-api-<version>.tgz`, the PKG-012 release asset of the tagged commit.
- **REQ-225**: The develop-channel install asset name MUST be `mcp-google-api-<version>.tgz`, where `<version>` is the REQ-177 probed `tag_name` without any leading `v`.
- **REQ-172**: The develop-channel `--upgrade` MUST install the latest tagged GitHub release asset in every invocation regardless of the installed version or the branch carrying the tag.
- **REQ-228**: The develop-channel install child MUST echo its captured output on stderr and MUST propagate its exit code.
- **REQ-173**: The develop-channel `--upgrade` summary MUST report the probed latest GitHub release version (REQ-177) as the updated version.
- **REQ-177**: The develop-channel `--upgrade` MUST run one forced probe of `https://api.github.com/repos/Ogekuri/mcp-google-api/releases/latest` bypassing the idle cache gate before spawning any child process.
- **REQ-178**: When the develop-channel GitHub probe fails, `--upgrade` MUST print a stderr diagnostic carrying the probe message, spawn no child process, and exit non-zero.
- **REQ-179**: The `--ver`/`--version` npm probe MUST fetch the npm registry packument manifest listing all published package versions using the abbreviated-manifest Accept header.
- **REQ-180**: The `--ver`/`--version` npm probe MUST resolve the npmjs latest version from the packument `dist-tags.latest` field.
- **REQ-181**: When the GitHub releases probe fails, `--ver` and `--version` MUST print the third stdout line as `Latest @ GitHub   : unknown (<reason>)` where `<reason>` is the probe diagnostic message.
- **REQ-192**: `--ver` and `--version` MUST print the first stdout line exactly `Current Installed : <version>` where `<version>` is the installed package version, or `unknown` when undeterminable (REQ-164).
- **REQ-182**: When a `--upgrade` package-update child exits non-zero with an ENOENT diagnostic in its captured stderr, `--upgrade` MUST force-remove the global package directory and retry the package update once.
- **REQ-226**: The REQ-182 removal MUST delete the global package directory and every sibling `.mcp-google-api-*` retired directory of the npm global root.
- **REQ-227**: The REQ-182 removal MUST resolve the npm global root through `npm prefix -g`, MUST run before the retry, and MUST verify the package directory absent.
- **REQ-183**: When the recovery retry also exits non-zero, `--upgrade` MUST spawn at most one restore child running `npm install -g mcp-google-api@latest`.
- **REQ-229**: `--upgrade` MUST propagate the recovery retry exit code and MUST report the restore child outcome on stderr only.
- **REQ-230**: `--upgrade --dev` over an existing global installation MUST exit 0 and MUST leave the installed bin resolving an existing `dist/cli.js`.
- **REQ-187**: `--upgrade` MUST accept the auxiliary `--force` option combined with the default channel or the `--develop`/`--dev` channel, in any option order.
- **REQ-188**: With `--force`, the default-channel `--upgrade` MUST run `npm install -g mcp-google-api@latest --force`, forcing package re-download and complete reinstallation.
- **REQ-189**: With `--force`, the develop-channel `--upgrade` MUST append the npm `--force` flag to the REQ-171 release-asset install command.
- **REQ-190**: Without `--force`, `--upgrade` MUST run the standard channel-specific update child carrying no force or reinstall option.
- **REQ-148**: The `auto-update <value>` command MUST accept `enable`, `disable`, `1`, and `0` case-insensitively, resolving to the boolean automatic-update enablement.
- **REQ-149**: `auto-update` MUST persist the resolved boolean into the DES-018 settings `autoUpdate` field with an atomic write before printing any result.
- **REQ-150**: `auto-update` MUST print on stdout a human-readable confirmation naming the resulting automatic-update state and exit 0.
- **REQ-151**: `auto-update` MUST reject a missing or non-accepted value with a human-readable stderr error listing the accepted values, exiting non-zero without persisting anything.

#### CLI Settings Management
- **REQ-136**: `api-key <key>` MUST persist the supplied Google Maps API key into the DES-018 user settings file atomically.
- **REQ-137**: `api-key` MUST reject empty, whitespace-only, or REQ-020-invalid keys with a human-readable stderr error and non-zero exit, persisting nothing.
- **REQ-139**: `api-key` MUST print on stdout a human-readable confirmation stating the configured key masked per DES-016 and exit 0.
- **REQ-165**: `start`/`run` startup diagnostics MUST identify the application as `MCP Google API server` (distribution name `mcp-google-api`).
- **REQ-167**: `tools <list|*>` MUST persist the comma-separated enabled-tool allowlist (or `*`) into the settings `enabledTools` field, rejecting unknown tool names with a human-readable stderr error and non-zero exit while persisting nothing.
- **REQ-168**: `host <host>` MUST persist a non-empty bind hostname into the settings `host` field with a human-readable confirmation, rejecting empty input while persisting nothing.
- **REQ-169**: `port <port>` MUST persist an integer port 1-65535 into the settings `port` field with a human-readable confirmation, rejecting any other value while persisting nothing.

#### Systemd User Service, Signals, and Periodic Auto-Update
- **REQ-244**: The installed `mcp-google-api` bin launcher (`bin/mcp-google-api.mjs`) MUST spawn `dist/cli.js` asynchronously, forwarding `SIGINT`, `SIGTERM`, and `SIGHUP` to the child and propagating its exit status.
- **REQ-245**: `Logger` MUST filter by `logLevel`, mask secrets, Bearer tokens, and compact JWTs per DES-016, emit syslog prefixes `<7>`..`<3>` under `JOURNAL_STREAM`, and emit UTC ISO-8601 timestamps otherwise.
- **REQ-246**: During HTTP soft-shutdown, `BaseMcpServer` MUST reject new `/mcp` requests with HTTP 503 and `Connection: close`, stop accepting new TCP connections, and close idle connections.
- **REQ-247**: During HTTP soft-shutdown, `BaseMcpServer` MUST drain in-flight HTTP requests up to a bounded timeout, close active MCP session transports, and force-close any remaining connections before resolving.
- **REQ-248**: `start --service` and `run --service` MUST run the HTTP service runtime without interactive TTY assumptions, and MUST exit 1 when combined with `--stdio`.
- **REQ-249**: Service mode MUST handle `SIGTERM` and `SIGINT` idempotently by stopping the update timer, executing HTTP soft-shutdown, and exiting with code 0.
- **REQ-250**: Service mode MUST handle `SIGHUP` by reloading `~/.config/mcp-google-api/config.json` strictly via `validateConfigDocument`, keeping the previous active configuration and logging an error if reload fails.
- **REQ-251**: On valid `SIGHUP` reload, service mode MUST apply updated `apiKey`, `enabledTools`, `logLevel`, `autoUpdate`, and `autoUpdateIntervalMinutes` live, and rebind the HTTP listener when `host` or `port` changed.
- **REQ-252**: On `uncaughtException` or `unhandledRejection` in service mode, the runtime MUST log the masked error, attempt bounded soft-shutdown, and exit non-zero.
- **REQ-253**: `service install` MUST atomically write `~/.config/systemd/user/mcp-google-api.service` (`Type=simple`, direct `ExecStart` to `start --service`, `ExecReload` `SIGHUP`, `Restart=always`, `TimeoutStopSec=30`, journald output) and run `systemctl --user daemon-reload`.
- **REQ-254**: `service` MUST provide `install`, `uninstall`, `status`, `start`, `stop`, `restart`, `reload`, and `unit` subcommands, with `uninstall` stopping/disabling and removing the unit idempotently.
- **REQ-255**: In service mode with `autoUpdate` enabled, the periodic updater MUST poll the npm registry every `autoUpdateIntervalMinutes` minutes (default 5), bypassing the 24-hour startup idle cache with an overlap guard.
- **REQ-256**: When a newer npm version is found in service mode, the updater MUST verify global npm package-root execution and skip self-install with a warning when running from a non-global checkout.
- **REQ-257**: The service updater MUST execute `npm install -g mcp-google-api@latest` asynchronously with ENOENT global-tree purge recovery so active HTTP requests remain unblocked during upgrade.
- **REQ-258**: After a successful service self-upgrade, the updater MUST log the version transition and trigger soft-shutdown exiting 0 so systemd `Restart=always` starts the upgraded version transparently.
- **REQ-259**: On any registry check or upgrade failure in service mode, the updater MUST log the failure to stderr and keep serving uninterrupted until the next scheduled interval.

#### Reverse-Proxy Interoperability and HTTP Hardening
- **REQ-260**: `BaseMcpServer` MUST disable `x-powered-by`, set Express `trust proxy` to `"loopback"`, and configure `keepAliveTimeout >= 95000` ms with `headersTimeout > keepAliveTimeout` while preserving REQ-246 idle-connection closing.
- **REQ-261**: `BaseMcpServer` MUST return JSON for bad JSON (400/`-32700`), unsupported `/mcp` methods (405, `Allow: GET, POST, DELETE`, `-32000`), unknown routes (404, `Cache-Control: no-store`), and caught async `/mcp` exceptions (500/`-32603`).
- **REQ-262**: `BaseMcpServer` MUST expose `GET /health` with `Cache-Control: no-store`, returning HTTP 200 `{"status":"ok"}` when serving and HTTP 503 `{"status":"shutting_down"}` with `Connection: close` during REQ-246 soft-shutdown.
- **REQ-263**: `BaseMcpServer` MUST optimize Streamable HTTP delivery behind Cloudflare Tunnel with Cloudflare Access and Managed OAuth by expiring idle stateful sessions (default 30 minutes) via an unref'd reaper.
- **REQ-264**: `BaseMcpServer` MUST enforce a bounded active HTTP session cap (default 1000) and reject new initialize requests with HTTP 503 JSON-RPC `-32000` when saturated.
- **REQ-265**: `BaseMcpServer` MUST configure explicit SSE keep-alive heartbeats below Cloudflare's 100-second timeout (`15000` ms), bound `httpServer.requestTimeout` (`30000` ms), and disable socket inactivity timeout (`0`).
- **REQ-266**: `BaseMcpServer` MUST log `/mcp` request summaries to stderr with `CF-Ray`, client IP (`CF-Connecting-IP` or `req.ip`), Access email, status, session ID, and duration under DES-016 redaction.
- **REQ-267**: When `--cf-access-team-domain` and `--cf-access-aud` are set, `BaseMcpServer` MUST verify `Cf-Access-Jwt-Assertion` on `/mcp` (`iss`, `aud`, `exp`, `nbf`, JWKS), returning 401 JSON (`WWW-Authenticate: Bearer`, `no-store`) while keeping `GET /health` open.
- **REQ-268**: When `--allowed-origins` or `--allowed-hosts` are set, `BaseMcpServer` MUST reject untrusted `Origin`/`Host` on `/mcp` with 403 JSON (`-32000`, `no-store`) and serve strict matched-origin CORS plus `OPTIONS /mcp` `204` without `*`.
- **REQ-269**: `start` and `run` MUST accept `--stateless` to run Streamable HTTP without server-side session storage (`sessionIdGenerator: undefined`), isolating per-request API keys without requiring `mcp-session-id`.
- **REQ-270**: `snippet --transport http` MUST accept optional `--url <url>` (`https://` or `http://`) to render remote Cloudflare Tunnel endpoint snippets while preserving `--host`/`--port` defaults when omitted.

#### ASCII Table Rendering
- **REQ-242**: Every ASCII table generated by any program module MUST use the rounded corner characters `╭`, `╮`, `╰`, `╯` for its outer borders.
- **REQ-243**: Every program-generated ASCII table MUST separate its header row from the data block with the double-line separator `╞`, `═`, `╤`, `╪`, `╡`.

#### Configuration Interface
- **REQ-193**: MUST expose the persisted configuration as one canonical schema section `Settings` with parameters `apiKey`, `autoUpdate`, `autoUpdateIntervalMinutes`, `enabledTools`, `host`, `port`, and `logLevel` in that order.
- **REQ-194**: MUST resolve configuration CLI paths as colon-separated case-sensitive tokens against the canonical schema, excluding the virtual `Application_Configuration` root label.
- **REQ-195**: MUST reject an unresolvable section, parameter, operation, or index token on stderr with the offending path and exit status 1.
- **REQ-199**: MUST create the settings directory and initialize the settings file from schema defaults when missing before any configuration display or mutation command, never rewriting an existing file.
- **REQ-200**: `--print [Path]` MUST render the complete configuration tree, or only the requested section or parameter, with current values.
- **REQ-201**: `--info [Path]` MUST render the schema documentation tree, or only the requested section or parameter, through the same renderer as `--print`.
- **REQ-202**: `--print-raw` MUST write the settings file bytes unchanged to stdout without tree formatting, re-serialization, headings, or appended text.
- **REQ-203**: `--get Path` MUST write the addressed value as bare JSON on stdout without labels, tree decoration, or confirmation text.
- **REQ-204**: `--set Path Value` MUST parse the value into the schema type, validate the resulting document, persist it atomically, and exit 0.
- **REQ-205**: `--unset Path` MUST restore the schema default of the addressed parameter or section atomically and exit 0.
- **REQ-206**: MUST reject a `--set` or `--unset` request with malformed JSON, wrong type, violated constraint, or invalid existing document without mutating the settings file.
- **REQ-207**: MUST print an English stdout confirmation naming the full canonical path after every successful `--set` and `--unset`, exiting 0.
- **REQ-208**: MUST print an English stderr diagnostic and exit 1 without stdout output when a configuration command fails.
- **REQ-209**: MUST render both `--print` and `--info` through one deterministic renderer emitting `├── `, `└── `, `│   `, and four-space segments derived from real configuration nodes only.
- **REQ-210**: MUST mark only real configuration nodes with `├── ` or `└── ` and render attached metadata as detail lines carrying the owning node continuation prefix.
- **REQ-211**: MUST display `[Path: <full canonical path>]` on every section heading emitted by `--print` and `--info`.
- **REQ-212**: MUST render a requested section or parameter as the unconnected output root without invented ancestors or dangling continuation columns.
- **REQ-213**: `--print` MUST render each scalar parameter with `(default)` or `(custom | default: <JSON default>)` and every string value as a JSON-quoted string.
- **REQ-215**: `--info` MUST render per parameter a `Default` detail carrying its restoring `--unset` command and a `Set cmd` detail with a schema-valid shell-quoted example.
- **REQ-217**: MUST render every table through one formatter that sizes columns by display width, aligns all borders, and pads each cell on both sides.
- **REQ-218**: MUST omit collection tables when empty and MUST NOT mask, truncate, or obfuscate stored values in `--get`, `--print`, or `--print-raw`.
- **REQ-219**: MUST keep every configuration identifier, description, help line, confirmation, and diagnostic in English.
- **REQ-220**: MUST document `--print`, `--info`, `--print-raw`, `--get`, `--set`, and `--unset` with complete canonical paths in the CLI help text and `docs/CONFIGURATION.md`.
- **REQ-222**: MUST validate `enabledTools` (`*` or registered tool names), `port` (integer 1..65535), `autoUpdateIntervalMinutes` (integer 1..1440), and `logLevel` (`debug|info|warn|error`).
- **REQ-223**: MUST preserve the `tools`, `host`, `port`, `auto-update`, and `api-key` commands while sharing canonical schema defaults and validation.

#### Places Autocomplete, Address Validation, Area Insights, and API Extensions
- **REQ-271**: MUST expose `maps_autocomplete` calling `POST https://places.googleapis.com/v1/places:autocomplete` with `input`, optional `locationBias`/`locationRestriction`, `includedPrimaryTypes`, `includedRegionCodes`, `languageCode`, `regionCode`, `sessionToken`, and `includeQueryPredictions`.
- **REQ-272**: MUST reject `maps_autocomplete` requests specifying both `locationBias` and `locationRestriction`, and MUST normalize place and query suggestions using explicit `autocompleteFieldMask`.
- **REQ-273**: MUST expose `maps_validate_address` calling `POST https://addressvalidation.googleapis.com/v1:validateAddress` with `addressLines` and optional `regionCode`, `locality`, `postalCode`, `administrativeArea`, and `enableUspsCass`, returning verdict, standardized address, geocode, metadata, and optional `uspsData`.
- **REQ-274**: MUST expose `maps_area_insights` calling `POST https://areainsights.googleapis.com/v1:computeInsights` with `insights` (`INSIGHT_COUNT`/`INSIGHT_PLACES`), `includedTypes`, optional `excludedTypes`, `operatingStatus`, `priceLevels`, `ratingFilter`, and exclusive `circle` or `polygon` location filter.
- **REQ-275**: MUST reject `maps_area_insights` requests missing or combining `circle` and `polygon`, and MUST auto-close open polygon rings into `locationFilter.customArea.polygon.coordinates`.
- **REQ-276**: MUST forward optional `languageCode`, `regionCode`, `rankPreference`, and rectangular `locationRestriction` on `maps_search_places`, rejecting requests that specify both `locationBias` and `locationRestriction`.
- **REQ-277**: MUST forward optional `languageCode`, `regionCode`, and `rankPreference` (`POPULARITY`/`DISTANCE`) on `maps_search_nearby`, and optional `languageCode` and `regionCode` on `maps_place_details`, defaulting `languageCode` to `"en"`.
- **REQ-278**: MUST support optional `computeAlternativeRoutes`, `avoid_ferries` (driving-only), `transitPreferences` (transit-only), and `includeTolls` on `maps_directions`, forwarding `extraComputations: ["TOLLS"]` and `routes.travelAdvisory.tollInfo` field mask when `includeTolls` is true.
- **REQ-279**: MUST register `maps_autocomplete`, `maps_validate_address`, and `maps_area_insights` in `serverConfigs`, `EXEC_TOOLS`/`execTool`, and `TOOL_API_PROFILES` (`places-new`, `address-validation`, `places-aggregate`).

#### MCP Manifest, Server Identity, and Icons
- **REQ-280**: MUST configure `serverConfigs[0].name` as `"mcp-google-api"` and advertise `serverInfo` with `name: "mcp-google-api"`, `title: "Google API MCP Server"`, `description: "Google API MCP Server"`, resolved `version`, and `websiteUrl` on `initialize`.
- **REQ-281**: MUST include inline `data:image/png;base64,...` icon entries (`48x48`, `128x128`) with `mimeType` and `sizes` in `serverInfo.icons` plus concise `instructions` on `initialize` across stdio, stateful HTTP, and stateless HTTP transports.
- **REQ-282**: `BaseMcpServer` MUST serve `GET /.well-known/mcp/server-card.json` and `GET /.well-known/mcp.json` returning the SEP-1649/SEP-2127 MCP Server Card JSON (`application/json`, `Cache-Control: public, max-age=3600`) without exposing secrets or requiring an MCP session.
- **REQ-283**: The MCP Server Card MUST declare `serverInfo`, `protocolVersion`, `supportedProtocolVersions`, `transport` (`streamable-http`, `/mcp`), `remotes`, `capabilities`, `icons`, and advisory `authentication` state reflecting whether Cloudflare Access verification is active.
- **REQ-284**: `BaseMcpServer` MUST sanitize the `Host` header when deriving absolute discovery URLs in the Server Card, falling back to relative paths when `Host` is absent or invalid, and MUST emit `Vary: Host, X-Forwarded-Proto`.
- **REQ-285**: `BaseMcpServer` MUST serve `GET /manifest.webmanifest` (`application/manifest+json`, `Cache-Control: public, max-age=3600`) with `name: "Google API MCP Server"`, `short_name: "mcp-google-api"`, `description: "Google API MCP Server"`, `start_url: "/mcp"`, and PNG/WebP icon entries.
- **REQ-286**: `BaseMcpServer` MUST serve generated binary icons at `GET /favicon.ico`, `GET /apple-touch-icon.png`, and `GET /icons/:filename` (`16..512` PNG, `192`/`512` WebP) with accurate `Content-Type`, `Cache-Control: public, max-age=86400`, and `X-Content-Type-Options: nosniff`.
- **REQ-287**: Discovery and icon endpoints (`/.well-known/mcp/server-card.json`, `/.well-known/mcp.json`, `/manifest.webmanifest`, `/favicon.ico`, `/apple-touch-icon.png`, `/icons/:filename`) MUST remain publicly readable without `Cf-Access-Jwt-Assertion`, while unknown `/icons/*` filenames MUST return 404 JSON (`no-store`).

### 3.3 Known Limitations (True State)
- **LIM-001**: `maps_search_nearby` MAY return fewer than 20 results when client-side `openNow`/`minRating` filters discard matches post-query.
- **LIM-002**: `GoogleMapsTools.parseCoordinates` MUST validate numeric parsing only; geographic range rejection happens only in composite `resolveLocation` (`src/services/toolclass.ts`).
- **LIM-004**: `maps_static_map` MAY pass `size` through without enforcing the documented 640x640 maximum; only the 16384-character URL limit MUST be enforced.
- **LIM-005**: Transit routing MAY encounter regional coverage gaps; the server MUST surface Google's regional limitations (notably Japan and India) as errors or warnings rather than fallbacks.
- **LIM-006**: Performance optimizations MAY remain limited to bounded concurrency batching (grid scan concurrency 5 in `scanKeywordGrid`; CLI semaphore clamp 1-50).
- **LIM-007**: [DEPRECATED] Superseded by REQ-029 REST pagination via `places:searchText`.
- **LIM-008**: Global git-ref installs MAY fail with `spawn sh ENOENT` during nested `prepare` reification; the develop channel MUST install the REQ-171 release tarball asset instead.

## 4. Test Requirements
- **TST-001**: MUST verify REQ-073/REQ-074/REQ-075 by running `npm test` (`tests/cliExec.unit.test.ts`): injected runners assert stdout JSON on success, stderr JSON plus exit code 1 on failure responses, thrown errors, and canonical tool-name resolution; pass when all assertions hold.
- **TST-002**: MUST verify REQ-070/REQ-071/REQ-072/REQ-089/REQ-090/REQ-091 by running `npm test` (`tests/cliExec.unit.test.ts`, `tests/doctorExt.unit.test.ts`): local mode makes zero API calls, engines floor enforced, settings-derived config diagnostics masked, tool profiles reported, probes selectable and independent; pass when reports match expectations.
- **TST-003**: MUST verify REQ-024-REQ-030 and REQ-081 via `npm test` (`tests/placesFilters.unit.test.ts`): mocked REST `fetch` and `PlacesClient` assertions cover filters, field masks, `priceRange`, `pageSize`/`pageToken`, `nextPageToken`, raw payloads, and array contract.
- **TST-004**: MUST verify REQ-054/REQ-055/REQ-057 by running `npm test` (`tests/locationResolution.unit.test.ts`): mocked clients assert resolved waypoints, geocode→text-search fallback, thrown errors on unresolvable stops, and coordinate handling without API calls.
- **TST-005**: MUST verify REQ-058 by running `npm test` (`tests/planRoute.unit.test.ts`): 2-4 stop scenarios assert optimization is applied or skipped per thresholds and ordering is preserved when disabled.
- **TST-006**: MUST verify REQ-036-REQ-043 by running `npm test` (`tests/routesWaypoints.unit.test.ts`): mocked `fetch` asserts structured waypoint forwarding, two-intermediate optimization minimum, string compatibility, matrix rebuild, and waypoint-aware error labels.
- **TST-007**: MUST verify REQ-005/REQ-006 (session key isolation) by running `npm test` (`tests/apiKeyIsolation.unit.test.ts`): two sessions with distinct header keys retain distinct context keys despite a server default.
- **TST-008**: MUST verify REQ-031/REQ-034 (attribution retention) by running `npm test` (`tests/placeAttribution.unit.test.ts`): mocked details responses keep source and disclosure metadata through the facade.
- **TST-009**: MUST verify REQ-056 defaults by running `npm test` (`tests/exploreArea.unit.test.ts`): default type set contains only valid Places API (New) type names and caller-supplied types are preserved.
- **TST-010**: SHOULD verify end-to-end behavior against live Google APIs by running `npm run test:e2e` (`tests/smoke.test.ts`) with a real API key; pass requires all live tool calls to succeed. This test is excluded from `npm test`.
- **TST-011**: MUST verify REQ-082/REQ-083/REQ-084/REQ-085 by running `npm test` (`tests/autoUpdate.unit.test.ts`): injected fetch and logger assert disabled short-circuit without fetch, newer-version stderr notice, and startup-failure tolerance.
- **TST-012**: MUST verify REQ-089/DES-015/DES-016 by running `npm test` (`tests/configResolver.unit.test.ts`): typed resolution from persisted settings with per-field sources and masked secrets.
- **TST-013**: MUST verify PRJ-009/REQ-090 by running `npm test` (`tests/toolProfiles.unit.test.ts`): all 21 tools mapped to Google APIs with composite tool dependencies included.
- **TST-014**: MUST verify PRJ-010/REQ-092/REQ-093 by running `npm test` (`tests/snippet.unit.test.ts`): snippets parse as JSON, stdio entries carry command/args only with no key or env material, no file writes.
- **TST-022**: MUST verify REQ-136/REQ-137/REQ-139/REQ-167/REQ-168/REQ-169 by running `npm test` (`tests/cliConfigCommands.unit.test.ts`): `api-key`, `tools`, `host`, and `port` persist validated settings with human-readable confirmations and reject invalid input without writes.
- **TST-016**: MUST verify REQ-009/REQ-095/REQ-096/REQ-246/REQ-247 by running `npm test` (`tests/httpLifecycle.unit.test.ts`): invalid port fails startup, zero listening instances exit non-zero, and soft-shutdown rejects new requests with 503 while draining active requests.
- **TST-017**: MUST verify REQ-079/REQ-129/REQ-130/REQ-131/REQ-165/REQ-191/REQ-224/REQ-244/REQ-248 by running `npm test` (`tests/cliSpawn.unit.test.ts`): spawned CLI verifies HTTP startup, `--service --stdio` rejection, signal forwarding, help text, and exit codes.
- **TST-020**: MUST verify PKG-008/PKG-009/PKG-010/PKG-012/PKG-026/PKG-027/PKG-028/PKG-029/PKG-030/PKG-031/PKG-032/PKG-042/PKG-043/PKG-110/PKG-111/PKG-112/PKG-113 by running `npm test` (`tests/ciContract.unit.test.ts`): `.github/workflows/ci.yml` is absent, the single release job resolves master and develop reachability before the pre-built artifact resolution, fails on neither-branch tags, runs no dependency install, build, pack, or verification script, verifies the committed `dist/mcp-google-api-<version>.tgz` through `git cat-file` before publish and release creation, gates `npm publish` of that tarball on master reachability while develop-only tags release without publishing, and publish authenticates via OIDC Trusted Publishing with `id-token: write`, no `NPM_TOKEN`/`NODE_AUTH_TOKEN`, and npm >= 11.5.1 on the pinned Node runtime.
- **TST-021**: MUST verify PKG-033/PKG-034/PKG-035/PKG-036/PKG-037/PKG-038/PKG-039/PKG-040/PKG-075/PKG-116 by running `npm test` (`tests/npmPublishContract.unit.test.ts`): metadata, lockfile identity, and `npm pack --dry-run` tarball-list assertions pass, including the absence of `main`/`exports`, the `bin`/`dist` `files` allowlist with the `!dist/*.tgz` archive exclusion, the single packed `dist/cli.js`, absence of every `skills/` entry, and exclusion of every `.ts`, `*.tgz`, and source map entry; pass when all assertions hold.
- **TST-023**: MUST verify REQ-132/REQ-146/REQ-170/REQ-171/REQ-172/REQ-173/REQ-177/REQ-178/REQ-187-REQ-190/REQ-225/REQ-228 by running `npm test` (`tests/upgradeManager.unit.test.ts`): channel probing, tarball install, `--force`, and summary output without CLI-agent install children.
- **TST-034**: MUST verify REQ-182/REQ-183/REQ-226/REQ-227/REQ-229/REQ-230 by running `npm test` (`tests/upgradeManager.unit.test.ts`): injected spawn and filesystem stubs assert the ENOENT recovery resolves the npm global root, removes the package directory plus every retired directory, retries once, spawns at most one restore child on retry failure, and propagates the retry exit code.
- **TST-024**: MUST verify PKG-058/PKG-059/PKG-060/PKG-061/PKG-062/PKG-123/PKG-124/PKG-147/PKG-148 by running `npm test` (`tests/preReleaseCheck.unit.test.ts`): stage order, fail-fast wiring, repository-root execution, publication-free pipeline, temporary-directory build output, and no executable `dist/` reference; sandbox runs assert fail-fast exit 1, a byte-identical pre-existing `dist/`, the pre-flight static source-code check invoking `cli-usereq static-check` with the repository base path and discarded stdout, and the abort naming `cli-usereq` when it is absent from `PATH`.
- **TST-025**: MUST verify REQ-209/REQ-210/REQ-211/REQ-212 by running `npm test` (`tests/configRenderer.unit.test.ts`): golden comparisons cover root children, siblings, nested nodes, detail prefixes, section badges, and requested subtrees byte for byte.
- **TST-026**: MUST verify REQ-209/REQ-210/REQ-211 by running `npm test` (`tests/configRenderer.unit.test.ts`): a structural validator parses real `--print` and `--info` output and rejects orphan connectors, extra continuation segments, and misplaced markers.
- **TST-027**: MUST verify REQ-217/REQ-218 by running `npm test` (`tests/configTableRenderer.unit.test.ts`): border alignment, wide-character widths, escaped control characters, and empty-collection table omission are asserted.
- **TST-028**: MUST verify REQ-193-REQ-195/REQ-199-REQ-208/REQ-213/REQ-215/REQ-217-REQ-220/REQ-222 by running `npm test` (`tests/configCommands.unit.test.ts`): get/set/unset/print/info/print-raw behavior, new settings validation, exit codes, stream separation, and no mutation on rejection.
- **TST-029**: MUST verify PKG-090/PKG-091/PKG-092/PKG-093 by running `npm test` (`tests/gitignoreDist.unit.test.ts`): static contract asserts the active `.gitignore` re-inclusion of `dist/` and `dist/*.tgz`, the absence of any plain `dist/` exclusion rule, the `!tools/` and `!bin/` tail exceptions, and the validator nested-tarball rejection guard; pass when all assertions hold.
- **TST-030**: MUST verify PKG-114/PKG-115 by running `npm test` (`tests/docsContract.unit.test.ts`): every `README.md` documentation link that targets an excluded `docs/` document is an absolute repository URL, and every project Markdown document (`README.md`, `CHANGELOG.md`, `docs/**`) contains no non-English marker; pass when all assertions hold.
- **TST-031**: MUST verify PKG-071/PKG-102/PKG-108/PKG-109/PKG-132/PKG-133/PKG-134/PKG-135/PKG-136 by running `npm test` (`tests/releaseBuildScript.unit.test.ts`): a sandboxed build MUST leave the version-stamped release tarball as the only `dist/` artifact, MUST invoke the artifact validator on that tarball, MUST remove the compiled bundle, MUST remove every foreign-version token entry while preserving version-free non-generated entries, MUST remove its private work directory, and MUST run the cleanup before the compile; pass when all assertions hold.
- **TST-032**: MUST verify PKG-129/PKG-130 by running `npm test` (`tests/buildOutputContract.unit.test.ts`): a sandboxed `build` lifecycle MUST emit only `dist/cli.js` and MUST remove every stale generated output of an earlier build; pass when all assertions hold.
- **TST-033**: MUST verify PKG-131 by running `npm test` (`tests/buildOutputContract.unit.test.ts`): a sandboxed lifecycle MUST exit non-zero when the compiler fails; pass when all assertions hold.
- **TST-035**: MUST verify PRJ-019/PRJ-024/PRJ-026/PRJ-029 by running `npm test` (`tests/launcherBundleSource.unit.test.ts`): sandboxed launcher runs assert compiler-preferred build, committed-tarball fallback, dual-source abort, `dist/` byte identity, and temporary-directory cleanup.
- **TST-038**: MUST verify PKG-140/PKG-141/PKG-142/PKG-143/PKG-144/PKG-145 by running `npm test` (`tests/preReleaseCheck.unit.test.ts`): stubbed-`npm` sandbox runs assert no install in default mode, `npm ci` provisioning under `--install`, provisioning failure aborting in the `provisioning` phase, an unchanged integrity baseline after provisioning, and rejection of unsupported arguments.
- **TST-039**: MUST verify REQ-242/REQ-243 by running `npm test` (`tests/configTableRenderer.unit.test.ts`, `tests/configRenderer.unit.test.ts`, `tests/configCommands.unit.test.ts`): validators assert rounded-corner borders and `╞═╪═╡` header separator on generated tables.
- **TST-040**: MUST verify PKG-146 by running `npm run lint` from the repository root after `npm ci`; pass requires exit status 0 with no ESLint findings for `src/` and `tests/`.
- **TST-041**: MUST verify DES-032/REQ-253/REQ-254 by running `npm test` (`tests/serviceManager.unit.test.ts`): unit rendering, atomic unit installation, `daemon-reload`, idempotent uninstall, and `systemctl --user` delegation pass with injected mocks.
- **TST-042**: MUST verify DES-033/REQ-015/REQ-245/REQ-248-REQ-252 by running `npm test` (`tests/serviceRuntime.unit.test.ts`): signal shutdown, serialized valid/invalid `SIGHUP` reload, live tool/host/port updates, journald logging, and fatal error exit pass.
- **TST-043**: MUST verify DES-034/REQ-255-REQ-259 by running `npm test` (`tests/serviceUpdater.unit.test.ts`): interval polling, overlap guard, non-global guard, async ENOENT upgrade recovery, failure resilience, soft-shutdown trigger, and dynamic reschedule pass.
- **TST-044**: MUST verify DES-005/REQ-003/REQ-004/REQ-006/REQ-017/REQ-245/REQ-260-REQ-262 by running `npm test` (`tests/apiKeyIsolation.unit.test.ts`, `tests/httpLifecycle.unit.test.ts`): Bearer ignoring, session 404/400, health probe, proxy hardening, JSON errors, and token redaction pass.
- **TST-045**: Unit tests (`tests/httpLifecycle.unit.test.ts`) MUST verify idle session TTL eviction, max-session 503 cap, SSE keep-alive/timeouts, redacted Cloudflare request logs, and stateless HTTP isolation (`REQ-263..REQ-266`, `REQ-269`).
- **TST-046**: Unit tests (`tests/cloudflareAccess.unit.test.ts`) MUST verify `Cf-Access-Jwt-Assertion` RS256/ES256 verification, JWKS caching/rotation, 401 on `/mcp` with 200 on `/health`, `Origin`/`Host` 403, and strict CORS `OPTIONS` (`DES-035`, `REQ-267`, `REQ-268`).
- **TST-047**: Unit tests (`tests/snippet.unit.test.ts`) MUST verify `snippet --transport http --url https://maps.example.com/mcp` rendering and invalid URL rejection (`REQ-270`).
- **TST-048**: Unit tests (`tests/mapsPlatformApis.unit.test.ts`) MUST verify `maps_autocomplete` request fields, field mask, mutual-exclusion rejection, suggestion normalization, and 403/429 error mapping (`DES-037`, `REQ-271`, `REQ-272`).
- **TST-049**: Unit tests (`tests/mapsPlatformApis.unit.test.ts`) MUST verify `maps_validate_address` and `maps_area_insights` payloads, polygon ring closure, location-filter mutual exclusion, response normalization, and 403/429 errors (`DES-038`, `REQ-273..REQ-275`).
- **TST-050**: Unit tests (`tests/placesFilters.unit.test.ts`) MUST verify REST `searchText` `pageSize`/`pageToken`, `regionCode`, `rankPreference`, `locationRestriction` mutual exclusion, and `searchNearby`/`placeDetails` `languageCode`/`regionCode`/`rankPreference` forwarding (`REQ-029`, `REQ-276`, `REQ-277`).
- **TST-051**: Unit tests (`tests/routesWaypoints.unit.test.ts`, `tests/toolProfiles.unit.test.ts`, `tests/cliExec.unit.test.ts`) MUST verify `computeAlternativeRoutes`, `avoid_ferries`, `transitPreferences`, `includeTolls` field mask/extraComputations, and 21-tool registry/exec/profile wiring (`REQ-278`, `REQ-279`).
- **TST-052**: Unit tests (`tests/mcpManifest.unit.test.ts`) MUST verify `initialize` `serverInfo` (`name`, `title`, `description`, `version`, `websiteUrl`, `icons`) and `instructions` across stdio, stateful HTTP, and stateless HTTP transports (`DES-039`, `REQ-280`, `REQ-281`).
- **TST-053**: Unit tests (`tests/mcpManifest.unit.test.ts`) MUST verify Server Card routes, Host sanitization, Web App Manifest, binary icon magic bytes/headers, Cloudflare Access openness, unknown icon 404, and `server.json` schema consistency (`DES-040`, `REQ-282..REQ-287`).
