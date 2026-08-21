/**
 * 跑批概览 — 活跃 run · 近期失败 · 定时任务摘要
 */
import fs from "node:fs";
import path from "node:path";
import { listJobs } from "./bh-batch-jobs-lib.js";
import { listAllRunsFull } from "./bh-batch-runs-lib.js";
import { listTriggers } from "./bh-batch-trigger-lib.js";
import { readSchedulerConfig } from "./bh-batch-scheduler-lib.js";

const FAILURE_STATUSES = new Set(["error", "timeout", "orphan_failed", "cancelled"]);

/**
 * @param {Record<string, any>} run
 */
function runSortKey(run) {
  return String(run.finishedAt || run.startedAt || run.id || "");
}

/**
 * @param {Record<string, any>} run
 */
function summarizeRun(run) {
  return {
    id: run.id,
    jobId: run.jobId,
    topicId: run.topicId ?? null,
    status: run.status,
    trigger: run.trigger,
    startedAt: run.startedAt ?? null,
    finishedAt: run.finishedAt ?? null,
    message: run.message ?? run.deliveryError ?? null,
  };
}

/**
 * @param {string} blendHeartRoot
 */
export function buildBatchOverview(blendHeartRoot) {
  const jobs = listJobs(blendHeartRoot);
  const runs = listAllRunsFull(blendHeartRoot);
  const triggers = listTriggers(blendHeartRoot);
  const scheduler = readSchedulerConfig(blendHeartRoot);

  const activeRuns = runs
    .filter((r) => String(r.status) === "running")
    .sort((a, b) => runSortKey(b).localeCompare(runSortKey(a)))
    .map(summarizeRun);

  const recentFailures = runs
    .filter((r) => FAILURE_STATUSES.has(String(r.status)))
    .sort((a, b) => runSortKey(b).localeCompare(runSortKey(a)))
    .slice(0, 10)
    .map(summarizeRun);

  const enabledJobs = jobs.filter((j) => j.enabled !== false);
  const scheduledJobs = enabledJobs
    .filter((j) => String(j.schedule || "").trim())
    .map((j) => ({
      id: j.id,
      name: j.name || j.id,
      schedule: j.schedule,
      kind: j.kind || "prompt",
      enabled: j.enabled !== false,
    }))
    .sort((a, b) => String(a.schedule).localeCompare(String(b.schedule)));

  const recentSuccess = runs.filter((r) => String(r.status) === "success").length;

  return {
    stats: {
      jobCount: jobs.length,
      enabledJobCount: enabledJobs.length,
      runningCount: activeRuns.length,
      triggerQueueCount: triggers.length,
      recentFailureCount: recentFailures.length,
      successCount: recentSuccess,
      totalRunCount: runs.length,
    },
    activeRuns,
    recentFailures,
    scheduledJobs,
    scheduler: {
      tickIntervalMs: scheduler.tick_interval_ms ?? null,
      orphanStaleMs: scheduler.orphan_stale_ms ?? null,
    },
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} rel
 */
export function resolveDocContentPath(blendHeartRoot, rel) {
  const normalized = String(rel || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  if (!normalized || normalized.includes("..")) return null;

  const allowedPrefixes = ["docs/", "standards/", "config/", "registry/", "skills/", "packs/"];
  if (!allowedPrefixes.some((p) => normalized.startsWith(p))) return null;

  const abs = path.resolve(blendHeartRoot, normalized);
  const root = path.resolve(blendHeartRoot);
  if (!abs.startsWith(root + path.sep) && abs !== root) return null;
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  return { abs, rel: normalized };
}
