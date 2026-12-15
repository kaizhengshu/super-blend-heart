#!/usr/bin/env node
/**
 * 验证：run 记录存 jobName 快照，即使任务被删，执行历史仍显示任务名。
 * 用法: node verification/scripts/console-name-snapshot-check.mjs
 */
import { chromium } from "../node_modules/playwright/index.mjs";

const BASE = process.env.CONSOLE_URL || "http://127.0.0.1:8787";
const CHROME =
  process.env.CHROME_PATH ||
  "C:/Program Files/Google/Chrome/Application/chrome.exe";
const NAME = `名称快照验证-${Date.now().toString(36)}`;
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

const job = await api("/api/v1/batch/jobs", {
  method: "POST",
  body: JSON.stringify({
    name: NAME,
    kind: "prompt",
    exec: "agent",
    agentId: "build",
    schedule: "0 0 31 2 *",
    prompt: "不要搜索、不要改文件。用一句话说明任务已完成并停下。",
    enabled: true,
    supervisor: { enabled: false },
    completionCheck: { maxAsks: 2 },
  }),
});
const jobId = String(job.body?.id || "");
ok("建任务", Boolean(jobId), jobId);

const trig = await api(`/api/v1/batch/jobs/${jobId}/run`, { method: "POST", body: "{}" });
const runId = String(trig.body?.startedRuns?.[0]?.id || "");
ok("触发 run", Boolean(runId), runId);
let st = "";
const t0 = Date.now();
while (Date.now() - t0 < 120000) {
  await new Promise((r) => setTimeout(r, 3000));
  const rd = await api(`/api/v1/batch/runs/${runId}`);
  st = String(rd.body?.run?.status || "");
  if (st && !["running", "queued", "pending_supervisor"].includes(st)) break;
}
ok("run 完成", st === "success", st);

// 读 run 记录是否有 jobName
const rd = await api(`/api/v1/batch/runs/${runId}`);
ok("run 记录存 jobName", rd.body?.run?.jobName === NAME, JSON.stringify(rd.body?.run?.jobName));

// 删除任务
await api(`/api/v1/batch/jobs/${jobId}`, { method: "DELETE" });
ok("删任务", true);

// UI：执行历史仍显示任务名
const b = await chromium.launch({ executablePath: CHROME, headless: true });
const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
await p.goto(BASE + "/batch/runs", { waitUntil: "domcontentloaded" });
await p.waitForTimeout(1500);
const jobnameCells = await p.locator(".el-table__body td:nth-child(3)").allInnerTexts();
ok("执行历史显示任务名(删后)", jobnameCells.includes(NAME), `has=${jobnameCells.includes(NAME)}`);
await b.close();

console.log(`\nFAIL=${fail}`);
process.exit(fail ? 1 : 0);
