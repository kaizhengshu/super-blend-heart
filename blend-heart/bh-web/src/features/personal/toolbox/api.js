const BASE = "/api/v1/agent/personal/toolbox";

async function request(url, method = "GET") {
  const response = await fetch(url, {
    method,
    ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: "{}" } : {}),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "宝箱暂时没有打开，请稍后再试。");
  return data;
}

export const toolboxApi = {
  async list() {
    const data = await request(BASE);
    if (!Array.isArray(data.tools)) throw new Error("工具清单暂时不可用，请重试。");
    return data.tools;
  },
  async run(id) {
    const data = await request(`${BASE}/${encodeURIComponent(id)}`, "POST");
    if (data.toolId !== id || typeof data.body !== "string") throw new Error("这次没有拿到完整结果，请重试。");
    return data;
  },
};
