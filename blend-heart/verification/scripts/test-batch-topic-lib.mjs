#!/usr/bin/env node
/**
 * bh-batch-topic-lib 单元测
 * 动态选取工作区现存 superpowers 题目（删除/新增不破坏本测试）。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  backfillRunCreatedTopics,
  resolveTopicContext,
  expandPromptPlaceholders,
  buildWorkflowPrompt,
  listTopicDirs,
  syncWorkflowPackFromTopic,
} from "../../.opencode/lib/bh-batch-topic-lib.js";
import { listTopicsNewestFirst } from "../../.opencode/lib/bh-topic-contract-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const candidates = (listTopicsNewestFirst(root, { limit: 80 }) || []).filter(
  (t) => t.pack_id === "superpowers" && t.contract_ok,
);
// 优先选取至少含一个业务系统的题目（expand placeholders 需断言 systemIds）
let TOPIC = "";
for (const t of candidates) {
  const c = resolveTopicContext(root, { topicId: t.task_id });
  if (c.ok && c.systemIds.length > 0) {
    TOPIC = t.task_id;
    break;
  }
}
const CONTINUE_TOPIC = candidates.find((t) => t.task_id !== TOPIC)?.task_id || TOPIC;

let fail = 0;
const ok = (n, c) => (c ? console.log("  ✓", n) : (console.log("  ✗", n), fail++));

console.log("test-batch-topic-lib\n");

if (!TOPIC) {
  ok("至少存在一个 superpowers 题目", false);
  console.log("\nFAIL 1");
  process.exit(1);
}

const ctx = resolveTopicContext(root, { topicId: TOPIC });
ok("resolve topic", ctx.ok);
ok("has taskId", ctx.taskId === TOPIC);
ok("has systemIds", ctx.systemIds.length >= 1);

const expanded = expandPromptPlaceholders("dir={{topicDir}} sys={{systemIds}}", ctx);
ok(
  "expand placeholders",
  expanded.includes("design-docs") && expanded.includes(ctx.systemIds[0]),
);

const prompt = buildWorkflowPrompt(
  root,
  {
    kind: "workflow",
    packId: "superpowers",
    prompt: "work on {{topicProgressPath}}",
  },
  TOPIC,
);
ok("buildWorkflowPrompt", prompt.includes("topic-progress.md"));

const continuePrompt = buildWorkflowPrompt(
  root,
  {
    kind: "workflow",
    packId: "superpowers",
    prompt: "续跑本题：读 topic-progress.md，按 next 推进并更新进度。",
  },
  CONTINUE_TOPIC,
);
ok(
  "buildWorkflowPrompt injects topic context without placeholders",
  continuePrompt.includes(
    `design-docs/superpowers/${CONTINUE_TOPIC}/topic-progress.md`,
  ) &&
    continuePrompt.includes(
      `design-docs/superpowers/${CONTINUE_TOPIC}/task-topic.md`,
    ) &&
    continuePrompt.includes(CONTINUE_TOPIC),
);

const wrongPack = resolveTopicContext(root, { topicId: TOPIC, packId: "bh-dev-assist" });
ok("pack hint fallback", wrongPack.ok && wrongPack.packId === "superpowers");

const synced = syncWorkflowPackFromTopic(root, {
  kind: "workflow",
  packId: "bh-dev-assist",
  topicId: TOPIC,
});
ok("sync pack from topic", synced.ok && synced.job.packId === "superpowers");

const missing = syncWorkflowPackFromTopic(root, {
  kind: "workflow",
  packId: "bh-dev-assist",
  topicId: "nonexistent-topic-id-xyz",
});
ok("sync rejects missing topic", !missing.ok && missing.errors?.[0]?.code === "J12");

// —— 跑批自动补契约：本次运行新建且缺契约的题目录 → task-topic.md + topic-progress.md ——
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-backfill-"));
fs.mkdirSync(path.join(tmp, "registry"), { recursive: true });
fs.mkdirSync(path.join(tmp, "control"), { recursive: true });
fs.mkdirSync(path.join(tmp, "config"), { recursive: true });
fs.writeFileSync(
  path.join(tmp, "registry/packs.yaml"),
  `
packs_version: 1
common_skills: []
packs:
  bh-dev-assist:
    entry: x
    entry_type: agent
    output: design-docs/bh-dev-assist
    skills: []
    route_id: "1"
`,
  "utf8",
);
fs.writeFileSync(
  path.join(tmp, "control/pack-load.yaml"),
  "disabled_packs: []\n",
  "utf8",
);
fs.mkdirSync(path.join(tmp, "config"), { recursive: true });
fs.writeFileSync(
  path.join(tmp, "config/project_map.md"),
  "| 系统ID | 系统名 |\n|--------|--------|\n| mallgoods | 商品 |\n",
  "utf8",
);
const backfillRoot = tmp;
const backfillOut = path.join(backfillRoot, "design-docs", "bh-dev-assist");
fs.mkdirSync(backfillOut, { recursive: true });

const existing = path.join(backfillOut, "既有题");
fs.mkdirSync(existing, { recursive: true });
fs.writeFileSync(path.join(existing, "task-topic.md"), "---\ntask_id: 既有题\ntopic: 既有题\npack_id: bh-dev-assist\n---\n", "utf8");
const beforeDirs = listTopicDirs(backfillRoot);
ok("listTopicDirs sees existing dir", beforeDirs.has(existing));

// 模拟本次运行新建的残留目录（无契约）与有契约但无账本的目录
const fresh = path.join(backfillOut, "批跑新落");
fs.mkdirSync(fresh, { recursive: true });
const partial = path.join(backfillOut, "有契约无账本");
fs.mkdirSync(partial, { recursive: true });
fs.writeFileSync(path.join(partial, "task-topic.md"), "---\ntask_id: 有契约无账本\ntopic: 有契约无账本\npack_id: bh-dev-assist\n---\n", "utf8");

const backfilled = backfillRunCreatedTopics(backfillRoot, { before: beforeDirs });
ok(
  "backfill writes task-topic.md + topic-progress.md for fresh dir",
  fs.existsSync(path.join(fresh, "task-topic.md")) &&
    fs.existsSync(path.join(fresh, "topic-progress.md")),
);
ok(
  "backfill seeds progress for contract-only dir",
  fs.existsSync(path.join(partial, "topic-progress.md")),
);
ok("backfill reports created entry", backfilled.length >= 1 && backfilled[0].packId === "bh-dev-assist");
ok(
  "backfill skips dirs that existed before run",
  !fs.existsSync(path.join(existing, "topic-progress.md")) &&
    fs.readFileSync(path.join(existing, "task-topic.md"), "utf8").includes("既有题"),
);
const again = backfillRunCreatedTopics(backfillRoot, { before: beforeDirs });
ok("backfill idempotent", again.filter((b) => b.topic === "批跑新落").length === 0);

console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
