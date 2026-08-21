#!/usr/bin/env node
/**
 * P4 控制台模块验收 — overview · docs · system API
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const PORT = 18789;
const BASE = `http://127.0.0.1:${PORT}`;

/** @type {import('node:child_process').ChildProcess | null} */
let proc = null;

async function j(url, opts = {}) {
  const res = await fetch(BASE + url, { headers: { "Content-Type": "application/json" }, ...opts });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function start() {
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
    proc.on("error", reject);
    setTimeout(() => reject(new Error("timeout")), 8000);
  });
}

const fails = [];
const ok = (n, c) => (c ? console.log("  ✓", n) : (console.log("  ✗", n), fails.push(n)));

async function main() {
  console.log("test-p4-console-e2e\n");

  const overviewLib = await import(pathToFileURL(path.join(LIB, "bh-batch-overview-lib.js")).href);
  const docsLib = await import(pathToFileURL(path.join(LIB, "bh-console-docs-lib.js")).href);
  const systemLib = await import(pathToFileURL(path.join(LIB, "bh-console-system-lib.js")).href);

  const overview = overviewLib.buildBatchOverview(ROOT);
  ok("lib batch overview stats", typeof overview.stats?.jobCount === "number");

  const docs = docsLib.buildDocsIndex(ROOT);
  ok("lib docs howto", docs.howto?.length >= 1);
  ok("lib docs index", docs.index?.length >= 1);

  const resolved = overviewLib.resolveDocContentPath(ROOT, "docs/howto/上手.md");
  ok("lib doc path whitelist", !!resolved?.abs);

  const info = systemLib.buildSystemInfo(ROOT);
  ok("lib system info root", !!info.blendHeartRoot);

  await start();
  await new Promise((r) => setTimeout(r, 300));

  const modules = await j("/api/v1/modules");
  ok("GET modules docs live", modules.body.modules?.find((m) => m.id === "docs")?.status === "live");
  ok("GET modules system live", modules.body.modules?.find((m) => m.id === "system")?.status === "live");

  const ov = await j("/api/v1/batch/overview");
  ok("GET batch/overview", ov.status === 200 && ov.body.stats);

  const di = await j("/api/v1/docs/index");
  ok("GET docs/index", di.status === 200 && di.body.howto?.length >= 1);

  const dc = await j("/api/v1/docs/content?path=" + encodeURIComponent("docs/howto/上手.md"));
  ok("GET docs/content", dc.status === 200 && String(dc.body.content || "").includes("上手"));

  const si = await j("/api/v1/system/info");
  ok("GET system/info", si.status === 200 && si.body.packCount >= 1);

  const dr = await j("/api/v1/system/doctor");
  ok("GET system/doctor", dr.status === 200 && Array.isArray(dr.body.oks));

  proc?.kill();
  console.log(fails.length ? `\nFAIL ${fails.length}` : "\nALL PASS");
  process.exit(fails.length ? 1 : 0);
}

main().catch((e) => {
  proc?.kill();
  console.error(e);
  process.exit(1);
});
