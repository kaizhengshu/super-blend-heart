#!/usr/bin/env node
/** 真实控制台 API：模板升级/复制/审核与底座任务可见性、确认保护验收。 */
const base = String(process.env.BH_CONSOLE_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const customId = `api-governance-${suffix}`;
const ids = { candidate: "", copy: "", job: "" };
let passed = 0;
function assert(value, message) { if (!value) throw new Error(message); passed++; }
async function request(path, options = {}) {
  const response = await fetch(base + path, { headers: { "content-type": "application/json", ...(options.headers || {}) }, ...options });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}
async function cleanup() {
  if (ids.job) await request(`/api/v1/batch/jobs/${encodeURIComponent(ids.job)}`, { method: "DELETE", body: JSON.stringify({ confirmBaseImpact: true, reason: "验收清理" }) });
  if (ids.copy) await request(`/api/v1/batch/templates/custom/${encodeURIComponent(ids.copy)}`, { method: "DELETE", body: "{}" });
  if (ids.candidate) await request(`/api/v1/batch/templates/platform/${encodeURIComponent(ids.candidate)}`, { method: "DELETE", body: "{}" });
  await request(`/api/v1/batch/templates/custom/${encodeURIComponent(customId)}`, { method: "DELETE", body: "{}" });
}
try {
  const health = await request("/api/v1/health");
  assert(health.status === 200 && health.body.ok === true, "控制台不可用");
  const created = await request("/api/v1/batch/templates/custom", { method: "POST", body: JSON.stringify({ id: customId, name: "治理验收模板", kind: "prompt", agentId: "build", type: "engineering-review", prompt: "只读治理验收", schedule: "0 4 * * *" }) });
  assert(created.status === 201 && created.body.scope === "user" && created.body.distribution === "local", "用户模板管理字段错误");
  const promoted = await request(`/api/v1/batch/templates/custom/${encodeURIComponent(customId)}/promote`, { method: "POST", body: "{}" });
  ids.candidate = promoted.body.template?.id || "";
  assert(promoted.status === 201 && ids.candidate && promoted.body.template.reviewStatus === "pending", "升级接口未立即生成待审核候选");
  const repeated = await request(`/api/v1/batch/templates/custom/${encodeURIComponent(customId)}/promote`, { method: "POST", body: "{}" });
  assert(repeated.status === 200 && repeated.body.template?.id === ids.candidate, "重复升级未幂等");
  const reviewed = await request(`/api/v1/batch/templates/platform/${encodeURIComponent(ids.candidate)}/review`, { method: "POST", body: JSON.stringify({ status: "published", note: "人工审核通过" }) });
  assert(reviewed.status === 200 && reviewed.body.gitAction === "manual" && reviewed.body.template.reviewStatus === "published", "审核接口未保持人工 Git 边界");
  const edited = await request(`/api/v1/batch/templates/platform/${encodeURIComponent(ids.candidate)}`, { method: "PATCH", body: JSON.stringify({ desc: "修改后重新审核" }) });
  assert(edited.status === 200 && edited.body.reviewStatus === "pending" && edited.body.sourceTemplateId === customId, "底座模板编辑丢失来源链或未重新进入审核");
  const copied = await request("/api/v1/batch/templates/platform/bh-pull-base-notifications/copy", { method: "POST", body: "{}" });
  ids.copy = copied.body.template?.id || "";
  assert(copied.status === 201 && ids.copy && copied.body.template.scope === "user" && copied.body.template.sourceTemplateId === "bh-pull-base-notifications", "底座模板复制失败");

  const job = await request("/api/v1/batch/jobs", { method: "POST", body: JSON.stringify({ name: `治理底座任务 ${suffix}`, kind: "prompt", type: "system-maintenance", exec: "agent", agentId: "build", schedule: "*/15 * * * *", prompt: "治理验收维护", scope: "base", managedBy: "base", visibility: "maintenance", baseProtection: true, enabled: true }) });
  ids.job = job.body.id || "";
  assert(job.status === 201 && job.body.scope === "base" && job.body.baseProtection === true, "底座任务创建字段错误");
  const mine = await request("/api/v1/batch/jobs");
  assert(!mine.body.jobs?.some((row) => row.id === ids.job), "默认用户任务列表暴露了底座任务");
  const all = await request("/api/v1/batch/jobs?includeBase=true");
  assert(all.body.jobs?.some((row) => row.id === ids.job), "展开底座任务后未返回任务");
  const blocked = await request(`/api/v1/batch/jobs/${encodeURIComponent(ids.job)}`, { method: "PATCH", body: JSON.stringify({ enabled: false }) });
  assert(blocked.status === 409 && blocked.body.error === "base_job_confirmation_required", "底座任务停用缺少确认未拦截");
  const allowed = await request(`/api/v1/batch/jobs/${encodeURIComponent(ids.job)}`, { method: "PATCH", body: JSON.stringify({ enabled: false, confirmBaseImpact: true, reason: "临时排查" }) });
  assert(allowed.status === 200 && allowed.body.enabled === false && allowed.body.disableAudit?.action === "disable", "确认停用未记录审计");
  const restored = await request(`/api/v1/batch/jobs/${encodeURIComponent(ids.job)}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) });
  assert(restored.status === 200 && restored.body.enabled === true && restored.body.disableAudit?.action === "restore", "恢复底座任务未记录审计");
  console.log(`test-template-governance-api: ALL PASS (${passed} assertions)`);
} catch (error) {
  console.error(String(error?.stack || error));
  process.exitCode = 1;
} finally { await cleanup(); }
