/**
 * Slice ③: sleep guard + background manager bookkeeping (no live OpenCode).
 * Run: node verification/scripts/test-bh-dev-runtime-slice3.mjs
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createBackgroundManager,
  isPureSleepBash,
} from "../../.opencode/lib/bh-dev-runtime/background-manager.js";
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

assert("sleep 5", isPureSleepBash("sleep 5") === true);
assert("sleep 5s", isPureSleepBash("sleep 5s") === true);
assert("  SLEEP 2  ", isPureSleepBash("  SLEEP 2  ") === true);
assert("not sleep echo", isPureSleepBash("sleep 5 && echo hi") === false);
assert("not ls", isPureSleepBash("ls -la") === false);

const cfg = loadBhDevAssistConfig(BH);
assert("background default off", cfg.runtime?.background?.enabled === false);

const runtime = createRuntime({ root: BH, client: null });
assert("backgroundEnabled false", runtime.backgroundEnabled === false);
assert("no bg_launch when off", !runtime.tools.bh_runtime_bg_launch);
assert("hasActive false", runtime.managers.background.hasActive() === false);
runtime.dispose();

// Fake client launch path
const created = [];
const prompted = [];
const fakeClient = {
  session: {
    async create({ body }) {
      const id = `child_${created.length + 1}`;
      created.push({ body, id });
      return { data: { id } };
    },
    async prompt({ path, body }) {
      prompted.push({ path, body });
      return { data: {} };
    },
    async messages() {
      return {
        data: [
          {
            info: { role: "assistant" },
            parts: [{ type: "text", text: "子任务完成：ok" }],
          },
        ],
      };
    },
  },
};

const bg = createBackgroundManager({ client: fakeClient, pollMs: 50_000 });
assert("no active initially", bg.hasActive() === false);

const launched = await bg.launch({
  parentSessionID: "parent-1",
  prompt: "调研 mall-order 入口",
  agent: "bh-build",
});
assert("launch ok", launched.ok === true);
assert("hasActive after launch", bg.hasActive() === true);
assert("shouldBlockSleep", bg.shouldBlockSleep() === true);
assert("child id", Boolean(launched.childSessionID));

await bg._finalizeTask(launched.taskId, "completed");
assert("not active after complete", bg.hasActive() === false);
const t = bg.get(launched.taskId);
assert("status completed", t?.status === "completed");
assert("woken or pending wake handled", t?.woken === true || bg.hasPendingParentWake() === false);
assert(
  "parent prompted wake",
  prompted.some((p) => p.path?.id === "parent-1"),
);

bg.dispose();
assert("disposed empty", bg.list().length === 0);

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
