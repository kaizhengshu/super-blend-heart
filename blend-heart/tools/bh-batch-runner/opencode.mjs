/**
 * OpenCode HTTP Runner — 对齐 OC 1.18 Server API
 * @see https://opencode.ai/docs/server/
 */
import { readRunnerConfig } from "../../.opencode/lib/bh-batch-runner-config-lib.js";
import { readSchedulerConfig } from "../../.opencode/lib/bh-batch-scheduler-lib.js";
import { touchHeartbeat } from "../../.opencode/lib/bh-batch-runs-lib.js";
import { opencodeAuthHeaders, probeOpencodeHttp } from "./opencode-probe-lib.mjs";
import { bootstrapRoutedSession } from "../../.opencode/lib/bh-batch-session-bootstrap-lib.js";
import {
  extractAssistantText,
  extractLastAssistantText,
  extractVisibleText,
  summarizeMessagesForLog,
  latestCompletedAssistantTurn,
  hasInFlightAssistant,
  hasCompletedToolActivity,
  inFlightToolSummary,
  lastToolSummary,
  toolActivitySignature,
  sessionLooksIdle,
  assistantTurnReady,
  isToolCallsFinish,
} from "./opencode-message-lib.mjs";
import {
  composeCompletionAskPrompt,
  composeRunPrompt,
  completionAskReplyState,
  formatBatchCompletionOutput,
  isL1Complete,
  isWelcomeGateText,
  parseBatchCompletion,
  shouldForceEmptyIdle,
  shouldPostCompletionAsk,
} from "./opencode-completion-lib.mjs";

/**
 * @param {string} base
 * @param {string} path
 * @param {RequestInit} [init]
 */
async function ocFetch(base, path, init = {}) {
  const url = `${base.replace(/\/$/, "")}${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      ...opencodeAuthHeaders(base),
      ...(init.headers || {}),
    },
  });
  const raw = await res.text();
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return { ok: res.ok, status: res.status, data, raw };
}

/**
 * 终止会话：清掉在途/僵尸工具调用，避免 bind 会话被残留 running 工具毒化。
 * @param {string} base
 * @param {string} sessionId
 */
export async function abortSession(base, sessionId) {
  if (!base || !sessionId) return false;
  // 优先真实路由 /session/:id/abort；/api 变体在部分版本会回退成 SPA 页面（HTTP 200 但未生效）
  const paths = [`/session/${sessionId}/abort`, `/api/session/${sessionId}/abort`];
  for (const p of paths) {
    try {
      const r = await ocFetch(base, p, { method: "POST" });
      const raw = String(r.raw || "");
      if (raw.trimStart().startsWith("<!")) continue;
      if (r.ok || r.status === 204) return true;
    } catch {
      /* next */
    }
  }
  return false;
}

/**
 * @param {string} blendHeartRoot
 */
export async function resolveOpencodeBase(blendHeartRoot) {
  const { resolveOpencodeBaseUrl } = await import(
    "../../.opencode/lib/bh-batch-runner-config-lib.js"
  );
  return resolveOpencodeBaseUrl(blendHeartRoot);
}

/**
 * @param {string} base
 */
export async function probeOpencodeBase(base) {
  return probeOpencodeHttp(base);
}

/**
 * @param {string} base
 */
export async function createSession(base, opts = {}) {
  const title = String(opts.title || "bh-batch-run");
  /** @type {[string, string][]} */
  const attempts = [
    ["/api/session", JSON.stringify({ title })],
    ["/session", JSON.stringify({ title })],
  ];
  for (const [path, body] of attempts) {
    const r = await ocFetch(base, path, { method: "POST", body });
    const id = r.data?.data?.id || r.data?.id;
    if (id) return String(id);
  }
  throw new Error("createSession failed");
}

/**
 * @param {string} base
 * @param {string} sessionId
 */
export async function fetchSession(base, sessionId) {
  for (const path of [`/api/session/${sessionId}`, `/session/${sessionId}`]) {
    const r = await ocFetch(base, path);
    if (!r.ok) continue;
    if (typeof r.raw === "string" && r.raw.trimStart().startsWith("<!")) continue;
    return r.data?.data ?? r.data ?? null;
  }
  return null;
}

/**
 * 把会话主 Agent 钉到指定 id（避免欢迎向导劫持）
 * @param {string} base
 * @param {string} sessionId
 * @param {string} agentId
 */
export async function switchSessionAgent(base, sessionId, agentId) {
  const r = await ocFetch(base, `/api/session/${sessionId}/agent`, {
    method: "POST",
    body: JSON.stringify({ agent: agentId }),
  });
  if (r.ok || r.status === 204) return true;
  const r2 = await ocFetch(base, `/session/${sessionId}/agent`, {
    method: "POST",
    body: JSON.stringify({ agent: agentId }),
  });
  return Boolean(r2.ok || r2.status === 204);
}

/**
 * 跨版本：OC 1.18+ 用 POST /api/session/:id/prompt（body { agent, prompt:{text} }）；
 * OC 1.3.9 旧版用 POST /session/:id/prompt_async（body { agent, parts:[{type:"text",text}] }，204 受理）
 * 或 POST /session/:id/message（同 body，同步阻塞到本轮回复，body 即回复）。
 * 会话/路由在目标实例上不存在（404 / prompt_not_in_session / 200 SPA 兜底 / 200 错误体如 route_absent）
 * 时自动新建并重试一次；最终失败不抛错，返回 { ok, status, raw, sessionId, recreated } 由调用方处理。
 * @param {string} base
 * @param {string} sessionId
 * @param {string} agentId
 * @param {string} text
 */
export async function postUserMessage(base, sessionId, agentId, text) {
  const payloads = [
    JSON.stringify({ agent: agentId, prompt: { text } }),
    JSON.stringify({ agent: agentId, parts: [{ type: "text", text }] }),
  ];

  const attemptPost = async (sid) => {
    const attempts = [
      { path: `/api/session/${sid}/prompt`, body: payloads[0], sync: false },
      { path: `/session/${sid}/prompt_async`, body: payloads[1], sync: false },
      { path: `/session/${sid}/message`, body: payloads[1], sync: true },
    ];
    /** @type {{ ok: boolean, status: number, raw: string } | null} */
    let last = null;
    /** 任一候选出现「会话/路由缺失」迹象（404、SPA 兜底、错误体）都算可自愈 */
    let sawMissing = false;
    // 取投递前消息数：bind 会话已有旧消息，不能据旧消息误判「已落地」
    const beforeMessages = await fetchSessionMessages(base, sid);
    const beforeCount = Array.isArray(beforeMessages) ? beforeMessages.length : 0;
    for (const { path: p, body, sync } of attempts) {
      const url = `${base.replace(/\/$/, "")}${p}`;
      const ac = new AbortController();
      // busy 会话排队 / 旧版同步端点：给足等待，避免误判为失败
      const timer = setTimeout(() => ac.abort(), sync ? 600000 : 60000);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            accept: "application/json, text/event-stream",
            "content-type": "application/json",
            ...opencodeAuthHeaders(base),
          },
          body,
          signal: ac.signal,
        });
        clearTimeout(timer);
        // 同步 /message 等完整 body（阻塞到本轮回复完成）；其余只取前 2s
        const rawText = sync
          ? await res.text().catch(() => "")
          : await Promise.race([
              res.text(),
              new Promise((resolve) => setTimeout(() => resolve(""), 2000)),
            ]).catch(() => "");
        last = { ok: res.ok, status: res.status, raw: rawText };
        if (!res.ok) {
          if (
            res.status === 404 ||
            /session not found|not_found|not found|route_absent/i.test(rawText)
          ) {
            sawMissing = true;
          }
          continue;
        }
        const trimmed = String(rawText || "").trimStart();
        if (trimmed.startsWith("<!")) {
          // 部分版本把不存在的 prompt 路由回退成 SPA 页面（HTTP 200 但未生效）
          last = { ok: false, status: res.status, raw: "spa_fallback" };
          sawMissing = true;
          continue;
        }
        if (looksLikeErrorBody(rawText)) {
          // 200 + 错误体（如 route_absent）：prompt 未被路由，按缺失处理走自愈
          last = { ok: false, status: res.status, raw: String(rawText || "").slice(0, 240) };
          if (/route_absent|not_found|session not found/i.test(rawText)) {
            sawMissing = true;
          }
          continue;
        }
        if (sync) {
          // 旧版同步 /message：响应体就是本轮回复，读完全部即算成功
          return { ok: true, status: res.status, data: null, raw: "", sessionId: sid };
        }
        // 已受理（v2 prompt / prompt_async）：以「消息数增长」确认落位，失败不换端点重发（防双发）
        const landed = await waitForPromptLanded(base, sid, beforeCount, 20000);
        if (landed) {
          return { ok: true, status: res.status, data: null, raw: "", sessionId: sid };
        }
        last = { ok: false, status: res.status, raw: "prompt_not_in_session" };
        sawMissing = true;
        break; // 已受理未落地：不再尝试其它端点，避免同一 prompt 重复发送
      } catch (e) {
        last = { ok: false, status: 0, raw: String(e?.message || e) };
        // 超时/网络错（未受理无副作用）：继续尝试下一端点
      } finally {
        clearTimeout(timer);
      }
    }
    return {
      ok: false,
      status: last?.status ?? 0,
      raw: last?.raw ?? "",
      sessionId: sid,
      sawMissing,
    };
  };

  const first = await attemptPost(sessionId);
  if (first.ok) return first;

  const sessionMissing =
    first.sawMissing ||
    first.status === 404 ||
    /prompt_not_in_session|session not found|not_found|not found|route_absent|spa_fallback/i.test(
      String(first.raw || ""),
    );
  if (sessionMissing) {
    const newSid = await createSession(base, { title: "bh-batch-run" });
    const retry = await attemptPost(newSid);
    if (retry.ok) return { ...retry, recreated: true };
    return {
      ok: false,
      status: retry.status,
      raw: `auto-recreate retry failed: ${retry.raw}`,
      sessionId: newSid,
      recreated: true,
    };
  }
  return first;
}

/** 200 响应体看起来像结构化错误（JSON error / _tag Error / 显式错误码）则视为未落地 */
function looksLikeErrorBody(raw) {
  const s = String(raw || "").trim();
  if (!s || s.startsWith("<!")) return false;
  let j = null;
  try {
    j = JSON.parse(s);
  } catch {
    return /route_absent|session not found|not_found|prompt_not_in_session/i.test(s);
  }
  if (!j || typeof j !== "object") return false;
  if (j.error) return true;
  if (j._tag && /Error|NotFound/i.test(String(j._tag))) return true;
  if (j.data && typeof j.data === "object" && j.data.error) return true;
  return false;
}

/**
 * 等 prompt 真正落到会话消息流：以「消息数比投递前增加」为准。
 * bind 会话已有旧消息，不能据旧消息误判成功；缺失/失效会话消息数不会增长。
 * @param {string} base
 * @param {string} sessionId
 * @param {number} beforeCount
 * @param {number} timeoutMs
 */
async function waitForPromptLanded(base, sessionId, beforeCount, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const messages = await fetchSessionMessages(base, sessionId);
    const count = Array.isArray(messages) ? messages.length : 0;
    if (count > beforeCount) return true;
    await new Promise((r) => setTimeout(r, 800));
  }
  return false;
}

/**
 * OC 1.18：聊天消息 GET /session/:id/message
 * @param {string} base
 * @param {string} sessionId
 */
export async function fetchSessionMessages(base, sessionId) {
  for (const path of [`/api/session/${sessionId}/message`, `/session/${sessionId}/message`]) {
    const r = await ocFetch(base, path);
    if (!r.ok) continue;
    const data = r.data?.data ?? r.data;
    if (Array.isArray(data) && data.length) return data;
    if (Array.isArray(r.data) && r.data.length) return r.data;
    if (Array.isArray(data) && path.startsWith("/api/")) return data;
  }
  return [];
}

/**
 * V2：POST /api/session/:id/wait，agent loop idle 才返回。本机没有该路由则立刻失败。
 * @param {string} base
 * @param {string} sessionId
 * @param {number} [timeoutMs]
 */
export async function tryWaitSessionIdle(base, sessionId, timeoutMs = 8000) {
  const paths = [`/api/session/${sessionId}/wait`, `/session/${sessionId}/wait`];
  for (const path of paths) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const r = await ocFetch(base, path, { method: "POST", signal: ac.signal });
      if (r.status === 404 || r.status === 405 || r.status === 501) continue;
      if (r.ok || r.status === 204) return true;
    } catch {
      /* abort / missing */
    } finally {
      clearTimeout(timer);
    }
  }
  return false;
}

/**
 * 等本轮 assistant 回复：只认已完成的 type:text，不把 reasoning / 半截 CoT 当终稿。
 * @param {string} base
 * @param {string} sessionId
 * @param {{ beforeLast?: string, timeoutMs?: number, pollMs?: number, quietMs?: number, skipWelcome?: boolean }} [opts]
 */
export async function waitForAssistantReply(base, sessionId, opts = {}) {
  const beforeLast = String(opts.beforeLast || "");
  const timeoutMs = Number(opts.timeoutMs || 120000);
  const pollMs = Number(opts.pollMs || 1500);
  const quietMs = Number(opts.quietMs || 3500);
  const skipWelcome = opts.skipWelcome !== false;
  const started = Date.now();
  await tryWaitSessionIdle(base, sessionId, timeoutMs);
  let lastSig = "";
  let quietSince = 0;
  while (Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, pollMs));
    const messages = await fetchSessionMessages(base, sessionId);
    const all = extractAssistantText(messages);
    const turn = latestCompletedAssistantTurn(messages);
    const next = turn.text || extractLastAssistantText(messages);
    const session = await fetchSession(base, sessionId);
    const idle = sessionLooksIdle(session);
    const inFlight = hasInFlightAssistant(messages);
    const sig = `${messages.length}:${all.length}:${next.slice(-48)}:${turn.completed}:${turn.finish}`;
    if (sig !== lastSig) {
      lastSig = sig;
      quietSince = Date.now();
    }
    const quietLongEnough = quietSince > 0 && Date.now() - quietSince >= quietMs;
    const hasNewTurn = Boolean(
      turn.text &&
        turn.text !== beforeLast &&
        turn.completed > turn.userCreated &&
        !isToolCallsFinish(turn.finish),
    );
    const hijack =
      skipWelcome &&
      (/融核智能助手/.test(next) || /基座待命/.test(next) || /我是融核/.test(next));
    if (hijack) {
      if (idle === true && Date.now() - started > 8000) return "";
      continue;
    }
    if (turn.finish === "error" && !turn.text) {
      continue;
    }
    if (
      assistantTurnReady({
        hasNewTurn,
        inFlight,
        idle,
        quietLongEnough,
      })
    ) {
      return turn.text;
    }
  }
  const late = latestCompletedAssistantTurn(await fetchSessionMessages(base, sessionId));
  if (
    late.text &&
    late.text !== beforeLast &&
    late.completed > late.userCreated &&
    !isToolCallsFinish(late.finish)
  ) {
    return late.text;
  }
  return "";
}

/**
 * @param {unknown} messages
 * @param {string} prevSig
 */
function messageActivitySignature(messages, prevSig) {
  const list = Array.isArray(messages) ? messages : [];
  const text = extractAssistantText(messages);
  const tools = toolActivitySignature(messages);
  return `${list.length}:${text.length}:${text.slice(-80)}:${tools}`;
}

/**
 * @param {string} blendHeartRoot
 * @param {{
 *   agentId: string,
 *   prompt: string,
 *   sessionMode?: string,
 *   sessionId?: string|null,
 *   runId?: string|null,
 *   packId?: string|null,
 *   topicDir?: string|null,
 *   timeoutMs?: number|null,
 *   completionCheck?: {...},
 *   supervisorEnabled?: boolean,
 *   log?: (s:string)=>void,
 *   shouldAbort?: () => boolean,
 * }} opts
 */
export async function runOpencodeAgent(blendHeartRoot, opts) {
  const base = await resolveOpencodeBase(blendHeartRoot);
  const probe = await probeOpencodeHttp(base);
  if (!probe.ok) {
    throw new Error(`OpenCode unreachable at ${base}: ${probe.error || "probe failed"}`);
  }

  const cfg = readRunnerConfig(blendHeartRoot);
  const schedCfg = readSchedulerConfig(blendHeartRoot);
  const pollIntervalMs = Number(cfg.opencode.pollIntervalMs || 2000);
  const pollMaxMs = Number(cfg.opencode.pollMaxMs || 600000);
  // job.timeoutMs 接通为硬上限：取 min(job.timeoutMs, pollMaxMs)；未配置维持 pollMaxMs
  const jobTimeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : null;
  const deadlineMs = jobTimeoutMs ? Math.min(jobTimeoutMs, pollMaxMs) : pollMaxMs;
  const idleConfirmMs = Number(
    opts.completionCheck?.idleConfirmMs ?? cfg.opencode.idleConfirmMs ?? 90000,
  );
  const maxAsks = Number(opts.completionCheck?.maxAsks ?? cfg.opencode.completionMaxAsks ?? 3);
  const completionAskPrompt = composeCompletionAskPrompt(
    opts.completionCheck?.userPrompt || cfg.opencode.completionUserPrompt,
  );
  // 初始任务 prompt 统一追加长命令运行纪律（完成确认 prompt 不追加）
  const taskPrompt = composeRunPrompt(opts.prompt);
  const heartbeatIntervalMs = Number(schedCfg.heartbeatIntervalMs || 30000);
  const runId = opts.runId ? String(opts.runId) : null;

  /** 结构化日志：优先走 logStructured（写 run.log 带级别/分类），否则退化为原始行 */
  const rlog = (level, category, message) => {
    if (opts.logStructured) opts.logStructured(level, category, message);
    else opts.log?.(`[${String(level || "info").toUpperCase()}] [${category || "system"}] ${message}`);
  };

  let sessionId = opts.sessionMode === "bind" && opts.sessionId ? String(opts.sessionId) : null;
  if (!sessionId) {
    rlog("info", "session", `已开会话 ${base}`);
    sessionId = await createSession(base);
  }
  // 尽早把 sessionId 落进 run 记录：控制台实时 Agent 回复弹窗要据此读 opencode 会话
  opts.onSessionReady?.(sessionId);

  bootstrapRoutedSession(blendHeartRoot, sessionId, {
    agentId: opts.agentId,
    packId: opts.packId ?? null,
    topicDir: opts.topicDir ?? null,
    log: opts.log,
  });
  try {
    await switchSessionAgent(base, sessionId, opts.agentId);
  } catch {
    /* 1.18 无此路由时忽略 */
  }

  // 首次调度提示词落日志（完整原文，含题目上下文与运行纪律），便于核对"发出去的是什么"
  if (opts.logPromptBlock) {
    opts.logPromptBlock(taskPrompt);
  } else {
    rlog(
      "info",
      "prompt",
      `首次调度提示词 ${taskPrompt.length} 字符：${taskPrompt.replace(/\s+/g, " ").slice(0, 160)}${taskPrompt.length > 160 ? "…" : ""}`,
    );
  }
  const posted = await postUserMessage(base, sessionId, opts.agentId, taskPrompt);
  if (posted.sessionId && posted.sessionId !== sessionId) {
    rlog("warn", "session", `会话 ${sessionId} 已失效，自动新建 ${posted.sessionId} 后重发`);
    sessionId = posted.sessionId;
  }
  if (!posted.ok) {
    // post 失败也把会话写回 run 记录，保证详情页能关联到本次会话
    if (runId) {
      try {
        const { patchRun } = await import("../../.opencode/lib/bh-batch-runs-lib.js");
        patchRun(blendHeartRoot, runId, { sessionId: posted.sessionId || sessionId });
      } catch {
        /* ignore */
      }
    }
    throw new Error(`postPrompt failed: ${posted.status} ${String(posted.raw || "").slice(0, 240)}`);
  }
  rlog("info", "agent", `已向执行 Agent 发送任务（${opts.agentId}）`);

  const started = Date.now();
  let lastText = "";
  let lastHeartbeatAt = Date.now();
  let idleSince = 0;
  let lastActivitySig = "";
  let askCount = 0;
  let awaitingCompletionReply = false;
  let askBeforeCompleted = 0;
  let askBeforeLast = "";
  let sawBusy = false;
  let awaitingWorkerAfterRongrong = false;
  let completionVerified = false;
  let supervisorVerified = false;
  /** @type {string} */
  let terminalStatus = "timeout";
  /** @type {string|null} */
  let terminalError = null;
  let lastStatusLogAt = 0;
  let lastInFlightLogAt = 0;

  const touchIfDue = () => {
    if (!runId) return;
    const now = Date.now();
    if (now - lastHeartbeatAt >= heartbeatIntervalMs) {
      touchHeartbeat(blendHeartRoot, runId);
      lastHeartbeatAt = now;
    }
  };

  /**
   * 终止收口：除 success / needs_user 外都 abort 会话，防僵尸工具调用；
   * 每次终止都补诊断摘要（耗时/消息数/在途工具/abort 结果），写进 result.diagnostics。
   */
  const finalizeResult = async (status, extra = {}) => {
    const msgs = await fetchSessionMessages(base, sessionId).catch(() => []);
    const aborted =
      status !== "success" && status !== "needs_user"
        ? await abortSession(base, sessionId)
        : null;
    const result = {
      status,
      sessionId,
      ...extra,
      diagnostics: {
        durationMs: Date.now() - started,
        messageCount: Array.isArray(msgs) ? msgs.length : 0,
        inFlightTool: inFlightToolSummary(msgs),
        lastTool: lastToolSummary(msgs),
        aborted,
      },
    };
    const dur = Math.floor((Date.now() - started) / 1000);
    rlog(
      status === "success" ? "info" : "error",
      "runner",
      `结束 status=${status} error=${extra.error || "-"} 耗时=${dur}s 消息=${result.diagnostics.messageCount} 在途=${result.diagnostics.inFlightTool || "-"} abort=${aborted === null ? "-" : aborted}`,
    );
    if (aborted === false) {
      rlog("warn", "session", `会话 abort 未成功：${status}`);
    }
    return result;
  };

  while (Date.now() - started < deadlineMs) {
    if (opts.shouldAbort?.()) {
      return await finalizeResult("cancelled", { outputText: lastText, error: "cancelled" });
    }

    await new Promise((r) => setTimeout(r, pollIntervalMs));
    touchIfDue();

    const messages = await fetchSessionMessages(base, sessionId);
    const text = extractAssistantText(messages);
    if (text.length >= lastText.length) lastText = text;
    const turn = latestCompletedAssistantTurn(messages);
    const inFlight = hasInFlightAssistant(messages);

    const sig = messageActivitySignature(messages, lastActivitySig);
    const sessionMeta = await fetchSession(base, sessionId);
    const idleFromApi = sessionLooksIdle(sessionMeta);
    if (idleFromApi === false) sawBusy = true;

    const sigChanged = sig !== lastActivitySig;
    if (sigChanged) {
      lastActivitySig = sig;
      idleSince = 0;
      awaitingWorkerAfterRongrong = false;
    } else if (idleFromApi !== false) {
      if (!idleSince) idleSince = Date.now();
    }

    // 周期状态行（60s 一次）：让控制台日志能看出"卡在哪"
    if (Date.now() - lastStatusLogAt >= 60000) {
      lastStatusLogAt = Date.now();
      const elapsed = Math.floor((Date.now() - started) / 1000);
      const status = inFlight
        ? `在途 ${inFlightToolSummary(messages) || "工具"}`
        : idleFromApi === false
          ? "会话 busy"
          : "空闲等待";
      rlog("debug", "agent", `运行中 ${elapsed}s · 消息 ${messages.length} · ${status}`);
    }

    if (awaitingCompletionReply && !opts.supervisorEnabled) {
      const replyState = completionAskReplyState({
        awaitingCompletionReply: true,
        inFlight,
        turn,
        askBeforeCompleted,
        askBeforeLast,
      });
      if (replyState === "wait") {
        if (sigChanged) rlog("info", "completion", "等待执行 Agent 回复完成确认");
        continue;
      }
      const parsed = parseBatchCompletion(turn.text);
      if (parsed.ok && parsed.completion) {
        if (isL1Complete(parsed.completion)) {
          if (!isWelcomeGateText(parsed.completion.summary || turn.text)) {
            completionVerified = true;
            terminalStatus = "success";
            lastText = formatBatchCompletionOutput(parsed.completion);
            rlog("info", "completion", `系统确认已完成（第 ${askCount + 1} 次询问）`);
            break;
          }
          rlog("warn", "completion", "完成确认看起来像开场白，不当作已完成");
          askCount++;
        } else {
          askCount++;
          rlog("warn", "completion",
            `执行 Agent 回报尚未完成（${parsed.completion.blocked_reason || "未完成"}）；已询问 ${askCount} 次`,
          );
        }
      } else {
        askCount++;
        rlog("warn", "completion",
          `回复里没有完成确认（${parsed.reason === "no_json" ? "未给出约定格式" : parsed.reason}）；已询问 ${askCount} 次`,
        );
      }
      awaitingCompletionReply = false;
      idleSince = Date.now();
      continue;
    }

    const idleLongEnough =
      idleSince > 0 && Date.now() - idleSince >= idleConfirmMs;
    const apiIdle = idleFromApi === true && sawBusy;
    const replyReady = Boolean(
      !inFlight && String(turn.text || "").trim() && !isToolCallsFinish(turn.finish),
    );

    if (
      shouldPostCompletionAsk({
        awaitingCompletionReply,
        awaitingWorkerAfterRongrong,
        completionVerified,
        idleLongEnough,
        apiIdle,
        replyReady,
        askCount,
      })
    ) {
      if (opts.supervisorEnabled) {
        if (inFlight) continue;
        const latest = String(turn.text || "").trim();
        if (!latest) {
          rlog("info", "supervisor", "执行 Agent 尚无文字回复，继续等待");
          if (Date.now() - started > Math.max(idleConfirmMs * 8, 180000)) {
            terminalStatus = "incomplete";
            terminalError = "empty_idle";
            rlog("error", "supervisor", "等了很久仍无文字，记为未完成");
            break;
          }
          idleSince = 0;
          continue;
        }
        const { handleIdleWithRongrong } = await import(
          "../../.opencode/lib/bh-agent-lib.js"
        );
        rlog("info", "supervisor", `已接手（最新回复 ${String(latest).length} 字）`);
        const rong = await handleIdleWithRongrong(blendHeartRoot, {
          runId: runId || "",
          latestReply: latest,
          workerSessionId: sessionId,
          agentId: opts.agentId,
        });
        const actionZh =
          rong.action === "verified"
            ? "已验收"
            : rong.action === "needs_user"
              ? "需你确认"
            : rong.action === "answer" || rong.action === "confirm"
              ? "已代答，继续执行"
              : String(rong.action || "");
        rlog("info", "supervisor", `${actionZh}（第 ${rong.round || "?"} 轮）`);
        if (rong.action === "verified") {
          completionVerified = true;
          supervisorVerified = true;
          terminalStatus = "success";
          break;
        }
        if (rong.action === "needs_user") {
          return {
            status: "needs_user",
            outputText: lastText,
            sessionId,
            error: "needs_user",
            supervisorVerified: false,
          };
        }
        if (rong.action === "exhausted") {
          terminalStatus = "incomplete";
          terminalError = "supervisor_exhausted";
          break;
        }
        awaitingWorkerAfterRongrong = true;
        idleSince = 0;
        lastActivitySig = "";
        continue;
      }
      if (askCount >= maxAsks) {
        terminalStatus = "incomplete";
        terminalError = "max_asks_exhausted";
        rlog("warn", "completion", `完成确认次数用尽（最多 ${maxAsks} 次），仍无法判定做完`);
        break;
      }
      if (!String(turn.text || "").trim()) {
        if (inFlight) {
          // 工具还在跑（mvn 等长命令）：不能当空转，继续等，由 deadlineMs 兜底
          if (Date.now() - lastInFlightLogAt >= 30000) {
            lastInFlightLogAt = Date.now();
            rlog(
              "info",
              "tool",
              `等待在途工具：${inFlightToolSummary(messages) || "未知"}（无完整文字回合，继续等）`,
            );
          }
          idleSince = 0;
          continue;
        }
        const toolDone = hasCompletedToolActivity(messages);
        if (
          shouldForceEmptyIdle({
            inFlight,
            hasCompletedToolActivity: toolDone,
            elapsedMs: Date.now() - started,
            floorMs: Math.max(idleConfirmMs * 8, 180000),
          })
        ) {
          terminalStatus = "incomplete";
          terminalError = "empty_idle";
          rlog("error", "completion", "等了很久仍无文字，记为未完成");
          break;
        }
        if (!toolDone) {
          rlog("info", "completion", "尚无文字回复且无在途工具，暂不发起完成确认");
          idleSince = 0;
          continue;
        }
        rlog("info", "completion", "已落盘工具但无正文，改为询问是否完成");
      }
      rlog("info", "completion", `执行已空闲，第 ${askCount + 1} 次询问是否完成`);
      askBeforeCompleted = turn.completed;
      askBeforeLast = turn.text || "";
      const askPosted = await postUserMessage(
        base,
        sessionId,
        opts.agentId,
        completionAskPrompt,
      );
      if (askPosted.sessionId && askPosted.sessionId !== sessionId) {
        sessionId = askPosted.sessionId;
      }
      if (!askPosted.ok) {
        throw new Error(
          `postPrompt failed: ${askPosted.status} ${String(askPosted.raw || "").slice(0, 240)}`,
        );
      }
      awaitingCompletionReply = true;
      idleSince = 0;
      lastActivitySig = "";
    }
  }

  if (completionVerified) {
    return await finalizeResult("success", {
      outputText: lastText,
      completionVerified: true,
      supervisorVerified: opts.supervisorEnabled ? supervisorVerified : undefined,
    });
  }

  if (terminalStatus === "incomplete") {
    return await finalizeResult(
      terminalError === "supervisor_exhausted" ? "supervisor_exhausted" : "incomplete",
      {
        outputText: lastText,
        error: terminalError || "incomplete",
      },
    );
  }

  rlog(
    "error",
    "runner",
    `等待超时。消息概要：${summarizeMessagesForLog(await fetchSessionMessages(base, sessionId)).join("; ")}`,
  );
  rlog(
    "error",
    "runner",
    `等待超时。可见预览：${extractVisibleText(await fetchSessionMessages(base, sessionId)).slice(0, 400)}`,
  );

  return await finalizeResult("error", {
    outputText: lastText,
    error: lastText
      ? "等待超时：未能确认任务已完成"
      : "等待超时：执行 Agent 没有文字回复",
  });
}

export { extractAssistantText };
