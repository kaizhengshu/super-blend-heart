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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-batch-test-"));
const jobsDir = path.join(tmp, "control", "batch");
fs.mkdirSync(jobsDir, { recursive: true });
fs.writeFileSync(path.join(jobsDir, "jobs.yaml"), "jobs_version: 1\njobs: []\n");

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

const syncedWf = lib.upsertJob(ROOT, {
  id: "test-wf-sync-pack",
  name: "Pack随题",
  kind: "workflow",
  exec: "agent",
  schedule: "0 4 * * *",
  prompt: "test {{topicProgressPath}}",
  packId: "bh-dev-assist",
  topicId: "测试任务AAAA-t20260811-64a0",
  enabled: true,
});
ok("workflow syncs pack from topic", syncedWf.ok && syncedWf.job.packId === "superpowers");
if (syncedWf.ok) lib.deleteJob(ROOT, "test-wf-sync-pack");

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

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
