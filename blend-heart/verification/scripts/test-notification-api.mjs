#!/usr/bin/env node
/**
 * 消息通知 BFF 的轻量真实接口验收。
 * 默认访问 19099（开发控制台），可用 BH_CONSOLE_URL 覆盖。
 * 测试消息和由可执行消息创建的任务都会在结束时清理。
 */
const base = String(process.env.BH_CONSOLE_URL || "http://127.0.0.1:19099").replace(/\/$/, "");
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const ids = [];
const jobIds = [];

async function request(path, options = {}) {
  const response = await fetch(base + path, {
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${options.method || "GET"} ${path} -> ${response.status}: ${JSON.stringify(body)}`);
  }
  return { status: response.status, body };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function cleanup() {
  for (const id of ids) {
    await request(`/api/v1/notifications/${encodeURIComponent(id)}`, { method: "DELETE", body: "{}" }).catch(() => {});
  }
  for (const id of jobIds) {
    await request(`/api/v1/batch/jobs/${encodeURIComponent(id)}`, {
      method: "DELETE",
      body: JSON.stringify({ confirmSystemMaintenance: true, confirmBaseImpact: true }),
    }).catch(() => {});
  }
}

try {
  const health = await request("/api/v1/health");
  assert(health.status === 200 && health.body.ok === true, "health 未通过");
  const typeTree = await request("/api/v1/config/work-types/tree");
  assert(typeTree.body.tree?.some((item) => item.id === "system"), "工作类型树接口失败");
  const templates = await request("/api/v1/batch/templates?type=system");
  assert(templates.body.platform?.some((item) => item.id === "bh-pull-base-notifications"), "模板父类筛选失败");

  const normal = await request("/api/v1/notifications", {
    method: "POST",
    body: JSON.stringify({
      title: `API 普通消息 ${suffix}`,
      content: "用于接口验收的普通消息",
      type: "system-maintenance",
      messageKind: "notification",
      dedupeKey: `test:notification:${suffix}`,
    }),
  });
  assert(normal.status === 201 && normal.body.created === true, "普通消息写入失败");
  ids.push(normal.body.id);

  const deduped = await request("/api/v1/notifications", {
    method: "POST",
    body: JSON.stringify({
      title: `API 普通消息 ${suffix} 重复写入`,
      content: "不应生成第二条",
      type: "system-maintenance",
      messageKind: "notification",
      dedupeKey: `test:notification:${suffix}`,
    }),
  });
  assert(deduped.status === 201 && deduped.body.deduped === true && deduped.body.id === normal.body.id, "dedupeKey 未生效");

  const executable = await request("/api/v1/notifications", {
    method: "POST",
    body: JSON.stringify({
      title: `API 可执行提示词 ${suffix}`,
      content: "请执行一次接口验收任务",
      messageKind: "executable-prompt",
      type: "system-maintenance",
      metadata: { prompt: "请执行一次接口验收任务", execution: { state: "pending" } },
      dedupeKey: `test:executable:${suffix}`,
    }),
  });
  assert(executable.status === 201 && executable.body.created === true, "可执行消息写入失败");
  ids.push(executable.body.id);

  const unread = await request(`/api/v1/notifications?status=unread&messageKind=executable-prompt`);
  assert(unread.body.messages.some((row) => row.id === executable.body.id), "可执行/未读筛选失败");
  const ordinary = await request(`/api/v1/notifications?messageKind=notification`);
  assert(ordinary.body.messages.some((row) => row.id === normal.body.id), "普通消息筛选失败");

  await request(`/api/v1/notifications/${encodeURIComponent(normal.body.id)}/read`, { method: "POST" });
  const read = await request(`/api/v1/notifications/${encodeURIComponent(normal.body.id)}`);
  assert(read.body.readAt, "标记已读失败");
  await request(`/api/v1/notifications/${encodeURIComponent(normal.body.id)}/unread`, { method: "POST" });
  const unreadAgain = await request(`/api/v1/notifications/${encodeURIComponent(normal.body.id)}`);
  assert(!unreadAgain.body.readAt, "标记未读失败");

  const createdJob = await request("/api/v1/batch/jobs", {
    method: "POST",
    body: JSON.stringify({
      name: `API 模板继承 ${suffix}`,
      kind: "prompt",
      type: "system-maintenance",
      exec: "agent",
      agentId: "build",
      schedule: "*/15 * * * *",
      prompt: "使用消息池 Skill 获取底座通知",
      sourceTemplateId: "bh-pull-base-notifications",
      notification: { mode: "ingest", provider: "base" },
      enabled: false,
    }),
  });
  assert(createdJob.status === 201 && createdJob.body.sourceTemplateId === "bh-pull-base-notifications" && createdJob.body.notification?.provider === "base", "模板任务字段继承失败");
  jobIds.push(createdJob.body.id);

  const accepted = await request(`/api/v1/notifications/${encodeURIComponent(executable.body.id)}/accept`, { method: "POST", body: "{}" });
  const acceptedState = accepted.body.message?.metadata?.execution;
  assert(accepted.status === 200 && acceptedState?.state === "accepted" && acceptedState.jobId, "接受可执行消息失败");
  jobIds.push(acceptedState.jobId);
  assert(new Date(acceptedState.runAt).getTime() - Date.now() > 8 * 60 * 1000, "默认执行时间不是约 10 分钟后");
  const acceptedJob = await request(`/api/v1/batch/jobs/${encodeURIComponent(acceptedState.jobId)}`);
  assert(acceptedJob.body.runOnce === true, "一次性任务缺少 runOnce");
  assert(acceptedJob.body.completionCheck?.closeJobOnSuccess === true, "一次性任务缺少 closeJobOnSuccess");

  const repeated = await request(`/api/v1/notifications/${encodeURIComponent(executable.body.id)}/accept`, { method: "POST", body: "{}" });
  assert(repeated.status === 200 && repeated.body.message?.metadata?.execution?.jobId === acceptedState.jobId, "重复接受未保持幂等");

  const rejected = await request("/api/v1/notifications", {
    method: "POST",
    body: JSON.stringify({ title: `API 拒绝 ${suffix}`, content: "拒绝测试", messageKind: "executable-prompt", type: "system-maintenance", metadata: { prompt: "拒绝测试", execution: { state: "pending" } } }),
  });
  ids.push(rejected.body.id);
  const rejectedResult = await request(`/api/v1/notifications/${encodeURIComponent(rejected.body.id)}/reject`, { method: "POST", body: "{}" });
  assert(rejectedResult.body.message?.metadata?.execution?.state === "rejected", "拒绝可执行消息失败");

  console.log(JSON.stringify({ ok: true, base, checks: ["write", "dedupe", "filter", "read/unread", "accept+once", "reject"], created: ids.length, jobs: jobIds.length }, null, 2));
} catch (error) {
  console.error(String(error?.stack || error));
  process.exitCode = 1;
} finally {
  await cleanup();
}
