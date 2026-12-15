#!/usr/bin/env node
/**
 * P2 workflow 验收
 * cd blend-heart && node verification/scripts/test-p2-batch-e2e.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const PREFIX = "p2-e2e-";
const TEST_TOPIC = "测试任务AAAA-t20260811-64a0";

process.env.BH_BATCH_STUB = "1";

const jobsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
const runsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
const triggerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-trigger-lib.js")).href);
const schedulerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-scheduler-lib.js")).href);
const templatesLib = await import(pathToFileURL(path.join(LIB, "bh-batch-templates-lib.js")).href);
const topicLib = await import(pathToFileURL(path.join(LIB, "bh-batch-topic-lib.js")).href);
const runnerMod = await import(pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/index.mjs")).href);

let fail = 0;
const ok = (name, cond) => {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail++;
  }
};

async function executeRunner(run, job, loadResult) {
  await runnerMod.executeRun(ROOT, String(run.id), job, loadResult);
}

function cleanup() {
  const doc = jobsLib.readJobsDoc(ROOT);
  doc.jobs = doc.jobs.filter((j) => !String(/** @type {any} */ (j).id).startsWith(PREFIX));
  jobsLib.writeJobsDoc(ROOT, doc);
  for (const run of runsLib.listAllRunsFull(ROOT)) {
    if (String(/** @type {any} */ (run).jobId).startsWith(PREFIX)) {
      try {
        fs.unlinkSync(path.join(ROOT, runsLib.RUNS_DIR_REL, `${run.id}.json`));
      } catch {
        /* ignore */
      }
    }
  }
}

console.log("test-p2-batch-e2e\n");
cleanup();

// 1) 模板解析 — Code Review 现为 prompt 任务（Demo 定稿）
const tpl = templatesLib.resolveTemplate(ROOT, "tpl-platform-cr");
ok("platform template CR", tpl && tpl.kind === "prompt" && tpl.agentId === "build");

// 2) topic 上下文占位展开
const ctx = topicLib.resolveTopicContext(ROOT, { topicId: TEST_TOPIC, packId: "superpowers" });
ok("topic context", ctx.ok === true);
const expanded = topicLib.expandPromptPlaceholders(
  "Review {{topicDir}} systems {{systemIds}}",
  ctx,
);
ok("placeholder expand", expanded.includes("design-docs") && expanded.includes("mall-admin"));

// 3) prompt job from CR template + run
const snap = templatesLib.templateToJobSnapshot(tpl, {
  id: `${PREFIX}cr`,
  name: "P2 CR",
  topicId: TEST_TOPIC,
});
jobsLib.upsertJob(ROOT, snap);
triggerLib.enqueueTrigger(ROOT, { jobId: snap.id, topicIds: [TEST_TOPIC] });
await schedulerLib.schedulerTick(ROOT, { executeRunner });
const wfRun = runsLib.listRuns(ROOT, { jobId: snap.id }).find(
  (r) => String(/** @type {any} */ (r).status) === "success",
);
ok("prompt CR success", !!wfRun);
const fullRun = wfRun ? runsLib.readRun(ROOT, String(/** @type {any} */ (wfRun).id)) : null;
ok(
  "output has topicId stub",
  !!(fullRun && String(/** @type {any} */ (fullRun).outputText || "").includes(`topicId=${TEST_TOPIC}`)),
);

// 4) 续跑 job + topic_already_enrolled
const contJob = {
  id: `${PREFIX}continue-a`,
  name: "续跑 A",
  kind: "workflow",
  exec: "agent",
  packId: "superpowers",
  topicId: TEST_TOPIC,
  continue: true,
  schedule: "0 5 * * *",
  prompt: "续跑 {{topicProgressPath}}",
  enabled: true,
};
jobsLib.upsertJob(ROOT, contJob);
const dup = jobsLib.upsertJob(ROOT, {
  id: `${PREFIX}continue-b`,
  name: "续跑 B",
  kind: "workflow",
  exec: "agent",
  packId: "superpowers",
  topicId: TEST_TOPIC,
  continue: true,
  schedule: "0 6 * * *",
  prompt: "dup",
  enabled: true,
});
ok("topic_already_enrolled", dup.ok === false && dup.errors?.[0]?.code === "topic_already_enrolled");

// 5) catalog trigger-queue（无持久 job）
const catalogSnap = templatesLib.jobSnapshotFromTemplate(ROOT, "tpl-platform-ut");
ok("UT template snapshot", catalogSnap.ok);
if (catalogSnap.ok) {
  triggerLib.enqueueTrigger(ROOT, {
    jobSnapshot: catalogSnap.snapshot,
    templateId: "tpl-platform-ut",
    topicIds: [TEST_TOPIC],
  });
  await schedulerLib.schedulerTick(ROOT, { executeRunner });
  const catRuns = runsLib.listAllRunsFull(ROOT).filter(
    (r) => String(/** @type {any} */ (r).trigger) === "manual" && String(/** @type {any} */ (r).status) === "success",
  );
  ok("catalog template run", catRuns.length >= 1);
}

// 6) workflow cron 无 topicId → no_match
const noTopicJob = {
  id: `${PREFIX}cron-notopic`,
  name: "cron no topic",
  kind: "workflow",
  exec: "agent",
  packId: "bh-dev-assist",
  schedule: "* * * * *",
  prompt: "x",
  enabled: true,
};
jobsLib.upsertJob(ROOT, noTopicJob);
await schedulerLib.schedulerTick(ROOT, {
  now: new Date("2026-08-12T11:00:00"),
  executeRunner,
});
const noMatch = runsLib.listRuns(ROOT, { jobId: noTopicJob.id }).find(
  (r) => String(/** @type {any} */ (r).status) === "no_match",
);
ok("workflow cron no_match without topicId", !!noMatch);

cleanup();
console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS (P2 workflow)");
process.exit(fail ? 1 : 0);
