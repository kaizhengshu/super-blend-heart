#!/usr/bin/env node
/**
 * P1 跑批闭环验收（Task 7）— 在 blend-heart 根目录跑，测完清理
 * cd blend-heart && node verification/scripts/test-p1-batch-e2e.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const PREFIX = "p1-e2e-";

process.env.BH_BATCH_STUB = "1";

const jobsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
const runsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
const triggerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-trigger-lib.js")).href);
const schedulerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-scheduler-lib.js")).href);
const deliveryLib = await import(pathToFileURL(path.join(LIB, "bh-batch-delivery-lib.js")).href);
const runnerMod = await import(pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/index.mjs")).href);

let fail = 0;
const ok = (name, cond) => {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail++;
  }
};

/**
 * @param {Record<string, unknown>} run
 * @param {Record<string, unknown>} job
 * @param {unknown} [loadResult]
 */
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
  const tdir = triggerLib.triggerQueueDir(ROOT);
  if (fs.existsSync(tdir)) {
    for (const f of fs.readdirSync(tdir)) {
      if (f.startsWith(PREFIX)) {
        try {
          fs.unlinkSync(path.join(tdir, f));
        } catch {
          /* ignore */
        }
      }
    }
  }
}

console.log("test-p1-batch-e2e\n");
cleanup();

// 1) prompt+agent 立即跑 → success + delivery
const agentJob = {
  id: `${PREFIX}agent`,
  name: "P1 agent",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "P1 smoke prompt",
  agentId: "build",
  enabled: true,
};
jobsLib.upsertJob(ROOT, agentJob);
triggerLib.enqueueTrigger(ROOT, { jobId: agentJob.id, topicIds: [] });
await schedulerLib.schedulerTick(ROOT, { executeRunner });
const savedAgentJob = jobsLib.getJob(ROOT, agentJob.id);
const successRun = runsLib.listRuns(ROOT, { jobId: agentJob.id }).find(
  (r) => String(/** @type {any} */ (r).status) === "success",
);
ok("prompt+agent success run", !!successRun);
const dPath = savedAgentJob ? deliveryLib.deliveryFilePath(ROOT, /** @type {any} */ (savedAgentJob)) : null;
ok("delivery file exists", !!(dPath && fs.existsSync(dPath)));

// 2) cron due 第二次
const cronJob = {
  id: `${PREFIX}cron`,
  name: "P1 cron",
  kind: "prompt",
  exec: "agent",
  schedule: "* * * * *",
  prompt: "cron tick",
  agentId: "build",
  enabled: true,
};
jobsLib.upsertJob(ROOT, cronJob);
await schedulerLib.schedulerTick(ROOT, { now: new Date("2026-08-12T10:00:00"), executeRunner });
await schedulerLib.schedulerTick(ROOT, { now: new Date("2026-08-12T10:01:00"), executeRunner });
const cronRuns = runsLib.listRuns(ROOT, { jobId: cronJob.id }).filter(
  (r) => String(/** @type {any} */ (r).trigger) === "cron",
);
ok("cron tick twice", cronRuns.length >= 2);

// 3) skipped_overlap
runsLib.createRunRecord(ROOT, {
  jobId: agentJob.id,
  status: "running",
  trigger: "manual",
});
triggerLib.enqueueTrigger(ROOT, { jobId: agentJob.id, topicIds: [] });
await schedulerLib.schedulerTick(ROOT, { executeRunner });
const overlap = runsLib.listRuns(ROOT, { jobId: agentJob.id }).find(
  (r) => String(/** @type {any} */ (r).status) === "skipped_overlap",
);
ok("skipped_overlap recorded", !!overlap);

// 4) orphan_failed
const orphanRun = runsLib.createRunRecord(ROOT, {
  jobId: agentJob.id,
  status: "running",
  trigger: "manual",
});
schedulerLib.forceStaleRunningRun(ROOT, String(/** @type {any} */ (orphanRun).id));
await schedulerLib.schedulerTick(ROOT, { executeRunner });
const orphan = runsLib.readRun(ROOT, String(/** @type {any} */ (orphanRun).id));
ok("orphan_failed", String(/** @type {any} */ (orphan)?.status) === "orphan_failed");

// 5) prompt+script
const scriptRel = "verification/scripts/fixtures/p1-e2e-echo.mjs";
const scriptAbs = path.join(ROOT, scriptRel);
fs.mkdirSync(path.dirname(scriptAbs), { recursive: true });
fs.writeFileSync(scriptAbs, 'console.log("SCRIPT_OK");\n', "utf8");
const scriptJob = {
  id: `${PREFIX}script`,
  name: "P1 script",
  kind: "prompt",
  exec: "script",
  scriptPath: scriptRel,
  schedule: "0 0 * * *",
  prompt: "unused",
  enabled: true,
};
jobsLib.upsertJob(ROOT, scriptJob);
triggerLib.enqueueTrigger(ROOT, { jobId: scriptJob.id, topicIds: [] });
await schedulerLib.schedulerTick(ROOT, { executeRunner });
const savedScriptJob = jobsLib.getJob(ROOT, scriptJob.id);
const scriptRun = runsLib.listRuns(ROOT, { jobId: scriptJob.id }).find(
  (r) => String(/** @type {any} */ (r).status) === "success",
);
ok("script run success", !!scriptRun);
const scriptDelivery = savedScriptJob
  ? deliveryLib.deliveryFilePath(ROOT, /** @type {any} */ (savedScriptJob))
  : null;
ok(
  "script stdout in delivery",
  !!(scriptDelivery && fs.existsSync(scriptDelivery) && fs.readFileSync(scriptDelivery, "utf8").includes("SCRIPT_OK")),
);

cleanup();
console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS (P1 Task 7)");
process.exit(fail ? 1 : 0);
