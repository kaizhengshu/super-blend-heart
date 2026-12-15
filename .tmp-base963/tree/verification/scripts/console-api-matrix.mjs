#!/usr/bin/env node
/**
 * 控制台功能 API 矩阵（实连 8787）
 * 覆盖：健康/概览/系统、任务 CRUD+立即执行+取消、执行历史（单删/批量删除）、
 * 模板、融融监看配置、问询提示词配置、Pack/Skills/平台/系统/文档、融融助手聊天、stub 切换。
 * 用法: node verification/scripts/console-api-matrix.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASE = process.env.CONSOLE_URL || "http://127.0.0.1:8787";
const OUT = path.join(ROOT, "verification/reports/console-ui/api-matrix.json");

let fail = 0;
const rows = [];
function ok(name, cond, extra = "") {
  rows.push({ name, pass: !!cond, extra: String(extra).slice(0, 300) });
  console.log(`${cond ? "✓" : "✗"} ${name}${extra ? "  " + String(extra).slice(0, 160) : ""}`);
  if (!cond) fail++;
}

async function j(url, opts = {}) {
  const res = await fetch(BASE + url, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 300) };
  }
  return { status: res.status, body };
}

const TS = Date.now().toString(36);
const jobId = `ui-test-${TS}`;

// 1. 健康 / 概览 / 系统
const h = await j("/api/v1/health");
ok("health ok + live", h.body?.ok === true && h.body?.batch?.stub === false, `oc=${h.body?.opencode?.status}`);
const ov = await j("/api/v1/batch/overview");
ok("overview", ov.status === 200 && typeof ov.body?.stats?.runningCount === "number");
const si = await j("/api/v1/system/info");
ok("system info", si.status === 200 && si.body?.console?.version && typeof si.body?.packCount === "number");
const sd = await j("/api/v1/system/doctor");
ok("system doctor", sd.status === 200);
const cd = await j("/api/v1/config/doctor");
ok("config doctor", cd.status === 200);

// 2. Pack / Skills / 平台 / 系统 / 文档
const packs = await j("/api/v1/config/packs");
ok("config packs", packs.status === 200 && Array.isArray(packs.body?.packs ?? packs.body));
const bp = await j("/api/v1/batch/packs");
ok("batch packs", bp.status === 200);
const skills = await j("/api/v1/config/skills");
ok("config skills", skills.status === 200);
const plat = await j("/api/v1/config/platform");
ok("config platform", plat.status === 200);
const sys = await j("/api/v1/config/systems");
ok("config systems", sys.status === 200);
const docs = await j("/api/v1/docs/index");
ok("docs index", docs.status === 200);
const mods = await j("/api/v1/modules");
ok("modules", mods.status === 200);

// 3. 任务模板 CRUD
const tplId = `ui-tpl-${TS}`;
const tplBody = {
  id: tplId,
  name: "UI测试模板",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 31 2 *",
  prompt: "模板任务：说明已完成即可。",
  agentId: "build",
  custom: true,
};
const tplPost = await j("/api/v1/batch/templates/custom", { method: "POST", body: JSON.stringify(tplBody) });
ok("template create", tplPost.status === 201 || tplPost.status === 200, `status=${tplPost.status}`);
const tplList = await j("/api/v1/batch/templates");
ok(
  "template in list",
  (tplList.body?.custom || []).some((t) => String(t.id || "") === tplId),
);
const tplDel = await j(`/api/v1/batch/templates/custom/${tplId}`, { method: "DELETE" });
ok("template delete", tplDel.status === 200 || tplDel.status === 204);

// 4. 任务 CRUD
const jobBody = {
  id: jobId,
  name: "UI功能矩阵任务",
  kind: "prompt",
  exec: "agent",
  agentId: "build",
  schedule: "0 0 31 2 *",
  prompt: "不要搜索、不要改文件。用一两句话说明任务已完成并停下。",
  enabled: true,
  supervisor: { enabled: false },
  completionCheck: { maxAsks: 2 },
  delivery: { type: "file", file: { path: `control/batch/deliveries/${jobId}/latest.txt` } },
};
const jPost = await j("/api/v1/batch/jobs", { method: "POST", body: JSON.stringify(jobBody) });
const createdJobId = String(jPost.body?.id || "");
ok("job create", jPost.status === 201 && Boolean(createdJobId), `id=${createdJobId}`);
const jList = await j("/api/v1/batch/jobs?limit=100");
ok("job list contains", (jList.body?.jobs || []).some((x) => x.id === createdJobId));
const jPatch = await j(`/api/v1/batch/jobs/${createdJobId}`, {
  method: "PATCH",
  body: JSON.stringify({ name: "UI功能矩阵任务-改" }),
});
ok("job patch", jPatch.status === 200 && String(jPatch.body?.name || "").includes("改"));

// 5. 立即执行 → 轮询终态 → 详情
const trig = await j(`/api/v1/batch/jobs/${createdJobId}/run`, {
  method: "POST",
  body: JSON.stringify({}),
});
const runId = trig.body?.startedRuns?.[0]?.id || trig.body?.runId || "";
ok("job run trigger", trig.status === 202 && Boolean(runId), runId);
let runStatus = "";
if (runId) {
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    await new Promise((r) => setTimeout(r, 3000));
    const rd = await j(`/api/v1/batch/runs/${runId}`);
    runStatus = String(rd.body?.run?.status || "");
    if (runStatus && !["running", "queued", "pending_supervisor"].includes(runStatus)) break;
  }
  ok("run terminal success", runStatus === "success", runStatus);
  const rd = await j(`/api/v1/batch/runs/${runId}`);
  ok(
    "run detail fields",
    rd.status === 200 &&
      rd.body?.run?.id === runId &&
      (rd.body?.report || rd.body?.logTail || rd.body?.run?.deliveryPath),
  );
}

// 6. 执行历史：单删 + 批量删除（重点回归）
if (runId) {
  const bdel = await j("/api/v1/batch/runs/batch-delete", {
    method: "POST",
    body: JSON.stringify({ runIds: [runId] }),
  });
  ok(
    "runs batch-delete",
    bdel.status === 200 && bdel.body?.ok === true && bdel.body?.removed === 1,
    `status=${bdel.status} removed=${bdel.body?.removed}`,
  );
}
const runs2 = await j("/api/v1/batch/runs?limit=50");
const terminalRun = (runs2.body?.runs || []).find(
  (r) =>
    !["running", "queued", "pending_supervisor", "needs_user"].includes(String(r.status)) &&
    (String(r.jobId || "").startsWith("sup-e2e-") || String(r.jobId || "").startsWith("ui-test")),
);
if (terminalRun) {
  const del = await j(`/api/v1/batch/runs/${terminalRun.id}`, { method: "DELETE" });
  ok("run single delete", del.status === 200 || del.status === 204, `status=${del.status}`);
}

// 7. 任务批量删除
const jbdel = await j("/api/v1/batch/jobs/batch-delete", {
  method: "POST",
  body: JSON.stringify({ jobIds: [createdJobId] }),
});
ok("jobs batch-delete", jbdel.status === 200 && jbdel.body?.ok === true, `status=${jbdel.status}`);

// 8. 融融监看配置 + 问询提示词配置
const sup = await j("/api/v1/agent/companion/config");
ok("companion config get", sup.status === 200 && sup.body?.functions?.batch_supervisor?.maxRounds >= 1);
const supPatch = await j("/api/v1/agent/companion/config", {
  method: "PATCH",
  body: JSON.stringify({ functions: { batch_supervisor: { maxRounds: 5 } } }),
});
ok("companion config patch", supPatch.status === 200);
const ask = await j("/api/v1/batch/completion-ask");
ok("completion-ask get", ask.status === 200 && ask.body?.systemPrompt);

// 9. 融融助手聊天（真实一问）
const chat = await j("/api/v1/agent/chat", {
  method: "POST",
  body: JSON.stringify({ message: "回复：收到。", sessionId: null }),
});
ok("agent chat", chat.status === 200 && String(chat.body?.reply || "").length > 0);

// 10. stub 切换回归（最后做，恢复 live）
const on = await j("/api/v1/batch/stub/on", { method: "POST" });
ok("stub on", on.status === 200 && on.body?.stub === true);
const off = await j("/api/v1/batch/stub/off", { method: "POST" });
ok("stub off restore", off.status === 200 && off.body?.stub === false);
const h2 = await j("/api/v1/health");
ok("health live after restore", h2.body?.batch?.stub === false);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ rows, fail }, null, 2), "utf8");
console.log(`\nFAIL=${fail}/${rows.length}`);
process.exit(fail ? 1 : 0);
