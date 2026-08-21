const BASE = "/api/v1";

function queryString(params = {}) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      q.set(key, String(value));
    }
  }
  const s = q.toString();
  return s ? "?" + s : "";
}

export async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error || res.statusText);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

// ─── 研发任务 ───
export function deleteTopics(taskIds) {
  return api("/pack/topics/batch-delete", {
    method: "POST",
    body: JSON.stringify({ taskIds }),
  });
}
export function getTopics(params = {}) {
  return api("/pack/topics" + queryString(params));
}

export function getTopic(taskId) {
  return api(`/pack/topics/${encodeURIComponent(taskId)}`);
}

export function getTopicEnrollment(taskId) {
  return api(`/pack/topics/${encodeURIComponent(taskId)}/enrollment`);
}

export function getTopicFiles(taskId) {
  return api(`/pack/topics/${encodeURIComponent(taskId)}/files`);
}

export function getTopicFileContent(taskId, filePath, root = "topic") {
  const q = new URLSearchParams({ path: filePath, root }).toString();
  return api(`/pack/topics/${encodeURIComponent(taskId)}/files/content?${q}`);
}

export function patchTopicProgress(id, data) {
  return api(`/pack/topics/${encodeURIComponent(id)}/progress`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

// ─── 定时任务 ───
export function getJobs(params = {}) {
  return api("/batch/jobs" + queryString(params));
}

export function getJob(id) {
  return api(`/batch/jobs/${encodeURIComponent(id)}`);
}

export function createJob(data) {
  return api("/batch/jobs", { method: "POST", body: JSON.stringify(data) });
}

export function patchJob(id, data) {
  return api(`/batch/jobs/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteJob(id) {
  return api(`/batch/jobs/${encodeURIComponent(id)}`, { method: "DELETE", body: "{}" });
}

export function triggerJobRun(id, topicIds = []) {
  return api(`/batch/jobs/${encodeURIComponent(id)}/run`, {
    method: "POST",
    body: JSON.stringify({ topicIds }),
  });
}

export function getRuns(params = {}) {
  const q = new URLSearchParams();
  if (params.jobId) q.set("jobId", params.jobId);
  if (params.topicId) q.set("topicId", params.topicId);
  const qs = q.toString();
  return api("/batch/runs" + (qs ? "?" + qs : ""));
}

export function clearRuns(only) {
  const q = only ? "?only=" + encodeURIComponent(only) : "";
  return api("/batch/runs" + q, { method: "DELETE", body: "{}" });
}
export function getRun(id) {
  return api(`/batch/runs/${encodeURIComponent(id)}`);
}

export function cancelRun(id) {
  return api(`/batch/runs/${encodeURIComponent(id)}/cancel`, { method: "POST", body: "{}" });
}

export function runLogStreamUrl(runId, offsetBytes = 0) {
  const base = `/api/v1/batch/runs/${encodeURIComponent(runId)}/log/stream`;
  return offsetBytes > 0 ? `${base}?offset=${offsetBytes}` : base;
}

export function agentMessagesStreamUrl(runId) {
  return `/api/v1/batch/runs/${encodeURIComponent(runId)}/agent-messages`;
}

export function getBatchTemplates() {
  return api("/batch/templates");
}

export function createCustomTemplate(data) {
  return api("/batch/templates/custom", { method: "POST", body: JSON.stringify(data) });
}

export function updateCustomTemplate(id, data) {
  return api(`/batch/templates/custom/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteCustomTemplate(id) {
  return api(`/batch/templates/custom/${encodeURIComponent(id)}`, { method: "DELETE", body: "{}" });
}

export function getBatchPacks() {
  return api("/batch/packs");
}

export function triggerBatchRun(body) {
  return api("/batch/run", { method: "POST", body: JSON.stringify(body) });
}

// ─── 设置 ───
export function getPackLoadConfig() {
  return api("/config/pack-load");
}

export function patchPackLoadConfig(data) {
  return api("/config/pack-load", { method: "PATCH", body: JSON.stringify(data) });
}

export function getConfigPacks() {
  return api("/config/packs");
}

export function getConfigPack(id) {
  return api(`/config/packs/${encodeURIComponent(id)}`);
}

export function getConfigPackFile(id, filePath) {
  const q = new URLSearchParams({ path: filePath }).toString();
  return api(`/config/packs/${encodeURIComponent(id)}/files/content?${q}`);
}

export function getConfigPackDocIndex(id, scope = "effective") {
  return api(`/config/packs/${encodeURIComponent(id)}/doc-index` + queryString({ scope }));
}

export function getConfigPackDocPreview(id, filePath) {
  const q = new URLSearchParams({ path: filePath }).toString();
  return api(`/config/packs/${encodeURIComponent(id)}/doc-index/preview?${q}`);
}

export function getConfigPackCapability(id, capId) {
  return api(
    `/config/packs/${encodeURIComponent(id)}/capabilities/${encodeURIComponent(capId)}`,
  );
}

export function patchConfigPackCapability(packId, capId, data) {
  return api(
    `/config/packs/${encodeURIComponent(packId)}/capabilities/${encodeURIComponent(capId)}`,
    { method: "PATCH", body: JSON.stringify(data) },
  );
}

export function getSkillsCatalog() {
  return api("/config/skills");
}

export function getPlatformConfig() {
  return api("/config/platform");
}

export function getSystemsConfig() {
  return api("/config/systems");
}

export function getConfigDoctor() {
  return api("/config/doctor");
}

export function getCompanionConfig() {
  return api("/agent/companion/config");
}

export function patchCompanionConfig(data) {
  return api("/agent/companion/config", { method: "PATCH", body: JSON.stringify(data) });
}

export function getCompletionAsk() {
  return api("/batch/completion-ask");
}

export function patchCompletionAsk(data) {
  return api("/batch/completion-ask", { method: "PATCH", body: JSON.stringify(data) });
}

export function chatWithRongrong(message) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 150000);
  return api("/agent/chat", {
    method: "POST",
    body: JSON.stringify({ message }),
    signal: ac.signal,
  }).finally(() => clearTimeout(timer));
}

export function getRongrongChat() {
  return api("/agent/chat");
}

export function clearRongrongChat() {
  return api("/agent/chat", { method: "DELETE", body: "{}" });
}

export function getAgentReport(runId) {
  return api(`/agent/reports/${encodeURIComponent(runId)}`);
}

// ─── 通用 ───
export function getHealth() {
  return api("/health");
}

export function restartBatchOpencode() {
  return api("/batch/opencode/restart", { method: "POST", body: "{}" });
}

export function stopBatchOpencode() {
  return api("/batch/opencode/stop", { method: "POST", body: "{}" });
}

export function disableBatchStub() {
  return api("/batch/stub/off", { method: "POST", body: "{}" });
}

export function getSystemInfo() {
  return api("/system/info");
}

export function getSystemDoctor() {
  return api("/system/doctor");
}
