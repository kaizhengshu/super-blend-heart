/**
 * bh-scheduler 核心逻辑 — tick · due · trigger-queue · orphan_failed
 */
import fs from "node:fs";
import path from "node:path";
import { parsePackYaml } from "./bh-pack-mount-lib.js";
import { listJobs } from "./bh-batch-jobs-lib.js";
import {
  countRunningRuns,
  createRunRecord,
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
import { checkBatchRunnerGate } from "./bh-batch-runner-config-lib.js";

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
  fs.writeFileSync(abs, JSON.stringify(state, null, 2) + "\n", "utf8");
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
  const parts = String(schedule || "").trim().split(/\s+/);
  if (parts.length !== 5) return false;
  const [minF, hourF, domF, monF, dowF] = parts;
  const minute = date.getMinutes();
  const hour = date.getHours();
  const dom = date.getDate();
  const month = date.getMonth() + 1;
  const dow = date.getDay();
  return (
    fieldMatches(minF, minute, 0, 59) &&
    fieldMatches(hourF, hour, 0, 23) &&
    fieldMatches(domF, dom, 1, 31) &&
    fieldMatches(monF, month, 1, 12) &&
    fieldMatches(dowF, dow, 0, 6)
  );
}

/**
 * @param {string} blendHeartRoot
 * @param {string} jobId
 * @param {Date} date
 */
function markCronFired(blendHeartRoot, jobId, date) {
  const state = readSchedulerState(blendHeartRoot);
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}-${date.getHours()}:${date.getMinutes()}`;
  const lastCronMinute = /** @type {Record<string, string>} */ (state.lastCronMinute || {});
  lastCronMinute[jobId] = key;
  writeSchedulerState(blendHeartRoot, { ...state, lastCronMinute });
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

  if (hasRunningForJob(blendHeartRoot, jobId, Number(job.maxConcurrent || 1))) {
    if (trigger === "cron") {
      return { started: false, reason: "skipped_overlap" };
    }
    const run = createRunRecord(blendHeartRoot, {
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
    const run = createRunRecord(blendHeartRoot, {
      jobId,
      topicId: topic,
      status: "skipped_topic_busy",
      trigger,
      message: "同 topic 已有 running 跑次",
    });
    return { started: false, reason: "skipped_topic_busy", run };
  }

  if (countRunningRuns(blendHeartRoot) >= Number(cfg.globalMaxRunning || 2)) {
    if (cfg.onGlobalBusy === "skip") {
      if (trigger === "cron") {
        return { started: false, reason: "skipped_global_busy" };
      }
      const run = createRunRecord(blendHeartRoot, {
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
    const run = createRunRecord(blendHeartRoot, {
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
      const run = createRunRecord(blendHeartRoot, {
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
      const run = createRunRecord(blendHeartRoot, {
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
  if (kind === "workflow" || String(job.exec) === "agent") {
    loadResult = resolveBatchLoadResult(blendHeartRoot, {
      packId: kind === "workflow" ? effectivePackId : null,
      skillPaths: kind === "prompt" ? skillPaths : [],
      mode: kind === "workflow" ? "pack" : "guide",
      agentId: kind === "workflow" ? undefined : String(job.agentId || "build"),
    });
    if (!batchLoadResultOk(loadResult)) {
      const run = createRunRecord(blendHeartRoot, {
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

  const run = createRunRecord(blendHeartRoot, {
    jobId,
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
 * @param {string} blendHeartRoot
 * @param {{ now?: Date, executeRunner?: (run: Record<string, unknown>, job: Record<string, unknown>, loadResult?: unknown) => Promise<void> }} [opts]
 */
export async function schedulerTick(blendHeartRoot, opts = {}) {
  const now = opts.now || new Date();
  const cfg = readSchedulerConfig(blendHeartRoot);
  /** @type {Record<string, unknown>[]} */
  const startedRuns = [];
  /** @type {Record<string, unknown>[]} */
  const skippedRuns = [];
  const timedOut = recycleTimedOutRuns(blendHeartRoot, (id) => getJob(blendHeartRoot, id));
  const cancelled = applyPendingCancellations(blendHeartRoot);
  const orphans = recycleOrphanRuns(blendHeartRoot, Number(cfg.heartbeatStaleMs || 120000));

  const gate = await checkBatchRunnerGate(blendHeartRoot);
  if (!gate.allowed) {
    return {
      orphans,
      timedOut,
      cancelled,
      startedRuns,
      skippedRuns,
      cfg,
      opencodeBlocked: true,
      opencodeMessage: gate.message,
    };
  }

  const jobs = listJobs(blendHeartRoot).map((j) => /** @type {Record<string, unknown>} */ (j));
  const jobById = new Map(jobs.map((j) => [String(j.id), j]));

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
        await opts.executeRunner(
          /** @type {Record<string, unknown>} */ (attempt.run),
          job,
          attempt.loadResult,
        );
      }
    }
    if (consumed) consumeTrigger(blendHeartRoot, trig.file);
  }

  for (const job of jobs) {
    if (job.enabled === false) continue;
    const schedule = String(job.schedule || "");
    if (!schedule || !cronMatches(schedule, now)) continue;
    if (cronAlreadyFired(blendHeartRoot, String(job.id), now)) continue;
    const topicId = job.topicId ? String(job.topicId) : null;
    const attempt = attemptStartRun(blendHeartRoot, job, topicId, "cron", cfg);
    markCronFired(blendHeartRoot, String(job.id), now);
    if (attempt.run) {
      if (attempt.started) startedRuns.push(attempt.run);
      else skippedRuns.push(attempt.run);
    }
    if (attempt.started && attempt.run && opts.executeRunner) {
      await opts.executeRunner(
        /** @type {Record<string, unknown>} */ (attempt.run),
        job,
        attempt.loadResult,
      );
    }
  }

  return { orphans, timedOut, cancelled, startedRuns, skippedRuns, cfg };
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
