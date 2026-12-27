#!/usr/bin/env node
/**
 * KAI MCP connector.
 *
 * This package is a thin stdio <-> Streamable HTTP bridge. It contains no
 * KAI templates, compiler code, private catalog data, or project data.
 * Your MCP client starts this process locally; it forwards tool calls to
 * KAI's hosted MCP endpoint with your personal bearer token.
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { config as loadEnv } from "dotenv";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

// Match the documented .env workflow without overriding variables that the
// user's MCP client or shell already supplied. dotenv is quiet so stdout stays
// reserved for the MCP stdio protocol.
loadEnv({ quiet: true });

export const VERSION = "1.0.0";
export const DEFAULT_KAI_MCP_URL = "https://kai-website-builder.pages.dev/mcp";

const HELP = `KAI MCP connector v${VERSION}

Usage:
  kai-mcp                 Start the stdio MCP bridge
  kai-mcp --check         Connect to KAI and list available tools
  kai-mcp --help          Show this help
  kai-mcp --version       Print the connector version

Environment:
  KAI_AGENT_TOKEN         Required. Your KAI MCP bearer token.
  KAI_MCP_URL             Optional. Defaults to ${DEFAULT_KAI_MCP_URL}
  KAI_MCP_CLIENT_NAME     Optional. Client label shown in KAI activity.

The token is read from the environment and sent only to the configured KAI
MCP endpoint. It is never written to disk or printed.
`;

export function validateEndpoint(value = DEFAULT_KAI_MCP_URL) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("KAI_MCP_URL must be a valid absolute URL.");
  }

  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error("KAI_MCP_URL must use HTTPS (HTTP is allowed only for localhost)." );
  }
  if (url.username || url.password) {
    throw new Error("KAI_MCP_URL must not contain embedded credentials.");
  }
  if (url.search || url.hash) {
    throw new Error("KAI_MCP_URL must not contain a query string or fragment.");
  }
  return url;
}

export function validateToken(value) {
  const token = String(value || "").trim();
  if (!token) {
    throw new Error(
      "KAI_AGENT_TOKEN is required. Create a scoped token in KAI → Connect agent."
    );
  }
  if (token.length < 8 || token.length > 4096 || !/^[\x21-\x7e]+$/.test(token)) {
    throw new Error("KAI_AGENT_TOKEN is malformed. Copy it again from KAI → Connect agent.");
  }
  return token;
}

function requestOptions(extra) {
  return {
    ...(extra?.signal ? { signal: extra.signal } : {}),
    timeout: 120_000,
  };
}

export function isAuthenticationError(error) {
  const statusCandidates = [
    error?.code,
    error?.status,
    error?.statusCode,
    error?.response?.status,
  ];
  if (statusCandidates.some((value) => Number(value) === 401 || Number(value) === 403)) {
    return true;
  }

  const messages = [
    error instanceof Error ? error.message : "",
    error?.cause instanceof Error ? error.cause.message : "",
    typeof error === "string" ? error : "",
  ];
  return messages.some((message) =>
    /401|403|unauthori[sz]ed|forbidden/i.test(message)
  );
}

export function isDirectInvocation(entryPath = process.argv[1], moduleUrl = import.meta.url) {
  if (!entryPath) return false;
  try {
    // npm installs the bin as a symlink. Node resolves the entry module to its
    // real path, so compare real paths rather than the symlink pathname.
    return moduleUrl === pathToFileURL(realpathSync(entryPath)).href;
  } catch {
    return false;
  }
}

export async function connectRemote({
  token,
  endpoint = DEFAULT_KAI_MCP_URL,
  clientName = "kai-mcp",
}) {
  const url = validateEndpoint(endpoint);
  const safeClientName = String(clientName || "kai-mcp")
    .replace(/[^a-zA-Z0-9_.:-]/g, "-")
    .slice(0, 80) || "kai-mcp";

  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
        "X-KAI-Client": safeClientName,
      },
    },
  });
  const client = new Client(
    { name: safeClientName, version: VERSION },
    { capabilities: {} }
  );

  try {
    await client.connect(transport);
    return client;
  } catch (error) {
    await client.close().catch(() => {});
    if (isAuthenticationError(error)) {
      throw new Error("KAI rejected the agent token. Check its scopes and expiry in KAI → Connect agent.", {
        cause: error,
      });
    }
    const message = error instanceof Error
      ? error.message
      : String(error?.message || "connection failed");
    throw new Error(`Could not connect to KAI MCP at ${url.origin}${url.pathname}: ${message}`, {
      cause: error,
    });
  }
}

export function createBridge(remote, { instructions } = {}) {
  const remoteInfo = remote.getServerVersion();
  const server = new Server(
    {
      name: "kai",
      version: remoteInfo?.version || VERSION,
    },
    {
      capabilities: { tools: {} },
      instructions:
        instructions ||
        remote.getInstructions() ||
        "Use KAI tools to search architectures, read a template contract, then create and refine a website with caller-authored copy.",
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async (request, extra) => {
    return remote.listTools(request.params || {}, requestOptions(extra));
  });

  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    return remote.callTool(request.params, undefined, requestOptions(extra));
  });

  return server;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(HELP);
    return 0;
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  const unknown = argv.filter((arg) => arg !== "--check");
  if (unknown.length) {
    process.stderr.write(`Unknown argument: ${unknown[0]}\n\n${HELP}`);
    return 2;
  }

  let remote;
  let bridge;
  try {
    const token = validateToken(env.KAI_AGENT_TOKEN);
    remote = await connectRemote({
      token,
      endpoint: env.KAI_MCP_URL || DEFAULT_KAI_MCP_URL,
      clientName: env.KAI_MCP_CLIENT_NAME || "kai-mcp",
    });

    if (argv.includes("--check")) {
      const result = await remote.listTools({}, { timeout: 30_000 });
      const names = (result.tools || []).map((tool) => tool.name).sort();
      process.stdout.write(`Connected to KAI MCP. ${names.length} tools available:\n`);
      for (const name of names) process.stdout.write(`- ${name}\n`);
      return 0;
    }

    bridge = createBridge(remote);
    const stdio = new StdioServerTransport();

    const close = async () => {
      await bridge?.close().catch(() => {});
      await remote?.close().catch(() => {});
    };
    process.once("SIGINT", () => void close().finally(() => process.exit(0)));
    process.once("SIGTERM", () => void close().finally(() => process.exit(0)));

    await bridge.connect(stdio);
    return 0;
  } catch (error) {
    process.stderr.write(`KAI MCP: ${error instanceof Error ? error.message : "Unknown error"}\n`);
    await bridge?.close().catch(() => {});
    await remote?.close().catch(() => {});
    return 1;
  } finally {
    if (argv.includes("--check")) await remote?.close().catch(() => {});
  }
}

if (isDirectInvocation()) {
  process.exitCode = await main();
}
