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

// workflow 同步校验使用工作区现存、未被任务占用的 superpowers 题目（动态选取，避免固定题名漂移）
const topicContract = await import(
  pathToFileURL(path.join(LIB, "bh-topic-contract-lib.js")).href
);
const jobsLibModule = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
const allTopics = topicContract.listTopicsNewestFirst(ROOT, { limit: 80 }) || [];
const enrolledIds = new Set(
  (jobsLibModule.readJobsDoc(ROOT).jobs || []).map((j) => String(j.topicId || "")),
);
const SYNC_TOPIC =
  allTopics.find(
    (t) => t.pack_id === "superpowers" && t.contract_ok && !enrolledIds.has(String(t.task_id)),
  )?.task_id || "";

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
      doc.jobs = doc.jobs.filter(
        (j) => !String(j.id).startsWith(PREFIX) && !String(j.name).startsWith(PREFIX),
      );
      m.writeJobsDoc(ROOT, doc);
    }),
    import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href).then((m) => {
      for (const r of m.listAllRunsFull(ROOT)) {
        if (String(r.jobId).startsWith(PREFIX)) {
          try {
            m.deleteRun(ROOT, String(r.id));
          } catch {
            /* ignore */
          }
        }
      }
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
      name: `${PREFIX}job`,
      kind: "workflow",
      packId: "bh-dev-assist",
      continue: true,
      topicId: SYNC_TOPIC,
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
      topicId: SYNC_TOPIC,
      prompt: "dup",
      schedule: "0 4 * * *",
      enabled: true,
      exec: "agent",
    }),
  });
  ok("422 topic_already_enrolled", dup.status === 422 && dup.body.error === "topic_already_enrolled");

  const jobsTopic = await j(`/api/v1/batch/jobs?topicId=${encodeURIComponent(SYNC_TOPIC)}`);
  ok("GET jobs topicId", jobsTopic.body.jobs?.length >= 1);

  const enroll = await j(`/api/v1/pack/topics/${encodeURIComponent(SYNC_TOPIC)}/enrollment`);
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

  // run 批量删除 / 单删 / 活跃拦截
  const runDel = await j("/api/v1/batch/runs/batch-delete", {
    method: "POST",
    body: JSON.stringify({ runIds: [run.id] }),
  });
  ok(
    "POST runs batch-delete",
    runDel.status === 200 && runDel.body.removed === 1 && runDel.body.results?.[0]?.ok,
  );

  const run2 = runsLib.createRunRecord(ROOT, {
    jobId: `${PREFIX}job1`,
    status: "cancelled",
    trigger: "manual",
  });
  const runDelSingle = await j(`/api/v1/batch/runs/${encodeURIComponent(run2.id)}`, {
    method: "DELETE",
  });
  ok("DELETE run single", runDelSingle.status === 200 && runDelSingle.body.ok === true);

  const run3 = runsLib.createRunRecord(ROOT, {
    jobId: `${PREFIX}job1`,
    status: "running",
    trigger: "manual",
  });
  const runActive = await j("/api/v1/batch/runs/batch-delete", {
    method: "POST",
    body: JSON.stringify({ runIds: [run3.id] }),
  });
  ok(
    "runs batch-delete blocks active",
    runActive.body.results?.[0]?.code === "run_active" &&
      runsLib.readRun(ROOT, String(run3.id)) !== null,
  );
  const runActiveSingle = await j(`/api/v1/batch/runs/${encodeURIComponent(run3.id)}`, {
    method: "DELETE",
  });
  ok("DELETE run active 409", runActiveSingle.status === 409);
  runsLib.deleteRun(ROOT, String(run3.id));

  // jobs 批量删除 + 活跃拦截
  const delJobs = await Promise.all([
    j("/api/v1/batch/jobs", {
      method: "POST",
    body: JSON.stringify({
      id: `${PREFIX}del1`,
      name: `${PREFIX}del1`,
        kind: "prompt",
        exec: "agent",
        schedule: "0 4 * * *",
        prompt: "x",
        agentId: "build",
        enabled: true,
      }),
    }),
    j("/api/v1/batch/jobs", {
      method: "POST",
    body: JSON.stringify({
      id: `${PREFIX}del2`,
      name: `${PREFIX}del2`,
        kind: "prompt",
        exec: "agent",
        schedule: "0 4 * * *",
        prompt: "y",
        agentId: "build",
        enabled: true,
      }),
    }),
  ]);
  ok("create del jobs", delJobs.every((x) => x.status === 201));
  const delJobIds = delJobs.map((x) => String(x.body.id));
  const jobsDel = await j("/api/v1/batch/jobs/batch-delete", {
    method: "POST",
    body: JSON.stringify({ jobIds: [...delJobIds, "no-such-job"] }),
  });
  ok(
    "jobs batch-delete removes 2, reports not_found",
    jobsDel.status === 200 &&
      jobsDel.body.removed === 2 &&
      jobsDel.body.results?.[0]?.ok === true &&
      jobsDel.body.results?.[2]?.code === "not_found",
  );
  const jobsAfter = await j("/api/v1/batch/jobs");
  ok(
    "deleted jobs gone from list",
    !jobsAfter.body.jobs?.some((j) => String(j.id).startsWith(`${PREFIX}del`)),
  );

  const run4 = runsLib.createRunRecord(ROOT, {
    jobId: `${PREFIX}job1`,
    status: "queued",
    trigger: "manual",
  });
  const jobsActive = await j("/api/v1/batch/jobs/batch-delete", {
    method: "POST",
    body: JSON.stringify({ jobIds: [`${PREFIX}job1`] }),
  });
  ok(
    "jobs batch-delete blocks active runs",
    jobsActive.body.results?.[0]?.code === "job_has_active_runs",
  );
  runsLib.deleteRun(ROOT, String(run4.id));

  // 系统维护任务：不可批量删除、单删需二次确认（2026-09-11 设计）
  const sysJobPost = await j("/api/v1/batch/jobs", {
    method: "POST",
    body: JSON.stringify({
      name: `${PREFIX}sys1`,
      kind: "prompt",
      type: "system-maintenance",
      exec: "agent",
      schedule: "*/15 * * * *",
      prompt: "维护",
      agentId: "build",
      enabled: true,
    }),
  });
  ok(
    "create system-maintenance job",
    sysJobPost.status === 201 && sysJobPost.body.type === "system-maintenance",
  );
  const sysJobId = String(sysJobPost.body.id || "");

  const sysSingleNoConfirm = await j(`/api/v1/batch/jobs/${encodeURIComponent(sysJobId)}`, {
    method: "DELETE",
  });
  ok(
    "single delete system-maintenance without confirm 409",
    sysSingleNoConfirm.status === 409 &&
      sysSingleNoConfirm.body.error === "system_maintenance_confirmation_required",
  );

  const sysBatch = await j("/api/v1/batch/jobs/batch-delete", {
    method: "POST",
    body: JSON.stringify({ jobIds: [sysJobId] }),
  });
  ok(
    "batch-delete forbids system-maintenance",
    sysBatch.status === 200 &&
      sysBatch.body.removed === 0 &&
      sysBatch.body.results?.[0]?.code === "system_maintenance_batch_forbidden",
  );

  const sysStillThere = await j("/api/v1/batch/jobs");
  ok(
    "system-maintenance job survives batch delete",
    sysStillThere.body.jobs?.some((x) => String(x.id) === sysJobId),
  );

  const sysSingleOk = await j(`/api/v1/batch/jobs/${encodeURIComponent(sysJobId)}`, {
    method: "DELETE",
    body: JSON.stringify({ confirmSystemMaintenance: true }),
  });
  ok("single delete system-maintenance with confirm 200", sysSingleOk.status === 200);

  const sysGone = await j("/api/v1/batch/jobs");
  ok(
    "system-maintenance job removed after confirmed single delete",
    !sysGone.body.jobs?.some((x) => String(x.id) === sysJobId),
  );

  const emptyRunIds = await j("/api/v1/batch/runs/batch-delete", {
    method: "POST",
    body: JSON.stringify({ runIds: [] }),
  });
  ok("runs batch-delete empty 422", emptyRunIds.status === 422);

  // config API
  ok("GET config/pack-load", (await j("/api/v1/config/pack-load")).status === 200);
  ok("GET config/packs", (await j("/api/v1/config/packs")).status === 200);
  ok("GET config/skills", (await j("/api/v1/config/skills")).status === 200);
  ok("GET config/platform", (await j("/api/v1/config/platform")).status === 200);
  ok("GET config/systems", (await j("/api/v1/config/systems")).status === 200);

  // AGENTS.md API（PUT 用读回原文 round-trip，不改真源）
  const agentsGet = await j("/api/v1/config/agents-md?file=root");
  ok("GET config/agents-md root", agentsGet.status === 200 && agentsGet.body.exists);
  ok(
    "GET config/agents-md root content",
    typeof agentsGet.body.content === "string" && agentsGet.body.size > 0,
  );
  const agentsPut = await j("/api/v1/config/agents-md", {
    method: "PUT",
    body: JSON.stringify({ file: "root", content: agentsGet.body.content }),
  });
  ok(
    "PUT config/agents-md root round-trip",
    agentsPut.status === 200 && agentsPut.body.size === agentsGet.body.size,
  );
  ok("GET config/agents-md base", (await j("/api/v1/config/agents-md?file=base")).status === 200);
  ok(
    "GET config/agents-md invalid 400",
    (await j("/api/v1/config/agents-md?file=other")).status === 400,
  );
  ok(
    "PUT config/agents-md invalid 400",
    (
      await j("/api/v1/config/agents-md", {
        method: "PUT",
        body: JSON.stringify({ file: "other", content: "x" }),
      })
    ).status === 400,
  );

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
