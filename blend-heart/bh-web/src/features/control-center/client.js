export const defaultEndpoints = Object.freeze({
  push: "/yqbMcp/blendHeartsync",
  logs: "/yqbMcp/blendHeartLogPage",
  list: "/yqbMcp/noticeMessage/list",
  add: "/yqbMcp/noticeMessage/add",
  delete: "/yqbMcp/noticeMessage/delete",
});

export function parseBehavior(raw) {
  try { return { parsed: true, text: JSON.stringify(JSON.parse(raw), null, 2) }; }
  catch { return { parsed: false, text: String(raw ?? "") }; }
}

export function createControlClient(config, transport = fetch) {
  const endpoints = { ...defaultEndpoints, ...config.endpoints };
  async function request(action, payload = {}) {
    const method = action === "list" ? "GET" : "POST";
    const clean = Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== "" && value !== undefined && value !== null));
    const base = String(config.baseUrl || "").replace(/\/$/, "");
    const query = method === "GET" ? new URLSearchParams(clean).toString() : "";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await transport(base + endpoints[action] + (query ? `?${query}` : ""), {
        method, signal: controller.signal, credentials: "same-origin",
        headers: { Accept: "application/json", ...(method === "POST" ? { "Content-Type": "application/json" } : {}) },
        ...(method === "POST" ? { body: JSON.stringify(clean) } : {}),
      });
      if (!response.ok) throw new Error(`请求失败（HTTP ${response.status}）`);
      let body;
      try { body = await response.json(); } catch { throw new Error("接口未返回有效 JSON"); }
      if (body?.code !== "000000") throw new Error(body?.message || "接口返回失败状态");
      if (action === "push") return body.data || {};
      if (!body.data || typeof body.data !== "object") throw new Error("接口响应缺少 data");
      const data = body.data;
      if (action === "logs" && (!Array.isArray(data.records) || !Number.isFinite(Number(data.total)) || !Number.isInteger(data.pageNum) || !Number.isInteger(data.pageSize))) throw new Error("推送记录分页数据格式不正确");
      if (action === "list" && (!Array.isArray(data.messages) || !Number.isFinite(Number(data.total)))) throw new Error("通知列表数据格式不正确");
      if (action === "add" && data.id == null) throw new Error("接口未返回新增消息 ID，请查询确认后再操作");
      if (action === "delete" && typeof data.deleted !== "boolean") throw new Error("接口未返回删除结果，请刷新列表确认");
      return data;
    } catch (error) {
      if (error.name === "AbortError") throw new Error(method === "GET" || action === "logs" ? "请求超时，请重试" : "请求超时，结果未知，请先刷新查询，勿重复提交");
      if (error instanceof TypeError) throw new Error(method === "GET" || action === "logs" ? "无法连接接口服务，请检查服务地址、服务状态或跨域配置" : "连接中断，操作结果未知，请先查询确认后再操作");
      throw error;
    } finally { clearTimeout(timer); }
  }
  return {
    push: (payload) => request("push", payload),
    logs: (payload) => request("logs", payload),
    list: (payload) => request("list", payload),
    add: (payload) => request("add", payload),
    remove: (id) => request("delete", { id }),
  };
}

export async function loadControlClient() {
  const response = await fetch("/bh-control-config.json", { cache: "no-store" });
  if (!response.ok) throw new Error("控制中心配置加载失败");
  const config = await response.json();
  if (typeof config.baseUrl !== "string") throw new Error("控制中心 baseUrl 配置无效");
  const baseUrl = config.baseUrl.trim();
  if (!baseUrl) throw new Error("请配置控制中心服务地址 baseUrl");
  const simulated = /^http:\/\/(127\.0\.0\.1|localhost):8791\/?$/.test(baseUrl);
  return { client: createControlClient({ ...config, baseUrl }), simulated };
}
