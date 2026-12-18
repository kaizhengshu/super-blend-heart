/**
 * control/batch/runs/ SSOT — 跑次读写与闸门辅助
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { enqueueTrigger } from "./bh-batch-trigger-lib.js";
import { nowBeijingTime } from "./bh-beijing-time-lib.js";

export const RUNS_DIR_REL = "control/batch/runs";
export const RUNS_INDEX_REL = "control/batch/runs-index.json";

/**
 * @param {string} blendHeartRoot
 */
function runsDir(blendHeartRoot) {
  return path.join(blendHeartRoot, RUNS_DIR_REL);
}

/**
 * @param {string} blendHeartRoot
 */
function indexPath(blendHeartRoot) {
  return path.join(blendHeartRoot, RUNS_INDEX_REL);
}

function sleepSync(ms) {
  const end = Date.now() + Math.max(0, ms);
  while (Date.now() < end) {
    /* Windows 文件锁短暂重试 */
  }
}

function isRetryableFsError(e) {
  const code = String(/** @type {any} */ (e)?.code || "");
  const msg = String(/** @type {any} */ (e)?.message || e || "");
  return /EBUSY|EPERM|EACCES|EAGAIN|UNKNOWN/i.test(`${code} ${msg}`);
}

/** Windows 上并发 writeFileSync 同一文件会 UNKNOWN；原子写 + 重试 */
function writeFileRetry(abs, body) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  let last;
  for (let i = 0; i < 12; i++) {
    const tmp = `${abs}.${process.pid}.${i}.tmp`;
    try {
      fs.writeFileSync(tmp, body, "utf8");
      try {
        fs.renameSync(tmp, abs);
      } catch {
        fs.copyFileSync(tmp, abs);
        try {
          fs.unlinkSync(tmp);
        } catch {
          /* ignore */
        }
      }
      return;
    } catch (e) {
      last = e;
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* ignore */
      }
      if (!isRetryableFsError(e) && i >= 2) throw e;
      sleepSync(20 * 2 ** Math.min(i, 5));
    }
  }
  throw last;
}

/**
 * @param {string} blendHeartRoot
 */
export function readRunsIndex(blendHeartRoot) {
  const abs = indexPath(blendHeartRoot);
  if (!fs.existsSync(abs)) return { runs: [] };
  try {
    return JSON.parse(fs.readFileSync(abs, "utf8"));
  } catch {
    return { runs: [] };
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {{ runs: unknown[] }} index
 */
export function writeRunsIndex(blendHeartRoot, index) {
  const abs = indexPath(blendHeartRoot);
  writeFileRetry(abs, JSON.stringify(index, null, 2) + "\n");
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function readRun(blendHeartRoot, runId) {
  const abs = path.join(runsDir(blendHeartRoot), `${runId}.json`);
  if (!fs.existsSync(abs)) return null;
  try {
    return JSON.parse(fs.readFileSync(abs, "utf8"));
  } catch {
    return null;
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} run
 * @param {{ skipIndex?: boolean }} [opts]
 */
export function writeRun(blendHeartRoot, run, opts = {}) {
  const id = String(run.id || "");
  if (!id) throw new Error("run.id required");
  const dir = runsDir(blendHeartRoot);
  fs.mkdirSync(dir, { recursive: true });
  writeFileRetry(path.join(dir, `${id}.json`), JSON.stringify(run, null, 2) + "\n");
  if (opts.skipIndex) return run;
  const index = readRunsIndex(blendHeartRoot);
  const rows = Array.isArray(index.runs) ? index.runs : [];
  const summary = {
    id,
    jobId: run.jobId,
    jobName: run.jobName ?? null,
    topicId: run.topicId ?? null,
    status: run.status,
    ...(run.pendingNotice&&{pendingNotice:true}),
    ...(run.resources && {resources:run.resources}),
    startedAt: run.startedAt,
    finishedAt: run.finishedAt ?? null,
    trigger: run.trigger,
    ...(run.workflow && { workflow: { missionId: run.workflow.missionId, nodeId: run.workflow.nodeId } }),
    type: run.type ?? "other",
    sourceTemplateId: run.sourceTemplateId ?? null,
    sourceMessageId: run.sourceMessageId ?? null,
  };
  const i = rows.findIndex((r) => String(/** @type {any} */ (r).id) === id);
  if (i >= 0) rows[i] = summary;
  else rows.unshift(summary);
  // Workflow activity must not evict ordinary history or in-flight slots.
  let ordinary = 0, workflows = 0;
  const recent = rows.filter((row) =>
    row.pendingNotice || ["running","pending_supervisor","needs_user"].includes(row.status) || (isWorkflowRun(row) ? ++workflows : ++ordinary) <= 500,
  );
  writeRunsIndex(blendHeartRoot, { runs: recent });
  return run;
}

/**
 * @param {string} blendHeartRoot
 * @param {{ jobId?: string, topicId?: string, limit?: number, summaryOnly?: boolean }} [opts]
 */
export function listRuns(blendHeartRoot, opts = {}) {
  const index = readRunsIndex(blendHeartRoot);
  let rows = Array.isArray(index.runs) ? [...index.runs] : [];
  if (opts.jobId) rows = rows.filter((r) => String(/** @type {any} */ (r).jobId) === opts.jobId);
  if (opts.topicId) rows = rows.filter((r) => String(/** @type {any} */ (r).topicId || "") === opts.topicId);
  const limit = opts.limit ?? 100;
  if (opts.summaryOnly) return rows.slice(0, limit);
  return rows.slice(0, limit).map((s) => {
    const full = readRun(blendHeartRoot, String(/** @type {any} */ (s).id));
    return full || s;
  });
}

/**
 * @param {string} blendHeartRoot
 */
export function listAllRunsFull(blendHeartRoot) {
  const dir = runsDir(blendHeartRoot);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => readRun(blendHeartRoot, f.replace(/\.json$/, "")))
    .filter(Boolean);
}

/**
 * @param {string} blendHeartRoot
 */
export function countRunningRuns(blendHeartRoot) {
  // 优先用 runs 索引（含 status），避免每次 health/列表都读全部 run 文件。
  const rows = readRunsIndex(blendHeartRoot).runs;
  if (Array.isArray(rows) && rows.length) {
    return rows.filter((r) => String(/** @type {any} */ (r).status) === "running").length;
  }
  return listAllRunsFull(blendHeartRoot).filter(
    (r) => String(/** @type {any} */ (r).status) === "running",
  ).length;
}

/**
 * 只统计会占用托管 OpenCode 的 running 跑次（脚本跑次不占 OpenCode 并发额度）。
 * 旧跑次无 kind 字段时按 agent 计，保守不放行。
 * @param {string} blendHeartRoot
 */
export function countRunningAgentRuns(blendHeartRoot) {
  return listAllRunsFull(blendHeartRoot).filter(
    (r) =>
      String(/** @type {any} */ (r).status) === "running" &&
      String(/** @type {any} */ (r).kind || "prompt") !== "script",
  ).length;
}

/**
 * 托管 OpenCode skills 为全局 config：同 serve 不并发不同 packId。
 * @param {string} blendHeartRoot
 * @param {string|null|undefined} packId
 */
export function hasRunningDifferentPack(blendHeartRoot, packId) {
  if (!packId) return false;
  return listAllRunsFull(blendHeartRoot).some(
    (r) =>
      String(/** @type {any} */ (r).status) === "running" &&
      /** @type {any} */ (r).packId &&
      String(/** @type {any} */ (r).packId) !== String(packId),
  );
}

/**
 * @param {string} blendHeartRoot
 * @param {string} jobId
 */
export function countRunningForJob(blendHeartRoot, jobId) {
  const active = (r) =>
    String(/** @type {any} */ (r).jobId) === jobId &&
    ["running", "pending_supervisor", "needs_user"].includes(
      String(/** @type {any} */ (r).status),
    );
  const rows = readRunsIndex(blendHeartRoot).runs;
  if (Array.isArray(rows) && rows.length) return rows.filter(active).length;
  return listAllRunsFull(blendHeartRoot).filter(active).length;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} jobId
 * @param {number} [maxConcurrent]
 */
export function hasRunningForJob(blendHeartRoot, jobId, maxConcurrent = 1) {
  return countRunningForJob(blendHeartRoot, jobId) >= maxConcurrent;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} topicId
 */
export function hasRunningForTopic(blendHeartRoot, topicId) {
  if (!topicId) return false;
  const hit = (r) =>
    String(/** @type {any} */ (r).topicId) === topicId &&
    String(/** @type {any} */ (r).status) === "running";
  const rows = readRunsIndex(blendHeartRoot).runs;
  if (Array.isArray(rows) && rows.length) return rows.some(hit);
  return listAllRunsFull(blendHeartRoot).some(hit);
}

/**
 * @param {string} blendHeartRoot
 * @param {string} jobId
 */
export function countActiveRunsForJob(blendHeartRoot, jobId) {
  return listRuns(blendHeartRoot, { jobId, limit: 200 }).filter((r) =>
    ["running", "queued"].includes(String(/** @type {any} */ (r).status)),
  ).length;
}

/**
 * @param {string} blendHeartRoot
 */
function allocRunId(_blendHeartRoot) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp =
    now.getFullYear() +
    pad(now.getMonth() + 1) +
    pad(now.getDate()) +
    "-" +
    pad(now.getHours()) +
    pad(now.getMinutes()) +
    pad(now.getSeconds());
  return `run-${stamp}-${crypto.randomBytes(3).toString("hex")}`;
}

/**
 * @param {string} blendHeartRoot
 * @param {{ jobId: string, jobName?: string|null, topicId?: string|null, status: string, trigger?: string, workflow?: Record<string, unknown>, attempt?: number, message?: string, loadErrors?: string[], timeoutMs?: number|null, model?: string|null, packId?: string|null, type?: string|null, sourceTemplateId?: string|null, sourceMessageId?: string|null }} spec
 */
export function createRunRecord(blendHeartRoot, spec) {
  const now = new Date().toISOString();
  const run = {
    id: allocRunId(blendHeartRoot),
    dispatchPolicy:2,
    ...(spec.triggerId&&{triggerId:spec.triggerId}),
    ...(spec.resources && {resources:spec.resources}),
    jobId: spec.jobId,
    jobName: spec.jobName ?? null,
    topicId: spec.topicId ?? null,
    status: spec.status,
    trigger: spec.trigger || "manual",
    ...(spec.occurrence && {occurrence:spec.occurrence}),
    ...(spec.workflow && { workflow: spec.workflow }),
    startedAt: now,
    attempt: spec.attempt ?? 1,
    lastHeartbeatAt: spec.status === "running" ? now : undefined,
    message: spec.message,
    loadErrors: spec.loadErrors,
    timeoutMs: spec.timeoutMs ?? null,
    model: spec.model ?? null,
    packId: spec.packId ?? null,
    kind: spec.kind ?? null,
    type: spec.type ?? "other",
    sourceTemplateId: spec.sourceTemplateId ?? null,
    sourceMessageId: spec.sourceMessageId ?? null,
  };
  return writeRun(blendHeartRoot, run);
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 * @param {Record<string, unknown>} patch
 * @param {{ skipIndex?: boolean }} [opts]
 */
export function patchRun(blendHeartRoot, runId, patch, opts = {}) {
  const existing = readRun(blendHeartRoot, runId);
  if (!existing) return null;
  return writeRun(blendHeartRoot, { ...existing, ...patch, id: runId }, opts);
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function touchHeartbeat(blendHeartRoot, runId) {
  try {
    return patchRun(
      blendHeartRoot,
      runId,
      { lastHeartbeatAt: new Date().toISOString() },
      { skipIndex: true },
    );
  } catch {
    return null;
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function requestRunCancel(blendHeartRoot, runId) {
  const run = readRun(blendHeartRoot, runId);
  if (isWorkflowRun(run)) return { ok: false, code: "workflow_owned" };
  if (!run) return { ok: false, code: "not_found" };
  const status = String(/** @type {any} */ (run).status);
  if (status === "needs_user" || status === "pending_supervisor") {
    const updated = markRunCancelled(blendHeartRoot, runId);
    return { ok: true, run: updated, direct: true };
  }
  if (status !== "running") {
    return { ok: false, code: "not_running", status };
  }
  const updated = patchRun(blendHeartRoot, runId, {
    cancelRequested: true,
    cancelRequestedAt: new Date().toISOString(),
  });
  return { ok: true, run: updated };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function isCancelRequested(blendHeartRoot, runId) {
  const run = readRun(blendHeartRoot, runId);
  return !!(run && /** @type {any} */ (run).cancelRequested && String(/** @type {any} */ (run).status) === "running");
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 * @param {string} [message]
 */
export function markRunCancelled(blendHeartRoot, runId, message = "cancelled by user") {
  return patchRun(blendHeartRoot, runId, {
    status: "cancelled",
    finishedAt: new Date().toISOString(),
    message,
    cancelRequested: false,
  });
}

/**
 * 立即跑：写入 trigger-queue（由 scheduler 消费）
 */
export function triggerJobRun(blendHeartRoot, jobId, opts = {}) {
  const topicIds = (opts.topicIds || []).filter(Boolean);
  const item = enqueueTrigger(blendHeartRoot, { jobId, topicIds, trigger: "manual" });
  return [{ queued: true, triggerFile: item.file, jobId, topicIds: item.topicIds }];
}

/**
 * @param {string} blendHeartRoot
 * @param {number} staleMs
 */
export function recycleOrphanRuns(blendHeartRoot, staleMs) {
  const now = Date.now();
  /** @type {Record<string, unknown>[]} */
  const recycled = [];
  for (const run of listAllRunsFull(blendHeartRoot)) {
    if (String(/** @type {any} */ (run).status) !== "running") continue;
    const hb = Date.parse(String(/** @type {any} */ (run).lastHeartbeatAt || run.startedAt || ""));
    if (!hb || now - hb <= staleMs) continue;
    const updated = patchRun(blendHeartRoot, String(/** @type {any} */ (run).id), {
      status: "orphan_failed",
      finishedAt: new Date().toISOString(),
      message: "heartbeat stale — recycled by scheduler",
    });
    if (updated) recycled.push(updated);
  }
  return recycled;
}

/**
 * @param {string} blendHeartRoot
 * @param {(jobId: string) => Record<string, unknown>|null|undefined} getJobById
 */
export function recycleTimedOutRuns(blendHeartRoot, getJobById) {
  const now = Date.now();
  /** @type {Record<string, unknown>[]} */
  const timedOut = [];
  for (const run of listAllRunsFull(blendHeartRoot)) {
    if (String(/** @type {any} */ (run).status) !== "running") continue;
    const job = getJobById(String(/** @type {any} */ (run).jobId));
    const timeoutMs = Number(
      /** @type {any} */ (run).timeoutMs ?? job?.timeoutMs ?? 0,
    );
    if (!timeoutMs || timeoutMs <= 0) continue;
    const started = Date.parse(String(/** @type {any} */ (run).startedAt || ""));
    if (!started || now - started <= timeoutMs) continue;
    const updated = patchRun(blendHeartRoot, String(/** @type {any} */ (run).id), {
      status: "timeout",
      finishedAt: new Date().toISOString(),
      message: `timeoutMs exceeded (${timeoutMs}ms)`,
    });
    if (updated) timedOut.push(updated);
  }
  return timedOut;
}

/**
 * 处理 cancelRequested（Runner 未在进程内响应时由 scheduler 回收）
 * @param {string} blendHeartRoot
 * @param {number} [graceMs]
 */
export function applyPendingCancellations(blendHeartRoot, graceMs = 10000) {
  const now = Date.now();
  /** @type {Record<string, unknown>[]} */
  const cancelled = [];
  for (const run of listAllRunsFull(blendHeartRoot)) {
    if (String(/** @type {any} */ (run).status) !== "running") continue;
    if (!/** @type {any} */ (run).cancelRequested) continue;
    const reqAt = Date.parse(
      String(/** @type {any} */ (run).cancelRequestedAt || /** @type {any} */ (run).startedAt || ""),
    );
    const hb = Date.parse(String(/** @type {any} */ (run).lastHeartbeatAt || run.startedAt || ""));
    if (hb && now - hb < graceMs) continue;
    if (reqAt && now - reqAt < 2000) continue;
    const updated = markRunCancelled(blendHeartRoot, String(/** @type {any} */ (run).id));
    if (updated) cancelled.push(updated);
  }
  return cancelled;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function runLogPath(blendHeartRoot, runId) {
  return path.join(blendHeartRoot, RUNS_DIR_REL, runId, "run.log");
}

/**
 * 追加结构化 run.log 行：`[YYYY-MM-DD HH:mm:ss] [LEVEL] [cat] message`
 * 控制台执行详情页按原始文本渲染；带级别/分类便于一眼定位。
 * @param {string} blendHeartRoot
 * @param {string} runId
 * @param {"info"|"warn"|"error"|"debug"} [level]
 * @param {string} [category]
 * @param {string} [message]
 */
export function appendRunLog(
  blendHeartRoot,
  runId,
  level = "info",
  category = "system",
  message = "",
) {
  if (!blendHeartRoot || !runId) return;
  try {
    const abs = runLogPath(blendHeartRoot, runId);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const lv = String(level || "info").toUpperCase().padEnd(5, " ");
    const cat = String(category || "system");
    fs.appendFileSync(abs, `[${nowBeijingTime()}] [${lv}] [${cat}] ${message}\n`, "utf8");
  } catch {
    /* ignore */
  }
}

/**
 * 追加多行日志块（如首次调度提示词）：`[时间] [INFO ] [cat] 标题` + 缩进正文 + 结束行。
 * @param {string} blendHeartRoot
 * @param {string} runId
 * @param {string} [category]
 * @param {string} [title]
 * @param {string} [body]
 */
export function appendRunLogBlock(
  blendHeartRoot,
  runId,
  category = "prompt",
  title = "==== 首次调度提示词 ====",
  body = "",
) {
  if (!blendHeartRoot || !runId) return;
  try {
    const abs = runLogPath(blendHeartRoot, runId);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const lv = "INFO ".padEnd(5, " ");
    const cat = String(category || "prompt");
    const now = nowBeijingTime();
    fs.appendFileSync(abs, `[${now}] [${lv}] [${cat}] ${title || "==== 日志块 ===="}\n`, "utf8");
    for (const line of String(body ?? "").split(/\r?\n/)) {
      fs.appendFileSync(abs, `  ${line}\n`, "utf8");
    }
    fs.appendFileSync(abs, `[${nowBeijingTime()}] [${lv}] [${cat}] ==== 结束 ====\n`, "utf8");
  } catch {
    /* ignore */
  }
}

/**
 * 已跳过/未匹配等“无效记录”的状态集合。
 */
export const SKIPPED_RUN_STATUSES = [
  "skipped_overlap",
  "skipped_topic_busy",
  "skipped_global_busy",
  "skipped_pack_busy",
  "no_match",
];

/**
 * 删除单条执行记录：run JSON、日志目录（若有）与 runs-index 条目，一并移除。
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function deleteRun(blendHeartRoot, runId) {
  const id = String(runId || "");
  if (isWorkflowRun(readRun(blendHeartRoot, id))) return { ok: false, code: "workflow_owned" };
  const dir = runsDir(blendHeartRoot);
  const jsonAbs = path.join(dir, `${id}.json`);
  const runDirAbs = path.join(dir, id);
  const index = readRunsIndex(blendHeartRoot);
  const inIndex = (index.runs || []).some((r) => String(/** @type {any} */ (r)?.id) === id);
  if (!fs.existsSync(jsonAbs) && !inIndex) return { ok: false, code: "not_found" };
  try {
    fs.rmSync(jsonAbs, { force: true });
    if (fs.existsSync(runDirAbs)) {
      fs.rmSync(runDirAbs, { recursive: true, force: true });
    }
  } catch (err) {
    return { ok: false, code: "delete_failed", error: String(/** @type {any} */ (err)?.message || err) };
  }
  index.runs = (index.runs || []).filter((r) => String(/** @type {any} */ (r)?.id) !== id);
  writeRunsIndex(blendHeartRoot, index);
  return { ok: true };
}

/**
 * 批量删除执行记录。逐个返回结果，已存在才计 removed。
 * @param {string} blendHeartRoot
 * @param {string[]} runIds
 */
export function deleteRuns(blendHeartRoot, runIds) {
  const ids = (Array.isArray(runIds) ? runIds : [runIds]).map(String).filter(Boolean);
  const results = ids.map((id) => deleteRun(blendHeartRoot, id));
  return {
    ok: results.every((r) => r.ok),
    removed: results.filter((r) => r.ok).length,
    results,
  };
}

// "workflow" as a job kind may also mean a normal scheduled Pack.
// Only the explicit trigger/owner signals belong to the workflow module.
export function isWorkflowRun(record) {
  return record?.trigger === "workflow" || Boolean(record?.workflow?.missionId);
}

/**
 * 清空普通执行历史。编排记录由流程负责维护。
 * @param {string} blendHeartRoot
 * @param {{ statuses?: string[] }} [opts]
 */
export function clearRuns(blendHeartRoot, opts = {}) {
  const dir = runsDir(blendHeartRoot);
  const statuses =
    Array.isArray(opts.statuses) && opts.statuses.length
      ? new Set(opts.statuses.map(String))
      : null;
  let removed = 0;
  if (fs.existsSync(dir)) {
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith(".json")) continue;
      const id = name.slice(0, -5);
      const run = readRun(blendHeartRoot, id);
      if (!run || isWorkflowRun(run) || (statuses && !statuses.has(String(run.status)))) continue;
      fs.rmSync(path.join(dir, name), { force: true });
      if (!statuses && /^run-[\w-]+$/.test(id)) {
        fs.rmSync(path.join(dir, id), { recursive: true, force: true });
      }
      removed++;
    }
  }
  const index = readRunsIndex(blendHeartRoot);
  index.runs = (index.runs || []).filter(
    (r) => isWorkflowRun(r) || (statuses && !statuses.has(String(r?.status))),
  );
  writeRunsIndex(blendHeartRoot, index);
  return { removed };
}
