import { periodConflict, resourcesFor } from './bh-period-conflicts.js'
import {claimLocal} from './bh-local-owner.js';
import {canRedispatch} from './bh-retry-policy.js';
/**
 * bh-scheduler 核心逻辑 — tick · due · trigger-queue · orphan_failed
 */
import {cronDebt,cronVersion} from "./bh-cron-backlog.js";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { parsePackYaml } from "./bh-pack-mount-lib.js";
import { listJobs, patchJob } from "./bh-batch-jobs-lib.js";
import {
  countRunningAgentRuns,
  createRunRecord,
  listRuns,
  listAllRunsFull,
  hasRunningForJob,
  hasRunningForTopic,
  hasRunningDifferentPack,
  patchRun,
  readRun,
  recycleOrphanRuns,
  recycleTimedOutRuns,
  applyPendingCancellations,
} from "./bh-batch-runs-lib.js";
import { getJob } from "./bh-batch-jobs-lib.js";
import {
  consumeTrigger, listTriggers, QUEUE_ITEM_PREFIX,
  readTriggerDispatch, writeTriggerDispatch,
} from "./bh-batch-trigger-lib.js";
import { batchLoadResultOk, resolveBatchLoadResult } from "./bh-batch-load-result-lib.js";
import { buildWorkflowBootstrap, batchTopicOwner } from "./bh-batch-topic-lib.js";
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
function createJobRun(blendHeartRoot, job, spec, workflow) {
  return createRunRecord(blendHeartRoot, {
    ...spec,
    resources: resourcesFor(job),
    ...(spec.trigger==="cron" && job.occurrence ? {occurrence:job.occurrence} : {}),
    // Preserve the caller’s durable binding on the very first write.
    // Admission still follows the ordinary scheduler rules above this layer.
    ...(workflow?.bindingKey ? { workflow, trigger: "workflow" } : {}),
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
 * @param {{ triggerId?: string }} [identity]
 */
export function attemptStartRun(blendHeartRoot, job, topicId, trigger, cfg, identity = {}) {
  return startRun(blendHeartRoot, job, topicId, trigger, cfg, identity.triggerId);
}

// Only the in-process workflow adapter uses this entry. Neither the public
// job form, manually supplied topic IDs nor persisted queue snapshots can
// become trusted by adding a "workflow" property.
export function attemptStartWorkflowRun(blendHeartRoot, job, topicId, cfg) {
  const workflow = job.workflow;
  if (!workflow || !/^wf-[a-f0-9]{32}$/.test(workflow.missionId) ||
      !/^[a-f0-9]{64}$/.test(workflow.bindingKey) ||
      String(job.id) !== 'wf-task-' + workflow.bindingKey)
    throw Error('工作流派工身份无效');
  return startRun(blendHeartRoot, job, topicId, "cron", cfg, undefined, workflow);
}

function startRun(blendHeartRoot, job, topicId, trigger, cfg, triggerId, workflow) {
  const createAttemptRun = spec => createJobRun(blendHeartRoot, job, {
    ...spec,
    ...(triggerId && { triggerId }),
  }, workflow);
  const jobId = String(job.id);
  const owned = batchTopicOwner(blendHeartRoot, topicId, job.packId);
  if (owned && (!workflow || workflow.missionId !== owned.workflow?.missionId || workflow.nodeId !== owned.workflow?.nodeId)) {
    const base = { started: false, reason: "workflow_owned", ...owned };
    // An old cron occurrence gets an explicit non-started record. A queued
    // request remains in the queue with its existing identity and reason.
    if (trigger === "cron" && !workflow && job.enabled !== false) {
      const slot = job.occurrence;
      const prior = slot && listRuns(blendHeartRoot, {jobId, limit:Infinity}).find(run =>
        run.topicId === topicId && run.status === "workflow_owned" &&
        run.occurrence?.at === slot.at && run.occurrence?.version === slot.version);
      if (prior) return base;
      const run = createAttemptRun({ jobId, topicId, status: "workflow_owned", trigger, message: owned.message });
      return { ...base, run };
    }
    return base;
  }
  if (job.enabled === false) return { started: false, reason: "disabled" };
  if (workflow && topicId && !owned) return { started:false, reason:"workflow_topic_unverified" };

  if (trigger === "cron") {
    const reason = periodConflict(job, topicId, listRuns(blendHeartRoot, {summaryOnly:true, limit:Infinity}))
    if (reason) return {started:false, reason}
  } else if (hasRunningForJob(blendHeartRoot, jobId, Number(job.maxConcurrent || 1))) {
    if (trigger === "cron") {
      return { started: false, reason: "skipped_overlap" };
    }
    const run = createAttemptRun({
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
    const run = createAttemptRun({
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
      const run = createAttemptRun({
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
    const run = createAttemptRun({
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
      const run = createAttemptRun({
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
      const run = createAttemptRun({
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
      const run = createAttemptRun({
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

  const run = createAttemptRun({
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


// The first saved run links a queue entry to its dispatch. Never repeat a
// dispatch just because consuming the queue file didn't happen before exit.
const unresolvedDispatch = new Set(["running", "queued", "orphan_failed", "timeout"]);
const settledDispatch = new Set([
  "success", "error", "failed", "cancelled", "needs_user", "pending_supervisor",
  "supervisor_rejected", "supervisor_exhausted", "opencode_disconnected",
  "skipped_overlap", "skipped_topic_busy", "skipped_global_busy", "skipped_pack_busy",
  "skipped_opencode", "no_match", "question_blocked",
]);
function queueItemId(file, index) {
  return QUEUE_ITEM_PREFIX + createHash("sha256").update(JSON.stringify([file, index])).digest("hex");
}
function queueDispatchRecords(blendHeartRoot) {
  const linked = new Map();
  for (const run of listAllRunsFull(blendHeartRoot)) {
    if (!run.triggerId?.startsWith?.(QUEUE_ITEM_PREFIX)) continue;
    const existing = linked.get(run.triggerId);
    if (!existing || Number(run.attempt || 1) > Number(existing.attempt || 1)) {
      linked.set(run.triggerId, run);
    } else if (Number(run.attempt || 1) === Number(existing.attempt || 1)) {
      linked.set(run.triggerId, { ...existing, conflictingRunIds: [
        ...(existing.conflictingRunIds || [existing.id]), run.id,
      ] });
    }
  }
  return linked;
}

function matchesQueueBinding(value, triggerId, jobId, topicId) {
  return value?.triggerId === triggerId && value.jobId === jobId && (value.topicId || null) === (topicId || null);
}

function markedQueueRun(blendHeartRoot, marker) {
  const run = readRun(blendHeartRoot, marker.runId);
  return run?.id === marker.runId && matchesQueueBinding(run, marker.triggerId, marker.jobId, marker.topicId)
    ? run : null;
}

// Retry is a new execution, not a reason to bypass the ordinary worker and
// workspace limits. A busy candidate keeps its original retry budget.
function retryReady(blendHeartRoot, run, job, cfg) {
  if (batchTopicOwner(blendHeartRoot, run.topicId ?? job.topicId, job.packId)) return false;
  if (hasRunningForJob(blendHeartRoot, String(job.id), Number(job.maxConcurrent || 1))) return false;
  if (countRunningAgentRuns(blendHeartRoot) >= Number(cfg.globalMaxRunning || 2)) return false;
  const packId = job.packId || run.packId;
  if (packId && hasRunningDifferentPack(blendHeartRoot, String(packId))) return false;
  const active = listRuns(blendHeartRoot, { summaryOnly: true, limit: Infinity });
  return !periodConflict(job, run.topicId ? String(run.topicId) : null, active);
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
    // A linked queue dispatch with uncertain execution cannot be silently
    // released through the automatic retry lane either.
    if (run.triggerId?.startsWith?.(QUEUE_ITEM_PREFIX)) {
      if (unresolvedDispatch.has(run.status)) continue;
      const known = readTriggerDispatch(blendHeartRoot, run.triggerId);
      if (known.state === "unreadable" || (known.state === "stored" && !markedQueueRun(blendHeartRoot, known.marker))) {
        continue;
      }
    }
    const maxRetries = Number(job.maxRetries || 0);
    if (!(maxRetries > 0)) continue;
    const attempt = Number(/** @type {any} */ (run).attempt || 1);
    if (attempt > maxRetries) continue;
    const finishedAtMs = /** @type {any} */ (run).finishedAt
      ? new Date(String(/** @type {any} */ (run).finishedAt)).getTime()
      : 0;
    if (nowMs - finishedAtMs < baseDelayMs * attempt) continue;
    if (!retryReady(blendHeartRoot, run, job, cfg)) continue;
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
    if (!retryReady(blendHeartRoot, run, job, cfg)) continue;
    if (run.triggerId?.startsWith?.(QUEUE_ITEM_PREFIX)) {
      const known = readTriggerDispatch(blendHeartRoot, run.triggerId);
      if (known.state === "absent") writeTriggerDispatch(blendHeartRoot, run);
      else if (known.state === "unreadable" || !markedQueueRun(blendHeartRoot, known.marker)) continue;
    }
    const retry = createJobRun(blendHeartRoot, job, {
      jobId: String(job.id),
      jobName: job.name ? String(job.name) : null,
      topicId: /** @type {any} */ (run).topicId || null,
      status: "running",
      trigger: "retry",
      triggerId:run.triggerId||run.id,
      occurrence:run.occurrence,
      timeoutMs: job.timeoutMs != null ? Number(job.timeoutMs) : null,
      model: job.model ? String(job.model) : null,
      packId: (job.packId || run.packId) ? String(job.packId || run.packId) : null,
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

  const triggerBlocks = [];
  const triggers = listTriggers(blendHeartRoot);
  const linked = triggers.length ? queueDispatchRecords(blendHeartRoot) : new Map();
  for (const trig of triggers) {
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
    for (const [index, topicId] of topicIds.entries()) {
      assertCurrent()
      const triggerId = queueItemId(trig.file, index);
      const block = (reason, details = {}) => {
        triggerBlocks.push({ file: trig.file, jobId, topicId, triggerId, ...details, reason });
        consumed = false;
      };
      const known = readTriggerDispatch(blendHeartRoot, triggerId);
      if (known.state === "unreadable") {
        block("dispatch_marker_unreadable");
        break;
      }
      let previous = linked.get(triggerId);
      if (known.state === "stored") {
        const { marker } = known;
        if (!matchesQueueBinding(marker, triggerId, jobId, topicId)) {
          block("dispatch_binding_mismatch", { runId: marker.runId });
          break;
        }
        const anchored = markedQueueRun(blendHeartRoot, marker);
        if (!anchored) {
          block("dispatch_run_unavailable", { runId: marker.runId });
          break;
        }
        previous ||= anchored;
      }
      if (previous) {
        const matches = matchesQueueBinding(previous, triggerId, jobId, topicId);
        const details = { runId: previous.id, status: previous.status };
        if (previous.conflictingRunIds) {
          block("duplicate_dispatch_binding", { ...details, conflictingRunIds: previous.conflictingRunIds });
          break;
        }
        if (!matches) {
          block("dispatch_binding_mismatch", details);
          break;
        }
        // An intact run may have been saved just before the process stopped
        // publishing its marker, or originate from the prior scheduler.
        if (known.state === "absent") writeTriggerDispatch(blendHeartRoot, previous);
        if (settledDispatch.has(previous.status)) continue;
        block("dispatch_unconfirmed", details);
        break;
      }
      const attempt = attemptStartRun(
        blendHeartRoot,
        { ...job, id: jobId },
        topicId,
        String(trig.trigger || "manual"),
        cfg,
        { triggerId },
      );
      if (attempt.reason === "workflow_owned") {
        block("workflow_owned", { workflow: attempt.workflow, message: attempt.message });
        continue;
      }
      if (attempt.reason === "global_busy_queue") {
        consumed = false;
        break;
      }
      if (attempt.run) {
        assertCurrent();
        writeTriggerDispatch(blendHeartRoot, attempt.run);
        linked.set(triggerId, attempt.run);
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

  return { orphans, timedOut, cancelled, startedRuns, skippedRuns, retried, cfg, autoOpened, triggerBlocks };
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
