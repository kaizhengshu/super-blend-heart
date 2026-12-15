#!/usr/bin/env node
/**
 * P3 加固验收 — webhook · cancel · timeout · maxConcurrent
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const PREFIX = "p3-e2e-";

process.env.BH_BATCH_STUB = "1";

const jobsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
const runsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
const deliveryLib = await import(pathToFileURL(path.join(LIB, "bh-batch-delivery-lib.js")).href);
const schedulerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-scheduler-lib.js")).href);

let fail = 0;
const ok = (name, cond) => {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail++;
  }
};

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

console.log("test-p3-batch-e2e\n");
cleanup();

// 1) webhook delivery
/** @type {unknown[]} */
const webhookHits = [];
const server = http.createServer((req, res) => {
  if (req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      try {
        webhookHits.push(JSON.parse(body));
      } catch {
        webhookHits.push(body);
      }
      res.writeHead(200);
      res.end("ok");
    });
    return;
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
const webhookUrl = `http://127.0.0.1:${port}/hook`;

const whJob = {
  id: `${PREFIX}webhook`,
  name: "webhook test",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "ping",
  agentId: "build",
  enabled: true,
  delivery: { type: "webhook", webhook: { url: webhookUrl, headers: {} } },
};
jobsLib.upsertJob(ROOT, whJob);
const whResult = await deliveryLib.deliverRunResult(ROOT, jobsLib.getJob(ROOT, whJob.id), {
  runId: "run-test-webhook",
  jobId: whJob.id,
  status: "success",
  outputText: "hello webhook",
});
ok("webhook delivery ok", whResult.ok && webhookHits.length === 1);
ok("webhook payload schema", webhookHits[0]?.deliveryVersion === 1);
server.close();

// 2) timeout recycle
const timeoutJob = {
  id: `${PREFIX}timeout`,
  name: "timeout",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "x",
  agentId: "build",
  enabled: true,
  timeoutMs: 100,
};
jobsLib.upsertJob(ROOT, timeoutJob);
const staleRun = runsLib.createRunRecord(ROOT, {
  jobId: timeoutJob.id,
  status: "running",
  trigger: "manual",
  timeoutMs: 100,
});
runsLib.patchRun(ROOT, String(/** @type {any} */ (staleRun).id), {
  startedAt: new Date(Date.now() - 5000).toISOString(),
  lastHeartbeatAt: new Date(Date.now() - 5000).toISOString(),
});
const timedOut = runsLib.recycleTimedOutRuns(ROOT, (id) => jobsLib.getJob(ROOT, id));
ok("timeout recycle", timedOut.length >= 1);

// 3) cancel request
const cancelRun = runsLib.createRunRecord(ROOT, {
  jobId: `${PREFIX}cancel`,
  status: "running",
  trigger: "manual",
});
runsLib.requestRunCancel(ROOT, String(/** @type {any} */ (cancelRun).id));
runsLib.patchRun(ROOT, String(/** @type {any} */ (cancelRun).id), {
  lastHeartbeatAt: new Date(Date.now() - 60000).toISOString(),
  cancelRequestedAt: new Date(Date.now() - 60000).toISOString(),
});
const cancelled = runsLib.applyPendingCancellations(ROOT, 1000);
ok("cancel applied", cancelled.length >= 1);

// 4) maxConcurrent > 1
const mcJob = {
  id: `${PREFIX}mc`,
  name: "max concurrent",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "x",
  agentId: "build",
  enabled: true,
  maxConcurrent: 2,
};
jobsLib.upsertJob(ROOT, mcJob);
runsLib.createRunRecord(ROOT, { jobId: mcJob.id, status: "running", trigger: "manual" });
runsLib.createRunRecord(ROOT, { jobId: mcJob.id, status: "running", trigger: "manual" });
const cfg = schedulerLib.readSchedulerConfig(ROOT);
const blocked = schedulerLib.attemptStartRun(
  ROOT,
  mcJob,
  null,
  "manual",
  cfg,
);
ok("maxConcurrent blocks 3rd", blocked.reason === "skipped_overlap");

// 5) run 单删 / 批量删除
const delRun1 = runsLib.createRunRecord(ROOT, {
  jobId: `${PREFIX}del`,
  status: "success",
  trigger: "manual",
});
const delRun2 = runsLib.createRunRecord(ROOT, {
  jobId: `${PREFIX}del`,
  status: "failed",
  trigger: "manual",
});
const delOut = runsLib.deleteRuns(ROOT, [delRun1.id, delRun2.id, "no-such-run"]);
ok(
  "deleteRuns batch removes 2, reports not_found",
  delOut.removed === 2 && delOut.results?.[2]?.code === "not_found",
);
ok(
  "run json and log dir removed",
  !fs.existsSync(path.join(ROOT, runsLib.RUNS_DIR_REL, `${delRun1.id}.json`)) &&
    !fs.existsSync(path.join(ROOT, runsLib.RUNS_DIR_REL, delRun1.id)),
);
const idxAfterDelete = runsLib.readRunsIndex(ROOT);
ok(
  "runs index updated after delete",
  !idxAfterDelete.runs.some((r) => r.id === delRun1.id || r.id === delRun2.id),
);
const missingSingle = runsLib.deleteRun(ROOT, "no-such-run");
ok("deleteRun not_found", missingSingle.ok === false && missingSingle.code === "not_found");

cleanup();
console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS (P3)");
process.exit(fail ? 1 : 0);
