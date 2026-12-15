#!/usr/bin/env node
/**
 * 冷启动 / 正式开题 / 自由战斗 / 开工命令：盘上契约（无需 serve）
 *   cd blend-heart && node verification/scripts/test-welcome-flow-policy.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPhase1BootPayload } from "../../.opencode/lib/bh-route-lib.js";
import { resolveGuideMount } from "../../.opencode/lib/bh-pack-mount-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CMD = path.join(ROOT, ".opencode/commands");
const PLUGIN = path.join(ROOT, ".opencode/plugins/bh-session-welcome.js");

assert.ok(
  fs.existsSync(path.join(CMD, "bh-start-topic.md")),
  "bh-start-topic command missing",
);
assert.ok(
  !fs.existsSync(path.join(CMD, "bh-dev-assist-start-work.md")),
  "retired start-work command must remain absent",
);
for (const [name, label] of [["bh-new-topic.md", "bh-new-topic"], ["bh-resume-topic.md", "bh-resume-topic"]]) {
  const file = path.join(CMD, name);
  assert.ok(fs.existsSync(file), `${label} shortcut command missing`);
  const body = fs.readFileSync(file, "utf8");
  assert.match(body, /bh-start-topic/, `${label} must route through canonical start command`);
  assert.match(body, /agent:\s*bh-welcome/);
}
const startWorkMd = path.join(CMD, "bh-start-work.md");
if (fs.existsSync(startWorkMd)) {
  const alias = fs.readFileSync(startWorkMd, "utf8");
  assert.match(alias, /bh-start-topic/, "legacy bh-start-work must redirect to bh-start-topic");
  assert.match(alias, /agent:\s*bh-welcome/);
}

const plugin = fs.readFileSync(PLUGIN, "utf8");
assert.match(plugin, /FREE_COMBAT_AGENT\s*=\s*"build"/);
assert.match(plugin, /START_TOPIC_BLOCKED/);
assert.match(plugin, /tryFreeCombatToBuild/);
assert.match(plugin, /handleStartTopicCommand/);
assert.match(plugin, /bh-resume-topic/);
assert.match(plugin, /bh-new-topic/);
assert.match(plugin, /开发作业模式「/);
assert.ok(
  !/冷启动.*立刻调用 question|force question on cold start/i.test(plugin),
  "plugin must not document cold-start force-question",
);

const oc = JSON.parse(
  fs.readFileSync(path.join(ROOT, ".opencode/opencode.json"), "utf8"),
);
assert.equal(oc.default_agent, "build", "cold start default_agent is OpenCode build");
assert.match(plugin, /handleStartTopicCommand/);
assert.match(plugin, /postSpokenViaV1/);
assert.match(plugin, /restore-only/);
assert.doesNotMatch(
  plugin,
  /基座待命 · 输入 \/bh-start-topic 开始任务/,
);
assert.match(plugin, /toastColdStartOnce\(client, "融核启动"/);

assert.match(plugin, /startTopicHandleInFlight/);
assert.match(plugin, /postStartTopicStandbySpeech/);
const startTopicFn = plugin.match(
  /async function handleStartTopicCommand[\s\S]*?^async function tryFreeCombatToBuild/m,
);
assert.ok(startTopicFn, "handleStartTopicCommand present");
assert.match(startTopicFn[0], /startTopicHandleInFlight/);
assert.match(startTopicFn[0], /switchToGuideAgent/);
assert.match(startTopicFn[0], /postStartTopicStandbySpeech/);
assert.match(startTopicFn[0], /fireOpenQuestionBridge/);
// 口播同步占坑后异步贴，桥接不等待落盘
assert.match(startTopicFn[0], /bootPosted\.add\(sessionID\)/);
assert.match(startTopicFn[0], /void postStartTopicStandbySpeech/);
assert.match(startTopicFn[0], /void switchToGuideAgent/);

// 回归：首次 /bh-start-topic 的所有桥接路径都必须挂 10s 自动重试。
// 曾只有 postText 成功路径挂重试：同回合改写（TUI 主路径）与桥接失败（HTTP/admitted 主路径）
// 在模型未在时限内调 question 时会静默无弹窗，表现为“第一次没拉起选择，第二次才拉起”。
const bridgeFn = plugin.match(
  /async function fireOpenQuestionBridge[\s\S]*?^function scheduleBridgeRetry/m,
);
assert.ok(bridgeFn, "fireOpenQuestionBridge present");
assert.match(
  bridgeFn[0],
  /void switchToGuideAgent\(client, sessionID, serverUrl, root\);\s*scheduleBridgeRetry/,
  "same-turn-rewrite (skipPrompt) path must schedule bridge retry",
);
assert.ok(
  (bridgeFn[0].match(/scheduleBridgeRetry\(client, directory, serverUrl, sessionID, step\)/g) || [])
    .length >= 2,
  "fireOpenQuestionBridge must schedule retry on both skipPrompt and postText paths",
);
assert.match(
  plugin,
  /function ensureStartTopicWatchdog\(sessionID\)/,
  "armed-without-handle paths must have a first-run watchdog",
);
assert.ok(
  (plugin.match(/ensureStartTopicWatchdog\(sessionID\)/g) || []).length >= 5,
  "watchdog must be wired into helper + admitted + message.updated + chat.params + skip-rearm",
);
assert.match(
  plugin,
  /const bridgeRetryStep = new Map\(\)/,
  "scheduleBridgeRetry must dedupe per wizard step (same-step multi-hook concurrency)",
);

const bootFn = plugin.match(
  /async function bootstrapTuiWelcome[\s\S]*?^function isPackMenuAnswer/m,
);
assert.ok(bootFn, "bootstrapTuiWelcome present");
assert.match(bootFn[0], /restore-only/);
assert.match(bootFn[0], /toastColdStartOnce/);
assert.match(bootFn[0], /融核启动/);
assert.ok(
  !bootFn[0].includes("ensureWelcomeGuide"),
  "cold start bootstrap must not ensureWelcomeGuide",
);

const createdHook = plugin.match(
  /event\.type === "session\.created"[\s\S]*?event\.type === "server\.connected"/,
);
assert.ok(createdHook, "session.created hook present");
assert.ok(
  !createdHook[0].includes("ensureWelcomeGuide"),
  "session.created must not ensureWelcomeGuide",
);

const idleHook = plugin.match(
  /event\.type === "session\.idle"[\s\S]*?event\.type === "message\.updated"/,
);
assert.ok(idleHook, "session.idle hook present");
assert.ok(
  !idleHook[0].includes("ensureWelcomeGuide"),
  "session.idle must not ensureWelcomeGuide",
);

// 回归：reload 恢复不得走 Tab/Ctrl+. 循环——finalize 已把底栏切到入口 Agent，
// 此时 fromAgent=welcome 是过期猜测，cycle 会从真实位置跳偏（实机 bh-superpowers → bh-rongrong）。
const restoreFn = plugin.match(
  /async function tryRestoreAfterReload[\s\S]*?^async function bootstrapTuiWelcome/m,
);
assert.ok(restoreFn, "tryRestoreAfterReload present");
assert.match(
  restoreFn[0],
  /\{ allowCycle: false \}/,
  "tryRestoreAfterReload must not blind-cycle (allowCycle must be false)",
);
assert.ok(
  !restoreFn[0].includes("allowCycle: true"),
  "tryRestoreAfterReload must never allow agent.cycle",
);

// 回归：bindSessionTopic 落盘入口 Agent 取 Pack 登记（packs.yaml → agent），
// 不得在建题时刻被 pinned 的 bh-welcome 覆盖（否则冷启动会把会话钉回 welcome）。
const bindFn = plugin.match(
  /function bindSessionTopic[\s\S]*?^function hydrateRouted/m,
);
assert.ok(bindFn, "bindSessionTopic present");
assert.match(
  bindFn[0],
  /buildRoutesFromPacks\(root\)\[pack\]\?\.agent/,
  "bindSessionTopic must persist pack entry agent from registry",
);

// 回归：bundle 任务名无效时只重问「任务名」，业务系统保留，
// 不得整题 bundle 重弹（实机：rwre 被误判短码后系统页再次弹出）。
const bundleRetry = plugin.match(
  /async function applyNewTopicWizardFromMatrix[\s\S]*?^async function applyOpenWizardBundle/m,
);
assert.ok(bundleRetry, "applyNewTopicWizardFromMatrix present");
assert.match(
  bundleRetry[0],
  /step: WIZARD_STEP\.TOPIC_NAME/,
  "invalid topic must retry topic-name step only",
);
assert.match(
  bundleRetry[0],
  /system_ids: systemsHint/,
  "topic retry must preserve systems selection",
);

// 回归：单题「任务名」重答后直接落题（携带已选系统），不回系统步。
const topicStep = plugin.match(
  /async function handleWizardProgress[\s\S]*?^async function latestExplicitPackChoiceText/m,
);
assert.ok(topicStep, "handleWizardProgress present");
assert.match(
  topicStep[0],
  /Array\.isArray\(w\.system_ids\)/,
  "topic-name retry must finalize with preserved systems",
);

const ensureFn = plugin.match(
  /async function ensureWelcomeGuide[\s\S]*?^async function postRoutePrompt/m,
);
assert.ok(ensureFn, "ensureWelcomeGuide present");
assert.match(
  ensureFn[0],
  /!startTopicArmed\.has\(sessionID\)/,
  "ensureWelcomeGuide no-ops unless start-topic armed",
);

const payload = buildPhase1BootPayload(ROOT);
assert.ok(
  payload.spokenExact.includes("基座待命"),
  "intro must say 基座待命",
);
assert.ok(
  payload.spokenExact.includes("续跑") ||
    payload.spokenExact.includes("开发方式"),
  "intro leads into wizard",
);
assert.ok(
  !payload.spokenExact.includes("正式开题") &&
    !payload.spokenExact.includes("弹窗"),
  "intro avoids 开题/弹窗 wording",
);
assert.ok(
  !String(payload.userPrompt || "").includes("立刻调用 question"),
  "cold-start userPrompt must not force question",
);

// 回归：sessionHasSpokenGuide 必须认当前 welcome-boot 正文（不含 /bh-start-topic），
// 否则 verifyLanded 会把刚贴出的口播判成未落盘并重试，导致「基座待命」连续多份。
const spokenGuideFn = plugin.match(
  /async function sessionHasSpokenGuide[\s\S]*?^}/m,
);
assert.ok(spokenGuideFn, "sessionHasSpokenGuide present");
assert.match(
  spokenGuideFn[0],
  /!blobLooksLikeGuide\(blob\)\s*&&\s*!blobLooksLikeWelcomeIntro\(blob\)/,
  "sessionHasSpokenGuide must accept current guide speech without /bh-start-topic",
);

const mount = resolveGuideMount(ROOT);
assert.notEqual(mount.include_local, false);
assert.ok(
  (mount.paths || []).some((p) => String(p).replace(/\\/g, "/").includes("skills/local")),
  "guide mount includes skills/local",
);

assert.match(plugin, /armStartTopicInFlight/);
const paramsIdx = plugin.indexOf('"chat.params"');
const paramsSlice = plugin.slice(paramsIdx, paramsIdx + 5000);
assert.ok(
  paramsSlice.includes("armStartTopicInFlight"),
  "chat.params calls armStartTopicInFlight",
);
assert.ok(
  !paramsSlice.includes("handleStartTopicCommand"),
  "chat.params must not call handleStartTopicCommand (arm-only; single-flight elsewhere)",
);
const msgUpdatedIdx = plugin.indexOf('event.type === "message.updated"');
assert.ok(msgUpdatedIdx > 0, "message.updated hook present");
const msgUpdatedSlice = plugin.slice(msgUpdatedIdx, msgUpdatedIdx + 2500);
assert.ok(
  msgUpdatedSlice.includes("armStartTopicInFlight"),
  "message.updated arms start-topic",
);
assert.ok(
  !msgUpdatedSlice.includes("handleStartTopicCommand"),
  "message.updated must not call handleStartTopicCommand",
);
assert.ok(
  !/await new Promise\(\(r\) => setTimeout\(r, 800\)\)/.test(plugin),
  "start-topic admitted path must not sleep 800ms",
);
assert.match(
  plugin,
  /HTTP 默认 Build，武装后仍要灌 question 令/,
  "chat.params injects question system after HTTP start-topic arm",
);

// 回归：宿主直弹的 question.replied 在 OpenCode V2 事件里可能只有 requestID，
// 没有 sessionID。必须像 rejected 一样用 wizardQuestionId 反查会话，否则最后一题
// 已提交却不会落题，随后又被当成未完成 question 卡住。
const questionReplyStart = plugin.indexOf('&& /replied/i.test(String(event.type || ""))');
const questionReplyEnd = plugin.indexOf("// question 被拒", questionReplyStart);
const questionReplyHook = plugin.slice(questionReplyStart, questionReplyEnd);
assert.ok(questionReplyStart > 0 && questionReplyEnd > questionReplyStart, "question.replied hook present");
assert.match(
  questionReplyHook,
  /wizardQuestionId/,
  "question.replied must resolve session by requestID when sessionID is absent",
);

// Esc/关闭必须真的退出本轮开题。异常 question 若被自动重弹，用户会永远困在弹窗里。
const questionRejectStart = plugin.indexOf('&& /reject/i.test(String(event.type || ""))');
const questionRejectEnd = plugin.indexOf('\n    "chat.message"', questionRejectStart);
const questionRejectHook = plugin.slice(questionRejectStart, questionRejectEnd);
assert.ok(questionRejectStart > 0 && questionRejectEnd > questionRejectStart, "question.rejected hook present");
assert.doesNotMatch(
  questionRejectHook,
  /fireOpenQuestionBridge|自动重新弹出|Esc 不会取消开题/,
  "question rejection must release the wizard instead of trapping the user in a re-open loop",
);

console.log("test-welcome-flow-policy: OK");
