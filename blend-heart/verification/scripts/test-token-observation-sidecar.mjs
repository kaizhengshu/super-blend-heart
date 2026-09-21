import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeOpenCodeAssistantMessage, reconcileSessionMessages } from "../../tools/bh-token-meter/opencode-adapter.mjs";
import { createObservationQueue } from "../../.opencode/lib/bh-token-observation-queue.js";
import { readObservations, dayKey } from "../../.opencode/lib/bh-token-observation-lib.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-token-sidecar-"));
const intermediate = {
  info: { id: "msg-1", role: "assistant", sessionID: "sess-1", providerID: "provider", modelID: "model", tokens: { input: 10, output: 2 }, time: { created: 1000 } },
};
const final = {
  info: { id: "msg-1", role: "assistant", sessionID: "sess-1", providerID: "provider", modelID: "model", tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 10, write: 2 } }, time: { created: 1000, completed: 2500 } },
};
const rows = reconcileSessionMessages([intermediate, final], { taskId: "task-1", packId: "pack-1", nodeId: "node-1" });
assert.equal(rows.length, 1);
assert.equal(rows[0].usage.totalTokens, 137);
assert.equal(rows[0].attribution.mode, "scope-only");
assert.equal(rows[0].basePromptReference, null);

const queue = createObservationQueue(root, { flushIntervalMs: 60000 });
assert.equal(queue.enqueue(normalizeOpenCodeAssistantMessage(final, {
  taskId: "task-1",
  packId: "pack-1",
  nodeId: "node-1",
  occurredAt: new Date().toISOString(),
  basePromptReference: { inputTokens: 24, source: "prompt-assembly", confidence: 0.9 },
})).accepted, true);
assert.equal(queue.health().queued, 1);
await queue.flush();
const persisted = readObservations(root, { day: dayKey(), limit: 10 });
assert.equal(persisted.length, 1);
assert.equal(persisted[0].usage.totalTokens, 137);
assert.equal(persisted[0].basePromptReference.totalTokens, 24);

const blockedRoot = path.join(root, "not-a-directory");
fs.writeFileSync(blockedRoot, "occupied", "utf8");
const failOpenQueue = createObservationQueue(blockedRoot, { flushIntervalMs: 60000, circuitThreshold: 1 });
const accepted = failOpenQueue.enqueue(normalizeOpenCodeAssistantMessage(final, { taskId: "task-1" }));
assert.equal(accepted.accepted, true);
const health = await failOpenQueue.flush();
assert.equal(health.status, "degraded");
assert.equal(health.circuitOpen, true);
await failOpenQueue.close();
await queue.close();
console.log("PASS token observation sidecar");
