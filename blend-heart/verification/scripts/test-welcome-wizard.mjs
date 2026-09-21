#!/usr/bin/env node
/**
 * 开题向导纯逻辑 + initTopic 闭环（不启 OpenCode）
 * Run: node verification/scripts/test-welcome-wizard.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  packNeedsTopicWizard,
  parseTopicNameAnswer,
  parseSystemsAnswer,
  buildSystemsQuestionSpec,
  buildTopicNameQuestionSpec,
  buildIntentQuestionSpec,
  buildContinuePickQuestionSpec,
  buildNewTopicWizardQuestions,
  buildOpenWizardQuestions,
  interpretIntentAnswer,
  interpretOpenWizardBundle,
  matrixHasUserAnswers,
  parseNewTopicBundle,
  resolveTopicAnswerFromMatrix,
  resolveWizardQuestionsByStep,
  WIZARD_STEP,
  SYSTEMS_NONE_DESC,
} from "../../.opencode/lib/bh-welcome-wizard-lib.js";
import { initTopic } from "../../.opencode/lib/bh-topic-contract-lib.js";
import { applyPackRoute } from "../../.opencode/lib/bh-route-lib.js";

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL", msg);
    failed++;
  } else {
    console.log("OK  ", msg);
  }
}

assert(packNeedsTopicWizard("bh-dev-assist") === true, "assist needs wizard");
assert(packNeedsTopicWizard("chat") === false, "chat skips wizard");
assert(packNeedsTopicWizard("mattpocock") === true, "mattpocock needs wizard");

const tn = parseTopicNameAnswer("订单超时优化");
assert(tn.ok && tn.topic === "订单超时优化", "topic parse ok");
assert(!parseTopicNameAnswer("a/b").ok, "topic rejects slash");
assert(!parseTopicNameAnswer("在下方输入题名（推荐）").ok, "reject placeholder");
assert(!parseTopicNameAnswer("在下方输入任务名").ok, "reject old placeholder");
assert(!parseTopicNameAnswer("# 题名无效").ok, "reject error header as topic");
assert(
  !parseTopicNameAnswer("Superpowers — 方案未定、想先想清楚再写码", {
    forbiddenExact: ["Superpowers — 方案未定、想先想清楚再写码"],
  }).ok,
  "reject pack label as topic",
);
assert(
  parseTopicNameAnswer("rwre", { fromTopicSlot: true }).topic === "rwre",
  "task-name slot accepts short lowercase name (rwre)",
);
assert(
  !parseTopicNameAnswer("rwre").ok,
  "non-topic slot still rejects lowercase short code",
);
assert(
  parseTopicNameAnswer("42343", { fromTopicSlot: true }).topic === "42343",
  "task-name slot accepts numeric topic (42343)",
);
assert(
  !parseTopicNameAnswer("42343").ok,
  "non-topic slot still rejects pure numeric",
);

const spec = buildTopicNameQuestionSpec();
assert(spec.custom === true && spec.multiple === false, "topic question shape");
assert(spec.header === "任务名", "topic header");
assert(Array.isArray(spec.options) && spec.options.length === 0, "topic options empty → only input");
assert(
  String(spec.question).includes("例如") || String(spec.question).includes("订单"),
  "examples live in question text",
);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-wiz-"));
fs.mkdirSync(path.join(tmp, "registry"), { recursive: true });
fs.mkdirSync(path.join(tmp, "control"), { recursive: true });
fs.mkdirSync(path.join(tmp, "config"), { recursive: true });
fs.mkdirSync(path.join(tmp, "packs/bh-dev-assist/_template"), { recursive: true });
fs.writeFileSync(
  path.join(tmp, "registry/packs.yaml"),
  `packs_version: 1
packs:
  chat:
    label: chat
    entry: bh-chat
    entry_type: agent
    agent: bh-chat
    output: design-docs/chat
    route_id: "0"
  bh-dev-assist:
    label: assist
    entry: bh-dev-assist
    entry_type: agent
    agent: bh-dev-assist
    output: design-docs/bh-dev-assist
    route_id: "1"
`,
);
fs.writeFileSync(path.join(tmp, "control/pack-load.yaml"), "disabled_packs: []\n");
fs.writeFileSync(
  path.join(tmp, "config/project_map.md"),
  `| 系统 | 路径 | 探索指南 |
|------|------|----------|
| mall-order | ../x | 订单 |
| mall-inv | ../y | 库存 |
`,
);
fs.writeFileSync(
  path.join(tmp, "packs/bh-dev-assist/artifact-seed.yaml"),
  `artifact_seed_version: 1
templates_dir: _template
once:
  - from: clarify.md
    to: clarify.md
`,
);
fs.writeFileSync(
  path.join(tmp, "packs/bh-dev-assist/_template/clarify.md"),
  "# {{topic}}\n",
);

const sys = buildSystemsQuestionSpec(tmp);
assert(!sys.skip && sys.spec.options.length >= 3, "systems from map");
assert(
  sys.spec.options[0].label.includes("暂不确定"),
  "deferred system is first option",
);
const ids = parseSystemsAnswer(
  ["mall-order — 订单", "mall-inv — 库存"],
  sys.spec.options,
);
assert(ids.includes("mall-order") && ids.includes("mall-inv"), "parse multi systems");
const idsCsv = parseSystemsAnswer("mall-order, mall-inv", sys.spec.options);
assert(
  idsCsv.includes("mall-order") && idsCsv.includes("mall-inv"),
  "parse csv systems",
);
assert(
  parseSystemsAnswer(["暂不指定系统"], sys.spec.options).length === 0,
  "none → empty",
);
assert(
  parseSystemsAnswer(
    ["暂不确定（以最终设计文档为准）", "mall-order — 订单"],
    sys.spec.options,
  ).join() === "mall-order",
  "deferred + concrete keeps concrete system",
);
assert(SYSTEMS_NONE_DESC === "_none_", "none sentinel");

const route = applyPackRoute(tmp, "bh-dev-assist");
assert(route.active_pack === "bh-dev-assist", "route assist");
const topic = initTopic(tmp, {
  pack_id: "bh-dev-assist",
  topic: "向导闭环题",
  system_ids: ids,
});
assert(fs.existsSync(topic.contractPath), "contract exists");
assert(fs.existsSync(path.join(topic.dir, "clarify.md")), "seed clarify");
assert(WIZARD_STEP.INTENT === "intent", "step intent");
assert(WIZARD_STEP.CONTINUE_PICK === "continue_pick", "step continue_pick");
assert(WIZARD_STEP.NEW_TOPIC === "new_topic", "step new_topic");

// --- 两步向导：第一轮 INTENT ---
const intent = buildIntentQuestionSpec(tmp);
assert(intent.header === "开发方式", "intent header");
assert(intent.custom === false, "intent no custom");
assert(String(intent.question).includes("第 6 项"), "intent explains host custom item");
assert(
  !intent.options.some((o) => o.label.startsWith("续跑 ")),
  "intent: no continue-topic options",
);
assert(
  intent.options[0].label.startsWith("继续已有任务"),
  "intent: continue menu first",
);
assert(
  intent.options.some((o) => String(o.label).includes("assist")),
  "intent: has pack options",
);

// --- 第二轮续跑：CONTINUE_PICK ---
const pick = buildContinuePickQuestionSpec(tmp);
assert(pick.header === "选择任务", "continue pick header");
assert(pick.custom === true, "continue pick custom");
const contOpts = pick.options.filter((o) => o.label.startsWith("续跑 "));
assert(contOpts.length >= 1, "continue pick lists topics");
assert(
  contOpts.some((o) => o.label.includes(topic.meta.task_id)),
  "continue pick carries task_id",
);

// --- 第二轮新开：NEW_TOPIC ---
const newTopicQs = buildNewTopicWizardQuestions(tmp);
assert(newTopicQs.length >= 2, "new topic bundle has systems+topic");
assert(newTopicQs[0].header === "业务系统", "new topic systems first");
assert(newTopicQs[0].custom === false, "systems no custom");
assert(String(newTopicQs[0].question).includes("请勿选择"), "systems explains host custom item");
assert(String(newTopicQs[0].question).includes("请勿手动输入"), "systems bans manual input");
assert(newTopicQs[newTopicQs.length - 1].header === "任务名", "new topic last = topic");
assert(newTopicQs[0].header === "业务系统", "new topic first = systems");

{
  const menuLabel = intent.options[0].label;
  const v = interpretIntentAnswer(tmp, menuLabel);
  assert(v?.kind === "continue", "interpretIntent: menu → continue");
}
{
  const v = interpretIntentAnswer(tmp, "assist");
  assert(v?.kind === "pack" && v.choice.packId === "bh-dev-assist", "interpretIntent: pack");
}
{
  const v = interpretIntentAnswer(tmp, topic.meta.task_id);
  assert(
    v?.kind === "continue-direct" && v.hit.task_id === topic.meta.task_id,
    "interpretIntent: task_id shortcut",
  );
}

{
  const parsed = parseNewTopicBundle(
    [["mall-order — 订单"], ["测试新题"]],
    tmp,
    { packId: "bh-dev-assist", label: "assist" },
  );
  assert(parsed.ok && parsed.topic === "测试新题", "parseNewTopicBundle ok");
  assert(parsed.system_ids.includes("mall-order"), "parseNewTopicBundle systems");
}
{
  // 回归：任务名槽位里的短小写名（rwre）不得被判成系统短码，系统选择保留。
  const parsed = parseNewTopicBundle(
    [["mall-order — 订单", "mall-inv — 库存"], ["rwre"]],
    tmp,
    { packId: "bh-dev-assist", label: "assist" },
  );
  assert(parsed.ok && parsed.topic === "rwre", "bundle accepts rwre as topic");
  assert(
    parsed.system_ids.includes("mall-order") &&
      parsed.system_ids.includes("mall-inv"),
    "bundle keeps systems when topic is short lowercase",
  );
}

// --- 重问「任务名」单题（bundle 失败后的保留路径）---
{
  const qs = resolveWizardQuestionsByStep(tmp, WIZARD_STEP.TOPIC_NAME);
  assert(qs.length === 1 && qs[0].header === "任务名", "retry step asks only topic name");
}

// --- 旧 bundle 降级（OPEN_BUNDLE）---
const bundle = buildOpenWizardQuestions(tmp);
assert(bundle.length >= 2, "legacy open bundle has pack+topic");
assert(
  !bundle[0].options.some((o) => o.label.startsWith("续跑 ")),
  "legacy bundle q1: no continue topics mixed in",
);

assert(!matrixHasUserAnswers([[], [], []]), "empty matrix = unanswered");
assert(!matrixHasUserAnswers([["Unanswered"], [], []]), "Unanswered ignored");
assert(
  matrixHasUserAnswers([["Superpowers — x"], ["mallgoods"], ["订单优化"]]),
  "filled matrix ok (pack/systems/topic)",
);
const fromLast = resolveTopicAnswerFromMatrix(
  [["Superpowers — x"], ["mallgoods"], ["测试需求1"]],
  {},
);
assert(fromLast.ok && fromLast.topic === "测试需求1", "topic from last row");
const fromLastShort = resolveTopicAnswerFromMatrix(
  [["Superpowers — x"], ["mallgoods"], ["rwre"]],
  {},
);
assert(
  fromLastShort.ok && fromLastShort.topic === "rwre",
  "topic from last row accepts short lowercase name",
);

const tid = topic.meta.task_id;
const contLabel = contOpts.find((o) => o.label.includes(tid)).label;
const menuLabel = intent.options[0].label;
const U = ["Unanswered"];
{
  const v = interpretOpenWizardBundle([[tid], U, U], tmp);
  assert(
    v.kind === "continue-direct" && v.hit.task_id === tid,
    "legacy interpret: task_id → continue-direct",
  );
}
{
  const v = interpretOpenWizardBundle([[contLabel], U, U], tmp);
  assert(
    v.kind === "continue-direct" && v.hit.task_id === tid,
    "legacy interpret: continue label → continue-direct",
  );
}
{
  const v = interpretOpenWizardBundle([[menuLabel], U, [tid]], tmp);
  assert(
    v.kind === "continue-direct" && v.hit.task_id === tid,
    "legacy interpret: menu + topic cell ID",
  );
}
{
  const v = interpretOpenWizardBundle([[menuLabel], U, U], tmp);
  assert(v.kind === "continue-menu", "legacy interpret: menu only → continue-menu");
}
{
  const v = interpretOpenWizardBundle([["assist"], U, ["我的新任务"]], tmp);
  assert(
    v.kind === "pack" && v.choice.packId === "bh-dev-assist",
    "legacy interpret: pack + new topic",
  );
}

if (failed) process.exit(1);
console.log("test-welcome-wizard: OK");
