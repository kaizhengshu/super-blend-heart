#!/usr/bin/env node
/**
 * Weak continuation: policy merge + engine ready/stop/reset + default off.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadContinuationPolicy,
  isAutoNudgeText,
  NUDGE_MARKER,
  isIncomplete,
} from "../../.opencode/lib/bh-continuation-lib.js";
import { createContinuationManager } from "../../.opencode/lib/bh-continuation-manager.js";
import { createRuntime } from "../../.opencode/lib/bh-dev-runtime/create-runtime.js";
import { resolvePlatformEffective } from "../../.opencode/lib/bh-platform-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function assertOk(name, cond) {
  if (!cond) {
    console.error(`FAIL ${name}`);
    process.exit(1);
  }
  console.log(`ok  ${name}`);
}

const plat = resolvePlatformEffective(ROOT, "mattpocock");
assertOk("no platform errors", plat.errors.length === 0);
assertOk(
  "weak_continuation default off",
  plat.effective.weak_continuation === false,
);

const policy = loadContinuationPolicy(ROOT, "mattpocock");
assertOk("default control exists", policy.controlMissing === false);
assertOk("incomplete open_todos", policy.incomplete.kind === "open_todos");
assertOk("no parse warnings on live files", policy.warnings.length === 0);
assertOk(
  "current Pack uses common continuation message",
  policy.nudge.message.includes(NUDGE_MARKER) &&
    !policy.source.pack && policy.nudge.message.includes("请继续推进"),
);

assertOk("auto marker detect", isAutoNudgeText(`${NUDGE_MARKER}\n hi`));
assertOk("human text not auto", !isAutoNudgeText("please continue"));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-cont-"));
fs.mkdirSync(path.join(tmp, "control", "continuation"), { recursive: true });
fs.mkdirSync(path.join(tmp, "packs", "demo"), { recursive: true });
fs.writeFileSync(
  path.join(tmp, "control", "continuation", "continuation.yaml"),
  [
    "continuation_version: 1",
    "max_nudges_per_session: 3",
    "cooldown_ms: 1000",
    "idle_debounce_ms: 10",
    "incomplete:",
    "  kind: open_todos",
    "nudge:",
    `  message: |`,
    `    ${NUDGE_MARKER} control-msg`,
    "clear_on_user_message: true",
    "",
  ].join("\n"),
  "utf8",
);
fs.writeFileSync(
  path.join(tmp, "packs", "demo", "continuation.yaml"),
  [
    "continuation_version: 1",
    "incomplete:",
    "  kind: none",
    "nudge:",
    `  message: |`,
    `    ${NUDGE_MARKER} pack-msg`,
    "  agent: bh-superpowers",
    "",
  ].join("\n"),
  "utf8",
);
const merged = loadContinuationPolicy(tmp, "demo");
assertOk(
  "pack cannot override incomplete",
  merged.incomplete.kind === "open_todos",
);
assertOk("pack overrides message", merged.nudge.message.includes("pack-msg"));
assertOk("pack overrides agent", merged.nudge.agent === "bh-superpowers");
assertOk(
  "warns on ignored keys",
  merged.warnings.some((w) => w.includes("enabled") || w.includes("incomplete")),
);

const cm = createContinuationManager({
  idleDebounceMs: 5,
  cooldownMs: 0,
  maxNudges: 2,
});
const sid = "s-ready";
assertOk("not ready initially", cm.isReady(sid) === false);
let fired = 0;
cm.onIdleDebounced(sid, async () => {
  fired += 1;
  return true;
});
await new Promise((r) => setTimeout(r, 30));
assertOk("no nudge without ready", fired === 0);

cm.markBusy(sid);
cm.onIdleDebounced(sid, async () => {
  fired += 1;
  return true;
});
await new Promise((r) => setTimeout(r, 80));
assertOk("nudge after ready", fired === 1);
assertOk("ready cleared after nudge", cm.isReady(sid) === false);

cm.stop(sid);
cm.markBusy(sid);
cm.onIdleDebounced(sid, async () => {
  fired += 1;
  return true;
});
await new Promise((r) => setTimeout(r, 80));
assertOk("stop blocks nudge", fired === 1);

cm.reset(sid);
assertOk("reset clears stop", cm.isStopped(sid) === false);
cm.markBusy(sid);
assertOk("busy after reset", cm.isReady(sid) === true);
cm.onIdleDebounced(sid, async () => {
  fired += 1;
  return true;
});
await new Promise((r) => setTimeout(r, 80));
assertOk(`reset allows nudge (fired=${fired})`, fired === 2);

cm.dispose();

assertOk(
  "incomplete none always true",
  (await isIncomplete(null, "x", { kind: "none" })) === true,
);
assertOk(
  "open_todos without client => false",
  (await isIncomplete(null, "x", { kind: "open_todos" })) === false,
);

const runtime = createRuntime({ root: ROOT, client: null });
assertOk(
  "runtime continuationEnabled false",
  runtime.continuationEnabled === false,
);
assertOk(
  "bh_continuation_stop 常驻注册（按会话门禁）",
  Boolean(runtime.tools.bh_continuation_stop),
);
runtime.dispose();

console.log("test-continuation-should-nudge: OK");
