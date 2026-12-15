#!/usr/bin/env node

/** batch API 冒烟 · 需先无占用 8788 或改端口 */

import { spawn } from "node:child_process";

import fs from "node:fs";

import path from "node:path";

import { fileURLToPath, pathToFileURL } from "node:url";



const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const PORT = 18788;

const BASE = `http://127.0.0.1:${PORT}`;

/** @type {import('node:child_process').ChildProcess | null} */

let proc = null;



async function j(url, opts = {}) {

  const res = await fetch(BASE + url, { headers: { "Content-Type": "application/json" }, ...opts });

  return { status: res.status, body: await res.json().catch(() => ({})) };

}



function start() {

  return new Promise((resolve, reject) => {

    proc = spawn(process.execPath, ["tools/bh-console-api/index.mjs", "--port", String(PORT)], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });

    let out = "";

    proc.stdout?.on("data", (d) => { out += d; if (out.includes("listening")) resolve(); });

    proc.on("error", reject);

    setTimeout(() => reject(new Error("timeout")), 8000);

  });

}



const fails = [];

const ok = (n, c) => (c ? console.log("  ✓", n) : (console.log("  ✗", n), fails.push(n)));



async function main() {

  console.log("test-batch-api\n");

  await start();

  await new Promise((r) => setTimeout(r, 300));



  const post = await j("/api/v1/batch/jobs", {

    method: "POST",

    body: JSON.stringify({

      id: "smoke-prompt-1",

      name: "冒烟 prompt",

      kind: "prompt",

      exec: "agent",

      schedule: "0 3 * * *",

      prompt: "smoke test",

      agentId: "build",

      enabled: true,

    }),

  });

  const jobId = String(post.body.id || "");

  ok("POST job 201", post.status === 201 && /^job-[a-z0-9]+$/.test(jobId));

  ok("POST ignores client id", jobId !== "smoke-prompt-1");



  const list = await j("/api/v1/batch/jobs");

  ok("GET jobs", list.status === 200 && list.body.jobs?.length >= 1);



  const run = await j(`/api/v1/batch/jobs/${encodeURIComponent(jobId)}/run`, { method: "POST", body: "{}" });

  ok("POST run 202 queued", run.status === 202 && run.body.queued === true);



  // scheduler 消费 trigger-queue

  await new Promise((r) => {

    const tick = spawn(process.execPath, ["tools/bh-scheduler/index.mjs", "--once"], {

      cwd: ROOT,

      env: { ...process.env, BH_BATCH_STUB: "1" },

      stdio: "inherit",

    });

    tick.on("exit", () => r(undefined));

  });



  const runs = await j(`/api/v1/batch/runs?jobId=${encodeURIComponent(jobId)}`);

  ok("GET runs after tick", runs.status === 200 && runs.body.runs?.length >= 1);



  // running run 阻塞 DELETE

  const runsLib = await import(pathToFileURL(path.join(ROOT, ".opencode/lib/bh-batch-runs-lib.js")).href);

  runsLib.createRunRecord(ROOT, { jobId, status: "running", trigger: "manual" });

  const delBlocked = await j(`/api/v1/batch/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });

  ok("DELETE blocked with running run", delBlocked.status === 409);



  // cleanup job if possible (after clearing running)

  const active = runsLib.listAllRunsFull(ROOT).filter(

    (r) => String(/** @type {any} */ (r).jobId) === jobId && String(/** @type {any} */ (r).status) === "running",

  );

  for (const r of active) {

    runsLib.patchRun(ROOT, String(/** @type {any} */ (r).id), { status: "error", finishedAt: new Date().toISOString() });

  }

  await j(`/api/v1/batch/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });



  proc?.kill();

  console.log(fails.length ? `\nFAIL ${fails.length}` : "\nALL PASS");

  process.exit(fails.length ? 1 : 0);

}



main().catch((e) => { proc?.kill(); console.error(e); process.exit(1); });

