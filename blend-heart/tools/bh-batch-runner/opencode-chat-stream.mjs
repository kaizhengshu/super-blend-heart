import { randomBytes } from "node:crypto";
import { opencodeAuthHeaders } from "./opencode-probe-lib.mjs";

/** Decode SSE across arbitrary UTF-8/chunk/CRLF boundaries. */
export async function* readEventStream(body) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let boundary;
    while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
      const block = buffer.slice(0, boundary.index);
      buffer = buffer.slice(boundary.index + boundary[0].length);
      const data = block.split(/\r?\n/).filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, "")).join("\n");
      if (data) yield JSON.parse(data);
    }
    if (buffer.length > 4 * 1024 * 1024) throw new Error("OpenCode 事件过大，连接已停止。");
  }
}

/** One prompt owns one subscription. Never wait for idle before reading text. */
export async function streamOpencodeChat({ base, sessionId, text, signal, onEvent,
  idleTimeoutMs = 60000, maxDurationMs = 300000 }) {
  const userId = `msg_${Date.now().toString(16)}${randomBytes(12).toString("hex")}`;
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const headers = { ...opencodeAuthHeaders(base), "Content-Type": "application/json" };
  const url = base.replace(/\/$/, "");
  let inactivity;
  const touch = () => {
    clearTimeout(inactivity);
    inactivity = setTimeout(() => controller.abort(new Error("60 秒未收到回复进展，请重试。")), idleTimeoutMs);
  };
  const deadline = setTimeout(() => controller.abort(new Error("本轮回复超过最长等待时间，请重试。")), maxDurationMs);
  touch();
  let posted = false;
  let completed = false;
  let pump;
  const messages = new Map();
  const parts = new Map();
  let reply = "";
  const publish = () => {
    const next = [...parts.values()].filter((part) => part.type === "text" && !part.synthetic && !part.ignored && messages.has(part.messageID))
      .map((part) => part.text || "").join("\n\n");
    if (next === reply) return;
    reply = next;
    touch();
    onEvent("delta", { text: reply });
  };
  try {
    controller.signal.throwIfAborted();
    const response = await fetch(`${url}/event`, {
      headers: { ...headers, Accept: "text/event-stream" }, signal: controller.signal,
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/event-stream")) {
      throw new Error(`OpenCode 事件流不可用（${response.status}）。`);
    }
    onEvent("ready", { sessionId });
    pump = (async () => {
      for await (const raw of readEventStream(response.body)) {
        const event = raw.payload || raw;
        const p = event.properties || {};
        const sid = p.sessionID || p.info?.sessionID || p.part?.sessionID;
        if (sid !== sessionId) continue;
        if (event.type === "message.updated") {
          const info = p.info;
          if (info?.role !== "assistant" || info.parentID !== userId) continue;
          messages.set(info.id, info);
          touch();
          publish();
          if (info.error) throw new Error(info.error.data?.message || info.error.message || "模型生成失败。");
          if (info.time?.completed && info.finish && info.finish !== "tool-calls" && info.finish !== "unknown") {
            completed = true;
            return;
          }
        } else if (event.type === "message.part.updated") {
          const part = p.part;
          if (!part?.id || !part.messageID) continue;
          parts.set(part.id, { ...part });
          publish();
        } else if (event.type === "message.part.delta" && p.field === "text") {
          const part = parts.get(p.partID);
          if (part) { part.text = (part.text || "") + String(p.delta || ""); publish(); }
        } else if (event.type === "message.part.removed") {
          parts.delete(p.partID);
          publish();
        } else if (event.type === "session.error" && posted) {
          throw new Error(p.error?.data?.message || p.error?.message || "OpenCode 会话生成失败。");
        } else if ((event.type === "session.idle" || (event.type === "session.status" && p.status?.type === "idle")) && messages.size) {
          completed = true;
          return;
        }
      }
      throw new Error("生成连接已断开，已保留收到的内容。请重试。");
    })();
    // Observe rejection immediately while prompt acceptance is in flight.
    pump.catch(() => {});
    controller.signal.throwIfAborted();
    posted = true;
    const accepted = await fetch(`${url}/session/${encodeURIComponent(sessionId)}/prompt_async`, {
      method: "POST", headers, signal: controller.signal,
      body: JSON.stringify({ messageID: userId, agent: "bh-rongrong", parts: [{ type: "text", text }] }),
    });
    if (!accepted.ok) throw new Error(`OpenCode 未受理消息（${accepted.status}）。`);
    await accepted.body?.cancel();
    await pump;
    if (!reply.trim()) throw new Error("本轮没有返回可显示的正文，请重试。");
    return { reply, sessionId, status: "done" };
  } catch (error) {
    throw controller.signal.aborted ? controller.signal.reason : error;
  } finally {
    clearTimeout(inactivity);
    clearTimeout(deadline);
    signal?.removeEventListener("abort", abort);
    controller.abort();
    await pump?.catch(() => {});
    if (posted && !completed) {
      const stopped = await fetch(`${url}/session/${encodeURIComponent(sessionId)}/abort`, {
        method: "POST", headers, signal: AbortSignal.timeout(8000),
      }).catch(() => null);
      await stopped?.body?.cancel();
    }
  }
}
