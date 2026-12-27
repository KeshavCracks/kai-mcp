#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const temporary = await mkdtemp(path.join(tmpdir(), "kai-mcp-pack-"));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

try {
  const packed = run(npm, ["pack", "--json", "--pack-destination", temporary], { cwd: ROOT });
  assert.equal(packed.status, 0, packed.stderr);
  const metadata = JSON.parse(packed.stdout);
  const filename = metadata[0]?.filename;
  assert(filename, "npm pack did not report an archive filename");

  const app = path.join(temporary, "app");
  await mkdir(app);
  assert.equal(run(npm, ["init", "-y"], { cwd: app }).status, 0);
  const installed = run(npm, [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    path.join(temporary, filename),
  ], { cwd: app });
  assert.equal(installed.status, 0, installed.stderr);

  const executable = path.join(
    app,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "kai-mcp.cmd" : "kai-mcp"
  );
  const version = run(executable, ["--version"], { cwd: app });
  assert.equal(version.status, 0, version.stderr);
  assert.equal(version.stdout, `${metadata[0].version}\n`);
  assert.equal(version.stderr, "");

  const help = run(executable, ["--help"], { cwd: app });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, new RegExp(`KAI MCP connector v${metadata[0].version.replace(/\./g, "\\.")}`));
  assert.match(help.stdout, /KAI_AGENT_TOKEN/);

  console.log(`Packed CLI smoke test passed: ${metadata[0].name}@${metadata[0].version}`);
} finally {
  await rm(temporary, { recursive: true, force: true });
}