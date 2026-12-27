import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { chmod, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isAuthenticationError, VERSION } from "../src/index.js";

const BIN = fileURLToPath(new URL("../src/index.js", import.meta.url));

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      ...options,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

function withoutKaiEnvironment() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string" && !key.startsWith("KAI_")) env[key] = value;
  }
  return env;
}

test("authentication errors can be identified from SDK status fields", () => {
  assert.equal(isAuthenticationError(Object.assign(new Error("request failed"), { code: 401 })), true);
  assert.equal(isAuthenticationError({ statusCode: "403" }), true);
  assert.equal(isAuthenticationError({ response: { status: 401 } }), true);
  assert.equal(isAuthenticationError(new Error("HTTP 403: forbidden")), true);
  assert.equal(isAuthenticationError(new Error("socket timed out")), false);
});

test("the CLI runs through an npm-style bin symlink", async (t) => {
  if (process.platform === "win32") {
    t.skip("POSIX symlink behavior is covered on Linux and macOS CI");
    return;
  }
  const directory = await mkdtemp(path.join(tmpdir(), "kai-mcp-bin-"));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const bin = path.join(directory, "kai-mcp");
  // npm links the installed bin to the package's real entry file, where its
  // dependencies are resolvable. Mirror that layout instead of copying the
  // entry alone into a directory without node_modules.
  await chmod(BIN, 0o755);
  await symlink(BIN, bin);

  const result = await run(bin, ["--version"]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, `${VERSION}\n`);
  assert.equal(result.stderr, "");
});

test("only an explicit --env-file supplies local configuration and rejected tokens are explained", async (t) => {
  let requests = 0;
  const server = http.createServer((_request, response) => {
    requests++;
    response.writeHead(401, { "content-type": "text/plain" }).end("unauthorized");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === "object");

  const directory = await mkdtemp(path.join(tmpdir(), "kai-mcp-env-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, ".env"), [
    "KAI_AGENT_TOKEN=kai_agent_dotenv_test_token",
    `KAI_MCP_URL=http://127.0.0.1:${address.port}/mcp`,
    "KAI_MCP_CLIENT_NAME=dotenv-test",
    "",
  ].join("\n"));

  const ignored = await run(process.execPath, [BIN, "--check"], {
    cwd: directory,
    env: withoutKaiEnvironment(),
  });
  assert.equal(ignored.code, 1);
  assert.match(ignored.stderr, /KAI_AGENT_TOKEN is required/);
  assert.equal(requests, 0, "a .env in the working directory must not be loaded implicitly");

  const result = await run(process.execPath, ["--env-file=.env", BIN, "--check"], {
    cwd: directory,
    env: withoutKaiEnvironment(),
  });
  assert.equal(result.code, 1);
  assert.ok(requests > 0);
  assert.match(result.stderr, /KAI rejected the agent token/);
  assert.doesNotMatch(result.stderr, /KAI_AGENT_TOKEN is required/);
  assert.doesNotMatch(result.stderr, /Could not connect/);
  assert(!result.stdout.includes("kai_agent_dotenv_test_token"));
  assert(!result.stderr.includes("kai_agent_dotenv_test_token"));
});