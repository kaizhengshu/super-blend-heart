import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {
  agentReplyRowUpdates, hasInFlightAssistant, permissionDeniedTool, toolActivitySignature,
} from "../../tools/bh-batch-runner/opencode-message-lib.mjs";
import { patchRunnerConfig, readRunnerConfig } from "../../.opencode/lib/bh-batch-runner-config-lib.js";
import os from "node:os";
import path from "node:path";

const message = { info: { id: "a", role: "assistant", time: { created: 123 } }, parts: [
  { id: "t", type: "tool", tool: "bash", state: { status: "running", input: { command: "fixture" }, metadata: { output: "initial" } } },
] };
const seen = new Map();
const initial = agentReplyRowUpdates([message], seen);
assert.equal(initial.length, 1);
assert.match(initial[0].tools, /initial/);
assert.equal(agentReplyRowUpdates([message], seen).length, 0);
const before = toolActivitySignature([message]);
message.parts[0].state.metadata.output = "changed"; // same length, same tool ID/status
assert.notEqual(toolActivitySignature([message]), before);
const updated = agentReplyRowUpdates([message], seen);
assert.equal(updated.length, 1);
assert.equal(updated[0].id, initial[0].id);
message.parts[0].state.output = "Permission denied: example text, command still executing";
const denied = permissionDeniedTool([message]);
assert.equal(denied.tool, "bash");
assert.match(denied.evidence, /Permission denied/);
assert.equal(hasInFlightAssistant([message]), true, "output text must not fake terminal state");
message.parts[0].state.input.command = "echo Permission denied";
assert.equal(permissionDeniedTool([message]).fingerprint, denied.fingerprint, "command text is not failure evidence");
message.parts[0].state.status = "error";
message.parts[0].state.error = "Access denied";
assert.equal(hasInFlightAssistant([message]), true, "tool ending is not assistant ending");
message.info.time.completed = 456;
assert.equal(hasInFlightAssistant([message]), false);
const terminal = agentReplyRowUpdates([message], seen);
assert.match(terminal[0].tools, /error: Access denied/);

// Execute the actual Vue append function, including SSE content updates. No DOM
// rendering is claimed by this test; Vite build/browser checks cover that layer.
const vue = fs.readFileSync(new URL("../../bh-web/src/views/BatchRunDetail.vue", import.meta.url), "utf8");
const source = vue.slice(vue.indexOf("function appendLiveRows("), vue.indexOf("function closeLive("));
const context = { liveRows: { value: [] }, scrollLiveToEnd() {} };
vm.createContext(context);
vm.runInContext(source, context);
context.appendLiveRows(initial);
context.appendLiveRows(updated);
context.appendLiveRows(terminal);
assert.equal(context.liveRows.value.length, 1, "SSE updates replace the existing row");
assert.match(context.liveRows.value[0].tools, /error: Access denied/);
console.log("PASS tool observation: running -> output update -> error -> assistant complete; SSE/UI one row updated");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-watchdog-config-"));
try {
  patchRunnerConfig(root, { opencode: { stuckInFlightMs: 900000 } });
  patchRunnerConfig(root, { opencode: { pollIntervalMs: 3000 } });
  assert.equal(readRunnerConfig(root).opencode.stuckInFlightMs, 900000);
  console.log("PASS configured quiet-command budget survives saving unrelated runner settings");
} finally { fs.rmSync(root, { recursive: true, force: true }); }
