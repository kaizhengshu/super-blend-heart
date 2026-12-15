#!/usr/bin/env node
/**
 * P6 全流程 — 模板→任务→trigger→run→delivery（stub）
 * cd blend-heart && node verification/scripts/test-p6-full-workflow.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const PREFIX = "p6-flow-";

process.env.BH_BATCH_STUB = "1";

const jobsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
const runsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
const triggerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-trigger-lib.js")).href);
const schedulerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-scheduler-lib.js")).href);
const templatesLib = await import(pathToFileURL(path.join(LIB, "bh-batch-templates-lib.js")).href);
const deliveryLib = await import(pathToFileURL(path.join(LIB, "bh-batch-delivery-lib.js")).href);
const runnerMod = await import(pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/index.mjs")).href);

let fail = 0;
const ok = (n, c) => (c ? console.log("  ✓", n) : (console.log("  ✗", n), fail++));

async function executeRunner(run, job, loadResult) {
  await runnerMod.executeRun(ROOT, String(run.id), job, loadResult);
}

function cleanup() {
  const doc = jobsLib.readJobsDoc(ROOT);
  doc.jobs = doc.jobs.filter((j) => !String(j.id).startsWith(PREFIX));
  jobsLib.writeJobsDoc(ROOT, doc);
  try {
    templatesLib.deleteCustomTemplate(ROOT, `${PREFIX}tpl`);
  } catch {
    /* ignore */
  }
}

console.log("test-p6-full-workflow\n");
cleanup();

// S3: template → job snapshot
const tplUp = templatesLib.upsertCustomTemplate(ROOT, {
  id: `${PREFIX}tpl`,
  name: "Flow tpl",
  kind: "prompt",
  agentId: "build",
  prompt: "flow test",
  schedule: "0 6 * * *",
  sessionMode: "new",
});
ok("S3 custom template", tplUp.ok);

const snap = templatesLib.jobSnapshotFromTemplate(ROOT, `${PREFIX}tpl`);
ok("S3 snapshot from template", snap.ok && snap.snapshot.schedule === "0 6 * * *");

// S2: enroll job
const jobUp = jobsLib.upsertJob(ROOT, {
  id: `${PREFIX}continue`,
  name: "Flow continue",
  kind: "workflow",
  packId: "bh-dev-assist",
  continue: true,
  topicId: "flow-topic-1",
  prompt: "续跑",
  schedule: "0 4 * * *",
  enabled: true,
  exec: "agent",
});
ok("S2 enroll job", jobUp.ok);

const dup = jobsLib.upsertJob(ROOT, {
  id: `${PREFIX}dup`,
  name: "dup",
  kind: "workflow",
  packId: "bh-dev-assist",
  continue: true,
  topicId: "flow-topic-1",
  prompt: "x",
  schedule: "0 4 * * *",
  enabled: true,
  exec: "agent",
});
ok("S2 enroll conflict", !dup.ok && dup.errors?.some((e) => e.code === "topic_already_enrolled"));

// S1: prompt job + trigger
const promptJob = jobsLib.upsertJob(ROOT, {
  id: `${PREFIX}prompt`,
  name: "Flow prompt",
  kind: "prompt",
  exec: "agent",
  agentId: "build",
  prompt: "hello",
  schedule: "0 3 * * *",
  enabled: true,
});
ok("S1 prompt job", promptJob.ok);

triggerLib.enqueueTrigger(ROOT, {
  jobId: `${PREFIX}prompt`,
  topicIds: ["flow-topic-2"],
  trigger: "manual",
});

const tick = await schedulerLib.schedulerTick(ROOT, { executeRunner });
ok("S1 scheduler started run", tick.startedRuns.length >= 1);

const runs = runsLib.listRuns(ROOT, { jobId: `${PREFIX}prompt` });
const successRun = runs.find((r) => r.status === "success");
ok("S1 run success", !!successRun);

if (successRun) {
  const job = jobsLib.getJob(ROOT, `${PREFIX}prompt`);
  const dAbs = deliveryLib.deliveryFilePath(ROOT, job);
  ok("S1 delivery file", dAbs && fs.existsSync(dAbs));
}

// S5: yaml SSOT
const jobsYaml = fs.readFileSync(path.join(ROOT, "control/batch/jobs.yaml"), "utf8");
ok("S5 jobs.yaml contains flow jobs", jobsYaml.includes(`${PREFIX}continue`));

cleanup();

if (fail) {
  console.log("\nFAIL", fail);
  process.exit(1);
}
console.log("\nALL PASS (P6 full workflow)");
