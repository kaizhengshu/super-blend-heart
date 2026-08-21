#!/usr/bin/env node
/**
 * bh-batch-topic-lib 单元测
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveTopicContext,
  expandPromptPlaceholders,
  buildWorkflowPrompt,
  syncWorkflowPackFromTopic,
} from "../../.opencode/lib/bh-batch-topic-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TOPIC = "测试任务AAAA-t20260811-64a0";
const CONTINUE_TOPIC = "凯测试跨系统接口任务1-t20260820-656a";

let fail = 0;
const ok = (n, c) => (c ? console.log("  ✓", n) : (console.log("  ✗", n), fail++));

console.log("test-batch-topic-lib\n");

const ctx = resolveTopicContext(root, { topicId: TOPIC });
ok("resolve topic", ctx.ok);
ok("has taskId", ctx.taskId === TOPIC);
ok("has systemIds", ctx.systemIds.length >= 1);

const expanded = expandPromptPlaceholders("dir={{topicDir}} sys={{systemIds}}", ctx);
ok("expand placeholders", expanded.includes("design-docs") && expanded.includes("mall-admin"));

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

console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
