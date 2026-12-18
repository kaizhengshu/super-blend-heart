const BASE = "/api/v1/agent/personal";

async function request(path = "", method = "GET", body) {
  if (method === "DELETE" && body === undefined) body = {};
  const response = await fetch(BASE + path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || (typeof data.error === "string" ? data.error : "") || `请求失败（${response.status}）`);
  return data;
}

export const personalApi = {
  get: () => request(),
  profile: (data) => request("/profile", "PATCH", data),
  settings: (data) => request("/settings", "PATCH", data),
  saveMemory: (data, id) => request(`/memories${id ? `/${encodeURIComponent(id)}` : ""}`, id ? "PATCH" : "POST", data),
  deleteMemory: (id) => request(`/memories/${encodeURIComponent(id)}`, "DELETE"),
  saveCommitment: (data, id) => request(`/commitments${id ? `/${encodeURIComponent(id)}` : ""}`, id ? "PATCH" : "POST", data),
  deleteCommitment: (id) => request(`/commitments/${encodeURIComponent(id)}`, "DELETE"),
  read: (id) => request(`/inbox/${encodeURIComponent(id)}/read`, "POST", {}),
  deleteMessage: (id) => request(`/inbox/${encodeURIComponent(id)}`, "DELETE"),
  tick: () => request("/tick", "POST", {}),
  export: () => request("/export"),
  erase: () => request("/data", "DELETE", { confirm: "DELETE" }),
};
