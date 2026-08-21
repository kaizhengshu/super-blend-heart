/**
 * Slice �? weak_continuation 默认关；引擎 stop/reset；无能力时不注册 stop 工具
 * Run: node verification/scripts/test-bh-dev-runtime-slice2.mjs
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createContinuationManager } from "../../.opencode/lib/bh-continuation-manager.js";
import { createRuntime } from "../../.opencode/lib/bh-dev-runtime/create-runtime.js";
import { resolvePlatformEffective } from "../../.opencode/lib/bh-platform-lib.js";
import { loadContinuationPolicy } from "../../.opencode/lib/bh-continuation-lib.js";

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

const cm = createContinuationManager({ idleDebounceMs: 1, maxNudges: 5 });
const sid = "sess-test-1";
assert("not stopped initially", cm.isStopped(sid) === false);
assert("not ready initially", cm.isReady(sid) === false);
cm.markBusy(sid);
assert("ready after busy", cm.isReady(sid) === true);
cm.stop(sid);
assert("stopped after stop()", cm.isStopped(sid) === true);
cm.reset(sid);
assert("reset clears stop only", cm.isStopped(sid) === false);
cm.clear(sid);
assert("cleared", cm.isStopped(sid) === false && cm.isReady(sid) === false);
cm.dispose();

const plat = resolvePlatformEffective(BH, "bh-dev-assist");
assert("weak_continuation off", plat.effective.weak_continuation === false);

const policy = loadContinuationPolicy(BH, "bh-dev-assist");
assert("policy control present", policy.controlMissing === false);

const runtimeOff = createRuntime({ root: BH, client: null });
assert(
  "runtime.continuationEnabled false",
  runtimeOff.continuationEnabled === false,
);
assert(
  "no bh_continuation_stop when capability off",
  !runtimeOff.tools.bh_continuation_stop,
);
assert(
  "event hook may exist for shared cleanup",
  runtimeOff.hooks.event == null || typeof runtimeOff.hooks.event === "function",
);

if (runtimeOff.runtimeEnabled) {
  assert("has start_work", Boolean(runtimeOff.tools.bh_runtime_start_work));
  assert(
    "no bh_runtime_stop alias when continuation cap off",
    !runtimeOff.tools.bh_runtime_stop,
  );
}

runtimeOff.dispose();

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
