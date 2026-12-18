/**
 * OpenCode HTTP Runner — 对齐 OC 1.18 Server API
 * @see https://opencode.ai/docs/server/
 */
import { readRunnerConfig } from "../../.opencode/lib/bh-batch-runner-config-lib.js";
import { resolveTopicOutputContext, formatTopicOutputBlock } from "../../.opencode/lib/bh-topic-output-lib.js";
import { resolveAgentEnvGate } from "../../.opencode/lib/bh-local-env-lib.js";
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
  sessionStatusText,
  assistantTurnReady,
  isToolCallsFinish,
  modelAuthErrorMessage,
  agentReplyRows,
  permissionDeniedTool,
  messageCompletedTime,
  messageFinish,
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
  shouldRetryUpstreamSilent,
} from "./opencode-completion-lib.mjs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

/**
 * @param {string} base
 * @param {string} path
 * @param {RequestInit} [init]
 */
async function ocFetch(base, path, init = {}) {
  const url = `${base.replace(/\/$/, "")}${path}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("opencode_http_timeout")), 15000);
  try {
    const res = await fetch(url, {
      ...init,
      signal: init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal,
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
  } finally {
    clearTimeout(timeout);
  }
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
    } catch (e) {
      if (e && e.authExpired) throw e;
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
 * 强制托管 opencode 重新解析项目配置（skills.paths / plugins）。
 * 批跑在写 runtime-load.json 后调用：先 dispose 失效缓存，再 GET /config 立即重建，
 * 保证随后创建的会话拿到本次 run 的 skillPaths（见 P1 修复）。
 * @param {string} blendHeartRoot
 */
export async function reloadOpencodeConfig(blendHeartRoot) {
  let base = await resolveOpencodeBase(blendHeartRoot);
  if (!base) return { ok: false, error: "empty base url" };
  const dir = encodeURIComponent(blendHeartRoot);
  const dispose = await ocFetch(base, `/instance/dispose?directory=${dir}`, {
    method: "POST",
  });
  if (!dispose.ok) {
    return { ok: false, error: `instance/dispose ${dispose.status}` };
  }
  const cfg = await ocFetch(base, `/config?directory=${dir}`, { method: "GET" });
  return { ok: cfg.ok, status: cfg.status };
}
export async function createSession(base, opts = {}) {
  const title = String(opts.title || "bh-batch-run");
  /**
   * 会话名要能按执行编号检索，但各版本建会话路由对 title 支持不一致：
   * OC 1.18.19 的 POST /api/session 会静默忽略 title（回落 "New session - …"），
   * 只有 POST /session 生效；旧版则只有 /session。故 /session 优先，/api/session 兜底。
   * @type {[string, string][]}
   */
  const attempts = [
    ["/session", JSON.stringify({ title })],
    ["/api/session", JSON.stringify({ title })],
  ];
  for (const [path, body] of attempts) {
    const r = await ocFetch(base, path, { method: "POST", body });
    const obj = r.data?.data && typeof r.data.data === "object" ? r.data.data : r.data;
    const id = obj?.id;
    if (!id) continue;
    const sid = String(id);
    // 建会话路由未采纳标题时（返回默认名）显式补改名，保证会话名 = 执行编号。
    if (obj?.title && String(obj.title) !== title) {
      await renameSession(base, sid, title);
    }
    return sid;
  }
  throw new Error("createSession failed");
}

/**
 * 显式改会话标题：OC 1.18.19 仅 /session/:id PATCH 生效（/api 变体回退成 SPA 页面）。
 * 命名属显示增强，失败只吞掉，不挡主路径。
 * @param {string} base
 * @param {string} sessionId
 * @param {string} title
 */
async function renameSession(base, sessionId, title) {
  try {
    await ocFetch(base, `/session/${sessionId}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    });
  } catch {
    /* ignore */
  }
}

/**
 * @param {string} base
 * @param {string} sessionId
 */
function throwIfAuthExpired(r, ctx = "opencode") {
  if (r && (r.status === 401 || r.status === 403)) {
    const e = new Error(`opencode_auth_expired:${ctx} HTTP ${r.status}`);
    e.authExpired = true;
    throw e;
  }
}
export async function fetchSession(base, sessionId) {
  for (const path of [`/api/session/${sessionId}`, `/session/${sessionId}`]) {
    const r = await ocFetch(base, path);
    throwIfAuthExpired(r, "session");
    if (!r.ok) continue;
    if (typeof r.raw === "string" && r.raw.trimStart().startsWith("<!")) continue;
    return r.data?.data ?? r.data ?? null;
  }
  return null;
}

/**
 * OpenCode 官方 session status 聚合接口（不同版本返回 map 或单对象），
 * 用于在软截止时确认会话是否仍在工作。接口不存在时返回 null，调用方回退到
 * session 元数据、消息和工具活动联合判定。
 * @param {string} base
 * @param {string} sessionId
 */
export async function fetchSessionStatus(base, sessionId) {
  for (const path of ["/api/session/status", "/session/status"]) {
    const r = await ocFetch(base, path);
    throwIfAuthExpired(r, "session-status");
    if (!r.ok || (typeof r.raw === "string" && r.raw.trimStart().startsWith("<!"))) continue;
    const body = r.data?.data ?? r.data ?? null;
    if (!body || typeof body !== "object") return null;
    const map = /** @type {Record<string, any>} */ (body);
    const entry = map[sessionId] ?? map.sessions?.[sessionId] ?? map.status ?? body;
    const text = sessionStatusText(typeof entry === "object" ? entry : { status: entry });
    if (text) return { status: text, source: path };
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
 * 跨版本：发送按 ① POST /session/:id/prompt_async（body { agent, parts:[{type:"text",text}] }，204 受理，
 * v1/v2 都正常解析模型）→ ② POST /session/:id/message（同 body，v2 官方同步路由，阻塞到本轮回复，body 即回复）
 * → ③ POST /api/session/:id/prompt（旧兼容路由兜底，body { agent, prompt:{text} }；部分 v2 版本会 200 受理
 * 但无视 model 落到 x-preview-f-free 空回复，故只能放最后）。
 * 会话/路由在目标实例上不存在（404 / prompt_not_in_session / 200 SPA 兜底 / 200 错误体如 route_absent）
 * 时自动新建并重试一次；最终失败不抛错，返回 { ok, status, raw, sessionId, recreated } 由调用方处理。
 * @param {string} base
 * @param {string} sessionId
 * @param {string} agentId
 * @param {string} text
 * @param {string} [systemText] 任务执行规范全文；经官方 system 字段追加到系统提示词末尾
 * @param {string} [title] 自动补建会话时使用的标题（跑批传执行编号 runId）
 * @param {(sessionId: string) => void} [prepareSession] 补建后、首次发消息前绑定会话技能
 */
export async function postUserMessage(base, sessionId, agentId, text, systemText, title, prepareSession) {
  const v2Body = { agent: agentId, parts: [{ type: "text", text }] };
  if (systemText) v2Body.system = systemText;
  const payloads = [
    JSON.stringify({ agent: agentId, prompt: { text } }),
    JSON.stringify(v2Body),
  ];

  const attemptPost = async (sid) => {
    const attempts = [
      // 正常路由优先：prompt_async（异步受理，v1/v2 都按配置解析模型）→ v2 官方 /message（同步阻塞，body 即回复）。
      // 旧 /api/session/:id/prompt 只留作老服务器兜底：部分 v2 版本会 200 受理但无视 model、
      // 落到 x-preview-f-free 并产生空 assistant 回复，runner 会误判「已发送成功」。
      { path: `/session/${sid}/prompt_async`, body: payloads[1], sync: false },
      { path: `/session/${sid}/message`, body: payloads[1], sync: true },
      { path: `/api/session/${sid}/prompt`, body: payloads[0], sync: false },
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
          // v2 官方 /message：响应体就是本轮回复，读完全部即算成功
          return { ok: true, status: res.status, data: null, raw: "", sessionId: sid };
        }
        // 已受理（prompt_async / prompt）：以「消息数增长」确认落位，失败不换端点重发（防双发）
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
    const newSid = await createSession(base, title ? { title: String(title) } : {});
    await prepareSession?.(newSid);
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
 * 轮询容错（模块级）：waitForPromptLanded / waitForAssistantReply 共用。
 * 瞬时网络错误时等待重连，超过预算抛 opencode_disconnected；其余错误原样抛。
 * 注意：runOpencodeAgent 内部另有一个带 rlog 的本地实现（函数作用域遮蔽本定义）。
 * @param {() => Promise<unknown>} fn
 * @param {string} label
 */
let safePollDisconnectedSince = 0;
const safePollReconnectMaxMs = Number(process.env.BH_RECONNECT_MAX_MS || 60000);
async function safePollFetch(fn, label) {
  try {
    const value = await fn();
    if (safePollDisconnectedSince) safePollDisconnectedSince = 0;
    return { ok: true, value };
  } catch (e) {
    const msg = String(e?.message || e);
    const transient = /fetch failed|ECONNREFUSED|ECONNRESET|socket|network|abort|timeout|getaddrinfo/i.test(msg);
    if (!transient) throw e;
    if (!safePollDisconnectedSince) safePollDisconnectedSince = Date.now();
    if (Date.now() - safePollDisconnectedSince > safePollReconnectMaxMs) {
      throw new Error(`opencode_disconnected:${msg}`);
    }
    await new Promise((r) => setTimeout(r, 2000));
    return { ok: false };
  }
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
    const messagesRes = await safePollFetch(() => fetchSessionMessages(base, sessionId), "messages");
    if (!messagesRes.ok) continue;
    const messages = messagesRes.value;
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
  // v2 路由优先：1.18.19 的 /api/session/:id/message 只回部分消息（如 agent-switched），
  // 会漏掉 user/assistant 正文；/session/:id/message 返回完整消息流。
  for (const path of [`/session/${sessionId}/message`, `/api/session/${sessionId}/message`]) {
    const r = await ocFetch(base, path);
    throwIfAuthExpired(r, "messages");
    if (!r.ok) continue;
    const data = r.data?.data ?? r.data;
    if (Array.isArray(data) && data.length) return data;
    if (Array.isArray(r.data) && r.data.length) return r.data;
    if (Array.isArray(data) && path.startsWith("/api/")) return data;
  }
  return [];
}

/** 定时任务会话标记：插件 messages.transform 据此识别批跑会话并注入任务执行规范 */
const BATCH_MARKER = "【无人值守约束】";

function withBatchMarker(text) {
  const s = String(text || "");
  return s.includes(BATCH_MARKER) ? s : `${BATCH_MARKER} 任务执行规范见系统提示词。\n\n${s}`;
}

/** 任务执行规范真源（维护页编辑；runner 经官方 system 字段追加到执行 Agent 系统提示词末尾） */
import {boundFinal} from './native-turn.mjs'
import {executionPolicy,executionResult} from './execution-policy.mjs'
export function composeExecutionSystem(root, topic = {}) {
  const blocks = [executionPolicy(root,'batch',topic.nativeOutput).text];
  const topicOutput = formatTopicOutputBlock(resolveTopicOutputContext(root, topic));
  if (topicOutput) blocks.push(topicOutput);
  return `【无人值守约束】任务执行规范（系统级，追加于系统提示词末尾，优先级最高，不得违反；压缩、续跑后依然有效）：\n\n${blocks.join("\n\n")}`;
}

/**
 * 读取挂起的 question 弹窗（opencode question 工具：Agent 停在提问等人选）。
 * @param {string} base
 * @param {string} sessionId
 * @returns {Promise<Array<{id:string, questions:Array<{question?:string,header?:string,options?:Array<{label?:string,description?:string}>}>, tool:any}>>}
 */
export async function fetchPendingQuestions(base, sessionId) {
  if (!base || !sessionId) return [];
  const normalize = (list) =>
    (Array.isArray(list) ? list : []).filter(
      (q) =>
        q &&
        q.id &&
        Array.isArray(q.questions) &&
        q.questions.length > 0 &&
        (!q.sessionID || q.sessionID === sessionId),
    );
  // v2 优先：OC 1.18.19 的 /api/session/:id/question 实测在 question 挂起时仍返回空；
  // 兜底走 v1 GET /question（返回全会话挂起列表，按 sessionID 过滤）。
  for (const path of [`/api/session/${sessionId}/question`, `/question`]) {
    try {
      const r = await ocFetch(base, path, { method: "GET" });
      throwIfAuthExpired(r, "question");
      if (!r.ok) continue;
      const raw = Array.isArray(r.data?.data)
        ? r.data.data
        : Array.isArray(r.data)
          ? r.data
          : [];
      if (!raw.length) continue;
      const list = normalize(raw);
      if (list.length) return list;
    } catch (e) {
      if (e && e.authExpired) throw e;
      /* next */
    }
  }
  return [];
}

/**
 * 应答挂起 question（每个 question 一个选项 label）。
 * @param {string} base
 * @param {string} sessionId
 * @param {string} requestId
 * @param {string[]} answers
 */
export async function replyToQuestion(base, sessionId, requestId, answers) {
  const list = (Array.isArray(answers) ? answers : []).map((a) => [String(a)]);
  return ocFetch(base, `/api/session/${sessionId}/question/${requestId}/reply`, {
    method: "POST",
    body: JSON.stringify({ answers: list }),
  });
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
  let lastProbeLogAt = 0;
  while (Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, pollMs));
    const messagesRes = await safePollFetch(() => fetchSessionMessages(base, sessionId), "messages");
    if (!messagesRes.ok) continue;
    const messages = messagesRes.value;
    const all = extractAssistantText(messages);
    const turn = latestCompletedAssistantTurn(messages);
    const next = turn.text || extractLastAssistantText(messages);
    const session = await fetchSession(base, sessionId);
    const idle = sessionLooksIdle(session);
    const inFlight = hasInFlightAssistant(messages, { orphanMs: opts.orphanMs });
    const sig = `${messages.length}:${all.length}:${next.slice(-48)}:${turn.completed}:${turn.finish}`;
    // 诊断：等待超过 45s 时每 30s 打一行，超时后附现场快照（排查融融冷启动/卡在生成）
    const probeDue = Date.now() - started >= 45000 && Date.now() - lastProbeLogAt >= 30000;
    if (probeDue) {
      lastProbeLogAt = Date.now();
      console.log(
        `[probe wait ${Math.round((Date.now() - started) / 1000)}s] sid=${sessionId} msgs=${messages.length} turnLen=${String(turn.text || "").length} completed=${turn.completed} userCreated=${turn.userCreated} finish=${turn.finish || "-"} inFlight=${inFlight} idle=${idle} next=${next.slice(0, 40).replace(/\s+/g, " ")}`,
      );
    }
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
  console.log(
    `[probe wait TIMEOUT ${Math.round((Date.now() - started) / 1000)}s] sid=${sessionId} late=${JSON.stringify({ textLen: String(late.text || "").length, finish: late.finish, error: late.error, completed: late.completed, userCreated: late.userCreated }).slice(0, 300)}`,
  );
  return "";
}

/**
 * @param {unknown} messages
 * @param {string} prevSig
 */
function messageActivitySignature(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const text = extractAssistantText(messages);
  const tools = toolActivitySignature(messages);
  const turns = list.map((msg) => [msg.id || msg.info?.id, messageCompletedTime(msg), messageFinish(msg)]);
  return createHash("sha256").update(JSON.stringify([turns, text, tools])).digest("hex");
}

/**
 * @param {string} blendHeartRoot
 * @param {{
 *   agentId: string,
 *   prompt: string,
 *   kind?: string,
 *   roleLabel?: string,
 *   sessionMode?: string,
 *   sessionId?: string|null,
 *   runId?: string|null,
 *   packId?: string|null,
 *   skillPaths?: string[],
 *   topicDir?: string|null,
 *   timeoutMs?: number|null,
 *   completionCheck?: {...},
 *   supervisorEnabled?: boolean,
 *   log?: (s:string)=>void,
 *   shouldAbort?: () => boolean,
 * }} opts
 */
export async function runOpencodeAgent(blendHeartRoot, opts) {
  let base = await resolveOpencodeBase(blendHeartRoot);
  const probe = await probeOpencodeHttp(base);
  if (!probe.ok) {
    throw new Error(`OpenCode unreachable at ${base}: ${probe.error || "probe failed"}`);
  }

  const cfg = readRunnerConfig(blendHeartRoot);
  const schedCfg = readSchedulerConfig(blendHeartRoot);
  const pollIntervalMs = Number(cfg.opencode.pollIntervalMs || 2000);
  const pollMaxMs = Number(cfg.opencode.pollMaxMs || 600000);
  const activeGraceMs = Math.max(0, Number(cfg.opencode.activeGraceMs || 1800000));
  const hardMaxMs = Math.max(
    pollMaxMs,
    Number(cfg.opencode.hardMaxMs || 7200000),
  );
  // 连续在途无可见进展的预算；busy/running 和本地 heartbeat 不代表进展。
  // 静默长命令应提高此阈值；超时不证明工具已结束，只负责有界收口。
  const stuckInFlightMs = Number(cfg.opencode.stuckInFlightMs || 300000);
  const stallRecoverMs = Number(cfg.opencode.stallRecoverMs || 180000);
  const stallMaxKicks = Number(cfg.opencode.stallMaxKicks || 2);
  const upstreamSilentMs = Number(cfg.opencode.upstreamSilentMs || 45000);
  const silentIdleFloorMs = Number(cfg.opencode.silentIdleFloorMs || 45000);
  const upstreamRetryLimit = Number(cfg.opencode.upstreamRetryLimit ?? 1);
  // 模型级认证错误（APIError 401 + parts=[]）无人值守自愈：检测到即重启 opencode（等价开启链接），
  // 等待网页自动登录恢复后换新会话重发。authRecoveryLimit=0 可关闭。
  const authRecoveryLimit = Number(
    process.env.BH_AUTH_RECOVER_LIMIT ?? cfg.opencode.authRecoveryLimit ?? 1,
  );
  const authRecoverWaitMs = Number(
    process.env.BH_AUTH_RECOVER_WAIT_MS ?? cfg.opencode.authRecoverWaitMs ?? 30000,
  );
  // job.timeoutMs 接通为硬上限：取 min(job.timeoutMs, pollMaxMs)；未配置维持 pollMaxMs
  const jobTimeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : null;
  // 开融融监看时任务要在无人值守下走多轮验收（每轮融融 20-240s 波动），
  // 全局 pollMaxMs 太紧会把"轮次用尽/继续验收"误杀成超时失败；放宽到 20 分钟。
  const supervisorFloorMs = opts.supervisorEnabled ? Math.max(pollMaxMs, 1200000) : pollMaxMs;
  // 初始 deadline 是软截止：接近截止时若 OpenCode 明确仍在工作，会按 activeGraceMs
  // 延长，但总耗时永不超过 hardMaxMs，避免“状态接口异常”造成无限等待。
  const deadlineMs = jobTimeoutMs ? Math.min(jobTimeoutMs, supervisorFloorMs) : supervisorFloorMs;
  const idleConfirmMs = Number(
    opts.completionCheck?.idleConfirmMs ?? cfg.opencode.idleConfirmMs ?? 90000,
  );
  const maxAsks = Number(opts.completionCheck?.maxAsks ?? cfg.opencode.completionMaxAsks ?? 3);
  const completionAskPrompt = composeCompletionAskPrompt(
    opts.completionCheck?.userPrompt || cfg.opencode.completionUserPrompt,
  );
  // 初始任务 prompt 结构化组装：角色与目标 → 本次任务 → 执行要求（完成确认 prompt 不追加）
  let envGate = "";
  try {
    envGate = String((await resolveAgentEnvGate(blendHeartRoot)) || "").trim();
  } catch {
    /* 环境门禁失败不挡主路径 */
  }
  // 任务执行规范：官方 system 字段追加到执行 Agent 系统提示词（初始任务/续跑/完成问询每条消息都带）
  const runId = opts.runId ? String(opts.runId) : null;
  const nativeOutput=!!runId && opts.nativeOutput===true && !opts.supervisorEnabled
  const executionSystem = composeExecutionSystem(blendHeartRoot, { nativeOutput, topicDir: opts.topicDir, packId: opts.packId });
  const roleDetail = [
    opts.roleLabel ? `本次作业：${String(opts.roleLabel).trim()}。` : "",
    `执行角色：${opts.agentId || "build"}${opts.packId ? ` · Pack：${opts.packId}` : ""}。`,
  ]
    .filter(Boolean)
    .join("\n");
  const taskPrompt = composeRunPrompt(nativeOutput?'BH 跑次 '+runId+'\n'+opts.prompt:opts.prompt, {
    nativeOutput,
    envGate,
    role: roleDetail,
    kind: opts.kind,
  });
  // Prompt 组装参考：只记录底座注入片段的长度估算，不保存 Prompt 原文，
  // 也不把这份估算按比例分摊到 OpenCode 的实际 host usage。
  const taskChars = String(opts.prompt || "").trim().length;
  const baseChars = Math.max(0, taskPrompt.length - taskChars);
  const promptChars = Math.max(1, taskPrompt.length);
  const promptAttribution = {
    source: "prompt-assembly-ledger",
    basePromptReference: {
      inputTokens: Math.ceil(baseChars / 4),
      outputTokens: 0,
      source: "prompt-assembly-chars-div-4",
      confidence: 0.35,
      estimatorVersion: "chars-div-4-v1",
    },
    inputRatios: { base: baseChars / promptChars, task: taskChars / promptChars },
    outputRatios: { task: 1 },
  };
  const heartbeatIntervalMs = Number(schedCfg.heartbeatIntervalMs || 30000);

  // 定时任务执行的会话名 = 执行编号（runId），便于在 OpenCode 会话列表按跑次识别
  const sessionTitle = runId || null;

  /** 结构化日志：优先走 logStructured（写 run.log 带级别/分类），否则退化为原始行 */
  const rlog = (level, category, message) => {
    if (opts.logStructured) opts.logStructured(level, category, message);
    else opts.log?.(`[${String(level || "info").toUpperCase()}] [${category || "system"}] ${message}`);
  };

  let sessionId = opts.sessionMode === "bind" && opts.sessionId ? String(opts.sessionId) : null;
  if (!sessionId) {
    rlog("info", "session", `已开会话 ${base}`);
    sessionId = await createSession(base, sessionTitle ? { title: sessionTitle } : {});
  }
  // 尽早把 sessionId 落进 run 记录：控制台实时 Agent 回复弹窗要据此读 opencode 会话
  opts.onSessionReady?.(sessionId);

  const prepareWorkerSession = (id) => bootstrapRoutedSession(blendHeartRoot, id, {
    agentId: opts.agentId,
    packId: opts.packId ?? null,
    skillPaths: opts.skillPaths,
    topicDir: opts.topicDir ?? null,
    log: opts.log,
  });
  prepareWorkerSession(sessionId);
  const postWorkerMessage = (...args) => postUserMessage(...args, prepareWorkerSession);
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
  const posted = await postWorkerMessage(base, sessionId, opts.agentId, taskPrompt, executionSystem, sessionTitle);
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
      } catch (err) {
        rlog("warn", "runner", `更新 run sessionId 失败: ${err instanceof Error ? err.message : String(err)}`);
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
  let receipt;
  let completionVerified = false;
  let supervisorVerified = false;
  /** @type {string} */
  let terminalStatus = "timeout";
  /** @type {string|null} */
  let terminalError = null;
  let lastStatusLogAt = 0;
  let lastInFlightLogAt = 0;
  let lastActivityAt = Date.now();
  let kickCount = 0;
  let upstreamSilentSince = 0;
  let upstreamRetries = 0;
  let authRecoveries = 0;
  // 权限拒绝只允许当前 session 自动引导一次替代方式；同一拒绝保持不变不重复触发，
  // 新工具/新错误再次拒绝则直接失败，避免无限换命令或并发副作用。
  let permissionRecoveryUsed = false;
  const permissionDenialFingerprints = new Set();
  let effectiveDeadlineMs = Math.min(deadlineMs, hardMaxMs);

  // P5 断链重连：任何异常（网络/鉴权过期/未知错误）都触发托管自愈（重启 opencode + 重新登录）后续跑，
  // 超预算抛 opencode_disconnected。
  let disconnectedSince = 0;
  let lastReconnectAt = 0;
  const reconnectMaxMs = Number(process.env.BH_RECONNECT_MAX_MS || 60000);
  const reconnectOpencode = async (reason, opts = {}) => {
    const now = Date.now();
    if (!opts.force && now - lastReconnectAt < 30000) return;
    lastReconnectAt = now;
    rlog("warn", "opencode", `触发托管自愈重启（${reason}）`);
    try {
      const { restartManagedOpencode } = await import("./opencode-managed-lib.mjs");
      await restartManagedOpencode(blendHeartRoot);
    } catch (e) {
      rlog("error", "opencode", `重启 opencode 失败：${String(e?.message || e)}`);
    }
    try {
      const fresh = await resolveOpencodeBase(blendHeartRoot);
      if (fresh) base = fresh;
    } catch {
      /* keep old base */
    }
  };
  /** 托管重启后等待 opencode 恢复健康（公司网页自动登录完成才通），最多等 authRecoverWaitMs */
  const waitOpencodeHealthy = async (url, waitMs) => {
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      const p = await probeOpencodeBase(url);
      if (p.ok) return true;
      await new Promise((r) => setTimeout(r, 2000));
    }
    return false;
  };
  const safePollFetch = async (fn, label) => {
    try {
      const value = await fn();
      if (disconnectedSince) {
        rlog("info", "opencode", `已重连（${label}）`);
        disconnectedSince = 0;
      }
      return { ok: true, value };
    } catch (e) {
      const msg = String(e?.message || e);
      if (!disconnectedSince) disconnectedSince = Date.now();
      const waited = Date.now() - disconnectedSince;
      rlog("warn", "opencode", `连接异常（${label}）：${msg}，触发自愈重连`);
      await reconnectOpencode(msg);
      if (waited > reconnectMaxMs) {
        throw new Error(`opencode_disconnected:${msg}`);
      }
      await new Promise((r) => setTimeout(r, 2000));
      return { ok: false };
    }
  };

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
      attribution: promptAttribution,
      diagnostics: {
        durationMs: Date.now() - started,
        messageCount: Array.isArray(msgs) ? msgs.length : 0,
        inFlightTool: inFlightToolSummary(msgs),
        lastTool: lastToolSummary(msgs),
        aborted,
        noProgressMs: Date.now() - lastActivityAt,
        stuckInFlightMs,
        permissionRecoveryUsed,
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

  while (Date.now() - started < effectiveDeadlineMs) {
    if (opts.shouldAbort?.()) {
      return await finalizeResult("cancelled", { outputText: lastText, error: "cancelled" });
    }

    await new Promise((r) => setTimeout(r, pollIntervalMs));
    touchIfDue();

    const messagesRes = await safePollFetch(() => fetchSessionMessages(base, sessionId), "messages");
    if (!messagesRes.ok) continue;
    const messages = messagesRes.value;
    const text = extractAssistantText(messages);
    if (text.length >= lastText.length) lastText = text;
    const turn = latestCompletedAssistantTurn(messages);
    const inFlight = hasInFlightAssistant(messages);
    const sig = messageActivitySignature(messages);
    const sigChanged = sig !== lastActivitySig;
    if (sigChanged) {
      lastActivitySig = sig;
      lastActivityAt = Date.now();
      idleSince = 0;
      awaitingWorkerAfterRongrong = false;
    }

    const permissionDenied = permissionDeniedTool(messages);
    if (permissionDenied && !permissionDenialFingerprints.has(permissionDenied.fingerprint)) {
      permissionDenialFingerprints.add(permissionDenied.fingerprint);
      if (permissionRecoveryUsed) {
        rlog(
          "error",
          "tool-permission",
          `权限拒绝在本 session 已恢复过一次，新的 ${permissionDenied.tool} 仍返回 ${permissionDenied.status || "error"}；停止重试并标记失败：${permissionDenied.evidence.slice(0, 320)}`,
        );
        return await finalizeResult("incomplete", {
          outputText: lastText,
          error: "permission_denied_retry_exhausted",
        });
      }

      permissionRecoveryUsed = true;
      rlog(
        "warn",
        "tool-permission",
        `检测到 ${permissionDenied.tool} 权限拒绝（${permissionDenied.status || "unknown"}），向同一 session 注入一次替代方式提示：${permissionDenied.evidence.slice(0, 320)}`,
      );
      const recoveryPrompt = withBatchMarker(
        "工具执行明确返回 Permission denied/权限拒绝。不要重复原命令、不要申请提权、不要修改安全策略；请保留已有结果，改用当前环境已允许的其他方式（例如已授权的文件工具、cmd、Node.js 或 Python）完成同一目标。替代方式也遇到权限拒绝时请停止尝试并如实报告。",
      );
      const recoveryPosted = await postWorkerMessage(
        base,
        sessionId,
        opts.agentId,
        recoveryPrompt,
        executionSystem,
        sessionTitle,
      );
      if (recoveryPosted.sessionId && recoveryPosted.sessionId !== sessionId) {
        rlog("warn", "session", `权限恢复提示触发会话切换：${sessionId} -> ${recoveryPosted.sessionId}`);
        sessionId = recoveryPosted.sessionId;
        opts.onSessionReady?.(sessionId);
      }
      if (!recoveryPosted.ok) {
        rlog(
          "error",
          "tool-permission",
          `权限替代方式提示发送失败：${recoveryPosted.status} ${String(recoveryPosted.raw || "").slice(0, 240)}`,
        );
        return await finalizeResult("incomplete", {
          outputText: lastText,
          error: "permission_denied_recovery_failed",
        });
      }
      rlog("info", "tool-permission", "已发送一次替代方式提示，等待同一 session 的后续执行结果");
      lastActivityAt = Date.now();
      lastActivitySig = "";
      idleSince = 0;
      awaitingWorkerAfterRongrong = false;
      continue;
    }
    // 放在 idle、zeroOutput、完成问询和监看分支之前，防止陈旧在途标记
    // 阻断所有收口路径。保留原始消息状态，不伪造工具完成或重发有副作用任务。
    if (inFlight && Date.now() - lastActivityAt >= stuckInFlightMs) {
      const evidence = agentReplyRows(messages).filter((row) => row.tools).slice(-3)
        .map((row) => row.tools).join("\n").slice(-1200);
      rlog("error", "runner", `在途回合连续 ${Math.round((Date.now() - lastActivityAt) / 1000)}s 无进展，按未完成收口（stalled_in_flight）${evidence ? `\n${evidence}` : ""}`);
      return await finalizeResult("incomplete", { outputText: lastText, error: "stalled_in_flight" });
    }

    // 上游静默检测：首任务提示词后全程零输出（无正文、无已完成工具、无在途工具）。
    const zeroOutput =
      !String(text || "").trim() &&
      !hasCompletedToolActivity(messages) &&
      !inFlight;
    if (zeroOutput) {
      if (!upstreamSilentSince) upstreamSilentSince = Date.now();
    } else {
      upstreamSilentSince = 0;
    }

    const sessionMetaRes = await safePollFetch(() => fetchSession(base, sessionId), "session");
    if (!sessionMetaRes.ok) continue;
    const sessionMeta = sessionMetaRes.value;
    const idleFromApi = sessionLooksIdle(sessionMeta);
    if (idleFromApi === false) sawBusy = true;

    // 官方聚合状态接口只在接近软截止时探测，避免每轮增加一次请求；老版本没有该
    // 路由时自动回退到 session + messages + in-flight 工具活动的兼容判定。
    let officialStatus = "";
    if (Date.now() - started >= effectiveDeadlineMs - Math.max(pollIntervalMs * 2, 5000)) {
      const statusRes = await safePollFetch(
        () => fetchSessionStatus(base, sessionId),
        "session-status",
      );
      if (statusRes.ok) officialStatus = String(statusRes.value?.status || "").toLowerCase();
    }
    const officialBusy = /busy|running|working|progress|retry/.test(officialStatus);
    if (officialBusy) sawBusy = true;

    if (!sigChanged && idleFromApi !== false) {
      if (!idleSince) idleSince = Date.now();
    }

    // 软截止保护：只要官方状态、session 元数据、在途工具或消息指纹表明仍在推进，
    // 就延长等待并继续维护 heartbeat，不进入 finalizeResult/abortSession。
    const activeWork =
      officialBusy || idleFromApi === false || inFlight || sigChanged;
    if (Date.now() - started >= effectiveDeadlineMs && activeWork) {
      const nextDeadline = Math.min(effectiveDeadlineMs + activeGraceMs, hardMaxMs);
      if (nextDeadline > effectiveDeadlineMs) {
        rlog(
          "warn",
          "runner",
          `OpenCode 仍在工作（状态=${officialStatus || (idleFromApi === false ? "busy" : inFlight ? "in-flight" : "activity")}），延长等待 ${Math.round((nextDeadline - effectiveDeadlineMs) / 1000)}s；硬上限 ${Math.round(hardMaxMs / 1000)}s`,
        );
        effectiveDeadlineMs = nextDeadline;
        touchIfDue();
      }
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

    // 挂起 question 弹窗：任务执行规范禁止执行 Agent 调用 question。
    // 一旦发现挂起提问，不代答、不等待人工，直接快速失败收口（question_blocked）。
    const pqRes = await safePollFetch(() => fetchPendingQuestions(base, sessionId), "question");
    if (!pqRes.ok) continue;
    const pendingQuestions = pqRes.value;
    if (pendingQuestions.length > 0) {
      const first = pendingQuestions[0];
      const q = first.questions?.[0] || {};
      const questionText = String(q.question || q.header || "（无问题文本）").trim();
      rlog(
        "info",
        "completion",
        `执行 Agent 违反任务执行规范调用 question 弹窗（${questionText.slice(0, 120)}），快速失败收口`,
      );
      return {
        status: "question_blocked",
        outputText: lastText,
        sessionId,
        error: "question_blocked",
        supervisorVerified: false,
      };
    }

    // 上游静默快速重试：首任务全程零输出超窗且未达重试上限 → 换新会话重发任务一次。
    // 模型认证错误无人值守自愈：消息流里检测到 APIError 401（HTTP 轮询正常、serve 在线）时，
    // 不静等 silentMs，直接走与「开启链接」相同的托管重启（触发公司网页自动登录）。
    // 恢复后沿用原会话重发同一任务（用户无感；原会话重启后丢失时 postUserMessage 会自动新建兜底）。
    const authErr = zeroOutput ? modelAuthErrorMessage(messages) : "";
    if (authErr && authRecoveryLimit > 0 && authRecoveries < authRecoveryLimit) {
      authRecoveries += 1;
      rlog(
        "warn",
        "opencode",
        `检测到模型认证错误（${String(authErr).slice(0, 120)}），触发托管自愈重启（等价开启链接）`,
      );
      await reconnectOpencode("model_auth_error", { force: true });
      const recoverOk = await waitOpencodeHealthy(base, authRecoverWaitMs);
      if (recoverOk) {
        rlog("info", "opencode", "OpenCode 已重启并恢复（认证重连成功），沿用原会话重发任务");
        const reposted = await postWorkerMessage(
          base,
          sessionId,
          opts.agentId,
          taskPrompt,
          executionSystem,
          sessionTitle,
        );
        if (reposted.sessionId && reposted.sessionId !== sessionId) {
          rlog("warn", "session", `会话 ${sessionId} 重启后已丢失，自动新建 ${reposted.sessionId} 后重发`);
          sessionId = reposted.sessionId;
        }
        if (reposted.ok) {
          opts.onSessionReady?.(sessionId);
          upstreamSilentSince = 0;
          idleSince = 0;
          lastActivityAt = Date.now();
          lastActivitySig = "";
          kickCount = 0;
          sawBusy = false;
          continue;
        }
        rlog(
          "warn",
          "upstream",
          `重启后原会话重发失败（${reposted.status} ${String(reposted.raw || "").slice(0, 120)}），转入新会话重发`,
        );
      } else {
        rlog(
          "error",
          "opencode",
          `OpenCode 重启后 ${Math.round(authRecoverWaitMs / 1000)}s 内未恢复，转入新会话重发`,
        );
      }
      // 恢复失败或原会话重发失败：让静默重试分支立即执行换新会话重发，不再等 silentMs
      upstreamSilentSince =
        upstreamSilentMs > 0 ? Date.now() - upstreamSilentMs - 1000 : Date.now();
    }
    if (
      !nativeOutput && shouldRetryUpstreamSilent({
        zeroOutput,
        awaitingCompletionReply,
        awaitingWorkerAfterRongrong,
        elapsedSilentMs: upstreamSilentSince ? Date.now() - upstreamSilentSince : 0,
        retries: upstreamRetries,
        retryLimit: upstreamRetryLimit,
        silentMs: upstreamSilentMs,
      })
    ) {
      await abortSession(base, sessionId);
      rlog(
        "warn",
        "upstream",
        `会话首任务静默 ${Math.round((Date.now() - upstreamSilentSince) / 1000)}s 零输出（疑似上游 LLM 失败），新建会话重发任务`,
      );
      const newSid = await createSession(base, sessionTitle ? { title: sessionTitle } : {});
      bootstrapRoutedSession(blendHeartRoot, newSid, {
        agentId: opts.agentId,
        packId: opts.packId ?? null,
        skillPaths: opts.skillPaths,
        topicDir: opts.topicDir ?? null,
        log: opts.log,
      });
      await switchSessionAgent(base, newSid, opts.agentId).catch(() => {});
      const reposted = await postWorkerMessage(base, newSid, opts.agentId, taskPrompt, executionSystem, sessionTitle);
      sessionId = newSid;
      opts.onSessionReady?.(sessionId);
      if (runId) {
        try {
          const { patchRun } = await import("../../.opencode/lib/bh-batch-runs-lib.js");
          patchRun(blendHeartRoot, runId, { sessionId });
        } catch (err) {
          rlog("warn", "runner", `更新 run sessionId 失败: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      upstreamRetries += 1;
      upstreamSilentSince = 0;
      idleSince = 0;
      lastActivityAt = Date.now();
      lastActivitySig = "";
      kickCount = 0;
      sawBusy = false;
      if (!reposted.ok) {
        terminalError = "upstream_retry_post_failed";
        break;
      }
      continue;
    }
    if(nativeOutput){
      if(!activeWork && idleSince && Date.now()-idleSince>=Math.min(idleConfirmMs,5000)){
        if(boundFinal(messages,turn,runId)&&!isWelcomeGateText(turn.text)){
          lastText=turn.text
          receipt={protocol:'native',outcome:'completed',summary:lastText.slice(0,600)}
          completionVerified=true
          break
        }
        if(Date.now()-idleSince>=Math.max(idleConfirmMs,90000)){
          return await finalizeResult('needs_user',{outputText:lastText,error:'未取得本轮正常终止的证据，需核实原会话'})
        }
      }
      continue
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
            receipt = executionResult("batch",parsed.completion);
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
        let latest = String(turn.text || "").trim();
        if (!latest) {
          // 工具轮次（finish=tool-calls，正文在下一轮）或刚跑完工具：不能当空转误杀。
          // 用与 L1 相同口径：有在途工具 / 已落盘工具活动都不算 empty_idle。
          const toolDone = hasCompletedToolActivity(messages);
          if (
            shouldForceEmptyIdle({
              inFlight,
              hasCompletedToolActivity: toolDone,
              elapsedMs: Date.now() - started,
              floorMs: zeroOutput ? silentIdleFloorMs : Math.max(idleConfirmMs * 8, 180000),
            })
          ) {
            terminalStatus = "incomplete";
            terminalError =
              zeroOutput && authRecoveries > 0
                ? "upstream_auth_failed"
                : zeroOutput && upstreamRetries > 0
                  ? "upstream_silent"
                  : "empty_idle";
            rlog("error", "supervisor", "等了很久仍无文字，记为未完成");
            break;
          }
          const stalledMs = Date.now() - lastActivityAt;
          if (!inFlight && stalledMs >= stallRecoverMs && kickCount < stallMaxKicks) {
            const kick =
              withBatchMarker(
                "【系统续跑】工具已返回但尚未见终稿正文，请基于已有结果继续推进；若已完成，请按约定格式回复 batch_completion。",
              );
            const posted = await postWorkerMessage(base, sessionId, opts.agentId, kick, executionSystem, sessionTitle);
            if (posted.sessionId && posted.sessionId !== sessionId) {
              sessionId = posted.sessionId;
            }
            if (posted?.ok) {
              kickCount += 1;
              rlog(
                "warn",
                "supervisor",
                `会话停摆 ${Math.round(stalledMs / 1000)}s，已注入续跑提示（第 ${kickCount}/${stallMaxKicks} 次）`,
              );
              lastActivityAt = Date.now();
              lastActivitySig = "";
              idleSince = 0;
              continue;
            }
          }
          if (!inFlight && stalledMs >= stallRecoverMs && kickCount >= stallMaxKicks) {
            latest = String(extractLastAssistantText(messages) || "").trim();
            if (!latest) {
              terminalStatus = "incomplete";
              terminalError = "stalled_no_text";
              rlog(
                "error",
                "supervisor",
                `会话停摆 ${Math.round(stalledMs / 1000)}s 且无可用正文，记为未完成`,
              );
              break;
            }
          } else {
            rlog(
              "info",
              "supervisor",
              `执行 Agent 尚无终稿文字（${toolDone ? "工具轮次进行中" : "静默等待"}），继续等`,
            );
            idleSince = 0;
            continue;
          }
        }
        const { handleIdleWithRongrong } = await import(
          "../../.opencode/lib/bh-agent-lib.js"
        );
        rlog(
          "info",
          "supervisor",
          `已接手（融融监看，最新回复 ${String(latest).length} 字）`,
        );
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
            floorMs: zeroOutput ? silentIdleFloorMs : Math.max(idleConfirmMs * 8, 180000),
          })
        ) {
          terminalStatus = "incomplete";
          terminalError =
            zeroOutput && authRecoveries > 0
              ? "upstream_auth_failed"
              : zeroOutput && upstreamRetries > 0
                ? "upstream_silent"
                : "empty_idle";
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
      const askPosted = await postWorkerMessage(
        base,
        sessionId,
        opts.agentId,
        withBatchMarker(completionAskPrompt),
        executionSystem,
        sessionTitle,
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
      ...(receipt && {executionResult:receipt}),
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
