/**
 * OpenCode HTTP 探测 — 对齐官方 Server 文档 (opencode.ai/docs/server)
 * Health: GET /global/health  ·  TUI 随机端口时需 opencode serve --port 4096
 */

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
 * @param {{ signal?: AbortSignal, timeoutMs?: number }} [opts]
 */
export async function probeOpencodeHttp(base, opts = {}) {
  const url = String(base || "").replace(/\/$/, "");
  if (!url) return { ok: false, url, error: "empty base url" };

  const timeoutMs = opts.timeoutMs ?? 10000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = opts.signal || controller.signal;
  const headers = { accept: "application/json", ...opencodeAuthHeaders(url) };

  try {
    /** @type {string|null} */
    let lastError = null;
    for (const path of OPENCODE_HEALTH_PATHS) {
      try {
        const res = await fetch(`${url}${path}`, { signal, headers });
        if (res.ok) {
          let version = null;
          try {
            const data = await res.json();
            version = data?.version ?? data?.data?.version ?? null;
          } catch {
            /* ignore */
          }
          return { ok: true, url, path, status: res.status, version };
        }
      } catch (e) {
        lastError = String(e?.message || e);
        if (lastError.includes("abort")) throw e;
      }
    }

    try {
      const res = await fetch(`${url}/doc`, { signal, headers: { accept: "text/html,*/*" } });
      if (res.ok) return { ok: true, url, path: "/doc", status: res.status };
    } catch (e) {
      lastError = String(e?.message || e);
      if (lastError.includes("abort")) throw e;
    }

    if (lastError && (lastError.includes("fetch failed") || lastError.includes("ECONNREFUSED"))) {
      return {
        ok: false,
        url,
        error:
          "connection refused — 控制台 OpenCode 客户端未就绪（实连模式下由 Console API 自动 spawn serve）",
      };
    }
    return {
      ok: false,
      url,
      error: lastError || "no health endpoint responded (is opencode serve running on this port?)",
    };
  } catch (e) {
    const msg = String(e?.message || e);
    if (msg.includes("abort")) {
      return { ok: false, url, error: "timeout" };
    }
    if (msg.includes("fetch failed") || msg.includes("ECONNREFUSED")) {
      return {
        ok: false,
        url,
        error: "connection refused — 控制台 OpenCode 客户端未就绪（实连模式下由 Console API 自动 spawn serve）",
      };
    }
    return { ok: false, url, error: msg };
  } finally {
    clearTimeout(timer);
  }
}
