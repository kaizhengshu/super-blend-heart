#!/usr/bin/env node
/**
 * P5 增强验收 — 模板 CRUD · SSE · Review · 执行历史 API
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const PORT = 18790;
const BASE = `http://127.0.0.1:${PORT}`;
const TPL_ID = "p5-test-tpl";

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

function cleanupTemplate() {
  const templatesLib = path.join(LIB, "bh-batch-templates-lib.js");
  return import(pathToFileURL(templatesLib).href).then((m) => {
    try {
      m.deleteCustomTemplate(ROOT, TPL_ID);
    } catch {
      /* ignore */
    }
  });
}

async function main() {
  console.log("test-p5-console-e2e\n");

  const templatesLib = await import(pathToFileURL(path.join(LIB, "bh-batch-templates-lib.js")).href);
  const reviewLib = await import(pathToFileURL(path.join(LIB, "bh-console-review-lib.js")).href);
  const runsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);

  await cleanupTemplate();

  const v = templatesLib.validateCustomTemplate({
    id: TPL_ID,
    name: "P5 test",
    kind: "workflow",
    packId: "bh-dev-assist",
    prompt: "test prompt",
  });
  ok("lib validate template", v.ok);

  const up = templatesLib.upsertCustomTemplate(ROOT, {
    id: TPL_ID,
    name: "P5 test",
    kind: "workflow",
    packId: "bh-dev-assist",
    prompt: "test prompt body",
  });
  ok("lib upsert template", up.ok);

  const idx = reviewLib.buildReviewIndex(ROOT);
  ok("lib review index", typeof idx.stats === "object");

  await start();
  await new Promise((r) => setTimeout(r, 300));

  const post = await j("/api/v1/batch/templates/custom", {
    method: "POST",
    body: JSON.stringify({
      id: `${TPL_ID}-api`,
      name: "P5 API tpl",
      kind: "prompt",
      agentId: "build",
      prompt: "api test",
    }),
  });
  ok("POST custom template", post.status === 201);

  const patch = await j(`/api/v1/batch/templates/custom/${TPL_ID}`, {
    method: "PATCH",
    body: JSON.stringify({ name: "P5 test updated" }),
  });
  ok("PATCH custom template", patch.status === 200 && patch.body.name === "P5 test updated");

  const list = await j("/api/v1/batch/templates");
  ok("GET templates has custom", list.body.custom?.some((t) => t.id === TPL_ID));

  const review = await j("/api/v1/review/index");
  ok("GET review/index", review.status === 200);

  const modules = await j("/api/v1/modules");
  ok("modules config live", modules.body.modules?.find((m) => m.id === "config")?.status === "live");

  const run = runsLib.createRunRecord(ROOT, {
    jobId: "p5-sse-test",
    status: "running",
    trigger: "manual",
  });
  const logAbs = runsLib.runLogPath(ROOT, run.id);
  fs.mkdirSync(path.dirname(logAbs), { recursive: true });
  fs.writeFileSync(logAbs, "line1\n", "utf8");

  const sseChunks = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("sse timeout")), 5000);
    fetch(`${BASE}/api/v1/batch/runs/${encodeURIComponent(run.id)}/log/stream`)
      .then(async (res) => {
        if (!res.ok) throw new Error("sse status " + res.status);
        const reader = res.body?.getReader();
        if (!reader) throw new Error("no body");
        const dec = new TextDecoder();
        let buf = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value);
          if (buf.includes("line1")) {
            sseChunks.push(buf);
            break;
          }
        }
        clearTimeout(timer);
        reader.cancel();
        resolve(undefined);
      })
      .catch(reject);
    setTimeout(() => fs.appendFileSync(logAbs, "line2\n"), 300);
  });
  ok("SSE log stream", sseChunks.some((c) => c.includes("line1")));

  runsLib.patchRun(ROOT, run.id, { status: "success", finishedAt: new Date().toISOString() });
  try {
    fs.unlinkSync(path.join(ROOT, runsLib.RUNS_DIR_REL, `${run.id}.json`));
  } catch {
    /* ignore */
  }

  await j(`/api/v1/batch/templates/custom/${TPL_ID}`, { method: "DELETE", body: "{}" });
  await j(`/api/v1/batch/templates/custom/${TPL_ID}-api`, { method: "DELETE", body: "{}" });

  proc?.kill();
  console.log(fails.length ? `\nFAIL ${fails.length}` : "\nALL PASS");
  process.exit(fails.length ? 1 : 0);
}

main().catch((e) => {
  proc?.kill();
  console.error(e);
  process.exit(1);
});
