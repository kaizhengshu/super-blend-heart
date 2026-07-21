/**
 * Compaction preserve + restore tests.
 * Run: node verification/scripts/test-bh-compaction-preserve.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTopicStageManager } from "../../.opencode/lib/bh-dev-runtime/topic-stage-manager.js";
import { createCompactionPreserve } from "../../.opencode/lib/bh-dev-runtime/compaction-preserve.js";
import { createRuntime } from "../../.opencode/lib/bh-dev-runtime/create-runtime.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BH = path.resolve(__dirname, "../..");
const FIX = `_compaction-${Date.now()}`;
const topicDir = path.resolve(BH, "../design-docs/bh-dev-assist", FIX);

let failed = 0;
function assert(name, cond) {
  if (cond) console.log(`ok  ${name}`);
  else {
    console.error(`FAIL ${name}`);
    failed += 1;
  }
}

try {
  fs.mkdirSync(topicDir, { recursive: true });
  fs.writeFileSync(
    path.join(topicDir, "agent_status.json"),
    JSON.stringify(
      {
        workflow: "bh-dev-assist",
        topic: FIX,
        stage: "execute",
        active_system: "mall-order",
        next_agent: "bh-build",
      },
      null,
      2,
    ) + "\n",
  );
  fs.writeFileSync(
    path.join(topicDir, "plan.md"),
    `# ${FIX}\n\n## 待办\n\n- [ ] 1. 改库存\n- [x] 2. 已做\n- [ ] 3. 验收\n`,
    "utf8",
  );

  const prompted = [];
  const switched = [];
  const fakeClient = {
    session: {
      async prompt({ path: p, body }) {
        prompted.push({ path: p, body });
        return { data: {} };
      },
    },
  };
  async function fakeSwitch(_client, agent, opts) {
    switched.push({ agent, opts });
    return { ok: true, method: "fake" };
  }

  const mgr = createTopicStageManager(BH);
  const cp = createCompactionPreserve({
    topicStage: mgr,
    client: fakeClient,
    switchPrimaryAgent: fakeSwitch,
    root: BH,
  });

  const built = cp.captureAndBuild("sess-1");
  assert("built context", Boolean(built?.context?.includes("compaction-preserve")));
  assert("includes stage", built.context.includes("execute"));
  assert("includes open todo", built.context.includes("改库存"));
  assert(
    "checkpoint file",
    fs.existsSync(path.join(topicDir, "compaction-checkpoint.json")),
  );

  const output = { context: [] };
  await cp.onCompacting({ sessionID: "sess-1" }, output);
  assert("pushed context", output.context.length === 1);

  const restored = await cp.restore("sess-1", "test");
  assert("restore ok", restored.ok === true);
  assert("switched to bh-build", switched.some((s) => s.agent === "bh-build"));
  assert(
    "recovery prompt injected",
    prompted.some((p) =>
      String(p.body?.parts?.[0]?.text || "").includes("compaction-restore"),
    ),
  );

  const cooled = await cp.restore("sess-1", "test-again");
  assert("cooldown blocks", cooled.ok === false && cooled.reason === "cooldown");

  const autoOut = { enabled: true };
  // bypass cooldown by disposing and new manager... use different session
  const cp2 = createCompactionPreserve({
    topicStage: mgr,
    client: fakeClient,
    switchPrimaryAgent: fakeSwitch,
    root: BH,
  });
  cp2.captureAndBuild("sess-2");
  await cp2.onAutocontinue({ sessionID: "sess-2" }, autoOut);
  assert("autocontinue keeps enabled", autoOut.enabled === true);
  assert(
    "autocontinue restored",
    prompted.some(
      (p) =>
        p.path?.id === "sess-2" &&
        String(p.body?.parts?.[0]?.text || "").includes("compaction-restore"),
    ),
  );

  // toast calls should not throw when tui missing
  const toasted = [];
  const clientWithToast = {
    tui: {
      async showToast({ body }) {
        toasted.push(body);
      },
    },
    session: {
      async prompt({ path: p, body }) {
        prompted.push({ path: p, body });
        return { data: {} };
      },
    },
  };
  const cp3 = createCompactionPreserve({
    topicStage: mgr,
    client: clientWithToast,
    switchPrimaryAgent: fakeSwitch,
    root: BH,
  });
  await cp3.onCompacting({ sessionID: "sess-toast" }, { context: [] });
  assert(
    "toast on compacting",
    toasted.some((t) => String(t.title || "").includes("压缩")),
  );
  await cp3.restore("sess-toast", "toast-test");
  assert(
    "toast on restore",
    toasted.some((t) => String(t.title || "").includes("恢复")),
  );
  cp3.dispose();

  const runtime = createRuntime({ root: BH, client: null });
  assert(
    "compacting hook",
    typeof runtime.hooks["experimental.session.compacting"] === "function",
  );
  assert(
    "autocontinue hook",
    typeof runtime.hooks["experimental.compaction.autocontinue"] === "function",
  );
  runtime.dispose();
  cp.dispose();
  cp2.dispose();
} finally {
  fs.rmSync(topicDir, { recursive: true, force: true });
}

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
