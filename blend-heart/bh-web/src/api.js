const BASE = "/api/v1";

export function getTokenMeterOverview(params = {}) {
  return api("/token-meter/overview" + queryString(params));
}
export function getTokenMeterProviderQuota() {
  return api("/token-meter/provider-quota");
}
export function getTokenMeterBudget() {
  return api("/token-meter/budget");
}
export function validateTokenMeterBudget(payload) {
  return api("/token-meter/budget/validate", { method: "POST", body: JSON.stringify(payload) });
}
export function saveTokenMeterBudget(payload) {
  return api("/token-meter/budget", { method: "PUT", body: JSON.stringify(payload) });
}
export function getTokenMeterEvents(params = {}) {
  return api("/token-meter/events" + queryString(params));
}
export function getTokenMeterBreakdown(params = {}) {
  return api("/token-meter/breakdown" + queryString(params));
}
export function getTokenMeterTimeseries(params = {}) {
  return api("/token-meter/timeseries" + queryString(params));
}
export function getTokenMeterTasks(params = {}) {
  return api("/token-meter/tasks" + queryString(params));
}
export function getTokenMeterAlerts() {
  return api("/token-meter/alerts");
}
export function cleanupTokenMeterEvents(beforeDay) {
  return api("/token-meter/events" + queryString({ beforeDay }), { method: "DELETE" });
}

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
    const detailText = Array.isArray(body.details)
      ? body.details.map((d) => d.message || d.code || "").filter(Boolean).join("；")
      : "";
    // 500 兜底形如 { error: "internal", message: 真实异常 }：优先展示真实 message，
    // 避免界面把笼统的 "internal" 当成聊天内容/错误提示。
    const err = new Error(detailText || body.message || body.error || res.statusText);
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

// ─── 底座更新冲突（IDEA 式合并） ───
export function getBaseUpdateConflicts() {
  return api("/base-update/conflicts");
}
export function getBaseUpdateConflictContent(rel) {
  return api("/base-update/conflicts/content" + queryString({ path: rel }));
}
export function resolveBaseUpdateConflict(rel, payload) {
  return api("/base-update/conflicts/resolve", {
    method: "POST",
    body: JSON.stringify({ path: rel, ...payload }),
  });
}
export function resolveAllBaseUpdateConflicts(mode) {
  return api("/base-update/conflicts/resolve-all", {
    method: "POST",
    body: JSON.stringify({ mode }),
  });
}
export function resolveBaseUpdateDeletions(payload) {
  return api("/base-update/deletions/resolve", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
export function getBaseUpdateFileContent(rel) {
  return api("/base-update/file-content" + queryString({ path: rel }));
}
export function revealBaseUpdateFile(rel) {
  return api("/base-update/reveal-file", {
    method: "POST",
    body: JSON.stringify({ path: rel }),
  });
}
export function getBaseUpdateStatus() {
  return api("/base-update/status");
}
export function getBaseUpdatePackages() {
  return api("/base-update/packages");
}
export function generateBaseUpdatePackage(kind = "upgrade", includeTemplateJobs = false) {
  return api("/base-update/generate" + queryString({ kind, includeTemplateJobs: includeTemplateJobs ? "true" : undefined }), { method: "POST" });
}
export async function uploadBaseUpdatePackage(file, includeTemplateJobs = false) {
  const buf = await file.arrayBuffer();
  const suffix = includeTemplateJobs ? "?includeTemplateJobs=true" : "";
  const res = await fetch(BASE + "/base-update/package" + suffix, { method: "POST", body: buf });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error || res.statusText);
    err.status = res.status;
    throw err;
  }
  return body;
}
export function baseUpdateDownloadUrl(version, kind = "upgrade") {
  return BASE + "/base-update/download?version=" + encodeURIComponent(version) + "&kind=" + encodeURIComponent(kind);
}
export function openBaseUpdateFolder(kind = "upgrade", version = "") {
  return api("/base-update/open-folder", {
    method: "POST",
    body: JSON.stringify({ kind, version }),
  });
}
export function getBaseUpdateReleaseNotes(version) {
  return api("/base-update/release-notes" + queryString({ version }));
}
export function saveBaseUpdateReleaseNotes(version, content) {
  return api("/base-update/release-notes", {
    method: "PUT",
    body: JSON.stringify({ version, content }),
  });
}
export function getBaseUpdateVersion() {
  return api("/base-update/version");
}
export function saveBaseUpdateVersion(version) {
  return api("/base-update/version", {
    method: "PUT",
    body: JSON.stringify({ version }),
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

export function saveTopicFileContent(taskId, filePath, content, root = "topic", expectedModifiedAt = null) {
  return api(`/pack/topics/${encodeURIComponent(taskId)}/files/content`, {
    method: "PUT",
    body: JSON.stringify({
      path: filePath,
      root,
      content: content == null ? "" : String(content),
      ...(expectedModifiedAt == null ? {} : { expectedModifiedAt }),
    }),
  });
}

export function openTopicFileFolder(taskId, filePath, root = "topic") {
  return api(`/pack/topics/${encodeURIComponent(taskId)}/files/open-folder`, {
    method: "POST",
    body: JSON.stringify({ path: filePath, root }),
  });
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

export function deleteJob(id, data = {}) {
  return api(`/batch/jobs/${encodeURIComponent(id)}`, { method: "DELETE", body: JSON.stringify(data || {}) });
}

export function deleteJobs(ids, data = {}) {
  return api("/batch/jobs/batch-delete", {
    method: "POST",
    body: JSON.stringify({ jobIds: ids, ...(data || {}) }),
  });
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
  if (params.summaryOnly !== undefined) q.set("summaryOnly", String(params.summaryOnly));
  for (const key of ["from", "until", "status", "type", "q", "view"]) if (params[key]) q.set(key, String(params[key]));
  if (params.all) q.set("all", "true");
  const qs = q.toString();
  return api("/batch/runs" + (qs ? "?" + qs : ""));
}

// ─── 消息通知与工作类型 ───
export function getNotifications(params = {}) {
  return api("/notifications" + queryString(params));
}
export function getNotification(id) {
  return api(`/notifications/${encodeURIComponent(id)}`);
}
export function getNotificationUnreadCount() {
  return api("/notifications/unread-count");
}
export function markNotificationRead(id) {
  return api(`/notifications/${encodeURIComponent(id)}/read`, { method: "POST" });
}
export function markNotificationUnread(id) {
  return api(`/notifications/${encodeURIComponent(id)}/unread`, { method: "POST" });
}
export function markAllNotificationsRead() {
  return api("/notifications/read-all", { method: "POST" });
}
export function deleteNotification(id) {
  return api(`/notifications/${encodeURIComponent(id)}`, { method: "DELETE", body: "{}" });
}
export function clearReadNotifications() {
  return api("/notifications/read", { method: "DELETE", body: "{}" });
}
export function notificationAction(id, action) {
  return api(`/notifications/${encodeURIComponent(id)}/${encodeURIComponent(action)}`, { method: "POST", body: "{}" });
}
export function getWorkTypes() {
  return api("/config/work-types");
}
export function getWorkTypeTree() {
  return api("/config/work-types/tree");
}
export function createWorkType(data) {
  return api("/config/work-types", { method: "POST", body: JSON.stringify(data) });
}
export function updateWorkType(id, data) {
  return api(`/config/work-types/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
}
export function deleteWorkType(id) {
  return api(`/config/work-types/${encodeURIComponent(id)}`, { method: "DELETE", body: "{}" });
}

export function clearRuns(only) {
  const q = only ? "?only=" + encodeURIComponent(only) : "";
  return api("/batch/runs" + q, { method: "DELETE", body: "{}" });
}

export function deleteRun(id) {
  return api(`/batch/runs/${encodeURIComponent(id)}`, { method: "DELETE", body: "{}" });
}

export function deleteRuns(ids) {
  return api("/batch/runs/batch-delete", {
    method: "POST",
    body: JSON.stringify({ runIds: ids }),
  });
}

export function getRun(id) {
  return api(`/batch/runs/${encodeURIComponent(id)}`);
}

export function decideBatch(id, token, action) {
  return api('/batch/runs/'+encodeURIComponent(id)+'/acceptance',{method:'POST',body:JSON.stringify({token,action})})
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

export function updatePlatformTemplate(id, data) {
  return api(`/batch/templates/platform/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function promoteCustomTemplate(id) {
  return api(`/batch/templates/custom/${encodeURIComponent(id)}/promote`, { method: "POST", body: "{}" });
}

export function copyPlatformTemplateToCustom(id) {
  return api(`/batch/templates/platform/${encodeURIComponent(id)}/copy`, { method: "POST", body: "{}" });
}


export function deletePlatformTemplate(id) {
  return api(`/batch/templates/platform/${encodeURIComponent(id)}`, {
    method: "DELETE",
    body: "{}",
  });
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

export function previewCron(schedule) {
  return api("/batch/cron/preview" + queryString({ schedule, count: 3 }));
}

export function getBatchAgents() {
  return api("/batch/agents");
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

export function getSkillMountConfig() {
  return api("/config/skill-mounts");
}

export function saveSkillMountConfig(data) {
  return api("/config/skill-mounts", { method: "PATCH", body: JSON.stringify(data) });
}

export function getPlatformConfig() {
  return api("/config/platform");
}

export function getSystemsConfig() {
  return api("/config/systems");
}

export function createSystem(data) {
  return api("/config/systems", { method: "POST", body: JSON.stringify(data) });
}

export function previewSystemsDirectory(sourcePath) {
  return api("/config/systems/import/preview", {
    method: "POST",
    body: JSON.stringify({ sourcePath }),
  });
}

export function importSystemsDirectory(sourcePath, selections) {
  return api("/config/systems/import", {
    method: "POST",
    body: JSON.stringify({ sourcePath, selections }),
  });
}

export function updateSystem(id, data) {
  return api(`/config/systems/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteSystem(id) {
  return api(`/config/systems/${encodeURIComponent(id)}`, { method: "DELETE", body: "{}" });
}

export function getConfigDoctor() {
  return api("/config/doctor");
}

export function getEnvConfig() {
  return api("/config/env");
}

export function saveEnvConfig(data) {
  return api("/config/env", { method: "PUT", body: JSON.stringify(data) });
}

export function checkEnvPath(key, path) {
  return api("/config/env/path-check", {
    method: "POST",
    body: JSON.stringify({ key, path }),
  });
}
export function applyEnvNudge() {
  return api("/config/env/nudge", { method: "POST", body: "{}" });
}

export function getAgentsMd(file) {
  return api("/config/agents-md" + queryString({ file }));
}

export function saveAgentsMd(file, content) {
  return api("/config/agents-md", {
    method: "PUT",
    body: JSON.stringify({ file, content }),
  });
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

export function getBatchExecutionStandards(common=false) {
  return api("/batch/execution-standards"+(common?"/common":""));
}

export function putBatchExecutionStandards(content,common=false) {
  return api("/batch/execution-standards"+(common?"/common":""), { method: "PUT", body: JSON.stringify({ content }) });
}

export function chatWithRongrong(message, signal) {
  const ac = new AbortController();
  if (signal) signal.addEventListener("abort", () => ac.abort(), { once: true });
  // 60s 硬超时：超过即中止，前端展示「回复超时」，避免融融长期卡在思考中
  const timer = setTimeout(() => ac.abort(), 60000);
  return api("/agent/chat", {
    method: "POST",
    body: JSON.stringify({ message }),
    signal: ac.signal,
  }).finally(() => clearTimeout(timer));
}
export async function streamRongrongChat(message, { signal, onDelta, requestId } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  let timeout;
  let timedOut = false;
  const touch = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 75000);
  };
  touch();
  let reader;
  try {
    const res = await fetch(BASE + "/agent/chat/stream", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ message, requestId }), signal: controller.signal,
    });
    if (!res.ok || !res.body || !res.headers.get("content-type")?.includes("text/event-stream")) {
      throw new Error(`聊天请求失败（${res.status}）`);
    }
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error("生成连接已断开，已保留收到的内容。请重试。");
      buffer += decoder.decode(chunk.value, { stream: true });
      let boundary;
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const block = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const lines = block.split(/\r?\n/);
        const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
        const raw = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
        if (!raw) continue;
        const data = JSON.parse(raw);
        if (event === "error") throw new Error(data.message || "生成失败。");
        if (event === "done") return data;
        if (event === "delta") { touch(); onDelta?.(data.text); }
      }
    }
  } catch (error) {
    if (timedOut) throw new Error("回复连接超时，已保留收到的内容。请重试。");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
    await reader?.cancel().catch(() => {});
    controller.abort();
  }
}

export function cancelRongrongChat(requestId) {
  return api("/agent/chat/cancel", { method: "POST", body: JSON.stringify({ requestId }), signal: AbortSignal.timeout(10000) });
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

// ─── 需求中心（固定假数据） ───
export function getRequirements(params = {}) {
  return api("/requirements" + queryString(params));
}

export function getRequirement(teamId, requirementId) {
  return api(`/requirements/${encodeURIComponent(teamId)}/${encodeURIComponent(requirementId)}`);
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

export function getObservabilityDaily(params = {}) { return api('/observability/daily' + queryString(params)); }

export function pushObservabilityTest(payload) { return fetch('http://localhost:8099/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }).then(async r => { const body = await r.json(); if (!r.ok) throw new Error(body.message || '推送失败'); return body; }); }

// ─── superagent（动态流程编排 · 特性开关 SUPERAGENT_ENABLED=1）───
export function getSuperAgentTemplates() {
  return api("/superagent/templates");
}
export function listSuperAgentMissions() {
  return api("/superagent/missions");
}
export function getSuperAgentMission(id) {
  return api(`/superagent/missions/${encodeURIComponent(id)}`);
}
export function createSuperAgentMission(payload) {
  return api("/superagent/missions", { method: "POST", body: JSON.stringify(payload) });
}
export function tickSuperAgentMission(id, payload = {}) {
  return api(`/superagent/missions/${encodeURIComponent(id)}/tick`, { method: "POST", body: JSON.stringify(payload) });
}
export function superAgentNodeOp(missionId, nodeId, op, payload = {}) {
  return api(`/superagent/missions/${encodeURIComponent(missionId)}/node/${encodeURIComponent(nodeId)}/${op}`, { method: "POST", body: JSON.stringify(payload) });
}
export function deleteSuperAgentMission(id) {
  return api(`/superagent/missions/${encodeURIComponent(id)}`, { method: "DELETE" });
}
export function getSuperAgentNodeSession(missionId, nodeId) {
  return api(`/superagent/missions/${encodeURIComponent(missionId)}/node/${encodeURIComponent(nodeId)}/session`);
}
