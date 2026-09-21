/**
 * 将 blend-heart 题名同步为 OpenCode session 标题。
 * 显示增强不得阻断开题，因此所有失败均收敛为 { ok:false }。
 */

function baseUrl(client, serverUrl) {
  return String(
    serverUrl || client?._client?.getConfig?.()?.baseUrl || "http://127.0.0.1:4096",
  ).replace(/\/$/, "");
}

export async function renameSessionToTopic(client, opts = {}) {
  const sessionID = String(opts.sessionID || "").trim();
  const title = String(opts.title || "").trim();
  const directory = String(opts.directory || "").trim();
  if (!sessionID || !title) {
    return { ok: false, method: "invalid", error: "sessionID/title required" };
  }

  if (typeof client?.session?.update === "function") {
    try {
      const result = await client.session.update({
        path: { id: sessionID },
        body: { title },
        ...(directory ? { query: { directory } } : {}),
      });
      if (!result?.error) return { ok: true, method: "sdk" };
    } catch {
      // HTTP compatibility fallback below.
    }
  }

  const query = directory ? `?directory=${encodeURIComponent(directory)}` : "";
  const base = baseUrl(client, opts.serverUrl);
  let lastError = "OpenCode session update unavailable";
  for (const route of ["/session", "/api/session"]) {
    try {
      const response = await fetch(`${base}${route}/${encodeURIComponent(sessionID)}${query}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title }),
        signal: AbortSignal.timeout(1200),
      });
      if (response.ok) return { ok: true, method: `http:${route}` };
      lastError = `${route} HTTP ${response.status}`;
    } catch (error) {
      lastError = String(error?.message || error);
    }
  }
  return { ok: false, method: "http", error: lastError };
}
