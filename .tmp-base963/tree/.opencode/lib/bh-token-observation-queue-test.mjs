import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createObservation, dayKey } from "./bh-token-observation-lib.js";
import { createObservationQueue } from "./bh-token-observation-queue.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-token-queue-"));
const queue = createObservationQueue(root, { maxItems: 2, maxBytes: 20000, flushIntervalMs: 60000 });
const first = createObservation({
  eventId: "evt-1",
  usage: { inputTokens: 10, outputTokens: 2 },
  usageSource: "host",
  scope: { sessionId: "session-1", taskId: "task-1" },
  correlation: { idempotencyKey: "session-1:message-1" },
});
const final = createObservation({
  eventId: "evt-1-final",
  usage: { inputTokens: 100, outputTokens: 20 },
  usageSource: "host",
  scope: { sessionId: "session-1", taskId: "task-1" },
  correlation: { idempotencyKey: "session-1:message-1" },
});
assert.equal(queue.enqueue(first).accepted, true);
assert.equal(queue.enqueue(final).replaced, true);
assert.equal(queue.health().queued, 1);
await queue.flush();
const eventFile = path.join(root, ".bh-base", "token-meter", "events", `${dayKey()}.jsonl`);
assert.equal(fs.existsSync(eventFile), true);
assert.match(fs.readFileSync(eventFile, "utf8"), /"totalTokens":120/);

const overflow = createObservation({ eventId: "evt-overflow", usage: { inputTokens: 1 } });
const q2 = createObservationQueue(root, { maxItems: 1, maxBytes: 20000, flushIntervalMs: 60000 });
assert.equal(q2.enqueue(overflow).accepted, true);
assert.equal(q2.enqueue(createObservation({ eventId: "evt-overflow-2", usage: { inputTokens: 1 } })).dropped, true);
assert.equal(q2.health().dropped, 1);
await q2.close();
await queue.close();
console.log("PASS token observation queue");
