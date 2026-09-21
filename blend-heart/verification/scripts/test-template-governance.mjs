#!/usr/bin/env node
/** 模板生命周期、任务管理范围和底座保护的核心验收。 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  listAllTemplates,
  promoteCustomTemplate,
  copyPlatformTemplateToCustom,
  reviewPlatformTemplate,
  jobSnapshotFromTemplate,
  validateCustomTemplate,
} from "../../.opencode/lib/bh-batch-templates-lib.js";
import {
  listJobs,
  getJob,
  patchJob,
  deleteJob,
  deleteJobs,
} from "../../.opencode/lib/bh-batch-jobs-lib.js";

let passed = 0;
function assert(condition, message) {
  if (!condition) throw new Error(message);
  passed++;
}
function write(root, rel, text) {
  const abs = path.join(root, ...rel.split("/"));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, "utf8");
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-template-governance-"));
try {
  write(tmp, "registry/packs.yaml", "packs: []\n");
  write(tmp, "control/batch/platform-templates.yaml", `version: 1\ntemplates:\n  - id: base-health\n    name: 底座健康检查\n    kind: prompt\n    agentId: build\n    type: system-maintenance\n    prompt: 检查底座\n  - id: base-archive\n    name: 底座归档\n    kind: script\n    type: system-maintenance\n    scriptPath: tools/bh-platform-sim/scripts/archive-runs.mjs\n`);
  write(tmp, "control/batch/templates.yaml", `version: 1\ntemplates:\n  - id: user-review\n    name: 我的评审\n    kind: prompt\n    agentId: build\n    type: engineering-review\n    prompt: 请检查改动\n`);
  write(tmp, "control/batch/jobs.yaml", `jobs_version: 1\njobs:\n  - id: base-job\n    name: 底座维护\n    enabled: true\n    kind: prompt\n    type: system-maintenance\n    exec: agent\n    schedule: "*/15 * * * *"\n    prompt: 拉取通知\n    sourceTemplateId: bh-pull-base-notifications\n  - id: user-job\n    name: 用户任务\n    enabled: true\n    kind: prompt\n    type: other\n    exec: agent\n    schedule: "0 4 * * *"\n    prompt: 普通任务\n`);

  const promoted = promoteCustomTemplate(tmp, "user-review");
  assert(promoted.ok && promoted.created, "首次升级应生成候选");
  assert(promoted.template.scope === "base" && promoted.template.reviewStatus === "pending", "升级后的底座状态不正确");
  assert(promoted.template.sourceTemplateId === "user-review", "候选未保留来源模板");
  const afterPromote = listAllTemplates(tmp);
  const original = afterPromote.custom.find((t) => t.id === "user-review");
  assert(original?.promotedToId === promoted.template.id, "原模板未记录升级关系");
  const repeated = promoteCustomTemplate(tmp, "user-review");
  assert(repeated.ok && repeated.created === false && repeated.template.id === promoted.template.id, "重复升级必须幂等");

  const reviewed = reviewPlatformTemplate(tmp, promoted.template.id, "published", "人工检查通过");
  assert(reviewed.ok && reviewed.gitAction === "manual", "审核接口未标记人工 Git");
  assert(reviewed.template.reviewStatus === "published" && reviewed.template.review.note === "人工检查通过", "审核结果未持久化");
  const repeatedReview = reviewPlatformTemplate(tmp, promoted.template.id, "published", "人工检查通过");
  assert(repeatedReview.ok && repeatedReview.changed === false, "重复审核不应重复写入审核记录");
  assert(listAllTemplates(tmp).platform.find((t) => t.id === promoted.template.id)?.reviewStatus === "published", "审核状态重新读取后未保留");
  const rejected = reviewPlatformTemplate(tmp, promoted.template.id, "rejected", "需要补充说明");
  assert(rejected.ok && rejected.template.reviewStatus === "rejected", "驳回状态未生效");

  const copied = copyPlatformTemplateToCustom(tmp, "base-health");
  assert(copied.ok && copied.template.scope === "user", "底座模板复制后应是用户模板");
  assert(copied.template.sourceTemplateId === "base-health" && copied.template.distribution === "local", "复制来源或分发方式丢失");
  const copiedList = listAllTemplates(tmp).custom;
  assert(copiedList.some((t) => t.id === copied.template.id), "复制结果未写入用户模板文件");
  const userSnapshot = jobSnapshotFromTemplate(tmp, "base-health");
  assert(userSnapshot.ok && userSnapshot.snapshot.scope === "user" && userSnapshot.snapshot.baseProtection === false, "从底座模板创建的用户任务不应继承底座管理范围");
  const baseSnapshot = jobSnapshotFromTemplate(tmp, "base-health", { scope: "base", managedBy: "base", visibility: "maintenance" });
  assert(baseSnapshot.ok && baseSnapshot.snapshot.scope === "base" && baseSnapshot.snapshot.baseProtection === true, "显式创建底座维护任务未设置保护范围");
  const scriptSnapshot = jobSnapshotFromTemplate(tmp, "base-archive");
  assert(scriptSnapshot.ok && scriptSnapshot.snapshot.kind === "script", "脚本模板未透传 kind=script");
  assert(scriptSnapshot.snapshot.scriptPath === "tools/bh-platform-sim/scripts/archive-runs.mjs", "脚本模板未透传 scriptPath");
  assert(!scriptSnapshot.snapshot.skillPaths && !scriptSnapshot.snapshot.agentId, "脚本模板不应带 skillPaths/agentId");
  const badScript = validateCustomTemplate({ id: "bad-script", name: "缺路径", kind: "script" });
  assert(badScript.ok === false && badScript.errors.some((e) => e.code === "scriptPath_required"), "脚本模板缺 scriptPath 未拦截");

  const jobs = listJobs(tmp);
  assert(getJob(tmp, "base-job")?.scope === "base", "旧底座通知任务未兼容识别");
  assert(getJob(tmp, "user-job")?.scope === "user", "普通旧任务不应被识别为底座任务");
  const blockedPatch = patchJob(tmp, "base-job", (j) => ({ ...j, enabled: false }));
  assert(blockedPatch.ok === false && blockedPatch.code === "base_job_confirmation_required", "底座任务停用缺少确认时未拦截");
  const allowedPatch = patchJob(tmp, "base-job", (j) => ({ ...j, enabled: false }), { confirmBaseImpact: true, reason: "临时维护" });
  assert(allowedPatch.ok && allowedPatch.job.disableAudit?.action === "disable", "确认后的底座任务停用未记录审计");
  const restored = patchJob(tmp, "base-job", (j) => ({ ...j, enabled: true }));
  assert(restored.ok && restored.job.disableAudit?.action === "restore", "底座任务恢复未记录审计");
  const blockedDelete = deleteJob(tmp, "base-job");
  assert(blockedDelete.ok === false && blockedDelete.code === "base_job_confirmation_required", "底座任务删除缺少确认时未拦截");
  const maintenance = patchJob(tmp, "user-job", (j) => ({ ...j, type: "system-maintenance" }));
  assert(maintenance.ok, "用户维护任务准备失败");
  const noConfirmation = patchJob(tmp, "user-job", (j) => ({ ...j, enabled: false }));
  assert(noConfirmation.code === "system_maintenance_confirmation_required", "用户维护任务关闭缺少确认时未拦截");
  assert(getJob(tmp, "user-job").enabled === true, "拒绝关闭后任务必须保持启用");
  const bypass = patchJob(tmp, "user-job", (j) => ({ ...j, type: "other", enabled: false }), { confirmBaseImpact: true });
  assert(bypass.code === "system_maintenance_confirmation_required", "修改类型或底座标记不应绕过维护任务确认");
  const confirmed = patchJob(tmp, "user-job", (j) => ({ ...j, enabled: false, confirmSystemMaintenance: true }), { confirmSystemMaintenance: true });
  assert(confirmed.ok && confirmed.job.enabled === false, "确认后应能停用用户维护任务");
  assert(!("confirmSystemMaintenance" in getJob(tmp, "user-job")), "确认标记不应持久化");
  assert(patchJob(tmp, "user-job", (j) => ({ ...j, enabled: true })).ok, "恢复任务不应要求关闭确认");
  patchJob(tmp, "user-job", (j) => ({ ...j, type: "other" }));
  const batch = deleteJobs(tmp, ["base-job", "user-job"], { confirmBaseImpact: true, reason: "统一维护" });
  assert(batch.removed === 2 && batch.results.every((row) => row.ok), "批量确认删除未完成");
  assert(!getJob(tmp, "base-job") && !getJob(tmp, "user-job"), "批量删除后任务仍存在");
  assert(fs.existsSync(path.join(tmp, "control/batch/maintenance-audit.json")), "底座维护审计文件未生成");

  console.log(`test-template-governance: ALL PASS (${passed} assertions)`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
