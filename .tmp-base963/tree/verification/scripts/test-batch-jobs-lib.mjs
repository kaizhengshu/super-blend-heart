#!/usr/bin/env node
/**
 * bh-batch-jobs-lib 单元测
 * cd blend-heart && node verification/scripts/test-batch-jobs-lib.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const lib = await import(pathToFileURL(path.join(ROOT, ".opencode/lib/bh-batch-jobs-lib.js")).href);
const runsLib = await import(pathToFileURL(path.join(ROOT, ".opencode/lib/bh-batch-runs-lib.js")).href);
const schedulerLib = await import(pathToFileURL(path.join(ROOT, ".opencode/lib/bh-batch-scheduler-lib.js")).href);
const { listTopicsNewestFirst } = await import(
  pathToFileURL(path.join(ROOT, ".opencode/lib/bh-topic-contract-lib.js")).href
);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-batch-test-"));
const jobsDir = path.join(tmp, "control", "batch");
fs.mkdirSync(jobsDir, { recursive: true });
fs.writeFileSync(path.join(jobsDir, "jobs.yaml"), "jobs_version: 1\njobs: []\n");

// workflow 同步校验使用工作区现存 superpowers 题目（动态选取，避免固定题名漂移）
const topics = (listTopicsNewestFirst(ROOT, { limit: 80 }) || []).filter(
  (t) => t.pack_id === "superpowers" && t.contract_ok,
);
const SYNC_TOPIC = topics[0]?.task_id || "";

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  ✓", name);
  else { console.log("  ✗", name); fail++; }
}

console.log("test-batch-jobs-lib\n");

const job = {
  id: "test-prompt-audit",
  name: "测试审计",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * 1",
  prompt: "hello",
  agentId: "build",
  enabled: true,
};
const r1 = lib.upsertJob(tmp, job);
ok("upsert prompt job", r1.ok);

const secondCron = lib.upsertJob(tmp, {
  ...job,
  id: "test-second-cron",
  name: "秒级 cron 应拒绝",
  schedule: "0 * * * * *",
});
ok(
  "rejects six-field second-level cron",
  !secondCron.ok && secondCron.errors?.some((e) => e.code === "J15" && e.message.includes("不支持秒级 cron")),
);

const got = lib.getJob(tmp, "test-prompt-audit");
ok("get job", got && got.name === "测试审计");

const runs = runsLib.triggerJobRun(tmp, "test-prompt-audit");
ok("trigger enqueue", runs.length === 1 && runs[0].queued === true);

const triggers = (await import(pathToFileURL(path.join(ROOT, ".opencode/lib/bh-batch-trigger-lib.js")).href)).listTriggers(tmp);
ok("trigger queue", triggers.length >= 1);

const dirty = lib.upsertJob(tmp, {
  id: "test-prompt-dirty",
  name: "脏字段",
  kind: "prompt",
  exec: "agent",
  schedule: "0 4 * * *",
  prompt: "hi",
  agentId: "build",
  topicId: { id: "should-not-keep" },
  skillPaths: { foo: 1 },
  packId: "bh-dev-assist",
});
ok("prompt strips topicId/packId/object skillPaths", dirty.ok && !dirty.job.topicId && !dirty.job.packId && Array.isArray(dirty.job.skillPaths) && dirty.job.skillPaths.length === 0);

const yaml = fs.readFileSync(path.join(jobsDir, "jobs.yaml"), "utf8");
ok("yaml has no [object Object]", !yaml.includes("[object Object]"));
const dirtyYaml = yaml.split("- id: test-prompt-dirty")[1] || "";
ok("yaml omits prompt topicId", !dirtyYaml.includes("topicId:"));

const notificationJob = lib.upsertJob(tmp, {
  id: "test-notification-job",
  name: "消息拉取任务",
  kind: "prompt",
  exec: "agent",
  schedule: "*/15 * * * *",
  prompt: "使用消息池 Skill 获取底座通知",
  agentId: "build",
  notification: { mode: "ingest", provider: "base" },
});
ok(
  "notification 配置可持久化",
  notificationJob.ok && lib.getJob(tmp, "test-notification-job").notification?.provider === "base",
);

ok("allocateJobId kebab", /^job-[a-z0-9]+$/.test(lib.allocateJobId(tmp)));
ok("coerceScalarId object empty", lib.coerceScalarId({}) === "");
ok("coerceScalarId garbage empty", lib.coerceScalarId("[object Object]") === "");
ok("normalize prompt hides topicId", !lib.normalizeJobRecord({ kind: "prompt", topicId: "[object Object]" }).topicId);

const badTopic = lib.upsertJob(ROOT, {
  id: "test-wf-bad-topic",
  name: "无效研发Id",
  kind: "workflow",
  exec: "agent",
  schedule: "0 4 * * *",
  prompt: "test",
  packId: "bh-dev-assist",
  topicId: "nonexistent-topic-id-xyz",
  enabled: true,
});
ok("J12 rejects missing topicId", !badTopic.ok && badTopic.errors?.some((e) => e.code === "J12"));

const syncedWf = SYNC_TOPIC
  ? lib.upsertJob(ROOT, {
  id: "test-wf-sync-pack",
  name: "Pack随题",
  kind: "workflow",
  exec: "agent",
  schedule: "0 4 * * *",
  prompt: "test {{topicProgressPath}}",
  packId: "bh-dev-assist",
  topicId: SYNC_TOPIC,
  enabled: true,
    })
  : { ok: false };
ok("workflow syncs pack from topic", syncedWf.ok && syncedWf.job.packId === "superpowers");
if (syncedWf.ok) lib.deleteJob(ROOT, "test-wf-sync-pack");

// 回归：workflow 未填研发Id 时，无论是否选择业务系统，保存必须自动开题并绑定，
// 且开题产物完整（task-topic.md + topic-progress.md），不允许存出“无 topicId 的 workflow”。
const autoInitCases = [
  { label: "未选业务系统", id: "test-wf-auto-nosys", extra: {} },
  { label: "选了业务系统", id: "test-wf-auto-sys", extra: { systemIds: ["mallgoods"] } },
];
for (const c of autoInitCases) {
  const res = lib.upsertJob(ROOT, {
    id: c.id,
    name: `自动开题回归-${c.label}`,
    kind: "workflow",
    exec: "agent",
    schedule: "0 4 * * *",
    prompt: "test",
    packId: "bh-dev-assist",
    enabled: false,
    ...c.extra,
  });
  ok(`workflow 自动开题并绑定（${c.label}）`, res.ok && !!res.job?.topicId);
  const tid = res.job?.topicId || "";
  if (tid) {
    const topicDir = path.resolve(ROOT, "../design-docs/bh-dev-assist", tid);
    ok(
      `自动开题产物完整（${c.label}）`,
      fs.existsSync(path.join(topicDir, "task-topic.md")) &&
        fs.existsSync(path.join(topicDir, "topic-progress.md")),
    );
    lib.deleteJob(ROOT, c.id);
    fs.rmSync(topicDir, { recursive: true, force: true });
  }
}

const bs = lib.upsertJob(tmp, {
  id: "test-backslash",
  name: "反斜杠稳定",
  kind: "prompt",
  exec: "agent",
  schedule: "0 5 * * *",
  prompt: "写到 C:\\Users\\11798\\Desktop\\a.txt，追加",
  agentId: "build",
  enabled: true,
});
ok("upsert backslash job", bs.ok);
const bs1 = lib.getJob(tmp, "test-backslash").prompt;
lib.upsertJob(tmp, { ...lib.getJob(tmp, "test-backslash"), prompt: bs1 });
const bs2 = lib.getJob(tmp, "test-backslash").prompt;
ok("backslash stable after re-save", bs1 === bs2 && bs1.includes("C:\\Users\\11798"));

// 批量删除
const b1 = lib.upsertJob(tmp, {
  id: "test-batch-1",
  name: "批量1",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * 1",
  prompt: "a",
  agentId: "build",
  enabled: true,
});
const b2 = lib.upsertJob(tmp, {
  id: "test-batch-2",
  name: "批量2",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * 1",
  prompt: "b",
  agentId: "build",
  enabled: true,
});
const b3 = lib.upsertJob(tmp, {
  id: "test-batch-3",
  name: "批量3",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * 1",
  prompt: "c",
  agentId: "build",
  enabled: true,
});
ok("upsert batch jobs", b1.ok && b2.ok && b3.ok);
const delBatch = lib.deleteJobs(tmp, ["test-batch-1", "test-batch-3", "no-such-job"]);
ok(
  "deleteJobs batch removes 2, reports not_found",
  delBatch.removed === 2 && delBatch.results?.[2]?.code === "not_found",
);
ok(
  "deleteJobs keeps untouched jobs",
  lib.getJob(tmp, "test-batch-2")?.id === "test-batch-2" && !lib.getJob(tmp, "test-batch-1"),
);

// 系统维护任务：不可批量删除、单删需二次确认（2026-09-11 设计）
ok("isSystemMaintenanceJob 正例", lib.isSystemMaintenanceJob({ type: "system-maintenance" }) === true);
ok(
  "isSystemMaintenanceJob 反例（缺 type / 其他 type）",
  lib.isSystemMaintenanceJob({ type: "other" }) === false && lib.isSystemMaintenanceJob({}) === false,
);
ok(
  "isUserSystemMaintenanceJob 排除底座任务",
  lib.isUserSystemMaintenanceJob({ type: "system-maintenance", scope: "base" }) === false &&
    lib.isUserSystemMaintenanceJob({ type: "system-maintenance" }) === true,
);

const sysJob = lib.upsertJob(tmp, {
  id: "test-sys-maint",
  name: "系统维护任务",
  kind: "prompt",
  exec: "agent",
  type: "system-maintenance",
  schedule: "*/15 * * * *",
  prompt: "拉取通知",
  agentId: "build",
  enabled: true,
});
ok("upsert 系统维护任务", sysJob.ok && sysJob.job?.type === "system-maintenance");

const sysBlocked = lib.deleteJob(tmp, "test-sys-maint");
ok(
  "单删缺二次确认被拒",
  sysBlocked.ok === false && sysBlocked.code === "system_maintenance_confirmation_required",
);
ok("被拒后任务仍在", lib.getJob(tmp, "test-sys-maint")?.id === "test-sys-maint");

const sysAllowed = lib.deleteJob(tmp, "test-sys-maint", { confirmSystemMaintenance: true });
ok("带二次确认可单删", sysAllowed.ok === true && !lib.getJob(tmp, "test-sys-maint"));

lib.upsertJob(tmp, {
  id: "test-sys-batch",
  name: "系统维护批量",
  kind: "prompt",
  exec: "agent",
  type: "system-maintenance",
  schedule: "*/15 * * * *",
  prompt: "x",
  agentId: "build",
  enabled: true,
});
lib.upsertJob(tmp, {
  id: "test-plain-batch",
  name: "普通批量",
  kind: "prompt",
  exec: "agent",
  type: "other",
  schedule: "0 4 * * *",
  prompt: "y",
  agentId: "build",
  enabled: true,
});
const sysBatch = lib.deleteJobs(tmp, ["test-sys-batch", "test-plain-batch"], {
  confirmSystemMaintenance: true,
});
ok(
  "批量硬拒系统维护（带确认也不放行）",
  sysBatch.results?.[0]?.code === "system_maintenance_batch_forbidden",
);
ok(
  "批量仍删普通任务",
  sysBatch.removed === 1 &&
    !lib.getJob(tmp, "test-plain-batch") &&
    !!lib.getJob(tmp, "test-sys-batch"),
);

// 回归：底座维护任务（scope=base + type=system-maintenance）仍可带 confirmBaseImpact 批量删除
lib.upsertJob(tmp, {
  id: "test-base-sys",
  name: "底座维护",
  kind: "prompt",
  exec: "agent",
  type: "system-maintenance",
  sourceTemplateId: "bh-pull-base-notifications",
  schedule: "*/15 * * * *",
  prompt: "z",
  agentId: "build",
  enabled: true,
});
const baseBatch = lib.deleteJobs(tmp, ["test-base-sys"], {
  confirmBaseImpact: true,
  reason: "统一维护",
});
ok(
  "底座维护任务仍可批量删除",
  baseBatch.removed === 1 && baseBatch.results?.[0]?.ok === true,
);

// 长提示词往返：首行 # 的 Markdown 与普通长文本都必须完整保留（回归：块标量首行 # 被误判为注释导致丢 prompt）
const longMdPrompt =
  "# 每日巡检任务\n\n" +
  "## 一、数据库检查\n\n" +
  "- 检查主从延迟\n- 检查慢查询 TOP10\n\n" +
  "| 指标 | 阈值 |\n|------|------|\n| CPU | 80% |\n\n" +
  Array.from({ length: 80 }, (_, i) => `第 ${i + 1} 个接口：GET /api/items/${i + 1}，期望 200 且延迟 < 500ms。`).join("\n") +
  "\n\n> 备注：所有结论必须附证据。";
const longPlainPrompt = Array.from({ length: 120 }, (_, i) => `第${i + 1}行：长提示词往返测试内容，包含中文 English 12345 标点，。；：！？`).join("\n");
const rLongMd = lib.upsertJob(tmp, {
  id: "test-long-md-hash",
  name: "长md首行井号",
  kind: "prompt",
  exec: "agent",
  schedule: "0 4 * * *",
  prompt: longMdPrompt,
  agentId: "build",
  enabled: true,
});
ok("upsert long md (# first line) job", rLongMd.ok);
const longMdBack = lib.getJob(tmp, "test-long-md-hash")?.prompt;
ok("long md (# first line) roundtrip intact", longMdBack === longMdPrompt);
const rLongPlain = lib.upsertJob(tmp, {
  id: "test-long-plain",
  name: "长普通文本",
  kind: "prompt",
  exec: "agent",
  schedule: "0 4 * * *",
  prompt: longPlainPrompt,
  agentId: "build",
  enabled: true,
});
ok("upsert long plain job", rLongPlain.ok);
ok("long plain roundtrip intact", lib.getJob(tmp, "test-long-plain")?.prompt === longPlainPrompt);
const reSaved = lib.upsertJob(tmp, { ...lib.getJob(tmp, "test-long-md-hash") });
ok("long md stable after re-save", reSaved.ok && lib.getJob(tmp, "test-long-md-hash")?.prompt === longMdPrompt);

const traced = schedulerLib.attemptStartRun(tmp, {
  id: "test-traced-run",
  name: "可追溯通知任务",
  kind: "script",
  scriptPath: "verification/scripts/fixtures/p1-e2e-echo.mjs",
  type: "system-maintenance",
  sourceTemplateId: "bh-pull-base-notifications",
  sourceMessageId: "notice-test-1",
  enabled: true,
  maxConcurrent: 1,
}, null, "manual", { globalMaxRunning: 2, onGlobalBusy: "skip" });
ok(
  "run 记录透传通知追踪字段",
  traced.started && traced.run?.type === "system-maintenance" &&
    traced.run?.sourceTemplateId === "bh-pull-base-notifications" &&
    traced.run?.sourceMessageId === "notice-test-1",
);


const absSkillDir = path.join(ROOT, "skills", "hourly", "code-wiki");
const absSkillJob = fs.existsSync(absSkillDir)
  ? lib.upsertJob(tmp, {
      id: "test-abs-skill",
      name: "绝对路径技能",
      kind: "prompt",
      exec: "agent",
      schedule: "0 6 * * *",
      prompt: "hi",
      agentId: "build",
      skillPaths: [absSkillDir],
      enabled: true,
    })
  : { ok: false };
ok("prompt job accepts absolute skillPaths", absSkillJob.ok && absSkillJob.job?.skillPaths?.[0] === absSkillDir);
ok("absolute skillPaths survives yaml roundtrip", lib.getJob(tmp, "test-abs-skill")?.skillPaths?.[0] === absSkillDir);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
