export class ChatTransportError extends Error {
  constructor(message, { status = 0, code = "", retryable = true } = {}) {
    super(message); this.name = "ChatTransportError"; this.status = status; this.code = code; this.retryable = retryable;
  }
}

export async function chatRequest(path = "", { method = "GET", body, signal } = {}) {
  const response = await fetch(`/api/v1/agent/chat${path}`, {
    method, cache: "no-store", signal: signal || AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ChatTransportError(data.message || (typeof data.error === "string" ? data.error : "") || `连接失败（${response.status}）`, { status: response.status, code: data.code, retryable: response.status >= 500 || [408, 429].includes(response.status) });
  return data;
}

/** One subscription only. Recovery uses GET with the same request ID, never a new prompt. */
export async function subscribeChat({ requestId, message, resume = false, signal, onEvent, fetchImpl = fetch, idleMs = 85000 }) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  let timer, reader;
  let timedOut = false;
  const touch = () => { clearTimeout(timer); timer = setTimeout(() => { timedOut = true; controller.abort(); }, idleMs); };
  touch();
  try {
    const response = await fetchImpl(`/api/v1/agent/chat/stream${resume ? `?requestId=${encodeURIComponent(requestId)}` : ""}`, {
      method: resume ? "GET" : "POST", signal: controller.signal, cache: "no-store",
      headers: { Accept: "text/event-stream", "Content-Type": "application/json" },
      body: resume ? undefined : JSON.stringify({ requestId, message }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new ChatTransportError(data.message || `对话连接失败（${response.status}）`, { status: response.status, code: data.code, retryable: response.status >= 500 || [408, 429].includes(response.status) });
    }
    if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) throw new ChatTransportError("服务未返回有效的对话流。", { retryable: false });
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new ChatTransportError("对话连接中断，正在重新连接。");
      touch(); // Heartbeats count as transport health, even during slow tools.
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > 2 * 1024 * 1024) throw new ChatTransportError("对话数据超过单次接收上限。", { retryable: false });
      let match;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        const block = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        let event = "message";
        const lines = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) lines.push(line.slice(5).replace(/^ /, ""));
        }
        if (!lines.length) continue;
        let data;
        try { data = JSON.parse(lines.join("\n")); } catch { throw new ChatTransportError("收到无法解析的对话事件。", { retryable: false }); }
        if (data.requestId && data.requestId !== requestId) continue;
        onEvent?.(event, data);
        if (event === "done" || event === "error") return { type: event, data };
      }
    }
  } catch (error) {
    if (timedOut) throw new ChatTransportError("连接暂时没有响应，正在恢复这次对话。");
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    await reader?.cancel().catch(() => {});
    controller.abort();
  }
}
