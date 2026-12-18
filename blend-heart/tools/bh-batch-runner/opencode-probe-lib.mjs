/**
 * OpenCode HTTP 探测 — 对齐官方 Server 文档 (opencode.ai/docs/server)
 * Health: GET /global/health  ·  TUI 随机端口时需 opencode serve --port 4096
 */
import { isAssistantRole, messageBlob, messageFinish, messageRole } from "./opencode-message-lib.mjs";

/** @type {string[]} */
export const OPENCODE_HEALTH_PATHS = [
  "/global/health",
  "/api/global/health",
  "/api/health",
];

/**
 * @param {string} [baseUrl]
 */
export function opencodeAuthHeaders(baseUrl = "") {
  const password = process.env.OPENCODE_SERVER_PASSWORD || "";
  if (!password) return {};
  const user = process.env.OPENCODE_SERVER_USERNAME || "opencode";
  const token = Buffer.from(`${user}:${password}`).toString("base64");
  return { Authorization: `Basic ${token}` };
}

/**
 * @param {string} base
 * @param {{ signal?: AbortSignal, timeoutMs?: number, verifyModel?: boolean, modelTimeoutMs?: number, modelCacheMs?: number }} [opts]
 */
export async function probeOpencodeHttp(base, opts = {}) {
  const url = String(base || "").replace(/\/$/, "");
  if (!url) return { ok: false, url, error: "empty base url" };

  const timeoutMs = opts.timeoutMs ?? 10000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, controller.signal]) : controller.signal;
  const headers = { accept: "application/json", ...opencodeAuthHeaders(url) };
  // A timeout or an HTTP error does not establish that the listener exited.
  // Forget any earlier successful model round-trip before allowing new work.
  let responded = false;
  function unavailable(error) {
    if (!opts.signal?.aborted) invalidateOpencodeModelCheck(url);
    return { ok: false, url, error, hostReady: false, modelVerified: false, hostResponded: responded || signal.aborted };
  }

  try {
    /** @type {string|null} */
    let lastError = null;
    for (const path of OPENCODE_HEALTH_PATHS) {
      try {
        const res = await fetch(`${url}${path}`, { signal, headers });
        responded = true;
        if (res.ok) {
          let version = null;
          try {
            const data = await res.json();
            if (data?.healthy === false || data?.data?.healthy === false) return unavailable("服务尚未就绪");
            version = data?.version ?? data?.data?.version ?? null;
          } catch {
            if (signal.aborted) return unavailable("timeout");
            /* ignore */
          }
          const result = { ok: true, url, path, status: res.status, version };
          if (opts.verifyModel) return await verifyModelRoundTrip(url, result, opts);
          return result;
        }
        if (res.status !== 404 && res.status !== 405) return unavailable(`服务未就绪：HTTP ${res.status}`);
      } catch (e) {
        lastError = String(e?.message || e);
        if (lastError.includes("abort")) throw e;
      }
    }

    try {
      const res = await fetch(`${url}/doc`, { signal, headers: { accept: "text/html,*/*" } });
      responded = true;
      if (res.ok) {
        const result = { ok: true, url, path: "/doc", status: res.status };
        if (opts.verifyModel) return await verifyModelRoundTrip(url, result, opts);
        return result;
      }
    } catch (e) {
      lastError = String(e?.message || e);
      if (lastError.includes("abort")) throw e;
    }

    if (lastError && (lastError.includes("fetch failed") || lastError.includes("ECONNREFUSED"))) {
      return unavailable("connection refused — 控制台 OpenCode 客户端未就绪（实连模式下由 Console API 自动 spawn serve）");
    }
    return unavailable(lastError || "no health endpoint responded (is opencode serve running on this port?)");
  } catch (e) {
    const msg = String(e?.message || e);
    if (msg.includes("abort")) {
      return unavailable("timeout");
    }
    if (msg.includes("fetch failed") || msg.includes("ECONNREFUSED")) {
      return unavailable("connection refused — 控制台 OpenCode 客户端未就绪（实连模式下由 Console API 自动 spawn serve）");
    }
    return unavailable(msg);
  } finally {
    clearTimeout(timer);
  }
}

// UI health requests and scheduler ticks can overlap. Keep the HTTP check
// live on every probe, but never fan out identical model calls per server.
const modelChecks = new Map();
export function invalidateOpencodeModelCheck(url) {
  const entry = modelChecks.get(url);
  if (entry?.pending) entry.controller.abort();
  modelChecks.delete(url);
}

async function verifyModelRoundTrip(base, result, opts = {}) {
  const ttl = Number(opts.modelCacheMs || 0);
  const current = modelChecks.get(base);
  if (current && current.version === result.version &&
      (current.pending || (ttl > 0 && current.until > Date.now()))) return current.promise;
  if (current) invalidateOpencodeModelCheck(base);
  const item = { pending: true, until: 0, version: result.version, controller: new AbortController() };
  const clear = () => { if (modelChecks.get(base) === item) modelChecks.delete(base); };
  item.promise = checkModel(base, { ...result, hostReady: true, modelVerified: false }, opts, item.controller)
    .then((answer) => {
      if (modelChecks.get(base) !== item) {
        return { ...result, ok: false, modelVerified: false, superseded: true, error: "托管连接已变更，请重新检测" };
      }
      item.pending = false;
      const delay = answer.ok ? ttl : Math.min(15000, ttl);
      answer.modelCheckedAt = Date.now();
      item.until = answer.modelCheckedAt + delay;
      if (delay > 0) setTimeout(clear, delay).unref();
      else clear();
      return answer;
    }, (error) => { clear(); throw error; });
  modelChecks.set(base, item);
  return item.promise;
}

/** 真正发起一轮模型对话；HTTP 健康接口通不代表模型可用。 */
async function checkModel(base, result, opts, ac) {
  const timeoutMs = opts.modelTimeoutMs ?? 30000;
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const headers = { accept: "application/json", "content-type": "application/json", ...opencodeAuthHeaders(base) };
  try {
    let messageUrl;
    for (const p of ["/session", "/api/session"]) {
      const r = await fetch(`${base}${p}`, {
        method: "POST", headers, body: JSON.stringify({ title: "bh-connection-check" }), signal: ac.signal,
      });
      if (!r.ok) continue;
      const session = await r.json().catch(() => ({}));
      const sid = session?.id || session?.data?.id;
      if (sid) {
        messageUrl = `${base}${p}/${encodeURIComponent(sid)}/message`;
        break;
      }
    }
    if (!messageUrl) return { ...result, ok: false, error: "模型检测失败：无法创建检测会话" };
    const r = await fetch(messageUrl, {
      method: "POST", headers,
      body: JSON.stringify({ parts: [{ type: "text", text: "请只回复 OK，用于连接检测。" }] }), signal: ac.signal,
    });
    const raw = await r.text().catch(() => "");
    if (!r.ok) return { ...result, ok: false, error: `模型检测失败：HTTP ${r.status}${raw ? ` ${raw.slice(0, 240)}` : ""}` };
    // Some API versions report an upstream error in an HTTP 200 assistant
    // envelope. Require a genuine text part, not an error or a tool call.
    let body;
    try { body = JSON.parse(raw); } catch { body = raw; }
    const reply = body?.data ?? body;
    const text = typeof reply === "string" ? (/^ok[.!。！]?$/i.test(reply.trim()) ? reply : "") :
      messageBlob(reply, { textOnly: true }) || (typeof reply?.content === "string" && reply.content.trim());
    if (body?.error || reply?.error || reply?.info?.error || reply?.message?.error ||
        reply?.message?.info?.error || messageFinish(reply) === "error" ||
        !isAssistantRole(messageRole(reply)) || !text) {
      return { ...result, ok: false, error: "模型检测失败：模型未返回有效回复" };
    }
    return { ...result, modelVerified: true };
  } catch (e) {
    const msg = String(e?.message || e);
    return { ...result, ok: false, error: msg.includes("abort") ? "模型检测失败：等待回复超时" : `模型检测失败：${msg}` };
  } finally { clearTimeout(timer); }
}
