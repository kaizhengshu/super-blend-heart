#!/usr/bin/env node
/**
 * P6 控制台 API 全量验收 — 模板全字段、topicId 筛选、config API、SSOT
 * cd blend-heart && node verification/scripts/test-p6-console-api.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const PORT = 18791;
const BASE = `http://127.0.0.1:${PORT}`;
const PREFIX = "p6-test-";

/** @type {import('node:child_process').ChildProcess | null} */
let proc = null;
const fails = [];
const ok = (n, c) => (c ? console.log("  ✓", n) : (console.log("  ✗", n), fails.push(n)));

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

function cleanup() {
  const jobsLib = path.join(LIB, "bh-batch-jobs-lib.js");
  const templatesLib = path.join(LIB, "bh-batch-templates-lib.js");
  return Promise.all([
    import(pathToFileURL(jobsLib).href).then((m) => {
      const doc = m.readJobsDoc(ROOT);
      doc.jobs = doc.jobs.filter((j) => !String(j.id).startsWith(PREFIX));
      m.writeJobsDoc(ROOT, doc);
    }),
    import(pathToFileURL(templatesLib).href).then((m) => {
      try {
        m.deleteCustomTemplate(ROOT, `${PREFIX}tpl`);
      } catch {
        /* ignore */
      }
    }),
  ]);
}

async function main() {
  console.log("test-p6-console-api\n");
  process.env.BH_BATCH_STUB = "1";
  await cleanup();
  await start();
  await new Promise((r) => setTimeout(r, 300));

  // templates with schedule/session
  const tplPost = await j("/api/v1/batch/templates/custom", {
    method: "POST",
    body: JSON.stringify({
      id: `${PREFIX}tpl`,
      name: "P6 tpl",
      kind: "prompt",
      agentId: "build",
      prompt: "p6",
      schedule: "0 5 * * *",
      sessionMode: "new",
      skillPaths: ["skills/pack/test/"],
    }),
  });
  ok("POST template full fields", tplPost.status === 201 && tplPost.body.schedule === "0 5 * * *");

  const tplYaml = fs.readFileSync(path.join(ROOT, "control/batch/templates.yaml"), "utf8");
  ok("templates.yaml on disk", tplYaml.includes(`${PREFIX}tpl`) && tplYaml.includes("0 5 * * *"));

  const cr = await j("/api/v1/batch/templates");
  const crTpl = cr.body.platform?.find((t) => t.id === "tpl-platform-cr");
  ok("platform CR is prompt", crTpl?.kind === "prompt" && Array.isArray(crTpl?.skillPaths));

  // jobs CRUD + enroll
  const jobPost = await j("/api/v1/batch/jobs", {
    method: "POST",
    body: JSON.stringify({
      id: `${PREFIX}job1`,
      name: "P6 job",
      kind: "workflow",
      packId: "bh-dev-assist",
      continue: true,
      topicId: "p6-topic-a",
      prompt: "续跑",
      schedule: "0 4 * * *",
      enabled: true,
      exec: "agent",
    }),
  });
  ok("POST continue job", jobPost.status === 201);

  const dup = await j("/api/v1/batch/jobs", {
    method: "POST",
    body: JSON.stringify({
      id: `${PREFIX}job2`,
      name: "P6 dup",
      kind: "workflow",
      packId: "bh-dev-assist",
      continue: true,
      topicId: "p6-topic-a",
      prompt: "dup",
      schedule: "0 4 * * *",
      enabled: true,
      exec: "agent",
    }),
  });
  ok("422 topic_already_enrolled", dup.status === 422 && dup.body.error === "topic_already_enrolled");

  const jobsTopic = await j("/api/v1/batch/jobs?topicId=p6-topic-a");
  ok("GET jobs topicId", jobsTopic.body.jobs?.length >= 1);

  const enroll = await j("/api/v1/pack/topics/p6-topic-a/enrollment");
  ok("GET enrollment", enroll.status === 200 && enroll.body.enrolled === true);

  // runs topicId filter
  const runsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
  const run = runsLib.createRunRecord(ROOT, {
    jobId: `${PREFIX}job1`,
    topicId: "p6-topic-a",
    status: "success",
    trigger: "manual",
  });
  const runsTopic = await j("/api/v1/batch/runs?topicId=p6-topic-a");
  ok("GET runs topicId", runsTopic.body.runs?.some((r) => r.id === run.id));

  // config API
  ok("GET config/pack-load", (await j("/api/v1/config/pack-load")).status === 200);
  ok("GET config/packs", (await j("/api/v1/config/packs")).status === 200);
  ok("GET config/skills", (await j("/api/v1/config/skills")).status === 200);
  ok("GET config/platform", (await j("/api/v1/config/platform")).status === 200);
  ok("GET config/systems", (await j("/api/v1/config/systems")).status === 200);

  proc?.kill();
  await cleanup();

  if (fails.length) {
    console.log("\nFAIL", fails.length);
    process.exit(1);
  }
  console.log("\nALL PASS (P6 console API)");
}

main().catch((e) => {
  console.error(e);
  proc?.kill();
  process.exit(1);
});
