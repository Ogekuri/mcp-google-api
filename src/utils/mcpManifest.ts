/**
 * @fileoverview Centralized MCP application identity metadata, Server Card builder, and Web App Manifest builder.
 * @details Defines canonical identity constants (`mcp-google-api` / `Google API MCP Server`),
 * `initialize` `serverInfo` builder with inline PNG icons and concise instructions, SEP-1649/SEP-2127
 * MCP Server Card generator with strict `Host` header sanitization, and Web App Manifest builder.
 * @satisfies DES-039, REQ-280, REQ-281, REQ-282, REQ-283, REQ-284, REQ-285
 */

import {
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  type Implementation,
} from "@modelcontextprotocol/sdk/types.js";
import {
  ICON_ASSET_REGISTRY,
  MCP_INLINE_ICONS,
  SERVER_CARD_ICON_FILENAMES,
  WEB_MANIFEST_ICON_FILENAMES,
  type McpIconDescriptor,
} from "../assets/iconAssets.js";

/** @brief Canonical machine-readable MCP server name (`REQ-280`). */
export const APP_NAME = "mcp-google-api";

/** @brief Canonical human-readable MCP server title (`REQ-280`, `REQ-285`). */
export const APP_TITLE = "Google API MCP Server";

/** @brief Canonical short description advertised in MCP metadata and manifests (`REQ-280`, `REQ-285`). */
export const APP_DESCRIPTION = "Google API MCP Server";

/** @brief Canonical project website URL advertised in MCP metadata (`REQ-280`). */
export const APP_WEBSITE_URL = "https://github.com/Ogekuri/mcp-google-api";

/** @brief Concise usage instructions returned on MCP `initialize` across all transports (`REQ-281`). */
export const DEFAULT_MCP_INSTRUCTIONS =
  "Google Maps Platform MCP server providing geocoding, Places API (New) search and details, autocomplete, address validation, area insights, routes, distance matrix, elevation, timezone, weather, air quality, and static map tools. All tools are read-only queries.";

/** @brief Schema URI declared on the SEP-1649 / SEP-2127 MCP Server Card (`REQ-282`). */
export const MCP_SERVER_CARD_SCHEMA_URL =
  "https://modelcontextprotocol.io/schemas/server-card/v1.json";

/** @brief Application metadata overrides accepted by `BaseMcpServer` and manifest builders. */
export interface McpApplicationMetadata {
  /** Machine-readable MCP server identifier. */
  name: string;
  /** Human-readable display title. */
  title: string;
  /** Concise server description. */
  description: string;
  /** Project homepage or documentation URL. */
  websiteUrl: string;
  /** Concise client instructions emitted on MCP `initialize`. */
  instructions: string;
  /** Inline icons advertised in `serverInfo.icons` on MCP `initialize`. */
  icons: readonly McpIconDescriptor[];
}

/** @brief Input options for constructing a SEP-1649/SEP-2127 MCP Server Card (`REQ-282..REQ-284`). */
export interface BuildServerCardOptions {
  /** Resolved server version string. */
  version: string;
  /** Optional metadata overrides (defaults to canonical `mcp-google-api` metadata). */
  metadata?: Partial<McpApplicationMetadata>;
  /** Raw HTTP `Host` header value from the incoming discovery request. */
  hostHeader?: string;
  /** Request protocol (`"http"` or `"https"`), e.g. from Express `req.protocol`. */
  protocol?: string;
  /** Whether origin-side Cloudflare Access JWT verification is currently active. */
  cloudflareAccessActive: boolean;
}

/** @brief Advisory authentication block in the MCP Server Card (`REQ-283`). */
export interface McpServerCardAuthentication {
  /** True when `/mcp` requires origin-side authentication. */
  required: boolean;
  /** Supported authentication scheme identifiers (empty when unauthenticated). */
  schemes: string[];
  /** HTTP header name expected when Cloudflare Access verification is active. */
  header?: string;
}

/** @brief SEP-1649 / SEP-2127 MCP Server Card document (`REQ-282`, `REQ-283`). */
export interface McpServerCard {
  /** JSON schema identifier for the Server Card document. */
  $schema: string;
  /** MCP server identity metadata block. */
  serverInfo: {
    name: string;
    title: string;
    description: string;
    version: string;
    websiteUrl: string;
    icons: McpIconDescriptor[];
  };
  /** Latest supported MCP protocol version advertised by the SDK. */
  protocolVersion: string;
  /** All MCP protocol versions supported by the SDK. */
  supportedProtocolVersions: string[];
  /** Concise server usage instructions. */
  instructions: string;
  /** Primary Streamable HTTP transport descriptor. */
  transport: {
    type: "streamable-http";
    endpoint: "/mcp";
    url: string;
  };
  /** Remote endpoint list compatible with MCP discovery clients. */
  remotes: Array<{
    type: "streamable-http";
    url: string;
  }>;
  /** Advertised MCP server capabilities. */
  capabilities: {
    logging: Record<string, never>;
    tools: Record<string, never>;
  };
  /** HTTP-addressable icon descriptors. */
  icons: McpIconDescriptor[];
  /** Advisory authentication state for `/mcp`. */
  authentication: McpServerCardAuthentication;
}

/** @brief Web App Manifest icon entry (`REQ-285`). */
export interface WebAppManifestIcon {
  /** Icon relative path. */
  src: string;
  /** Space-separated or single `WxH` dimensions string. */
  sizes: string;
  /** Icon MIME type (`image/png` or `image/webp`). */
  type: string;
  /** Icon usage purpose (`"any"`). */
  purpose: string;
}

/** @brief W3C Web App Manifest document served at `/manifest.webmanifest` (`REQ-285`). */
export interface WebAppManifest {
  /** Full application display name. */
  name: string;
  /** Short machine-friendly application name. */
  short_name: string;
  /** Application description. */
  description: string;
  /** Primary MCP entry path. */
  start_url: string;
  /** Preferred display mode. */
  display: string;
  /** Splash/background color. */
  background_color: string;
  /** Theme accent color. */
  theme_color: string;
  /** PNG and WebP icon descriptors. */
  icons: WebAppManifestIcon[];
}

/** Strict RFC 1123 hostname / IPv4 pattern for `Host` header validation. */
const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/** Bracketed IPv6 host literal pattern for `Host` header validation. */
const IPV6_LITERAL_PATTERN = /^\[[0-9a-f:]+\]$/;

/** Strict numeric TCP port pattern (1-5 digits, validated in range 1..65535). */
const PORT_PATTERN = /^[1-9][0-9]{0,4}$/;

/**
 * @brief Merges partial metadata overrides with canonical `mcp-google-api` defaults.
 * @details Pure helper cloning icon arrays so callers cannot mutate shared constants.
 * Complexity: O(icons).
 * @param nameOverride {string | undefined} Optional explicit server name override.
 * @param overrides {Partial<McpApplicationMetadata> | undefined} Optional partial metadata overrides.
 * @return {McpApplicationMetadata} Complete immutable-safe metadata object.
 * @satisfies DES-039, REQ-280, REQ-281
 */
export function resolveApplicationMetadata(
  nameOverride?: string,
  overrides?: Partial<McpApplicationMetadata>
): McpApplicationMetadata {
  const iconsSource = overrides?.icons ?? MCP_INLINE_ICONS;
  return {
    name: overrides?.name ?? nameOverride ?? APP_NAME,
    title: overrides?.title ?? APP_TITLE,
    description: overrides?.description ?? APP_DESCRIPTION,
    websiteUrl: overrides?.websiteUrl ?? APP_WEBSITE_URL,
    instructions: overrides?.instructions ?? DEFAULT_MCP_INSTRUCTIONS,
    icons: iconsSource.map((icon) => ({
      src: icon.src,
      mimeType: icon.mimeType,
      sizes: [...icon.sizes],
    })),
  };
}

/**
 * @brief Constructs the MCP `Implementation` object passed to `McpServer` for `initialize` responses.
 * @details Populates `name`, `title`, `description`, `version`, `websiteUrl`, and inline
 * `data:image/png;base64,...` `icons` (`48x48`, `128x128`). Complexity: O(icons).
 * @param version {string} Resolved server version string.
 * @param metadata {Partial<McpApplicationMetadata> | undefined} Optional metadata overrides.
 * @return {Implementation} MCP SDK `Implementation` payload for `serverInfo`.
 * @satisfies DES-039, REQ-280, REQ-281
 */
export function buildServerInfo(
  version: string,
  metadata?: Partial<McpApplicationMetadata>
): Implementation {
  const resolved = resolveApplicationMetadata(metadata?.name, metadata);
  return {
    name: resolved.name,
    title: resolved.title,
    description: resolved.description,
    version,
    websiteUrl: resolved.websiteUrl,
    icons: resolved.icons.map((icon) => ({
      src: icon.src,
      mimeType: icon.mimeType,
      sizes: [...icon.sizes],
    })),
  };
}

/**
 * @brief Sanitizes an incoming HTTP `Host` header for safe discovery URL construction.
 * @details Rejects empty values, overlong values (> 255 chars), whitespace, control characters,
 * path/query/fragment/userinfo delimiters (`@`, `/`, `\`, `?`, `#`), invalid host syntax, and
 * out-of-range ports (`< 1` or `> 65535`). Accepts RFC 1123 hostnames, IPv4 addresses, and
 * bracketed IPv6 literals with optional `:port`, validated against WHATWG `URL` parsing.
 * Complexity: O(n) in header length.
 * @param rawHost {string | undefined} Raw HTTP `Host` header value.
 * @return {string | null} Normalized lowercase `host[:port]`, or `null` when absent or invalid.
 * @satisfies DES-039, REQ-284
 */
export function sanitizeHostHeader(rawHost: string | undefined): string | null {
  if (typeof rawHost !== "string") {
    return null;
  }
  const trimmed = rawHost.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > 255) {
    return null;
  }
  // Reject whitespace, URL authority/path delimiters, and ASCII control characters.
  if (/[\s/@\\?#\x00-\x1f\x7f]/.test(trimmed)) {
    return null;
  }

  let hostPart: string;
  let portPart: string | undefined;

  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    if (closeIdx <= 1) {
      return null;
    }
    hostPart = trimmed.slice(0, closeIdx + 1);
    const remainder = trimmed.slice(closeIdx + 1);
    if (remainder.length > 0) {
      if (!remainder.startsWith(":")) {
        return null;
      }
      portPart = remainder.slice(1);
    }
    if (!IPV6_LITERAL_PATTERN.test(hostPart)) {
      return null;
    }
  } else {
    const firstColon = trimmed.indexOf(":");
    const lastColon = trimmed.lastIndexOf(":");
    if (firstColon !== lastColon) {
      // Unbracketed multi-colon IPv6 or malformed host.
      return null;
    }
    if (firstColon >= 0) {
      hostPart = trimmed.slice(0, firstColon);
      portPart = trimmed.slice(firstColon + 1);
    } else {
      hostPart = trimmed;
    }
    if (!HOSTNAME_PATTERN.test(hostPart)) {
      return null;
    }
  }

  if (portPart !== undefined) {
    if (!PORT_PATTERN.test(portPart)) {
      return null;
    }
    const portNum = Number(portPart);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return null;
    }
  }

  // Final WHATWG URL structural check (catches invalid IPv4 octets / malformed IPv6 addresses).
  try {
    const parsed = new URL(`http://${trimmed}`);
    if (
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.pathname !== "/" ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      return null;
    }
  } catch {
    return null;
  }

  return trimmed;
}

/**
 * @brief Normalizes a candidate request protocol to `"http"` or `"https"`.
 * @param rawProtocol {string | undefined} Candidate protocol token.
 * @return {"http" | "https"} Sanitized protocol string defaulting to `"http"`.
 * @satisfies REQ-284
 */
function sanitizeProtocol(rawProtocol: string | undefined): "http" | "https" {
  if (typeof rawProtocol === "string") {
    const normalized = rawProtocol.trim().toLowerCase().replace(/:$/, "");
    if (normalized === "https") {
      return "https";
    }
  }
  return "http";
}

/**
 * @brief Resolves a discovery path to an absolute URL when `baseOrigin` is valid, or returns the relative path.
 * @param baseOrigin {string | null} Validated `<scheme>://<host[:port]>` origin or null.
 * @param path {string} Leading-slash relative endpoint path.
 * @return {string} Absolute URL or relative path.
 * @satisfies REQ-284
 */
function resolveDiscoveryUrl(baseOrigin: string | null, path: string): string {
  return baseOrigin !== null ? `${baseOrigin}${path}` : path;
}

/**
 * @brief Builds the SEP-1649 / SEP-2127 MCP Server Card JSON document.
 * @details Derives absolute `transport.url`, `remotes[0].url`, and HTTP icon URLs from a
 * sanitized `Host` header + protocol, falling back to relative paths when `Host` is absent
 * or invalid (REQ-284). Exposes only public metadata and advisory authentication state; never
 * includes API keys, tokens, or internal secrets (REQ-282, REQ-283). Complexity: O(icons).
 * @param options {BuildServerCardOptions} Version, metadata, request host/protocol, and auth state.
 * @return {McpServerCard} Serializable MCP Server Card document.
 * @satisfies DES-039, REQ-282, REQ-283, REQ-284
 */
export function buildServerCard(options: BuildServerCardOptions): McpServerCard {
  const resolved = resolveApplicationMetadata(options.metadata?.name, options.metadata);
  const sanitizedHost = sanitizeHostHeader(options.hostHeader);
  const baseOrigin =
    sanitizedHost !== null ? `${sanitizeProtocol(options.protocol)}://${sanitizedHost}` : null;

  const mcpUrl = resolveDiscoveryUrl(baseOrigin, "/mcp");
  const cardIcons: McpIconDescriptor[] = SERVER_CARD_ICON_FILENAMES.map((filename) => {
    const asset = ICON_ASSET_REGISTRY[filename];
    return {
      src: resolveDiscoveryUrl(baseOrigin, asset.path),
      mimeType: asset.mimeType,
      sizes: [asset.sizes],
    };
  });

  const authentication: McpServerCardAuthentication = options.cloudflareAccessActive
    ? {
        required: true,
        schemes: ["cloudflare-access"],
        header: "Cf-Access-Jwt-Assertion",
      }
    : {
        required: false,
        schemes: [],
      };

  return {
    $schema: MCP_SERVER_CARD_SCHEMA_URL,
    serverInfo: {
      name: resolved.name,
      title: resolved.title,
      description: resolved.description,
      version: options.version,
      websiteUrl: resolved.websiteUrl,
      icons: cardIcons.map((icon) => ({
        src: icon.src,
        mimeType: icon.mimeType,
        sizes: [...icon.sizes],
      })),
    },
    protocolVersion: LATEST_PROTOCOL_VERSION,
    supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    instructions: resolved.instructions,
    transport: {
      type: "streamable-http",
      endpoint: "/mcp",
      url: mcpUrl,
    },
    remotes: [
      {
        type: "streamable-http",
        url: mcpUrl,
      },
    ],
    capabilities: {
      logging: {},
      tools: {},
    },
    icons: cardIcons,
    authentication,
  };
}

/**
 * @brief Builds the W3C Web App Manifest JSON document served at `/manifest.webmanifest`.
 * @details Advertises `name`, `short_name`, `description`, `start_url: "/mcp"`, and all
 * PNG/WebP icon entries under `/icons/...` (REQ-285). Complexity: O(icons).
 * @param metadata {Partial<McpApplicationMetadata> | undefined} Optional metadata overrides.
 * @return {WebAppManifest} Serializable Web App Manifest document.
 * @satisfies DES-039, REQ-285
 */
export function buildWebAppManifest(metadata?: Partial<McpApplicationMetadata>): WebAppManifest {
  const resolved = resolveApplicationMetadata(metadata?.name, metadata);
  const icons: WebAppManifestIcon[] = WEB_MANIFEST_ICON_FILENAMES.map((filename) => {
    const asset = ICON_ASSET_REGISTRY[filename];
    return {
      src: asset.path,
      sizes: asset.sizes,
      type: asset.mimeType,
      purpose: "any",
    };
  });

  return {
    name: resolved.title,
    short_name: resolved.name,
    description: resolved.description,
    start_url: "/mcp",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1a73e8",
    icons,
  };
}
