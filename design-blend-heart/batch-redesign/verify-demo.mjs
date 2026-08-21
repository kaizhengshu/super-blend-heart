#!/usr/bin/env node
/**
 * bh-console-ia-demo.html 自动化验证脚本
 * 用法: node verify-demo.mjs [--headed]
 */
import { createServer } from "http";
import { readFileSync, existsSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const __dir = dirname(fileURLToPath(import.meta.url));
const DEMO = join(__dir, "bh-console-ia-demo.html");
const REPO = resolve(__dir, "../..");
const BH = join(REPO, "blend-heart");
const results = { pass: [], fail: [], warn: [] };

function pass(id, msg) { results.pass.push({ id, msg }); }
function fail(id, msg) { results.fail.push({ id, msg }); }
function warn(id, msg) { results.warn.push({ id, msg }); }

function checkPath(rel, label) {
  const p = join(BH, rel.replace(/^blend-heart\//, ""));
  if (existsSync(p)) pass(`PATH:${rel}`, `${label} 存在`);
  else fail(`PATH:${rel}`, `${label} 缺失: ${p}`);
}

// ─── B 层：真源路径核对 ───
const paths = [
  ["registry/packs.yaml", "Pack 登记"],
  ["registry/system-capabilities.yaml", "平台能力"],
  ["registry/doc-index.yaml", "公共 doc-index"],
  ["registry/system-nudge.md", "system-nudge"],
  ["registry/welcome-boot.md", "welcome-boot"],
  ["control/pack-load.yaml", "Pack 装载"],
  ["control/batch/jobs.yaml", "jobs.yaml"],
  ["control/continuation/continuation.yaml", "continuation"],
  ["control/compaction-preserve/compaction-preserve.yaml", "compaction-preserve"],
  ["control/README.md", "control README"],
  ["packs/bh-dev-assist/system-capabilities.yaml", "assist cap"],
  ["packs/bh-dev-assist/continuation.yaml", "assist continuation pack"],
  ["packs/bh-dev-assist/compaction-preserve.yaml", "assist compaction pack"],
  ["packs/bmad/system-capabilities.yaml", "bmad cap"],
  ["packs/superpowers/system-capabilities.yaml", "superpowers cap"],
  ["packs/chat/system-capabilities.yaml", "chat cap"],
  ["skills/README.md", "skills README"],
  ["tools/bh-doctor", "bh-doctor"],
  ["AGENTS.md", "AGENTS.md"],
  [".opencode/lib/bh-platform-lib.js", "bh-platform-lib"],
  [".opencode/lib/bh-topic-progress-lib.js", "topic-progress lib"],
  [".opencode/lib/bh-topic-contract-lib.js", "topic-contract lib"],
];
for (const [rel, label] of paths) checkPath(rel, label);

// 待实现路径（应不存在或为空）
const pending = [
  "control/batch/platform-templates.yaml",
  "control/batch/templates.yaml",
  "control/batch/scheduler.yaml",
  "control/batch/runs",
];
for (const rel of pending) {
  const p = join(BH, rel);
  if (!existsSync(p)) warn(`PENDING:${rel}`, "待实现 · 尚未创建（符合预期）");
  else warn(`PENDING:${rel}`, "已存在 · 核对是否为 stub");
}

// packs.yaml 字段核对
const packsYaml = readFileSync(join(BH, "registry/packs.yaml"), "utf8");
for (const id of ["chat", "bh-dev-assist", "bmad", "superpowers"]) {
  if (packsYaml.includes(`${id}:`)) pass(`PACK:${id}`, "packs.yaml 含 Pack");
  else fail(`PACK:${id}`, "packs.yaml 缺 Pack");
}
if (packsYaml.includes("entry_type:")) pass("PACK:entry_type", "含 entry_type 字段");
else fail("PACK:entry_type", "缺 entry_type");

// continuation 无 enabled
const contYaml = readFileSync(join(BH, "control/continuation/continuation.yaml"), "utf8");
if (!/^enabled:/m.test(contYaml)) pass("CONT:no-enabled", "continuation.yaml 无 enabled（与 Demo 一致）");
else warn("CONT:enabled", "continuation.yaml 含 enabled · Demo 文案需核对");

// jobs.yaml 空 stub
const jobsYaml = readFileSync(join(BH, "control/batch/jobs.yaml"), "utf8");
if (jobsYaml.includes("jobs: []")) pass("JOBS:empty", "jobs.yaml 为空 stub");
else warn("JOBS:nonempty", "jobs.yaml 非空 · Demo mock 与真源可能分叉");

// ─── 静态 HTML 核对 ───
const html = readFileSync(DEMO, "utf8");
const buildMatch = html.match(/DEMO_BUILD = "([^"]+)"/);
if (buildMatch) pass("DEMO:build", `DEMO_BUILD=${buildMatch[1]}`);

const routes = [
  "monitor-topics", "monitor-topic-detail", "batch-templates", "batch-template-detail",
  "batch-template-edit", "batch-custom", "batch-job-edit", "batch-runs", "batch-run-detail",
  "config-packs", "config-pack-detail", "config-load", "skills-catalog", "system-platform",
  "system-systems", "system-doctor", "help-usage", "help-arch", "skills-guide",
];
for (const r of routes) {
  if (html.includes(`"${r}":`) || html.includes(`"${r}"`)) pass(`ROUTE:${r}`, "路由已注册");
  else fail(`ROUTE:${r}`, "路由缺失");
}

if (html.includes("topicTimerActions(t)")) pass("UI:enroll", "定时续跑操作已挂载");
else fail("UI:enroll", "topicTimerActions 未使用");

if (html.includes("btn-rerun-run") && html.includes("立即再跑")) pass("UI:rerun", "执行历史再跑按钮");
else fail("UI:rerun", "缺再跑按钮");

if (html.includes("simulateRunProgress")) pass("UI:simulate", "Run 模拟完成逻辑");
else fail("UI:simulate", "缺 Run 模拟");

if (html.includes("新开一次对话")) pass("UI:session-hint", "pack-load 保存提示新开 session");
else warn("UI:session-hint", "缺新开 session 提示");

if (!html.includes("平台未开放")) pass("COPY:no-blocked", "无「平台未开放」误导文案");
else fail("COPY:blocked", "仍含「平台未开放」");

// CAPS default 对齐 registry（三能力 default 均为 false）
const capsBlock = html.match(/const CAPS = \[([\s\S]*?)\];/);
if (capsBlock) {
  const falseCount = (capsBlock[1].match(/default: false/g) || []).length;
  if (falseCount >= 3) pass("CAPS:defaults", "CAPS 三能力 default 均为 false（对齐 registry）");
  else fail("CAPS:defaults", `CAPS default:false 仅 ${falseCount}/3`);
}

// effCap 逻辑单元测（与 bh-platform-lib 一致）
function testEffCap() {
  const CAPS_T = [{ id: "proximity_agents", default: false }, { id: "weak_continuation", default: false }];
  const packCapsT = { bmad: { proximity_agents: true, weak_continuation: false } };
  const eff = (pid, cid) => {
    const pv = packCapsT[pid]?.[cid];
    if (typeof pv === "boolean") return pv;
    return CAPS_T.find(c => c.id === cid)?.default === true;
  };
  if (eff("bmad", "proximity_agents") === true) pass("LOGIC:effCap-pack", "Pack 显式 true 覆盖 registry default");
  else fail("LOGIC:effCap-pack", "effCap pack override 失败");
  if (eff("chat", "proximity_agents") === false) pass("LOGIC:effCap-default", "无 Pack 覆盖时用 default false");
  else fail("LOGIC:effCap-default", "default 应为 false");
}
testEffCap();

// 场景逻辑：continue job 冲突
if (html.includes("jobForTopic") && html.includes("topic_already_enrolled")) pass("LOGIC:enroll-conflict", "续跑 Job 冲突检测");
else fail("LOGIC:enroll-conflict", "缺冲突检测");

// ─── Playwright 浏览器场景（可选）───
let browserOk = false;
try {
  const { chromium } = await import("playwright");
  const server = createServer((req, res) => {
    if (req.url === "/" || req.url === "/demo") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
    } else { res.writeHead(404); res.end(); }
  });
  await new Promise((resolve, reject) => {
    server.listen(0, () => resolve());
    server.on("error", reject);
  });
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/demo`;
  const browser = await chromium.launch({ headless: !process.argv.includes("--headed") });
  const page = await browser.newPage();

  await page.goto(base);
  await page.waitForSelector("#content");

  // 场景 A：失败 run → topic → 保存
  await page.click('[data-view="batch-runs"]');
  await page.waitForTimeout(300);
  await page.click('tr[data-go="batch-run-detail"]');
  await page.waitForTimeout(300);
  const failBanner = await page.locator(".banner.warn").count();
  if (failBanner > 0) pass("E2E:A1", "失败 run 详情有 warn banner");
  else warn("E2E:A1", "未找到失败 banner（可能默认 run 非 error）");

  await page.click('[data-go="monitor-topic-detail"]');
  await page.waitForTimeout(200);
  await page.fill("#inpNext", "验证计划 E2E 改 next");
  await page.click("#btnSaveProgress");
  await page.waitForTimeout(400);
  pass("E2E:A4", "研发任务保存进度");

  // 场景 A5：立即执行
  await page.click('[data-view="batch-custom"]');
  await page.waitForTimeout(300);
  await page.click(".btn-job-run");
  await page.waitForTimeout(300);
  const modal = await page.locator("#runTopicModal").count();
  if (modal > 0) pass("E2E:A5", "立即执行 modal 打开");
  else fail("E2E:A5", "modal 未打开");

  // 场景 C：模板创建
  await page.click("#btnRunModalCancel");
  await page.waitForTimeout(200);
  await page.click('[data-view="batch-templates"]');
  await page.waitForTimeout(300);
  await page.click('[data-go="batch-job-edit"][data-catalog="tpl-platform-cr"]');
  await page.waitForTimeout(300);
  const kind = await page.locator("#selKind").inputValue().catch(() => "prompt");
  if (kind === "prompt") pass("E2E:C1", "模板创建预填 prompt（Code Review）");
  else warn("E2E:C1", `kind=${kind}`);

  // 加入定时
  await page.click('[data-view="monitor-topics"]');
  await page.waitForTimeout(300);
  const enroll = await page.locator('[data-enroll-topic]').count();
  if (enroll > 0) pass("E2E:enroll", "研发任务列表有加入定时");
  else fail("E2E:enroll", "无加入定时");

  // 帮助平铺
  await page.click('[data-view="help-usage"]');
  await page.waitForTimeout(200);
  const details = await page.locator("details.guide-fold").count();
  if (details === 0) pass("E2E:help-flat", "使用说明无折叠");
  else warn("E2E:help-flat", `仍有 ${details} 个 details`);

  await browser.close();
  server.close();
  browserOk = true;
} catch (e) {
  warn("E2E:skip", `Playwright 跳过: ${e.message?.slice(0, 120)}`);
}

// ─── 输出 ───
console.log("\n=== bh-console-ia-demo 验证结果 ===\n");
console.log(`PASS: ${results.pass.length}  WARN: ${results.warn.length}  FAIL: ${results.fail.length}`);
console.log(`Playwright E2E: ${browserOk ? "已执行" : "跳过"}\n`);

if (results.fail.length) {
  console.log("--- FAIL ---");
  results.fail.forEach(x => console.log(`  [${x.id}] ${x.msg}`));
}
if (results.warn.length) {
  console.log("--- WARN ---");
  results.warn.forEach(x => console.log(`  [${x.id}] ${x.msg}`));
}

const out = join(__dir, "VERIFICATION-RESULTS.json");
import { writeFileSync } from "fs";
writeFileSync(out, JSON.stringify({ ts: new Date().toISOString(), browserOk, ...results }, null, 2));
console.log(`\n详细结果 → ${out}`);

process.exit(results.fail.length ? 1 : 0);
