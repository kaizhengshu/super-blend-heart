#!/usr/bin/env node
/**
 * 页面续跑演练：开题(initTopic) → 研发任务详情页(next/progress) → 任务编辑续跑页 → 触发续跑 run
 * 用真实 opencode 驱动；结束时清理一次性题目录 + job。
 * 用法: node verification/scripts/pagetopic-rehearsal.mjs
 */
import { chromium } from "../node_modules/playwright/index.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initTopic } from "../../.opencode/lib/bh-topic-contract-lib.js";
import { writeTopicProgress } from "../../.opencode/lib/bh-topic-progress-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASE = process.env.CONSOLE_URL || "http://127.0.0.1:8787";
const OUT = path.join(ROOT, "verification/reports/opencode-e2e/2026-08-23");
const TS = Date.now().toString(36);
const TOPIC = `opencode闭环-${TS}`;
const CHROME =
  process.env.CHROME_PATH ||
  "C:/Program Files/Google/Chrome/Application/chrome.exe";
fs.mkdirSync(OUT, { recursive: true });

let fail = 0;
function ok(name, cond, extra = "") {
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

// 1. 开题
const inited = initTopic(ROOT, {
  pack_id: "bh-dev-assist",
  topic: TOPIC,
  system_ids: ["mallgoods"],
  summary: "开题+页面续跑演练",
});
const taskId = String(inited.meta.task_id || "");
const dir = path.dirname(inited.contractPath);
const helloPath = path.join(OUT, `${TS}-hello.txt`);
ok("开题 initTopic 建题", Boolean(taskId) && fs.existsSync(path.join(dir, "task-topic.md")), taskId);

writeTopicProgress(dir, {
  blendHeartRoot: ROOT,
  summary: "开题完成，待执行",
  next: `在 ${helloPath.replace(/\\/g, "/")} 写入内容 hello-${TS}；完成后把 next 改为 完成-${TS}、summary 为 已写入`,
  native_hint: [helloPath],
});

// 2. 建 workflow 续跑 job
const jobPost = await api("/api/v1/batch/jobs", {
  method: "POST",
  body: JSON.stringify({
    name: `页面续跑-${TS}`,
    kind: "workflow",
    packId: "bh-dev-assist",
    topicId: taskId,
    continue: true,
    schedule: "0 0 31 2 *",
    prompt: `按 topic-progress 的 next 执行当前步骤：${helloPath.replace(/\\/g, "/")}`,
    systemIds: ["mallgoods"],
    supervisor: { enabled: false },
    completionCheck: { maxAsks: 2 },
  }),
});
const jobId = String(jobPost.body?.id || "");
ok("workflow 续跑 job 创建", jobPost.status === 201 && Boolean(jobId), `status=${jobPost.status}`);

// 3. Playwright 核对页面
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });

await page.goto(BASE + `/pack/topics/${taskId}`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1400);
const topicText = await page.locator("body").innerText().catch(() => "");
ok("研发任务详情页含 next/progress", /next|待执行|进度|下一步|opencode闭环/i.test(topicText));
await page.screenshot({ path: path.join(OUT, "topic-detail.png") });

await page.goto(BASE + `/batch/jobs/${jobId}/edit`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1400);
const editText = await page.locator("body").innerText().catch(() => "");
ok("任务编辑页含续跑字段", /续跑|研发Id|continue|topic/i.test(editText));
await page.screenshot({ path: path.join(OUT, "job-edit-continue.png") });

// 4. 触发续跑 run
const trig = await api(`/api/v1/batch/jobs/${jobId}/run`, { method: "POST", body: "{}" });
const runId = String(trig.body?.startedRuns?.[0]?.id || "");
ok("续跑 run 触发", Boolean(runId), runId);
let st = "";
const t0 = Date.now();
if (runId) {
  while (Date.now() - t0 < 420000) {
    await new Promise((r) => setTimeout(r, 3000));
    const rd = await api(`/api/v1/batch/runs/${runId}`);
    st = String(rd.body?.run?.status || "");
    if (st && !["running", "queued", "pending_supervisor"].includes(st)) break;
  }
  ok("续跑 run 终态", st === "success", st);
  await page.goto(BASE + `/batch/runs/${runId}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, "run-detail.png") });
}
// next 是否推进（续跑进展）
const progress = await api(`/api/v1/pack/topics/${taskId}`);
ok("续跑后 next/progress 已推进", /完成|已写入/i.test(JSON.stringify(progress.body?.progress || progress.body)), taskId);

await browser.close();

// 5. 清理：删 job + 一次性题目录
await api(`/api/v1/batch/jobs/${jobId}`, { method: "DELETE" }).catch(() => {});
if (fs.existsSync(dir)) {
  fs.rmSync(dir, { recursive: true, force: true });
  ok("清理一次性题目录", true);
}

console.log(`\nFAIL=${fail}`);
process.exit(fail ? 1 : 0);
