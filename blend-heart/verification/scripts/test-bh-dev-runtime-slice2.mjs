/**
 * Slice ②: continuation shouldNudge / stop / event hook gating.
 * Run: node verification/scripts/test-bh-dev-runtime-slice2.mjs
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createContinuationManager } from "../../.opencode/lib/bh-dev-runtime/continuation-manager.js";
import { createRuntime } from "../../.opencode/lib/bh-dev-runtime/create-runtime.js";
import { loadBhDevAssistConfig } from "../../.opencode/lib/bh-dev-assist-config.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BH = path.resolve(__dirname, "../..");

let failed = 0;
function assert(name, cond) {
  if (cond) console.log(`ok  ${name}`);
  else {
    console.error(`FAIL ${name}`);
    failed += 1;
  }
}

const cm = createContinuationManager(BH);
assert(
  "shouldNudge execute+open",
  cm.shouldNudge({
    stage: "execute",
    planText: "## 待办\n\n- [ ] 1. a\n",
  }) === true,
);
assert(
  "shouldNudge verify+open",
  cm.shouldNudge({
    stage: "verify",
    planText: "- [ ] V1\n",
  }) === true,
);
assert(
  "shouldNudge all done",
  cm.shouldNudge({
    stage: "execute",
    planText: "- [x] 1. a\n",
  }) === false,
);
assert(
  "shouldNudge plan stage",
  cm.shouldNudge({
    stage: "plan",
    planText: "- [ ] 1. a\n",
  }) === false,
);

const sid = "sess-test-1";
assert("not stopped initially", cm.isStopped(sid) === false);
cm.stop(sid);
assert("stopped after stop()", cm.isStopped(sid) === true);
cm.clear(sid);
assert("cleared", cm.isStopped(sid) === false);

cm.dispose();

const cfg = loadBhDevAssistConfig(BH);
assert(
  "continuation default off in yaml",
  cfg.runtime?.continuation?.enabled === false,
);

const runtimeOff = createRuntime({ root: BH, client: null });
assert(
  "runtime.continuationEnabled false",
  runtimeOff.continuationEnabled === false,
);
assert(
  "event hook may exist for session.deleted cleanup",
  runtimeOff.hooks.event == null || typeof runtimeOff.hooks.event === "function",
);
assert(
  "no continuation idle when off",
  runtimeOff.continuationEnabled === false,
);

// Force-check: if pack is bh-dev-assist, stop tool exists
if (runtimeOff.runtimeEnabled) {
  assert("has bh_runtime_stop", Boolean(runtimeOff.tools.bh_runtime_stop));
  assert("has start_work", Boolean(runtimeOff.tools.bh_runtime_start_work));
}

runtimeOff.dispose();

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
