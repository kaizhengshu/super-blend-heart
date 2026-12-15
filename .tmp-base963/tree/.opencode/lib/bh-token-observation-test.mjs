import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appendObservation, createObservation, evaluateBudget, readObservations, observationStats } from "./bh-token-observation-lib.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-token-meter-"));
const provider = createObservation({
  eventId: "evt-provider-1",
  eventType: "model.completed",
  occurredAt: "2026-09-08T04:00:00.000Z", // 12:00 Asia/Shanghai
  scope: { packId: "bh-dev-assist", sessionId: "sess-1" },
  model: { provider: "test", modelId: "model-a", requestId: "req-1" },
  usage: { tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 10, write: 2 } } },
  result: { status: "success" },
  correlation: { logicalCallId: "call-1", requestId: "req-1" },
});
assert.equal(provider.usage.totalTokens, 137);
assert.equal(provider.attribution.input.unknown, 112);
assert.equal(provider.attribution.output.task, 25);
assert.equal(appendObservation(root, provider).duplicate, false);
assert.equal(appendObservation(root, provider).duplicate, true);
const estimate = createObservation({ eventId: "evt-est", occurredAt: "2026-09-08T04:01:00.000Z", usage: { inputTokens: 50, outputTokens: 10 }, usageSource: "tokenizer", usageConfidence: 0.8 });
assert.equal(estimate.usage.source, "tokenizer");
appendObservation(root, estimate);
const rows = readObservations(root, { day: "2026-09-08" });
assert.equal(rows.length, 2);
assert.equal(observationStats(rows).measuredTokens, 137);
assert.equal(observationStats(rows).estimatedTokens, 60);
const attributed = createObservation({ eventId: "evt-attributed", occurredAt: "2026-09-08T04:02:00.000Z", usage: { inputTokens: 100, outputTokens: 20 }, usageSource: "host", attribution: { input: { base: 20, pack: 30, task: 50 }, output: { task: 20 } } });
assert.equal(attributed.attribution.input.base + attributed.attribution.input.pack + attributed.attribution.input.task + attributed.attribution.input.unknown, 100);
assert.equal(attributed.attribution.output.task, 20);
const budget = {
  windows: [
    { id: "day", timezone: "Asia/Shanghai", start: "09:00", end: "18:00", tokenSoftLimit: 320, tokenHardLimit: 400 },
    { id: "night", timezone: "Asia/Shanghai", start: "18:00", end: "09:00", tokenSoftLimit: null, tokenHardLimit: null },
  ],
};
assert.equal(evaluateBudget({ consumedTokens: 399 }, budget, new Date("2026-09-08T04:00:00Z")).level, "soft");
const hardDecision = evaluateBudget({ consumedTokens: 401 }, budget, new Date("2026-09-08T04:00:00Z"));
assert.equal(hardDecision.allowed, true);
assert.equal(hardDecision.action, "notify_hard");
assert.equal(evaluateBudget({ consumedTokens: 999999999 }, budget, new Date("2026-09-08T12:00:00Z")).level, "unlimited");
fs.mkdirSync(path.join(root, "control", "token-meter"), { recursive: true });
fs.writeFileSync(path.join(root, "control", "token-meter", "budget.yaml"), JSON.stringify({ enabled: false, windows: budget.windows }), "utf8");
assert.equal(appendObservation(root, createObservation({ eventId: "disabled-event", usage: { inputTokens: 1 } })).skipped, true);
console.log("PASS token observation kernel");
