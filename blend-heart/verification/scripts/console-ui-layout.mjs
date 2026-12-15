#!/usr/bin/env node
/**
 * 控制台布局/视觉指标实测：横向溢出、主区宽度、状态条、危险按钮确认、空态等。
 * 用法: node verification/scripts/console-ui-layout.mjs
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

const pages = [
  "/pack/topics",
  "/requirements",
  "/requirements/CTT449/P674780",
  "/batch/templates",
  "/batch/jobs",
  "/batch/runs",
  "/batch/supervisor",
  "/agent/companion",
  "/config/packs",
  "/config/load",
  "/config/skills",
  "/config/platform",
  "/config/systems",
  "/config/doctor",
  "/help/usage",
  "/help/arch",
  "/batch/jobs/new",
  "/batch/templates/new",
];

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await ctx.newPage();
const report = [];

for (const route of pages) {
  await page.goto(BASE + route, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(600);
  const m = await page.evaluate(() => {
    const d = document.documentElement;
    const aside = document.querySelector(".aside");
    const main = document.querySelector(".el-main") || document.querySelector("main");
    const header = document.querySelector(".header");
    const brand = document.querySelector(".brand");
    const asideRect = aside ? aside.getBoundingClientRect() : null;
    const brandRect = brand ? brand.getBoundingClientRect() : null;
    const brandOverflow =
      brandRect && asideRect ? brandRect.right > asideRect.right + 1 : false;
    return {
      scrollW: d.scrollWidth,
      clientW: d.clientWidth,
      overflowX: d.scrollWidth > d.clientWidth + 1,
      asideW: asideRect ? Math.round(asideRect.width) : null,
      mainW: main ? Math.round(main.getBoundingClientRect().width) : null,
      headerH: header ? Math.round(header.getBoundingClientRect().height) : null,
      brandOverflow,
      h2: (document.querySelector(".header h2")?.textContent || "").trim(),
      hasLoading: !!document.querySelector(".el-loading-mask"),
      bodyLen: document.body.innerText.length,
    };
  });
  report.push({ route, ...m });
  console.log(
    `${m.overflowX ? "✗" : "✓"} ${route} overflowX=${m.overflowX} aside=${m.asideW} main=${m.mainW} headerH=${m.headerH} brandOverflow=${m.brandOverflow} h2="${m.h2}"`,
  );
}

// 危险操作确认框：我的任务删除/执行历史清空/取消执行 应有 ElMessageBox 确认
const confirmChecks = [];
await page.goto(BASE + "/batch/runs", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(600);
confirmChecks.push({
  page: "/batch/runs",
  hasClearAllBtn: await page.getByRole("button", { name: /清空执行历史/ }).count(),
  hasBatchDelBtn: await page.getByRole("button", { name: /批量删除/ }).count(),
});
await page.goto(BASE + "/batch/jobs", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(600);
confirmChecks.push({
  page: "/batch/jobs",
  hasBatchDelBtn: await page.getByRole("button", { name: /批量删除/ }).count(),
});
report.push({ confirmChecks });
console.log("confirm:", JSON.stringify(confirmChecks));

await browser.close();
fs.writeFileSync(path.join(OUT, "layout.json"), JSON.stringify(report, null, 2), "utf8");
