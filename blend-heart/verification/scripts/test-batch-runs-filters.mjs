#!/usr/bin/env node
/**
 * 执行历史筛选闭环验收：默认最近 7 天、显式 all 覆盖、日期/状态/工作类型/关键字组合条件，
 * 并确认 API 返回 filters.defaultApplied 让页面能把当前条件展示给用户。
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRunRecord, writeRun, deleteRun } from "../../.opencode/lib/bh-batch-runs-lib.js";
import { upsertJob, deleteJob } from "../../.opencode/lib/bh-batch-jobs-lib.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const BASE = process.env.CONSOLE_URL || "http://127.0.0.1:19099";
const suffix = `${Date.now().toString(36)}-${process.pid}`;
const jobId = `filter-test-${suffix}`;
const runIds = [];
let passed = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
  passed++;
}

function isoDaysAgo(days) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

function seedRun(spec, startedAt) {
  const created = createRunRecord(ROOT, spec);
  const run = writeRun(ROOT, {
    ...created,
    startedAt,
    createdAt: startedAt,
    finishedAt: spec.status === "success" || spec.status === "failed" ? startedAt : null,
  });
  runIds.push(run.id);
  return run;
}

async function get(query = "") {
  const response = await fetch(`${BASE}/api/v1/batch/runs${query}`);
  const body = await response.json();
  assert(response.ok, `执行历史请求失败 ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

const job = {
  id: jobId,
  name: "执行历史筛选测试任务",
  enabled: false,
  kind: "prompt",
  type: "engineering-task",
  exec: "agent",
  schedule: "0 0 31 2 *",
  prompt: "执行历史筛选测试，不执行真实业务。",
  agentId: "build",
  maxRetries: 0,
};

try {
  const saved = upsertJob(ROOT, job);
  assert(saved.ok === true, `测试任务写入失败：${JSON.stringify(saved)}`);

  const recent = seedRun(
    { jobId, jobName: job.name, status: "success", trigger: "manual", type: job.type },
    isoDaysAgo(1),
  );
  const old = seedRun(
    { jobId, jobName: job.name, status: "failed", trigger: "cron", type: job.type },
    isoDaysAgo(10),
  );
  const unrelated = seedRun(
    { jobId, jobName: "不相关的历史任务", status: "success", trigger: "manual", type: job.type },
    isoDaysAgo(1),
  );

  const defaults = await get(`?q=${encodeURIComponent("执行历史筛选测试任务")}`);
  assert(defaults.filters.defaultApplied === true, "默认查询未标记 defaultApplied");
  assert(defaults.runs.some((r) => r.id === recent.id), "默认最近 7 天未返回新记录");
  assert(!defaults.runs.some((r) => r.id === old.id), "默认最近 7 天错误返回旧记录");
  assert(!defaults.runs.some((r) => r.id === unrelated.id), "关键字筛选未生效");

  const all = await get(`?all=true&q=${encodeURIComponent("执行历史筛选测试任务")}`);
  assert(all.filters.defaultApplied === false, "all=true 仍被标记为默认条件");
  assert(all.runs.some((r) => r.id === old.id), "用户选择查看全部时间后未返回旧记录");

  const type = await get(`?all=true&type=engineering-task`);
  assert(type.runs.some((r) => r.id === recent.id) && type.runs.some((r) => r.id === old.id), "工作类型筛选未覆盖父任务的跑次");

  const failed = await get(`?all=true&status=failed`);
  assert(failed.runs.length > 0 && failed.runs.every((r) => r.status === "failed"), "状态筛选未生效");

  const day = new Date(Date.now() - 11 * 86400000).toISOString();
  const dateRange = await get(`?from=${encodeURIComponent(day)}&q=${encodeURIComponent("执行历史筛选测试任务")}`);
  assert(dateRange.filters.defaultApplied === false, "显式日期范围仍被标记为默认条件");
  assert(dateRange.runs.some((r) => r.id === old.id), "显式日期范围未覆盖旧记录");

  // 已删除父任务仍可按跑次快照归类，且普通/维护视图互斥。
  const maintenance = seedRun({ jobId: `${jobId}-deleted`, jobName: "维护历史测试", status: "success", trigger: "manual", type: "system-maintenance" }, isoDaysAgo(1));
  const ordinaryView = await get(`?view=ordinary&q=${encodeURIComponent(jobId)}`);
  assert(ordinaryView.filters.view === "ordinary", "普通视图参数未生效");
  assert(ordinaryView.runs.some((r) => r.id === recent.id), "普通视图遗漏普通任务");
  assert(!ordinaryView.runs.some((r) => r.id === maintenance.id), "普通视图混入维护任务");
  const maintenanceView = await get(`?view=maintenance&q=${encodeURIComponent(jobId)}`);
  assert(maintenanceView.runs.length === 1 && maintenanceView.runs[0].id === maintenance.id, "维护视图未正确识别已删除任务的快照");
  assert(maintenanceView.total === 1, "维护视图计数错误");

  console.log(`test-batch-runs-filters: ALL PASS (${passed} assertions)`);
} finally {
  for (const id of runIds) deleteRun(ROOT, id);
  deleteJob(ROOT, jobId);
}
