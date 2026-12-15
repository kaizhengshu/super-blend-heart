/**
 * Compaction preserve + restore tests (pointer-config based).
 * Run: node verification/scripts/test-bh-compaction-preserve.mjs
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCompactionPreserve } from "../../.opencode/lib/bh-compaction-preserve-runtime.js";
import { createRuntime } from "../../.opencode/lib/bh-dev-runtime/create-runtime.js";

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

const fakeSessionInfo = {
  agent: "bh-superpowers",
  model: { providerID: "provider-x", modelID: "model-y" },
};
const prompted = [];
const fakeClient = {
  session: {
    async get() {
      return { data: { ...fakeSessionInfo } };
    },
    async prompt({ path: p, body }) {
      prompted.push({ path: p, body });
      return { data: {} };
    },
  },
};

const cp = createCompactionPreserve({
  blendHeartRoot: BH,
  client: fakeClient,
});

const built = cp.captureAndBuild("sess-1");
assert(
  "built context",
  Boolean(built?.context?.includes("compaction-preserve")),
);
assert(
  "mentions pointer config or unset",
  /compaction-preserve|control\/compaction-preserve|packs\//.test(
    built.context,
  ) || built.context.includes("yaml"),
);
assert("no topicStage scrape", !built.context.includes("????"));

const output = { context: [] };
await cp.onCompacting({ sessionID: "sess-1" }, output);
assert("pushed context", output.context.length === 1);

const restored = await cp.restore("sess-1", "test");
assert("restore ok", restored.ok === true);
assert(
  "recovery prompt injected",
  prompted.some((p) =>
    String(p.body?.parts?.[0]?.text || "").includes("compaction-restore"),
  ),
);
const recoveryPrompts = prompted.filter((p) =>
  String(p.body?.parts?.[0]?.text || "").includes("compaction-restore"),
);
assert(
  "prompt keeps current agent",
  recoveryPrompts.length > 0 &&
    recoveryPrompts.every((p) => p.body?.agent === "bh-superpowers"),
);
assert(
  "restore is noReply (non-blocking)",
  prompted.some((p) => p.body?.noReply === true),
);
assert(
  "restore part synthetic",
  prompted.some((p) => p.body?.parts?.[0]?.synthetic === true),
);
assert(
  "recovery mentions read",
  prompted.some((p) => /read/i.test(String(p.body?.parts?.[0]?.text || ""))),
);

const cooled = await cp.restore("sess-1", "test-again");
assert("cooldown blocks", cooled.ok === false && cooled.reason === "cooldown");

// 回归：宿主压缩流程 await 本 hook（autocontinue / session.compacted），
// 恢复提示若同步等模型回合，会与宿主 Runner.ensureRunning 互相等待 → opencode 卡死。
// 模拟宿主 Runner：非 noReply 的 prompt 永不 resolve → 旧实现会卡死。
const hangingPrompts = [];
const hangingClient = {
  session: {
    async get() {
      return { data: { ...fakeSessionInfo } };
    },
    prompt({ body }) {
      hangingPrompts.push(body);
      if (body?.noReply === true) return Promise.resolve({ data: {} });
      return new Promise(() => {}); // 永不完结的模型回合
    },
  },
};
const cpHang = createCompactionPreserve({
  blendHeartRoot: BH,
  client: hangingClient,
});
const hangStart = Date.now();
const hangRestored = await cpHang.restore("sess-hang", "test");
assert(
  "restore never waits for a model turn",
  hangRestored.ok === true && Date.now() - hangStart < 5000,
);
assert(
  "restore sends noReply only",
  hangingPrompts.every((b) => b.noReply === true) &&
    hangingPrompts.some((b) => b.agent === "bh-superpowers"),
);
cpHang.dispose();

// 无 session.get（旧宿主）→ 跳过注入，不落无 agent 消息、不改写会话 agent。
const noGetClient = {
  session: {
    async prompt({ path: p, body }) {
      prompted.push({ path: p, body });
      return { data: {} };
    },
  },
};
const cpNoGet = createCompactionPreserve({
  blendHeartRoot: BH,
  client: noGetClient,
});
const noGet = await cpNoGet.restore("sess-noget", "test");
assert(
  "no session.get → skip insert safely",
  noGet.ok === false && noGet.reason === "no-session-agent",
);
assert(
  "no session.get → no prompt call",
  !prompted.some((p) => p.path?.id === "sess-noget"),
);
cpNoGet.dispose();

const cp2 = createCompactionPreserve({
  blendHeartRoot: BH,
  client: fakeClient,
});
cp2.captureAndBuild("sess-2");
const autoOut = { enabled: true };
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

const toasted = [];
const clientWithToast = {
  tui: {
    async showToast({ body }) {
      toasted.push(body);
    },
  },
  session: {
    async get() {
      return { data: { ...fakeSessionInfo } };
    },
    async prompt({ path: p, body }) {
      prompted.push({ path: p, body });
      return { data: {} };
    },
  },
};
const cp3 = createCompactionPreserve({
  blendHeartRoot: BH,
  client: clientWithToast,
});
await cp3.onCompacting({ sessionID: "sess-toast" }, { context: [] });
assert("toast on compacting", toasted.length >= 1);
await cp3.restore("sess-toast", "toast-test");
assert("toast on restore", toasted.length >= 2);
assert(
  "restore toast keeps agent",
  prompted.some(
    (p) =>
      p.path?.id === "sess-toast" &&
      p.body?.noReply === true &&
      p.body?.agent === "bh-superpowers" &&
      String(p.body?.parts?.[0]?.text || "").includes("压缩已恢复"),
  ),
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

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
