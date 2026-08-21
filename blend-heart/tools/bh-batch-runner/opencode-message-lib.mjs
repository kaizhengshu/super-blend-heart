/**
 * OpenCode 1.18+ 消息解析 — 对齐 bh-session-welcome messageBlob / messageRole
 */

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
        bits.push(
          `${p.name || p.tool || "tool"}:${toolPartStatus(part)}:${p.id || p.callID || ""}`,
        );
      }
    }
  }
  return bits.join("|");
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
 * @param {unknown} messages
 */
export function hasInFlightAssistant(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (const msg of list) {
    const role = messageRole(msg);
    if (role === "user" || role === "human") continue;
    if (role && !isAssistantRole(role)) continue;
    if (!messageCompletedTime(msg)) return true;
    if (messageHasOpenTool(msg)) return true;
  }
  return false;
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
  const raw = s.status ?? s.state ?? s.phase ?? info?.status;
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
    /** @type {"user"|"rongrong"|null} */
    let role = null;
    if (roleRaw === "user") role = "user";
    else if (isAssistantRole(roleRaw)) role = "rongrong";
    if (!role) continue;
    rows.push({ role, text, time: messageTime(msg) });
  }
  rows.sort((a, b) => a.time - b.time);
  return rows.map(({ role, text, time }) => ({ role, text, time }));
}

/**
 * 实时 Agent 回复行（执行详情弹窗用）：
 * - user：任务/完成确认等用户侧消息；
 * - agent：已完成 assistant 消息的正文 + 工具摘要（未完成/进行中的回复不输出，避免半截文本）。
 * 按 time 升序；id 稳定，供客户端去重。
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
          id: msg?.id || `u-${time}`,
          role: "user",
          text: String(t || ""),
          tools: "",
          time,
        });
      }
      continue;
    }
    if (!isAssistantRole(role)) continue;
    if (!messageCompletedTime(msg)) continue;
    /** @type {string[]} */
    const tools = [];
    for (const bag of messagePartBags(msg)) {
      for (const part of bag) {
        if (!isToolPart(part)) continue;
        tools.push(`${part.name || part.tool || "tool"}:${toolPartStatus(part)}`);
      }
    }
    const t = assistantReplyText(msg);
    if (String(t || "").trim() || tools.length) {
      rows.push({
        id: msg?.id || `a-${time}`,
        role: "agent",
        text: String(t || ""),
        tools: tools.join(", "),
        time,
      });
    }
  }
  return rows.sort((a, b) => a.time - b.time);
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
