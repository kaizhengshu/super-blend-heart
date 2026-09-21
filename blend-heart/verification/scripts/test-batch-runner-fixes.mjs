#!/usr/bin/env node
/**
 * runtime-load + message extract + completion parse smoke
 * cd blend-heart && node verification/scripts/test-batch-runner-fixes.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  writeRuntimeLoad,
  readRuntimeLoad,
  clearRuntimeLoad,
  resolveEffectiveLoadResult,
  appendLoadResultLog,
} from "../../.opencode/lib/bh-batch-runtime-load-lib.js";
import {
  formatBeijingTime,
  rewriteIsoToBeijing,
} from "../../.opencode/lib/bh-beijing-time-lib.js";
import { resolveBatchLoadResult } from "../../.opencode/lib/bh-batch-load-result-lib.js";
import { resolveMountForPack } from "../../.opencode/lib/bh-pack-mount-lib.js";
import {
  extractAssistantText,
  extractLastAssistantText,
  messageBlob,
  sessionMessagesToChatLog,
  latestCompletedAssistantTurn,
  hasInFlightAssistant,
  hasCompletedToolActivity,
  inFlightToolSummary,
  lastToolSummary,
  agentReplyRows,
  sessionLooksIdle,
  assistantTurnReady,
  isOrphanedAssistant,
  modelAuthErrorMessage,
} from "../../tools/bh-batch-runner/opencode-message-lib.mjs";
import {
  parseBatchCompletion,
  isL1Complete,
  isWelcomeGateText,
  composeCompletionAskPrompt,
  composeRunPrompt,
  RUN_DISCIPLINE_BLOCK,
  SYSTEM_COMPLETION_ASK_PROMPT,
  FORCE_COMPLETE_WORKER_BLOCK,
  DEFAULT_USER_COMPLETION_ASK_PROMPT,
  completionAskReplyState,
  shouldForceEmptyIdle,
  shouldPostCompletionAsk,
  shouldRetryUpstreamSilent,
  formatBatchCompletionOutput,
  extractBatchCompletionJson,
} from "../../tools/bh-batch-runner/opencode-completion-lib.mjs";
import { abortSession, composeExecutionSystem } from "../../tools/bh-batch-runner/opencode.mjs";
import { parseSupervisorJson } from "../../.opencode/lib/bh-agent-lib.js";
import {
  persistBatchRoutedSession,
  isBatchSessionRouted,
} from "../../.opencode/lib/bh-batch-session-bootstrap-lib.js";
import {
  appendRunLog,
  appendRunLogBlock,
  createRunRecord,
  readRun,
  runLogPath,
  touchHeartbeat,
} from "../../.opencode/lib/bh-batch-runs-lib.js";
import os from "node:os";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tmpRun = "run-test-fixes-smoke";

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail++;
  }
}

console.log("test-batch-runner-fixes\n");

// runtime-load
const lr = resolveBatchLoadResult(root, { packId: "superpowers", mode: "pack" });
ok("superpowers core agent", lr.coreSlot?.agent === "bh-superpowers");
ok("mattpocock core agent", resolveBatchLoadResult(root, { packId: "mattpocock", mode: "pack" }).coreSlot?.agent === "bh-mattpocock");
ok("bh-dev-assist core agent", resolveBatchLoadResult(root, { packId: "bh-dev-assist", mode: "pack" }).coreSlot?.agent === "bh-dev-assist");
ok("chat core agent", resolveBatchLoadResult(root, { packId: "chat", mode: "pack" }).coreSlot?.agent === "bh-chat");
ok("mount exposes pack agent", resolveMountForPack(root, "superpowers", "batch-override").agent === "bh-superpowers");
writeRuntimeLoad(root, tmpRun, lr);
const rt = readRuntimeLoad(root);
ok("runtime-load written", rt?.runId === tmpRun);
const eff = resolveEffectiveLoadResult(root);
ok("effective load uses batch", eff.selection?.packId === lr.selection?.packId);
clearRuntimeLoad(root, tmpRun);
ok("runtime-load cleared", readRuntimeLoad(root) == null);

const ide = resolveEffectiveLoadResult(root);
ok("effective load falls back to IDE", ide.selection != null);

/** @type {string[]} */
const logLines = [];
appendLoadResultLog((l) => logLines.push(l), lr);
ok("load log has Chinese pack line", logLines.some((l) => l.includes("装载：")));
ok("load log has skills line", logLines.some((l) => l.includes("技能：")));
ok("load log has no dump json", !logLines.some((l) => l.includes("--- loadResult json ---")));

const promptLr = resolveBatchLoadResult(root, { mode: "guide", agentId: "build" });
const promptLogLines = [];
appendLoadResultLog((l) => promptLogLines.push(l), promptLr);
ok("prompt load log shows real agent", promptLogLines.some((l) => l.includes("入口 build（提示词任务）")));
ok("prompt load log not guide agent", !promptLogLines.some((l) => l.includes("bh-welcome")));

// message extract OC 1.18 content[]
const fixture = [
  {
    info: { role: "assistant" },
    content: [{ type: "text", text: "hello from content array" }],
  },
];
ok("extract content[]", extractAssistantText(fixture).includes("hello from content array"));
ok("messageBlob nested", messageBlob(fixture[0]).length > 0);

const newestFirst = [
  {
    type: "assistant",
    time: { created: 200 },
    content: [{ type: "text", text: "weather reply" }],
  },
  { type: "user", time: { created: 150 }, text: "今天天气怎么样" },
  {
    type: "assistant",
    time: { created: 100 },
    content: [{ type: "text", text: "我是融融，自我介绍" }],
  },
  { type: "user", time: { created: 50 }, text: "你好" },
];
ok(
  "last assistant is newest not oldest",
  extractLastAssistantText(newestFirst) === "weather reply",
);
ok(
  "chat log chronological from newest-first api",
  JSON.stringify(sessionMessagesToChatLog(newestFirst)) ===
    JSON.stringify([
      { role: "user", text: "你好", time: 50 },
      { role: "rongrong", text: "我是融融，自我介绍", time: 100 },
      { role: "user", text: "今天天气怎么样", time: 150 },
      { role: "rongrong", text: "weather reply", time: 200 },
    ]),
);
const ocTurn = [
  { type: "assistant", time: { created: 200, completed: 250 }, content: [{ type: "text", text: "weather reply" }] },
  { type: "user", time: { created: 150 }, text: "今天天气怎么样" },
];
const done = latestCompletedAssistantTurn(ocTurn);
ok("completed assistant after user", done.text === "weather reply" && done.completed > done.userCreated);

const streamErr = [
  {
    type: "assistant",
    time: { created: 220, completed: 230 },
    content: [],
    finish: "error",
    error: { type: "unknown", message: "Invalid opencode/openai-compatible-chat stream event" },
  },
  { type: "user", time: { created: 200 }, text: "早上好" },
];
const errTurn = latestCompletedAssistantTurn(streamErr);
ok("empty stream error still counted", errTurn.finish === "error" && !errTurn.text && /stream event/.test(errTurn.error));

ok(
  "chat log keeps 融融 mentioning start-topic",
  sessionMessagesToChatLog([
    {
      type: "assistant",
      time: { created: 2 },
      content: [{ type: "text", text: "闲聊找我；开题用 /bh-start-topic。" }],
    },
    { type: "user", time: { created: 1 }, text: "你好" },
  ]).some((m) => m.role === "rongrong" && /bh-start-topic/.test(m.text)),
);
ok(
  "chat log drops 融核口播",
  !sessionMessagesToChatLog([
    {
      type: "assistant",
      time: { created: 2 },
      content: [{ type: "text", text: "——融核 · 基座待命——\n你好，我是融核智能助手。" }],
    },
  ]).length,
);

ok(
  "in-flight assistant without completed",
  hasInFlightAssistant([{ type: "assistant", time: { created: 10 }, content: [{ type: "text", text: "我去查下" }] }]),
);
ok(
  "completed assistant is not in-flight",
  !hasInFlightAssistant([
    { type: "assistant", time: { created: 10, completed: 20 }, content: [{ type: "text", text: "好" }] },
  ]),
);

// 孤儿消息（融融聊天后台自愈）：只有 created、无 completed，超阈值不算在途
const orphanStub = {
  type: "assistant",
  time: { created: Date.now() - 120000 },
  content: [],
};
const freshStub = {
  type: "assistant",
  time: { created: Date.now() - 10000 },
  content: [],
};
ok("超时未完成的空壳算孤儿", isOrphanedAssistant(orphanStub, 90000));
ok("未超时的空壳不算孤儿", !isOrphanedAssistant(freshStub, 90000));
ok(
  "error 终态（无 completed）算孤儿",
  isOrphanedAssistant(
    { type: "assistant", time: { created: Date.now() - 5000 }, finish: "error", content: [] },
    90000,
  ),
);
ok("已完成的空壳不算孤儿", !isOrphanedAssistant(
  { type: "assistant", time: { created: Date.now() - 120000, completed: Date.now() - 110000 }, content: [] },
  90000,
));
ok("带阈值：孤儿空壳不算在途", !hasInFlightAssistant([orphanStub], { orphanMs: 90000 }));
ok("带阈值：未超时空壳仍算在途", hasInFlightAssistant([freshStub], { orphanMs: 90000 }));
ok("默认（跑批）语义不变：孤儿空壳仍算在途", hasInFlightAssistant([orphanStub]));
ok("session object status busy", sessionLooksIdle({ status: { type: "busy" } }) === false);
ok("session object status idle", sessionLooksIdle({ status: { type: "idle" } }) === true);
ok(
  "busy turn not ready",
  assistantTurnReady({ hasNewTurn: true, inFlight: false, idle: false, quietLongEnough: true }) === false,
);
ok(
  "idle turn ready",
  assistantTurnReady({ hasNewTurn: true, inFlight: false, idle: true, quietLongEnough: false }) === true,
);
ok(
  "unknown status waits for quiet",
  assistantTurnReady({ hasNewTurn: true, inFlight: false, idle: null, quietLongEnough: false }) === false,
);
ok(
  "unknown status ready after quiet",
  assistantTurnReady({ hasNewTurn: true, inFlight: false, idle: null, quietLongEnough: true }) === true,
);
ok(
  "in-flight never ready even if text grew",
  assistantTurnReady({ hasNewTurn: false, inFlight: true, idle: true, quietLongEnough: true }) === false,
);

const mixedParts = [
  {
    type: "assistant",
    time: { created: 10, completed: 20 },
    finish: "stop",
    content: [
      { type: "reasoning", text: "Here's a thinking process:\nAnalyze the request" },
      { type: "text", text: "热搜文件已写好" },
    ],
  },
];
ok(
  "reasoning plus text keeps only text",
  latestCompletedAssistantTurn(mixedParts).text === "热搜文件已写好" &&
    !latestCompletedAssistantTurn(mixedParts).text.includes("thinking"),
);
ok(
  "extractLastAssistantText ignores reasoning",
  extractLastAssistantText(mixedParts) === "热搜文件已写好",
);

const reasoningOnly = [
  {
    type: "assistant",
    time: { created: 10, completed: 20 },
    finish: "stop",
    content: [{ type: "reasoning", text: "Here's a thinking process" }],
  },
];
ok("reasoning-only completed turn has empty text", latestCompletedAssistantTurn(reasoningOnly).text === "");

const incompleteThink = [
  {
    type: "assistant",
    time: { created: 10 },
    content: [{ type: "text", text: "Here's a thinking process:\nAnalyze" }],
  },
];
ok("uncompleted assistant is not a completed turn", latestCompletedAssistantTurn(incompleteThink).text === "");

const toolLoop = [
  {
    type: "assistant",
    time: { created: 40, completed: 50 },
    finish: "stop",
    content: [{ type: "text", text: "今日热搜.md 已写入" }],
  },
  {
    type: "assistant",
    time: { created: 30, completed: 35 },
    finish: "tool-calls",
    content: [{ type: "tool", tool: "bash", state: { status: "completed" } }],
  },
  {
    type: "assistant",
    time: { created: 20, completed: 25 },
    finish: "stop",
    content: [{ type: "text", text: "Let me check the directory structure and create the needed file." }],
  },
  { type: "user", time: { created: 10 }, text: "写热搜" },
];
ok(
  "latest completed text is final reply not first thinking",
  latestCompletedAssistantTurn(toolLoop).text === "今日热搜.md 已写入",
);

const midTool = [
  {
    type: "assistant",
    time: { created: 30, completed: 35 },
    finish: "tool-calls",
    content: [
      { type: "text", text: "Let me check the directory structure and create the needed file." },
      { type: "tool", tool: "bash", state: { status: "running" } },
    ],
  },
  { type: "user", time: { created: 10 }, text: "写热搜" },
];
ok("tool-calls finish is not final reply text", latestCompletedAssistantTurn(midTool).text === "");
ok("running tool counts as in-flight", hasInFlightAssistant(midTool));

const toolOnly = [
  {
    type: "assistant",
    time: { created: 20, completed: 30 },
    content: [
      {
        type: "tool",
        name: "write",
        state: { status: "completed", input: { path: "DESIGN_CLOSED.md" } },
      },
    ],
  },
  { type: "user", time: { created: 10 }, text: "写收口文件" },
];
ok("tool-only turn is completed activity", hasCompletedToolActivity(toolOnly) === true);
ok("tool-only turn has no final text", latestCompletedAssistantTurn(toolOnly).text === "");

ok(
  "thinking preamble then JSON parses action",
  parseSupervisorJson(
    `Here's a thinking process:\nAnalyze the request\n{"action":"confirm","message":"缺简报"}`,
  )?.action === "confirm",
);
ok(
  "truncated thinking without JSON returns null",
  parseSupervisorJson("Here's a thinking process:\nI need to output ONLY a JSON object with action and message fie") ==
    null,
);

// completion parse
const good = parseBatchCompletion(
  '{"batch_completion":{"completed":true,"summary":"done","artifacts":[]}}',
);
ok("parse completion", good.ok === true && isL1Complete(good.completion));
ok("welcome gate", isWelcomeGateText("请先 /bh-start-topic 开题"));

// bootstrap session
const sid = "sess-test-bootstrap";
persistBatchRoutedSession(root, sid, { agent: "bh-superpowers", pack: "superpowers" });
ok("batch routed session", isBatchSessionRouted(root, sid));
try {
  const state = JSON.parse(
    fs.readFileSync(path.join(root, ".opencode/bh-welcome-session.json"), "utf8"),
  );
  ok("session state agent", state.sessions?.[sid]?.agent === "bh-superpowers");
  delete state.sessions[sid];
  fs.writeFileSync(
    path.join(root, ".opencode/bh-welcome-session.json"),
    JSON.stringify(state, null, 2),
  );
} catch {
  ok("session state agent", false);
}

const tmpHb = fs.mkdtempSync(path.join(os.tmpdir(), "bh-hb-"));
fs.mkdirSync(path.join(tmpHb, "control", "batch"), { recursive: true });
fs.writeFileSync(path.join(tmpHb, "control", "batch", "jobs.yaml"), "jobs_version: 1\njobs: []\n");
const hbRun = createRunRecord(tmpHb, { jobId: "job-hb", status: "running", trigger: "manual" });
const t1 = readRun(tmpHb, hbRun.id)?.lastHeartbeatAt;
await new Promise((r) => setTimeout(r, 25));
touchHeartbeat(tmpHb, hbRun.id);
const t2 = readRun(tmpHb, hbRun.id)?.lastHeartbeatAt;
ok("heartbeat refreshes lastHeartbeatAt", !!t1 && !!t2 && t2 >= t1);
fs.rmSync(tmpHb, { recursive: true, force: true });

const incomplete = parseBatchCompletion(
  '{"batch_completion":{"completed":false,"summary":"still working","open_question":null}}',
);
ok("false is not L1 complete", incomplete.ok && !isL1Complete(incomplete.completion));
const withQ = parseBatchCompletion(
  '{"batch_completion":{"completed":false,"open_question":"用哪个目录?","blocked_reason":"needs_clarification"}}',
);
ok("open_question parsed", withQ.ok && !!withQ.completion.open_question);

const composed = composeCompletionAskPrompt("");
ok("compose uses default user + system JSON", composed.includes(DEFAULT_USER_COMPLETION_ASK_PROMPT) && composed.includes('"batch_completion"'));
const custom = composeCompletionAskPrompt("只问产物在哪");
ok("compose custom user first", custom.startsWith("只问产物在哪") && custom.includes(SYSTEM_COMPLETION_ASK_PROMPT));
const fcAsk = composeCompletionAskPrompt("", { forceComplete: true });
ok("forceComplete appends worker block", fcAsk.includes(FORCE_COMPLETE_WORKER_BLOCK));
ok("default has no forceComplete block", !composed.includes(FORCE_COMPLETE_WORKER_BLOCK));

const dup = `{
  "batch_completion": { "completed": true, "summary": "first", "artifacts": [] }
}
{
  "batch_completion": { "completed": true, "summary": "second", "artifacts": ["a.md"] }
}`;
const dupParsed = parseBatchCompletion(dup);
ok("parse last batch_completion when duplicated", dupParsed.ok && dupParsed.completion.summary === "second");
ok("extract last json object", extractBatchCompletionJson(dup)?.includes('"summary": "second"'));

const waitInFlight = completionAskReplyState({
  awaitingCompletionReply: true,
  inFlight: true,
  turn: { text: '{"batch_completion":{"completed":true}}', completed: 20, userCreated: 10 },
  askBeforeCompleted: 5,
  askBeforeLast: "old work",
});
ok("in-flight completion ask still waits", waitInFlight === "wait");

const waitOldTurn = completionAskReplyState({
  awaitingCompletionReply: true,
  inFlight: false,
  turn: { text: "old work", completed: 5, userCreated: 1 },
  askBeforeCompleted: 5,
  askBeforeLast: "old work",
});
ok("old turn after ask still waits", waitOldTurn === "wait");

const readyParse = completionAskReplyState({
  awaitingCompletionReply: true,
  inFlight: false,
  turn: {
    text: '{"batch_completion":{"completed":true,"summary":"done"}}',
    completed: 30,
    userCreated: 20,
  },
  askBeforeCompleted: 5,
  askBeforeLast: "old work",
});
ok("new completed turn is ready to parse", readyParse === "parse");

ok(
  "first ask may use api idle only with reply ready",
  shouldPostCompletionAsk({
    awaitingCompletionReply: false,
    apiIdle: true,
    idleLongEnough: false,
    replyReady: true,
    askCount: 0,
  }) === true,
);
ok(
  "first ask api idle without reply ready waits",
  shouldPostCompletionAsk({
    awaitingCompletionReply: false,
    apiIdle: true,
    idleLongEnough: false,
    replyReady: false,
    askCount: 0,
  }) === false,
);
ok(
  "second ask cannot use api idle same poll",
  shouldPostCompletionAsk({
    awaitingCompletionReply: false,
    apiIdle: true,
    idleLongEnough: false,
    askCount: 1,
  }) === false,
);
ok(
  "awaiting reply blocks another ask",
  shouldPostCompletionAsk({
    awaitingCompletionReply: true,
    apiIdle: true,
    idleLongEnough: true,
    askCount: 0,
  }) === false,
);
ok(
  "in-flight tool never forced empty_idle (even past floor)",
  shouldForceEmptyIdle({
    inFlight: true,
    hasCompletedToolActivity: false,
    elapsedMs: 600000,
    floorMs: 180000,
  }) === false,
);
ok(
  "true silence before floor does not force empty_idle",
  shouldForceEmptyIdle({
    inFlight: false,
    hasCompletedToolActivity: false,
    elapsedMs: 100000,
    floorMs: 180000,
  }) === false,
);
ok(
  "true silence past floor forces empty_idle",
  shouldForceEmptyIdle({
    inFlight: false,
    hasCompletedToolActivity: false,
    elapsedMs: 180000,
    floorMs: 180000,
  }) === true,
);
ok(
  "completed tool activity but no text never empty_idle",
  shouldForceEmptyIdle({
    inFlight: false,
    hasCompletedToolActivity: true,
    elapsedMs: 600000,
    floorMs: 180000,
  }) === false,
);
ok(
  "run prompt structured: role → task → requirements",
  ["角色与目标", "本次任务", "执行要求"].every((s) =>
    composeRunPrompt("任务").includes(s),
  ),
);
ok(
  "prompt-kind run prompt includes pack-output topic rule",
  (() => {
    const p = composeRunPrompt("任务", { kind: "prompt" });
    return (
      p.includes("落 Pack 产物根必须开题") &&
      p.includes("task-topic.md") &&
      p.includes("topic-progress.md")
    );
  })(),
);
ok(
  "workflow / default run prompt does not include prompt-kind topic rule",
  !composeRunPrompt("任务", { kind: "workflow" }).includes("落 Pack 产物根必须开题") &&
    !composeRunPrompt("任务").includes("落 Pack 产物根必须开题"),
);
ok(
  "run prompt no longer embeds system-injected blocks",
  !composeRunPrompt("任务").includes("【无人值守约束】") &&
    !composeRunPrompt("任务").includes("【批跑运行纪律】"),
);
ok(
  "run prompt env gate as section four with cleaned block",
  (() => {
    const p = composeRunPrompt("任务", {
      envGate:
        "<!-- [bh-env-gate] begin -->\n【本机工具环境】\n可用：mvn\n缺失：MySQL\n- 禁止一切。\n<!-- [bh-env-gate] end -->",
    });
    return (
      p.includes("## 四、本机工具环境") &&
      p.includes("可用：mvn") &&
      !p.includes("bh-env-gate") &&
      !p.includes("【本机工具环境】")
    );
  })(),
);
ok(
  "system standards include run discipline once",
  (() => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-run-prompt-"));
    try {
      fs.mkdirSync(path.join(tmp, "control", "batch"), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, "control", "batch", "execution-standards.md"),
        "# 任务执行规范\n- 禁止调用 question。",
        "utf8",
      );
      const s = composeExecutionSystem(tmp);
      return (
        (s.match(/【批跑运行纪律】/g) || []).length === 1 &&
        s.includes(RUN_DISCIPLINE_BLOCK) &&
        s.includes("禁止调用 question")
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  })(),
);
const abortProbe = await abortSession("http://127.0.0.1:1", "ses_test_no_server");
ok("abortSession unreachable returns false without throw", abortProbe === false);
const toolMsgs = [
  {
    type: "assistant",
    time: { created: 200, completed: 250 },
    content: [
      { type: "text", text: "working" },
      { type: "tool", name: "bash", state: { status: "running" } },
      { type: "tool", name: "read", state: { status: "completed" } },
    ],
  },
];
ok(
  "inFlightToolSummary lists only in-flight tool",
  inFlightToolSummary(toolMsgs) === "bash (running)",
);
const lastTool = lastToolSummary(toolMsgs);
ok(
  "lastToolSummary carries latest tool statuses",
  lastTool.includes("bash:running") && lastTool.includes("read:completed"),
);
const replyMsgs = [
  { type: "assistant", time: { created: 200 }, content: [{ type: "text", text: "还在跑" }] },
  {
    type: "assistant",
    time: { created: 150, completed: 160 },
    content: [
      { type: "text", text: "最新回复" },
      { type: "tool", name: "bash", state: { status: "completed" } },
    ],
  },
  { type: "assistant", time: { created: 100, completed: 120 }, content: [{ type: "text", text: "旧回复" }] },
  { type: "user", time: { created: 50 }, text: "任务" },
];
const replyRows = agentReplyRows(replyMsgs);
ok(
  "agentReplyRows skips unfinished assistant and sorts by time",
  replyRows.length === 3 &&
    replyRows[0].role === "user" &&
    replyRows[0].text === "任务" &&
    replyRows[1].role === "agent" &&
    replyRows[1].text === "旧回复" &&
    replyRows[2].text === "最新回复" &&
    replyRows[2].tools.includes("bash:completed") &&
    !replyRows.some((r) => r.text.includes("还在跑")),
);
ok(
  "agentReplyRows ids are stable",
  replyRows.every((r) => typeof r.id === "string" && r.id.length > 0) &&
    new Set(replyRows.map((r) => r.id)).size === replyRows.length,
);
const liveToolRows = agentReplyRows([
  {
    type: "assistant",
    id: "tool-turn-live",
    time: { created: 300 },
    content: [{
      type: "tool",
      name: "powershell",
      state: {
        status: "running",
        input: { command: "Get-ChildItem" },
        output: "Permission denied",
      },
    }],
  },
]);
ok(
  "agentReplyRows exposes unfinished tool input/output",
  liveToolRows.length === 1 &&
    liveToolRows[0].tools.includes("powershell:running") &&
    liveToolRows[0].tools.includes("Get-ChildItem") &&
    liveToolRows[0].tools.includes("Permission denied"),
);
const deniedToolMessage = [{
  type: "assistant",
  time: { created: 300 },
  content: [{
    type: "tool",
    name: "powershell",
    state: { status: "running", output: "Permission denied" },
  }],
}];
ok(
  "error-looking output does not override a running tool or incomplete assistant",
  hasInFlightAssistant(deniedToolMessage) && !hasCompletedToolActivity(deniedToolMessage),
);
appendRunLog(root, tmpRun, "info", "runner", "hello structured");
appendRunLog(root, tmpRun, "error", "completion", "boom");
const runLogBlob = fs.readFileSync(runLogPath(root, tmpRun), "utf8");
ok(
  "run log structured info line",
  /\[INFO \] \[runner\] hello structured/.test(runLogBlob),
);
ok(
  "run log structured error line",
  /\[ERROR\] \[completion\] boom/.test(runLogBlob),
);
appendRunLogBlock(root, tmpRun, "prompt", "==== 首次调度提示词 ====", "第一行\n第二行\n第三行");
const runLogBlockBlob = fs.readFileSync(runLogPath(root, tmpRun), "utf8");
ok(
  "run log prompt block header",
  runLogBlockBlob.includes("==== 首次调度提示词 ===="),
);
ok(
  "run log prompt block body verbatim",
  runLogBlockBlob.includes("  第一行\n  第二行\n  第三行"),
);
ok(
  "run log prompt block footer",
  runLogBlockBlob.includes("==== 结束 ===="),
);
const formatted = formatBatchCompletionOutput({
  completed: true,
  summary: "done",
  artifacts: ["a.md"],
});
ok(
  "canonical output has one batch_completion",
  (formatted.match(/"batch_completion"/g) || []).length === 1 && formatted.includes("a.md"),
);

ok(
  "UTC ISO formats as Beijing wall clock",
  formatBeijingTime("2026-08-17T05:16:44.559Z") === "2026-08-17 13:16:44",
);
ok(
  "rewriteIsoToBeijing converts log prefix",
  rewriteIsoToBeijing("[2026-08-17T05:14:16.342Z] 开始执行") === "[2026-08-17 13:14:16] 开始执行",
);

// upstream silent retry
ok("upstream silent: zero output past window triggers retry", shouldRetryUpstreamSilent({ zeroOutput: true, elapsedSilentMs: 46000, retries: 0, retryLimit: 1, silentMs: 45000 }) === true);
ok("upstream silent: zero output within window does not retry", shouldRetryUpstreamSilent({ zeroOutput: true, elapsedSilentMs: 44000, retries: 0, retryLimit: 1, silentMs: 45000 }) === false);
ok("upstream silent: non-zero output does not retry", shouldRetryUpstreamSilent({ zeroOutput: false, elapsedSilentMs: 60000, retries: 0, retryLimit: 1, silentMs: 45000 }) === false);
ok("upstream silent: awaiting completion reply does not retry", shouldRetryUpstreamSilent({ zeroOutput: true, awaitingCompletionReply: true, elapsedSilentMs: 60000, retries: 0, retryLimit: 1, silentMs: 45000 }) === false);
ok("upstream silent: awaiting rongrong does not retry", shouldRetryUpstreamSilent({ zeroOutput: true, awaitingWorkerAfterRongrong: true, elapsedSilentMs: 60000, retries: 0, retryLimit: 1, silentMs: 45000 }) === false);
ok("upstream silent: retry limit reached does not retry", shouldRetryUpstreamSilent({ zeroOutput: true, elapsedSilentMs: 60000, retries: 1, retryLimit: 1, silentMs: 45000 }) === false);

// model auth error detection（无人值守认证自愈）
const now = Date.now();
const authMsg = {
  role: "assistant",
  time: { created: now - 1000, completed: now - 500 },
  parts: [],
  finish: "error",
  error: { message: "认证错误!", type: "BadRequestError", code: 401 },
};
const nestedAuthMsg = {
  role: "assistant",
  time: { created: now - 1000, completed: now - 500 },
  parts: [],
  info: { error: { message: "Authentication failed", code: 401 } },
};
const nonAuthMsg = {
  role: "assistant",
  time: { created: now - 1000, completed: now - 500 },
  parts: [],
  finish: "error",
  error: { message: "model timeout", type: "TimeoutError", code: 408 },
};
ok("modelAuthErrorMessage detects APIError 401", modelAuthErrorMessage([{ role: "user", parts: [] }, authMsg]) === "认证错误!");
ok("modelAuthErrorMessage detects nested info error", modelAuthErrorMessage([authMsg, nestedAuthMsg]) === "Authentication failed");
ok("modelAuthErrorMessage ignores non-auth error", modelAuthErrorMessage([authMsg, nonAuthMsg]) === "");
ok("modelAuthErrorMessage ignores empty stream", modelAuthErrorMessage([]) === "");
console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
