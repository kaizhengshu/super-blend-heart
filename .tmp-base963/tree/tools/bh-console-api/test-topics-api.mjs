#!/usr/bin/env node
/**
 * bh-console-api 研发任务 API 冒烟测试
 * 用法: node tools/bh-console-api/test-topics-api.mjs [--keep-server]
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const PORT = 18787;
const BASE = `http://127.0.0.1:${PORT}`;

/** @type {import('node:child_process').ChildProcess | null} */
let proc = null;

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

function startServer() {
  return new Promise((resolve, reject) => {
    proc = spawn(process.execPath, ["tools/bh-console-api/index.mjs", "--port", String(PORT)], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    proc.stdout?.on("data", (d) => {
      out += d;
      if (out.includes("listening")) resolve();
    });
    proc.stderr?.on("data", (d) => {
      out += d;
    });
    proc.on("error", reject);
    setTimeout(() => reject(new Error("server start timeout")), 8000);
  });
}

function stopServer() {
  if (proc) proc.kill();
}

const failures = [];

function assert(name, cond, detail = "") {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    console.log(`  ✗ ${name}${detail ? `: ${detail}` : ""}`);
    failures.push(name);
  }
}

async function main() {
  console.log("bh-console-api smoke test\n");
  await startServer();
  await new Promise((r) => setTimeout(r, 400));

  const health = await fetchJson(`${BASE}/api/v1/health`);
  assert("GET /health 200", health.status === 200 && health.body.ok);

  const list = await fetchJson(`${BASE}/api/v1/pack/topics?limit=10`);
  assert("GET /pack/topics 200", list.status === 200);
  assert("topics array", Array.isArray(list.body.topics));
  const first = list.body.topics?.[0];
  if (!first) {
    console.log("  ⚠ 无研发任务目录，跳过后续 PATCH 测试");
  } else {
    assert("topic has id", !!first.id);
    const detail = await fetchJson(`${BASE}/api/v1/pack/topics/${encodeURIComponent(first.id)}`);
    assert("GET topic detail 200", detail.status === 200);

    const patch = await fetchJson(`${BASE}/api/v1/pack/topics/${encodeURIComponent(first.id)}/progress`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ next: `[api-test] ${new Date().toISOString()}` }),
    });
    assert("PATCH progress 200", patch.status === 200);
    assert("PATCH returns next", String(patch.body.next || "").includes("[api-test]"));
  }

  const bad = await fetchJson(`${BASE}/api/v1/pack/topics/__no_such_topic__/progress`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ next: "x" }),
  });
  assert("PATCH 404 unknown", bad.status === 404);

  if (!process.argv.includes("--keep-server")) stopServer();

  console.log(failures.length ? `\nFAIL ${failures.length}` : "\nALL PASS");
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  stopServer();
  console.error(e);
  process.exit(1);
});
