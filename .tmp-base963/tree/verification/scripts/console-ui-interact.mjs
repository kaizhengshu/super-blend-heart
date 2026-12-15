#!/usr/bin/env node
/**
 * 控制台 UI 交互联动实测：
 * 1) 新建任务页：融融监看开关 → 问询提示词隐藏 / forceComplete 开关出现；保存后 API 核对落库
 * 2) 我的任务/执行历史：批量删除确认框出现
 * 3) 执行详情：打开一条 run 详情核对报告/提示
 * 用法: node verification/scripts/console-ui-interact.mjs
 */
import { chromium } from "../node_modules/playwright/index.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "verification/reports/console-ui");
const BASE = process.env.CONSOLE_URL || "http://127.0.0.1:8787";
const CHROME =
  process.env.CHROME_PATH ||
  "C:/Program Files/Google/Chrome/Application/chrome.exe";
fs.mkdirSync(OUT, { recursive: true });

let fail = 0;
const rows = [];
function ok(name, cond, extra = "") {
  rows.push({ name, pass: !!cond, extra: String(extra).slice(0, 200) });
  console.log(`${cond ? "✓" : "✗"} ${name}${extra ? "  " + extra : ""}`);
  if (!cond) fail++;
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });

// ── 1. 新建任务页联动 ──
await page.goto(BASE + "/batch/jobs/new", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(800);

const askVisibleInitially = await page
  .locator(".el-form-item")
  .filter({ has: page.locator(".el-form-item__label", { hasText: /^问询提示词/ }) })
  .first()
  .isVisible()
  .catch(() => false);
ok("J7a 默认显示问询提示词", askVisibleInitially === true);

// 打开融融监看
const supSwitch = page.locator(".el-form-item", { hasText: "融融监看" }).first().locator(".el-switch");
await supSwitch.click();
await page.waitForTimeout(400);
const askVisibleAfterOn = await page
  .locator(".el-form-item")
  .filter({ has: page.locator(".el-form-item__label", { hasText: /^问询提示词/ }) })
  .first()
  .isVisible()
  .catch(() => false);
ok("J7b 开监看后问询提示词隐藏", askVisibleAfterOn === false);

const forceCompleteVisible = await page
  .locator(".el-form-item", { hasText: "必须完成" })
  .first()
  .isVisible()
  .catch(() => false);
ok("J8a forceComplete 开关出现", forceCompleteVisible === true);

// 打开 forceComplete
await page
  .locator(".el-form-item", { hasText: "必须完成" })
  .first()
  .locator(".el-switch")
  .click();
await page.waitForTimeout(200);

// 关回监看 → 问询恢复
await supSwitch.click();
await page.waitForTimeout(400);
const askVisibleAfterOff = await page
  .locator(".el-form-item")
  .filter({ has: page.locator(".el-form-item__label", { hasText: /^问询提示词/ }) })
  .first()
  .isVisible()
  .catch(() => false);
ok("J7c 关回监看问询提示词恢复", askVisibleAfterOff === true);
// 再开回（保存用）
await supSwitch.click();
await page.waitForTimeout(300);

// 填表并保存
const uid = Date.now().toString(36);
const jobName = `UI交互任务-${uid}`;
// schedule 与 prompt 按 label 定位
const labelFor = async (text) => {
  const item = page.locator(".el-form-item").filter({
    has: page.locator(".el-form-item__label", { hasText: new RegExp(`^${text}$`) }),
  });
  return item.locator("input.el-input__inner, textarea.el-textarea__inner").first();
};
await (await labelFor("名称")).fill(jobName);
await (await labelFor("Cron")).fill("0 0 31 2 *");
await (await labelFor("提示词")).fill("UI交互测试：说明已完成即可，不要改文件。");

await page.getByRole("button", { name: /保存/ }).first().click();
await page.waitForTimeout(1500);

// API 核对落库
const res = await fetch(BASE + "/api/v1/batch/jobs?limit=100");
const jobs = (await res.json()).jobs || [];
const created = jobs.find((x) => x.name === jobName);
ok(
  "J8b forceComplete 落库",
  Boolean(created?.supervisor?.enabled) && created?.supervisor?.forceComplete === true,
  JSON.stringify(created?.supervisor || {}),
);
ok("J1 UI 新建任务成功", Boolean(created?.id), created?.id || "");

// 清理：删除该任务
if (created?.id) {
  const del = await fetch(`${BASE}/api/v1/batch/jobs/${created.id}`, { method: "DELETE" });
  ok("J10 清理测试任务", del.status === 200);
}

// ── 2. 批量删除确认框 ──
await page.goto(BASE + "/batch/runs", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(800);
const firstRow = page.locator(".el-table__body tr").first();
if ((await firstRow.count()) > 0) {
  await firstRow.locator(".el-checkbox").first().click().catch(() => {});
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: /批量删除/ }).first().click();
  await page.waitForTimeout(500);
  const confirmBox = await page.locator(".el-message-box").isVisible().catch(() => false);
  ok("H3 执行历史批量删除有确认框", confirmBox === true);
  if (confirmBox) {
    await page
      .locator(".el-message-box__btns button")
      .filter({ hasText: /取消|Cancel/ })
      .first()
      .click();
    await page.waitForTimeout(300);
  }
} else {
  ok("H3 执行历史批量删除有确认框", false, "无数据行");
}

await page.goto(BASE + "/batch/jobs", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(800);
const jobRow = page.locator(".el-table__body tr").first();
if ((await jobRow.count()) > 0) {
  await jobRow.locator(".el-checkbox").first().click().catch(() => {});
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: /批量删除/ }).first().click();
  await page.waitForTimeout(500);
  const confirmBox = await page.locator(".el-message-box").isVisible().catch(() => false);
  ok("J6 任务批量删除有确认框", confirmBox === true);
  if (confirmBox) {
    await page
      .locator(".el-message-box__btns button")
      .filter({ hasText: /取消|Cancel/ })
      .first()
      .click();
  }
} else {
  ok("J6 任务批量删除有确认框", false, "无数据行");
}

// ── 3. 执行详情 ──
const runsRes = await fetch(BASE + "/api/v1/batch/runs?limit=50");
const runs = (await runsRes.json()).runs || [];
const detailRun = runs.find((r) => String(r.status) === "success") || runs[0];
if (detailRun) {
  await page.goto(BASE + `/batch/runs/${detailRun.id}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1200);
  const hasReport = await page.locator(".rd-block").first().isVisible().catch(() => false);
  const hasRunId = (await page.locator("body").innerText()).includes(detailRun.id);
  ok("H5 详情页报告+runId", hasReport && hasRunId, detailRun.id);
  await page.screenshot({ path: path.join(OUT, `run-detail-${detailRun.status}.png`) });
} else {
  ok("H5 详情页报告+runId", false, "无 run 数据");
}

await browser.close();
fs.writeFileSync(
  path.join(OUT, "interact.json"),
  JSON.stringify({ rows, fail }, null, 2),
  "utf8",
);
console.log(`\nFAIL=${fail}/${rows.length}`);
process.exit(fail ? 1 : 0);
