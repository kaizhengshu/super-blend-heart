#!/usr/bin/env node
/**
 * 底座离线升级 · 平台模板 / 底座维护任务同步验收：
 * 1) 首次升级（无 state）时，同一 id 的平台模板 kind 由 prompt → script 的变更必须生效，
 *    且 scriptPath 透传到 job 快照（回归「脚本任务脚本路径没同步到模板」）；
 * 2) 首次升级时，已存在的旧 prompt 版底座维护任务必须同步为新版 script（含 scriptPath）；
 * 3) 非首次（有 shadow）升级仍走三方合并，上游改 scriptPath 能同步。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const MAKE_RELEASE = path.join(ROOT, "tools/bh-base-update/make-release.mjs");
const APPLY_UPDATE = path.join(ROOT, "tools/bh-base-update/apply-update.mjs");
const NODE = process.execPath;
let passed = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
  passed++;
}
function write(root, rel, content) {
  const abs = path.join(root, ...rel.split("/"));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, "utf8");
}
function run(command, args, env = {}) {
  return spawnSync(NODE, [command, ...args], { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } });
}
function baseScaffold(root, version, jobsYaml, templatesYaml) {
  write(root, "README.md", `# blend-heart v${version}\n`);
  write(root, "AGENTS.md", "# AGENTS\n");
  write(root, "registry/packs.yaml", "packs: []\n");
  write(root, "control/batch/jobs.yaml", jobsYaml);
  write(root, "control/batch/platform-templates.yaml", templatesYaml);
  fs.cpSync(path.join(ROOT, ".opencode/lib"), path.join(root, ".opencode/lib"), { recursive: true });
}
function maintJobYaml(kind, scriptPath) {
  if (kind === "script") {
    return `jobs_version: 1\njobs:\n  - id: job-bh-base-notifications-custom\n    name: 底座通知 · 每1分钟拉取\n    enabled: true\n    kind: script\n    type: system-maintenance\n    schedule: "* * * * *"\n    maxRetries: 3\n    scriptPath: ${scriptPath}\n    sourceTemplateId: bh-pull-base-notifications\n`;
  }
  return `jobs_version: 1\njobs:\n  - id: job-bh-base-notifications-custom\n    name: 获取底座通知\n    enabled: true\n    kind: prompt\n    type: system-maintenance\n    exec: agent\n    agentId: build\n    schedule: "*/15 * * * *"\n    prompt: 使用消息池 Skill 获取底座通知。\n    sourceTemplateId: bh-pull-base-notifications\n`;
}
function templatesYaml(kind, scriptPath) {
  if (kind === "script") {
    return `version: 1\n\ntemplates:\n  - id: bh-pull-base-notifications\n    name: 获取底座通知\n    desc: 定时读取底座通知源并写入消息池\n    kind: script\n    type: system-maintenance\n    schedule: "* * * * *"\n    scope: base\n    distribution: git\n    reviewStatus: pending\n    lineageId: bh-pull-base-notifications\n    visibility: maintenance\n    notification:\n      mode: ingest\n      provider: base\n    scriptPath: ${scriptPath}\n`;
  }
  return `version: 1\n\ntemplates:\n  - id: bh-pull-base-notifications\n    name: 获取底座通知\n    desc: 定时读取底座通知源并写入消息池\n    kind: prompt\n    type: system-maintenance\n    agentId: build\n    schedule: "*/15 * * * *"\n    notification:\n      mode: ingest\n      provider: base\n    skillPaths:\n      - skills/hourly/bh-notification-pool\n    prompt: |\n      使用消息池 Skill 获取底座通知。\n`;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-template-merge-test-"));
const source = path.join(tmp, "source");
const target = path.join(tmp, "target");
const out = path.join(tmp, "out");
for (const d of [source, target, out]) fs.mkdirSync(d, { recursive: true });

try {
  const SCRIPT = "tools/bh-platform-sim/scripts/pull-platform-messages.mjs";
  baseScaffold(source, "1.0.0", maintJobYaml("script", SCRIPT), templatesYaml("script", SCRIPT));
  baseScaffold(target, "0.9.9", maintJobYaml("prompt"), templatesYaml("prompt"));

  const mk = run(MAKE_RELEASE, ["--out", out, "--version", "1.0.1"], { BH_BASE_ROOT: source });
  assert(mk.status === 0, `生成升级包失败：${mk.stdout}\n${mk.stderr}`);
  const zip = path.join(out, "bh-base-1.0.1.zip");

  const ap = run(APPLY_UPDATE, ["--package", zip, "--target", target, "--no-restart"]);
  assert(ap.status === 0, `首次升级失败：${ap.stdout}\n${ap.stderr}`);

  const tplLib = await import(`${pathToFileURL(path.join(target, ".opencode/lib/bh-batch-templates-lib.js")).href}?t=${Date.now()}`);
  const tpl = tplLib.resolveTemplate(target, "bh-pull-base-notifications");
  assert(tpl?.kind === "script", `首次升级未同步模板 kind=script（实际 ${tpl?.kind}）`);
  assert(tpl?.scriptPath === SCRIPT, `首次升级未同步模板 scriptPath（实际 ${tpl?.scriptPath}）`);
  assert(tpl?.prompt === undefined && tpl?.agentId === undefined, "合并后残留 prompt/agentId 等 prompt 字段");
  const snap = tplLib.jobSnapshotFromTemplate(target, "bh-pull-base-notifications");
  assert(snap.snapshot?.kind === "script" && snap.snapshot?.scriptPath === SCRIPT, "模板 job 快照丢失 scriptPath");

  const jobsLib = await import(`${pathToFileURL(path.join(target, ".opencode/lib/bh-batch-jobs-lib.js")).href}?t=${Date.now()}`);
  const job = jobsLib.getJob(target, "job-bh-base-notifications-custom");
  assert(job?.kind === "script", `首次升级未同步底座维护任务 kind=script（实际 ${job?.kind}）`);
  assert(job?.scriptPath === SCRIPT, `首次升级未同步底座维护任务 scriptPath（实际 ${job?.scriptPath}）`);

  // 非首次：上游改 scriptPath，本地未改 → 三方合并应同步
  const SCRIPT2 = "tools/bh-platform-sim/scripts/pull-platform-messages-v2.mjs";
  baseScaffold(source, "1.0.1", maintJobYaml("script", SCRIPT2), templatesYaml("script", SCRIPT2));
  const mk2 = run(MAKE_RELEASE, ["--out", out, "--version", "1.0.2", "--force"], { BH_BASE_ROOT: source });
  assert(mk2.status === 0, `生成 v1.0.2 失败：${mk2.stdout}\n${mk2.stderr}`);
  const ap2 = run(APPLY_UPDATE, ["--package", path.join(out, "bh-base-1.0.2.zip"), "--target", target, "--no-restart"]);
  assert(ap2.status === 0, `第二次升级失败：${ap2.stdout}\n${ap2.stderr}`);
  const tpl2 = tplLib.resolveTemplate(target, "bh-pull-base-notifications");
  assert(tpl2?.scriptPath === SCRIPT2, `三方合并未同步新 scriptPath（实际 ${tpl2?.scriptPath}）`);
  assert(jobsLib.getJob(target, "job-bh-base-notifications-custom")?.scriptPath === SCRIPT2, "三方合并未同步底座维护任务新 scriptPath");

  console.log(`test-base-update-template-merge: ALL PASS (${passed} assertions)`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
