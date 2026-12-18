import { periodConflict, resourcesFor } from './bh-period-conflicts.js'
import {claimLocal} from './bh-local-owner.js';
import {canRedispatch} from './bh-retry-policy.js';
/**
 * bh-scheduler 核心逻辑 — tick · due · trigger-queue · orphan_failed
 */
import {cronDebt,cronVersion} from "./bh-cron-backlog.js";
import fs from "node:fs";
import path from "node:path";
import { parsePackYaml } from "./bh-pack-mount-lib.js";
import { listJobs, patchJob } from "./bh-batch-jobs-lib.js";
import {
  countRunningAgentRuns,
  createRunRecord,
  listRuns,
  hasRunningForJob,
  hasRunningForTopic,
  hasRunningDifferentPack,
  patchRun,
  recycleOrphanRuns,
  recycleTimedOutRuns,
  applyPendingCancellations,
} from "./bh-batch-runs-lib.js";
import { getJob } from "./bh-batch-jobs-lib.js";
import { consumeTrigger, listTriggers } from "./bh-batch-trigger-lib.js";
import { batchLoadResultOk, resolveBatchLoadResult } from "./bh-batch-load-result-lib.js";
import { buildWorkflowBootstrap } from "./bh-batch-topic-lib.js";
import { checkBatchRunnerGate, openOpencodeForRun } from "./bh-batch-runner-config-lib.js";
import { cronMatches as libCronMatches } from "./bh-cron-lib.js";

export const SCHEDULER_YAML_REL = "control/batch/scheduler.yaml";
export const SCHEDULER_STATE_REL = "control/batch/scheduler-state.json";

/**
 * @param {string} blendHeartRoot
 */
export function schedulerYamlPath(blendHeartRoot) {
  return path.join(blendHeartRoot, SCHEDULER_YAML_REL);
}

/**
 * @param {string} blendHeartRoot
 */
export function readSchedulerConfig(blendHeartRoot) {
  const abs = schedulerYamlPath(blendHeartRoot);
  const defaults = {
    scheduler_version: 1,
    tickIntervalMs: 60000,
    globalMaxRunning: 2,
    heartbeatIntervalMs: 30000,
    heartbeatStaleMs: 120000,
    onGlobalBusy: "queue",
  };
  if (!fs.existsSync(abs)) return defaults;
  try {
    const doc = parsePackYaml(fs.readFileSync(abs, "utf8"));
    return { ...defaults, ...(doc || {}) };
  } catch {
    return defaults;
  }
}

/**
 * @param {string} blendHeartRoot
 */
function readSchedulerState(blendHeartRoot) {
  const abs = path.join(blendHeartRoot, SCHEDULER_STATE_REL);
  if (!fs.existsSync(abs)) return { lastCronMinute: {} };
  try {
    return JSON.parse(fs.readFileSync(abs, "utf8"));
  } catch {
    return { lastCronMinute: {} };
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} state
 */
function writeSchedulerState(blendHeartRoot, state) {
  const abs = path.join(blendHeartRoot, SCHEDULER_STATE_REL);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = abs + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, abs);
}

/**
 * @param {string} field
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function fieldMatches(field, value, min, max) {
  const f = field.trim();
  if (f === "*") return true;
  if (f.startsWith("*/")) {
    const step = Number(f.slice(2));
    return step > 0 && value % step === 0;
  }
  const parts = f.split(",").map((p) => p.trim());
  for (const p of parts) {
    if (p.includes("-")) {
      const [a, b] = p.split("-").map(Number);
      if (value >= a && value <= b) return true;
    } else if (Number(p) === value) {
      return true;
    }
  }
  return false;
}

/**
 * @param {string} schedule cron 5-field (minute hour dom month dow)
 * @param {Date} date
 */
export function cronMatches(schedule, date) {
  return libCronMatches(schedule, date);
}

/**
 * @param {string} blendHeartRoot
 * @param {string} jobId
 * @param {Date} date
 */
function markCronFired(blendHeartRoot, jobId, date, pending) {
  const state = readSchedulerState(blendHeartRoot);
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}-${date.getHours()}:${date.getMinutes()}`;
  const lastCronMinute = /** @type {Record<string, string>} */ (state.lastCronMinute || {});
  lastCronMinute[jobId] = key;
  const backlog = {...state.backlog};
  if (pending) backlog[jobId] = pending;
  else delete backlog[jobId];
  writeSchedulerState(blendHeartRoot, { ...state, lastCronMinute, backlog });
}

/**
 * @param {string} blendHeartRoot
 * @param {string} jobId
 * @param {Date} date
 */
function cronAlreadyFired(blendHeartRoot, jobId, date) {
  const state = readSchedulerState(blendHeartRoot);
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}-${date.getHours()}:${date.getMinutes()}`;
  const lastCronMinute = /** @type {Record<string, string>} */ (state.lastCronMinute || {});
  return lastCronMinute[jobId] === key;
}

/**
 * 创建任务跑次时统一透传可追溯元数据；通知接受创建的一次性任务也会走这里。
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {Record<string, unknown>} spec
 */
function createJobRun(blendHeartRoot, job, spec) {
  return createRunRecord(blendHeartRoot, {
    ...spec,
    resources: resourcesFor(job),
    ...(spec.trigger==="cron" && job.occurrence ? {occurrence:job.occurrence} : {}),
    // Preserve the caller’s durable binding on the very first write.
    // Admission still follows the ordinary scheduler rules above this layer.
    ...(job.workflow?.bindingKey ? { workflow: job.workflow, trigger: "workflow" } : {}),
    kind: spec.kind ?? String(job.kind || "prompt"),
    type: spec.type ?? String(job.type || "other"),
    sourceTemplateId: spec.sourceTemplateId ?? (job.sourceTemplateId ? String(job.sourceTemplateId) : null),
    sourceMessageId: spec.sourceMessageId ?? (job.sourceMessageId ? String(job.sourceMessageId) : null),
  });
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {string|null|undefined} topicId
 * @param {string} trigger
 * @param {ReturnType<typeof readSchedulerConfig>} cfg
 */
export function attemptStartRun(blendHeartRoot, job, topicId, trigger, cfg) {
  const jobId = String(job.id);
  if (job.enabled === false) {
    return { started: false, reason: "disabled" };
  }

  if (trigger === "cron") {
    const reason = periodConflict(job, topicId, listRuns(blendHeartRoot, {summaryOnly:true, limit:Infinity}))
    if (reason) return {started:false, reason}
  } else if (hasRunningForJob(blendHeartRoot, jobId, Number(job.maxConcurrent || 1))) {
    if (trigger === "cron") {
      return { started: false, reason: "skipped_overlap" };
    }
    const run = createJobRun(blendHeartRoot, job, {
      jobId,
      topicId: topicId || null,
      status: "skipped_overlap",
      trigger,
      message: "同 job 已有 running 跑次",
    });
    return { started: false, reason: "skipped_overlap", run };
  }

  const topic = topicId ? String(topicId) : null;
  if (topic && hasRunningForTopic(blendHeartRoot, topic)) {
    if (trigger === "cron") {
      return { started: false, reason: "skipped_topic_busy" };
    }
    const run = createJobRun(blendHeartRoot, job, {
      jobId,
      topicId: topic,
      status: "skipped_topic_busy",
      trigger,
      message: "同 topic 已有 running 跑次",
    });
    return { started: false, reason: "skipped_topic_busy", run };
  }

  if (countRunningAgentRuns(blendHeartRoot) >= Number(cfg.globalMaxRunning || 2)) {
    if (cfg.onGlobalBusy === "skip") {
      if (trigger === "cron") {
        return { started: false, reason: "skipped_global_busy" };
      }
      const run = createJobRun(blendHeartRoot, job, {
        jobId,
        topicId: topic,
        status: "skipped_global_busy",
        trigger,
        message: "全局 running 已满",
      });
      return { started: false, reason: "skipped_global_busy", run };
    }
    return { started: false, reason: "global_busy_queue" };
  }

  const startPackId = job.packId ? String(job.packId) : null;
  if (startPackId && hasRunningDifferentPack(blendHeartRoot, startPackId)) {
    if (trigger === "cron") {
      return { started: false, reason: "skipped_pack_busy" };
    }
    const run = createJobRun(blendHeartRoot, job, {
      jobId,
      topicId: topic,
      status: "skipped_pack_busy",
      trigger,
      packId: startPackId,
      message: "同托管 OpenCode 已有不同 packId 在跑，已排队/跳过",
    });
    return { started: false, reason: "skipped_pack_busy", run };
  }

  const kind = String(job.kind || "prompt");

  if (kind === "workflow" && trigger === "cron") {
    const cronTopic = job.topicId ? String(job.topicId) : topic ? String(topic) : null;
    if (!cronTopic) {
      const run = createJobRun(blendHeartRoot, job, {
        jobId,
        topicId: null,
        status: "no_match",
        trigger,
        message: "workflow cron 须绑定单题 topicId",
      });
      return { started: false, reason: "no_match", run };
    }
  }

  const packId = job.packId ? String(job.packId) : null;
  const skillPaths = Array.isArray(job.skillPaths) ? job.skillPaths.map(String) : [];
  let loadResult = null;
  let effectivePackId = packId;
  if (kind === "workflow" && topic) {
    const bootstrap = buildWorkflowBootstrap(blendHeartRoot, job, topic);
    if (!bootstrap.topicContext) {
      const run = createJobRun(blendHeartRoot, job, {
        jobId,
        topicId: topic,
        status: "error",
        trigger,
        message: `研发Id 不存在：${topic}`,
      });
      return { started: false, reason: "topic_not_found", run };
    }
    effectivePackId = bootstrap.packId ? String(bootstrap.packId) : packId;
  }
  const exec = kind === "script" ? "script" : String(job.exec || "agent");
  if (kind === "workflow" || exec === "agent") {
    loadResult = resolveBatchLoadResult(blendHeartRoot, {
      packId: kind === "workflow" ? effectivePackId : null,
      skillPaths,
      mode: kind === "workflow" ? "pack" : "guide",
      agentId: kind === "workflow" ? undefined : String(job.agentId || "build"),
    });
    if (!batchLoadResultOk(loadResult)) {
      const run = createJobRun(blendHeartRoot, job, {
        jobId,
        topicId: topic,
        status: "error",
        trigger,
        loadErrors: loadResult.errors,
        message: "LoadResult errors",
      });
      return { started: false, reason: "load_error", run, loadResult };
    }
  }

  const run = createJobRun(blendHeartRoot, job, {
    jobId,
    jobName: job?.name || null,
    topicId: topic,
    status: "running",
    trigger,
    timeoutMs: job.timeoutMs != null ? Number(job.timeoutMs) : null,
    model: job.model ? String(job.model) : null,
    packId: effectivePackId || packId,
  });
  return { started: true, run, loadResult };
}


/**
 * 只读收集本轮可按退避重试的失败跑次（无副作用；供自动开链接判定与重试执行共用）。
 * @param {string} blendHeartRoot
 * @param {Record<string, any>} cfg
 * @param {Map<string, Record<string, unknown>>} jobsById
 * @param {number} nowMs
 * @returns {Array<{ run: Record<string, any>, job: Record<string, unknown> }>}
 */
function collectRetryCandidates(blendHeartRoot, cfg, jobsById, nowMs) {
  /** @type {Array<{ run: Record<string, any>, job: Record<string, unknown> }>} */
  const candidates = [];
  const runs = listRuns(blendHeartRoot, { limit: 500 });
  const baseDelayMs = Number(cfg.retryBaseDelayMs || 60000);
  for (const run of runs) {
    const job = jobsById.get(String(/** @type {any} */ (run).jobId || ""));
    if (!canRedispatch(run,job) || (run.occurrence && run.occurrence.version!==cronVersion(job))) continue;
    const maxRetries = Number(job.maxRetries || 0);
    if (!(maxRetries > 0)) continue;
    const attempt = Number(/** @type {any} */ (run).attempt || 1);
    if (attempt > maxRetries) continue;
    if (hasRunningForJob(blendHeartRoot, String(job.id), Number(job.maxConcurrent || 1))) continue;
    const finishedAtMs = /** @type {any} */ (run).finishedAt
      ? new Date(String(/** @type {any} */ (run).finishedAt)).getTime()
      : 0;
    if (nowMs - finishedAtMs < baseDelayMs * attempt) continue;
    candidates.push({ run, job });
  }
  return candidates;
}

/**
 * 按 job.maxRetries 对失败跑次做退避重跑（attempt 从 1 起，maxRetries 为重试次数预算）。
 * @param {string} blendHeartRoot
 * @param {Record<string, any>} cfg
 * @param {Map<string, Record<string, unknown>>} jobsById
 * @param {number} nowMs
 */
function maybeRetryFailedRuns(blendHeartRoot, cfg, jobsById, nowMs) {
  /** @type {Array<{ run: Record<string, any>, job: Record<string, unknown> }>} */
  const retries = [];
  for (const { run, job } of collectRetryCandidates(blendHeartRoot, cfg, jobsById, nowMs)) {
    const attempt = Number(/** @type {any} */ (run).attempt || 1);
    if(hasRunningForJob(blendHeartRoot,String(job.id),Number(job.maxConcurrent||1)))continue;
    const retry = createJobRun(blendHeartRoot, job, {
      jobId: String(job.id),
      jobName: job.name ? String(job.name) : null,
      topicId: /** @type {any} */ (run).topicId || null,
      status: "running",
      trigger: "retry",
      triggerId:run.triggerId||run.id,
      occurrence:run.occurrence,
      attempt: attempt + 1,
      message: `retry attempt ${attempt + 1}（上次 ${String(/** @type {any} */ (run).status)}）`,
    });
    patchRun(blendHeartRoot, String(/** @type {any} */ (run).id), { retried: "true" }, { skipIndex: true });
    retries.push({ run: retry, job });
  }
  return retries;
}

/**
 * 一轮调度：回收 → 到点判定 → opencode 闸门（到点有活且未连时自动开链接）→ trigger/cron/重试。
 * @param {string} blendHeartRoot
 * @param {{ now?: Date, executeRunner?: (run: Record<string, unknown>, job: Record<string, unknown>, loadResult?: unknown) => Promise<void>, openOpencode?: (root: string) => Promise<{ ok: boolean, error?: string }> }} [opts]
 *   openOpencode：到点自动开链接实现（默认 openOpencodeForRun，等价顶栏「开启链接」；验收注入假实现）。
 */
export async function schedulerTick(blendHeartRoot, opts = {}) {
  const release=claimLocal(path.join(blendHeartRoot,'control/batch/.scheduler-owner'));
  if(!release)return {startedRuns:[],skippedRuns:[],retried:[],orphans:[],timedOut:[],cancelled:[],schedulerBusy:true};
  try{return await runTick(blendHeartRoot,opts,release.assertCurrent)}finally{release()}
}

async function runTick(blendHeartRoot,opts,assertCurrent) {
  const now = opts.now || new Date();
  const cfg = readSchedulerConfig(blendHeartRoot);
  /** @type {Record<string, unknown>[]} */
  const startedRuns = [];
  /** @type {Record<string, unknown>[]} */
  const skippedRuns = [];
  const timedOut = recycleTimedOutRuns(blendHeartRoot, (id) => getJob(blendHeartRoot, id));
  const cancelled = applyPendingCancellations(blendHeartRoot);
  const orphans = recycleOrphanRuns(blendHeartRoot, Number(cfg.heartbeatStaleMs || 120000));

  const jobs = listJobs(blendHeartRoot).map((j) => /** @type {Record<string, unknown>} */ (j));
  const jobById = new Map(jobs.map((j) => [String(j.id), j]));

  /** 到点/可执行工作是否真实存在（trigger-queue · cron due · 重试候选）——无活则不值得开链接也不应误报阻塞 */
  const backlog = readSchedulerState(blendHeartRoot).backlog || {};
  const dueWork = job => cronDebt(job, backlog[job.id],
    cronMatches(String(job.schedule), now) && !cronAlreadyFired(blendHeartRoot, String(job.id), now),now);
  const detectDueWork = () =>
    listTriggers(blendHeartRoot).length > 0 ||
    jobs.some(
      (j) =>
      j.enabled !== false &&
        !(j.runOnce === true && j.completedAt) &&
        (!j.runAt || Date.parse(String(j.runAt)) <= now.getTime()) &&
        String(j.schedule || "") !== "" &&
        dueWork(j).ready,
    ) ||
    collectRetryCandidates(blendHeartRoot, cfg, jobById, now.getTime()).length > 0;

  let gate = await checkBatchRunnerGate(blendHeartRoot);
  /** 到点有活且 opencode 未连（含用户手动关闭）→ 自动触发「开启链接」（无人值守全局策略） */
  let autoOpened = false;
  if (!gate.allowed) {
    if (!detectDueWork()) {
      // 无到点/可执行工作：不开链接、不误报阻塞（尊重空闲关闭；回收等已处理）
      return { orphans, timedOut, cancelled, startedRuns, skippedRuns, cfg, autoOpened: false };
    }
    const opener = opts.openOpencode || openOpencodeForRun;
    const opened = await opener(blendHeartRoot).catch((e) => ({
      ok: false,
      error: String(e?.message || e),
    }));
    autoOpened = opened.ok === true;
    if (autoOpened) {
      gate = { allowed: true, stub: false, opencode: null, reason: null, message: null, autoOpened: true };
    } else {
      return {
        orphans,
        timedOut,
        cancelled,
        startedRuns,
        skippedRuns,
        cfg,
        opencodeBlocked: true,
        opencodeMessage: `OpenCode 不可用且自动开启链接失败（${opened.error || gate.message}），跑批已暂停`,
        autoOpened: false,
      };
    }
  }

  for (const trig of listTriggers(blendHeartRoot)) {
    const job =
      (trig.jobId ? jobById.get(String(trig.jobId)) : null) ||
      (trig.jobSnapshot ? /** @type {Record<string, unknown>} */ (trig.jobSnapshot) : null);
    if (!job) {
      consumeTrigger(blendHeartRoot, trig.file);
      continue;
    }
    const jobId = String(job.id || trig.jobId || "catalog");
    const topicIds = Array.isArray(trig.topicIds) && trig.topicIds.length
      ? trig.topicIds.map(String)
      : [job.topicId ? String(job.topicId) : null];
    let consumed = true;
    for (const topicId of topicIds) {
      assertCurrent()
      const attempt = attemptStartRun(
        blendHeartRoot,
        { ...job, id: jobId },
        topicId,
        String(trig.trigger || "manual"),
        cfg,
      );
      if (attempt.reason === "global_busy_queue") {
        consumed = false;
        break;
      }
      if (attempt.run) {
        if (attempt.started) startedRuns.push(attempt.run);
        else skippedRuns.push(attempt.run);
      }
      if (attempt.started && attempt.run && opts.executeRunner) {
        assertCurrent()
        await opts.executeRunner(
          /** @type {Record<string, unknown>} */ (attempt.run),
          job,
          attempt.loadResult,
        );
      }
    }
    if (consumed) consumeTrigger(blendHeartRoot, trig.file);
  }

  for (const current of jobs) {
    let job=current;
    if (job.enabled === false) continue;
    if (job.runOnce === true && job.completedAt) continue;
    if (job.runAt && Date.parse(String(job.runAt)) > now.getTime()) continue;
    const schedule = String(job.schedule || "");
    if (!schedule) continue;
    const debt = dueWork(job);
    if (!debt.ready) continue;
    job=debt.request;
    const topicId = job.topicId ? String(job.topicId) : null;
    assertCurrent()
    const attempt = attemptStartRun(blendHeartRoot, job, topicId, "cron", cfg);
    markCronFired(blendHeartRoot, String(job.id), now, debt.after(attempt));
    if (attempt.run) {
      if (attempt.started) startedRuns.push(attempt.run);
      else skippedRuns.push(attempt.run);
    }
    if (attempt.started && !job.historical && job.runOnce === true) {
      patchJob(blendHeartRoot, String(job.id), (j) => ({ ...j, completedAt: new Date().toISOString(), enabled: false }));
    }
    if (attempt.started && attempt.run && opts.executeRunner) {
      assertCurrent()
      await opts.executeRunner(
        /** @type {Record<string, unknown>} */ (attempt.run),
        job,
        attempt.loadResult,
      );
    }
  }

  assertCurrent()
  const retried = maybeRetryFailedRuns(blendHeartRoot, cfg, jobById, now.getTime());
  for (const { run, job } of retried) {
    startedRuns.push(run);
    if (opts.executeRunner) {
      assertCurrent()
      await opts.executeRunner(run, job, undefined);
    }
  }

  return { orphans, timedOut, cancelled, startedRuns, skippedRuns, retried, cfg, autoOpened };
}

/**
 * 测试辅助：将 run 标记为 stale running（无心跳）
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function forceStaleRunningRun(blendHeartRoot, runId) {
  const stale = new Date(Date.now() - 300000).toISOString();
  return patchRun(blendHeartRoot, runId, {
    status: "running",
    lastHeartbeatAt: stale,
    startedAt: stale,
  });
}
