/**
 * OpenCode 1.18+ 消息解析 — 对齐 bh-session-welcome messageBlob / messageRole
 */
import { createHash } from "node:crypto";

/**
 * @param {unknown} parts
 * @param {{ textOnly?: boolean }} [opts]
 */
export function partsText(parts, opts = {}) {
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

/**
 * @param {unknown} msg
 * @param {{ textOnly?: boolean }} [opts]
 */
export function messageBlob(msg, opts = {}) {
  if (!msg || typeof msg !== "object") return "";
  const textOnly = Boolean(opts.textOnly);
  /** @type {string[]} */
  const chunks = [];
  const m = /** @type {Record<string, unknown>} */ (msg);
  if (typeof m.text === "string" && m.text.trim()) chunks.push(m.text);
  const nested =
    m.message && typeof m.message === "object"
      ? /** @type {Record<string, unknown>} */ (m.message)
      : null;
  if (nested && typeof nested.text === "string" && nested.text.trim()) {
    chunks.push(nested.text);
  }
  const partBags = [
    m.parts,
    m.content,
    nested?.parts,
    nested?.content,
    /** @type {any} */ (m.info)?.parts,
    /** @type {any} */ (m.info)?.content,
  ];
  for (const bag of partBags) {
    const t = partsText(bag, { textOnly });
    if (t) chunks.push(t);
  }
  if (!textOnly && typeof m.content === "string" && m.content.trim()) {
    chunks.push(m.content);
  }
  const info = /** @type {any} */ (m.info);
  if (!textOnly && typeof info?.content === "string" && info.content.trim()) {
    chunks.push(info.content);
  }
  return [...new Set(chunks)].join("\n").trim();
}

/**
 * @param {unknown} msg
 */
export function messageRole(msg) {
  const m = /** @type {Record<string, unknown>} */ (msg || {});
  const nested =
    m.message && typeof m.message === "object"
      ? /** @type {Record<string, unknown>} */ (m.message)
      : null;
  const nestedInfo =
    nested?.info && typeof nested.info === "object"
      ? /** @type {Record<string, unknown>} */ (nested.info)
      : null;
  const raw =
    /** @type {any} */ (m.info)?.role ||
    m.role ||
    m.type ||
    nested?.role ||
    nested?.type ||
    nestedInfo?.role ||
    "";
  return String(raw).toLowerCase();
}

/**
 * @param {string} role
 */
export function isAssistantRole(role) {
  const r = String(role || "").toLowerCase();
  return !r || r === "assistant" || r === "ai" || r === "model" || r === "agent";
}

/**
 * @param {unknown} msg
 */
export function messageTime(msg) {
  if (!msg || typeof msg !== "object") return 0;
  const m = /** @type {any} */ (msg);
  const t =
    m.time?.created ??
    m.time?.completed ??
    m.info?.time?.created ??
    m.createdAt ??
    0;
  return Number(t) || 0;
}

/**
 * @param {unknown} msg
 */
export function messageCompletedTime(msg) {
  if (!msg || typeof msg !== "object") return 0;
  const m = /** @type {any} */ (msg);
  return Number(m.time?.completed || m.info?.time?.completed || 0) || 0;
}

export function messageFinish(msg) {
  if (!msg || typeof msg !== "object") return "";
  const m = /** @type {any} */ (msg);
  if (m.finish) return String(m.finish).toLowerCase();
  if (m.info?.finish) return String(m.info.finish).toLowerCase();
  if (m.error || m.info?.error) return "error";
  return "";
}

export function messageErrorText(msg) {
  if (!msg || typeof msg !== "object") return "";
  const m = /** @type {any} */ (msg);
  const err = m.error || m.info?.error;
  if (!err) return "";
  if (typeof err === "string") return err;
  return String(err.message || err.type || "");
}

/**
 * 从消息流中检测「模型级认证错误」（APIError 401 / 认证错误），
 * 用于无人值守下触发托管自愈重启（等价开启链接）。只看最新一条 assistant 消息的错误，
 * 返回可读的错误文本；没有则返回空串。
 * @param {unknown} messages
 * @returns {string}
 */
export function modelAuthErrorMessage(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let latest = null;
  for (let i = list.length - 1; i >= 0; i--) {
    const msg = /** @type {any} */ (list[i]);
    if (!msg || typeof msg !== "object") continue;
    const role = messageRole(msg);
    if (role && !isAssistantRole(role)) continue;
    latest = msg;
    break;
  }
  if (!latest) return "";
  const nested = latest.message && typeof latest.message === "object" ? latest.message : null;
  const err =
    latest.error ||
    latest.info?.error ||
    nested?.error ||
    nested?.info?.error;
  if (!err) return "";
  const code = typeof err === "object" ? Number(err?.code) : 0;
  const text =
    typeof err === "string"
      ? err
      : JSON.stringify({ message: err?.message, type: err?.type, code: err?.code });
  if (
    code === 401 ||
    /认证|鉴权|授权|authorization|unauthorized|authentication|\b401\b/i.test(text)
  ) {
    return typeof err === "string" ? err : String(err?.message || err?.type || "认证错误");
  }
  return "";
}

function messagePartBags(msg) {
  if (!msg || typeof msg !== "object") return [];
  const m = /** @type {Record<string, unknown>} */ (msg);
  const nested =
    m.message && typeof m.message === "object"
      ? /** @type {Record<string, unknown>} */ (m.message)
      : null;
  const info =
    m.info && typeof m.info === "object"
      ? /** @type {Record<string, unknown>} */ (m.info)
      : null;
  return [m.parts, m.content, nested?.parts, nested?.content, info?.parts, info?.content].filter(
    Array.isArray,
  );
}

function toolPartStatus(part) {
  if (!part || typeof part !== "object") return "";
  const p = /** @type {any} */ (part);
  const st = p.state?.status ?? (typeof p.state === "string" ? p.state : "");
  return String(st || "").toLowerCase();
}

/** 将 OpenCode tool part 的输入/输出转为可展示文本。不同版本分别使用
 * state.input/state.output、state.content 或顶层 input/output。 */
function toolPartEvidence(part) {
  if (!part || typeof part !== "object") return "";
  const p = /** @type {any} */ (part);
  const st = p.state && typeof p.state === "object" ? p.state : {};
  const stringify = (value) => {
    if (value == null) return "";
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
  };
  const input = stringify(st.input ?? p.input);
  const output = stringify(st.output ?? p.output ?? st.metadata?.output);
  const error = stringify(st.error);
  const content = Array.isArray(st.content)
    ? st.content.map((x) => stringify(x?.text ?? x?.content ?? x)).filter(Boolean).join("\n")
    : stringify(st.content);
  return [input && `input: ${input}`, (output || content) && `output: ${output || content}`, error && `error: ${error}`]
    .filter(Boolean).join("\n").slice(0, 3000);
}

function toolPartFailureEvidence(part) {
  if (!part || typeof part !== "object") return "";
  const p = /** @type {any} */ (part);
  const st = p.state && typeof p.state === "object" ? p.state : {};
  const stringify = (value) => {
    if (value == null) return "";
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
  };
  const content = Array.isArray(st.content)
    ? st.content.map((x) => stringify(x?.text ?? x?.content ?? x)).filter(Boolean).join("\n")
    : stringify(st.content ?? p.content);
  return [
    stringify(st.output ?? p.output ?? st.metadata?.output),
    stringify(st.error ?? p.error),
    content,
  ].filter(Boolean).join("\n").slice(0, 3000);
}

const PERMISSION_DENIED_RE = /permission denied|access is denied|eacces|eperm|拒绝访问|权限不足/i;
// Windows PowerShell/hosted shell 可能把 ACL 拒绝包装成 ResourceUnavailable，
// 状态仍是 completed，但 output 会包含“failed to run/start process”和本地化拒绝文本。
const WINDOWS_RESOURCE_DENIED_RE = /resourceunavailable[\s\S]{0,400}(failed to run|start process)[\s\S]{0,400}(denied|access|拒绝|\uFFFD)/i;

/**
 * 找出工具执行层明确报告的权限拒绝。只扫描 output/error/content，不扫描 input，
 * 避免把命令参数、文档示例里的字符串误判成失败。
 * @param {unknown} messages
 * @returns {{ fingerprint: string, tool: string, status: string, evidence: string }|null}
 */
export function permissionDeniedTool(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (const msg of list) {
    for (const bag of messagePartBags(msg)) {
      for (const part of bag) {
        if (!isToolPart(part)) continue;
        const evidence = toolPartFailureEvidence(part);
        if (!PERMISSION_DENIED_RE.test(evidence) && !WINDOWS_RESOURCE_DENIED_RE.test(evidence)) continue;
        const p = /** @type {any} */ (part);
        // 工具可能在后续输出中引用“之前的 Permission denied”作为进度说明，
        // 这不是新的失败；真正的 error 状态仍然无条件保留。
        if (toolPartStatus(part) !== "error" && /permission denied.{0,100}(earlier|previous|already|historical|之前|此前)/i.test(evidence)) {
          continue;
        }
        const tool = String(p.name || p.tool || "tool");
        const id = String(p.id || p.callID || "");
        const messageId = String(msg?.id || msg?.info?.id || "");
        const fingerprint = createHash("sha256")
          .update(JSON.stringify([messageId, id, evidence]))
          .digest("hex");
        return { fingerprint, tool, status: toolPartStatus(part), evidence };
      }
    }
  }
  return null;
}

function isToolPart(part) {
  const t = String(part?.type || "").toLowerCase();
  return t === "tool" || t === "tool_use" || t === "tool-invocation" || t === "toolinvocation";
}

/**
 * 工具还在 pending/running：这一跳没结束。
 * @param {unknown} msg
 */
export function messageHasOpenTool(msg) {
  for (const bag of messagePartBags(msg)) {
    for (const part of bag) {
      if (!isToolPart(part)) continue;
      const st = toolPartStatus(part);
      if (st === "completed" || st === "error") continue;
      return true;
    }
  }
  return false;
}

export function isToolCallsFinish(finish) {
  return String(finish || "").toLowerCase() === "tool-calls";
}

/**
 * 已跑完至少一个工具（写文件等）。无正文时不能当 empty_idle。
 * @param {unknown} messages
 */
export function hasCompletedToolActivity(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (const msg of list) {
    const role = messageRole(msg);
    if (role === "user" || role === "human") continue;
    for (const bag of messagePartBags(msg)) {
      for (const part of bag) {
        if (!isToolPart(part)) continue;
        const st = toolPartStatus(part);
        if (st === "completed" || st === "error") return true;
      }
    }
  }
  return false;
}

/**
 * 工具调用指纹：无 type:text 时也要能察觉工具在推进。
 * @param {unknown} messages
 */
export function toolActivitySignature(messages) {
  const list = Array.isArray(messages) ? messages : [];
  /** @type {string[]} */
  const bits = [];
  for (const msg of list) {
    for (const bag of messagePartBags(msg)) {
      for (const part of bag) {
        if (!isToolPart(part)) continue;
        const p = /** @type {any} */ (part);
        // Running tools may stream output without changing their status or ID.
        // Hash the full content: equal-length changes and changes before the tail
        // are real progress too. Poll timestamps alone are not progress.
        const state = p.state && typeof p.state === "object" ? p.state : {};
        const evidence = createHash("sha256").update(JSON.stringify([
          state.input ?? p.input, state.output ?? p.output, state.error,
          state.content, state.metadata?.output, state.metadata?.exit,
        ])).digest("hex");
        bits.push(
          `${p.name || p.tool || "tool"}:${toolPartStatus(part)}:${p.id || p.callID || ""}:${evidence}`,
        );
      }
    }
  }
  return bits.sort().join("|");
}

/**
 * 可见正文：只要 SDK type:text，不拼 reasoning。
 * @param {unknown} msg
 */
export function assistantReplyText(msg) {
  return messageBlob(msg, { textOnly: true });
}

/**
 * 助手还在生成（无 completed）或工具未跑完：不要当整轮完成。
 * 传 orphanMs > 0 时，超时未完成的孤儿消息不算在途（融融聊天后台自愈用）。
 * @param {unknown} messages
 * @param {{ orphanMs?: number }} [opts]
 */
export function hasInFlightAssistant(messages, opts = {}) {
  const list = Array.isArray(messages) ? messages : [];
  const orphanMs = Number(opts?.orphanMs) > 0 ? Number(opts.orphanMs) : 0;
  for (const msg of list) {
    const role = messageRole(msg);
    if (role === "user" || role === "human") continue;
    if (role && !isAssistantRole(role)) continue;
    if (orphanMs > 0 && isOrphanedAssistant(msg, orphanMs)) continue;
    if (!messageCompletedTime(msg)) return true;
    if (messageHasOpenTool(msg)) return true;
  }
  return false;
}

/**
 * 孤儿消息：assistant 已创建（time.created）但从未完成（无 time.completed），
 * 且已超过阈值仍未收口——模型流式中断/崩溃留下的空壳，不算“在途”。
 * @param {unknown} msg
 * @param {number} [orphanMs]
 */
export function isOrphanedAssistant(msg, orphanMs = 90000) {
  if (!msg || typeof msg !== "object") return false;
  const role = messageRole(msg);
  if (role === "user" || role === "human") return false;
  if (role && !isAssistantRole(role)) return false;
  if (messageCompletedTime(msg)) return false;
  // 终态错误：turn 已结束（可能未写 completed），不再算在途
  if (messageFinish(msg) === "error") return true;
  const created = messageTime(msg);
  if (!created) return false;
  return Date.now() - created > Number(orphanMs || 90000);
}

/**
 * 在途工具摘要（供日志）：`bash (running), read (pending)`；无则空串。
 * @param {unknown} messages
 */
export function inFlightToolSummary(messages) {
  const list = Array.isArray(messages) ? messages : [];
  /** @type {string[]} */
  const bits = [];
  for (const msg of list) {
    const role = messageRole(msg);
    if (role === "user" || role === "human") continue;
    for (const bag of messagePartBags(msg)) {
      for (const part of bag) {
        if (!isToolPart(part)) continue;
        const st = toolPartStatus(part);
        if (st === "running" || st === "pending" || st === "queued") {
          bits.push(`${part.name || part.tool || "tool"} (${st})`);
        }
      }
    }
  }
  return [...new Set(bits)].join(", ");
}

/**
 * 最新一条 assistant 里的工具摘要（供终止摘要）：`bash:completed, read:error`。
 * @param {unknown} messages
 */
export function lastToolSummary(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (const msg of list) {
    const role = messageRole(msg);
    if (role === "user" || role === "human") continue;
    /** @type {string[]} */
    const tools = [];
    for (const bag of messagePartBags(msg)) {
      for (const part of bag) {
        if (!isToolPart(part)) continue;
        tools.push(`${part.name || part.tool || "tool"}:${toolPartStatus(part)}`);
      }
    }
    if (tools.length) return tools.join(", ");
  }
  return "";
}

/**
 * OpenCode session.status 可能是字符串或 { type: "busy" }。
 * @param {unknown} session
 * @returns {string}
 */
export function sessionStatusText(session) {
  if (!session || typeof session !== "object") return "";
  const s = /** @type {Record<string, unknown>} */ (session);
  const info =
    s.info && typeof s.info === "object"
      ? /** @type {Record<string, unknown>} */ (s.info)
      : null;
  const raw = s.status ?? s.state ?? s.phase ?? s.type ?? info?.status;
  if (raw && typeof raw === "object") {
    const o = /** @type {Record<string, unknown>} */ (raw);
    return String(o.type || o.status || o.state || "").toLowerCase();
  }
  return String(raw || "").toLowerCase();
}

/**
 * @param {unknown} session
 * @returns {boolean|null} true=idle, false=busy, null=未知
 */
export function sessionLooksIdle(session) {
  const status = sessionStatusText(session);
  if (!status) return null;
  if (status.includes("idle") || status === "ready") return true;
  if (
    status.includes("busy") ||
    status.includes("running") ||
    status.includes("in_progress") ||
    status.includes("working")
  ) {
    return false;
  }
  return null;
}

/**
 * 本轮助手回复是否可以交给 UI（工具还在跑时必须继续等）。
 * @param {{ hasNewTurn: boolean, inFlight: boolean, idle: boolean|null, quietLongEnough: boolean }} opts
 */
export function assistantTurnReady(opts) {
  if (!opts?.hasNewTurn) return false;
  if (opts.inFlight) return false;
  if (opts.idle === false) return false;
  if (opts.idle === true) return true;
  return Boolean(opts.quietLongEnough);
}

/**
 * 已完成的最新 assistant（OC 1.18 无 session.status，用 time.completed）
 * 正文只取 type:text；finish=tool-calls 或工具未结束则 text 为空（不当终稿）。
 * @param {unknown} messages
 * @returns {{ text: string, completed: number, userCreated: number, finish: string, error: string }}
 */
export function latestCompletedAssistantTurn(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let userCreated = 0;
  /** @type {unknown} */
  let latestMsg = null;
  let completed = 0;
  for (const msg of list) {
    const role = messageRole(msg);
    if (role === "user") {
      userCreated = Math.max(userCreated, messageTime(msg));
      continue;
    }
    if (role && !isAssistantRole(role)) continue;
    const done = messageCompletedTime(msg);
    if (!done) continue;
    if (done >= completed) {
      completed = done;
      latestMsg = msg;
    }
  }
  const finish = latestMsg ? messageFinish(latestMsg) : "";
  const error = latestMsg ? messageErrorText(latestMsg) : "";
  const stillWorking =
    Boolean(latestMsg) && (isToolCallsFinish(finish) || messageHasOpenTool(latestMsg));
  const text = stillWorking ? "" : assistantReplyText(latestMsg);
  return { text, completed, userCreated, finish, error };
}

/**
 * @param {unknown} messages
 */
export function extractAssistantText(messages) {
  const list = Array.isArray(messages) ? messages : [];
  /** @type {string[]} */
  const chunks = [];
  for (const msg of list) {
    const role = messageRole(msg);
    if (role && !isAssistantRole(role)) continue;
    const t = messageBlob(msg);
    if (t) chunks.push(t);
  }
  return chunks.join("\n").trim();
}

/**
 * 最后一条 assistant 文本（多轮对话只展示本轮）
 * OC 1.18 GET /api/session/:id/message 是新→旧；必须按 time.created 取最新，不能取数组末项。
 * @param {unknown} messages
 */
export function extractLastAssistantText(messages) {
  const list = Array.isArray(messages) ? messages : [];
  /** @type {{ text: string, time: number, index: number }[]} */
  const found = [];
  for (let i = 0; i < list.length; i++) {
    const role = messageRole(list[i]);
    if (role && !isAssistantRole(role)) continue;
    const text = assistantReplyText(list[i]);
    if (!text) continue;
    found.push({ text, time: messageTime(list[i]), index: i });
  }
  if (!found.length) return "";
  const timed = found.filter((x) => x.time > 0);
  if (timed.length) {
    timed.sort((a, b) => a.time - b.time || a.index - b.index);
    return timed[timed.length - 1].text;
  }
  const headT = messageTime(list[0]);
  const tailT = messageTime(list[list.length - 1]);
  if (headT && tailT && headT > tailT) return found[0].text;
  return found[found.length - 1].text;
}

function looksLikeWelcomeHijack(text) {
  const t = String(text || "");
  // 融融也会提到 /bh-start-topic，不能单凭命令名当成融核口播丢掉
  return /融核智能助手/.test(t) || /基座待命/.test(t) || /我是融核/.test(t);
}

/**
 * OpenCode 运行时注入的 user 角色系统通知（读目录/文件时自动加载邻近 AGENTS.md 等），
 * 不是用户真的说了这句话，不能当聊天内容展示。
 * @param {string} text
 */
function looksLikeSystemUserNotice(text) {
  const t = String(text || "");
  return /已加载邻近/.test(t);
}

/**
 * 控制台对话列表：按时间从旧到新，user / rongrong
 * @param {unknown} messages
 * @returns {{ role: "user"|"rongrong", text: string }[]}
 */
export function sessionMessagesToChatLog(messages) {
  const list = Array.isArray(messages) ? messages : [];
  /** @type {{ role: "user"|"rongrong", text: string, time: number }[]} */
  const rows = [];
  for (const msg of list) {
    const roleRaw = messageRole(msg);
    if (!roleRaw) continue;
    const text = assistantReplyText(msg).trim();
    if (!text) continue;
    if (looksLikeWelcomeHijack(text)) continue;
    if (roleRaw === "user" && looksLikeSystemUserNotice(text)) continue;
    /** @type {"user"|"rongrong"|null} */
    let role = null;
    if (roleRaw === "user") role = "user";
    else if (isAssistantRole(roleRaw)) role = "rongrong";
    if (!role) continue;
    rows.push({ role, text, time: messageTime(msg) });
  }
  rows.sort((a, b) => a.time - b.time);
  // 相邻同文本 user 折叠：OpenCode 偶发把同一次提问写成两条 user 消息（实测相差 7ms）。
  // 只折叠紧挨着、10s 内、文本完全相同的重复；中间夹了融融回复的正常重复提问不受影响。
  const deduped = [];
  for (const row of rows) {
    const prev = deduped[deduped.length - 1];
    const isDup =
      prev &&
      prev.role === "user" &&
      row.role === "user" &&
      prev.text === row.text &&
      row.time - prev.time <= 10000;
    if (!isDup) deduped.push(row);
  }
  return deduped.map(({ role, text, time }) => ({ role, text, time }));
}

/**
 * 实时 Agent 回复行（执行详情弹窗用）：
 * - user：任务/完成确认等用户侧消息；
 * - agent：已完成正文；含工具的未完成回合也输出工具证据。
 * 按 time 升序；id 稳定，供客户端更新同一行。
 * @param {unknown} messages
 * @returns {Array<{ id: string, role: "user"|"agent", text: string, tools: string, time: number }>}
 */
export function agentReplyRows(messages) {
  const list = Array.isArray(messages) ? messages : [];
  /** @type {Array<{ id: string, role: "user"|"agent", text: string, tools: string, time: number }>} */
  const rows = [];
  for (const msg of list) {
    const role = messageRole(msg);
    const time = messageTime(msg);
    if (role === "user" || role === "human") {
      const t = assistantReplyText(msg) || messageBlob(msg);
      if (String(t || "").trim()) {
        rows.push({
          id: msg?.id || /** @type {any} */ (msg)?.info?.id || `u-${time}`,
          role: "user",
          text: String(t || ""),
          tools: "",
          time,
        });
      }
      continue;
    }
    if (!isAssistantRole(role)) continue;
    // 工具回合的关键证据写在 tool part 的 state.input/output，且常常尚未有
    // message.time.completed；仍需实时展示。展示不参与调度决策。
    /** @type {string[]} */
    const tools = [];
    const evidence = [];
    for (const bag of messagePartBags(msg)) {
      for (const part of bag) {
        if (!isToolPart(part)) continue;
        tools.push(`${part.name || part.tool || "tool"}:${toolPartStatus(part)}`);
        const detail = toolPartEvidence(part);
        if (detail) evidence.push(`${part.name || part.tool || "tool"}\n${detail}`);
      }
    }
    if (!messageCompletedTime(msg) && !tools.length) continue;
    const t = assistantReplyText(msg);
    if (String(t || "").trim() || tools.length) {
      rows.push({
        id: msg?.id || /** @type {any} */ (msg)?.info?.id || `a-${time}`,
        role: "agent",
        text: String(t || ""),
        tools: [tools.join(", "), ...evidence].filter(Boolean).join("\n"),
        time,
      });
    }
  }
  return rows.sort((a, b) => a.time - b.time);
}

/** SSE 增量按内容而非仅 ID 去重，运行中的工具可多次更新同一行。 */
export function agentReplyRowUpdates(messages, seen) {
  return agentReplyRows(messages).filter((row) => {
    const fingerprint = JSON.stringify(row);
    if (seen.get(row.id) === fingerprint) return false;
    seen.set(row.id, fingerprint);
    return true;
  });
}

/**
 * @param {unknown} messages
 */
export function extractVisibleText(messages) {
  const list = Array.isArray(messages) ? messages : [];
  /** @type {string[]} */
  const chunks = [];
  for (const msg of list) {
    const t = messageBlob(msg);
    if (t) chunks.push(`[${messageRole(msg) || "?"}] ${t}`);
  }
  return chunks.join("\n").trim();
}

/**
 * @param {unknown} messages
 */
export function summarizeMessagesForLog(messages) {
  const list = Array.isArray(messages) ? messages : [];
  return list.map((msg, i) => {
    const role = messageRole(msg) || "?";
    const len = messageBlob(msg).length;
    return `#${i} role=${role} chars=${len}`;
  });
}
