#!/usr/bin/env node
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import {
  QUESTION_BRIDGE_PROMPT,
  QUESTION_BRIDGE_SYSTEM,
  QUESTION_BRIDGE_TOOLS,
  HOST_ASK_TOTAL_BUDGET_MS,
  buildHostAppliedSpeech,
  buildHostOpenBoot,
  looksLikePackReadySpeech,
  tryHostQuestionAsk,
} from "../../.opencode/lib/bh-host-boot-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL", msg);
    failed++;
  } else {
    console.log("OK  ", msg);
  }
}

const boot = buildHostOpenBoot(ROOT);
assert(boot.spokenExact.includes("融核"), "spoken");
assert(boot.spokenExact.includes("基座待命"), "intro 基座待命");
assert(boot.spokenExact.includes("续跑") || boot.spokenExact.includes("开发方式"), "intro leads into wizard");
assert(boot.questions.length === 1, "cold start: single INTENT question");
assert(boot.questions[0].header === "开发方式", "q1 intent");
assert(boot.questions[0].custom === false, "intent no custom");
assert(
  !boot.questions[0].options.some((o) => o.label.startsWith("续跑 ")),
  "intent no continue-topic list",
);
assert(
  boot.questions[0].options[0].label.startsWith("继续已有任务"),
  "intent has continue menu",
);

const pickBoot = buildHostOpenBoot(ROOT, { step: "continue_pick" });
assert(pickBoot.questions.length === 1, "continue pick: single question");
assert(pickBoot.questions[0].header === "选择任务", "continue pick header");
assert(pickBoot.questions[0].custom === true, "continue pick custom");

const newBoot = buildHostOpenBoot(ROOT, { step: "new_topic" });
assert(newBoot.questions.length >= 2, "new topic: systems + topic");
assert(
  newBoot.questions[newBoot.questions.length - 1].header === "任务名",
  "new topic last = topic",
);

assert(
  (QUESTION_BRIDGE_PROMPT.includes("开始任务") ||
    QUESTION_BRIDGE_PROMPT.includes("融核启动")) &&
    !QUESTION_BRIDGE_PROMPT.toLowerCase().includes("question") &&
    !QUESTION_BRIDGE_PROMPT.includes("宿主"),
  "bridge prompt is human-facing",
);
assert(
  QUESTION_BRIDGE_SYSTEM.includes("question") &&
    QUESTION_BRIDGE_SYSTEM.includes("开始任务"),
  "bridge system carries tool instruction",
);
assert(QUESTION_BRIDGE_TOOLS.question === true, "tools allow question");
assert(
  QUESTION_BRIDGE_TOOLS.bash === undefined,
  "tools must not deny bash (avoid sticky session permission)",
);
assert(
  QUESTION_BRIDGE_TOOLS.bh_choose_route === undefined,
  "tools must not deny choose_route (avoid sticky session permission)",
);
assert(QUESTION_BRIDGE_SYSTEM.includes("禁长思考"), "bridge system bans long think");

const speech = buildHostAppliedSpeech(
  {
    active_pack: "superpowers",
    packId: "superpowers",
    agent: "bh-superpowers",
    label: "Superpowers",
  },
  ROOT,
  {
    topic: "订单优化",
    task_id: "订单优化-t20260806-abcd",
    rel: "design-docs/superpowers/订单优化-t20260806-abcd",
    system_ids: ["mallgoods"],
  },
);
assert(speech.includes("开题决议：已锁定"), "host speech lock");
assert(speech.includes("订单优化"), "host speech topic");
assert(speech.includes("本题档案"), "structured topic heading");
assert(speech.includes("本机已登记业务系统"), "structured systems heading");
assert(/\n\n/.test(speech), "keeps blank lines for structure");
assert(!speech.includes("对人必说"), "no model stage-2 framing");

const continueSpeech = buildHostAppliedSpeech(
  {
    kind: "continue",
    active_pack: "superpowers",
    packId: "superpowers",
    agent: "bh-superpowers",
    label: "Superpowers — 方案未定、想先想清楚再写码",
    topic: "测试任务AAAA",
    task_id: "测试任务AAAA-t20260811-64a0",
    rel: "../design-docs/superpowers/测试任务AAAA-t20260811-64a0",
    contract:
      "../design-docs/superpowers/测试任务AAAA-t20260811-64a0/task-topic.md",
    previous_pack: "bh-dev-assist",
  },
  ROOT,
);
assert(continueSpeech.includes("续跑决议：已锁定"), "continue speech lock");
assert(
  looksLikePackReadySpeech(continueSpeech),
  "continue speech matches pack-ready detector",
);
assert(continueSpeech.includes("task-topic.md"), "continue speech contract");
assert(
  continueSpeech.includes("技能树") || continueSpeech.includes("Superpowers"),
  "continue speech has pack welcome-after",
);
assert(!continueSpeech.includes("左下角"), "continue speech no manual switch");
assert(!continueSpeech.includes("bh_switch_agent"), "continue speech no tool leak");
assert(!looksLikePackReadySpeech("请选择实现方式：TDD / 直接改"), "random ask is not ready");

const ask = await tryHostQuestionAsk(null, null, "ses_x", boot.questions);
assert(ask.ok === false, "ask api absent without server");
assert(HOST_ASK_TOTAL_BUDGET_MS <= 350, "host ask has bounded total budget");

const slowServer = http.createServer((_req, res) => {
  setTimeout(() => {
    res.writeHead(404, { "content-type": "application/json" });
    res.end("{}");
  }, 1000);
});
await new Promise((resolve) => slowServer.listen(0, "127.0.0.1", resolve));
try {
  const slowUrl = `http://127.0.0.1:${slowServer.address().port}`;
  const started = Date.now();
  const bounded = await tryHostQuestionAsk(null, slowUrl, "ses_slow", boot.questions);
  const elapsed = Date.now() - started;
  assert(!bounded.ok && elapsed < 700, "slow host probe respects total budget");
  const cachedAt = Date.now();
  const cached = await tryHostQuestionAsk(null, slowUrl, "ses_slow_2", boot.questions);
  assert(
    cached.method === "cached-unavailable" && Date.now() - cachedAt < 100,
    "slow host miss is cached",
  );
} finally {
  slowServer.close();
}

if (failed) process.exit(1);
console.log("test-host-boot-lib: OK");
