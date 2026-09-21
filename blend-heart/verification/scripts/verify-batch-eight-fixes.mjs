import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = "D:\\super-blend-heart\\blend-heart";
const LIB = path.join(ROOT, ".opencode", "lib");
const results = [];
function check(name, cond, detail = "") {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? "  -- " + detail : ""}`);
}

// P3 cron
const cronLib = await import(pathToFileURL(path.join(LIB, "bh-cron-lib.js")).href);
const vok = cronLib.validateCron("*/15 * * * *");
check("P3 cron 5-field valid", vok.ok === true, vok.error || "");
const vbad = cronLib.validateCron("61 * * * *");
check("P3 cron reject out-of-range", vbad.ok === false, vbad.error || "");
const v4 = cronLib.validateCron("0 0 * *");
check("P3 cron reject 4-field", v4.ok === false, v4.error || "");
const v6 = cronLib.validateCron("*/5 * * * * *");
check("P3 cron rejects 6-field seconds", v6.ok === false, v6.error || "");
const vmon = cronLib.validateCron("0 9 * * MON-FRI");
check("P3 cron month/dow names", vmon.ok === true, vmon.error || "");
const vmacro = cronLib.validateCron("@daily");
check("P3 cron macro", vmacro.ok === true, vmacro.error || "");
const runs = cronLib.nextRuns("0 4 * * *", 3, new Date("2026-08-27T00:00:00+08:00"));
check("P3 cron next3", runs.length === 3 && runs[0].getUTCHours() === 20, runs.map((d) => d.toISOString()).join(","));

// P1 skillPaths
const loadLib = await import(pathToFileURL(path.join(LIB, "bh-batch-load-result-lib.js")).href);
const rtLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runtime-load-lib.js")).href);
const custom = "skills/pack/superpowers/requesting-code-review/";
const customAbs = path.join(ROOT, custom);
const lr = loadLib.resolveBatchLoadResult(ROOT, { packId: null, skillPaths: [custom], mode: "guide", agentId: "build" });
const norm = (p) => String(p).replace(/[\\/]+$/, "");
check("P1 skillPath enters paths_abs", (lr._mount?.paths_abs || []).some((p) => norm(p) === norm(customAbs)), JSON.stringify(lr._mount?.paths_abs));
rtLib.writeRuntimeLoad(ROOT, "verify-run-p1", lr);
const eff = rtLib.resolveEffectiveLoadResult(ROOT);
check("P1 runtime-load roundtrip", (eff._mount?.paths_abs || []).some((p) => norm(p) === norm(customAbs)), JSON.stringify(eff._mount?.paths_abs));
rtLib.clearRuntimeLoad(ROOT, "verify-run-p1");
const absOverride = path.join(ROOT, "skills", "hourly", "code-wiki");
const lrAbs = loadLib.resolveBatchLoadResult(ROOT, { packId: null, skillPaths: [absOverride], mode: "guide", agentId: "build" });
check("P1 absolute skillPath enters paths_abs", (lrAbs._mount?.paths_abs || []).some((p) => norm(p) === norm(path.resolve(absOverride))), JSON.stringify(lrAbs._mount?.paths_abs));

// P4 supervisor snapshot
const tplLib = await import(pathToFileURL(path.join(LIB, "bh-batch-templates-lib.js")).href);
const snap = tplLib.templateToJobSnapshot({ id: "t1", name: "t", kind: "prompt", agentId: "build", prompt: "hi", supervisor: { enabled: true } });
check("P4 template supervisor pass-through", snap.supervisor?.enabled === true, JSON.stringify(snap.supervisor));

// P5 retry simulation (real schedulerTick on temp root)
const schedLib = await import(pathToFileURL(path.join(LIB, "bh-batch-scheduler-lib.js")).href);
const jobsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
const runsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bh-verify-"));
try {
  const mk = jobsLib.upsertJob(tmpRoot, { id: "retry-job", name: "retry", kind: "prompt", exec: "agent", schedule: "0 1 * * *", prompt: "hi", maxRetries: 2 });
  check("P5 create retry job", mk.ok === true, JSON.stringify(mk.errors || []));
  const failedRun = runsLib.createRunRecord(tmpRoot, { jobId: "retry-job", jobName: "retry", status: "error", trigger: "cron", attempt: 1 });
  runsLib.patchRun(tmpRoot, failedRun.id, { finishedAt: new Date(Date.now() - 120000).toISOString() });
  const tick = await schedLib.schedulerTick(tmpRoot, {
    openOpencode: async () => ({ ok: true }),
  });
  const retryRuns = runsLib.listRuns(tmpRoot, { limit: 50 }).filter((r) => String(r.trigger) === "retry" && Number(r.attempt) === 2);
  check("P5 retry created (attempt=2)", retryRuns.length >= 1, JSON.stringify(retryRuns.map((r) => ({ id: r.id, attempt: r.attempt, status: r.status }))));
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

// P2 code-level guard (LLM 交互无法无模型模拟，这里校验落盘逻辑)
const opencodeSrc = fs.readFileSync(path.join(ROOT, "tools", "bh-batch-runner", "opencode.mjs"), "utf8");
check("P2 question_blocked fast-fail", opencodeSrc.includes('status: "question_blocked"') && opencodeSrc.includes('error: "question_blocked"'), "opencode.mjs 无监看分支");
const standardsSrc = fs.readFileSync(path.join(ROOT, "control", "batch", "execution-standards.md"), "utf8");
check("P2 no-question prompt guard", standardsSrc.includes("question") && standardsSrc.includes("禁止调用"), "任务执行规范真源");
check("P2 discipline follows system standards", opencodeSrc.includes("RUN_DISCIPLINE_BLOCK"), "批跑运行纪律随系统注入");

const failed = results.filter((r) => !r.ok);
console.log("");
console.log(`SUMMARY ${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.log("FAILED: " + failed.map((f) => f.name).join(", "));
  process.exitCode = 1;
}
