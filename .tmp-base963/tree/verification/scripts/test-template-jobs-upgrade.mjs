#!/usr/bin/env node
/**
 * 模板任务升级包闭环验收：
 * 1) 默认生成不携带可选模板任务；
 * 2) --include-template-jobs 生成稳定 ID / 模板 ID / 哈希；
 * 3) 升级页面未勾选时不安装，勾选后只新增；
 * 4) 重复安装和本地修改均不覆盖。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readZip, extractEntry } from "../../tools/bh-base-update/lib/zip.mjs";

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
  return spawnSync(NODE, [command, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

function releaseJson(zipPath) {
  const buf = fs.readFileSync(zipPath);
  const entry = readZip(buf).find((x) => x.name === "bh-release.json");
  assert(entry, "升级包缺少 bh-release.json");
  return JSON.parse(extractEntry(buf, entry).toString("utf8"));
}

function makeFakeBase(root, version, jobsYaml) {
  write(root, "README.md", `# blend-heart v${version}\n`);
  write(root, "AGENTS.md", "# AGENTS\n");
  write(root, "registry/packs.yaml", "packs: []\n");
  write(root, "control/batch/jobs.yaml", jobsYaml);
  write(root, "control/batch/platform-templates.yaml", "version: 1\ntemplates: []\n");
  // 生成器只需要这两个轻量模块；应用阶段会将完整 lib 一起从发布包带入。
  fs.cpSync(path.join(ROOT, ".opencode/lib"), path.join(root, ".opencode/lib"), { recursive: true });
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-template-jobs-test-"));
const source = path.join(tmp, "source");
const target = path.join(tmp, "target");
const out = path.join(tmp, "out");
fs.mkdirSync(source, { recursive: true });
fs.mkdirSync(target, { recursive: true });
fs.mkdirSync(out, { recursive: true });

const templateJob = {
  id: "job-template-a",
  name: "模板生成任务 A",
  enabled: true,
  kind: "prompt",
  type: "system-maintenance",
  exec: "agent",
  schedule: "0 4 * * *",
  prompt: "模板任务提示词 A",
  agentId: "build",
  maxRetries: 0,
  sourceTemplateId: "tpl-platform-a",
  notification: { mode: "ingest", provider: "base" },
};
const sourceJobs = `jobs_version: 1\njobs:\n  - id: job-template-a\n    name: 模板生成任务 A\n    enabled: true\n    kind: prompt\n    type: system-maintenance\n    exec: agent\n    schedule: "0 4 * * *"\n    prompt: 模板任务提示词 A\n    agentId: build\n    maxRetries: 0\n    sourceTemplateId: tpl-platform-a\n    notification:\n      mode: ingest\n      provider: base\n`;
makeFakeBase(source, "1.0.0", sourceJobs);

try {
  const plain = run(MAKE_RELEASE, ["--out", out, "--version", "1.0.1"], { BH_BASE_ROOT: source });
  assert(plain.status === 0, `默认生成失败：${plain.stdout}\n${plain.stderr}`);
  const plainZip = path.join(out, "bh-base-1.0.1.zip");
  const plainRelease = releaseJson(plainZip);
  assert(plainRelease.template_jobs_included === false, "默认发布包不应声明携带模板任务");
  assert((plainRelease.template_jobs || []).length === 0, "默认发布包不应携带模板任务清单");

  const withJobs = run(MAKE_RELEASE, ["--out", out, "--version", "1.0.2", "--include-template-jobs"], { BH_BASE_ROOT: source });
  assert(withJobs.status === 0, `带模板任务生成失败：${withJobs.stdout}\n${withJobs.stderr}`);
  const jobsZip = path.join(out, "bh-base-1.0.2.zip");
  const jobsRelease = releaseJson(jobsZip);
  assert(jobsRelease.template_jobs_included === true, "带入开关未记录");
  assert(jobsRelease.template_jobs.length === 1, "模板任务清单数量不正确");
  const entry = jobsRelease.template_jobs[0];
  assert(entry.id === templateJob.id, "模板任务稳定 ID 不正确");
  assert(entry.templateId === templateJob.sourceTemplateId, "模板来源 ID 未透传");
  assert(/^[a-f0-9]{64}$/.test(entry.contentHash), "模板任务内容哈希不正确");

  const fresh = run(APPLY_UPDATE, ["--package", jobsZip, "--target", target, "--fresh", "--no-restart"]);
  assert(fresh.status === 0, `首次升级失败：${fresh.stdout}\n${fresh.stderr}`);
  const jobsLib = await import(`${pathToFileURL(path.join(target, ".opencode/lib/bh-batch-jobs-lib.js")).href}?verify=${Date.now()}`);
  assert(!jobsLib.getJob(target, templateJob.id), "未勾选安装时不应写入模板任务");

  const install = run(APPLY_UPDATE, ["--package", jobsZip, "--target", target, "--include-template-jobs", "--no-restart"]);
  assert(install.status === 0, `勾选模板任务安装失败：${install.stdout}\n${install.stderr}`);
  const installed = jobsLib.getJob(target, templateJob.id);
  assert(installed?.sourceTemplateId === templateJob.sourceTemplateId, "模板任务未写入或来源丢失");
  assert(installed?.prompt === templateJob.prompt, "模板任务内容不正确");

  const repeat = run(APPLY_UPDATE, ["--package", jobsZip, "--target", target, "--include-template-jobs", "--no-restart"]);
  assert(repeat.status === 0, `重复安装不应失败：${repeat.stdout}\n${repeat.stderr}`);
  const edited = jobsLib.upsertJob(target, { ...installed, prompt: "本地已修改的提示词" });
  assert(edited?.ok === true, "测试用本地修改写入失败");
  const preserve = run(APPLY_UPDATE, ["--package", jobsZip, "--target", target, "--include-template-jobs", "--no-restart"]);
  assert(preserve.status === 0, `本地修改保护重试失败：${preserve.stdout}\n${preserve.stderr}`);
  assert(jobsLib.getJob(target, templateJob.id)?.prompt === "本地已修改的提示词", "重复升级覆盖了本地修改");

  console.log(`test-template-jobs-upgrade: ALL PASS (${passed} assertions)`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
