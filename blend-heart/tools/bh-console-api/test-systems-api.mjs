#!/usr/bin/env node
/**
 * bh-console-api 系统仓库（config/project_map.md）CRUD API 冒烟测试
 * 用法: node tools/bh-console-api/test-systems-api.mjs [--keep-server]
 * 说明: 测试使用临时 BH_CONFIG_HOME，并预置临时用户 map，不触碰本机真实配置。
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const PORT = 18788;
const BASE = `http://127.0.0.1:${PORT}`;
const testConfigHome = fs.mkdtempSync(path.join(os.tmpdir(), "bh-console-config-home-"));
const previousConfigHome = process.env.BH_CONFIG_HOME;
process.env.BH_CONFIG_HOME = testConfigHome;
const mapAbs = path.join(testConfigHome, "project_map.md");

/** @type {import('node:child_process').ChildProcess | null} */
let proc = null;
let backup = null;
let backupExisted = false;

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

function restoreMap() {
  try {
    if (backupExisted) fs.writeFileSync(mapAbs, backup, "utf8");
    else if (fs.existsSync(mapAbs)) fs.unlinkSync(mapAbs);
  } catch (e) {
    console.error("restore project_map failed:", e);
  }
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
  backupExisted = fs.existsSync(mapAbs);
  if (backupExisted) backup = fs.readFileSync(mapAbs, "utf8");
  // 先放置一个临时用户文件，避免测试启动时把真实工作区的旧 config/project_map.md
  // 误判为迁移源；用户文件存在且内容不同，迁移器会安全保留旧文件。
  if (!backupExisted) {
    fs.writeFileSync(
      mapAbs,
      "# test-only project map\n\n| 系统 | 路径 | 探索指南 |\n|------|------|----------|\n",
      "utf8",
    );
  }
  console.log("bh-console-api systems CRUD smoke test\n");
  await startServer();
  await new Promise((r) => setTimeout(r, 400));
  try {
    const list0 = await fetchJson(`${BASE}/api/v1/config/systems`);
    assert("GET /config/systems 200", list0.status === 200);
    assert("rows array", Array.isArray(list0.body.rows));

    const created = await fetchJson(`${BASE}/api/v1/config/systems`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "zzzsmoke", path: "D:/tmp/zzzsmoke", guide: "docs/explore.md" }),
    });
    assert("POST create 200", created.status === 200);
    assert(
      "POST row visible",
      (created.body.view?.rows || []).some((r) => r.id === "zzzsmoke"),
      JSON.stringify(created.body),
    );

    const dup = await fetchJson(`${BASE}/api/v1/config/systems`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "zzzsmoke", path: "D:/tmp/dup", guide: "-" }),
    });
    assert("POST duplicate 400", dup.status === 400 && dup.body.error === "duplicate_id");

    const bad = await fetchJson(`${BASE}/api/v1/config/systems`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "Bad ID", path: "D:/tmp/bad", guide: "-" }),
    });
    assert("POST invalid id 400", bad.status === 400 && bad.body.error === "invalid_id");

    const updated = await fetchJson(`${BASE}/api/v1/config/systems/${encodeURIComponent("zzzsmoke")}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "zzzsmoke2", path: "D:/tmp/zzzsmoke2", guide: "-" }),
    });
    assert("PATCH rename 200", updated.status === 200);
    assert(
      "PATCH row updated",
      (updated.body.view?.rows || []).some(
        (r) => r.id === "zzzsmoke2" && r.path === "D:/tmp/zzzsmoke2",
      ),
      JSON.stringify(updated.body),
    );

    const missing = await fetchJson(`${BASE}/api/v1/config/systems/${encodeURIComponent("zzzsmoke")}`, {
      method: "DELETE",
    });
    assert("DELETE missing 404", missing.status === 404);

    const deleted = await fetchJson(`${BASE}/api/v1/config/systems/${encodeURIComponent("zzzsmoke2")}`, {
      method: "DELETE",
    });
    assert("DELETE 200", deleted.status === 200);
    assert(
      "DELETE gone",
      !(deleted.body.view?.rows || []).some((r) => r.id === "zzzsmoke2"),
    );

    const list1 = await fetchJson(`${BASE}/api/v1/config/systems`);
    const origIds = (list0.body.rows || []).map((r) => r.id).sort();
    const finalIds = (list1.body.rows || []).map((r) => r.id).sort();
    assert("rows restored to original", JSON.stringify(origIds) === JSON.stringify(finalIds));
  } finally {
    restoreMap();
    if (!process.argv.includes("--keep-server")) stopServer();
    if (previousConfigHome == null) delete process.env.BH_CONFIG_HOME;
    else process.env.BH_CONFIG_HOME = previousConfigHome;
    fs.rmSync(testConfigHome, { recursive: true, force: true });
  }

  console.log(failures.length ? `\nFAIL ${failures.length}` : "\nALL PASS");
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  restoreMap();
  stopServer();
  if (previousConfigHome == null) delete process.env.BH_CONFIG_HOME;
  else process.env.BH_CONFIG_HOME = previousConfigHome;
  fs.rmSync(testConfigHome, { recursive: true, force: true });
  console.error(e);
  process.exit(1);
});
