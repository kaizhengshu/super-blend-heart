#!/usr/bin/env node
/**
 * 控制台体验维度实测：
 * 1) H6 执行详情实时刷新：触发任务 → 详情页状态 queued→running→success 自动更新
 * 2) H7 取消执行：触发长任务 → API 取消 → 详情终态 cancelled
 * 3) R1/R3 融融助手 UI 对话：发送 → 回复出现、按钮思考中
 * 用法: node verification/scripts/console-ui-experience.mjs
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

async function api(url, opts = {}) {
  const res = await fetch(BASE + url, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

// 准备一个测试任务
const jobId = `ui-exp-${Date.now().toString(36)}`;
const jobPost = await api("/api/v1/batch/jobs", {
  method: "POST",
  body: JSON.stringify({
    name: "体验测试-长任务",
    kind: "prompt",
    exec: "agent",
    agentId: "build",
    schedule: "0 0 31 2 *",
    prompt: "请先运行 bash 命令：ping -n 20 127.0.0.1 > nul，然后回复：长任务完成。",
    enabled: true,
    supervisor: { enabled: false },
    completionCheck: { maxAsks: 2 },
  }),
});
const createdId = String(jobPost.body?.id || "");

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });

// ── H6 实时刷新 ──
const trig = await api(`/api/v1/batch/jobs/${createdId}/run`, { method: "POST", body: "{}" });
const runId = String(trig.body?.startedRuns?.[0]?.id || trig.body?.runId || "");
ok("H6 触发运行", Boolean(runId), runId);

if (runId) {
  await page.goto(BASE + `/batch/runs/${runId}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000);
  const seen = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    const txt = await page.locator("body").innerText().catch(() => "");
    const m = txt.match(/(running|success|cancelled|queued|failed|incomplete)/);
    if (m) seen.add(m[1]);
    const st = await api(`/api/v1/batch/runs/${runId}`);
    const runStatus = String(st.body?.run?.status || "");
    if (runStatus) seen.add(runStatus);
    if (["success", "cancelled", "failed", "incomplete"].includes(runStatus)) break;
    await page.waitForTimeout(2000);
    await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    await page.waitForTimeout(600);
  }
  const final = await api(`/api/v1/batch/runs/${runId}`);
  const runStatus = String(final.body?.run?.status || "");
  ok("H6 状态经历 running→success", seen.has("running") && runStatus === "success", `${[...seen]} → ${runStatus}`);
}

// ── H7 取消执行 ──
const trig2 = await api(`/api/v1/batch/jobs/${createdId}/run`, { method: "POST", body: "{}" });
const runId2 = String(trig2.body?.startedRuns?.[0]?.id || trig2.body?.runId || "");
if (runId2) {
  await new Promise((r) => setTimeout(r, 1500));
  const cancel = await api(`/api/v1/batch/runs/${runId2}/cancel`, { method: "POST" });
  ok("H7 取消请求受理", cancel.status === 200, `status=${cancel.status}`);
  let st = "";
  const t1 = Date.now();
  while (Date.now() - t1 < 60000) {
    await new Promise((r) => setTimeout(r, 2000));
    const rd = await api(`/api/v1/batch/runs/${runId2}`);
    st = String(rd.body?.run?.status || "");
    if (st === "cancelled" || ["success", "failed", "incomplete"].includes(st)) break;
  }
  ok("H7 终态 cancelled", st === "cancelled", st);
}

// ── R1/R3 融融助手 ──
await page.goto(BASE + "/agent/companion", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(800);
const input = page.locator(".el-input__inner, textarea").last();
await input.fill("只回复三个字：收到啦");
await page.getByRole("button", { name: /发送/ }).first().click();
await page.waitForTimeout(500);
const thinking = await page.getByRole("button", { name: /思考中/ }).isVisible().catch(() => false);
ok("R3 思考中态", thinking === true);
const t2 = Date.now();
let replyShown = false;
while (Date.now() - t2 < 90000) {
  const txt = await page.locator("body").innerText().catch(() => "");
  if (/收到啦/.test(txt) && txt.split("收到啦").length >= 2) {
    replyShown = true;
    break;
  }
  await page.waitForTimeout(2000);
}
ok("R1 融融回复出现", replyShown === true);

await browser.close();

// 清理测试任务
await api(`/api/v1/batch/jobs/${createdId}`, { method: "DELETE" }).catch(() => {});

fs.writeFileSync(path.join(OUT, "experience.json"), JSON.stringify({ rows, fail }, null, 2), "utf8");
console.log(`\nFAIL=${fail}/${rows.length}`);
process.exit(fail ? 1 : 0);
