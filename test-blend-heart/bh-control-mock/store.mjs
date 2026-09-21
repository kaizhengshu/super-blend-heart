const defaultEndpoints = {
  push: "/yqbMcp/blendHeartsync",
  logs: "/yqbMcp/blendHeartLogPage",
  list: "/yqbMcp/noticeMessage/list",
  add: "/yqbMcp/noticeMessage/add",
  delete: "/yqbMcp/noticeMessage/delete",
};

export const MOCK_KEY = "bh-control-center-mock-v1";
const success = (data, message = "success") => new Response(JSON.stringify({ code: "000000", message, data }), { headers: { "Content-Type": "application/json" } });
const integer = (value, fallback, max) => Math.min(max, Math.max(1, Math.trunc(Number(value)) || fallback));
function dateText(time) {
  return new Date(time + 8 * 3600000).toISOString().slice(0, 19).replace("T", " ");
}
function initialState() {
  const now = Date.now();
  return {
    nextId: 9,
    records: Array.from({ length: 37 }, (_, i) => ({
      um: i % 2 ? "demo.beta" : "demo.alpha",
      createTime: dateText(now - i * 3600000),
      behavior: i === 2 ? "旧版推送内容：检查完成。" : JSON.stringify(i === 1 ? { action: "open_panel", page: "home" } : {
        kind: "blend-heart.daily-usage", day: dateText(now - Math.floor(i / 2) * 86400000).slice(0, 10),
        events: 12 + i, outputs: 5 + i, byStatus: { succeeded: 10 + i, failed: 2 },
        durationMs: 69000 + i * 1000, byPack: { superpowers: 7 + i, chat: 5 },
      }),
    })),
    messages: Array.from({ length: 8 }, (_, i) => ({
      id: 8 - i,
      title: ["控制中心联调公告", "请检查底座运行状态", "使用日报已收集", "定向联调通知"][i % 4],
      content: i % 2 ? "请检查任务调度与消息中心状态，确认后执行。" : "这是模拟通知，用于验证查询、新增和删除。",
      messageKind: i % 2 ? "executable-prompt" : "notification",
      type: i % 2 ? "engineering-task" : "system-maintenance",
      priority: i % 2 ? 2 : 1, level: i % 2 ? "warning" : "info",
      status: i > 5 ? "sent" : "pending", um: i % 3 === 2 ? "demo.alpha" : "",
      createTime: dateText(now - i * 3600000), deleted: false,
    })),
  };
}

// Fetch-shaped provider: only documented operations, no ACK, no fake pagination for notices.
export function createMockTransport(storage, paths = {}) {
  const endpoints = { ...defaultEndpoints, ...paths };
  function read() {
    const raw = storage.getItem(MOCK_KEY);
    if (raw) return JSON.parse(raw);
    const state = initialState();
    storage.setItem(MOCK_KEY, JSON.stringify(state));
    return state;
  }
  return async (url, options = {}) => {
    const parsed = new URL(url, "http://bh-mock.invalid");
    const input = options.method === "GET" ? Object.fromEntries(parsed.searchParams) : JSON.parse(options.body || "{}");
    const state = read();
    if (parsed.pathname === endpoints.push && options.method === "POST") {
      if (typeof input.behavior !== "string" || !input.um) return new Response(JSON.stringify({ code: "INVALID", message: "um 和 behavior 必填" }), { status: 400 });
      state.records.unshift({ um: String(input.um), behavior: input.behavior, createTime: dateText(Date.now()) });
      storage.setItem(MOCK_KEY, JSON.stringify(state));
      return success({ accepted: true });
    }
    if (parsed.pathname === endpoints.logs && options.method === "POST") {
      const page = integer(input.page, 1, Number.MAX_SAFE_INTEGER), limit = integer(input.limit, 10, 100);
      const records = state.records.filter((row) => (!input.um || row.um === input.um) && (!input.startTime || row.createTime >= input.startTime) && (!input.endTime || row.createTime <= input.endTime));
      return success({ total: records.length, pageNum: page, pageSize: limit, pages: Math.ceil(records.length / limit), records: records.slice((page - 1) * limit, page * limit) });
    }
    if (parsed.pathname === endpoints.list && options.method === "GET") {
      const status = ["pending", "sent", "ack"].includes(input.status) ? input.status : "pending";
      const limit = integer(input.limit, 200, 200);
      const rows = state.messages.filter((row) => !row.deleted && row.status === status && (!row.um || (input.um && row.um === input.um)))
        .sort((a, b) => b.createTime.localeCompare(a.createTime) || b.id - a.id);
      return success({ total: rows.length, limit, messages: rows.slice(0, limit).map(({ um, deleted, ...row }) => row) });
    }
    if (parsed.pathname === endpoints.add && options.method === "POST") {
      const executable = input.messageKind === "executable-prompt";
      const id = state.nextId++;
      state.messages.unshift({
        id, title: input.title?.trim() || (executable ? "自定义可执行提示" : "自定义通知"), content: input.content || "",
        messageKind: executable ? "executable-prompt" : "notification", type: input.type || "system-maintenance",
        priority: input.priority ?? (executable ? 2 : 1),
        level: ["info", "warning", "error"].includes(input.level) ? input.level : executable ? "warning" : "info",
        um: input.um?.trim() || "", status: "pending", createTime: dateText(Date.now()), deleted: false,
      });
      storage.setItem(MOCK_KEY, JSON.stringify(state));
      return success({ id });
    }
    if (parsed.pathname === endpoints.delete && options.method === "POST") {
      const row = state.messages.find((row) => String(row.id) === String(input.id) && !row.deleted);
      if (!row) return success({ deleted: false }, "消息不存在或已删除");
      row.deleted = true;
      storage.setItem(MOCK_KEY, JSON.stringify(state));
      return success({ deleted: true });
    }
    return new Response(JSON.stringify({ code: "NOT_FOUND", message: "模拟接口不存在" }), { status: 404 });
  };
}
