import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createObservation, appendObservation, evaluateBudget, observationStats, readBudget } from "../../.opencode/lib/bh-token-observation-lib.js";
import { normalizeOpenCodeAssistantMessage } from "../../tools/bh-token-meter/opencode-adapter.mjs";
import { saveBudget, tokenMeterAlerts, tokenMeterOverview } from "../../tools/bh-token-meter/token-meter-api.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-token-meter-e2e-"));
const budget = readBudget(root);
const daytime = new Date("2026-09-08T04:00:00.000Z"); // 12:00 Asia/Shanghai
const night = new Date("2026-09-08T12:00:00.000Z"); // 20:00 Asia/Shanghai

const dayDecision = evaluateBudget({ consumedTokens: 39_000_000, inFlightTokens: 500_000, reservedTokens: 1_000_000 }, budget, daytime);
assert.equal(dayDecision.windowId, "team-daytime");
assert.equal(dayDecision.level, "hard");
assert.equal(dayDecision.allowed, true);
assert.equal(dayDecision.action, "notify_hard");
assert.equal(dayDecision.enforcement, "notify_only");

const nightDecision = evaluateBudget({ consumedTokens: 100_000_000 }, budget, night);
assert.equal(nightDecision.windowId, "off-peak-unlimited");
assert.equal(nightDecision.level, "unlimited");
assert.equal(nightDecision.allowed, true);

const measured = normalizeOpenCodeAssistantMessage({
  id: "msg-e2e",
  sessionID: "ses-e2e",
  role: "assistant",
  providerID: "openai",
  modelID: "gpt-test",
  tokens: { input: 120, output: 80, reasoning: 10, cache: { read: 30, write: 5 } },
}, { packId: "bh-dev-assist", topicId: "P6-e2e", runId: "run-e2e", taskId: "job-e2e", occurredAt: "2026-09-08T04:00:00.000Z", attribution: { input: { base: 60, pack: 40, task: 20 }, output: { task: 90, pack: 0, base: 0 } } });
assert.equal(measured.usage.source, "host");
assert.equal(measured.usage.totalTokens, 245);
assert.equal(appendObservation(root, measured).ok, true);

const estimated = createObservation({
  eventType: "model.completed",
  occurredAt: "2026-09-08T04:01:00.000Z",
  usage: { input: 20, output: 10 },
  usageSource: "estimate",
  scope: { packId: "superpowers", taskId: "job-estimate" },
  model: { modelId: "stub-model", hostType: "stub" },
  result: { status: "succeeded" },
});
assert.equal(appendObservation(root, estimated).ok, true);
const promptTask = createObservation({
  eventId: "evt-prompt-task",
  occurredAt: "2026-09-08T04:02:00.000Z",
  usage: { inputTokens: 40, outputTokens: 20 },
  usageSource: "estimate",
  scope: { taskId: "job-prompt", packId: null, runId: "run-prompt" },
  attribution: { input: { base: 10, task: 30 }, output: { task: 20 }, modules: { "base.platform": 10, "task.prompt": 30, "task.output": 20 } },
  result: { status: "success" },
});
assert.equal(appendObservation(root, promptTask).ok, true);
const workflowTask = createObservation({
  eventId: "evt-pack-workflow",
  occurredAt: "2026-09-08T04:03:00.000Z",
  usage: { inputTokens: 90, outputTokens: 30 },
  usageSource: "estimate",
  scope: { taskId: "job-pack", packId: "bh-dev-assist", topicId: "topic-pack", runId: "run-pack" },
  attribution: { input: { base: 20, pack: 35, task: 35 }, output: { task: 30 }, modules: { "base.platform": 20, "pack.system": 35, "task.prompt": 35, "task.output": 30 } },
  result: { status: "success" },
});
assert.equal(appendObservation(root, workflowTask).ok, true);
const responsibleTask = createObservation({
  eventId: "evt-responsible-retry",
  occurredAt: "2026-09-08T04:04:00.000Z",
  usage: { inputTokens: 50, outputTokens: 10 },
  usageSource: "estimate",
  scope: { taskId: "job-responsible", packId: "superpowers", runId: "run-responsible" },
  attribution: { input: { base: 20, pack: 10, task: 20 }, output: { task: 10 }, modules: { "base.supervisor": 20, "pack.system": 10, "task.prompt": 20, "task.output": 10 } },
  result: { status: "failed", retry: true, wasteReason: "supervisor_retry" },
});
assert.equal(appendObservation(root, responsibleTask).ok, true);
assert.equal(appendObservation(root, responsibleTask).duplicate, true);
const stats = observationStats([measured, estimated]);
assert.equal(stats.totalTokens, 275);
assert.equal(stats.measuredTokens, 245);
assert.equal(stats.estimatedTokens, 30);

const saved = saveBudget(root, { ...budget, thresholds: [50, 80, 90, 100] }, "e2e");
assert.equal(saved.ok, true);
const overview = tokenMeterOverview(root, night);
assert.equal(overview.stats.events, 5);
assert.equal(overview.stats.retryTokens, 60);
assert.equal(overview.stats.wasteTokens, 60);
assert.equal(overview.stats.byPack["bh-dev-assist"], 365);
assert.equal(overview.stats.byPack.superpowers, 90);
// OpenCode host-total is intentionally not split into base/Pack. Only the
// explicit prompt ledgers contribute to owner attribution.
assert.equal(overview.stats.byOwner.base, 50);
assert.equal(overview.stats.byOwner.pack, 45);
assert.equal(overview.stats.byOwner.unknown, 265);
assert.equal(overview.stats.byTask["job-e2e"], 245);
assert.equal(overview.stats.byTask["job-responsible"], 60);
assert.equal(overview.stats.byPackAttribution.superpowers.pack, 10);
assert.equal(tokenMeterAlerts(root, night).dedupeKey, tokenMeterAlerts(root, night).dedupeKey);
assert.equal(overview.budget.level, "unlimited");
console.log("PASS token meter e2e", JSON.stringify({ root, day: dayDecision, night: nightDecision, overview }));
