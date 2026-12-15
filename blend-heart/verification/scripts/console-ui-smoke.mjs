#!/usr/bin/env node
/**
 * 控制台 UI 冒烟：逐页导航 + 截图 + 控制台报错采集（Playwright + 系统 Chrome）
 * 用法: node verification/scripts/console-ui-smoke.mjs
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

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const PAGES = [
  { route: "/", name: "home-redirect", expect: "研发任务" },
  { route: "/pack/topics", name: "topics", expect: "研发任务" },
  { route: "/requirements", name: "requirements", expect: "需求管理" },
  { route: "/requirements/CTT449/P674780", name: "requirement-detail", expect: "商品下架通知" },
  { route: "/batch/templates", name: "templates", expect: "任务模板" },
  { route: "/batch/jobs", name: "jobs", expect: "我的任务" },
  { route: "/batch/runs", name: "runs", expect: "执行历史" },
  { route: "/batch/supervisor", name: "supervisor", expect: "融融监看" },
  { route: "/agent/companion", name: "companion", expect: "融融助手" },
  { route: "/config/packs", name: "packs", expect: "pack" },
  { route: "/config/load", name: "load", expect: "加载配置" },
  { route: "/config/skills", name: "skills", expect: "Skills" },
  { route: "/config/platform", name: "platform", expect: "平台能力" },
  { route: "/config/systems", name: "systems", expect: "系统仓库" },
  { route: "/config/doctor", name: "doctor", expect: "健康检查" },
  { route: "/help/usage", name: "usage", expect: "使用说明" },
  { route: "/help/arch", name: "arch", expect: "架构图" },
  { route: "/batch/jobs/new", name: "job-new", expect: "新建任务" },
  { route: "/batch/templates/new", name: "template-new", expect: "新建模板" },
];

const errors = [];
const results = [];

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});

for (const width of [1920, 1366, 1280]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on("console", (m) => {
    if (m.type() === "error") pageErrors.push(`console: ${m.text().slice(0, 240)}`);
  });
  page.on("pageerror", (e) => pageErrors.push(`pageerror: ${String(e).slice(0, 240)}`));
  page.on("requestfailed", (r) => {
    pageErrors.push(`reqfail: ${r.url().slice(0, 200)} -> ${r.failure()?.errorText || ""}`);
  });

  for (const p of PAGES) {
    const t0 = Date.now();
    try {
      await page.goto(BASE + p.route, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForTimeout(800);
      const bodyText = (await page.locator("body").innerText().catch(() => "")) || "";
      const h2 = await page.locator(".header h2").innerText().catch(() => "");
      const blank = bodyText.trim().length < 20;
      const expectOk = bodyText.includes(p.expect);
      const shot = `${p.name}-${width}.png`;
      await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
      results.push({
        route: p.route,
        name: p.name,
        width,
        ms: Date.now() - t0,
        h2,
        blank,
        expectOk,
        bodyLen: bodyText.length,
      });
    } catch (e) {
      results.push({ route: p.route, name: p.name, width, error: String(e).slice(0, 200) });
    }
  }
  if (pageErrors.length) errors.push({ width, pageErrors });
  await ctx.close();
}

await browser.close();

fs.writeFileSync(
  path.join(OUT, "summary.json"),
  JSON.stringify({ results, errors }, null, 2),
  "utf8",
);

let fail = 0;
for (const r of results) {
  if (r.error || r.blank) {
    fail++;
    console.log(`✗ ${r.name}@${r.width} ${r.error || "blank"}`);
  } else if (!r.expectOk) {
    fail++;
    console.log(`✗ ${r.name}@${r.width} 缺少预期文本「${r.expect}」`);
  } else {
    console.log(`✓ ${r.name}@${r.width} ${r.ms}ms h2=${r.h2 || "-"}`);
  }
}
console.log(`\nerrors: ${errors.length ? JSON.stringify(errors, null, 2) : "none"}`);
console.log(`screenshots: ${fs.readdirSync(OUT).filter((f) => f.endsWith(".png")).length}`);
process.exit(fail ? 1 : 0);
