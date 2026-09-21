import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appendObservation, createObservation } from "../../.opencode/lib/bh-token-observation-lib.js";
import { saveBudget, tokenMeterAlerts, tokenMeterBreakdown, tokenMeterOverview, tokenMeterTasks, tokenMeterTimeseries, validateBudget } from "./token-meter-api.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-token-api-"));
const bad = validateBudget({ windows: [{ start: "x", end: "18:00", tokenHardLimit: 1 }] });
assert.equal(bad.ok, false);
const overlap = validateBudget({ windows: [{ id: "a", start: "09:00", end: "12:00" }, { id: "b", start: "11:00", end: "13:00" }] });
assert.equal(overlap.ok, false);
const blockingPolicy = validateBudget({ windows: [{ id: "a", start: "09:00", end: "18:00" }], policy: { batchHardLimit: "pause_and_notify" } });
assert.equal(blockingPolicy.ok, false);
const saved = saveBudget(root, {
  windows: [
    { id: "day", scope: "team", timezone: "Asia/Shanghai", start: "09:00", end: "18:00", tokenSoftLimit: 32000000, tokenHardLimit: 40000000 },
    { id: "night", scope: "team", timezone: "Asia/Shanghai", start: "18:00", end: "09:00", tokenSoftLimit: null, tokenHardLimit: null },
  ],
  thresholds: [70, 80, 90, 100],
});
assert.equal(saved.ok, true);
assert.equal(saved.budget.windows[0].tokenHardLimit, 40000000);
appendObservation(root, createObservation({
  occurredAt: "2026-09-08T04:00:00.000Z",
  usage: { inputTokens: 100, outputTokens: 50 },
  usageSource: "host",
  scope: { packId: "bh-dev-assist", taskId: "task-1", nodeId: "node-run", nodeLabel: "运行节点" },
  attribution: { input: { base: 20, pack: 30, task: 50 }, output: { task: 50 }, modules: { "base.platform": 20, "pack.system": 30, "task.prompt": 50, "task.output": 50 } },
}));
appendObservation(root, createObservation({
  occurredAt: "2026-09-08T04:02:00.000Z",
  usage: { inputTokens: 150, outputTokens: 50 },
  usageSource: "host",
  scope: { packId: "bh-dev-assist", taskId: "task-2", nodeId: "node-answer" },
  attribution: { mode: "scope-only", source: "opencode-host-total" },
  basePromptReference: { inputTokens: 20, source: "prompt-assembly", confidence: 0.9 },
}));
const breakdown = tokenMeterBreakdown(root, { day: "2026-09-08" });
assert.deepEqual(breakdown.byOwner, { base: 20, pack: 30, task: 100, unknown: 200 });
assert.equal(breakdown.actualTokens, 350);
assert.equal(breakdown.basePromptReferenceTokens, 20);
assert.equal(breakdown.unattributedTokens, 200);
assert.equal(breakdown.byPack["bh-dev-assist"].base, 20);
assert.equal(breakdown.byNode["node-run"].label, "运行节点");
assert.equal(breakdown.byTask["task-1"].byNode["node-run"], 150);
assert.deepEqual(tokenMeterTasks(root, { day: "2026-09-08", taskId: "task-1" }).tasks.map((item) => item.taskId), ["task-1"]);
assert.equal(tokenMeterBreakdown(root, { day: "2026-09-08", packId: "bh-dev-assist" }).byTask["task-1"].total, 150);
assert.equal(tokenMeterTimeseries(root, { day: "2026-09-08" }).points[0].total, 350);
assert.equal(tokenMeterTasks(root, { day: "2026-09-08" }).tasks[0].taskId, "task-2");
assert.equal(tokenMeterTasks(root, { day: "2026-09-08", taskId: "task-2" }).tasks[0].basePromptReference, 20);
assert.equal(tokenMeterAlerts(root, new Date("2026-09-08T04:00:00Z")).enforcement, "notify_only");
const overview = tokenMeterOverview(root, new Date("2026-09-08T04:00:00Z"));
assert.equal(overview.budget.hardLimit, 40000000);
assert.ok(Object.hasOwn(overview, "forecast"));
const night = tokenMeterOverview(root, new Date("2026-09-08T12:00:00Z"));
assert.equal(night.budget.level, "unlimited");
console.log("PASS token meter API");
