#!/usr/bin/env node
/**
 * P6 bh-web Playwright E2E — 19 路由冒烟 + 关键交互
 * 前置：cd blend-heart/bh-web && npm run build
 * 运行：cd blend-heart && node verification/scripts/test-p6-web-e2e.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WEB_DIST = path.join(ROOT, "bh-web/dist/index.html");
const PORT = 18792;
const BASE = `http://127.0.0.1:${PORT}`;

/** @type {import('node:child_process').ChildProcess | null} */
let proc = null;
const fails = [];
const ok = (n, c) => (c ? console.log("  ✓", n) : (console.log("  ✗", n), fails.push(n)));

async function startApi() {
  return new Promise((resolve, reject) => {
    proc = spawn(process.execPath, ["tools/bh-console-api/index.mjs", "--port", String(PORT)], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    proc.stdout?.on("data", (d) => {
      out += d;
      if (out.includes("listening")) resolve();
    });
    proc.on("error", reject);
    setTimeout(() => reject(new Error("api start timeout")), 12000);
  });
}

/** @param {import('playwright').Page} page @param {string} route @param {string} title */
async function visit(page, route, title) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.goto(BASE + route, { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(400);
  const h2 = await page.locator(".header h2, header h2, .el-header h2").first().textContent().catch(() => "");
  const titleOk = (h2 || "").includes(title);
  const noErr = errors.length === 0;
  return titleOk && noErr;
}

async function main() {
  console.log("test-p6-web-e2e\n");

  if (!fs.existsSync(WEB_DIST)) {
    console.error("missing bh-web/dist — run: cd bh-web && npm run build");
    process.exit(1);
  }

  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch (e) {
    console.error("playwright not installed:", e.message);
    console.error("run: npm install playwright (from blend-heart or repo root)");
    process.exit(1);
  }

  await startApi();
  await new Promise((r) => setTimeout(r, 400));

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

  const routes = [
    ["/pack/topics", "研发任务"],
    ["/batch/templates", "任务模板"],
    ["/batch/jobs", "我的任务"],
    ["/batch/runs", "执行历史"],
    ["/config/packs", "pack列表"],
    ["/config/load", "加载配置"],
    ["/config/skills", "Skills"],
    ["/config/platform", "平台能力"],
    ["/config/systems", "系统仓库"],
    ["/config/doctor", "健康检查"],
    ["/help/usage", "使用说明"],
    ["/help/arch", "架构图"],
  ];

  for (const [route, title] of routes) {
    ok(`ROUTE ${route}`, await visit(page, route, title));
  }

  // 研发任务列表有数据
  await page.goto(BASE + "/pack/topics", { waitUntil: "networkidle" });
  const topicRows = await page.locator(".el-table__body tbody tr").count();
  ok("UI pack topics rows > 0", topicRows > 0);

  // 新建任务页含填写指导
  await page.goto(BASE + "/batch/jobs/new", { waitUntil: "networkidle" });
  const jobNewBody = await page.locator("body").innerText();
  ok(
    "UI job edit hints",
    jobNewBody.includes("留空 = 新 Pack 任务") || jobNewBody.includes("填写研发Id"),
  );

  // 研发详情（有 topic 时）
  const topicsRes = await fetch(`${BASE}/api/v1/pack/topics?limit=1`);
  const topicsBody = await topicsRes.json();
  const firstId = topicsBody.topics?.[0]?.id;
  if (firstId) {
    ok("ROUTE /pack/topics/:id", await visit(page, `/pack/topics/${encodeURIComponent(firstId)}`, "研发任务详情"));
    await page.goto(BASE + `/pack/topics/${encodeURIComponent(firstId)}`, { waitUntil: "networkidle" });
    const enrollBtn = await page.getByRole("button", { name: /加入定时|查看定时/ }).count();
    ok("UI enroll button", enrollBtn > 0);
  } else {
    ok("ROUTE /pack/topics/:id", true);
    console.log("  (skip detail — no topics)");
  }

  // 模板页 Code Review
  await page.goto(BASE + "/batch/templates", { waitUntil: "networkidle" });
  ok("UI Code Review tpl", (await page.locator("text=Code Review").count()) > 0);

  // 任务页新建按钮
  await page.goto(BASE + "/batch/jobs", { waitUntil: "networkidle" });
  ok("UI new job btn", (await page.getByRole("button", { name: "新建定时任务" }).count()) > 0);

  // 设置 pack-load
  await page.goto(BASE + "/config/load", { waitUntil: "networkidle" });
  ok("UI pack-load form", (await page.locator("text=当前 Pack").count()) > 0);

  // Pack 配置详情（Demo 三 Tab）
  ok("ROUTE /config/packs/:id", await visit(page, "/config/packs/bh-dev-assist", "配置详情"));
  await page.goto(BASE + "/config/packs/bh-dev-assist", { waitUntil: "networkidle" });
  ok("UI pack detail tabs", (await page.locator("text=参考文档管理").count()) > 0);
  ok("UI pack info tree", (await page.locator("text=登记层（底座共用）").count()) > 0);
  await page.getByRole("tab", { name: "能力详情" }).click();
  ok("UI pack cap table", (await page.locator("text=实际运行").count()) > 0);
  await page.getByRole("tab", { name: "参考文档管理" }).click();
  ok("UI pack doc-index scope", (await page.locator("text=生效 ·").count()) > 0);

  // 帮助术语速查
  await page.goto(BASE + "/help/usage", { waitUntil: "networkidle" });
  ok("UI help usage", (await page.locator("text=定时续跑").count()) > 0);
  ok("UI help glossary", (await page.locator("text=术语速查").count()) > 0);

  // 侧栏三节
  await page.goto(BASE + "/pack/topics", { waitUntil: "networkidle" });
  ok("UI nav 做事", (await page.locator("text=做事").count()) > 0);
  ok("UI nav 设置", (await page.locator("text=设置").count()) > 0);
  ok("UI nav 帮助", (await page.locator("text=帮助").count()) > 0);

  await browser.close();
  proc?.kill();

  if (fails.length) {
    console.log("\nFAIL", fails.length, fails.join(", "));
    process.exit(1);
  }
  console.log("\nALL PASS (P6 web E2E)");
}

main().catch((e) => {
  console.error(e);
  proc?.kill();
  process.exit(1);
});
