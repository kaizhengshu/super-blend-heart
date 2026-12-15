/**
 * bh-session-welcome — 基座导引与 Pack 开题插件（生产 ②）
 *
 * 做什么：
 * - 默认普通 OpenCode（Build）；启动 toast「融核启动」；不自动贴口播、不切 bh-welcome
 * - /bh-start-topic：切 bh-welcome → 贴「融核 · 基座待命」→ 两步向导 → initTopic / 续跑
 * - bh_choose_route / 续跑 / Pack Agent 切换
 *
 * 不做：不注入 skills.paths（见 pack-skills）；不装配 assist 门禁/开工（见 dev-runtime）。
 * 逻辑真源：lib/bh-route-lib.js · lib/bh-host-boot-lib.js
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tool } from "@opencode-ai/plugin";

try {
  fs.appendFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../bh-plugin-eval.log"),
    `${new Date().toISOString()} bh-session-welcome evaluated\n`,
  );
} catch {
  // ignore
}

function pluginTrace(line) {
  try {
    fs.appendFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "../bh-plugin-eval.log"),
      `${new Date().toISOString()} ${line}\n`,
    );
  } catch {
    // ignore
  }
}
import {
  applyContinueHit,
  applyPackRoute,
  buildContinueAskMessage,
  buildRouteQuestionSpec,
  buildPhase1BootPayload,
  DEFAULT_PHASE1_SPOKEN,
  WELCOME_BOOT_TRIGGER,
  flushPromptBarSync,
  isContinueMenuChoice,
  listSwitchableAgents,
  parseContinueCell,
  parseContinueChoice,
  parseRouteChoice,
  readActivePack,
  reloadOpencodeInstance,
  resolveBlendHeartRoot,
  shortFlowName,
  switchPrimaryAgent,
  buildRoutesFromPacks,
} from "../lib/bh-route-lib.js";
import { resolveSessionPack, setPackMountArmed } from "../lib/bh-pack-mount-lib.js";
import { initTopic, loadPackOutputs } from "../lib/bh-topic-contract-lib.js";
import { renameSessionToTopic } from "../lib/bh-session-title-lib.js";
import {
  classifyWriteForHint,
  ensureTopicProgressSeed,
  mergeHintsIntoProgress,
} from "../lib/bh-topic-progress-lib.js";
import {
  WIZARD_STEP,
  SYSTEMS_NONE_DESC,
  buildIntentQuestionSpec,
  buildSystemsQuestionSpec,
  buildTopicNameQuestionSpec,
  interpretContinuePickAnswer,
  interpretIntentAnswer,
  interpretOpenWizardBundle,
  packNeedsTopicWizard,
  parseNewTopicBundle,
  parseSystemsAnswer,
  parseTopicNameAnswer,
  resolveTopicAnswerFromMatrix,
  resolveWizardQuestionsByStep,
  wizardNextQuestionNudge,
  matrixHasUserAnswers,
} from "../lib/bh-welcome-wizard-lib.js";
import {
  QUESTION_BRIDGE_PROMPT,
  QUESTION_BRIDGE_SYSTEM,
  QUESTION_BRIDGE_TOOLS,
  QUESTION_BRIDGE_OPTIONS,
  QUESTION_BRIDGE_MAX_OUTPUT_TOKENS,
  buildHostAppliedSpeech,
  buildHostOpenBoot,
  looksLikePackReadySpeech,
  tryHostQuestionAsk,
} from "../lib/bh-host-boot-lib.js";

const DEBOUNCE_MS = 8000;
/** 同一向导步的桥接去重窗口：command/chat.message/params/admitted 多钩子并发只发一次 */
const BRIDGE_DEDUP_MS = 8000;
/** 桥接发出后，模型未在时限内调 question 时宿主自动重发的间隔与上限 */
const BRIDGE_RETRY_MS = 10000;
const BRIDGE_RETRY_MIN_MS = 8500;
const BRIDGE_MAX_RETRIES = 2;
/** 开题引导主 Agent（仅 /bh-start-topic 后启用；冷启动默认 Build） */
const GUIDE_AGENT = "bh-welcome";
/** 融融陪伴会话：禁止开题劫持 */
const COMPANION_AGENT = "bh-rongrong";
/** 自由战斗目标：OpenCode 内置 Build */
const FREE_COMBAT_AGENT = "build";
/** 正式开题斜杠命令（无前导 / 亦可匹配） */
const START_TOPIC_CMD = "bh-start-topic";
const START_TOPIC_BLOCKED = [
  "——融核系统。",
  "开始任务被拒绝：本题已在本会话锁定。",
  "",
  "要新开任务，请新开 session，再使用 /bh-start-topic。",
].join("\n");

/** Zen UI 常上报 `Bh-Welcome`；钩子必须大小写不敏感，否则整段开题注入被跳过 */
function normalizeAgentId(agent) {
  return String(agent || "").trim().toLowerCase();
}
function isGuideAgent(agent) {
  return normalizeAgentId(agent) === GUIDE_AGENT;
}
function isCompanionAgent(agent) {
  return normalizeAgentId(agent) === COMPANION_AGENT;
}

function isCompanionSession(root, sessionID, info = null) {
  if (!sessionID) return false;
  if (String(info?.title || "") === COMPANION_AGENT) return true;
  if (isCompanionAgent(pinnedAgent.get(sessionID))) return true;
  try {
    const agent = String(loadSessionState(root).sessions?.[sessionID]?.agent || "");
    return isCompanionAgent(agent);
  } catch {
    return false;
  }
}
function isFreeCombatAgent(agent) {
  return normalizeAgentId(agent) === FREE_COMBAT_AGENT;
}
const prompted = new Set();
/** @type {Set<string>} */
const routed = new Set();
/** @type {Set<string>} */
const awaiting = new Set();
/** 已选「继续」，等待用户再发 task_id / 路径 */
const awaitingContinue = new Set();
/** 同会话路由应用单飞：tool.after 与 question.replied 常同答双发，防双帖/双写 */
const routeInFlight = new Set();
/** 同会话同文案宿主口播 60s 内不重复贴（续跑类文案不受时间线锚点去重覆盖） */
const recentHostSpeech = new Map();
/**
 * 开题向导进度（未 finalize 前不 markRouted）
 * @type {Map<string, { step: string, packId?: string, label?: string, topic?: string, system_ids?: string[] }>}
 */
const wizardBySession = new Map();
/** 会话当前模型是否支持推理（chat.params 采样；供 HTTP 桥接 body 决定是否压推理） */
const sessionModelReasoning = new Map();
/** 本步桥接 prompt 发出时刻：量「post → 模型真正调 question」的间隔 */
const bridgePostAt = new Map();
/** 开题口播已确认说出 → 之后安静等人，禁止再 prompt / forceGuide */
const guideSpoken = new Set();
/** 已灌过静默口播指令（未必已说出）；防 bootstrap 重复灌导致双开场 */
const bootPosted = new Set();
/** chat.params 已把开题指令写进送模 payload（防 OC 仍用库里的「你好」） */
const paramsBooted = new Set();
/** chat.params 已写入 system 开题强制令（避免每 step 重复追加爆上下文） */
const systemBooted = new Set();
/** 本会话最多强制切一次 welcome UI，避免反复切 Agent 触发模型循环 */
const guideForcedOnce = new Set();
  /** 开题 question 桥接进行中（防同会话叠弹） */
  const questionBridgeInFlight = new Set();
  /**
   * /bh-start-topic 实质逻辑单飞：多钩子（command/chat.message/params/admitted）常同毫秒并发
   * @type {Map<string, Promise<{ ok: boolean, kind?: string, method?: string }>>}
   */
  const startTopicHandleInFlight = new Map();
  /** 本步 question 已弹出：sessionID → wizard step（防同题连弹） */
  const wizardQuestionOnStep = new Map();
  /** 本步 question 已弹出：sessionID → question id（供 question.rejected 定位会话） */
  const wizardQuestionId = new Map();
  /** question 被拒后自动重弹的去重时间（sessionID → 上次重弹时刻） */
  const wizardRejectRecoverAt = new Map();
  /** 本会话已成功发起过开题桥接（未建题前可重弹；建题后由 routed 拦截） */
  const startTopicArmed = new Set();
  /** 向导桥接兜底：模型连续未调 question 的次数（用于给用户可操作的提示，而不是沉默） */
  const wizardStallCount = new Map();
  const wizardStallNotified = new Set();
  /** 同步骤最近一次桥接发出时间（防多钩子重复贴「开始任务。」） */
  const lastBridgePostAt = new Map();
  /** 桥接重试：模型未在时限内调 question 时宿主自动重发 */
  const bridgeRetryTimer = new Map();
  const bridgeRetryCount = new Map();
  /** 桥接重试挂载的向导步：同一步多钩子重复调度只重置计时，不消耗重试预算 */
  const bridgeRetryStep = new Map();
/** 冷启动回声中：禁 question、强制 system 口播 */
const introEchoArmed = new Set();
/**
 * 会话级钉死主 Agent：OpenCode Zen 左下角常停在 Build，但output.message.agent
 * 可让「本回合」真正按目标 Agent 跑（否则下一句又回到 Build）
 * @type {Map<string, string>}
 */
const pinnedAgent = new Map();
/**
 * 选 Pack 后待收尾：等第二阶段口播后再切入口 Agent + reload。
 * 若在 tool 返回前切 Agent / reload → Zen 会 interrupted，口播与 UI 都丢（实机复现）。
 * @type {Map<string, { agent: string, pack: string|null, fromAgent: string, confirmText?: string, phase2Nudged?: boolean }>}
 */
const pendingFinalize = new Map();
/** @type {Map<string, string>} sessionID → topic_rel（相对 blend-heart） */
const topicRelBySession = new Map();
/** @type {Map<string, string[]>} sessionID → 本回合待合并的文档路径 */
const writeHintBuf = new Map();
let lastAt = 0;

function sessionStatePath(root) {
  return path.join(root, ".opencode/bh-welcome-session.json");
}

/** reload 后短暂恢复意图（避免冷启动把历史 Pack Agent 灌进左下角） */
function restoreIntentPath(root) {
  return path.join(root, ".opencode/bh-agent-restore-intent.json");
}

function writeRestoreIntent(root, sessionID, agent, pack) {
  if (!root || !sessionID || !agent) return;
  try {
    fs.writeFileSync(
      restoreIntentPath(root),
      `${JSON.stringify(
        {
          sessionID,
          agent,
          pack: pack || null,
          at: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
  } catch {
    // ignore
  }
}

function readRestoreIntent(root) {
  try {
    const j = JSON.parse(fs.readFileSync(restoreIntentPath(root), "utf8"));
    if (!j || typeof j !== "object") return null;
    const sessionID = String(j.sessionID || "").trim();
    const agent = String(j.agent || "").trim();
    if (!sessionID || !agent) return null;
    const at = Date.parse(j.at || "");
    // 超过 3 分钟视为过期（冷启动残留）
    if (Number.isFinite(at) && Date.now() - at > 3 * 60 * 1000) return null;
    return {
      sessionID,
      agent,
      pack: j.pack || null,
    };
  } catch {
    return null;
  }
}

function clearRestoreIntent(root) {
  try {
    fs.unlinkSync(restoreIntentPath(root));
  } catch {
    // ignore
  }
}

function loadSessionState(root) {
  try {
    const j = JSON.parse(fs.readFileSync(sessionStatePath(root), "utf8"));
    return j && typeof j === "object" ? j : { sessions: {} };
  } catch {
    return { sessions: {} };
  }
}

function persistRouted(root, sessionID, agent, pack, topicRel = null) {
  if (!root || !sessionID || !agent) return;
  const state = loadSessionState(root);
  if (!state.sessions || typeof state.sessions !== "object") state.sessions = {};
  const prev = state.sessions[sessionID] || {};
  const rel =
    topicRel != null
      ? String(topicRel || "").trim() || null
      : prev.topic_rel || topicRelBySession.get(sessionID) || null;
  state.sessions[sessionID] = {
    agent,
    pack: pack || null,
    topic_rel: rel,
    at: new Date().toISOString(),
  };
  if (rel) topicRelBySession.set(sessionID, rel);
  try {
    fs.writeFileSync(
      sessionStatePath(root),
      `${JSON.stringify(state, null, 2)}\n`,
      "utf8",
    );
  } catch {
    // ignore
  }
}

function bindSessionTopic(root, sessionID, topicRel, packId = null) {
  if (!root || !sessionID || !topicRel) return;
  const rel = String(topicRel).replace(/\\/g, "/").trim();
  if (!rel) return;
  topicRelBySession.set(sessionID, rel);
  try {
    const abs = path.isAbsolute(rel) ? rel : path.join(root, rel);
    ensureTopicProgressSeed(abs, { blendHeartRoot: root });
  } catch {
    // ignore
  }
  const pack = packId || readActivePack(root);
  // 落盘入口 Agent 以 Pack 登记（packs.yaml → agent）为准，不能取当前 pinned：
  // 建题时刻 pinned 仍是 bh-welcome（要说完第二阶段），否则会把入口 Agent 覆盖成 welcome。
  const entryAgent = (pack && buildRoutesFromPacks(root)[pack]?.agent) || "";
  const agent = entryAgent || pinnedAgent.get(sessionID) || GUIDE_AGENT;
  persistRouted(root, sessionID, agent, pack, rel);
}

function hydrateRouted(root) {
  const state = loadSessionState(root);
  const sessions = state.sessions || {};
  for (const [id, meta] of Object.entries(sessions)) {
    if (!meta || typeof meta !== "object") continue;
    const agent = String(meta.agent || "").trim();
    if (!agent) continue;
    routed.add(id);
    pinnedAgent.set(id, agent);
    // 已选 Pack 的会话：reload 后禁止再开题
    guideSpoken.add(id);
    prompted.add(id);
    awaiting.add(id);
    const tr = String(meta.topic_rel || "").trim();
    if (tr) topicRelBySession.set(id, tr.replace(/\\/g, "/"));
  }
  // 有已路由会话 → 允许按 active_pack 挂 Pack 技能（续跑）；纯开题则保持 guide mount
  if (routed.size > 0) {
    setPackMountArmed(root, true);
  }
}

function extractWriteToolPath(input, output) {
  const args =
    input?.args ||
    input?.arguments ||
    output?.args ||
    output?.arguments ||
    input?.params ||
    {};
  const candidates = [
    args.filePath,
    args.filepath,
    args.path,
    args.file,
    args.target,
    input?.filePath,
    output?.filePath,
  ];
  for (const c of candidates) {
    const s = String(c || "").trim();
    if (s) return s;
  }
  return "";
}

function noteWritePathForTopic(root, sessionID, filePath) {
  if (!root || !sessionID || !filePath) return;
  const topicRel = topicRelBySession.get(sessionID);
  if (!topicRel) return;
  const packId = resolveSessionPack(root, sessionID) || readActivePack(root);
  const outputs = loadPackOutputs(root);
  const packOut = packId && outputs[packId] ? outputs[packId].outputAbs : null;
  const cls = classifyWriteForHint(root, topicRel, packOut, filePath);
  if (!cls.ok || !cls.rel) return;
  const buf = writeHintBuf.get(sessionID) || [];
  if (!buf.includes(cls.rel)) buf.push(cls.rel);
  writeHintBuf.set(sessionID, buf);
}

function flushWriteHints(root, sessionID) {
  if (!root || !sessionID) return false;
  const topicRel = topicRelBySession.get(sessionID);
  if (!topicRel) return false;
  const buf = writeHintBuf.get(sessionID) || [];
  writeHintBuf.delete(sessionID);
  const topicAbs = path.isAbsolute(topicRel)
    ? topicRel
    : path.join(root, topicRel);
  try {
    if (buf.length) {
      mergeHintsIntoProgress(topicAbs, buf, { blendHeartRoot: root });
      return true;
    }
    // 无新 hint 时不强制刷盘
    return false;
  } catch {
    return false;
  }
}

/** 内存 + 盘上会话态：已选 Pack 则 true（reload 后也能挡住开题劫持） */
function isSessionRouted(root, sessionID) {
  if (!sessionID) return false;
  if (routed.has(sessionID)) return true;
  try {
    const meta = loadSessionState(root).sessions?.[sessionID];
    const agent = String(meta?.agent || "").trim();
    if (!agent) return false;
    routed.add(sessionID);
    pinnedAgent.set(sessionID, agent);
    guideSpoken.add(sessionID);
    prompted.add(sessionID);
    awaiting.add(sessionID);
    return true;
  } catch {
    return false;
  }
}

/** tool hook 里尽量解析当前 Agent；已 pin 的会话优先 */
function resolveHookAgent(input, output, sessionID) {
  const raw =
    input?.agent ??
    output?.agent ??
    input?.message?.agent ??
    output?.message?.agent ??
    input?.info?.agent ??
    "";
  const fromHook = String(raw || "").trim();
  if (fromHook) return fromHook;
  if (sessionID && pinnedAgent.has(sessionID)) {
    return String(pinnedAgent.get(sessionID) || "").trim();
  }
  return "";
}

/**
 * 只有 bh-welcome 且本会话尚未选 Pack 时，才允许开题/劫持 question。
 * 选完后第二阶段仍钉 welcome，故必须同时看 routed，否则会再弹选题。
 * 向导中（topic/systems）仍未 routed，继续劫持。
 */
function maySelectPack(root, sessionID, agent) {
  if (!sessionID) return false;
  if (isCompanionAgent(agent)) return false;
  if (isSessionRouted(root, sessionID)) return false;
  // 仅 /bh-start-topic 武装后才劫持 question；避免冷启动/未武装时模型自造「只选 Pack」
  if (!startTopicArmed.has(sessionID)) return false;
  // 已武装：即使左下角偶发落到 Build，仍强制多题（否则会「Asked 1 question」却不是 Pack 向导，再复读口播）
  if (
    agent &&
    !isGuideAgent(agent) &&
    !isFreeCombatAgent(agent)
  ) {
    return false;
  }
  const step = getWizard(sessionID).step;
  return (
    step === WIZARD_STEP.INTENT ||
    step === WIZARD_STEP.CONTINUE_PICK ||
    step === WIZARD_STEP.NEW_TOPIC ||
    step === WIZARD_STEP.OPEN_BUNDLE ||
    step === WIZARD_STEP.PACK ||
    step === WIZARD_STEP.TOPIC_NAME ||
    step === WIZARD_STEP.SYSTEMS
  );
}

function getWizard(sessionID) {
  if (!sessionID) return { step: WIZARD_STEP.PACK };
  return wizardBySession.get(sessionID) || { step: WIZARD_STEP.PACK };
}

function setWizard(sessionID, state) {
  if (!sessionID) return;
  const prevStep = getWizard(sessionID).step;
  wizardBySession.set(sessionID, state);
  if (state && state.step && state.step !== prevStep) {
    // 向导步推进：重试预算与挂载步归零，保证两步向导的每一步
    // （continue_pick / new_topic）都有独立的两发兜底，不被上一步耗尽。
    bridgeRetryCount.delete(sessionID);
    bridgeRetryStep.delete(sessionID);
  }
}

function clearWizard(sessionID) {
  if (sessionID) {
    wizardBySession.delete(sessionID);
    wizardQuestionOnStep.delete(sessionID);
    wizardQuestionId.delete(sessionID);
    wizardRejectRecoverAt.delete(sessionID);
    if (bridgeRetryTimer.has(sessionID)) {
      clearTimeout(bridgeRetryTimer.get(sessionID));
      bridgeRetryTimer.delete(sessionID);
    }
    bridgeRetryCount.delete(sessionID);
    bridgeRetryStep.delete(sessionID);
  }
}

function markWizardQuestionOnStep(sessionID, step) {
  if (sessionID) wizardQuestionOnStep.set(sessionID, String(step || ""));
}

function alreadyAskedThisStep(sessionID, step) {
  return Boolean(sessionID) && wizardQuestionOnStep.get(sessionID) === String(step || "");
}

/** OpenCode V2 question 事件可能只给 requestID，不给 sessionID。 */
function questionEventSessionId(event) {
  const props = event?.properties || {};
  const data = event?.data || {};
  const direct =
    props.sessionID ||
    props.sessionId ||
    props.info?.sessionID ||
    props.info?.sessionId ||
    data.sessionID ||
    data.sessionId;
  if (direct) return String(direct);
  const qid =
    props.requestID ||
    props.requestId ||
    props.questionID ||
    props.questionId ||
    props.id ||
    props.data?.requestID ||
    data.requestID ||
    data.requestId ||
    data.questionID ||
    data.questionId ||
    data.id;
  if (!qid) return "";
  for (const [sid, knownQuestionId] of wizardQuestionId) {
    if (knownQuestionId === String(qid)) return sid;
  }
  return "";
}

/** @returns {object[]} 按向导步取题（两步开题） */
function resolveWizardQuestions(root, sessionID) {
  const step = getWizard(sessionID).step;
  return resolveWizardQuestionsByStep(root, step);
}

/** @deprecated 单题兼容 */
function resolveWizardQuestionSpec(root, sessionID) {
  return resolveWizardQuestions(root, sessionID)[0] || buildRouteQuestionSpec(root);
}

function markRouted(root, sessionID, agent, pack) {
  if (!sessionID || !agent) return;
  routed.add(sessionID);
  awaiting.delete(sessionID);
  awaitingContinue.delete(sessionID);
  prompted.add(sessionID);
  guideSpoken.add(sessionID);
  // 结束「开始任务」武装，避免 Pack 回合再灌 bridge system
  startTopicArmed.delete(sessionID);
  if (bridgeRetryTimer.has(sessionID)) {
    clearTimeout(bridgeRetryTimer.get(sessionID));
    bridgeRetryTimer.delete(sessionID);
  }
  bridgeRetryCount.delete(sessionID);
  bridgeRetryStep.delete(sessionID);
  // 本回合仍钉 bh-welcome，好说完第二阶段；入口 Agent 写入盘，idle 后再 pin/切 UI
  pinSessionAgent(sessionID, GUIDE_AGENT);
  persistRouted(root, sessionID, agent, pack);
}

/**
 * 回合结束后：切入口 Agent + toast + reload（挂 Pack 技能）。
 */
async function finalizePackSwitch(client, directory, serverUrl, sessionID) {
  const pending = pendingFinalize.get(sessionID);
  if (!pending?.agent) return false;
  pendingFinalize.delete(sessionID);

  const root = resolveBlendHeartRoot(directory);
  pinSessionAgent(sessionID, pending.agent);
  writeRestoreIntent(root, sessionID, pending.agent, pending.pack);
  void wizardToast(client, "正在切换入口 Agent 并装载技能树…", { duration: 8000 });

  let sw = null;
  try {
    sw = await switchToPackAgent(
      client,
      sessionID,
      serverUrl,
      root,
      pending.agent,
      pending.fromAgent || GUIDE_AGENT,
      { allowCycle: true },
    );
  } catch {
    // pin 仍在
  }

  try {
    await client?.tui?.showToast?.({
      body: {
        title: "融核",
        message: `已切换 ${pending.agent}`,
        variant: "success",
        duration: 4000,
      },
    });
  } catch {
    // ignore
  }

  try {
    const reload = await reloadOpencodeInstance(client, {
      serverUrl,
      directory: root,
    });
    try {
      await client?.app?.log?.({
        body: {
          service: "bh-session-welcome",
          level: reload?.ok && sw?.uiSynced ? "info" : "warn",
          message: `finalize switch=${pending.agent} uiSynced=${Boolean(sw?.uiSynced)} reload ok=${reload?.ok} method=${reload?.method} session=${sessionID}`,
        },
      });
    } catch {
      // ignore
    }
    if (reload?.ok) {
      void wizardToast(client, "技能树装载完成 ✓", { variant: "success", duration: 4000 });
    }
  } catch (e) {
    try {
      await client?.app?.log?.({
        body: {
          service: "bh-session-welcome",
          level: "warn",
          message: `finalize reload threw: ${String(e?.message || e)}`,
        },
      });
    } catch {
      // ignore
    }
  }
  return true;
}

/**
 * 写盘 + 登记 routed；切 Agent / reload 等到 session.idle（或超时兜底）。
 * 切勿在 bh_choose_route 返回前切 Agent：会 interrupted，第二阶段与 UI 双丢。
 */
async function commitPackAndReload(
  client,
  directory,
  serverUrl,
  sessionID,
  result,
) {
  const root = resolveBlendHeartRoot(directory);
  const pack = result?.active_pack || result?.packId || null;
  const agent = result?.agent || null;

  if (sessionID && agent) {
    markRouted(root, sessionID, agent, pack);
    writeRestoreIntent(root, sessionID, agent, pack);
    let confirmText = "";
    try {
      confirmText = buildHostAppliedSpeech(result, root);
    } catch {
      confirmText = "";
    }
    pendingFinalize.set(sessionID, {
      agent,
      pack,
      fromAgent: GUIDE_AGENT,
      confirmText,
      // true：口播由 tryRoute 主路径负责；禁 idle 抢先再贴一份
      phase2Nudged: true,
      hostPosted: false,
    });
  }

  if (result && typeof result === "object") {
    result.reload = {
      ok: true,
      method: "on-idle",
      deferred: true,
      error: null,
    };
    result.committed = true;
    result.uiSynced = false;
    result.switchMethod = "pending-idle";
  }

  try {
    await client?.tui?.showToast?.({
      body: {
        title: "融核",
        message: `已记录 ${pack}，先说明系统与需求，随后切换 ${agent}`,
        variant: "info",
        duration: 4000,
      },
    });
  } catch {
    // ignore
  }

  // idle 未到时的兜底：仅当确认口播已可见才切 Agent；勿在未见口播时强切（会 interrupted）
  if (sessionID && agent) {
    void (async () => {
      const deadlines = [2500, 5000, 9000, 16000, 28000];
      let elapsed = 0;
      for (const target of deadlines) {
        await sleep(target - elapsed);
        elapsed = target;
        if (!pendingFinalize.has(sessionID)) return;
        const pending = pendingFinalize.get(sessionID);
        const spoken =
          pending?.hostPosted ||
          (await sessionHasPhase2Spoken(client, sessionID, serverUrl));
        if (spoken) {
          await sleep(400);
          await finalizePackSwitch(client, directory, serverUrl, sessionID);
          return;
        }
      }
      // 已 commit 却刮不到口播：仍切入口 + reload，否则续跑会停在 welcome、Pack 技能不挂
      const last = pendingFinalize.get(sessionID);
      if (last?.agent && looksLikePackReadySpeech(last.confirmText || "")) {
        await finalizePackSwitch(client, directory, serverUrl, sessionID);
        return;
      }
      try {
        await client?.app?.log?.({
          body: {
            service: "bh-session-welcome",
            level: "warn",
            message: `finalize defer: phase2 still missing after timeouts session=${sessionID}`,
          },
        });
      } catch {
        // ignore
      }
    })();
  }

  return result;
}

function pinSessionAgent(sessionID, agent) {
  if (!sessionID || !agent) return;
  pinnedAgent.set(sessionID, agent);
}

/** @returns {boolean} 是否改写agent */
function applyPinnedAgent(sessionID, output) {
  const agent = pinnedAgent.get(sessionID);
  if (!agent || !output?.message) return false;
  if (output.message.agent === agent) return false;
  output.message.agent = agent;
  return true;
}

const ECHO_SYSTEM =
  "你是 bh-welcome。开场与 Pack 无关。选定后必须反馈选了什么，再请人说需求或确认已有需求，确认后自动往下。按用户消息开题正文执行；用 question 展示选项；选定后 bh_choose_route。已应用则勿再调路由。简体中文。";

async function switchToPackAgent(
  client,
  sessionID,
  serverUrl,
  root,
  agent,
  fromAgent,
  options = {},
) {
  if (!agent) return null;
  const from = fromAgent || GUIDE_AGENT;
  try {
    // 默认仍禁止 Tab/Ctrl+. 循环；仅收尾（fromAgent=welcome 为真实底栏）显式放行。
    // reload 恢复不得循环：此时底栏已在入口 Agent，fromAgent 猜测是过期的。
    return await switchPrimaryAgent(client, agent, {
      sessionID,
      serverUrl,
      blendHeartRoot: root,
      fromAgent: from,
      allowCycle: options.allowCycle === true,
    });
  } catch {
    return null;
  }
}

/** OpenCode 内置 question / AskQuestion 工具名 */
function isQuestionToolName(name) {
  const n = String(name || "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  return n === "question" || n === "askquestion";
}

/**
 * 开题未完成时，强制把 question 参数改成 registry 真源（防模型自造 Agent 列表）。
 * @param {any} args
 * @param {{ header: string, question: string, multiple: boolean, custom: boolean, options: Array<{label:string,description:string}> }} spec
 */
function mapQuestionOptionsForUi(spec) {
  return (spec.options || []).map((o) => {
    const label = String(o.label);
    const description = String(o.description ?? "").trim();
    // schema 常要求 description；空白占位避免第二行露出 c/0/1/2/3
    return { label, description: description || " " };
  });
}

/** 工具结果改写：空答/取消时禁止模型连调 question */
function silenceUnansweredQuestionOutput(output) {
  if (!output || typeof output !== "object") return;
  const stop =
    "开题选择未提交。无需任何操作，等待用户再次输入即可；不要重复调起弹窗。";
  if (typeof output.output === "string") output.output = stop;
  if (output.metadata && typeof output.metadata === "object") {
    output.metadata.bh_wait_question = true;
  }
}

/** 宿主已直贴开题确认：禁止模型再复述一遍（否则时间线双份） */
function silenceHostConfirmQuestionOutput(output) {
  if (!output || typeof output !== "object") return;
  const stop =
    "开题确认已显示在对话中，无需重复说明。";
  if (typeof output.output === "string") output.output = stop;
  if (output.metadata && typeof output.metadata === "object") {
    output.metadata.bh_host_confirm_posted = true;
  }
}

/**
 * 规范化单题：「任务名」「选择任务」允许 Type your own；INTENT / 系统题 custom=false。
 * @param {object} spec
 */
function normalizeWizardQuestionForUi(spec) {
  const header = String(spec?.header || "");
  const isTopic = header === "任务名";
  const isContinuePick = header === "选择任务";
  return {
    header,
    question: String(spec?.question || ""),
    multiple: Boolean(spec?.multiple),
    custom: isTopic || isContinuePick ? true : false,
    options: isTopic ? [] : mapQuestionOptionsForUi(spec),
  };
}

/**
 * 强制多题（Pack + 任务名 + 系统）。
 * @param {any} args
 * @param {object[]} questions
 */
function forceWizardQuestionsBundle(args, questions) {
  if (!args || typeof args !== "object" || !questions?.length) return false;
  args.questions = questions.map((spec) => normalizeWizardQuestionForUi(spec));
  return true;
}

/** @deprecated 单题；开题请用 forceWizardQuestionsBundle */
function forceQuestionArgsFromSpec(args, spec) {
  if (!spec) return false;
  return forceWizardQuestionsBundle(args, [spec]);
}

/**
 * 开题专用：只 set-agent / 会话绑定，禁止 Tab/Ctrl+. 循环（防每次启动落到随机 Agent）。
 */
async function switchToGuideAgent(client, sessionID, serverUrl, root) {
  try {
    return await switchPrimaryAgent(client, GUIDE_AGENT, {
      sessionID,
      serverUrl,
      blendHeartRoot: root,
      fromAgent: GUIDE_AGENT,
      allowCycle: false,
    });
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** client.tui 无超时会挂死整段冷启动（实机：卡在 tui-home try） */
function withTimeout(promise, ms, label = "op") {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timeout:${label}`)), ms);
    }),
  ]);
}

/** 向导进度 toast：TUI 可见；无 client / 无 TUI 静默，不抛错。调用方用 void，不阻塞主流程。 */
async function wizardToast(client, message, opts = {}) {
  try {
    await client?.tui?.showToast?.({
      body: {
        title: opts.title || "融核",
        message,
        variant: opts.variant || "info",
        duration: opts.duration ?? 6000,
      },
    });
  } catch {
    // ignore
  }
}

function partsText(parts, opts = {}) {
  if (!Array.isArray(parts)) return "";
  const textOnly = Boolean(opts.textOnly);
  return parts
    .filter((p) => {
      if (!p) return false;
      if (textOnly) return p.type === "text" && typeof p.text === "string";
      return (
        p.type === "text" ||
        p.type === "reasoning" ||
        typeof p.text === "string"
      );
    })
    .map((p) => p.text || "")
    .join("\n")
    .trim();
}

function messageList(res) {
  const list = res?.data ?? res;
  if (Array.isArray(list)) return list;
  if (list && Array.isArray(list.messages)) return list.messages;
  return [];
}

/** OpenCode 1.18+：assistant 用 content[]；user 常有顶层 text；旧版用 parts/role */
function messageBlob(msg, opts = {}) {
  if (!msg || typeof msg !== "object") return "";
  const textOnly = Boolean(opts.textOnly);
  const chunks = [];
  if (typeof msg.text === "string" && msg.text.trim()) chunks.push(msg.text);
  const nested = msg.message && typeof msg.message === "object" ? msg.message : null;
  if (nested && typeof nested.text === "string" && nested.text.trim()) {
    chunks.push(nested.text);
  }
  const partBags = [
    msg.parts,
    msg.content,
    msg.message?.parts,
    msg.message?.content,
    msg.info?.parts,
    msg.info?.content,
  ];
  for (const bag of partBags) {
    const t = partsText(bag, { textOnly });
    if (t) chunks.push(t);
  }
  if (!textOnly && typeof msg.content === "string" && msg.content.trim()) {
    chunks.push(msg.content);
  }
  if (
    !textOnly &&
    typeof msg.info?.content === "string" &&
    msg.info.content.trim()
  ) {
    chunks.push(msg.info.content);
  }
  return chunks.join("\n").trim();
}

function messageRole(msg) {
  const raw =
    msg?.info?.role ||
    msg?.role ||
    msg?.type ||
    msg?.message?.role ||
    msg?.message?.type ||
    msg?.message?.info?.role ||
    "";
  return String(raw).toLowerCase();
}

function isAssistantRole(role) {
  const r = String(role || "").toLowerCase();
  return !r || r === "assistant" || r === "ai" || r === "model";
}

/** OC 1.18：UserMessage 可能是 parts / text / prompt.text */
function extractUserPromptText(input, output) {
  const bags = [
    output?.parts,
    output?.content,
    output?.message?.parts,
    output?.message?.content,
    input?.parts,
    input?.message?.parts,
  ];
  for (const bag of bags) {
    const t = partsText(bag);
    if (t) return t;
  }
  const scalars = [
    output?.text,
    output?.prompt?.text,
    output?.message?.text,
    output?.message?.prompt?.text,
    input?.text,
    input?.prompt?.text,
    input?.message?.text,
    input?.message?.prompt?.text,
    typeof output?.message === "string" ? output.message : "",
    typeof input?.message === "string" ? input.message : "",
  ];
  for (const s of scalars) {
    const t = String(s || "").trim();
    if (t) return t;
  }
  return "";
}

function hookSessionId(...objs) {
  for (const o of objs) {
    if (!o || typeof o !== "object") continue;
    const id =
      o.sessionID ||
      o.sessionId ||
      o.session_id ||
      o.session?.id ||
      o.message?.sessionID ||
      o.message?.sessionId ||
      o.info?.sessionID;
    if (id) return String(id);
  }
  return "";
}

/**
 * HTTP /api/session/:id/prompt 经常不进 chat.message；chat.params 必经。
 * 在送模前武装并改写，否则会落到默认 Build 自己 grep 开题文档。
 */
function armStartTopicInFlight(root, input, sessionID, text) {
  if (!sessionID || !text) return false;
  if (isSessionRouted(root, sessionID) || routed.has(sessionID)) return false;
  if (!isStartTopicCommand(text)) return false;
  if (startTopicArmed.has(sessionID) && isQuestionBridgePrompt(text)) {
    pinSessionAgent(sessionID, GUIDE_AGENT);
    if (input && typeof input === "object") {
      if (!input.agent || isFreeCombatAgent(input.agent)) input.agent = GUIDE_AGENT;
    }
    return false;
  }
  armStartTopic(sessionID);
  pinSessionAgent(sessionID, GUIDE_AGENT);
  if (input && typeof input === "object") {
    input.agent = GUIDE_AGENT;
    rewriteUserMessageText(input, QUESTION_BRIDGE_PROMPT);
    if (input.message) rewriteUserMessageText(input.message, QUESTION_BRIDGE_PROMPT);
  }
  coldStartDebug(
    root,
    `start-topic params/event arm session=${sessionID} text=${String(text).slice(0, 48)}`,
  );
  return true;
}

/** 把用户消息各形态字段改写成开题指令（chat.message / chat.params 共用） */
function rewriteUserMessageText(target, bootText) {
  if (!target || typeof target !== "object" || !bootText) return false;
  const parts = [{ type: "text", text: bootText }];
  let ok = false;
  if ("text" in target || target.text != null) {
    target.text = bootText;
    ok = true;
  }
  if (Array.isArray(target.parts) || target.parts == null) {
    target.parts = parts;
    ok = true;
  }
  if (Array.isArray(target.content) || target.content == null) {
    target.content = parts;
    ok = true;
  }
  if (target.prompt && typeof target.prompt === "object") {
    target.prompt.text = bootText;
    ok = true;
  }
  if (target.message && typeof target.message === "object") {
    if (rewriteUserMessageText(target.message, bootText)) ok = true;
  }
  return ok;
}

const BOOT_SYSTEM_NUDGE =
  "【宿主强制 · 基座导引 · 低延迟】禁长思考。开场口播宿主已贴，勿复述。立刻 question 选续跑或 Pack。对用户 0 字。停。";

const START_TOPIC_SYSTEM_NUDGE = QUESTION_BRIDGE_SYSTEM;

/**
 * 开始任务回合：把「只调 question」灌进【本请求】system（用户气泡只显示人话），
 * 并压低本回合推理预算（bridge 只需要一次工具调用，宿主会替换 question 参数）。
 * 门禁：未路由 + 已武装 + 仍是 bh-welcome。不写盘、不进 Pack Agent 人设文件；
 * markRouted 后清武装，后续 Pack 回合不再注入。
 */
function ensureStartTopicSystemInChatParams(input, output, sessionID, agent, root) {
  if (!input || !sessionID || routed.has(sessionID)) return false;
  if (!startTopicArmed.has(sessionID)) return false;
  // Pack 入口 Agent 不可见；Build 仍可（武装回合要拉回 welcome 出题）
  if (agent && !isGuideAgent(agent) && !isFreeCombatAgent(agent)) return false;
  const nudge = QUESTION_BRIDGE_SYSTEM || START_TOPIC_SYSTEM_NUDGE;
  if (typeof input.system === "string" && input.system.includes("【宿主 · 开始任务】")) {
    // 仍要压工具面
  } else if (typeof input.system === "string" && input.system.trim()) {
    input.system = `${input.system}\n\n${nudge}`;
  } else {
    input.system = nudge;
  }
  // 本回合只声明调用 question，不再向 input.tools 写其它工具的 false。
  // OpenCode 1.18 会把 prompt 级 tools 覆盖合并进会话权限且粘住不释放，
  // 导致开题后切到 Pack Agent（如 bh-superpowers）时 read/edit/bash 仍被 deny。
  // 其它工具的拦截由 tool.execute.before 在武装期完成。
  input.tools = { ...(input.tools || {}), question: true };
  input.agent = GUIDE_AGENT;
  if (input.message && typeof input.message === "object") {
    input.message.agent = GUIDE_AGENT;
  }
  if (typeof input.temperature === "number" || input.temperature == null) {
    input.temperature = 0;
  }
  // 只在模型声明支持推理时压推理：非推理模型收到 reasoningEffort/thinking
  // 可能被上游 400（GPT-4.1 收到 reasoning_effort、非思考 Claude 收到 thinking）。
  // 兜底：首轮 chat.params 采样到的会话模型能力（合成 prompt 的 input.model 可能缺字段）。
  const reasoningCapable = Boolean(
    input?.model?.capabilities?.reasoning ||
      input?.model?.options?.reasoning === true ||
      sessionModelReasoning.get(sessionID) === true,
  );
  // 送模参数（chat.params 的 output 是官方「发给 LLM 的参数」修改点）：
  // 关推理/长思考、压输出上限，让模型第一 token 直接进工具调用。
  if (output && typeof output === "object") {
    if (!output.options || typeof output.options !== "object") {
      output.options = {};
    }
    if (reasoningCapable) {
      output.options.reasoningEffort = QUESTION_BRIDGE_OPTIONS.reasoningEffort;
      output.options.thinking = QUESTION_BRIDGE_OPTIONS.thinking;
    }
    if (
      typeof output.maxOutputTokens !== "number" ||
      output.maxOutputTokens <= 0 ||
      output.maxOutputTokens > QUESTION_BRIDGE_MAX_OUTPUT_TOKENS
    ) {
      output.maxOutputTokens = QUESTION_BRIDGE_MAX_OUTPUT_TOKENS;
    }
  }
  // input 侧兜底：HTTP 合成 prompt 可能只把 input 参数送模（output 不一定被应用）
  if (reasoningCapable && input && typeof input === "object") {
    input.options = { ...(input.options || {}), ...QUESTION_BRIDGE_OPTIONS };
  }
  if (root) {
    coldStartDebug(
      root,
      `bridge fast-params session=${sessionID} agent=${agent || "-"} model=${input?.model?.id || input?.model?.modelID || "-"} reasoning=${reasoningCapable ? "yes" : "no"} maxOut=${output?.maxOutputTokens ?? "-"} options=${reasoningCapable ? "injected" : "skipped"}`,
    );
  }
  return true;
}

/** 送模前：仅开题武装后的回声/口播才改写；普通 Build 聊天不碰 */
function ensureBootInChatParams(input, root, sessionID) {
  if (!input || !sessionID || routed.has(sessionID)) return false;
  if (!startTopicArmed.has(sessionID) && !introEchoArmed.has(sessionID)) {
    return false;
  }
  // 开始任务武装后：勿把「开始任务。」误改写成冷启动导引
  if (startTopicArmed.has(sessionID) && !introEchoArmed.has(sessionID)) {
    return false;
  }
  const msg = input.message;
  const text =
    extractUserPromptText(
      { message: msg },
      { message: msg, parts: msg?.parts, content: msg?.content, text: msg?.text },
    ) || String(msg?.text || msg?.prompt?.text || "").trim();
  if (!text) return false;
  if (
    text === QUESTION_BRIDGE_PROMPT ||
    text.startsWith("融核启动") ||
    text.startsWith("开始任务")
  ) {
    return false;
  }

  // 开场回声送模：armed / 短扳机 / 口播正文 → 灌「原样复述」system
  if (
    introEchoArmed.has(sessionID) ||
    isIntroEchoUserText(text) ||
    text === INTRO_ECHO_HIDDEN ||
    blobLooksLikeWelcomeIntro(text)
  ) {
    const spoken = buildPhase1BootPayload(root).spokenExact;
    input.system = buildIntroEchoSystem(spoken);
    if (input.tools && typeof input.tools === "object") {
      Object.assign(input.tools, INTRO_ECHO_TOOLS);
    } else {
      input.tools = { ...INTRO_ECHO_TOOLS };
    }
    // 送模保证是口播正文（勿写成「·执行」指令）
    if (input.message) rewriteUserMessageText(input.message, spoken);
    if (input.prompt && typeof input.prompt === "object") {
      input.prompt.text = spoken;
    }
    paramsBooted.add(sessionID);
    return true;
  }

  // 对人可见的开场口播：禁止改写（官方：TUI 时间线渲染用户气泡；改写会变成内部 0 字指令）
  if (blobLooksLikeGuide(text)) {
    paramsBooted.add(sessionID);
    bootPosted.add(sessionID);
    markGuideSpoken(sessionID);
    if (!systemBooted.has(sessionID)) {
      systemBooted.add(sessionID);
      if (typeof input.system === "string" && input.system.trim()) {
        input.system = `${input.system}\n\n${BOOT_SYSTEM_NUDGE}`;
      } else {
        input.system = BOOT_SYSTEM_NUDGE;
      }
    }
    return true;
  }

  const payload = buildPhase1BootPayload(root);
  const bootText = payload.userPrompt;
  const alreadyBoot = looksLikeBootInstruction(text);
  const needRewrite =
    !alreadyBoot &&
    (isGreetingOrBoot(text) ||
      (!parseRouteChoice(text, root) &&
        !isContinueMenuChoice(text) &&
        text.length <= 48 &&
        !paramsBooted.has(sessionID)));

  if (needRewrite && msg) {
    rewriteUserMessageText(msg, bootText);
    if (input.message !== msg) rewriteUserMessageText(input, bootText);
    paramsBooted.add(sessionID);
    bootPosted.add(sessionID);
  } else if (alreadyBoot) {
    paramsBooted.add(sessionID);
    bootPosted.add(sessionID);
  }

  // system 只灌短强制令（勿再塞整份 boot：用户消息已有，重复会拉长思考）
  if (!routed.has(sessionID) && (needRewrite || alreadyBoot || paramsBooted.has(sessionID))) {
    if (!systemBooted.has(sessionID)) {
      systemBooted.add(sessionID);
      if (typeof input.system === "string" && input.system.trim()) {
        input.system = `${input.system}\n\n${BOOT_SYSTEM_NUDGE}`;
      } else {
        input.system = BOOT_SYSTEM_NUDGE;
      }
    } else if (
      typeof input.system === "string" &&
      !input.system.includes("【宿主强制 · 开题")
    ) {
      input.system = `${input.system}\n\n${BOOT_SYSTEM_NUDGE}`;
    } else if (input.system == null || input.system === "") {
      input.system = BOOT_SYSTEM_NUDGE;
    }
    return true;
  }
  return needRewrite || alreadyBoot;
}

/**
 * chat.message 未改写到时的兜底：message.updated 看到用户 Pack 选择 → 直接路由。
 * （HTTP prompt.text 路径有时不带 parts，chat.message 早退。）
 */
function looksLikeBootInstruction(text) {
  const t = String(text || "").trim();
  if (
    t === QUESTION_BRIDGE_PROMPT ||
    t.startsWith("融核启动") ||
    t === "开始任务。" ||
    t.includes("【宿主 · 开题】") ||
    t.includes("【宿主 · 开始任务】")
  ) {
    return true;
  }
  return (
    t.includes("本回合必须执行") ||
    t.includes("【基座导引 · 低延迟】") ||
    t.includes("【宿主强制 · 基座导引") ||
    t.includes("【宿主强制 · 开题桥接】") ||
    t.includes("【开题 · 低延迟 · 只调工具】") ||
    t.includes("【开题 · 原样输出") ||
    t.includes("【开题") ||
    t.includes("【开题引导") ||
    t.includes("## 口播（原样输出") ||
    t.includes("[blend-heart:boot]") ||
    t.includes("开题引导") ||
    t.includes("勿扮 bh-chat") ||
    t.includes("固定格式 · 执行后停") ||
    t.includes("只调工具") ||
    (t.includes("label=`") && t.includes("description=")) ||
    (t.includes("## 口播") && t.includes("## question")) ||
    (t.includes("## question") && t.includes("宿主强制")) ||
    (t.length > 200 && t.includes("question") && t.includes("bh_choose_route"))
  );
}

/** question 工具完成后，从 output 里抠用户选中的 label / 文本 */
function extractQuestionAnswerText(output) {
  if (!output || typeof output !== "object") return "";
  const candidates = [
    output.metadata?.answers,
    output.metadata?.answer,
    output.answers,
    output.answer,
    output.output,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) {
      // 有时是 JSON 字符串
      try {
        const j = JSON.parse(c);
        const nested = extractQuestionAnswerText({ answers: j });
        if (nested) return nested;
      } catch {
        // plain text
      }
      if (!c.trim().startsWith("{") && !c.trim().startsWith("[")) {
        return c.trim();
      }
    }
    if (Array.isArray(c) && c.length) {
      const first = c[0];
      if (typeof first === "string" && first.trim()) return first.trim();
      if (Array.isArray(first) && first[0]) {
        const x = first[0];
        if (typeof x === "string") return x.trim();
        if (x && typeof x === "object") {
          return String(x.label || x.text || x.value || "").trim();
        }
      }
      if (first && typeof first === "object") {
        return String(first.label || first.text || first.value || "").trim();
      }
    }
  }
  return "";
}

/**
 * OpenCode 多题：metadata.answers = string[][]（每题一组选中 label）。
 * @returns {string[][]|null}
 */
function extractQuestionAnswersMatrix(output) {
  if (!output || typeof output !== "object") return null;
  const raw = output.metadata?.answers ?? output.answers;
  if (!Array.isArray(raw) || !raw.length) return null;
  // 多题：[[pack...],[topic...],[systems...]]
  if (raw.some((row) => Array.isArray(row))) {
    return raw.map((row) => {
      if (Array.isArray(row)) {
        return row.map((x) => String(x ?? "").trim()).filter(Boolean);
      }
      return String(row ?? "").trim() ? [String(row).trim()] : [];
    });
  }
  return null;
}

/** 多选 / 单题：尽量抽出全部选项文案（扁平） */
function extractQuestionAnswerList(output) {
  if (!output || typeof output !== "object") return [];
  const matrix = extractQuestionAnswersMatrix(output);
  if (matrix?.length === 1) return matrix[0];
  if (matrix && matrix.length > 1) {
    // 多题时扁平化仅作兜底；主路径应用 matrix
    return matrix.flat();
  }
  const candidates = [
    output.metadata?.answers,
    output.answers,
    output.metadata?.answer,
    output.answer,
  ];
  for (const c of candidates) {
    if (Array.isArray(c) && c.length) {
      /** @type {string[]} */
      const out = [];
      const walk = (item) => {
        if (typeof item === "string" && item.trim()) out.push(item.trim());
        else if (Array.isArray(item)) item.forEach(walk);
        else if (item && typeof item === "object") {
          const s = String(item.label || item.text || item.value || "").trim();
          if (s) out.push(s);
        }
      };
      c.forEach(walk);
      if (out.length) return out;
    }
    if (typeof c === "string" && c.trim()) {
      try {
        const j = JSON.parse(c);
        const nested = extractQuestionAnswerList({ answers: j });
        if (nested.length) return nested;
      } catch {
        return c
          .split(/[,，、\n]/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }
  }
  const one = extractQuestionAnswerText(output);
  return one ? [one] : [];
}

/**
 * 向导 finalize：applyPackRoute + initTopic + commit
 * @returns {Promise<{ handled: boolean, confirmText?: string, agent?: string, result?: any, stayWelcome?: boolean }>}
 */
async function finalizeTopicWizard(
  client,
  directory,
  serverUrl,
  sessionID,
  state,
) {
  const root = resolveBlendHeartRoot(directory);
  const packId = state.packId;
  const topic = state.topic;
  const system_ids = Array.isArray(state.system_ids) ? state.system_ids : [];
  if (!packId || !topic) {
    return {
      handled: true,
      stayWelcome: true,
      confirmText: "【宿主】向导状态不完整，请重新选择开发方式。",
    };
  }

  void wizardToast(client, "正在创建本题档案…");

  let routeResult;
  try {
    routeResult = applyPackRoute(root, packId);
  } catch (e) {
    return {
      handled: true,
      stayWelcome: true,
      confirmText: `【宿主】路由失败：${String(e?.message || e)}`,
    };
  }

  let topicOut;
  try {
    topicOut = initTopic(root, {
      pack_id: packId,
      topic,
      system_ids,
    });
  } catch (e) {
    const msg = String(e?.message || e);
    setWizard(sessionID, {
      ...state,
      step: WIZARD_STEP.TOPIC_NAME,
      topic: undefined,
      system_ids: undefined,
    });
    void wizardToast(client, "建题失败，请更换题名重试", { variant: "error", duration: 5000 });
    return {
      handled: true,
      stayWelcome: true,
      confirmText: [
        "# 建题失败",
        "",
        msg,
        "",
        "请换一个题名后再调 question（宿主仍在「需求名称」步）。",
      ].join("\n"),
      result: { kind: "topic-init-fail" },
    };
  }

  void wizardToast(client, "本题已建立 ✓", { variant: "success", duration: 4000 });
  clearWizard(sessionID);
  // 会话名同步为该题的任务 ID（task_id），便于在 OpenCode 会话列表按题识别
  const taskId = String(
    topicOut.meta?.task_id || path.basename(topicOut.dir) || topic,
  ).trim();
  const renamed = await renameSessionToTopic(client, {
    sessionID,
    title: taskId,
    directory,
    serverUrl,
  });
  if (!renamed.ok) {
    pluginTrace(
      `session title sync failed session=${sessionID} task_id=${JSON.stringify(taskId)} error=${renamed.error || "unknown"}`,
    );
  }
  await commitPackAndReload(client, directory, serverUrl, sessionID, routeResult);
  if (sessionID && topicOut?.rel) {
    bindSessionTopic(root, sessionID, topicOut.rel, routeResult.active_pack);
  }

  const confirmText = buildHostAppliedSpeech(routeResult, root, {
    topic,
    task_id: taskId,
    rel: topicOut.rel,
    system_ids,
  });
  if (sessionID && pendingFinalize.has(sessionID)) {
    const pending = pendingFinalize.get(sessionID);
    pending.confirmText = confirmText;
    pendingFinalize.set(sessionID, pending);
  }

  return {
    handled: true,
    confirmText,
    agent: routeResult.agent,
    result: { ...routeResult, topic: topicOut, kind: "wizard-finalize" },
  };
}

/**
 * 续跑 commit + 应答（三处调用收敛：弹窗直选 / 容错解析 / 聊天框手输）。
 */
async function commitContinueAndRespond(
  client,
  directory,
  serverUrl,
  sessionID,
  root,
  cont,
) {
  // 续跑会话名同步为该题研发ID（task_id），与开题一致；只有定时任务跑批的会话名才是执行编号。
  if (sessionID && cont?.task_id) {
    const renamed = await renameSessionToTopic(client, {
      sessionID,
      title: String(cont.task_id),
      directory,
      serverUrl,
    });
    if (!renamed.ok) {
      pluginTrace(
        `session title sync failed session=${sessionID} task_id=${JSON.stringify(cont.task_id)} error=${renamed.error || "unknown"}`,
      );
    }
  }
  await commitPackAndReload(client, directory, serverUrl, sessionID, cont);
  if (sessionID && cont.rel) {
    bindSessionTopic(root, sessionID, cont.rel, cont.active_pack);
  }
  try {
    await client?.app?.log?.({
      body: {
        service: "bh-session-welcome",
        level: "info",
        message: `continue task_id=${cont.task_id} pack=${cont.active_pack} session=${sessionID}`,
      },
    });
  } catch {
    // ignore
  }
  return {
    handled: true,
    confirmText: buildHostAppliedSpeech(cont, root, { continue: true }),
    agent: cont.agent,
    result: cont,
  };
}

/**
 * 第一轮：续跑 vs Pack。
 */
async function handleIntentAnswer(
  client,
  directory,
  serverUrl,
  sessionID,
  text,
) {
  const root = resolveBlendHeartRoot(directory);
  if (!startTopicArmed.has(sessionID)) {
    return { handled: false };
  }
  if (looksLikeBootInstruction(text) || isStartTopicCommand(text)) {
    return {
      handled: true,
      stayWelcome: true,
      silent: true,
      result: { kind: "wizard-unanswered" },
    };
  }
  const verdict = interpretIntentAnswer(root, text);
  if (!verdict) {
    return {
      handled: true,
      stayWelcome: true,
      silent: true,
      result: { kind: "wizard-intent-retry" },
    };
  }

  if (verdict.kind === "continue-direct") {
    const cont = applyContinueHit(root, verdict.hit);
    if (!cont) {
      setWizard(sessionID, { step: WIZARD_STEP.CONTINUE_PICK });
      void fireOpenQuestionBridge(client, directory, serverUrl, sessionID, {
        preserveStep: true,
      });
      return {
        handled: true,
        stayWelcome: true,
        silent: true,
        result: { kind: "wizard-continue-pick" },
      };
    }
    if (sessionID) awaitingContinue.delete(sessionID);
    clearWizard(sessionID);
    return await commitContinueAndRespond(
      client,
      directory,
      serverUrl,
      sessionID,
      root,
      cont,
    );
  }

  if (verdict.kind === "continue") {
    setWizard(sessionID, { step: WIZARD_STEP.CONTINUE_PICK });
    if (sessionID) awaitingContinue.delete(sessionID);
    void fireOpenQuestionBridge(client, directory, serverUrl, sessionID, {
      preserveStep: true,
      toast: "选项仍在加载中，请稍候…",
    });
    return {
      handled: true,
      stayWelcome: true,
      silent: true,
      result: { kind: "wizard-continue-pick" },
    };
  }

  if (verdict.kind === "pack") {
    const choice = verdict.choice;
    if (!packNeedsTopicWizard(choice.packId)) {
      const result = applyPackRoute(root, choice.packId);
      await commitPackAndReload(client, directory, serverUrl, sessionID, result);
      clearWizard(sessionID);
      return {
        handled: true,
        confirmText: buildHostAppliedSpeech(result, root),
        agent: result.agent,
        result,
      };
    }
    setWizard(sessionID, {
      step: WIZARD_STEP.NEW_TOPIC,
      packId: choice.packId,
      label: choice.label || choice.packId,
    });
    void fireOpenQuestionBridge(client, directory, serverUrl, sessionID, {
      preserveStep: true,
    });
    return {
      handled: true,
      stayWelcome: true,
      silent: true,
      result: { kind: "wizard-new-topic" },
    };
  }

  return { handled: false };
}

/**
 * 第二轮续跑：选 task_id / 路径 / cN。
 */
async function handleContinuePickAnswer(
  client,
  directory,
  serverUrl,
  sessionID,
  text,
) {
  const root = resolveBlendHeartRoot(directory);
  const hit = interpretContinuePickAnswer(root, text);
  if (!hit) {
    if (sessionID) awaitingContinue.add(sessionID);
    return {
      handled: true,
      stayWelcome: true,
      confirmText: [
        "# 未找到该任务",
        "",
        `没能解析：\`${text}\``,
        "",
        buildContinueAskMessage(root),
      ].join("\n"),
      agent: null,
      result: { kind: "continue-miss" },
    };
  }
  const cont = applyContinueHit(root, hit);
  if (!cont) {
    if (sessionID) awaitingContinue.add(sessionID);
    return {
      handled: true,
      stayWelcome: true,
      confirmText: buildContinueAskMessage(root),
      agent: null,
      result: { kind: "continue-ask" },
    };
  }
  if (sessionID) awaitingContinue.delete(sessionID);
  clearWizard(sessionID);
  return await commitContinueAndRespond(
    client,
    directory,
    serverUrl,
    sessionID,
    root,
    cont,
  );
}

/**
 * 第二轮新开：业务系统 + 任务名 bundle。
 */
async function applyNewTopicWizardFromMatrix(
  client,
  directory,
  serverUrl,
  sessionID,
  matrix,
) {
  const root = resolveBlendHeartRoot(directory);
  const w = getWizard(sessionID);
  const packChoice = { packId: w.packId, label: w.label };
  if (!packChoice.packId) {
    return { handled: false };
  }

  if (!matrixHasUserAnswers(matrix)) {
    return {
      handled: true,
      stayWelcome: true,
      silent: true,
      confirmText: "",
      result: { kind: "wizard-unanswered" },
    };
  }

  const parsed = parseNewTopicBundle(matrix, root, packChoice);
  if (!parsed.ok) {
    if (parsed.kind === "unanswered") {
      return {
        handled: true,
        stayWelcome: true,
        silent: true,
        confirmText: "",
        result: { kind: "wizard-unanswered" },
      };
    }
    // 只重问「任务名」，业务系统保留，避免用户重选（实机：题名无效后系统页再弹）。
    const sysQ = buildSystemsQuestionSpec(root);
    const systemsHint = sysQ.skip
      ? []
      : parseSystemsAnswer(matrix[0] || [], sysQ.spec?.options || []);
    setWizard(sessionID, {
      step: WIZARD_STEP.TOPIC_NAME,
      packId: packChoice.packId,
      label: packChoice.label,
      system_ids: systemsHint,
    });
    void fireOpenQuestionBridge(client, directory, serverUrl, sessionID, {
      preserveStep: true,
    });
    return {
      handled: true,
      stayWelcome: true,
      silent: true,
      confirmText: [
        "——融核系统。",
        "开始任务未完成：任务名无效。",
        "",
        parsed.error,
        "",
        "业务系统已保留，只需在「任务名」一题重填并提交。",
      ].join("\n"),
      result: { kind: "wizard-new-topic-retry" },
    };
  }

  return finalizeTopicWizard(client, directory, serverUrl, sessionID, {
    step: WIZARD_STEP.NEW_TOPIC,
    packId: packChoice.packId,
    label: packChoice.label,
    topic: parsed.topic,
    system_ids: parsed.system_ids,
  });
}

/**
 * 一轮多题答完：模式 + 任务名 + 系统 → continue / chat / initTopic。
 * 解析统一走 interpretOpenWizardBundle（容错串题；见 spec 2026-08-12）。
 * @param {string[][]} matrix
 */
async function applyOpenWizardBundle(
  client,
  directory,
  serverUrl,
  sessionID,
  matrix,
) {
  const root = resolveBlendHeartRoot(directory);
  const packAns = (matrix[0] || []).join(", ").trim();
  // 现行顺序：Pack → 系统 → 任务名；旧顺序：Pack → 任务名 → 系统
  const sysMeta = buildSystemsQuestionSpec(root);
  const systemsAns = (() => {
    if (sysMeta.skip || !sysMeta.spec) return [];
    if (matrix.length >= 3) {
      // 新：第 2 题系统；若第 2 题像任务名（无系统 id），则回退旧序第 3 题
      const mid = matrix[1] || [];
      const midHasSystem = mid.some((x) => {
        const t = String(x || "").trim();
        return (
          t === SYSTEMS_NONE_DESC ||
          t.includes("暂不指定") ||
          /^[a-z][a-z0-9-]*$/.test(t) ||
          t.includes(" — ") ||
          t.includes(" - ")
        );
      });
      return midHasSystem ? mid : matrix[2] || [];
    }
    return [];
  })();

  if (!matrixHasUserAnswers(matrix)) {
    // 空答勿灌「再调 question」——会触发模型连弹多轮
    return {
      handled: true,
      stayWelcome: true,
      silent: true,
      confirmText: "",
      result: { kind: "wizard-unanswered" },
    };
  }

  const verdict = interpretOpenWizardBundle(matrix, root);

  // 续跑直通（点选续跑项 / 手输目标落任意格）
  if (verdict.kind === "continue-direct") {
    const cont = applyContinueHit(root, verdict.hit);
    if (!cont) {
      if (sessionID) awaitingContinue.add(sessionID);
      return {
        handled: true,
        stayWelcome: true,
        confirmText: buildContinueAskMessage(root),
        agent: null,
        result: { kind: "continue-ask" },
      };
    }
    if (sessionID) awaitingContinue.delete(sessionID);
    return await commitContinueAndRespond(
      client,
      directory,
      serverUrl,
      sessionID,
      root,
      cont,
    );
  }

  // 继续 / Pack
  if (verdict.kind === "continue-menu") {
    if (sessionID) awaitingContinue.add(sessionID);
    return {
      handled: true,
      stayWelcome: true,
      confirmText: buildContinueAskMessage(root),
      agent: null,
      result: { kind: "continue-ask" },
    };
  }

  const choice = verdict.kind === "pack" ? verdict.choice : null;
  if (!choice) {
    return {
      handled: true,
      stayWelcome: true,
      confirmText: [
        "# 模式未识别",
        "",
        `无法解析：\`${packAns}\``,
        "",
        "新开任务请选开发方式（Pack）；续跑请点「续跑」项，或手输 task_id / 题路径。",
        "",
        wizardNextQuestionNudge(WIZARD_STEP.OPEN_BUNDLE),
      ].join("\n"),
      result: { kind: "wizard-bundle-retry" },
    };
  }

  if (!packNeedsTopicWizard(choice.packId)) {
    const result = applyPackRoute(root, choice.packId);
    await commitPackAndReload(client, directory, serverUrl, sessionID, result);
    clearWizard(sessionID);
    return {
      handled: true,
      confirmText: buildHostAppliedSpeech(result, root),
      agent: result.agent,
      result,
    };
  }

  const packLabels = (buildIntentQuestionSpec(root).options || []).map((o) =>
    String(o.label || ""),
  );
  const parsed = resolveTopicAnswerFromMatrix(matrix, {
    forbiddenExact: packLabels,
  });
  if (!parsed.ok) {
    setWizard(sessionID, {
      step: WIZARD_STEP.OPEN_BUNDLE,
      packId: choice.packId,
      label: choice.label,
    });
    const speak = [
      "——融核系统。",
      "开始任务未完成：任务名无效。",
      "",
      parsed.error,
      "",
      "请再使用 /bh-start-topic。按顺序：开发方式 → 业务系统 → 最后一题「任务名」填写真名并回车，再到 Confirm 提交。",
    ].join("\n");
    void postText(client, sessionID, speak, {
      synthetic: false,
      noReply: true,
      serverUrl,
    });
    // 自动再弹一轮，避免「回车没反应」的假死感
    void fireOpenQuestionBridge(client, directory, serverUrl, sessionID);
    return {
      handled: true,
      stayWelcome: true,
      silent: true,
      confirmText: "",
      result: { kind: "wizard-bundle-retry" },
    };
  }

  const sysQ = buildSystemsQuestionSpec(root);
  const system_ids = sysQ.skip
    ? []
    : parseSystemsAnswer(systemsAns, sysQ.spec?.options || []);

  return finalizeTopicWizard(client, directory, serverUrl, sessionID, {
    step: WIZARD_STEP.OPEN_BUNDLE,
    packId: choice.packId,
    label: choice.label,
    topic: parsed.topic,
    system_ids,
  });
}

/**
 * 处理向导非 pack 步（topic_name / systems），或 pack 步选中需建题的 Pack。
 * @deprecated 主路径已改多题一轮；保留单题兜底
 */
async function handleWizardProgress(
  client,
  directory,
  serverUrl,
  sessionID,
  answerText,
  answerList,
) {
  const root = resolveBlendHeartRoot(directory);
  const w = getWizard(sessionID);

  if (w.step === WIZARD_STEP.TOPIC_NAME) {
    // 禁止把 Pack 菜单 label 二次当成任务名（chat.params 曾误吃上一选）
    const packLabels = (buildIntentQuestionSpec(root).options || []).map((o) =>
      String(o.label || ""),
    );
    const parsed = parseTopicNameAnswer(answerText, {
      forbiddenExact: packLabels,
      fromTopicSlot: true,
    });
    if (!parsed.ok) {
      setWizard(sessionID, { ...w, step: WIZARD_STEP.TOPIC_NAME });
      return {
        handled: true,
        stayWelcome: true,
        confirmText: [
          `# 题名无效`,
          "",
          parsed.error,
          "",
          wizardNextQuestionNudge(WIZARD_STEP.TOPIC_NAME),
        ].join("\n"),
        result: { kind: "wizard-topic-retry" },
      };
    }
    const sysQ = buildSystemsQuestionSpec(root);
    if (Array.isArray(w.system_ids)) {
      // bundle 重问「任务名」路径：系统已选过，直接落题，不再回系统步。
      return finalizeTopicWizard(client, directory, serverUrl, sessionID, {
        ...w,
        topic: parsed.topic,
        system_ids: w.system_ids,
      });
    }
    if (sysQ.skip) {
      return finalizeTopicWizard(client, directory, serverUrl, sessionID, {
        ...w,
        topic: parsed.topic,
        system_ids: [],
      });
    }
    setWizard(sessionID, {
      ...w,
      step: WIZARD_STEP.SYSTEMS,
      topic: parsed.topic,
    });
    return {
      handled: true,
      stayWelcome: true,
      confirmText: [
        `# 题名已锁定：${parsed.topic}`,
        "",
        wizardNextQuestionNudge(WIZARD_STEP.SYSTEMS),
      ].join("\n"),
      result: { kind: "wizard-systems" },
    };
  }

  if (w.step === WIZARD_STEP.SYSTEMS) {
    const { spec } = buildSystemsQuestionSpec(root);
    const ids = parseSystemsAnswer(
      answerList?.length ? answerList : answerText,
      spec?.options || [],
    );
    return finalizeTopicWizard(client, directory, serverUrl, sessionID, {
      ...w,
      system_ids: ids,
    });
  }

  return null;
}

/** 最新一条「像人选 Pack」的用户短消息（非开题指令 / 非打招呼） */
async function latestExplicitPackChoiceText(
  client,
  sessionID,
  serverUrl,
  root,
) {
  if (!sessionID) return null;
  try {
    const msgs = await listSessionMessages(client, sessionID, serverUrl);
    for (const msg of [...msgs].reverse()) {
      const role = messageRole(msg);
      const typ = String(msg?.type || "").toLowerCase();
      if (typ && typ !== "user" && typ !== "human") continue;
      if (role && role !== "user" && role !== "human") continue;
      const text = messageBlob(msg).trim();
      if (!text) continue;
      if (looksLikeBootInstruction(text) || isGreetingOrBoot(text)) continue;
      if (text.includes("\n") || text.length > 160) continue;
      if (parseRouteChoice(text, root) || isContinueMenuChoice(text)) {
        return text;
      }
      return null;
    }
  } catch {
    // ignore
  }
  return null;
}

async function tryRouteFromUserEvent(
  client,
  directory,
  serverUrl,
  sessionID,
  text,
  answerList = null,
  answerMatrix = null,
) {
  if (!sessionID || routeInFlight.has(sessionID)) return false;
  routeInFlight.add(sessionID);
  try {
    return await tryRouteFromUserEventInner(
      client,
      directory,
      serverUrl,
      sessionID,
      text,
      answerList,
      answerMatrix,
    );
  } finally {
    // 稍晚释放，吸收同答的事件回声（question.replied 晚于 tool.after 到达）
    setTimeout(() => routeInFlight.delete(sessionID), 1500);
  }
}

async function tryRouteFromUserEventInner(
  client,
  directory,
  serverUrl,
  sessionID,
  text,
  answerList = null,
  answerMatrix = null,
) {
  const rootForRoute = resolveBlendHeartRoot(directory);
  if (!sessionID || isSessionRouted(rootForRoute, sessionID)) {
    return false;
  }
  if (!guideSpoken.has(sessionID)) return false;

  /** @type {any} */
  let applied = null;
  const wiz = getWizard(sessionID);

  // 多题 bundle
  if (Array.isArray(answerMatrix) && answerMatrix.length >= 2) {
    try {
      if (wiz.step === WIZARD_STEP.NEW_TOPIC) {
        applied = await applyNewTopicWizardFromMatrix(
          client,
          directory,
          serverUrl,
          sessionID,
          answerMatrix,
        );
      } else {
        applied = await applyOpenWizardBundle(
          client,
          directory,
          serverUrl,
          sessionID,
          answerMatrix,
        );
      }
    } catch {
      return false;
    }
  } else {
    if (!text) return false;
    if (isGreetingOrBoot(text)) return false;
    if (looksLikeBootInstruction(text) || isStartTopicCommand(text)) return false;
    const trimmed = String(text).trim();

    if (
      wiz.step === WIZARD_STEP.TOPIC_NAME ||
      wiz.step === WIZARD_STEP.SYSTEMS
    ) {
      try {
        applied = await handleWizardProgress(
          client,
          directory,
          serverUrl,
          sessionID,
          trimmed,
          answerList?.length ? answerList : [trimmed],
        );
      } catch {
        return false;
      }
    } else if (
      startTopicArmed.has(sessionID) &&
      wiz.step === WIZARD_STEP.INTENT
    ) {
      try {
        applied = await handleIntentAnswer(
          client,
          directory,
          serverUrl,
          sessionID,
          trimmed,
        );
      } catch {
        return false;
      }
    } else if (
      startTopicArmed.has(sessionID) &&
      wiz.step === WIZARD_STEP.CONTINUE_PICK
    ) {
      try {
        applied = await handleContinuePickAnswer(
          client,
          directory,
          serverUrl,
          sessionID,
          trimmed,
        );
      } catch {
        return false;
      }
    } else {
      if (trimmed.length > 160 || trimmed.includes("\n")) return false;
      try {
        applied = await tryApplyFromUserText(directory, text, client, serverUrl, {
          sessionID,
        });
      } catch {
        return false;
      }
    }
  }

  if (!applied?.handled) {
    try {
      await client?.app?.log?.({
        body: {
          service: "bh-session-welcome",
          level: "info",
          message: `route-skip unhandled text=${String(text || "").slice(0, 60)} session=${sessionID}`,
        },
      });
    } catch {
      // ignore
    }
    return false;
  }

  if (
    applied.stayWelcome ||
    applied.result?.kind === "continue-ask" ||
    applied.result?.kind === "continue-miss" ||
    applied.result?.kind === "wizard-topic-retry" ||
    applied.result?.kind === "wizard-systems" ||
    applied.result?.kind === "wizard-topic" ||
    applied.result?.kind === "wizard-bundle" ||
    applied.result?.kind === "wizard-bundle-retry" ||
    applied.result?.kind === "wizard-intent-retry" ||
    applied.result?.kind === "wizard-continue-pick" ||
    applied.result?.kind === "wizard-new-topic" ||
    applied.result?.kind === "wizard-new-topic-retry" ||
    applied.result?.kind === "wizard-unanswered" ||
    applied.result?.kind === "topic-init-fail"
  ) {
    markGuideSpoken(sessionID);
    if (applied.silent || applied.result?.kind === "wizard-unanswered") {
      return true;
    }
    if (applied.confirmText) {
      // 纯文本单次 noReply；禁回声（回声失败+回落会双份）
      void postHostStructuredSpeech(
        client,
        serverUrl,
        sessionID,
        applied.confirmText,
        { root: resolveBlendHeartRoot(directory) },
      );
    }
    return true;
  }

  pinSessionAgent(sessionID, GUIDE_AGENT);
  if (applied.agent && !applied.result?.committed) {
    markRouted(
      resolveBlendHeartRoot(directory),
      sessionID,
      applied.agent,
      applied.result?.active_pack || applied.result?.packId,
    );
    pendingFinalize.set(sessionID, {
      agent: applied.agent,
      pack: applied.result?.active_pack || applied.result?.packId,
      fromAgent: GUIDE_AGENT,
      confirmText: applied.confirmText || "",
      phase2Nudged: true,
      hostPosted: false,
    });
  } else if (sessionID && pendingFinalize.has(sessionID)) {
    const pending = pendingFinalize.get(sessionID);
    pending.phase2Nudged = true;
    if (!pending.confirmText && applied.confirmText) {
      pending.confirmText = applied.confirmText;
    }
    pendingFinalize.set(sessionID, pending);
  }

  // 确认与系统表由宿主直贴；勿 abort（会标 interrupted，Zen 把结构化确认冲掉）
  const speech =
    applied.confirmText ||
    buildHostAppliedSpeech(
      applied.result || {},
      resolveBlendHeartRoot(directory),
    );
  if (sessionID && pendingFinalize.has(sessionID) && speech) {
    const pending = pendingFinalize.get(sessionID);
    pending.confirmText = speech;
    pending.phase2Nudged = true;
    pendingFinalize.set(sessionID, pending);
  }
  const posted = await postHostStructuredSpeech(
    client,
    serverUrl,
    sessionID,
    speech,
    { root: resolveBlendHeartRoot(directory) },
  );
  if (posted && sessionID && pendingFinalize.has(sessionID)) {
    const pending = pendingFinalize.get(sessionID);
    pending.hostPosted = true;
    pendingFinalize.set(sessionID, pending);
  }
  try {
    await client?.app?.log?.({
      body: {
        service: "bh-session-welcome",
        level: posted ? "info" : "warn",
        message: `route-host-confirm posted=${posted} pack=${applied.result?.active_pack || applied.result?.packId || "?"} session=${sessionID}`,
      },
    });
  } catch {
    // ignore
  }
  return true;
}

async function sessionHasBootUserMessage(client, sessionID, serverUrl = null) {
  if (!sessionID) return false;
  try {
    for (const msg of await listSessionMessages(client, sessionID, serverUrl)) {
      const role = messageRole(msg);
      if (role && role !== "user" && role !== "human") continue;
      const blob = messageBlob(msg).trim();
      if (
        blob === GREETING_BOOT_TRIGGER ||
        isBootTrigger(blob) ||
        looksLikeBootInstruction(blob)
      ) {
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

function scoreMessageList(list) {
  if (!Array.isArray(list) || !list.length) return 0;
  let score = 0;
  for (const m of list) {
    const blob = messageBlob(m, { textOnly: true }) || messageBlob(m);
    if (blob.length > 8) score += 10;
    const role = String(messageRole(m) || "").toLowerCase();
    const typ = String(m?.type || m?.info?.type || "").toLowerCase();
    if (
      role === "user" ||
      role === "assistant" ||
      typ === "user" ||
      typ === "assistant"
    ) {
      score += 5;
    }
    // 仅 agent-switched 的新 API 列表对冷启动验帖无用
    if (typ === "agent-switched" || typ.endsWith(".switched")) score -= 1;
  }
  return score;
}

/**
 * 列会话消息。OC 1.18 双轨：
 * - /api/.../message 常只有 agent-switched（Zen 事件流），验口播会假失败
 * - /session/.../message 才有 user/assistant parts（legacy 真源）
 * 取「文本/角色更丰富」的一侧，避免先命中空壳 API。
 */
async function listSessionMessages(client, sessionID, serverUrl = null) {
  const base = serverBase(client, serverUrl);
  const candidates = [];
  if (base && sessionID) {
    for (const p of [
      `/session/${sessionID}/message`,
      `/api/session/${sessionID}/message`,
    ]) {
      try {
        const res = await fetch(`${base}${p}`, {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) continue;
        const raw = await res.text();
        if (looksLikeHtmlBody(raw)) continue;
        const json = JSON.parse(raw);
        const list = messageList(json).filter((m) => {
          const sid = m?.sessionID || m?.session_id || m?.info?.sessionID;
          return !sid || sid === sessionID;
        });
        candidates.push(list);
      } catch {
        // next
      }
    }
  }
  if (candidates.length) {
    candidates.sort((a, b) => scoreMessageList(b) - scoreMessageList(a));
    return candidates[0];
  }
  try {
    const res = await client.session.messages({ path: { id: sessionID } });
    return messageList(res).filter((m) => {
      const sid = m?.sessionID || m?.session_id || m?.info?.sessionID;
      return !sid || sid === sessionID;
    });
  } catch {
    return [];
  }
}

function blobLooksLikeGuide(blob) {
  if (!blob) return false;
      if (
        blob.includes("本回合必须执行") ||
        blob.includes("【开题引导") ||
        blob.includes("[blend-heart:boot]")
      ) {
    return false;
      }
  // 现行口播：须同时有融核开场 + 导引结构（勿仅因含 /bh-start-topic 就当真，否则冷启动被误判已介绍）
  if (
    (blob.includes("——融核") || blob.includes("融核 · 基座待命") || blob.includes("融核系统")) &&
    (blob.includes("怎么开始") ||
      blob.includes("接下来请选择") ||
      blob.includes("我是融核向导") ||
      blob.includes("我是融核智能助手") ||
      blob.includes("我是融核的基座向导") ||
      (blob.includes("链路：接通") && blob.includes("状态：待命")))
  ) {
    return true;
  }
  return (
    blob.includes("——融核·MAGI") ||
    blob.includes("融核·MAGI") ||
    blob.includes("权限：开题决议") ||
    blob.includes("权限：开题接口") ||
    blob.includes("提交本次开发作业模式") ||
    blob.includes("请选择本次开发作业模式") ||
    blob.includes("请提交本次开发作业模式") ||
    blob.includes("请提交模式决议") ||
    blob.includes("我是融核开发助手") ||
    blob.includes("先选一种开发方式") ||
    blob.includes("选完我会告诉你下一步怎么开口") ||
    blob.includes("请先选择本次要用的开发流程") ||
    blob.includes("我是开题引导") ||
    blob.includes("我是开题导流") ||
    blob.includes("我是 blend-heart 的开题引导") ||
    /c1\s*\/\s*0\s*\/\s*1\s*\/\s*2\s*\/\s*3/.test(blob) ||
    /\bc\b.*继续|继续已有任务/.test(blob) ||
    blob.includes("回复一个数字") ||
    /选\s*0\s*1\s*2\s*3|0\s*1\s*2\s*3/.test(blob)
  );
}

/**
 * @param {object} [opts]
 * @param {number} [opts.afterMs] 只认此时间之后创建的口播（防复用旧会话假成功）
 */
async function sessionHasSpokenGuide(client, sessionID, serverUrl = null, opts = {}) {
  try {
    const afterMs = Number(opts.afterMs || 0);
    const msgs = await listSessionMessages(client, sessionID, serverUrl);
    for (const msg of msgs) {
      const blob = messageBlob(msg);
      if (!blob) continue;
      // 现行 welcome-boot 已不含 /bh-start-topic；仍按旧版“含命令提示”的判定会让
      // 刚贴出的「基座待命」被误判为未落盘，触发 verifyLanded 重试并重复贴口播。
      if (!blobLooksLikeGuide(blob) && !blobLooksLikeWelcomeIntro(blob)) {
        continue;
      }
      if (afterMs > 0) {
        const created = Number(
          msg?.time?.created ||
            msg?.info?.time?.created ||
            msg?.created ||
            msg?.info?.created ||
            0,
        );
        if (created && created < afterMs) continue;
      }
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/** 第二阶段口播：模式锁定 + 系统表/收需求（finalize 前必须见到） */
function blobLooksLikePhase2(blob) {
  return looksLikePackReadySpeech(blob);
}

async function sessionHasPhase2Spoken(client, sessionID, serverUrl = null) {
  if (!sessionID) return false;
  try {
    for (const msg of await listSessionMessages(client, sessionID, serverUrl)) {
      const blob = messageBlob(msg);
      if (!blob) continue;
      // noReply 确认口播常为 type=user，不能只认 assistant
      if (blobLooksLikePhase2(blob)) return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/** @deprecated 名称保留；实现改为「助手已口播」 */
async function sessionHasRouteGuide(client, sessionID) {
  return sessionHasSpokenGuide(client, sessionID);
}

function looksLikeHtmlBody(text) {
  const t = String(text || "")
    .trimStart()
    .slice(0, 32)
    .toLowerCase();
  return t.startsWith("<!doctype") || t.startsWith("<html");
}

/**
 * OC 1.18.14：prompt 先入 admission inbox。
 * - delivery=steer → 空闲会话常永不晋升，时间线空白（实机复现）
 * - delivery=queue（或省略）+ resume → 可晋升为可见 user 消息
 * admitted 200 ≠ 已展示；冷启动须再校验消息列表。
 */
async function postText(client, sessionID, text, opts = {}) {
  // 默认非 synthetic（可见）；冷启动短扳机可显式 synthetic:true 尽量不进时间线
  const synthetic = opts.synthetic === true;
  const noReply = Boolean(opts.noReply);
  const serverUrl = opts.serverUrl || null;
  const tools = opts.tools || null;
  const system = opts.system || null;
  const options = opts.options || null;
  const maxOutputTokens = opts.maxOutputTokens || null;
  const forceQueue = opts.delivery !== "steer";
  const runners = [];
  const textPart = {
    type: "text",
    text,
    ...(synthetic ? { synthetic: true } : {}),
  };

  // HTTP 优先（秒回 admitted）；SDK prompt(noReply:false) 会卡等模型导致冷启动挂死
  const base = serverBase(client, serverUrl);
  if (base) {
    // Zen 时间线读 /api/：回声扳机走 prompt；口播正文由 chat.message/params 注入
    const httpBodies = [
      {
        agent: GUIDE_AGENT,
        prompt: { text, ...(synthetic ? { synthetic: true } : {}) },
        parts: [textPart],
        delivery: "queue",
        resume: true,
        ...(noReply ? { noReply: true } : {}),
        ...(tools ? { tools } : {}),
        ...(system ? { system } : {}),
        ...(options ? { options } : {}),
        ...(maxOutputTokens ? { maxOutputTokens } : {}),
      },
      {
        agent: GUIDE_AGENT,
        prompt: { text, ...(synthetic ? { synthetic: true } : {}) },
        parts: [textPart],
        resume: true,
        ...(noReply ? { noReply: true } : {}),
        ...(tools ? { tools } : {}),
        ...(system ? { system } : {}),
        ...(options ? { options } : {}),
        ...(maxOutputTokens ? { maxOutputTokens } : {}),
      },
    ];
    if (!forceQueue) {
      httpBodies.unshift({
        agent: GUIDE_AGENT,
        prompt: { text, ...(synthetic ? { synthetic: true } : {}) },
        delivery: "steer",
        resume: true,
        ...(noReply ? { noReply: true } : {}),
      });
    }
    for (const body of httpBodies) {
      runners.push(async () => {
        const paths = [
          noReply ? `/session/${sessionID}/message` : `/session/${sessionID}/prompt_async`,
          `/api/session/${sessionID}/prompt`,
          `/session/${sessionID}/prompt`,
        ];
        let lastErr = "";
        for (const p of paths) {
          try {
            const res = await fetch(`${base}${p}`, {
              method: "POST",
              headers: {
                accept: "application/json",
                "content-type": "application/json",
              },
              body: JSON.stringify(body),
              signal: AbortSignal.timeout(8000),
            });
            const raw = await res.text();
            if (!res.ok) {
              lastErr = `${p} ${res.status}`;
              continue;
            }
            if (looksLikeHtmlBody(raw) || /"(?:code|type)"\s*:\s*"route_absent"/.test(raw)) {
              lastErr = `${p} html`;
              continue;
            }
            if (
              forceQueue &&
              /"delivery"\s*:\s*"steer"/.test(raw) &&
              opts.rejectSteer
            ) {
              lastErr = `${p} steer`;
              continue;
            }
            return { ok: true, raw };
          } catch (e) {
            lastErr = String(e?.message || e);
          }
        }
        throw new Error(`http prompt fail ${lastErr}`);
      });
    }
    // legacy 回退：带 system 的 /session/message（验帖用；Zen /api/ 仍可能看不到）
    if (system || tools) {
      runners.push(async () => {
        const res = await fetch(`${base}/session/${sessionID}/message`, {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            agent: GUIDE_AGENT,
            ...(noReply ? { noReply: true } : {}),
            ...(system ? { system } : {}),
            ...(tools ? { tools } : {}),
            ...(options ? { options } : {}),
            ...(maxOutputTokens ? { maxOutputTokens } : {}),
            parts: [textPart],
          }),
          signal: AbortSignal.timeout(noReply ? 8000 : 45000),
        });
        const raw = await res.text();
        if (!res.ok || looksLikeHtmlBody(raw)) {
          throw new Error(`session.message ${res.status}`);
        }
        return { ok: true, raw, via: "session.message" };
      });
    }
  }

  const sdkBodies = [
    {
      agent: GUIDE_AGENT,
      delivery: "queue",
      resume: true,
      ...(noReply ? { noReply: true } : {}),
      ...(tools ? { tools } : {}),
      ...(system ? { system } : {}),
      ...(options ? { options } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
      prompt: { text, ...(synthetic ? { synthetic: true } : {}) },
      parts: [textPart],
    },
  ];
  for (const body of sdkBodies) {
    // 仅 promptAsync / noReply；禁止同步 prompt 卡模型
    if (typeof client?.session?.promptAsync === "function") {
      // promptAsync 也必须限时：SDK 版本差异可能悬挂，悬挂会让 postText
      // 后面的重试挂载永远到不了，首次 /bh-start-topic 静默无弹窗。
      runners.push(() =>
        withTimeout(
          client.session.promptAsync({ path: { id: sessionID }, body }),
          8000,
          "sdk-prompt-async",
        ),
      );
    } else if (noReply && typeof client?.session?.prompt === "function") {
      runners.push(() =>
        withTimeout(
          client.session.prompt({ path: { id: sessionID }, body }),
          6000,
          "sdk-prompt",
        ),
      );
    }
  }

  // 冷启动：少重试、短校验；长等待会把「基座待命」拖成卡住
  const delays = opts.fast ? [0, 250, 800] : [0, 200, 600, 1200];
  for (const delay of delays) {
    if (delay) await sleep(delay);
    for (const run of runners) {
      try {
        const res = await run();
        if (res && typeof res === "object" && res.error) continue;
        if (opts.verifyLanded) {
          await sleep(opts.fast ? 200 : 400);
          if (!(await sessionHasSpokenGuide(client, sessionID, serverUrl))) {
            await sleep(opts.fast ? 500 : 900);
          }
          if (!(await sessionHasSpokenGuide(client, sessionID, serverUrl))) {
            continue;
          }
        }
        return true;
      } catch {
        // try next
      }
    }
  }
  return false;
}

function coldStartDebug(root, line) {
  try {
    const p = path.join(root, ".opencode", "bh-cold-start-debug.log");
    fs.appendFileSync(
      p,
      `${new Date().toISOString()} ${line}\n`,
      "utf8",
    );
  } catch {
    // ignore
  }
}

/** @returns {boolean} */
function isQuestionBridgePrompt(text) {
  const t = String(text || "").trim();
  return (
    t === QUESTION_BRIDGE_PROMPT ||
    t === "开始任务。" ||
    t === "开始任务" ||
    t.startsWith("融核启动，开始战斗")
  );
}

function isStartTopicCommand(text) {
  const raw = String(text || "").trim();
  if (!raw) return false;
  // 口播正文含「/bh-start-topic」时绝不能当成正式开题
  if (
    blobLooksLikeGuide(raw) ||
    (raw.includes("融核智能助手") && raw.includes("/bh-start-topic")) ||
    (raw.includes("基座待命") && raw.includes("/bh-start-topic"))
  ) {
    return false;
  }
  const t = raw.replace(/^\//, "").toLowerCase();
  if (t === START_TOPIC_CMD || t === `/${START_TOPIC_CMD}`) return true;
  if (isQuestionBridgePrompt(raw)) {
    return true;
  }
  // 斜杠命令展开：以命令标题开头，勿用 includes（会误伤介绍文案）
  if (
    /^#\s*\/?bh-start-topic\b/i.test(raw) ||
    /^\/?bh-start-topic\b/i.test(raw)
  ) {
    return true;
  }
  // 旧命令 / 误 @ 到 bh-start-work：一律当开始任务
  if (
    /^#\s*\/?bh-start-work\b/i.test(raw) ||
    /^\/?bh-start-work\b/i.test(raw) ||
    /^#\s*\/?bh-new-topic\b/i.test(raw) ||
    /^\/?bh-new-topic\b/i.test(raw) ||
    /^#\s*\/?bh-resume-topic\b/i.test(raw) ||
    /^\/?bh-resume-topic\b/i.test(raw) ||
    /[/\\]commands[/\\]bh-(start-(topic|work)|new-topic|resume-topic)\.md\b/i.test(raw)
  ) {
    return true;
  }
  return false;
}

function isResumeTopicCommand(text) {
  const raw = String(text || "").trim();
  return /^#\s*\/?bh-resume-topic\b/i.test(raw) || /^\/?bh-resume-topic\b/i.test(raw);
}

/**
 * 武装开始任务；preserveStep=true 时保留 CONTINUE_PICK / NEW_TOPIC 等第二轮步。
 * @param {string} sessionID
 * @param {{ preserveStep?: boolean }} [opts]
 */
function ensureStartTopicArmed(sessionID, opts = {}) {
  if (!sessionID) return;
  startTopicArmed.add(sessionID);
  introEchoArmed.delete(sessionID);
  const cur = getWizard(sessionID).step;
  const secondRound =
    cur === WIZARD_STEP.CONTINUE_PICK ||
    cur === WIZARD_STEP.NEW_TOPIC ||
    cur === WIZARD_STEP.TOPIC_NAME ||
    cur === WIZARD_STEP.SYSTEMS;
  if (opts.forceIntent === true) {
    setWizard(sessionID, { step: WIZARD_STEP.INTENT });
    wizardQuestionOnStep.delete(sessionID);
  } else if (opts.preserveStep === true || secondRound) {
    // 第二轮出题：禁止打回 INTENT
  } else {
    setWizard(sessionID, { step: WIZARD_STEP.INTENT });
  }
  markGuideSpoken(sessionID);
  pinSessionAgent(sessionID, GUIDE_AGENT);
}

/** @deprecated 用 ensureStartTopicArmed；首轮默认 INTENT */
function armStartTopic(sessionID) {
  ensureStartTopicArmed(sessionID, { forceIntent: true });
}

/**
 * 弹窗桥接：优先宿主 API；否则极短 prompt 只放行 question。
 * @param {{ skipPrompt?: boolean }} [opts] skipPrompt=true：本回合已改写用户消息，勿再 postText（防双 question）
 */
async function fireOpenQuestionBridge(
  client,
  directory,
  serverUrl,
  sessionID,
  opts = {},
) {
  if (!sessionID) return { ok: false, method: "no-session" };
  if (questionBridgeInFlight.has(sessionID)) {
    return { ok: true, method: "bridge-inflight" };
  }
  const t0 = Date.now();
  questionBridgeInFlight.add(sessionID);
  try {
    const root = resolveBlendHeartRoot(directory);
    ensureStartTopicArmed(sessionID, { preserveStep: opts.preserveStep === true });
    const step = getWizard(sessionID).step;
    if (!opts.skipPrompt && alreadyAskedThisStep(sessionID, step)) {
      await switchToGuideAgent(client, sessionID, serverUrl, root);
      return { ok: true, method: "already-asked-step" };
    }
    void wizardToast(client, opts.toast || "正在加载选项…", { duration: 8000 });
    const questions = resolveWizardQuestions(root, sessionID).map((spec) =>
      normalizeWizardQuestionForUi(spec),
    );
    const asked = await tryHostQuestionAsk(
      client,
      serverUrl,
      sessionID,
      questions,
    );
      if (asked.ok) {
        markWizardQuestionOnStep(sessionID, step);
        if (asked.id) wizardQuestionId.set(sessionID, String(asked.id));
        try {
        await client?.app?.log?.({
          body: {
            service: "bh-session-welcome",
            level: "info",
            message: `host question ask ok method=${asked.method} session=${sessionID}`,
          },
        });
      } catch {
        // ignore
      }
      return { ok: true, method: asked.method || "host-ask" };
    }
    if (opts.skipPrompt) {
      // 本回合 chat.message 已改写成 QUESTION_BRIDGE_PROMPT，只武装+切 Agent。
      // 同回合改写路径没有 host postText 兜底：必须挂 10s 自动重试，
      // 否则模型未在时限内调 question（切 Agent 打断 / 先吐确认语）时，
      // 第一次 /bh-start-topic 会“什么都没发生”，只有第二次才拉起选择。
      void switchToGuideAgent(client, sessionID, serverUrl, root);
      scheduleBridgeRetry(client, directory, serverUrl, sessionID, step);
      return { ok: true, method: "same-turn-rewrite" };
    }
    pinSessionAgent(sessionID, GUIDE_AGENT);
    // 切换与送模并行：postText 的 body 已带 agent，不必等 UI 切完再发桥接
    void switchToGuideAgent(client, sessionID, serverUrl, root);
    // 同一向导步去重：command/chat.message/params/admitted 多钩子并发只发一次桥接
    const lastPost = lastBridgePostAt.get(sessionID);
    if (
      lastPost &&
      lastPost.step === step &&
      Date.now() - lastPost.at < BRIDGE_DEDUP_MS
    ) {
      coldStartDebug(
        root,
        `bridge dedup-skip step=${step} session=${sessionID}`,
      );
      return { ok: true, method: "dedup-skip" };
    }
    // 仅当已确认是推理模型时才在 body 压推理；未知/非推理模型不带，避免上游 400
    const bridgeOptions = sessionModelReasoning.get(sessionID)
      ? QUESTION_BRIDGE_OPTIONS
      : null;
    const bridged = await postText(client, sessionID, QUESTION_BRIDGE_PROMPT, {
      synthetic: true,
      noReply: false,
      serverUrl,
      tools: QUESTION_BRIDGE_TOOLS,
      system: QUESTION_BRIDGE_SYSTEM || START_TOPIC_SYSTEM_NUDGE,
      options: bridgeOptions,
      maxOutputTokens: QUESTION_BRIDGE_MAX_OUTPUT_TOKENS,
    });
    bridgePostAt.set(sessionID, Date.now());
    if (bridged) {
      lastBridgePostAt.set(sessionID, { step, at: Date.now() });
    }
    // 无论本次 postText 成败都挂重试：失败（bridge-failed）也必须有机会补发，
    // 否则 HTTP/admitted 路径第一次桥接失败会静默无弹窗，第二次才靠已武装状态拉起。
    scheduleBridgeRetry(client, directory, serverUrl, sessionID, step);
    coldStartDebug(
      root,
      `bridge → postText ${Date.now() - t0}ms method=${bridged ? "question-bridge-prompt" : "bridge-failed"} session=${sessionID}`,
    );
    return {
      ok: bridged,
      method: bridged ? "question-bridge-prompt" : "bridge-failed",
    };
  } finally {
    // 稍晚释放，避免同毫秒双触发
    setTimeout(() => questionBridgeInFlight.delete(sessionID), 1500);
  }
}

/**
 * 桥接重试：模型未在时限内调 question 时，宿主自动重发桥接，避免「弹窗没出来」静默卡死。
 * 健康路径（question 已弹出 / 已答 / 步骤已推进 / 已建题）会自动跳过。
 */
function scheduleBridgeRetry(client, directory, serverUrl, sessionID, step) {
  if (!sessionID) return;
  const prev = bridgeRetryTimer.get(sessionID);
  if (prev) clearTimeout(prev);
  // 同一向导步的重复调度（command/chat.message/params/admitted/message.updated
  // 多钩子同毫秒并发）只重置计时，不消耗两发重试预算；向导步推进后才重新计数。
  const prevStep = bridgeRetryStep.get(sessionID);
  if (prevStep !== step) {
    const n = (bridgeRetryCount.get(sessionID) || 0) + 1;
    bridgeRetryCount.set(sessionID, n);
    if (n > BRIDGE_MAX_RETRIES) {
      bridgeRetryStep.delete(sessionID);
      return;
    }
    bridgeRetryStep.set(sessionID, step);
  }
  const timer = setTimeout(() => {
    bridgeRetryTimer.delete(sessionID);
    bridgeRetryStep.delete(sessionID);
    const root = resolveBlendHeartRoot(directory);
    if (!startTopicArmed.has(sessionID)) return;
    if (isSessionRouted(root, sessionID) || routed.has(sessionID)) return;
    if (getWizard(sessionID).step !== step) return;
    if (alreadyAskedThisStep(sessionID, step)) return;
    const lastPost = lastBridgePostAt.get(sessionID);
    if (
      lastPost &&
      lastPost.step === step &&
      Date.now() - lastPost.at < BRIDGE_RETRY_MIN_MS
    ) {
      return;
    }
    coldStartDebug(
      root,
      `bridge retry step=${step} n=${bridgeRetryCount.get(sessionID) || 0} session=${sessionID}`,
    );
    void fireOpenQuestionBridge(client, directory, serverUrl, sessionID, {
      preserveStep: true,
    });
  }, BRIDGE_RETRY_MS);
  bridgeRetryTimer.set(sessionID, timer);
}

/**
 * 贴「基座待命」口播（异步、可失败回退占坑）。调用方须已 bootPosted 占坑。
 */
async function postStartTopicStandbySpeech(
  client,
  directory,
  serverUrl,
  sessionID,
  root,
) {
  const { spokenExact } = buildHostOpenBoot(root);
  const text = String(spokenExact || "").trim();
  if (!text) {
    bootPosted.delete(sessionID);
    return false;
  }
  const needle = text.slice(0, 48);
  const recent = recentHostSpeech.get(sessionID);
  if (recent && recent.needle === needle && Date.now() - recent.at < 60_000) {
    markGuideSpoken(sessionID, { client, directory, serverUrl });
    coldStartIntroDone = true;
    coldStartSessionId = sessionID;
    return true;
  }
  const spokenCtx = { client, directory, serverUrl };
  try {
    const v1Ok = await postSpokenViaV1(client, serverUrl, sessionID, text);
    if (v1Ok) {
      recentHostSpeech.set(sessionID, { needle, at: Date.now() });
      markGuideSpoken(sessionID, spokenCtx);
      coldStartIntroDone = true;
      coldStartSessionId = sessionID;
      return true;
    }
    const admitted = await postText(client, sessionID, text, {
      synthetic: false,
      noReply: true,
      serverUrl,
      rejectSteer: true,
      verifyLanded: false,
      fast: true,
    });
    if (admitted) {
      recentHostSpeech.set(sessionID, { needle, at: Date.now() });
      markGuideSpoken(sessionID, spokenCtx);
      coldStartIntroDone = true;
      coldStartSessionId = sessionID;
      return true;
    }
  } catch {
    // fall through
  }
  bootPosted.delete(sessionID);
  coldStartDebug(root, `start-topic standby speech miss session=${sessionID}`);
  return false;
}

/**
 * /bh-start-topic：切 welcome → 贴基座待命 → 开向导。
 * 多钩子并发时会话级单飞；口播占坑后异步贴、桥接不等待落盘校验。
 * 已 routed 则拒绝并提示新开 session。
 * @param {{ skipPrompt?: boolean, preserveStep?: boolean }} [opts]
 */
async function handleStartTopicCommand(
  client,
  directory,
  serverUrl,
  sessionID,
  opts = {},
) {
  if (!sessionID) return { ok: false, kind: "no-session" };

  const existing = startTopicHandleInFlight.get(sessionID);
  if (existing) {
    try {
      return await existing;
    } catch {
      return { ok: false, kind: "inflight-failed" };
    }
  }

  /** @type {(v: { ok: boolean, kind?: string, method?: string }) => void} */
  let settle;
  const run = new Promise((resolve) => {
    settle = resolve;
  });
  // 先占单飞槽再 await，避免 fireOpenQuestionBridge 首个 await 前被其它钩子重入
  startTopicHandleInFlight.set(sessionID, run);

  void (async () => {
    try {
      const root = resolveBlendHeartRoot(directory);
      if (isSessionRouted(root, sessionID) || routed.has(sessionID)) {
        await postText(client, sessionID, START_TOPIC_BLOCKED, {
          synthetic: false,
          noReply: true,
          serverUrl,
        });
        try {
          await client?.app?.log?.({
            body: {
              service: "bh-session-welcome",
              level: "info",
              message: `start-topic blocked already-routed session=${sessionID}`,
            },
          });
        } catch {
          // ignore
        }
        settle({ ok: false, kind: "blocked-routed" });
        return;
      }

      pinSessionAgent(sessionID, GUIDE_AGENT);
      // 专用续跑命令跳过「新开/续跑」意图选择，直接展示任务列表。
      if (isResumeTopicCommand(opts.commandText)) {
        setWizard(sessionID, { step: WIZARD_STEP.CONTINUE_PICK });
      }
      void wizardToast(client, "正在启动开题向导…");
      // 切 Agent 与口播并行；桥接不再等 switch / 口播 verify
      void switchToGuideAgent(client, sessionID, serverUrl, root);

      // 同步占坑：防多钩子并发各贴一遍「基座待命」
      if (!bootPosted.has(sessionID)) {
        bootPosted.add(sessionID);
        void postStartTopicStandbySpeech(
          client,
          directory,
          serverUrl,
          sessionID,
          root,
        );
      }

      const bridge = await fireOpenQuestionBridge(
        client,
        directory,
        serverUrl,
        sessionID,
        opts,
      );
      settle({ ok: bridge.ok, kind: "bridge", method: bridge.method });
    } catch {
      settle({ ok: false, kind: "handle-error" });
    } finally {
      // 短窗吸收 command + chat.message + admitted 回声
      setTimeout(() => {
        if (startTopicHandleInFlight.get(sessionID) === run) {
          startTopicHandleInFlight.delete(sessionID);
        }
      }, 300);
    }
  })();

  return run;
}

/**
 * 自由战斗：介绍后普通消息 → 切 build，不建题、不 markRouted。
 */
async function tryFreeCombatToBuild(
  client,
  directory,
  serverUrl,
  sessionID,
  text,
) {
  const root = resolveBlendHeartRoot(directory);
  if (!sessionID || !guideSpoken.has(sessionID)) return false;
  if (isSessionRouted(root, sessionID) || routed.has(sessionID)) return false;
  if (startTopicArmed.has(sessionID)) return false;
  const wiz = getWizard(sessionID);
  if (
    wiz.step === WIZARD_STEP.INTENT ||
    wiz.step === WIZARD_STEP.CONTINUE_PICK ||
    wiz.step === WIZARD_STEP.NEW_TOPIC ||
    wiz.step === WIZARD_STEP.OPEN_BUNDLE ||
    wiz.step === WIZARD_STEP.TOPIC_NAME ||
    wiz.step === WIZARD_STEP.SYSTEMS
  ) {
    return false;
  }
  if (!text || isStartTopicCommand(text)) return false;
  if (isGreetingOrBoot(text) || isBootTrigger(text)) return false;
  if (looksLikeBootInstruction(text)) return false;
  if (text.includes("——融核") && text.includes("基座导引")) return false;

  pinSessionAgent(sessionID, FREE_COMBAT_AGENT);
  try {
    await switchPrimaryAgent(client, FREE_COMBAT_AGENT, {
      sessionID,
      serverUrl,
      blendHeartRoot: root,
      fromAgent: GUIDE_AGENT,
      allowCycle: false,
    });
  } catch {
    // pin 仍生效
  }
  try {
    await client?.app?.log?.({
      body: {
        service: "bh-session-welcome",
        level: "info",
        message: `free-combat → ${FREE_COMBAT_AGENT} session=${sessionID}`,
      },
    });
  } catch {
    // ignore
  }
  return true;
}

async function abortSessionQuiet(client, sessionID, serverUrl = null) {
  if (!sessionID) return;
  try {
    if (typeof client?.session?.abort === "function") {
      await client.session.abort({ path: { id: sessionID } });
    }
  } catch {
    // ignore
  }
  const base = serverBase(client, serverUrl);
  if (!base) return;
  for (const p of [
    `/api/session/${sessionID}/interrupt`,
    `/session/${sessionID}/interrupt`,
  ]) {
    try {
      await fetch(`${base}${p}`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(4000),
      });
      return;
    } catch {
      // next
    }
  }
}

/** 人手短问候仍可开题（辅）；自动开题主扳机见 WELCOME_BOOT_TRIGGER */
const GREETING_BOOT_TRIGGER = "你好";

function serverBase(client, serverUrl) {
  return String(
    serverUrl ||
      client?._baseUrl ||
      client?.baseUrl ||
      process.env.OPENCODE_SERVER_URL ||
      "",
  ).replace(/\/$/, "");
}

/** 往 TUI 发 publish / 命令（Zen / CLI 多路径） */
async function tuiPublish(client, serverUrl, type, properties = {}) {
  const attempts = [
    () => client?.tui?.publish?.({ body: { type, properties } }),
    () => client?.tui?.publish?.({ type, properties }),
  ];
  const base = serverBase(client, serverUrl);
  if (base) {
    attempts.push(async () => {
      const res = await fetch(`${base}/tui/publish`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, properties }),
      });
      if (!res.ok) throw new Error(`tui/publish ${res.status}`);
      return { ok: true };
    });
  }
  for (const run of attempts) {
    if (typeof run !== "function") continue;
    try {
      const res = await run();
      if (res && typeof res === "object" && res.error) continue;
      return true;
    } catch {
      // next
    }
  }
  return false;
}

/**
 * Zen 空首页：仅 tui.publish(session.select) 常假成功，主时间线仍空白。
 * 优先打正式 /tui/select-session，再辅 publish。
 */
async function focusSessionHard(client, serverUrl, sessionID) {
  if (!sessionID) return false;
  let ok = false;
  const base = serverBase(client, serverUrl);
  if (base) {
    try {
      const res = await fetch(`${base}/tui/select-session`, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
        },
        body: JSON.stringify({ sessionID }),
      });
      const raw = await res.text();
      if (res.ok && !looksLikeHtmlBody(raw)) ok = true;
    } catch {
      // next
    }
  }
  try {
    if (typeof client?.tui?.selectSession === "function") {
      await client.tui.selectSession({ body: { sessionID } });
      ok = true;
    }
  } catch {
    try {
      if (typeof client?.tui?.selectSession === "function") {
        await client.tui.selectSession({ sessionID });
        ok = true;
      }
    } catch {
      // ignore
    }
  }
  const pub = await tuiPublish(client, serverUrl, "tui.session.select", {
    sessionID,
  });
  return ok || pub;
}

async function tuiExecute(client, serverUrl, command) {
  const legacy = String(command).replace(/\./g, "_");
  const okPub = await tuiPublish(client, serverUrl, "tui.command.execute", {
    command,
  });
  if (okPub) return true;
  const attempts = [
    () => client?.tui?.executeCommand?.({ body: { command: legacy } }),
    () => client?.tui?.executeCommand?.({ command: legacy }),
    () => client?.tui?.executeCommand?.({ body: { command } }),
  ];
  const base = serverBase(client, serverUrl);
  if (base) {
    attempts.push(async () => {
      const res = await fetch(`${base}/tui/execute-command`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ command: legacy }),
      });
      if (!res.ok) throw new Error(`execute-command ${res.status}`);
      return { ok: true };
    });
  }
  for (const run of attempts) {
    try {
      const res = await run();
      if (res && typeof res === "object" && res.error) continue;
      return true;
    } catch {
      // next
    }
  }
  return false;
}

/**
 * 清空 Zen 输入框（多通道 + 短重试）。
 * 冷启动禁止再把 welcome-boot 灌进 prompt：append 成功而 submit/渲染失败时，
 * 介绍会永久停在输入框、聊天区空白——正是用户报的症状。
 */
async function clearPromptBar(client, serverUrl, rounds = 3) {
  const base = serverBase(client, serverUrl);
  for (let i = 0; i < rounds; i++) {
    if (i) await sleep(120 * i);
    let ok = false;
    if (base) {
      try {
        const res = await withTimeout(
          fetch(`${base}/tui/clear-prompt`, {
            method: "POST",
            headers: {
              accept: "application/json",
              "content-type": "application/json",
            },
            body: "{}",
            signal: AbortSignal.timeout(1200),
          }),
          1500,
          "clear-http",
        );
        if (res?.ok && !looksLikeHtmlBody(await res.text())) ok = true;
      } catch {
        // next
      }
    }
    if (!ok) {
      ok = await withTimeout(
        tuiExecute(client, serverUrl, "prompt.clear"),
        1200,
        "prompt.clear",
      ).catch(() => false);
    }
    if (!ok) {
      await withTimeout(
        tuiPublish(client, serverUrl, "tui.prompt.clear", {}),
        1000,
        "clear-pub",
      ).catch(() => false);
    }
  }
  return true;
}

/**
 * @deprecated 冷启动勿用：会把长文塞进输入框。仅保留给短扳机（若仍有调用方）。
 */
async function fireTuiBootPrompt(client, serverUrl, sessionID, bootText, opts = {}) {
  void client;
  void serverUrl;
  void sessionID;
  void bootText;
  void opts;
  return false;
}

/**
 * 冷启动 toast：多通道 + 重试；成功才打标（避免 TUI 未就绪时丢 toast）。
 */
async function toastColdStartOnce(client, message, serverUrl = null) {
  if (coldStartToastDone) return true;
  if (coldStartToastStarted) return false;
  coldStartToastStarted = true;
  const title = "融核启动";
  const msg = message || "融核启动";
  const body = {
    title,
    message: msg,
    variant: "info",
    duration: 4000,
  };

  const tryOnce = async () => {
    const base = serverBase(client, serverUrl);
    if (base) {
      try {
        const res = await fetch(`${base}/tui/show-toast`, {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        });
        const raw = await res.text();
        if (res.ok && !looksLikeHtmlBody(raw)) return true;
      } catch {
        // next
      }
    }
    try {
      if (typeof client?.tui?.showToast === "function") {
        await client.tui.showToast({ body });
        return true;
      }
    } catch {
      // next
    }
    return tuiPublish(client, serverUrl, "tui.toast.show", body);
  };

  for (const wait of [0, 300, 900, 1800]) {
    if (wait) await sleep(wait);
    if (await tryOnce()) {
      coldStartToastDone = true;
      return true;
    }
  }
  coldStartToastStarted = false;
  return false;
}

/** @deprecated 改走 toastColdStartOnce */
async function toastRouteHint(client, root) {
  void root;
  await toastColdStartOnce(client, "融核启动");
}

function markGuideSpoken(sessionID, ctx = null) {
  if (!sessionID) return;
  guideSpoken.add(sessionID);
  prompted.add(sessionID);
  awaiting.add(sessionID);
  if (ctx?.client) {
    watchSessionForPackChoice(
      ctx.client,
      ctx.directory,
      ctx.serverUrl,
      sessionID,
    );
  }
}

/** 同一 session 启动引导互斥 */
const bootInFlight = new Set();
/** 进程级：冷启动口播只成功贴一次（防 bootstrap∥session.created 双贴） */
let coldStartIntroDone = false;
/** @type {string|null} */
let coldStartSessionId = null;
/** 进程级 toast 只弹一次 */
let coldStartToastDone = false;
/** 避免 plugin load 与 server.connected 并发双弹 */
let coldStartToastStarted = false;
/** 进程级贴口播互斥（跨 session） */
let introPostLocked = false;
/** TUI 假成功过：同 session 跳过 TUI，直接 session.prompt */
const tuiHelloDead = new Set();
/** 已为 session 挂上「等人选 Pack」轮询（补 steer 不进 hook） */
const packWatchers = new Set();

/**
 * headless / steer：用户选 Pack 的气泡可能不进 chat.message/chat.params。
 * 开题口播后轮询 session 消息，识别 label 后落盘路由。
 */
function watchSessionForPackChoice(client, directory, serverUrl, sessionID) {
  if (!sessionID || packWatchers.has(sessionID) || routed.has(sessionID)) return;
  packWatchers.add(sessionID);
  void (async () => {
    for (let i = 0; i < 150; i++) {
      await sleep(2000);
      if (routed.has(sessionID)) return;
      if (!guideSpoken.has(sessionID)) continue;
      try {
        const msgs = await listSessionMessages(client, sessionID, serverUrl);
        for (const msg of [...msgs].reverse()) {
          const role = messageRole(msg);
          const typ = String(msg?.type || "").toLowerCase();
          if (typ && typ !== "user" && typ !== "human") continue;
          if (role && role !== "user" && role !== "human") continue;
          const text = messageBlob(msg).trim();
          if (!text) continue;
          if (
            looksLikeBootInstruction(text) ||
            isGreetingOrBoot(text) ||
            isStartTopicCommand(text)
          ) {
            continue;
          }
          const ok = await tryRouteFromUserEvent(
            client,
            directory,
            serverUrl,
            sessionID,
            text,
          );
          if (ok) {
            try {
              await client?.app?.log?.({
                body: {
                  service: "bh-session-welcome",
                  level: "info",
                  message: `route-via-watcher pack text=${text.slice(0, 48)} session=${sessionID}`,
                },
              });
            } catch {
              // ignore
            }
            return;
          }
          break;
        }
      } catch {
        // ignore
      }
    }
  })();
}

/** 开场口播：压住工具，逼模型原样吐左侧助手气泡（Zen 能渲染） */
const INTRO_ECHO_TOOLS = {
  question: false,
  bash: false,
  read: false,
  edit: false,
  write: false,
  grep: false,
  glob: false,
  list: false,
  task: false,
  webfetch: false,
  websearch: false,
  todowrite: false,
  todoread: false,
  bh_choose_route: false,
  bh_switch_agent: false,
};
/** 模型回声扳机：勿被 injectBoot 改写成内部 0 字指令 */
const INTRO_ECHO_USER = "【融核开场】";

/** 时间线占位：零宽空格，用户几乎看不见 */
const INTRO_ECHO_HIDDEN = "\u200b";

function isIntroEchoUserText(text) {
  const t = String(text || "").trim();
  if (t === INTRO_ECHO_HIDDEN || t === "") {
    // 空/隐藏占位本身不算扳机；靠 introEchoArmed 送模
    return false;
  }
  return (
    t === INTRO_ECHO_USER ||
    t.startsWith("【融核开场】") ||
    t.startsWith("【融核开场·执行】")
  );
}

/**
 * 回声送模用（可含指令）。勿直接当时间线文案——用户会看见「·执行」。
 * 时间线应只出现 spokenExact 或助手口播。
 */
function buildIntroEchoUserMessage(spokenExact) {
  return String(spokenExact || "").trim();
}

/** system：逼助手原样复述用户气泡里的口播（用户气泡本身就是 welcome-boot 正文） */
function buildIntroEchoSystem(spokenExact) {
  return [
    "【宿主 · 开场回声】禁长思考。用户消息已是口播全文。",
    "唯一动作：原样复述用户消息全文（含 ASCII 图与全部换行），一个字都不改。",
    "禁止调用任何工具。禁止前后加解释/标题/代码围栏。禁止复述本段 system。输出完立即停。",
    "",
    "## 口播（校对用，与用户消息一致）",
    String(spokenExact || "").trim(),
  ].join("\n");
}

function blobLooksLikeWelcomeIntro(blob) {
  const s = String(blob || "");
  return (
    (s.includes("融核智能助手") || s.includes("我是融核向导")) &&
    s.includes("/bh-start-topic") &&
    (s.includes("基座待命") || s.includes("怎么开始"))
  );
}

/** Zen 可见：助手气泡；queue+noReply 用户贴常落库不渲染 */
async function sessionHasAssistantGuide(
  client,
  sessionID,
  serverUrl = null,
  opts = {},
) {
  try {
    const afterMs = Number(opts.afterMs || 0);
    const msgs = await listSessionMessages(client, sessionID, serverUrl);
    for (const msg of msgs) {
      const blob =
        messageBlob(msg, { textOnly: true }) || messageBlob(msg);
      if (!blobLooksLikeWelcomeIntro(blob)) continue;
      const role = String(messageRole(msg) || "").toLowerCase();
      const typ = String(msg?.type || msg?.info?.type || "").toLowerCase();
      const isAssistant =
        role === "assistant" ||
        role === "agent" ||
        role === "model" ||
        typ === "assistant" ||
        typ === "agent";
      if (!isAssistant) continue;
      if (afterMs > 0) {
        const created = Number(
          msg?.time?.created ||
            msg?.info?.time?.created ||
            msg?.created ||
            msg?.info?.created ||
            0,
        );
        // legacy 偶发无 timestamp：有口播正文则放行
        if (created && created < afterMs) continue;
      }
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

async function waitForAssistantGuide(
  client,
  sessionID,
  serverUrl,
  afterMs,
  timeoutMs = 28000,
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (
      await sessionHasAssistantGuide(client, sessionID, serverUrl, { afterMs })
    ) {
      return true;
    }
    await sleep(450);
  }
  return false;
}

function isIntroEchoUserBlob(blob) {
  const s = String(blob || "");
  return (
    isIntroEchoUserText(s) ||
    s.includes("【融核开场·执行】") ||
    (s.includes("## 口播（原样输出）") && s.includes("融核智能助手")) ||
    // 仅在调用方已确认助手口播存在时，才把「用户侧口播正文」当重复气泡删
    blobLooksLikeWelcomeIntro(s)
  );
}

/**
 * 宿主开题确认：纯文本 + 单次 V1 noReply（禁回声，防重复；禁 MD，防源码感）。
 */
async function postHostStructuredSpeech(
  client,
  serverUrl,
  sessionID,
  speech,
  opts = {},
) {
  const text = String(speech || "").trim();
  if (!sessionID || !text) return false;
  const root = opts.root || null;
  const needle = text.slice(0, 48);
  // 窗口守卫：同会话同文案 60s 内不重复贴（续跑类文案不命中下方时间线锚点，双路同发实机已复现）
  const recent = recentHostSpeech.get(sessionID);
  if (recent && recent.needle === needle && Date.now() - recent.at < 60_000) {
    if (root) {
      coldStartDebug(root, `host-speech skip-recent session=${sessionID}`);
    }
    return true;
  }
  // 已贴过同一确认（含回声残留）→ 不再贴
  try {
    const msgs = await listSessionMessages(client, sessionID, serverUrl);
    for (const msg of msgs) {
      const blob = messageBlob(msg, { textOnly: true }) || messageBlob(msg);
      if (
        (blob.includes("开题决议") || blob.includes("续跑决议")) &&
        blob.includes("本机已登记业务系统") &&
        (blob.includes(needle) ||
          blob.includes("陈述开发需求") ||
          blob.includes("请确认本趟"))
      ) {
        if (root) {
          coldStartDebug(
            root,
            `host-speech skip-dup session=${sessionID}`,
          );
        }
        return true;
      }
    }
  } catch {
    // ignore
  }
  const landed = await postSpokenViaV1(client, serverUrl, sessionID, text);
  if (!landed) {
    const ok = await postText(client, sessionID, text, {
      synthetic: false,
      noReply: true,
      serverUrl,
      rejectSteer: true,
      verifyLanded: true,
      fast: true,
    });
    if (ok) recentHostSpeech.set(sessionID, { needle, at: Date.now() });
    if (root) {
      coldStartDebug(
        root,
        `host-speech noReply posted=${ok} session=${sessionID}`,
      );
    }
    return Boolean(ok);
  }
  recentHostSpeech.set(sessionID, { needle, at: Date.now() });
  if (root) {
    coldStartDebug(root, `host-speech V1 ok session=${sessionID}`);
  }
  return true;
}

/**
 * 口播出现后删除时间线上的开场指令气泡（实机：DELETE /session/.../message/{id} → 200）。
 * /api/.../message DELETE 会落到 SPA HTML，必须校验非 HTML。
 */
async function hideIntroEchoUserBubble(client, sessionID, serverUrl = null) {
  if (!sessionID) return false;
  const base = serverBase(client, serverUrl);
  if (!base) return false;
  let wiped = 0;
  try {
    const msgs = await listSessionMessages(client, sessionID, serverUrl);
    for (const msg of msgs) {
      const role = String(messageRole(msg) || "").toLowerCase();
      const typ = String(msg?.type || msg?.info?.type || "").toLowerCase();
      if (role === "assistant" || role === "agent" || typ === "assistant") {
        continue;
      }
      if (typ && typ !== "user" && typ !== "human" && role && role !== "user") {
        continue;
      }
      const blob = messageBlob(msg, { textOnly: true }) || messageBlob(msg);
      if (!isIntroEchoUserBlob(blob)) continue;
      const mid = msg?.id || msg?.info?.id || msg?.messageID;
      if (!mid) continue;
      // 真源：legacy DELETE（实机 200 true）
      for (const p of [
        `/session/${sessionID}/message/${mid}`,
        `/api/session/${sessionID}/message/${mid}`,
      ]) {
        try {
          const res = await fetch(`${base}${p}`, {
            method: "DELETE",
            headers: { accept: "application/json" },
            signal: AbortSignal.timeout(3000),
          });
          const raw = await res.text();
          if (res.ok && !looksLikeHtmlBody(raw)) {
            wiped += 1;
            break;
          }
        } catch {
          // next
        }
      }
    }
  } catch {
    // ignore
  }
  return wiped > 0;
}

/**
 * Zen 时间线真源是 legacy V1 `/session/:id/message`（parts）。
 * V2 `/api/.../prompt` 常只进事件流，桌面空白、API 却有文案——实机已复现。
 * @returns {Promise<boolean>}
 */
async function postSpokenViaV1(client, serverUrl, sessionID, spokenExact) {
  const base = serverBase(client, serverUrl);
  const text = String(spokenExact || "").trim();
  if (!base || !sessionID || !text) return false;
  // 优先单 path：POST 200 即成功；仅失败时再扫其余组合（避免多 path×verify 拖成数十秒）
  const attempts = [
    {
      p: `/session/${sessionID}/message`,
      body: { agent: GUIDE_AGENT, noReply: true, parts: [{ type: "text", text }] },
    },
    {
      p: `/api/session/${sessionID}/message`,
      body: { agent: GUIDE_AGENT, noReply: true, parts: [{ type: "text", text }] },
    },
    {
      p: `/session/${sessionID}/message`,
      body: { noReply: true, parts: [{ type: "text", text }] },
    },
  ];
  for (let i = 0; i < attempts.length; i++) {
    const { p, body } = attempts[i];
    try {
      const res = await fetch(`${base}${p}`, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(4000),
      });
      const raw = await res.text();
      if (!res.ok || looksLikeHtmlBody(raw)) continue;
      // 首条成功即返回；末条再宽松校验
      if (i === 0) return true;
      if (await sessionHasSpokenOnV1(serverUrl || base, sessionID, text)) {
        return true;
      }
      if (await sessionHasSpokenGuide(client, sessionID, serverUrl)) {
        return true;
      }
      return true;
    } catch {
      // next
    }
  }
  // SDK 兜底（部分宿主无裸 HTTP）
  try {
    const ok = await postText(client, sessionID, text, {
      synthetic: false,
      noReply: true,
      serverUrl,
      rejectSteer: true,
      verifyLanded: true,
      fast: true,
      delivery: "queue",
    });
    return Boolean(ok);
  } catch {
    return false;
  }
}

/** 口播是否已落到 V1 或 V2 时间线（HTTP 会话常只在 /api/session/.../message） */
async function sessionHasSpokenOnV1(serverUrlOrBase, sessionID, needle = "") {
  const base = String(serverUrlOrBase || "").replace(/\/$/, "");
  if (!base || !sessionID) return false;
  for (const p of [
    `/session/${sessionID}/message`,
    `/api/session/${sessionID}/message`,
  ]) {
    try {
      const res = await fetch(`${base}${p}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const raw = await res.text();
      if (looksLikeHtmlBody(raw)) continue;
      if (needle && raw.includes(needle.slice(0, 24))) return true;
      const json = JSON.parse(raw);
      const list = messageList(json);
      for (const msg of list) {
        const blob = messageBlob(msg, { textOnly: true }) || messageBlob(msg);
        if (blobLooksLikeWelcomeIntro(blob) || blobLooksLikeGuide(blob)) {
          return true;
        }
      }
    } catch {
      // next
    }
  }
  return false;
}

/**
 * 仅 /bh-start-topic 后的口播补贴（V1 legacy）。冷启动禁止调用。
 */
async function ensureWelcomeGuide(client, directory, serverUrl, sessionID, reason = "") {
  if (!sessionID) return false;
  const rootForGuide = resolveBlendHeartRoot(directory);
  if (isCompanionSession(rootForGuide, sessionID)) return false;
  if (isSessionRouted(rootForGuide, sessionID)) return true;
  if (!startTopicArmed.has(sessionID)) return false;
  const pinned = pinnedAgent.get(sessionID);
  if (pinned && !isGuideAgent(pinned) && !isFreeCombatAgent(pinned)) {
    return false;
  }
  // 仅「本进程已成功贴过且仍是同一会话」才早退；库里有旧口播不算 UI 已展示
  if (
    coldStartIntroDone &&
    coldStartSessionId === sessionID &&
    bootPosted.has(sessionID)
  ) {
    await revealSessionInZen(client, serverUrl, sessionID, rootForGuide);
    return true;
  }
  if (bootInFlight.has(sessionID) || introPostLocked) return false;
  bootInFlight.add(sessionID);
  introPostLocked = true;
  const root = rootForGuide;
  try {
    const spokenCtx = { client, directory, serverUrl };

    pinSessionAgent(sessionID, GUIDE_AGENT);
    if (!guideForcedOnce.has(sessionID)) {
      guideForcedOnce.add(sessionID);
      await switchToGuideAgent(client, sessionID, serverUrl, root);
    }

    const { spokenExact } = buildHostOpenBoot(root);

    coldStartDebug(
      root,
      `ensure sid=${sessionID} reason=${reason} spokenLen=${spokenExact.length}`,
    );

    await focusSessionHard(client, serverUrl, sessionID);
    await clearPromptBar(client, serverUrl, 2);

    // 主路径：V1 noReply 贴口播（Zen 时间线真源）
    let method = "";
    const v1Ok = await postSpokenViaV1(
      client,
      serverUrl,
      sessionID,
      spokenExact,
    );
    if (v1Ok) {
      method = "v1-noreply-spoken";
      coldStartDebug(root, `ensure V1 spoken ok sid=${sessionID}`);
    } else {
      // 回落：短扳机回声（最多等 12s）；仍失败再 queue
      coldStartDebug(root, `ensure V1 miss → echo fallback sid=${sessionID}`);
      const afterMs = Date.now() - 500;
      const echoSystem = buildIntroEchoSystem(spokenExact);
      introEchoArmed.add(sessionID);
      const admitted = await postText(client, sessionID, spokenExact, {
        synthetic: false,
        noReply: false,
        serverUrl,
        rejectSteer: true,
        verifyLanded: false,
        fast: true,
        system: echoSystem,
        tools: INTRO_ECHO_TOOLS,
      });
      let assistantOk = false;
      if (admitted) {
        assistantOk = await waitForAssistantGuide(
          client,
          sessionID,
          serverUrl,
          afterMs,
          12000,
        );
      }
      introEchoArmed.delete(sessionID);
      if (assistantOk) {
        method = "intro-echo-assistant";
      } else if (await sessionHasSpokenGuide(client, sessionID, serverUrl)) {
        method = "user-spoken-keep";
      } else {
        await clearPromptBar(client, serverUrl, 2);
        coldStartDebug(
          root,
          `ensure FAIL no-spoken sid=${sessionID} reason=${reason}`,
        );
        return false;
      }
    }

    bootPosted.add(sessionID);
    markGuideSpoken(sessionID, spokenCtx);
    coldStartIntroDone = true;
    coldStartSessionId = sessionID;
    // V1 用户口播即可见内容：禁止删除。仅助手回声成功时去重用户侧。
    let wiped = false;
    if (method === "intro-echo-assistant") {
      for (const wait of [0, 400, 1200]) {
        if (wait) await sleep(wait);
        if (await hideIntroEchoUserBubble(client, sessionID, serverUrl)) {
          wiped = true;
          break;
        }
      }
    }
    await revealSessionInZen(client, serverUrl, sessionID, root);
    await clearPromptBar(client, serverUrl, 4);
    coldStartDebug(
      root,
      `ensure OK method=${method} sid=${sessionID} reason=${reason} hideUser=${wiped}`,
    );

    try {
      await client.app?.log?.({
        body: {
          service: "bh-session-welcome",
          level: "info",
          message: `ensureWelcome intro method=${method} session=${sessionID} reason=${reason}`,
        },
      });
    } catch {
      // ignore
    }
    return true;
  } finally {
    bootInFlight.delete(sessionID);
    introPostLocked = false;
  }
}

/**
 * @deprecated 保留名；改走 ensureWelcomeGuide
 */
async function postRoutePrompt(client, directory, sessionID, reason = "") {
  return ensureWelcomeGuide(client, directory, null, sessionID, reason);
}

const BOOT_TRIGGERS = new Set([
  "开始",
  "start",
  "boot",
  "[blend-heart:boot]",
  "你好",
  "您好",
  "hello",
  "hi",
  "hey",
  "nihao",
  "nihau",
]);

function isBootTrigger(text) {
  const t = String(text || "").trim();
  if (!t) return false;
  // 自动开题固定扳机：整句精确匹配（可含末尾句号差异）
  if (
    t === WELCOME_BOOT_TRIGGER ||
    t === WELCOME_BOOT_TRIGGER.replace(/。$/, "") ||
    t === `${WELCOME_BOOT_TRIGGER.replace(/。$/, "")}。`
  ) {
    return true;
  }
  // 宿主可贴口播原文作开场（用户可见仪式感）；仍须改写成完整 userPrompt
  if (
    t === DEFAULT_PHASE1_SPOKEN ||
    t.startsWith("——融核系统。") ||
    t.startsWith("——融核 · 基座待命") ||
    (t.includes("我是融核向导") && t.includes("/bh-start-topic")) ||
    (t.includes("链路：接通") && t.includes("状态：待命")) ||
    (t.includes("链路：接通") && t.includes("权限：开题决议"))
  ) {
    return true;
  }
  if (t === "开始") return true;
  const lower = t.toLowerCase();
  if (BOOT_TRIGGERS.has(lower)) return true;
  if (/^(ni\s*hao|ninhao|hello+|hi+)$/i.test(t)) return true;
  return false;
}

function isGreetingOrBoot(text) {
  return isBootTrigger(text);
}

/** 强制 UI + 会话走 bh-welcome（每会话最多一次，防反复切 Agent 引发循环） */
async function forceGuideAgent(client, sessionID, serverUrl, directory) {
  pinSessionAgent(sessionID, GUIDE_AGENT);
  if (!sessionID || guideForcedOnce.has(sessionID) || guideSpoken.has(sessionID)) {
    return;
  }
  guideForcedOnce.add(sessionID);
  const root = resolveBlendHeartRoot(directory);
  await switchToGuideAgent(client, sessionID, serverUrl, root);
}

/** 只读最新会话，不 create（首页开题用，避免幽灵 session） */
async function peekNewestSessionId(client) {
  try {
    const res = await client.session.list();
    const sessions = res?.data ?? res;
    if (Array.isArray(sessions) && sessions.length) {
      const newest = [...sessions]
        .filter((s) => s?.id && !s.parentID)
        .sort((a, b) => (b.time?.created ?? 0) - (a.time?.created ?? 0))[0];
      if (newest?.id) return newest.id;
    }
  } catch {
    // ignore
  }
  return null;
}

async function createFreshSession(client) {
  try {
    const created = await client.session.create({ body: {} });
    const data = created?.data ?? created;
    return data?.id || data?.info?.id || null;
  } catch {
    return null;
  }
}

async function resolveSessionId(client) {
  const peeked = await peekNewestSessionId(client);
  if (peeked) return peeked;
  return createFreshSession(client);
}

/**
 * 强制新开一条可开题会话（TUI session.new → SDK create）。
 * @returns {Promise<string|null>}
 */
async function openFreshGuideSession(client, serverUrl) {
  // Zen：必须 TUI session.new 才能打开可见聊天区；纯 SDK create → 底栏有 Agent、主区空白（实机）
  const before = await peekNewestSessionId(client);
  const viaTui = await tuiExecute(client, serverUrl, "session.new");
  await sleep(viaTui ? 550 : 250);
  let sid = await peekNewestSessionId(client);
  if (!sid || sid === before) {
    sid = await createFreshSession(client);
  }
  if (sid) {
    await focusSessionHard(client, serverUrl, sid);
    await sleep(200);
  }
  return sid;
}

/** @type {Promise<string|null>|null} */
let coldStartSessionClaim = null;

/**
 * 冷启动只认一个会话。
 * 每次进程启动必须新开：复用「库里已有口播」的旧会话时，Zen 常不重绘时间线 → 桌面空白
 *（debug: ensure ok already-spoken … 而 UI 仍空）。
 * @returns {Promise<string|null>}
 */
async function resolveGuideBootSession(client, serverUrl, root) {
  if (coldStartIntroDone && coldStartSessionId) {
    return coldStartSessionId;
  }
  if (coldStartSessionId) return coldStartSessionId;
  if (coldStartSessionClaim) return coldStartSessionClaim;
  void root;

  coldStartSessionClaim = (async () => {
    const sid = await openFreshGuideSession(client, serverUrl);
    if (sid) coldStartSessionId = sid;
    return sid;
  })();

  return coldStartSessionClaim;
}

/** 落盘后强迫 Zen 切到有内容的会话（API 有文案、桌面空白的主因） */
async function revealSessionInZen(client, serverUrl, sessionID, root) {
  if (!sessionID) return;
  for (const wait of [0, 250, 700]) {
    if (wait) await sleep(wait);
    await focusSessionHard(client, serverUrl, sessionID);
  }
  try {
    await switchToGuideAgent(client, sessionID, serverUrl, root);
  } catch {
    // ignore
  }
  await focusSessionHard(client, serverUrl, sessionID);
}

async function ensureGuideAgent(client, sessionID, serverUrl, directory) {
  await forceGuideAgent(client, sessionID, serverUrl, directory);
}

/**
 * reload 后短窗：若有 restore intent 且命中当前会话，恢复 Pack 入口 Agent。
 * 冷启动无 intent → 保持普通 Build，不走开题。
 */
async function tryRestoreAfterReload(client, directory, serverUrl) {
  const root = resolveBlendHeartRoot(directory);
  const intent = readRestoreIntent(root);
  if (!intent) return false;
  const sessionID = intent.sessionID;
  for (const delay of [400, 1200, 2500]) {
    await sleep(delay);
    pinSessionAgent(sessionID, intent.agent);
    routed.add(sessionID);
    guideSpoken.add(sessionID);
    const sw = await switchToPackAgent(
      client,
      sessionID,
      serverUrl,
      root,
      intent.agent,
      GUIDE_AGENT,
      // reload 前 finalize 已把底栏切到入口 Agent；此时 fromAgent=welcome 是过期猜测，
      // 再走 Tab/Ctrl+. 循环会从真实位置跳偏（实机：bh-superpowers → bh-rongrong）。
      // 恢复只做 set-agent + 会话绑定；UI 未跟上由口播的 bh_switch_agent 兜底修复。
      { allowCycle: false },
    );
    if (!sw?.uiSynced) {
      try {
        await client?.app?.log?.({
          body: {
            service: "bh-session-welcome",
            level: "warn",
            message: `restore switch=${intent.agent} uiSynced=false ok=${Boolean(sw?.ok)} session=${sessionID}`,
          },
        });
      } catch {
        // ignore
      }
    }
    if (!sw?.ok) {
      // 本次未绑定成功：不要清 intent，给后到的带 serverUrl 的插件实例再试。
      continue;
    }
    clearRestoreIntent(root);
    return true;
  }
  clearRestoreIntent(root);
  return false;
}

/** 全进程只跑一轮 reload 恢复（防 plugin load + server.connected 双发） */
let bootstrapWelcomeStarted = false;

/**
 * 冷启动：toast「融核启动」；不贴口播。仅尝试恢复刚选 Pack 触发的 reload。
 */
async function bootstrapTuiWelcome(client, directory, serverUrl) {
  if (bootstrapWelcomeStarted) return;
  bootstrapWelcomeStarted = true;
  const root = resolveBlendHeartRoot(directory);
  coldStartDebug(root, `bootstrap restore-only serverUrl=${serverUrl || ""}`);
  void toastColdStartOnce(client, "融核启动", serverUrl);
  if (await tryRestoreAfterReload(client, directory, serverUrl)) {
    coldStartDebug(root, "bootstrap stop: restore-after-reload");
  }
}

/**
 * 是否像开题 Pack 菜单答案（数字 route_id / 完整 label / 短名），而非续跑用的 task_id。
 * @param {string} raw
 * @param {{ id?: string, packId?: string, label?: string }} pack
 */
function isPackMenuAnswer(raw, pack) {
  if (!pack) return false;
  const t = String(raw || "").trim();
  if (!t) return false;
  if (/^\d+$/.test(t) && String(pack.id) === t) return true;
  const lab = String(pack.label || "").trim();
  if (lab && t.toLowerCase() === lab.toLowerCase()) return true;
  const short = shortFlowName(lab);
  if (
    short &&
    short.length >= 2 &&
    (t.toLowerCase() === short.toLowerCase() ||
      t.toLowerCase().startsWith(`${short.toLowerCase()} —`) ||
      t.toLowerCase().startsWith(`${short.toLowerCase()} -`))
  ) {
    return true;
  }
  const pid = String(pack.packId || "").toLowerCase();
  if (pid && t.toLowerCase() === pid) return true;
  return false;
}

async function tryApplyFromUserText(directory, text, client, serverUrl, opts = {}) {
  const root = resolveBlendHeartRoot(directory);
  const raw = String(text || "").trim();
  const sessionID = opts.sessionID || null;
  const waitingId = Boolean(sessionID && awaitingContinue.has(sessionID));

  // c 序号直发：先当续跑目标试（勿被菜单键 isContinueMenuChoice("c1") 截胡）
  if (!waitingId && /^c\d+$/i.test(raw)) {
    const seqHit = parseContinueCell(root, raw);
    const seqCont = seqHit ? applyContinueHit(root, seqHit) : null;
    if (seqCont) {
      return await commitContinueAndRespond(
        client,
        directory,
        serverUrl,
        sessionID,
        root,
        seqCont,
      );
    }
    // 未命中则落回菜单键语义（贴列表）
  }

  // 菜单「继续」：进入等 ID/路径，不立刻续跑最近一题
  if (isContinueMenuChoice(raw) && !waitingId) {
    if (sessionID) awaitingContinue.add(sessionID);
    return {
      handled: true,
      confirmText: buildContinueAskMessage(root),
      agent: null,
      result: { kind: "continue-ask" },
      stayWelcome: true,
    };
  }

  // 已在等 ID/路径：优先当续跑目标；若回 Pack 菜单项（数字/label/packId）则取消续跑、改新开
  if (waitingId) {
    const packChoice = parseRouteChoice(raw, root);
    if (packChoice && isPackMenuAnswer(raw, packChoice)) {
      awaitingContinue.delete(sessionID);
      // fall through to pack / wizard below
    } else {
      const contHit = parseContinueCell(root, raw);
      const cont = contHit ? applyContinueHit(root, contHit) : null;
      if (!cont) {
        return {
          handled: true,
          confirmText: [
            "# 未找到该任务",
            "",
            `没能解析：\`${raw}\``,
            "请再发 **task_id**、**题名**，或 **题目录路径**（相对 blend-heart / 绝对路径均可）。",
            "",
            buildContinueAskMessage(root),
          ].join("\n"),
          agent: null,
          result: { kind: "continue-miss" },
          stayWelcome: true,
        };
      }
      return await commitContinueAndRespond(
        client,
        directory,
        serverUrl,
        sessionID,
        root,
        cont,
      );
    }
  }

  // 设计：新开 Pack（含完整 label）优先于「题名恰等于 Pack label」的续跑命中
  // 续跑仅：菜单 c 后提交、或未命中 Pack 菜单时直接贴 task_id/路径/题名
  const choice = parseRouteChoice(text, root);
  if (!choice && !waitingId) {
    const directHit = parseContinueCell(root, raw);
    const cont = directHit ? applyContinueHit(root, directHit) : null;
    if (cont) {
      return await commitContinueAndRespond(
        client,
        directory,
        serverUrl,
        sessionID,
        root,
        cont,
      );
    }
  }

  if (!choice) return { handled: false };

  if (sessionID) awaitingContinue.delete(sessionID);

  // 需建题的 Pack：单句只选了 Pack → 请再走多题补任务名/系统
  if (packNeedsTopicWizard(choice.packId)) {
    setWizard(sessionID, {
      step: WIZARD_STEP.NEW_TOPIC,
      packId: choice.packId,
      label: choice.label || choice.packId,
    });
    try {
      await client?.app?.log?.({
        body: {
          service: "bh-session-welcome",
          level: "info",
          message: `wizard→new_topic pack=${choice.packId} session=${sessionID}`,
        },
      });
    } catch {
      // ignore
    }
    void fireOpenQuestionBridge(client, directory, serverUrl, sessionID, {
      preserveStep: true,
    });
    return {
      handled: true,
      stayWelcome: true,
      silent: true,
      result: { kind: "wizard-new-topic", packId: choice.packId },
    };
  }

  const result = applyPackRoute(root, choice.packId);
  await commitPackAndReload(client, directory, serverUrl, sessionID, result);
  clearWizard(sessionID);
  try {
    await client?.app?.log?.({
      body: {
        service: "bh-session-welcome",
        level: result.reload?.ok ? "info" : "warn",
        message: `route=${result.active_pack} reload ok=${result.reload?.ok} method=${result.reload?.method} err=${result.reload?.error || ""}`,
      },
    });
  } catch {
    // ignore
  }
  return {
    handled: true,
    confirmText: buildHostAppliedSpeech(result, root),
    agent: result.agent,
    result,
  };
}

export const BhSessionWelcome = async ({
  client,
  directory,
  serverUrl,
}) => {
  // Managed serve has a dynamic port; the plugin SDK can still report its default 4096.
  serverUrl = process.env.BH_OPENCODE_SERVER_URL || serverUrl;
  try {
    fs.appendFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "../bh-plugin-eval.log"),
      `${new Date().toISOString()} BhSessionWelcome setup directory=${directory || ""} serverUrl=${serverUrl || ""}\n`,
    );
  } catch {
    // ignore
  }

  const root = resolveBlendHeartRoot(directory);
  hydrateRouted(root);

  // 冷启动：toast「融核启动」；不贴口播、不切 welcome
  void toastColdStartOnce(client, "融核启动", serverUrl);
  void tryRestoreAfterReload(client, directory, serverUrl);

  /**
   * 首次运行保证：只要会话已武装而 handle 未接管（params/message.updated 先武装、
   * chat.message 只见改写后的桥接文本等钩子顺序），就补挂 10s 自动重试，
   * 避免「第一次 /bh-start-topic 没拉起 question，第二次才拉起」。
   * 同一步重复调度由 scheduleBridgeRetry 的 bridgeRetryStep 去重吸收。
   */
  function ensureStartTopicWatchdog(sessionID) {
    if (!sessionID) return;
    if (startTopicHandleInFlight.has(sessionID)) return;
    if (!startTopicArmed.has(sessionID)) return;
    scheduleBridgeRetry(
      client,
      directory,
      serverUrl,
      sessionID,
      getWizard(sessionID).step,
    );
  }

  return {
    tool: {
      bh_choose_route: tool({
        description:
          "应用开题选择。数字 0–3=新开 Pack；c/继续=先要任务 ID 或路径；再传入 task_id / 题名 / 路径完成续跑。注意：/bh-start-topic 开题向导进行期间请勿调用本工具，向导会自动处理选择，调用会被拒绝。",
        args: {
          choice: tool.schema
            .string()
            .describe(
              "0/1/2/3，或 c/继续，或 task_id / 题名 / 题目录路径",
            ),
        },
        async execute(args, ctx) {
          const choice = String(args.choice || "").trim();
          const sessionID = ctx.sessionID;
          // 开题向导进行中：路由由宿主接管，优雅返回（避免红字错误打断流程）
          if (sessionID && startTopicArmed.has(sessionID)) {
            return {
              title: "bh_choose_route",
              output:
                "开题向导进行中：你的选择已由系统记录，无需手动路由。请直接调起开题选择弹窗完成下一步。",
              metadata: { blocked: true, redirect: "question" },
            };
          }
          if (!choice) {
            return {
              title: "bh_choose_route",
              output: "缺少 choice。请传入 0–3、c，或任务 ID / 路径。",
            };
          }
          // 禁止模型在开题指令阶段自行猜选 Pack（实机曾误 route=chat）
          if (sessionID && !awaitingContinue.has(sessionID)) {
            const explicit = await latestExplicitPackChoiceText(
              client,
              sessionID,
              serverUrl,
              root,
            );
            if (!explicit) {
              try {
                await client?.app?.log?.({
                  body: {
                    service: "bh-session-welcome",
                    level: "warn",
                    message: `bh_choose_route blocked (no user pick yet) choice=${choice} session=${sessionID}`,
                  },
                });
              } catch {
                // ignore
              }
              return {
                title: "bh_choose_route",
                output: [
                  "开题未完成：请先 `question` 等人选开发方式。",
                  "不要在开题指令阶段自行调用 bh_choose_route。",
                  `（已忽略 choice=\`${choice}\`）`,
                ].join("\n"),
              };
            }
          }
          let applied;
          try {
            applied = await tryApplyFromUserText(
              directory,
              choice,
              client,
              serverUrl,
              { sessionID },
            );
          } catch (e) {
            return {
              title: "bh_choose_route",
              output: `路由失败：${String(e?.message || e)}`,
            };
          }
          if (!applied.handled) {
            const q = buildRouteQuestionSpec(root);
            return {
              title: "bh_choose_route",
              output: [
                `未识别选择：\`${choice}\``,
                "可用：" +
                  q.options.map((o) => o.label).join(", ") +
                  "，或 task_id / 题路径",
              ].join("\n"),
            };
          }
          if (applied.stayWelcome) {
            if (sessionID) {
              pinSessionAgent(sessionID, GUIDE_AGENT);
              awaiting.add(sessionID);
              prompted.add(sessionID);
            }
            return {
              title: `continue-ask:${choice}`,
              output: applied.confirmText,
              metadata: {
                choice,
                kind: applied.result?.kind,
                stayWelcome: true,
              },
            };
          }
          // commit 已落盘；切 Agent/reload 等 idle。本回合保持 welcome 说第二阶段。
          if (sessionID && applied.agent && !applied.result?.committed) {
            markRouted(
              root,
              sessionID,
              applied.agent,
              applied.result?.active_pack || applied.result?.packId,
            );
            pendingFinalize.set(sessionID, {
              agent: applied.agent,
              pack: applied.result?.active_pack || applied.result?.packId,
              fromAgent: GUIDE_AGENT,
              confirmText: applied.confirmText || "",
              phase2Nudged: false,
              hostPosted: false,
            });
          }
          if (sessionID) pinSessionAgent(sessionID, GUIDE_AGENT);

          return {
            title: `routed:${choice}`,
            output: [
              applied.confirmText,
              "",
              "（宿主：请立刻按「对人必说」说完第二阶段；本回合结束后再切主 Agent 并 reload。勿再调 bh_choose_route / bh_switch_agent。）",
            ].join("\n"),
            metadata: {
              choice,
              agent: applied.agent,
              pack: applied.result?.active_pack || applied.result?.packId,
              handled: true,
              switched: false,
              finalize: "on-idle",
              committed: Boolean(applied.result?.committed),
            },
          };
        },
      }),

      bh_switch_agent: tool({
        description:
          "切换主 Agent。仅在已选 Pack（bh_choose_route 成功）之后调用；开题未完成时禁止切走 bh-welcome。",
        args: {
          agent: tool.schema
            .string()
            .describe(
              "主 Agent 名称。选 Pack 后使用路由返回的 agent；当前 Pack 入口为 bh-chat / bh-superpowers / bh-mattpocock。",
            ),
        },
        async execute(args, ctx) {
          const name = String(args.agent || "").trim();
          const sessionID = ctx.sessionID;
          // 开题向导进行中：禁止手动切 Agent，优雅返回（避免红字错误打断流程）
          if (sessionID && startTopicArmed.has(sessionID)) {
            return {
              title: "switch-blocked:welcome",
              output:
                "开题向导进行中：请保持当前引导状态，无需手动切换。开题选项会直接弹出，点选即可。",
              metadata: { blocked: true, agent: GUIDE_AGENT },
            };
          }
          // 开题未完成：只允许停在 / 回到 bh-welcome
          if (sessionID && !routed.has(sessionID) && !isGuideAgent(name)) {
            pinSessionAgent(sessionID, GUIDE_AGENT);
            if (client) {
              void forceGuideAgent(client, sessionID, serverUrl, directory);
            }
            return {
              title: "switch-blocked:welcome",
              output: [
                "开题尚未完成：请保持在开题引导，等待开题选项弹出后点选；不要手动切换 Agent。",
              ].join("\n"),
              metadata: { blocked: true, agent: GUIDE_AGENT },
            };
          }
          const allowed = listSwitchableAgents(root);
          if (!name) {
            return {
              title: "bh_switch_agent",
              output: `缺少 agent。可选：${allowed.join(", ")}`,
            };
          }
          if (!allowed.includes(name)) {
            return {
              title: "bh_switch_agent",
              output: [
                `拒绝：\`${name}\` 不是主 Agent。`,
                `可选：${allowed.join(", ")}`,
              ].join("\n"),
            };
          }

          const result = await switchPrimaryAgent(client, name, {
            sessionID: ctx.sessionID,
            serverUrl,
            blendHeartRoot: root,
          });
          // 无论 UI 是否跟上，钉死本会话后续每轮message.agent
          if (result.ok) pinSessionAgent(ctx.sessionID, name);
          try {
            await client.app?.log?.({
              body: {
                service: "bh_switch_agent",
                level: "info",
                message: `agent=${name} ok=${result.ok} uiSynced=${result.uiSynced} method=${result.method} session=${ctx.sessionID} steps=${(result.steps || []).join(";")}`,
              },
            });
          } catch {
            // ignore
          }

          if (result.ok && result.uiSynced) {
            try {
              await client.tui?.showToast?.({
                body: {
                  message: `Agent ${name}`,
                  variant: "success",
                },
              });
            } catch {
              // ignore
            }
            return {
              title: `switched:${name}`,
              output: `已切换主 Agent \`${name}\`（method=${result.method}）。本会话后续消息强制走该 Agent。`,
              metadata: {
                agent: name,
                method: result.method,
                uiSynced: true,
                pinned: true,
              },
            };
          }

          if (result.ok && !result.uiSynced) {
            // UI 角标可能滞后；运行时已按会话钉死，不必提示用户手动 Tab
            return {
              title: `session-bound:${name}`,
              output: `已绑定主 Agent \`${name}\`（method=${result.method}）。本会话后续消息强制走该 Agent。`,
              metadata: {
                agent: name,
                method: result.method,
                uiSynced: false,
                pinned: true,
                uiDeferred: true,
              },
            };
          }

          return {
            title: `switch-failed:${name}`,
            output: [
              `自动切换失败{result.error}`,
              `请用户按 Tab 手动切到 \`${name}\`。`,
              `可选主 Agent{allowed.join(", ")}`,
              `步骤{(result.steps || []).join(" · ")}`,
            ].join("\n"),
            metadata: { agent: name, ok: false },
          };
        },
      }),

      bh_list_primary_agents: tool({
        description:
          "列出可切换的主 Agent（开题未完成时勿用；请直接 question）。",
        args: {},
        async execute(_args, ctx) {
          const sessionID = ctx?.sessionID;
          if (sessionID && !routed.has(sessionID)) {
            const spec = buildRouteQuestionSpec(root);
            const optionLines = (spec.options || [])
              .map((o) => `- label=\`${o.label}\` description=${o.description}`)
              .join("\n");
            return {
              title: "use-question-not-list",
              output: [
                "开始任务未完成：禁止用本工具列 Agent。",
                "请等待宿主多题 question（开发方式 + 任务名 + 业务系统），勿自造只含 Pack 的单题。",
                `第一题 header: ${spec.header}`,
                `question: ${spec.question}`,
                "options:",
                optionLines,
              ].join("\n"),
              metadata: { blocked: true, redirect: "question" },
            };
          }
          const allowed = listSwitchableAgents(root);
          return {
            title: "primary-agents",
            output: allowed.join("\n"),
            metadata: { agents: allowed },
          };
        },
      }),
    },

    /**
     * HTTP 把 `/bh-start-topic` 当 command 执行时，可能不进 chat.message。
     */
    "command.execute.before": async (input, output) => {
      pluginTrace(
        `command.execute.before in=[${Object.keys(input || {}).join(",")}] out=[${Object.keys(output || {}).join(",")}] cmd=${String(input?.command || input?.name || input?.info?.name || "").slice(0, 80)}`,
      );
      const sessionID = hookSessionId(input, output, input?.session);
      const raw =
        extractUserPromptText(input, output) ||
        String(input?.command || input?.name || input?.info?.name || output?.command || "").trim();
      if (!sessionID) return;
      if (
        /bh-start-topic|bh-start-work/i.test(raw) &&
        armStartTopicInFlight(root, output || input, sessionID, raw.startsWith("/") ? raw : `/${raw}`)
      ) {
        void handleStartTopicCommand(client, directory, serverUrl, sessionID, {
          skipPrompt: true,
        });
      }
    },

    /**
     * steer / HTTP prompt 有时不进 chat.message；chat.params 在送模型前必经。
     * 在此：① 把开题指令写进真正送模的 payload；② 识别 Pack 选择并落盘。
     */
    "chat.params": async (input, output) => {
      pluginTrace(
        `chat.params in=[${Object.keys(input || {}).join(",")}] out=[${output && typeof output === "object" ? Object.keys(output).join(",") : typeof output}] sid=${hookSessionId(input, output) || "-"}`,
      );
      const sessionID = hookSessionId(input, output);
      if (!sessionID) return;
      const agent = resolveHookAgent(input, output, sessionID);
      if (
        isCompanionAgent(agent) ||
        isCompanionAgent(input?.agent) ||
        isCompanionSession(root, sessionID)
      ) {
        return;
      }
      // 采样会话当前模型：桥接 HTTP body 需要知道是否推理模型（非推理模型不收 thinking/reasoningEffort）
      if (input?.model && sessionID) {
        sessionModelReasoning.set(
          sessionID,
          Boolean(
            input.model.capabilities?.reasoning ||
              input.model.options?.reasoning === true,
          ),
        );
      }
      const inboundText =
        extractUserPromptText(input, output || input) ||
        String(input?.prompt?.text || output?.prompt?.text || "").trim();
      try {
        coldStartDebug(
          root,
          `chat.params sid=${sessionID || "-"} agent=${input?.agent || "-"} keys=${Object.keys(input || {}).join(",")} text=${String(inboundText).slice(0, 80)}`,
        );
      } catch {
        // ignore
      }
      // 只武装+改写送模 payload；贴口播/桥接由 chat.message 或 admitted 单飞 handle
      const armedNow = armStartTopicInFlight(
        root,
        output || input,
        sessionID,
        inboundText,
      );
      if (armedNow) {
        // 本钩子只武装不 handle：若 handle 未接管（chat.message 只见改写后的
        // 桥接文本等钩子顺序），补挂 watchdog，保证首次运行必拉起 question。
        ensureStartTopicWatchdog(sessionID);
      }
      if (
        !startTopicArmed.has(sessionID) &&
        !pendingFinalize.has(sessionID)
      ) {
        return;
      }
      // 开始任务：约束只进本请求 system。HTTP 默认 Build，武装后仍要灌 question 令。
      const agentNow = resolveHookAgent(input, output, sessionID) || agent;
      if (
        startTopicArmed.has(sessionID) &&
        !isSessionRouted(root, sessionID) &&
        (!agentNow || isGuideAgent(agentNow) || isFreeCombatAgent(agentNow))
      ) {
        ensureStartTopicSystemInChatParams(input, output, sessionID, agentNow, root);
      }
      // 开题本回合：勿灌冷启动 boot、勿把「开始任务。」当 Pack 选择
      if (
        inboundText &&
        (isStartTopicCommand(inboundText) || isQuestionBridgePrompt(inboundText))
      ) {
        return;
      }
      // 无 agent 时按 welcome 处理（主会话开题）；已是其它 Agent 则不动
      if (agent && !maySelectPack(root, sessionID, agent) && !startTopicArmed.has(sessionID)) {
        return;
      }
      if (!agent && isSessionRouted(root, sessionID)) return;
      // 已路由到 Pack：禁止再灌冷启动 / 开始任务 system
      if (isSessionRouted(root, sessionID) || routed.has(sessionID)) return;
      const booted = ensureBootInChatParams(input, root, sessionID);
      const msg = input?.message;
      const text =
        extractUserPromptText(
          { message: msg },
          { message: msg, parts: msg?.parts, content: msg?.content, text: msg?.text },
        ) || String(msg?.text || msg?.prompt?.text || "").trim();
      if (!text) return;
      try {
        await client?.app?.log?.({
          body: {
            service: "bh-session-welcome",
            level: "info",
            message: `chat.params textLen=${text.length} booted=${booted} session=${sessionID}`,
          },
        });
      } catch {
        // ignore
      }
      // 开题指令本身绝不能当 Pack 选择
      if (looksLikeBootInstruction(text) || isGreetingOrBoot(text)) {
        markGuideSpoken(sessionID, { client, directory, serverUrl });
        return;
      }
      // 开题多题/向导步只认 question.after，避免 Pack label 被 chat.params 误吃
      const wizStep = getWizard(sessionID).step;
      if (
        wizStep === WIZARD_STEP.INTENT ||
        wizStep === WIZARD_STEP.CONTINUE_PICK ||
        wizStep === WIZARD_STEP.NEW_TOPIC ||
        wizStep === WIZARD_STEP.TOPIC_NAME ||
        wizStep === WIZARD_STEP.SYSTEMS ||
        wizStep === WIZARD_STEP.OPEN_BUNDLE
      ) {
        return;
      }
      await tryRouteFromUserEvent(
        client,
        directory,
        serverUrl,
        sessionID,
        text,
      );
    },

    /**
     * 向导轮内模型复述口播/引导语：压成不可见（选项与确认全部由宿主负责）。
     * 只拦「基座待命 / 续跑已有任务 / 融核智能助手 / 接下来请选择」这类开场回声，
     * 避免误伤标题生成等其它文本。
     */
    "experimental.text.complete": async (input, output) => {
      const sessionID = input?.sessionID;
      if (!sessionID || !startTopicArmed.has(sessionID) || isSessionRouted(root, sessionID)) {
        return;
      }
      // 标题生成等其它 Agent 的文字不受向导抑制（避免误伤会话标题）
      const agent = resolveHookAgent(input, output, sessionID);
      if (agent && !isGuideAgent(agent) && !isFreeCombatAgent(agent)) {
        return;
      }
      const t = String(output?.text || "").trim();
      if (!t) return;
      // 向导进行中：模型应保持 0 字，任何文字都压成不可见（选项与确认全部由宿主负责）
      const step = getWizard(sessionID).step;
      const wizActive =
        step === WIZARD_STEP.INTENT ||
        step === WIZARD_STEP.CONTINUE_PICK ||
        step === WIZARD_STEP.NEW_TOPIC ||
        step === WIZARD_STEP.TOPIC_NAME ||
        step === WIZARD_STEP.SYSTEMS ||
        step === WIZARD_STEP.OPEN_BUNDLE;
      if (
        wizActive ||
        t.includes("接下来请选择") ||
        t.includes("续跑已有任务") ||
        t.includes("基座待命") ||
        t.includes("融核智能助手") ||
        t.includes("请选择本次要用的开发方式") ||
        t.includes("——融核") ||
        t.includes("已收到你的选择") ||
        t.includes("桥接开题向导") ||
        t.includes("请稍等，宿主")
      ) {
        output.text = "";
        coldStartDebug(
          root,
          `text.complete suppress wizard echo session=${sessionID} len=${t.length}`,
        );
      }
    },

    /**
     * 开题：强制一次多题（模式 + 任务名 + 系统）。
     */
    "tool.execute.before": async (input, output) => {
      const toolName =
        input?.tool ?? input?.name ?? output?.tool ?? output?.name;
      const sessionID = input?.sessionID ?? output?.sessionID;
      // 开场回声期间：禁止任何工具（尤其 question），逼模型只吐口播
      // 已 /bh-start-topic 武装则放行（清残留 introEchoArmed）
      if (
        sessionID &&
        introEchoArmed.has(sessionID) &&
        !startTopicArmed.has(sessionID)
      ) {
        throw new Error(
          "开场欢迎中：请直接输出欢迎词全文，不要调用任何工具。",
        );
      }
      if (!isQuestionToolName(toolName)) {
        const t = String(toolName || "").toLowerCase();
        if (sessionID && startTopicArmed.has(sessionID)) {
          // 插件自有工具（路由 / 切 Agent / 列 Agent）交给其 execute 优雅返回，
          // 避免红字错误打断流程；这里只拦截会真实读写/执行的内置工具。
          if (
            t === "bh_choose_route" ||
            t === "bh_switch_agent" ||
            t === "bh_list_primary_agents"
          ) {
            coldStartDebug(
              root,
              `start-topic grace tool=${t} session=${sessionID}`,
            );
            return;
          }
          coldStartDebug(root, `start-topic guard blocked tool=${t} session=${sessionID}`);
          throw new Error(
            "开题向导进行中：这一步不需要读取文件或执行其它工具，选项由宿主备好；请直接调起开题选择弹窗（question）。",
          );
        }
        return;
      }
      const agent = resolveHookAgent(input, output, sessionID);
      // 已武装：强制钉 welcome，再判 maySelectPack（防 Agent 漂移导致不注入多题）
      if (sessionID && startTopicArmed.has(sessionID)) {
        pinSessionAgent(sessionID, GUIDE_AGENT);
      }
      if (!maySelectPack(root, sessionID, agent)) return;

      const step = getWizard(sessionID).step;
      if (alreadyAskedThisStep(sessionID, step)) {
        throw new Error(
          "开题选项已弹出，请等待选择结果；不要重复调起弹窗。",
        );
      }

      const questions = resolveWizardQuestions(root, sessionID);
      const targets = [
        output?.args,
        input?.args,
        output?.input,
        input?.input,
        output?.state?.input,
        input?.state?.input,
      ].filter((x) => x && typeof x === "object");

      let ok = false;
      for (const args of targets) {
        if (forceWizardQuestionsBundle(args, questions)) ok = true;
      }
      if (output && typeof output === "object") {
        output.args = {
          questions: questions.map((spec) => normalizeWizardQuestionForUi(spec)),
        };
        if (output.input && typeof output.input === "object") {
          forceWizardQuestionsBundle(output.input, questions);
        }
        ok = true;
      }
      if (ok) {
        markWizardQuestionOnStep(sessionID, step);
        wizardStallCount.delete(sessionID);
        // 问题已弹出：清掉本步待触发的重试与重试预算，
        // 让两步向导的下一步（continue_pick / new_topic）也有独立的两发兜底。
        if (bridgeRetryTimer.has(sessionID)) {
          clearTimeout(bridgeRetryTimer.get(sessionID));
          bridgeRetryTimer.delete(sessionID);
        }
        bridgeRetryCount.delete(sessionID);
        bridgeRetryStep.delete(sessionID);
        const postedAt = bridgePostAt.get(sessionID) || 0;
        const waitedMs = postedAt ? Date.now() - postedAt : -1;
        coldStartDebug(
          root,
          `bridge question-called session=${sessionID || "?"} step=${step} afterPost=${waitedMs}ms n=${questions.length}`,
        );
        try {
          await client?.app?.log?.({
            body: {
              service: "bh-session-welcome",
              level: "info",
              message: `force question bundle n=${questions.length} session=${sessionID || "?"}`,
            },
          });
        } catch {
          // ignore
        }
      }
    },

    /**
     * write/edit：缓冲文档路径；question 答完：多题一轮 finalize，或单题兜底。
     */
    "tool.execute.after": async (input, output) => {
      const toolName = String(
        input?.tool ?? input?.name ?? output?.tool ?? output?.name ?? "",
      ).toLowerCase();
      const sessionID = input?.sessionID ?? output?.sessionID;

      if (
        sessionID &&
        (toolName === "write" ||
          toolName === "edit" ||
          toolName === "apply_patch" ||
          toolName.endsWith("write") ||
          toolName.endsWith("edit"))
      ) {
        const fp = extractWriteToolPath(input, output);
        if (fp) noteWritePathForTopic(root, sessionID, fp);
        if (!isQuestionToolName(toolName)) return;
      }

      if (!isQuestionToolName(toolName)) return;
      const agent = resolveHookAgent(input, output, sessionID);
      if (!maySelectPack(root, sessionID, agent)) return;

      const matrix = extractQuestionAnswersMatrix(output);
      // 空答 / 取消：勿 post「再调 question」，否则模型会连弹 3 次
      if (matrix && matrix.length >= 2 && !matrixHasUserAnswers(matrix)) {
        silenceUnansweredQuestionOutput(output);
        try {
          await client?.app?.log?.({
            body: {
              service: "bh-session-welcome",
              level: "info",
              message: `question.after unanswered bundle q=${matrix.length} session=${sessionID}`,
            },
          });
        } catch {
          // ignore
        }
        return;
      }
      if (matrix && matrix.length >= 2) {
        try {
          await client?.app?.log?.({
            body: {
              service: "bh-session-welcome",
              level: "info",
              message: `question.after bundle q=${matrix.length} pack=${(matrix[0] || [])[0] || ""} topic=${(matrix[1] || [])[0] || ""} session=${sessionID}`,
            },
          });
        } catch {
          // ignore
        }
        wizardQuestionOnStep.delete(sessionID);
        await tryRouteFromUserEvent(
          client,
          directory,
          serverUrl,
          sessionID,
          (matrix[0] || [])[0] || "bundle",
          null,
          matrix,
        );
        if (
          isSessionRouted(root, sessionID) ||
          pendingFinalize.has(sessionID)
        ) {
          silenceHostConfirmQuestionOutput(output);
        }
        return;
      }

      const answerList = extractQuestionAnswerList(output);
      const answerText =
        extractQuestionAnswerText(output) || answerList[0] || "";
      if (!answerText && !answerList.length) {
        silenceUnansweredQuestionOutput(output);
        return;
      }
      wizardQuestionOnStep.delete(sessionID);
      try {
        await client?.app?.log?.({
          body: {
            service: "bh-session-welcome",
            level: "info",
            message: `question.after step=${getWizard(sessionID).step} answer=${String(answerText).slice(0, 80)} session=${sessionID}`,
          },
        });
      } catch {
        // ignore
      }
      await tryRouteFromUserEvent(
        client,
        directory,
        serverUrl,
        sessionID,
        answerText || answerList.join(","),
        answerList,
      );
      if (
        isSessionRouted(root, sessionID) ||
        pendingFinalize.has(sessionID)
      ) {
        silenceHostConfirmQuestionOutput(output);
      }
    },

    event: async ({ event }) => {
      pluginTrace(
        `event type=${String(event?.type || "?")} keys=${Object.keys(event || {}).join(",")}`,
      );
      // OC 1.18.18 HTTP：prompt 走 session.next.prompt*，不进 chat.message / message.updated
      if (event.type === "session.next.prompt.admitted") {
        const props = event.properties || {};
        pluginTrace(
          `next.prompt ${event.type} ${JSON.stringify(props).slice(0, 900)}`,
        );
        const sessionID =
          hookSessionId(props, props.info, props.session, props.message) ||
          props.sessionID ||
          props.sessionId;
        const text =
          String(
            props.text ||
              props.prompt?.text ||
              props.info?.text ||
              props.message?.text ||
              "",
          ).trim() ||
          partsText(props.parts) ||
          partsText(props.message?.parts) ||
          partsText(props.info?.parts);
        if (
          sessionID &&
          text &&
          isStartTopicCommand(text) &&
          !isQuestionBridgePrompt(text) &&
          !isSessionRouted(root, sessionID)
        ) {
          // TUI 已走 chat.message/command 时勿再 handle（单飞也会并，但少一次 abort）
          if (startTopicArmed.has(sessionID) || startTopicHandleInFlight.has(sessionID)) {
            armStartTopicInFlight(root, null, sessionID, text);
            ensureStartTopicWatchdog(sessionID);
          } else {
            armStartTopicInFlight(root, null, sessionID, text);
            void (async () => {
              await abortSessionQuiet(client, sessionID, serverUrl);
              await handleStartTopicCommand(client, directory, serverUrl, sessionID, {
                skipPrompt: false,
              });
            })();
          }
        }
      }
      if (event.type === "session.created") {
        const info = event.properties?.info ?? event.properties?.session;
        const id = info?.id ?? event.properties?.sessionID;
        if (!id) return;
        if (isCompanionSession(root, id, info)) {
          persistRouted(root, id, COMPANION_AGENT, null, null);
          pinSessionAgent(id, COMPANION_AGENT);
          return;
        }
        // 子会话：不进开题（宿主带 parentID；不维护额外 child 表）
        const parentID =
          info?.parentID ||
          info?.parentId ||
          info?.parent_id ||
          event.properties?.parentID ||
          "";
        if (parentID) return;
        void (async () => {
          if (isCompanionSession(root, id, info)) {
            persistRouted(root, id, COMPANION_AGENT, null, null);
            pinSessionAgent(id, COMPANION_AGENT);
            return;
          }
          if (isSessionRouted(root, id)) {
            const agent = pinnedAgent.get(id);
            if (isCompanionAgent(agent)) {
              persistRouted(root, id, COMPANION_AGENT, null, null);
              pinSessionAgent(id, COMPANION_AGENT);
              return;
            }
            if (agent && !isGuideAgent(agent)) {
              pinSessionAgent(id, agent);
              await switchToPackAgent(
                client,
                id,
                serverUrl,
                root,
                agent,
                GUIDE_AGENT,
              );
            }
            return;
          }
          // 未开题：普通 OpenCode（Build），不 pin welcome、不贴口播
          return;
        })();
        return;
      }

      if (event.type === "server.connected") {
        void (async () => {
          if (await tryRestoreAfterReload(client, directory, serverUrl)) {
            return;
          }
          // bootstrapWelcomeStarted 已挡重入；此处仅兜底晚到的 connected
          void bootstrapTuiWelcome(client, directory, serverUrl);
        })();
        return;
      }

      // idle：优先 finalize 选 Pack（须第二阶段已口播）；刷写钩子 hint；未开题不补贴口播
      if (
        event.type === "permission.replied" ||
        event.type === "session.idle"
      ) {
        const sessionID = event.properties?.sessionID;
        if (!sessionID) return;
        if (isCompanionSession(root, sessionID)) return;
        if (event.type === "session.idle") {
          try {
            flushWriteHints(root, sessionID);
          } catch {
            // ignore
          }
        }
        if (pendingFinalize.has(sessionID)) {
          void (async () => {
            const pendingNow = pendingFinalize.get(sessionID);
            const spoken =
              pendingNow?.hostPosted ||
              (await sessionHasPhase2Spoken(
              client,
              sessionID,
              serverUrl,
            ));
            if (!spoken) {
              const pending = pendingFinalize.get(sessionID);
              if (pending && !pending.phase2Nudged && pending.confirmText) {
                pending.phase2Nudged = true;
                pendingFinalize.set(sessionID, pending);
                // 与主路径同一出口：纯文本 noReply + 去重；禁带协议指令、禁再唤模型
                void postHostStructuredSpeech(
                  client,
                  serverUrl,
                  sessionID,
                  pending.confirmText,
                  { root },
                );
              }
              try {
                await client?.app?.log?.({
                  body: {
                    service: "bh-session-welcome",
                    level: "info",
                    message: `finalize defer: phase2 not spoken yet session=${sessionID}`,
                  },
                });
              } catch {
                // ignore
              }
              return;
            }
            await finalizePackSwitch(client, directory, serverUrl, sessionID);
          })();
          return;
        }
        // 向导桥接兜底：模型连续几轮未调 question 时，给用户可操作的提示而不是沉默
        if (
          startTopicArmed.has(sessionID) &&
          !routed.has(sessionID)
        ) {
          const wizStep = getWizard(sessionID).step;
          if (
            !alreadyAskedThisStep(sessionID, wizStep) &&
            (wizStep === WIZARD_STEP.INTENT ||
              wizStep === WIZARD_STEP.CONTINUE_PICK ||
              wizStep === WIZARD_STEP.NEW_TOPIC ||
              wizStep === WIZARD_STEP.TOPIC_NAME ||
              wizStep === WIZARD_STEP.SYSTEMS)
          ) {
            const n = (wizardStallCount.get(sessionID) || 0) + 1;
            wizardStallCount.set(sessionID, n);
            if (n >= 3 && !wizardStallNotified.has(sessionID)) {
              wizardStallNotified.add(sessionID);
              void wizardToast(client, "选项加载较慢，正在自动重试…", { duration: 5000 });
              void postText(
                client,
                sessionID,
                "选项正在重新弹出，请稍候；若 10 秒后仍无弹窗，请再输入一次 /bh-start-topic。",
                { synthetic: false, noReply: true, serverUrl },
              );
            }
          }
        }
        // idle：优先 finalize 选 Pack；未开题不补贴口播
        void flushPromptBarSync(client, sessionID, event.type);
        return;
      }

      // OC 1.18：用户消息活动真源；HTTP prompt 常只到这里才看得到 /bh-start-topic
      if (event.type === "message.updated") {
        const sessionID =
          event.properties?.sessionID ||
          event.properties?.info?.sessionID ||
          hookSessionId(event.properties, event.properties?.info, event.properties?.message);
        const info = event.properties?.info || event.properties?.message;
        if (!sessionID || !info) return;
        const role = String(info.role || info.type || "").toLowerCase();
        if (role && role !== "user" && role !== "human") return;
        const text =
          String(info.text || info.prompt?.text || "").trim() ||
          partsText(info.parts) ||
          partsText(info.content);
        if (!text) return;
        // 只武装；实质 handle 由 chat.message / command / admitted 单飞
        if (armStartTopicInFlight(root, null, sessionID, text)) {
          ensureStartTopicWatchdog(sessionID);
          return;
        }
        if (!startTopicArmed.has(sessionID)) return;
        if (
          looksLikeBootInstruction(text) ||
          isGreetingOrBoot(text) ||
          isStartTopicCommand(text)
        ) {
          return;
        }
        void tryRouteFromUserEvent(
          client,
          directory,
          serverUrl,
          sessionID,
          text,
        );
        return;
      }

      // question 回复事件（V2）— 宿主 finalize，不经模型
      if (/question/i.test(String(event.type || "")) && /replied/i.test(String(event.type || ""))) {
        const sessionID = questionEventSessionId(event);
        const answers =
          event.properties?.answers ||
          event.properties?.info?.answers ||
          event.data?.answers;
        const matrix = extractQuestionAnswersMatrix({ answers });
        const text = extractQuestionAnswerText({ answers });
        if (sessionID && (matrixHasUserAnswers(matrix) || text)) {
          wizardQuestionOnStep.delete(sessionID);
          wizardQuestionId.delete(sessionID);
          void tryRouteFromUserEvent(
            client,
            directory,
            serverUrl,
            sessionID,
            text || "bundle",
            null,
            matrixHasUserAnswers(matrix) ? matrix : null,
          );
        }
      }

      // question 被拒/中止（Esc 关闭等）：取消本轮向导，允许用户真正退出。
      if (/question/i.test(String(event.type || "")) && /reject/i.test(String(event.type || ""))) {
        const sid = questionEventSessionId(event);
        if (!sid) return;
        if (!startTopicArmed.has(sid) || routed.has(sid) || isSessionRouted(root, sid)) {
          return;
        }
        const wizStep = getWizard(sid).step;
        clearWizard(sid);
        startTopicArmed.delete(sid);
        awaiting.delete(sid);
        awaitingContinue.delete(sid);
        questionBridgeInFlight.delete(sid);
        pinSessionAgent(sid, FREE_COMBAT_AGENT);
        coldStartDebug(
          root,
          `question rejected cancel step=${wizStep} session=${sid}`,
        );
        try {
          await client?.app?.log?.({
            body: {
              service: "bh-session-welcome",
              level: "info",
              message: `question rejected cancel step=${wizStep} session=${sid}`,
            },
          });
        } catch {
          // ignore
        }
        void wizardToast(client, "已退出开始任务；需要时可再次输入 /bh-start-topic", {
          duration: 5000,
        });
        try {
          await switchPrimaryAgent(client, FREE_COMBAT_AGENT, {
            sessionID: sid,
            serverUrl,
            blendHeartRoot: root,
            fromAgent: GUIDE_AGENT,
            allowCycle: false,
          });
        } catch {
          // pin 仍生效，下一条消息会落到 Build
        }
        return;
      }
    },

    "chat.message": async (input, output) => {
      pluginTrace(
        `chat.message in=[${Object.keys(input || {}).join(",")}] out=[${Object.keys(output || {}).join(",")}] sid=${hookSessionId(input, output) || "-"}`,
      );
      const sessionID = hookSessionId(input, output, input?.message, output?.message);
      if (!sessionID) return;

      const text = extractUserPromptText(input, output);
      const agent = resolveHookAgent(input, output, sessionID);
      if (
        isCompanionAgent(agent) ||
        isCompanionAgent(input?.agent) ||
        isCompanionAgent(output?.message?.agent) ||
        isCompanionSession(root, sessionID)
      ) {
        return;
      }

      // 已路由会话：钉死当前 Pack 的入口 Agent。
      // reload 后 restore switch 可能失败，OpenCode 会话 agent 会回落默认 build；
      // 这里对每条消息（含工具结果消息）强制钉回 pinnedAgent，避免开发中途掉回 build。
      const pinnedAgentNow = pinnedAgent.get(sessionID);
      if (
        pinnedAgentNow &&
        (routed.has(sessionID) || isSessionRouted(root, sessionID)) &&
        !startTopicArmed.has(sessionID)
      ) {
        if (output?.message && output.message.agent !== pinnedAgentNow) {
          output.message.agent = pinnedAgentNow;
          coldStartDebug(
            root,
            `chat.message pin-agent ${pinnedAgentNow} session=${sessionID}`,
          );
        }
      }

      // /bh-start-topic（含旧 bh-start-work / @commands/*.md）：改写 + 武装 + 本回合只出题
      if (text && isStartTopicCommand(text)) {
        if (isSessionRouted(root, sessionID) || routed.has(sessionID)) {
          void handleStartTopicCommand(
            client,
            directory,
            serverUrl,
            sessionID,
            { commandText: text },
          );
          return;
        }
        // 第二轮桥接会再贴「开始任务。」：已武装时禁止当重新开题（否则重置回 INTENT 连弹）
        if (startTopicArmed.has(sessionID) && isQuestionBridgePrompt(text)) {
          pinSessionAgent(sessionID, GUIDE_AGENT);
          if (output?.message) output.message.agent = GUIDE_AGENT;
          coldStartDebug(
            root,
            `start-topic skip-rearm bridge session=${sessionID} step=${getWizard(sessionID).step}`,
          );
          ensureStartTopicWatchdog(sessionID);
          return;
        }
        armStartTopic(sessionID);
        if (isResumeTopicCommand(text)) {
          setWizard(sessionID, { step: WIZARD_STEP.CONTINUE_PICK });
        }
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        rewriteUserMessageText(output, QUESTION_BRIDGE_PROMPT);
        if (output?.message) {
          rewriteUserMessageText(output.message, QUESTION_BRIDGE_PROMPT);
        }
        coldStartDebug(
          root,
          `start-topic arm+rewrite session=${sessionID} text=${String(text).slice(0, 48)}`,
        );
        void handleStartTopicCommand(client, directory, serverUrl, sessionID, {
          skipPrompt: true,
        });
        return;
      }

      // 未 /bh-start-topic：普通 Build 聊天不劫持、不贴口播、不 pin welcome
      if (
        !startTopicArmed.has(sessionID) &&
        !pendingFinalize.has(sessionID)
      ) {
        return;
      }

      {
        // 已在 Build 自由战斗：不再强制 welcome
        if (
          agent &&
          isFreeCombatAgent(agent) &&
          !pendingFinalize.has(sessionID) &&
          !startTopicArmed.has(sessionID)
        ) {
          return;
        }
        // 非 welcome / 非收尾：不注入
        if (
          agent &&
          !isGuideAgent(agent) &&
          !isFreeCombatAgent(agent) &&
          !pendingFinalize.has(sessionID)
        ) {
          return;
        }
      }

      try {
        await client?.app?.log?.({
          body: {
            service: "bh-session-welcome",
            level: "info",
            message: `chat.message textLen=${text.length} keys=${Object.keys(output || {}).join(",")}`,
          },
        });
      } catch {
        // ignore
      }
      // injectBoot 改写后的长指令若再次进入，勿当「未识别」或误路由
      if (looksLikeBootInstruction(text)) {
        markGuideSpoken(sessionID);
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        return;
      }

      // 开场回声 / 口播正文：禁止改写成「·执行」指令；已是口播则放行
      if (
        text &&
        (isIntroEchoUserText(text) ||
          blobLooksLikeWelcomeIntro(text) ||
          text.startsWith("【融核开场·执行】"))
      ) {
        introEchoArmed.add(sessionID);
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        // 旧版机器指令：收成真正口播正文，用户只看见欢迎词
        if (text.startsWith("【融核开场·执行】") || text.includes("## 口播（原样输出）")) {
          const spoken = buildPhase1BootPayload(root).spokenExact;
          rewriteUserMessageText(output, spoken);
          if (output?.message) rewriteUserMessageText(output.message, spoken);
        }
        markGuideSpoken(sessionID, { client, directory, serverUrl });
        return;
      }

      // 已是融核介绍正文：禁止再改写成内部 0 字指令
      if (text && blobLooksLikeGuide(text)) {
        markGuideSpoken(sessionID, { client, directory, serverUrl });
        bootPosted.add(sessionID);
        coldStartIntroDone = true;
        coldStartSessionId = sessionID;
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        return;
      }

      // 自由战斗：介绍后普通消息 → Build
      if (
        text &&
        guideSpoken.has(sessionID) &&
        !routed.has(sessionID) &&
        !startTopicArmed.has(sessionID)
      ) {
        const switched = await tryFreeCombatToBuild(
          client,
          directory,
          serverUrl,
          sessionID,
          text,
        );
        if (switched) {
          if (output?.message) output.message.agent = FREE_COMBAT_AGENT;
          applyPinnedAgent(sessionID, output);
          return;
        }
      }

      const pendingChoice =
        Boolean(text) &&
        !routed.has(sessionID) &&
        (isContinueMenuChoice(text) ||
          awaitingContinue.has(sessionID) ||
          Boolean(parseContinueChoice(root, text)) ||
          Boolean(parseRouteChoice(text, root)));
      const bootMsg = Boolean(text) && isGreetingOrBoot(text);

      // 只钉 pin；未口播前最多 forceGuide 一次。已口播后禁止再切 Agent（防循环）
      if (!routed.has(sessionID) && !isFreeCombatAgent(pinnedAgent.get(sessionID))) {
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        if (
          !guideSpoken.has(sessionID) &&
          !pendingChoice &&
          !bootMsg &&
          !guideForcedOnce.has(sessionID)
        ) {
          void forceGuideAgent(client, sessionID, serverUrl, directory);
        }
      }

      if (pinnedAgent.has(sessionID)) {
        applyPinnedAgent(sessionID, output);
        if (routed.has(sessionID)) return;
      } else if (routed.has(sessionID)) {
        return;
      }

      if (
        !text ||
        text.includes("【开题") ||
        text.includes("开题引导") ||
        text.includes("开题选择已应用") ||
        text.includes("路由已确认") ||
        text.includes("选择弹窗") ||
        text.includes("# 继续已有任务")
      ) {
        return;
      }

      const quietWait = () => {
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        // 若气泡已是融核介绍正文，绝不能改写掉
        const cur = extractUserPromptText(input, output);
        if (blobLooksLikeGuide(cur)) return;
        output.parts = [
          {
            type: "text",
            text: "【系统】宿主已贴开场。禁止复述。禁止自编介绍。对用户 0 字。停。",
          },
        ];
        const bootText = buildPhase1BootPayload(root).userPrompt;
        rewriteUserMessageText(output, bootText);
        if (output?.message) rewriteUserMessageText(output.message, bootText);
      };

      const injectBoot = () => {
        // 先异步补贴宿主口播；本回合只把模型钉成 0 字，禁止自编短介绍
        void ensureWelcomeGuide(
          client,
          directory,
          serverUrl,
          sessionID,
          "chat.message-inject",
        );
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        const bootText = buildPhase1BootPayload(root).userPrompt;
        rewriteUserMessageText(output, bootText);
        if (output?.message) rewriteUserMessageText(output.message, bootText);
      };

      const finishRouteApply = async (applied) => {
        if (
          applied.stayWelcome ||
          applied.result?.kind === "continue-ask" ||
          applied.result?.kind === "continue-miss"
        ) {
          pinSessionAgent(sessionID, GUIDE_AGENT);
          if (output?.message) output.message.agent = GUIDE_AGENT;
          markGuideSpoken(sessionID);
          output.parts = [
            {
              type: "text",
              text: [
                applied.confirmText,
                "",
                "（续跑：请人发 task_id 或题路径；收到后再 bh_choose_route。然后安静等。）",
              ].join("\n"),
            },
          ];
          return;
        }
        // commit 后本回合仍用 welcome 说第二阶段；切 Agent 等 idle finalize
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        if (applied.agent && !applied.result?.committed) {
            markRouted(
              root,
              sessionID,
              applied.agent,
              applied.result?.active_pack || applied.result?.packId,
            );
          pendingFinalize.set(sessionID, {
            agent: applied.agent,
            pack: applied.result?.active_pack || applied.result?.packId,
            fromAgent: GUIDE_AGENT,
            confirmText: applied.confirmText || "",
            phase2Nudged: false,
            hostPosted: false,
          });
        }
        output.parts = [
          {
            type: "text",
            text: [
              applied.confirmText,
              "",
              "（对人：①开发作业模式「短名」已决议锁定；②列系统表；③请陈述开发需求（要解决什么、拟改哪些系统，也可直接发文件），说完再带往下；有需求则复述请确认；④有 Pack 补充则照说。本回合结束后宿主再切主 Agent。勿提链接。勿再调 bh_choose_route。）",
            ].join("\n"),
          },
        ];
      };

      // 尚未引导：只接受极短明确选择（如 `2`）；否则宿主贴口播 + 模型 0 字
      if (!guideSpoken.has(sessionID) && !awaiting.has(sessionID)) {
        const shortChoice =
          Boolean(text) &&
          text.length <= 48 &&
          !looksLikeBootInstruction(text) &&
          Boolean(parseRouteChoice(text, root));
        if (shortChoice) {
        let early;
        try {
          early = await tryApplyFromUserText(
            directory,
            text,
            client,
            serverUrl,
            { sessionID },
          );
        } catch {
          early = { handled: false };
        }
        if (early.handled) {
          await finishRouteApply(early);
          return;
          }
        }
        injectBoot();
        return;
      }

      // 已引导：再来问候 → 安静等；若口播其实没贴上则补贴
      if (isGreetingOrBoot(text) && !awaitingContinue.has(sessionID)) {
        if (!(await sessionHasSpokenGuide(client, sessionID, serverUrl))) {
          void ensureWelcomeGuide(
            client,
            directory,
            serverUrl,
            sessionID,
            "chat.message-greet-repair",
          );
        }
        quietWait();
        return;
      }

      let applied;
      try {
        applied = await tryApplyFromUserText(
          directory,
          text,
          client,
          serverUrl,
          { sessionID },
        );
      } catch (e) {
        output.parts = [
          {
            type: "text",
            text: [
              "路由应用失败。",
              String(e?.message || e),
              "",
              "续跑：先回 `c`，再发任务 ID 或路径；新开回 `0`/`1`/`2`/`3`。",
            ].join("\n"),
          },
        ];
        return;
      }

      if (!applied.handled) {
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        output.parts = [
          {
            type: "text",
            text: awaitingContinue.has(sessionID)
              ? "未识别的任务 ID / 路径。请再发 task_id、题名或路径；或回 0–3 改新开。"
              : "未识别。请回 `c`（继续）或 `0` / `1` / `2` / `3`。然后安静等，不要再追问。",
          },
        ];
        return;
      }

      await finishRouteApply(applied);
    },
  };
};

export default {
  id: "bh.session-welcome.server",
  server: BhSessionWelcome,
  setup: BhSessionWelcome,
};
