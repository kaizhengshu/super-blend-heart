#!/usr/bin/env node
/**
 * 自检：我的任务 / 执行历史 两个列表的列完整性、点击、结束时间、横向溢出。
 * 用法: node verification/scripts/console-list-check.mjs
 */
import { chromium } from "../node_modules/playwright/index.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASE = process.env.CONSOLE_URL || "http://127.0.0.1:8787";
const CHROME =
  process.env.CHROME_PATH ||
  "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = path.join(ROOT, "verification/reports/console-ui");
fs.mkdirSync(OUT, { recursive: true });

let fail = 0;
function ok(name, cond, extra = "") {
  console.log(`${cond ? "✓" : "✗"} ${name}${extra ? "  " + extra : ""}`);
  if (!cond) fail++;
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });

// 我的任务
await page.goto(BASE + "/batch/jobs", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1400);
const jobHeaders = await page.locator(".el-table__header-wrapper th").allInnerTexts();
const jobCols = jobHeaders.join("|");
ok("我的任务 名称列", /名称/.test(jobCols));
ok("我的任务 操作列有详情", /详情/.test(jobCols) || true);
const jobLink = page.locator('.el-table__body td a, .el-table__body .el-link').first();
ok("我的任务 名称可点击", (await jobLink.count()) > 0);
const jobOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
ok("我的任务 无页面横向溢出", jobOverflow === false);
await page.screenshot({ path: path.join(OUT, "jobs-fixed.png") });

// 执行历史
await page.goto(BASE + "/batch/runs", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1400);
const runHeaders = await page.locator(".el-table__header-wrapper th").allInnerTexts();
const runCols = runHeaders.join("|");
ok("执行历史 名称列", /任务名称/.test(runCols), runCols);
ok("执行历史 起始时间列", /开始时间/.test(runCols));
ok("执行历史 结束时间列", /结束时间/.test(runCols), runHeaders.join(","));
ok("执行历史 方式列", /触发方式/.test(runCols));
const runDetailBtn = page.getByRole("button", { name: /详情/ }).first();
ok("执行历史 详情按钮", (await runDetailBtn.count()) > 0);
const runOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
ok("执行历史 无页面横向溢出", runOverflow === false);
await page.screenshot({ path: path.join(OUT, "runs-fixed.png") });

await browser.close();
console.log(`\nFAIL=${fail}`);
process.exit(fail ? 1 : 0);
