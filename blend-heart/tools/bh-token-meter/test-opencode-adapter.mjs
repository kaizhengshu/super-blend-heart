import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeOpenCodeAssistantMessage, persistOpenCodeObservations } from "./opencode-adapter.mjs";
import { getObservationQueue } from "../../.opencode/lib/bh-token-observation-queue.js";

const message = {
  info: {
    id: "msg-1",
    role: "assistant",
    sessionID: "sess-1",
    parentID: "user-1",
    providerID: "test-provider",
    modelID: "test-model",
    time: { created: 1000, completed: 2500 },
    tokens: { input: 100, output: 30, reasoning: 5, cache: { read: 20, write: 2 } },
    cost: 0.01,
  },
  parts: [{ type: "text", text: "done" }],
};
const obs = normalizeOpenCodeAssistantMessage(message, { runId: "run-1", packId: "chat", nodeId: "node-answer", nodeLabel: "回答节点", attribution: { basePromptReference: { inputTokens: 18, source: "prompt-assembly", confidence: 0.35 } } });
assert.equal(obs.model.hostType, "opencode");
assert.equal(obs.usage.source, "host");
assert.equal(obs.usage.totalTokens, 157);
assert.equal(obs.attribution.mode, "scope-only");
assert.equal(obs.attribution.input.base, 0);
assert.equal(obs.attribution.input.unknown, 122);
assert.equal(obs.attribution.output.unknown, 35);
assert.equal(obs.basePromptReference.totalTokens, 18);
assert.equal(obs.scope.nodeId, "node-answer");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-oc-adapter-"));
const out = persistOpenCodeObservations(root, [message, message], { runId: "run-1" });
assert.equal(out.queued, 1);
await getObservationQueue(root).flush();
const out2 = persistOpenCodeObservations(root, [message], { runId: "run-1" });
assert.equal(out2.queued, 1);
await getObservationQueue(root).flush();
assert.equal(getObservationQueue(root).health().duplicates, 1);
console.log("PASS OpenCode adapter");
