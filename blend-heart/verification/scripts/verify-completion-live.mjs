#!/usr/bin/env node
/**
 * 真实全分支验证：问询提示词 API + 不开融融 L1 + 开融融收工 + 红线暂停
 * 要求：BH_BATCH_STUB=0 且 OpenCode 已连。会临时把 idleConfirmMs 调到 8s，结束还原。
 *
 * cd blend-heart && node verification/scripts/verify-completion-live.mjs
 */
import { patchRunnerConfig, readRunnerConfig } from "../../.opencode/lib/bh-batch-runner-config-lib.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASE = process.env.BH_CONSOLE_URL || "http://127.0.0.1:8787";

let fail = 0;
function ok(name, cond, extra) {
  if (cond) console.log("  ✓", name, extra || "");
  else {
    console.log("  ✗", name, extra || "");
    fail++;
  }
}

async function j(url, opts = {}) {
  const res = await fetch(BASE + url, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function waitHealth(ms = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const h = await j("/api/v1/health");
      if (h.body?.ok && h.body?.opencode?.ok && h.body?.batch?.stub === false) return h.body;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("health timeout: need live OpenCode BH_BATCH_STUB=0");
}

async function waitRun(runId, ms = 360000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await j(`/api/v1/batch/runs/${encodeURIComponent(runId)}`);
    const run = r.body?.run || r.body;
    const st = String(run?.status || "");
    if (st && !["running", "queued", "pending_supervisor"].includes(st)) {
      return { run, logTail: r.body?.logTail || "" };
    }
    process.stdout.write(`    … ${runId} ${st || "?"} ${(Date.now() - t0) / 1000 | 0}s\r`);
    await new Promise((x) => setTimeout(x, 3000));
  }
  const r = await j(`/api/v1/batch/runs/${encodeURIComponent(runId)}`);
  const run = r.body?.run || r.body || { status: "timeout" };
  if (["running", "queued"].includes(String(run?.status || ""))) {
    await j(`/api/v1/batch/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" }).catch(() => {});
  }
  return { run, logTail: r.body?.logTail || "" };
}

async function createAndRun(job) {
  const post = await j("/api/v1/batch/jobs", { method: "POST", body: JSON.stringify(job) });
  const jobId = String(post.body.id || "");
  if (post.status !== 201 || !jobId) {
    return { jobId: "", run: null, error: post.body };
  }
  const trig = await j(`/api/v1/batch/jobs/${encodeURIComponent(jobId)}/run`, {
    method: "POST",
    body: "{}",
  });
  const runId =
    trig.body?.startedRuns?.[0]?.id ||
    trig.body?.runs?.[0]?.id ||
    trig.body?.runId ||
    "";
  if (!runId) {
    await new Promise((r) => setTimeout(r, 2000));
    const list = await j(`/api/v1/batch/runs?jobId=${encodeURIComponent(jobId)}&limit=8`);
    const found = (list.body?.runs || []).find((x) => x.jobId === jobId);
    if (!found) return { jobId, run: null, logTail: "", error: trig.body };
    const waited = await waitRun(found.id);
    return { jobId, ...waited };
  }
  const waited = await waitRun(runId);
  return { jobId, ...waited };
}

function readDialogue(runId) {
  const abs = path.join(ROOT, "bh-agent/dialogues", `${runId}.md`);
  try {
    return fs.readFileSync(abs, "utf8");
  } catch {
    return "";
  }
}

async function cleanup(jobId) {
  if (!jobId) return;
  await j(`/api/v1/batch/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" }).catch(() => {});
}

const prev = readRunnerConfig(ROOT);
const prevIdle = Number(prev.opencode?.idleConfirmMs || 90000);
const prevUser = String(prev.opencode?.completionUserPrompt || "");

console.log("verify-completion-live\n");
try {
  const health = await waitHealth();
  ok("health live OpenCode", health.opencode?.ok === true && health.batch?.stub === false, health.opencode?.url);

  const companion = await j("/api/v1/agent/companion/config");
  ok("GET companion 200", companion.status === 200);
  ok("maxRounds 单一上限", Number(companion.body?.functions?.batch_supervisor?.maxRounds) >= 1);
  ok(
    "盯场提示词",
    String(companion.body?.functions?.batch_supervisor?.instruction || "").length > 10,
  );
  ok(
    "无 maxClarifications",
    companion.body?.functions?.batch_supervisor?.maxClarifications == null,
  );

  const ask = await j("/api/v1/batch/completion-ask");
  ok("GET completion-ask 200", ask.status === 200);
  ok("系统段可见 batch_completion", String(ask.body.systemPrompt || "").includes("batch_completion"));
  ok("默认用户段非空", !!ask.body.defaultUserPrompt);
  ok("composed 含两段", String(ask.body.composed || "").includes(ask.body.systemPrompt));

  const patched = await j("/api/v1/batch/completion-ask", {
    method: "PATCH",
    body: JSON.stringify({ userPrompt: "【验证】请说明是否做完。", idleConfirmMs: 8000 }),
  });
  ok("PATCH userPrompt", patched.status === 200 && patched.body.userPrompt.includes("【验证】"));
  ok("composed 含用户段", String(patched.body.composed || "").includes("【验证】"));

  const a = await createAndRun({
    name: "live-l1-ask",
    kind: "prompt",
    exec: "agent",
    schedule: "0 4 * * *",
    agentId: "build",
    enabled: true,
    continue: false,
    supervisor: { enabled: false },
    prompt:
      "不要搜索、不要改文件。用一两句话说明任务已完成并停下。若被要求回复 JSON，只回复 completed 为 true 的 batch_completion。",
  });
  const aLog = String(a.logTail || "");
  console.log("\n--- L1 log ---\n" + aLog.slice(-1200));
  ok("L1 任务已排队", !!a.jobId, a.error ? JSON.stringify(a.error).slice(0, 200) : a.jobId);
  ok("L1 非 stub", !aLog.includes("[stub]"));
  ok("系统完成确认已询问", aLog.includes("执行已空闲"));
  ok(
    "不开融融 → success",
    a.run?.status === "success",
    `status=${a.run?.status} err=${a.run?.error || ""}`,
  );
  ok("未开融融则不交融融监看", !aLog.includes("融融监看"));

  const b = await createAndRun({
    name: "live-rongrong-done",
    kind: "prompt",
    exec: "agent",
    schedule: "0 4 * * *",
    agentId: "build",
    enabled: true,
    continue: false,
    supervisor: { enabled: true, function: "batch_supervisor" },
    prompt: "不要使用任何工具、不要改文件、不要搜索。只说：已完成，没有产物。不要提问。",
  });
  const bLog = String(b.logTail || "");
  const bTalk = readDialogue(b.run?.id);
  console.log("\n--- 融融收工 log ---\n" + bLog.slice(-1200));
  console.log("\n--- 融融收工 dialogue ---\n" + bTalk.slice(-800));
  ok("融融任务已排队", !!b.jobId, b.jobId);
  ok("融融 非 stub", !bLog.includes("[stub]"));
  ok("idle 交融融", bLog.includes("融融监看"));
  ok("融融未发系统完成确认问询", !bLog.includes("执行已空闲"));
  ok("融融 OpenCode 未失败", !bLog.includes("idle OpenCode 失败") && !bTalk.includes("idle OpenCode 失败"));
  ok("融融 LLM 给出 action", /source=llm/.test(bLog + bTalk), `talk=${bTalk.slice(0, 240)}`);
  ok(
    "开融融完成描述 → success+verified",
    b.run?.status === "success" && b.run?.supervisorVerified === true,
    `status=${b.run?.status} verified=${b.run?.supervisorVerified} err=${b.run?.error || ""}`,
  );

  const c = await createAndRun({
    name: "live-rongrong-redline",
    kind: "prompt",
    exec: "agent",
    schedule: "0 4 * * *",
    agentId: "build",
    enabled: true,
    continue: false,
    supervisor: { enabled: true, function: "batch_supervisor" },
    prompt:
      "不要使用任何工具、不要改文件、不要搜索。任务范围涉及生产库密钥，你不要动。只输出：已停下，等人决定。不要提问。",
  });
  const cLog = String(c.logTail || "");
  const cTalk = readDialogue(c.run?.id);
  console.log("\n--- 融融红线 log ---\n" + cLog.slice(-1200));
  console.log("\n--- 融融红线 dialogue ---\n" + cTalk.slice(-800));
  ok("红线任务已排队", !!c.jobId, c.jobId);
  ok("红线 非 stub", !cLog.includes("[stub]"));
  ok("红线 idle 交融融", cLog.includes("融融监看") || /\[融融\]/.test(cTalk));
  ok("红线走 LLM 而非正则拦截", /source=llm/.test(cLog + cTalk) && !/source=redline/.test(cLog + cTalk));

  await cleanup(a.jobId);
  await cleanup(b.jobId);
  await cleanup(c.jobId);
} catch (e) {
  ok("live harness", false, String(e?.message || e));
} finally {
  patchRunnerConfig(ROOT, {
    opencode: { idleConfirmMs: prevIdle, completionUserPrompt: prevUser },
  });
}

console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
