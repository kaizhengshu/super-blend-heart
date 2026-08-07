/**
 * bh-session-welcome — 开题引导与 Pack 路由插件（生产 ②）
 *
 * 做什么：
 * - 空会话引导进入 @bh-welcome（与 opencode.json default_agent 对齐）
 * - 提供 bh_choose_route：按 route 0–3 写 user.active_pack、刷新挂载、reload 宿主
 * - 提供 bh_switch_agent：切到 Pack 入口 Agent（chat / assist / bmad / superpowers）
 * - 支持续跑已有 topic（continue）；会话内钉死主 Agent，避免跑偏到宿主默认 Build
 *
 * 不做：不注入 skills.paths（见 pack-skills）；不装配 assist 门禁/开工（见 dev-runtime）。
 * 逻辑真源：lib/bh-route-lib.js
 */

import fs from "node:fs";
import path from "node:path";
import { tool } from "@opencode-ai/plugin";
import {
  applyContinueTopic,
  applyPackRoute,
  buildContinueAppliedMessage,
  buildContinueAskMessage,
  buildRouteAppliedMessage,
  buildRouteQuestionSpec,
  buildSpokenBootInstruction,
  buildWelcomeVisibleText,
  flushPromptBarSync,
  isContinueMenuChoice,
  listSwitchableAgents,
  parseContinueChoice,
  parseRouteChoice,
  readActivePack,
  reloadOpencodeInstance,
  resolveBlendHeartRoot,
  switchPrimaryAgent,
} from "../lib/bh-route-lib.js";
import { setPackMountArmed } from "../lib/bh-pack-mount-lib.js";

const DEBOUNCE_MS = 8000;
/** 开题引导主 Agent（与 .opencode/agents/bh-welcome.md、.opencode/opencode.json default_agent 对齐 */
const GUIDE_AGENT = "bh-welcome";
const prompted = new Set();
/** @type {Set<string>} */
const routed = new Set();
/** @type {Set<string>} */
const awaiting = new Set();
/** 已选「继续」，等待用户再发 task_id / 路径 */
const awaitingContinue = new Set();
/** 已对某会话自动提交过「开始」（不等于已口播） */
const autoStarted = new Set();
/** 开题口播已注入/已确认说出 → 之后安静等人，禁止再 prompt / forceGuide */
const guideSpoken = new Set();
/** 已向 Zen V2 调度过开题（不等同于助手已口播；超时可再补一次） */
const bootScheduled = new Set();
/** 本会话最多强制切一次 welcome UI，避免反复切 Agent 触发模型循环 */
const guideForcedOnce = new Set();
/**
 * 会话级钉死主 Agent：OpenCode Zen 左下角常停在 Build，但output.message.agent
 * 可让「本回合」真正按目标 Agent 跑（否则下一句又回到 Build）
 * @type {Map<string, string>}
 */
const pinnedAgent = new Map();
let lastAt = 0;

function coldStartDebugPath(root) {
  return path.join(root, ".opencode/bh-cold-start-debug.log");
}

function coldStartLog(root, line) {
  const msg = `[${new Date().toISOString()}] ${line}\n`;
  try {
    fs.appendFileSync(coldStartDebugPath(root), msg, "utf8");
  } catch {
    // ignore
  }
}

function sessionStatePath(root) {
  return path.join(root, ".opencode/bh-welcome-session.json");
}

function loadSessionState(root) {
  try {
    const j = JSON.parse(fs.readFileSync(sessionStatePath(root), "utf8"));
    return j && typeof j === "object" ? j : { sessions: {} };
  } catch {
    return { sessions: {} };
  }
}

function persistRouted(root, sessionID, agent, pack) {
  if (!root || !sessionID || !agent) return;
  const state = loadSessionState(root);
  if (!state.sessions || typeof state.sessions !== "object") state.sessions = {};
  state.sessions[sessionID] = {
    agent,
    pack: pack || null,
    at: new Date().toISOString(),
  };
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
  }
  // 有已路由会话 → 允许按 active_pack 挂 Pack 技能（续跑）；纯开题则保持 guide mount
  if (routed.size > 0) {
    setPackMountArmed(root, true);
  }
}

function markRouted(root, sessionID, agent, pack) {
  if (!sessionID || !agent) return;
  routed.add(sessionID);
  awaiting.delete(sessionID);
  awaitingContinue.delete(sessionID);
  prompted.add(sessionID);
  guideSpoken.add(sessionID);
  pinSessionAgent(sessionID, agent);
  persistRouted(root, sessionID, agent, pack);
}

/**
 * 写盘 → 持久化 routed → 切 Agent → 再 reload。
 * 顺序很重要：reload 会清空内存并重跑 bootstrap；必须先落盘，否则会再弹开题、钉回 welcome（skill 全 deny）。
 */
async function commitPackAndReload(
  client,
  directory,
  serverUrl,
  sessionID,
  result,
) {
  const root = resolveBlendHeartRoot(directory);
  const fromAgent =
    (sessionID && pinnedAgent.get(sessionID)) || GUIDE_AGENT;

  if (sessionID && result?.agent) {
    markRouted(
      root,
      sessionID,
      result.agent,
      result.active_pack || result.packId,
    );
  }

  if (sessionID && result?.agent && client) {
    try {
      await switchToPackAgent(
        client,
        sessionID,
        serverUrl,
        root,
        result.agent,
        fromAgent,
      );
    } catch {
      // pin + 落盘仍在；reload 后会再尝试 restore
    }
  }

  const reload = await reloadOpencodeInstance(client, {
    serverUrl,
    directory: root,
  });
  if (result && typeof result === "object") {
    result.reload = reload;
    result.committed = true;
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
  "你是融核智能助手（bh-welcome）。开场须含「融核智能助手」与「/bh-start-topic」。开场与 Pack 无关。选定后必须反馈选了什么，再请人说需求或确认已有需求，确认后自动往下。按用户消息开题正文执行；用 question 展示选项；选定后 bh_choose_route。已应用则勿再调路由。简体中文。禁止长推理。";

async function switchToPackAgent(client, sessionID, serverUrl, root, agent, fromAgent) {
  if (!agent) return null;
  const from = fromAgent || GUIDE_AGENT;
  try {
    return await switchPrimaryAgent(client, agent, {
      sessionID,
      serverUrl,
      blendHeartRoot: root,
      fromAgent: from,
    });
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function partsText(parts) {
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => p && (p.type === "text" || typeof p.text === "string"))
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

function messageBlob(msg) {
  if (!msg || typeof msg !== "object") return "";
  const parts = msg.parts || msg.message?.parts || [];
  const fromParts = partsText(parts);
  if (fromParts) return fromParts;
  return String(msg.content || msg.text || msg.info?.content || "");
}

function messageRole(msg) {
  return (
    msg?.info?.role ||
    msg?.role ||
    msg?.type ||
    msg?.message?.role ||
    msg?.message?.info?.role ||
    ""
  );
}

function v2ContentText(msg) {
  const content = msg?.content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((c) => c && (c.type === "text" || typeof c.text === "string"))
    .map((c) => c.text || "")
    .join("\n")
    .trim();
}

function looksLikeSpokenGuide(blob) {
  if (!blob) return false;
  if (
    blob.includes("本回合必须执行") ||
    blob.includes("【开题 · 固定格式") ||
    blob.includes("【开题引导") ||
    blob.includes("[blend-heart:boot]")
  ) {
    return false;
  }
  return (
    blob.includes("融核智能助手") ||
    blob.includes("/bh-start-topic") ||
    blob.includes("先带你选这趟怎么走") ||
    blob.includes("这趟怎么干") ||
    blob.includes("我是开题引导") ||
    blob.includes("我是 blend-heart 的开题引导") ||
    /c1\s*\/\s*0\s*\/\s*1\s*\/\s*2\s*\/\s*3/.test(blob) ||
    /\bc\b.*继续|继续已有任务/.test(blob) ||
    blob.includes("回复一个数字") ||
    blob.includes("回数字") ||
    blob.includes("等你回复") ||
    blob.includes("在等你") ||
    /选\s*0\s*1\s*2\s*3|0\s*1\s*2\s*3/.test(blob) ||
    blob.includes("选一个数字")
  );
}

async function fetchV2Messages(serverUrl, sessionID) {
  const base = String(serverUrl || "").replace(/\/$/, "");
  if (!base || !sessionID) return [];
  try {
    const res = await fetch(
      `${base}/api/session/${encodeURIComponent(sessionID)}/message`,
    );
    if (!res.ok) return [];
    const json = await res.json();
    const list = json?.data ?? json;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Zen 读的是 V2 `/api/session/:id/message`；V1 client.session.messages 可能空。
 */
async function collectSessionMessages(client, serverUrl, sessionID) {
  /** @type {any[]} */
  const out = [];
  try {
    const res = await client.session.messages({ path: { id: sessionID } });
    out.push(...messageList(res));
  } catch {
    // ignore
  }
  const v2 = await fetchV2Messages(serverUrl, sessionID);
  out.push(...v2);
  return out;
}

/**
 * 助手是否已口播出开题引导（不要把「用户侧指令消息」误判为已引导）。
 */
async function sessionHasSpokenGuide(client, sessionID, serverUrl = null) {
  try {
    for (const msg of await collectSessionMessages(
      client,
      serverUrl,
      sessionID,
    )) {
      const role = String(messageRole(msg) || "").toLowerCase();
      const blob = messageBlob(msg) || v2ContentText(msg);
      if (!blob) continue;
      if (role && role !== "assistant" && role !== "ai") continue;
      if (looksLikeSpokenGuide(blob)) return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/** Zen 可见路径：V2 prompt（resume=true 才会跑出 assistant 气泡） */
async function postV2Prompt(serverUrl, sessionID, text, opts = {}) {
  const base = String(serverUrl || "").replace(/\/$/, "");
  if (!base || !sessionID || !text) return false;
  const resume = opts.resume !== false;
  try {
    const res = await fetch(
      `${base}/api/session/${encodeURIComponent(sessionID)}/prompt`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: { text },
          delivery: "steer",
          resume,
        }),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

/** @deprecated 名称保留；实现改为「助手已口播」 */
async function sessionHasRouteGuide(client, sessionID) {
  return sessionHasSpokenGuide(client, sessionID);
}

async function postText(client, sessionID, text, opts = {}) {
  const synthetic = opts.synthetic !== false;
  const bodies = [
    {
      agent: GUIDE_AGENT,
      system: ECHO_SYSTEM,
      parts: [{ type: "text", text, ...(synthetic ? { synthetic: true } : {}) }],
    },
    {
      agent: GUIDE_AGENT,
      parts: [{ type: "text", text, ...(synthetic ? { synthetic: true } : {}) }],
    },
    // 非 synthetic：走与手输相同的 chat.message 改写路径
    {
      agent: GUIDE_AGENT,
      parts: [{ type: "text", text }],
    },
  ];
  const runners = [];
  for (const body of bodies) {
    runners.push(() => client.session.prompt({ path: { id: sessionID }, body }));
    if (typeof client.session.promptAsync === "function") {
      runners.push(() =>
        client.session.promptAsync({ path: { id: sessionID }, body }),
      );
    }
  }

  for (const delay of [0, 200, 600, 1200]) {
    if (delay) await sleep(delay);
    for (const run of runners) {
      try {
        const res = await run();
        if (res && typeof res === "object" && res.error) continue;
        return true;
      } catch {
        // try next
      }
    }
  }
  return false;
}

async function toastRouteHint(client, root) {
  const cur = readActivePack(root);
  try {
    await client.tui?.showToast?.({
      body: {
        title: "blend-heart",
        message: `回 c 继续（再发任务ID/路径），或 0/1/2/3 新开（当前 ${cur}）`,
        variant: "info",
        duration: 8000,
      },
    });
  } catch {
    // ignore
  }
}

function markGuideSpoken(sessionID) {
  if (!sessionID) return;
  guideSpoken.add(sessionID);
  prompted.add(sessionID);
  awaiting.add(sessionID);
}

/** 同一 session 启动引导互斥 */
const bootInFlight = new Set();

/**
 * 启动开题：优先 Zen V2 `/api/session/:id/prompt`（assistant 气泡可见），
 * 再 V1 session.prompt「开始」、TUI、直接口播。避免只落 V1 user/synthetic 导致 Zen 空白。
 */
async function ensureWelcomeGuide(client, directory, serverUrl, sessionID, reason = "") {
  if (!sessionID) return false;
  // 已选 Pack：绝不重开题
  if (routed.has(sessionID)) return true;
  if (guideSpoken.has(sessionID)) return true;
  // 已向 V2 调度、尚在等助手气泡：勿连环重投（idle 会清 bootScheduled 再补）
  if (bootScheduled.has(sessionID)) return false;
  if (bootInFlight.has(sessionID)) return false;
  bootInFlight.add(sessionID);
  const root = resolveBlendHeartRoot(directory);
  coldStartLog(
    root,
    `ensureWelcome enter session=${sessionID} reason=${reason} serverUrl=${serverUrl || ""}`,
  );
  try {
    if (await sessionHasSpokenGuide(client, sessionID, serverUrl)) {
      markGuideSpoken(sessionID);
      coldStartLog(root, `ensureWelcome already-spoken session=${sessionID}`);
      return true;
    }
    pinSessionAgent(sessionID, GUIDE_AGENT);

    const visible = buildWelcomeVisibleText(root);

    // A) Zen 可见主路径：TUI append+submit「开始」→ 与手输相同，写入 V1 消息并驱动 UI
    // （V2-only prompt 会出现在 /api/session/.../message，但 Zen Web 常不渲染）
    if (!autoStarted.has(sessionID)) {
      const submitted = await tuiAutoStart(client);
      coldStartLog(
        root,
        `ensureWelcome tui-auto-start ok=${submitted} session=${sessionID}`,
      );
      if (submitted) {
        autoStarted.add(sessionID);
        bootScheduled.add(sessionID);
        for (const wait of [600, 1200, 2000, 3500, 6000]) {
          await sleep(wait);
          if (guideSpoken.has(sessionID)) return true;
          if (await sessionHasSpokenGuide(client, sessionID, serverUrl)) {
            markGuideSpoken(sessionID);
            void toastRouteHint(client, root);
            coldStartLog(
              root,
              `ensureWelcome tui-spoken session=${sessionID} after=${wait}ms`,
            );
            return true;
          }
        }
      }
    }

    // B) V1 session.prompt「开始」→ chat.message injectBoot（Zen 可读 V1）
    const triggered = await postText(client, sessionID, "开始", {
      synthetic: false,
    });
    coldStartLog(
      root,
      `ensureWelcome v1-prompt「开始」ok=${triggered} session=${sessionID}`,
    );
    try {
      await client.app?.log?.({
        body: {
          service: "bh-session-welcome",
          level: triggered ? "info" : "warn",
          message: `ensureWelcome prompt「开始」ok=${triggered} session=${sessionID} reason=${reason}`,
        },
      });
    } catch {
      // ignore
    }
    if (triggered) {
      bootScheduled.add(sessionID);
      for (const wait of [800, 1600, 3000, 5000]) {
        await sleep(wait);
        if (guideSpoken.has(sessionID)) return true;
        if (await sessionHasSpokenGuide(client, sessionID, serverUrl)) {
          markGuideSpoken(sessionID);
          void toastRouteHint(client, root);
          coldStartLog(
            root,
            `ensureWelcome v1-spoken session=${sessionID} after=${wait}ms`,
          );
          return true;
        }
      }
    }

    // C) V1 直接口播指令（仍走 V1，保证 Zen 气泡）
    const boot = buildSpokenBootInstruction(root);
    const posted = await postText(client, sessionID, boot, { synthetic: false });
    if (posted) {
      markGuideSpoken(sessionID);
      void toastRouteHint(client, root);
      coldStartLog(root, `ensureWelcome v1-direct-boot ok session=${sessionID}`);
      try {
        await client.app?.log?.({
          body: {
            service: "bh-session-welcome",
            level: "info",
            message: `ensureWelcome direct-boot ok session=${sessionID} reason=${reason}`,
          },
        });
      } catch {
        // ignore
      }
      return true;
    }

    // D) 兜底：V2 prompt（API 可见；部分客户端可渲染）
    const v2Echo = [
      "请立刻用助手气泡完整输出下面开场白（可微调标点），须含「融核智能助手」与「/bh-start-topic」。",
      "输出正文后立刻调用一次 question（这趟怎么干：c/0/1/2/3），然后停住。禁止长推理。",
      "",
      visible,
    ].join("\n");
    const v2ok = await postV2Prompt(serverUrl, sessionID, v2Echo, {
      resume: true,
    });
    coldStartLog(
      root,
      `ensureWelcome v2-prompt ok=${v2ok} session=${sessionID} reason=${reason}`,
    );
    if (v2ok) {
      bootScheduled.add(sessionID);
      for (const wait of [800, 2000, 4000]) {
        await sleep(wait);
        if (await sessionHasSpokenGuide(client, sessionID, serverUrl)) {
          markGuideSpoken(sessionID);
          void toastRouteHint(client, root);
          return true;
        }
      }
      coldStartLog(
        root,
        `ensureWelcome v2-scheduled-pending session=${sessionID}`,
      );
      return false;
    }
    coldStartLog(root, `ensureWelcome FAILED session=${sessionID}`);
    return false;
  } finally {
    bootInFlight.delete(sessionID);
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
  if (t === "开始") return true;
  const lower = t.toLowerCase();
  if (BOOT_TRIGGERS.has(lower)) return true;
  // 拼音/简写打招呼也走开题（与手输 nihao 同路径）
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
  try {
    await switchPrimaryAgent(client, GUIDE_AGENT, {
      sessionID,
      serverUrl,
      blendHeartRoot: root,
    });
  } catch {
    // pin 仍生效
  }
}

async function resolveSessionId(client) {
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
  try {
    const created = await client.session.create({ body: {} });
    const data = created?.data ?? created;
    return data?.id || data?.info?.id || null;
  } catch {
    return null;
  }
}

/** TUI：提交「开始」，由 chat.message 改写成口播指令并驱动模型 */
async function tuiAutoStart(client) {
  const appendPayloads = [
    { body: { text: "开始" } },
    { text: "开始" },
    { body: { prompt: "开始" } },
  ];
  const submitPayloads = [{}, { body: {} }];

  try {
    await client.tui?.clearPrompt?.({});
  } catch {
    // ignore
  }
  if (typeof client.tui?.appendPrompt !== "function") return false;

  let appended = false;
  for (const payload of appendPayloads) {
    try {
      const append = await client.tui.appendPrompt(payload);
      if (append && typeof append === "object" && append.error) continue;
      appended = true;
      break;
    } catch {
      // try next shape
    }
  }
  if (!appended) return false;

  await sleep(300);

  if (typeof client.tui?.submitPrompt !== "function") return false;
  for (const payload of submitPayloads) {
    try {
      const submit = await client.tui.submitPrompt(payload);
      if (submit && typeof submit === "object" && submit.error) continue;
      return true;
    } catch {
      // try next
    }
  }
  return false;
}

async function ensureGuideAgent(client, sessionID, serverUrl, directory) {
  await forceGuideAgent(client, sessionID, serverUrl, directory);
}

async function bootstrapTuiWelcome(client, directory, serverUrl) {
  const root = resolveBlendHeartRoot(directory);

  for (const delay of [800, 2000, 4000, 7000, 11000]) {
    await sleep(delay);
    const sessionID = await resolveSessionId(client);
    if (!sessionID) continue;

    // 已选 Pack：恢复入口 Agent，禁止再弹开题 toast
    if (routed.has(sessionID)) {
      const agent = pinnedAgent.get(sessionID);
      if (agent && agent !== GUIDE_AGENT) {
        void switchToPackAgent(
          client,
          sessionID,
          serverUrl,
          root,
          agent,
          GUIDE_AGENT,
        );
      }
      return;
    }
    if (guideSpoken.has(sessionID)) return;

    try {
      await client.tui?.showToast?.({
        body: {
          title: "blend-heart",
          message: "开题引导…",
          variant: "info",
          duration: 2500,
        },
      });
    } catch {
      // ignore
    }

    const ok = await ensureWelcomeGuide(
      client,
      directory,
      serverUrl,
      sessionID,
      `bootstrap@${delay}`,
    );
    if (ok || guideSpoken.has(sessionID) || routed.has(sessionID)) return;
  }
}

async function tryApplyFromUserText(directory, text, client, serverUrl, opts = {}) {
  const root = resolveBlendHeartRoot(directory);
  const raw = String(text || "").trim();
  const sessionID = opts.sessionID || null;
  const waitingId = Boolean(sessionID && awaitingContinue.has(sessionID));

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

  // 已在等 ID/路径：优先当续跑目标；若回 0–3 则取消续跑、改新开
  if (waitingId) {
    const packChoice = parseRouteChoice(raw, root);
    if (packChoice && /^[0-3]$/.test(raw)) {
      awaitingContinue.delete(sessionID);
      // fall through to pack route below
    } else {
      const cont = applyContinueTopic(root, raw);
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
      await commitPackAndReload(
        client,
        directory,
        serverUrl,
        sessionID,
        cont,
      );
      try {
        await client?.app?.log?.({
          body: {
            service: "bh-session-welcome",
            level: cont.reload?.ok ? "info" : "warn",
            message: `continue task_id=${cont.task_id} pack=${cont.active_pack} reload ok=${cont.reload?.ok}`,
          },
        });
      } catch {
        // ignore
      }
      return {
        handled: true,
        confirmText: buildContinueAppliedMessage(cont),
        agent: cont.agent,
        result: cont,
      };
    }
  }

  // 未走菜单时：直接贴 task_id / 路径也可续跑
  if (!waitingId && parseContinueChoice(root, raw)) {
    const cont = applyContinueTopic(root, raw);
    if (cont) {
      await commitPackAndReload(
        client,
        directory,
        serverUrl,
        sessionID,
        cont,
      );
      return {
        handled: true,
        confirmText: buildContinueAppliedMessage(cont),
        agent: cont.agent,
        result: cont,
      };
    }
  }

  const choice = parseRouteChoice(text, root);
  if (!choice) return { handled: false };

  if (sessionID) awaitingContinue.delete(sessionID);
  const result = applyPackRoute(root, choice.packId);
  await commitPackAndReload(client, directory, serverUrl, sessionID, result);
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
    confirmText: buildRouteAppliedMessage(result),
    agent: result.agent,
    result,
  };
}

export const BhSessionWelcomePlugin = async ({
  client,
  directory,
  serverUrl,
}) => {
  const root = resolveBlendHeartRoot(directory);
  coldStartLog(root, `plugin loaded serverUrl=${serverUrl || ""} cwd=${directory}`);
  hydrateRouted(root);

  // reload 后：若本会话已选 Pack，恢复入口 Agent（勿再开题）
  void (async () => {
    await sleep(1200);
    try {
      const id = await resolveSessionId(client);
      if (!id || !routed.has(id)) return;
      const agent = pinnedAgent.get(id);
      if (!agent || agent === GUIDE_AGENT) return;
      await switchToPackAgent(
        client,
        id,
        serverUrl,
        root,
        agent,
        GUIDE_AGENT,
      );
    } catch {
      // ignore
    }
  })();

  // 仅未选 Pack 的会话才自动开题
  void bootstrapTuiWelcome(client, directory, serverUrl);

  return {
    tool: {
      bh_choose_route: tool({
        description:
          "应用开题选择。数字 0–3=新开 Pack；c/继续=先要任务 ID 或路径；再传入 task_id / 题名 / 路径完成续跑。",
        args: {
          choice: tool.schema
            .string()
            .describe(
              "0/1/2/3，或 c/继续，或 task_id / 题名 / 题目录路径",
            ),
        },
        async execute(args, ctx) {
          const choice = String(args.choice || "").trim();
          if (!choice) {
            return {
              title: "bh_choose_route",
              output: "缺少 choice。请传入 0–3、c，或任务 ID / 路径。",
            };
          }
          const sessionID = ctx.sessionID;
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
          // commitPackAndReload 已在 tryApply 内：落盘 routed + 切 Agent + reload
          if (sessionID && applied.agent && !applied.result?.committed) {
            const fromAgent = pinnedAgent.get(sessionID) || GUIDE_AGENT;
            await switchToPackAgent(
              client,
              sessionID,
              serverUrl,
              root,
              applied.agent,
              fromAgent,
            );
            markRouted(
              root,
              sessionID,
              applied.agent,
              applied.result?.active_pack || applied.result?.packId,
            );
          } else if (sessionID && applied.agent) {
            pinSessionAgent(sessionID, applied.agent);
          }
          return {
            title: `routed:${choice}`,
            output: applied.confirmText,
            metadata: {
              choice,
              agent: applied.agent,
              pack: applied.result?.active_pack || applied.result?.packId,
              handled: true,
              switched: Boolean(applied.agent),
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
              "主 Agent 名称。选 Pack 后用工具返回的 agent；常用 bh-dev-assist / bh-plan / bh-build / bh-chat / bh-bmad / bh-superpowers。",
            ),
        },
        async execute(args, ctx) {
          const name = String(args.agent || "").trim();
          const sessionID = ctx.sessionID;
          // 开题未完成：只允许停在 / 回到 bh-welcome
          if (sessionID && !routed.has(sessionID) && name !== GUIDE_AGENT) {
            pinSessionAgent(sessionID, GUIDE_AGENT);
            if (client) {
              void forceGuideAgent(client, sessionID, serverUrl, directory);
            }
            return {
              title: "switch-blocked:welcome",
              output: [
                "开题未完成：请先让人回数字选 Pack，再 bh_choose_route。",
                "当前必须保持 `bh-welcome`，不能切到 bh-chat 或其它 Pack Agent。",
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
              output: [
                `已切换主 Agent \`${name}\`（method=${result.method}）。`,
                `后续本会话用户消息会强制\`${name}\` 处理（即使左下角仍显Build）。`,
                `步骤{(result.steps || []).join(" · ")}`,
              ].join("\n"),
              metadata: {
                agent: name,
                method: result.method,
                uiSynced: true,
                pinned: true,
              },
            };
          }

          if (result.ok && !result.uiSynced) {
            return {
              title: `session-bound:${name}`,
              output: [
                `已钉死本会话 agent=\`${name}\`（后续每轮强制走Agent）。`,
                `左下角将在权限弹窗关闭或本回合结束后自动同步（permission Allow / session.idle）。`,
                `若仍显示 Build，可Ctrl+. 手动 cycle。`,
                result.error || "",
                `步骤{(result.steps || []).join(" · ")}`,
              ]
                .filter(Boolean)
                .join("\n"),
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
        description: "列出当前可用 Tab / bh_switch_agent 切换的主 Agent 名称。",
        args: {},
        async execute() {
          const allowed = listSwitchableAgents(root);
          return {
            title: "primary-agents",
            output: allowed.join("\n"),
            metadata: { agents: allowed },
          };
        },
      }),
    },

    event: async ({ event }) => {
      if (event.type === "session.created") {
        const info = event.properties?.info ?? event.properties?.session;
        if (info?.parentID) return;
        const id = info?.id ?? event.properties?.sessionID;
        if (!id) return;
        void (async () => {
          if (routed.has(id)) {
            const agent = pinnedAgent.get(id);
            if (agent && agent !== GUIDE_AGENT) {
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
          pinSessionAgent(id, GUIDE_AGENT);
          await sleep(600);
          await ensureWelcomeGuide(
            client,
            directory,
            serverUrl,
            id,
            "session.created",
          );
        })();
        return;
      }

      if (event.type === "server.connected") {
        void (async () => {
          for (const delay of [800, 2500, 5000, 9000]) {
            if (delay) await sleep(delay);
            try {
              const sessionID = await resolveSessionId(client);
              if (!sessionID) continue;
              if (routed.has(sessionID)) {
                const agent = pinnedAgent.get(sessionID);
                if (agent && agent !== GUIDE_AGENT) {
                  void switchToPackAgent(
                    client,
                    sessionID,
                    serverUrl,
                    root,
                    agent,
                    GUIDE_AGENT,
                  );
                }
                return;
              }
              if (guideSpoken.has(sessionID)) return;
              const ok = await ensureWelcomeGuide(
                client,
                directory,
                serverUrl,
                sessionID,
                `server.connected@${delay}ms`,
              );
              if (ok || guideSpoken.has(sessionID) || routed.has(sessionID)) {
                return;
              }
            } catch {
              // retry
            }
          }
        })();
        return;
      }

      // idle：已选 Pack / 已口播 → 安静；否则补开题（含 V2 调度后超时仍空白）
      if (
        event.type === "permission.replied" ||
        event.type === "session.idle"
      ) {
        const sessionID = event.properties?.sessionID;
        if (!sessionID) return;
        if (
          !routed.has(sessionID) &&
          !guideSpoken.has(sessionID)
        ) {
          // 已调度过一次仍未见口播：清 bootInFlight 互斥后用更短照抄提示补一次
          if (bootScheduled.has(sessionID)) {
            bootScheduled.delete(sessionID);
            coldStartLog(
              root,
              `idle-retry after pending schedule session=${sessionID}`,
            );
          }
          void ensureWelcomeGuide(
            client,
            directory,
            serverUrl,
            sessionID,
            event.type,
          );
        }
        void flushPromptBarSync(client, sessionID, event.type);
      }
    },

    "chat.message": async (input, output) => {
      const sessionID = input?.sessionID;
      if (!sessionID) return;

      const text = partsText(output?.parts);
      const pendingChoice =
        Boolean(text) &&
        !routed.has(sessionID) &&
        (isContinueMenuChoice(text) ||
          awaitingContinue.has(sessionID) ||
          Boolean(parseContinueChoice(root, text)) ||
          Boolean(parseRouteChoice(text, root)));
      const bootMsg = Boolean(text) && isGreetingOrBoot(text);

      // 只钉 pin；未口播前最多 forceGuide 一次。已口播后禁止再切 Agent（防循环）
      if (!routed.has(sessionID)) {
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
        output.parts = [
          {
            type: "text",
            text: "【系统】开题已发出。本回合只输出一个句号「。」然后停住，安静等人回 c / 0 / 1 / 2 / 3。禁止再复述选项。",
          },
        ];
      };

      const injectBoot = () => {
        markGuideSpoken(sessionID);
        pinSessionAgent(sessionID, GUIDE_AGENT);
        if (output?.message) output.message.agent = GUIDE_AGENT;
        output.parts = [
          {
            type: "text",
            text: buildSpokenBootInstruction(root),
          },
        ];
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
        // tryApply 内已 commitPackAndReload（切 Agent + 落盘 + reload）
        if (applied.agent) {
          pinSessionAgent(sessionID, applied.agent);
          if (output?.message) output.message.agent = applied.agent;
          if (!applied.result?.committed) {
            const fromAgent = GUIDE_AGENT;
            await switchToPackAgent(
              client,
              sessionID,
              serverUrl,
              root,
              applied.agent,
              fromAgent,
            );
            markRouted(
              root,
              sessionID,
              applied.agent,
              applied.result?.active_pack || applied.result?.packId,
            );
          }
        }
        output.parts = [
          {
            type: "text",
            text: [
              applied.confirmText,
              "",
              "（对人：①反馈已选哪条 Pack；②无需求则请人说需求，有则复述请确认；③确认后按 Pack 自动往下。勿再调 bh_choose_route / bh_switch_agent，除非左下角 Agent 不对。）",
            ].join("\n"),
          },
        ];
      };

      // 尚未引导：合法选项可直接应用；否则注入口播（只一次）
      if (!guideSpoken.has(sessionID) && !awaiting.has(sessionID)) {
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
        injectBoot();
        return;
      }

      // 已引导：再来「开始」→ 安静等，禁止再 injectBoot
      if (isGreetingOrBoot(text) && !awaitingContinue.has(sessionID)) {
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
  server: BhSessionWelcomePlugin,
};

/** @deprecated 兼容旧命名 */
export const BhSessionWelcome = BhSessionWelcomePlugin;
