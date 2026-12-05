import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { validateEndpoint, validateToken } from "../src/index.js";

const BIN = fileURLToPath(new URL("../src/index.js", import.meta.url));
const TOKEN = "kai_agent_test_token_for_local_bridge_only";

function mockKai() {
  const seen = { authorization: [], client: [] };
  const server = http.createServer(async (req, res) => {
    seen.authorization.push(req.headers.authorization);
    seen.client.push(req.headers["x-kai-client"]);
    if (req.method !== "POST" || req.url !== "/mcp") {
      res.writeHead(req.method === "DELETE" ? 200 : 405).end();
      return;
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer(
      { name: "mock-kai", version: "1.0.0" },
      { instructions: "Mock KAI for connector tests." }
    );
    mcp.tool("echo", "Return a test message", { text: z.string() }, async ({ text }) => ({
      content: [{ type: "text", text: `KAI received: ${text}` }],
    }));
    mcp.tool("list_projects", "Return an empty test project list", async () => ({
      content: [{ type: "text", text: JSON.stringify({ projects: [] }) }],
    }));
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      transport.close().catch(() => {});
      mcp.close().catch(() => {});
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  });
  return { server, seen };
}

function environment(port) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.KAI_AGENT_TOKEN = TOKEN;
  env.KAI_MCP_URL = `http://127.0.0.1:${port}/mcp`;
  env.KAI_MCP_CLIENT_NAME = "connector-test";
  return env;
}

test("endpoint validation requires HTTPS except localhost", () => {
  assert.equal(
    validateEndpoint("https://example.com/mcp").href,
    "https://example.com/mcp"
  );
  assert.equal(
    validateEndpoint("http://127.0.0.1:3000/mcp").href,
    "http://127.0.0.1:3000/mcp"
  );
  assert.throws(() => validateEndpoint("http://example.com/mcp"), /HTTPS/);
  assert.throws(() => validateEndpoint("https://user:pass@example.com/mcp"), /credentials/);
  assert.throws(() => validateEndpoint("not a url"), /absolute URL/);
});

test("token validation rejects empty and whitespace-containing values", () => {
  assert.equal(validateToken(`  ${TOKEN}\n`), TOKEN);
  assert.throws(() => validateToken(""), /KAI_AGENT_TOKEN/);
  assert.throws(() => validateToken("bad token with spaces"), /malformed/);
});

test("stdio bridge forwards tools and bearer auth without logging the token", async (t) => {
  const { server, seen } = mockKai();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === "object");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN],
    env: environment(address.port),
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (chunk) => { stderr += chunk.toString(); });

  const client = new Client(
    { name: "bridge-test-client", version: "1.0.0" },
    { capabilities: {} }
  );
  t.after(async () => {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
  });

  await client.connect(transport);
  assert.equal(client.getServerVersion()?.name, "kai");
  assert.match(client.getInstructions() || "", /Mock KAI/);

  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), ["echo", "list_projects"]);

  const echoed = await client.callTool({
    name: "echo",
    arguments: { text: "build something beautiful" },
  });
  assert.equal(echoed.content[0].text, "KAI received: build something beautiful");

  assert(seen.authorization.length > 0);
  assert(seen.authorization.every((value) => value === `Bearer ${TOKEN}`));
  assert(seen.client.every((value) => value === "connector-test"));
  assert(!stderr.includes(TOKEN));
});

test("--check reports tools without starting a stdio session", async (t) => {
  const { server } = mockKai();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === "object");

  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, [BIN, "--check"], {
    env: environment(address.port),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const [code] = await once(child, "exit");
  assert.equal(code, 0, stderr);
  assert.match(stdout, /2 tools available/);
  assert.match(stdout, /echo/);
  assert.match(stdout, /list_projects/);
  assert(!stdout.includes(TOKEN));
  assert(!stderr.includes(TOKEN));
});
