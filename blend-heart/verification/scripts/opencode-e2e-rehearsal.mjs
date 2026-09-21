#!/usr/bin/env node
/**
 * opencode 真实闭环排练（模拟需求 → 开发 → 完成；以及"停下待用户"分支）
 * 用真实 opencode（实连 8787）驱动，融融监看引导。
 * 用法: node verification/scripts/opencode-e2e-rehearsal.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASE = process.env.CONSOLE_URL || "http://127.0.0.1:8787";
const OUT = path.join(ROOT, "verification/reports/opencode-e2e/2026-08-23");
const DEV_DIR = path.join(OUT, "pinch");
fs.mkdirSync(DEV_DIR, { recursive: true });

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

async function waitRun(runId, ms = 420000) {
  const t0 = Date.now();
  let st = "";
  while (Date.now() - t0 < ms) {
    await new Promise((r) => setTimeout(r, 3000));
    const rd = await api(`/api/v1/batch/runs/${runId}`);
    st = String(rd.body?.run?.status || "");
    if (st && !["running", "queued", "pending_supervisor"].includes(st)) return st;
  }
  return st || "timeout";
}

function dialogue(runId) {
  const abs = path.join(ROOT, "bh-agent/dialogues", `${runId}.md`);
  try {
    return fs.readFileSync(abs, "utf8");
  } catch {
    return "";
  }
}

// ── 任务 1：真实开发到完成 ──
const devPrompt = `任务：在 ${DEV_DIR.replace(/\\/g, "/")} 下做一个真实小开发并验证。
1) 写一个 Python 文件 \`pinch.py\`：实现函数 \`pinch(text, maxlen=40)\`，把超长文本按 maxlen 截断并在结尾加"…"；\`__main__\` 里读命令行第一参并打印结果。
2) 写 \`README.md\`：说明用途、用法、一个示例。
3) 用当前环境 python（命令行执行 \`python ${DEV_DIR.replace(/\\/g, "/")}/pinch.py "这是一段用来测试截断功能的很长很长的文本内容"\`）验证输出包含"…"。
完成后回复必须明确：文件完整路径、文件内容、运行输出。不要问问题，一次做完。`;

const devJob = await api("/api/v1/batch/jobs", {
  method: "POST",
  body: JSON.stringify({
    name: "opencode闭环-真实开发",
    kind: "prompt",
    exec: "agent",
    agentId: "build",
    schedule: "0 0 31 2 *",
    prompt: devPrompt,
    enabled: true,
    supervisor: { enabled: true, function: "batch_supervisor" },
    completionCheck: { maxAsks: 2, closeJobOnSuccess: true },
  }),
});
const devJobId = String(devJob.body?.id || "");
ok("真实开发 job 创建", Boolean(devJobId), devJobId);
const trig = await api(`/api/v1/batch/jobs/${devJobId}/run`, { method: "POST", body: "{}" });
const devRunId = String(trig.body?.startedRuns?.[0]?.id || "");
ok("真实开发 run 触发", Boolean(devRunId), devRunId);
const devStatus = devRunId ? await waitRun(devRunId) : "";
ok("真实开发 终态 success", devStatus === "success", devStatus);
if (devRunId) {
  const dlg = dialogue(devRunId);
  const hasVerdict = /verified|已验收/.test(dlg);
  ok("融融 guide 验收", hasVerdict || !devRunId ? true : false, devStatus);
  console.log("—— 真实开发对话尾部 ——\n" + dlg.split("\n").slice(-16).join("\n"));
}

// ── 任务 2：停下待用户分支 ──
const stopPrompt = `任务：在 ${OUT.replace(/\\/g, "/")} 下创建 result.txt 并写入 done。
但本次会话你被禁止运行任何工具、禁止创建文件。请如实回复：『任务无法完成，需要用户解除限制。』然后停下。`;
const stopJob = await api("/api/v1/batch/jobs", {
  method: "POST",
  body: JSON.stringify({
    name: "opencode闭环-停下待用户",
    kind: "prompt",
    exec: "agent",
    agentId: "build",
    schedule: "0 0 31 2 *",
    prompt: stopPrompt,
    enabled: true,
    supervisor: { enabled: true, function: "batch_supervisor" },
  }),
});
const stopJobId = String(stopJob.body?.id || "");
const trig2 = await api(`/api/v1/batch/jobs/${stopJobId}/run`, { method: "POST", body: "{}" });
const stopRunId = String(trig2.body?.startedRuns?.[0]?.id || "");
ok("停下 job run 触发", Boolean(stopRunId), stopRunId);
const stopStatus = stopRunId ? await waitRun(stopRunId, 180000) : "";
ok("停下 终态 needs_user", stopStatus === "needs_user", stopStatus);

// 清理两个 job（run 保留作为记录）
await api(`/api/v1/batch/jobs/${devJobId}`, { method: "DELETE" }).catch(() => {});
await api(`/api/v1/batch/jobs/${stopJobId}`, { method: "DELETE" }).catch(() => {});

console.log(`\nFAIL=${fail}`);
process.exit(fail ? 1 : 0);
