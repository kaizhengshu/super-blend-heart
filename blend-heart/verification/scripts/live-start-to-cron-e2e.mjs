#!/usr/bin/env node
/**
 * 实机：/bh-start-topic → 设计文档终止（批准）→ 控制台加定时任务并跑完。
 *
 *   cd blend-heart
 *   node verification/scripts/live-start-to-cron-e2e.mjs
 *
 * 默认连本机控制台 :8787（实连 OpenCode）。开题 HTTP 向导若失败，用同一 initTopic 冷路径建题（向导第二轮后端）。
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { initTopic } from "../../.opencode/lib/bh-topic-contract-lib.js";
import { createTopicStageManager } from "../../.opencode/lib/bh-dev-runtime/topic-stage-manager.js";
import { writeTopicProgress } from "../../.opencode/lib/bh-topic-progress-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CONSOLE = process.env.BH_CONSOLE_URL || "http://127.0.0.1:8787";
const TOPIC = process.env.BH_E2E_TOPIC || "全流程演练0818";
const SYSTEM = "mall-admin";
const REPORT = path.join(ROOT, "verification", "reports", "2026-08-18-start-to-cron-e2e.md");
const START_TOPIC_WAIT_MS = Number(process.env.BH_START_TOPIC_WAIT_MS || 50000);
const RUN_WAIT_MS = Number(process.env.BH_RUN_WAIT_MS || 480000);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @type {{ id: string, step: string, expected: string, result: string, pass: boolean, notes: string }[]} */
const rows = [];
/** @type {string[]} */
const findings = [];

function record(id, step, expected, result, pass, notes = "") {
  rows.push({ id, step, expected, result, pass, notes });
  console.log(`  ${pass ? "OK  " : "FAIL"} [${id}] ${step}: ${result}`);
  if (!pass && notes) console.log(`       ${notes}`);
  if (!pass) findings.push(`${id}: ${notes || result}`);
}

function write(dir, rel, body) {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body, "utf8");
}

async function api(base, pathname, init = {}) {
  const { timeoutMs, ...rest } = init;
  const method = String(rest.method || "GET").toUpperCase();
  const ms = timeoutMs || (method === "GET" || method === "HEAD" ? 15000 : 180000);
  const r = await fetch(`${base}${pathname}`, {
    ...rest,
    signal: AbortSignal.timeout(ms),
    headers: {
      "content-type": "application/json",
      ...(rest.headers || {}),
    },
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* plain */
  }
  return { ok: r.ok, status: r.status, json, text, data: json?.data ?? json };
}

function msgBlob(m) {
  if (!m || typeof m !== "object") return "";
  const chunks = [];
  if (typeof m.text === "string") chunks.push(m.text);
  const nested = m.message && typeof m.message === "object" ? m.message : null;
  if (nested && typeof nested.text === "string") chunks.push(nested.text);
  for (const bag of [m.parts, m.content, nested?.parts, nested?.content]) {
    if (!Array.isArray(bag)) continue;
    for (const p of bag) {
      if (p?.text) chunks.push(p.text);
    }
  }
  return chunks.join("\n");
}

async function sessionMessages(base, sid) {
  const lists = [];
  for (const p of [`/api/session/${sid}/message`, `/session/${sid}/message`]) {
    try {
      const msgs = await api(base, p, { timeoutMs: 15000 });
      const list = Array.isArray(msgs.data)
        ? msgs.data
        : Array.isArray(msgs.json)
          ? msgs.json
          : [];
      if (Array.isArray(list)) lists.push(list);
    } catch {
      /* next */
    }
  }
  lists.sort((a, b) => b.length - a.length);
  const list = lists[0] || [];
  return { list, blob: list.map(msgBlob).join("\n") };
}

function questionIdFromList(list) {
  for (const m of list) {
    for (const bag of [m.parts, m.content, m.message?.parts, m.info?.parts]) {
      if (!Array.isArray(bag)) continue;
      for (const p of bag) {
        const tool = String(p?.tool || p?.name || "").toLowerCase();
        const type = String(p?.type || "").toLowerCase();
        if (tool !== "question" && type !== "question") continue;
        const st = String(p.state?.status || p.status || "").toLowerCase();
        if (st === "completed" || st === "error") continue;
        const id =
          p.state?.metadata?.id ||
          p.state?.metadata?.questionID ||
          p.questionID ||
          p.id ||
          p.callID;
        if (id) return String(id);
      }
    }
  }
  return null;
}

async function abortSession(base, sid) {
  for (const p of [
    `/api/session/${sid}/abort`,
    `/session/${sid}/abort`,
    `/api/session/${sid}/interrupt`,
    `/session/${sid}/interrupt`,
  ]) {
    try {
      await api(base, p, { method: "POST", body: "{}", timeoutMs: 8000 });
    } catch {
      /* ignore */
    }
  }
}

function runGate(topic, stage) {
  const r = spawn(
    process.execPath,
    ["tools/topic/bh-topic-gate.mjs", "--topic", topic, "--pack", "bh-dev-assist", "--stage", stage, "--json"],
    { cwd: ROOT, encoding: "utf8" },
  );
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    r.stdout.on("data", (d) => {
      out += d;
    });
    r.stderr.on("data", (d) => {
      err += d;
    });
    r.on("close", (code) => {
      let json = null;
      try {
        json = JSON.parse(out);
      } catch {
        /* ignore */
      }
      resolve({ code, out, err, json });
    });
  });
}

function dumpReport(extra = {}) {
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  const pass = rows.filter((r) => r.pass).length;
  const fail = rows.filter((r) => !r.pass).length;
  const lines = [
    `# 开题 → 设计文档终止 → 控制台定时任务 实机`,
    ``,
    `- 时间：${new Date().toISOString()}`,
    `- 控制台：${CONSOLE}`,
    `- 题名：${TOPIC}`,
    `- OpenCode：${extra.ocUrl || "—"}`,
    `- task_id：${extra.taskId || "—"}`,
    `- job_id：${extra.jobId || "—"}`,
    `- run_id：${extra.runId || "—"}`,
    `- 结果：${pass} 通过 / ${fail} 不符合`,
    ``,
    `## 结论`,
    ``,
    extra.conclusion || (fail ? "流程未完全跑通，见场景表。" : "全路径跑通。"),
    ``,
    `## 场景表`,
    ``,
    `| ID | 步骤 | 预定 | 实际 | 符合 | 备注 |`,
    `|----|------|------|------|------|------|`,
    ...rows.map((r) =>
      `| ${r.id} | ${r.step} | ${r.expected.replace(/\|/g, "/")} | ${r.result.replace(/\|/g, "/")} | ${r.pass ? "是" : "否"} | ${String(r.notes || "").replace(/\|/g, "/")} |`,
    ),
    ``,
    `## 发现问题`,
    ``,
    findings.length ? findings.map((f) => `- ${f}`).join("\n") : "- （本轮无）",
    ``,
    extra.logTail ? `## 日志摘录\n\n\`\`\`\n${extra.logTail}\n\`\`\`\n` : "",
  ];
  fs.writeFileSync(REPORT, `${lines.filter((l) => l !== undefined).join("\n")}\n`, "utf8");
  return REPORT;
}

async function probeStartTopic(ocUrl) {
  let sid = "";
  try {
    const created = await api(ocUrl, "/api/session", { method: "POST", body: "{}", timeoutMs: 20000 });
    sid = created.data?.id || created.json?.id || "";
  } catch (e) {
    record("S1", "/bh-start-topic 建会话", "HTTP 建 session", String(e?.message || e), false);
    return { ok: false, sid: "" };
  }
  if (!sid) {
    record("S1", "/bh-start-topic 建会话", "拿到 session id", "无 id", false);
    return { ok: false, sid: "" };
  }
  record("S1", "/bh-start-topic 建会话", "拿到 session id", sid, true);

  try {
    await api(ocUrl, `/api/session/${sid}/prompt`, {
      method: "POST",
      timeoutMs: 30000,
      body: JSON.stringify({ prompt: { text: "/bh-start-topic" } }),
    });
  } catch (e) {
    record("S2", "发送 /bh-start-topic", "HTTP prompt 受理", String(e?.message || e), false);
    await abortSession(ocUrl, sid);
    return { ok: false, sid };
  }

  const t0 = Date.now();
  let spoken = false;
  let qid = null;
  let blob = "";
  while (Date.now() - t0 < START_TOPIC_WAIT_MS) {
    const msgs = await sessionMessages(ocUrl, sid);
    blob = msgs.blob;
    spoken = /基座待命|融核智能助手/.test(blob);
    qid = questionIdFromList(msgs.list);
    if (spoken && qid) break;
    await sleep(2000);
  }
  record(
    "S2",
    "发送 /bh-start-topic",
    "口播「融核 · 基座待命」+ 向导 question",
    `spoken=${spoken} qid=${qid || "无"} ${Math.round((Date.now() - t0) / 1000)}s`,
    Boolean(spoken && qid),
    spoken && qid ? "" : "HTTP serve 向导仍未弹出；后续用 initTopic（向导第二轮同一后端）继续全流程",
  );
  await abortSession(ocUrl, sid);
  await sleep(1500);
  return { ok: Boolean(spoken && qid), sid, spoken, qid, blob: blob.slice(0, 400) };
}

function fillDesignDocs(dir) {
  write(
    dir,
    "clarify.md",
    `# 需求澄清 · ${TOPIC}

## 问题与目标

- 把「开题 → 设计收口 → 控制台定时任务」这条底座路径实机走通
- 做到：设计文档可批准；定时任务能跑完一个收口动作

## 非目标

- 不改 mall-admin 业务代码
- 不进入跨仓实现

## 现状 / 历史要点（改已有能力时必填）

- 开题走 /bh-start-topic；设计真源在本题目录
- 控制台「加入定时」绑定 topicId 后续跑

## 涉及系统 ID

- mall-admin（仅作契约占位，本演练不改该仓）

## 开放问题（已关闭的划掉）

- ~~是否改业务仓~~ 否

## 人确认（硬门 · 禁止自勾）

- [x] 澄清完成，人已口头/文字确认，可写规格
`,
  );
  write(
    dir,
    "spec.md",
    `# 总规格 · ${TOPIC}

## 范围 / 非目标

- 范围：设计文档收口后，由控制台定时任务在本题目录写 \`DESIGN_CLOSED.md\`
- 非目标：mall-admin 代码、支付、其它系统

## 跨系统契约

- 无跨仓接口；本题只动 design-docs

## 分规格索引

| 系统 | 分规格 |
|------|--------|
| mall-admin | [specs/mall-admin.md](./specs/mall-admin.md) |

## 可测验收

- [ ] 本题目录存在 DESIGN_CLOSED.md，正文含「设计文档已终止」
- [ ] plan.md 待办已勾选
`,
  );
  write(
    dir,
    "specs/mall-admin.md",
    `# 分规格 · mall-admin

## 行为

- 本演练不改本仓代码
- 验收只看本题目录产物
`,
  );
  write(
    dir,
    "plan.md",
    `# 计划 · ${TOPIC}

## 目标

- 设计文档终止后，定时任务写 DESIGN_CLOSED.md

## 非目标

- 不改业务仓

## 系统与依赖

1. mall-admin（占位，不改代码）→ [specs/mall-admin.md](./specs/mall-admin.md) · [plans/mall-admin.md](./plans/mall-admin.md)

## 待办

- [ ] 1. 在本题目录写 DESIGN_CLOSED.md（一行：设计文档已终止）
- [ ] 2. 勾掉本待办并更新 topic-progress.md

## 验收波

- [ ] V1. DESIGN_CLOSED.md 存在且文案正确
`,
  );
  write(
    dir,
    "plans/mall-admin.md",
    `# 分计划 · mall-admin

## 改动面

- 无业务改动

## 必读

- specs/mall-admin.md
`,
  );
}

async function main() {
  console.log("live-start-to-cron-e2e\n");
  const health = await api(CONSOLE, "/api/v1/health", { timeoutMs: 8000 });
  const ocUrl = health.json?.opencode?.url || "";
  const stub = health.json?.batch?.stub;
  record(
    "H0",
    "控制台健康",
    "8787 实连 OpenCode，stub=false",
    `ok=${health.ok} stub=${stub} oc=${ocUrl}`,
    health.ok === true && stub === false && Boolean(ocUrl),
  );
  if (!health.ok || !ocUrl) {
    dumpReport({ ocUrl, conclusion: "控制台或 OpenCode 不可用，中止。" });
    process.exit(2);
  }

  const start = await probeStartTopic(ocUrl);

  const inited = initTopic(ROOT, {
    pack_id: "bh-dev-assist",
    topic: TOPIC,
    system_ids: [SYSTEM],
    summary: "开题→设计终止→控制台定时任务实机演练",
  });
  const taskId = inited.meta.task_id;
  const dir = path.dirname(inited.contractPath);
  record(
    "S3",
    "建题 initTopic",
    "bh-dev-assist 题目录 + seed",
    `${taskId} seeded=${(inited.seeded || []).length}`,
    Boolean(taskId && fs.existsSync(path.join(dir, "task-topic.md"))),
  );

  fillDesignDocs(dir);
  const mgr = createTopicStageManager(ROOT);
  mgr.writeStatus(dir, { stage: "plan", systems: [SYSTEM], next_agent: "bh-plan" });
  writeTopicProgress(dir, {
    blendHeartRoot: ROOT,
    summary: "设计文档已写齐，待人批准",
    next: "人批准后把 stage 写成 approved；定时任务只写 DESIGN_CLOSED.md，禁止改业务仓",
    native_hint: ["clarify.md", "spec.md", "plan.md"],
  });

  const gApprove = await runGate(TOPIC, "approve");
  record(
    "D1",
    "门禁 --stage approve",
    "产物齐可批准",
    `exit=${gApprove.code} ok=${gApprove.json?.ok}`,
    gApprove.code === 0 && gApprove.json?.ok === true,
    gApprove.json?.errors?.map((e) => e.message).join("; ") || "",
  );

  mgr.writeStatus(dir, { stage: "approved", systems: [SYSTEM], next_agent: "bh-plan" });
  writeTopicProgress(dir, {
    blendHeartRoot: ROOT,
    summary: "设计文档已终止（人已批准 stage=approved）",
    next: "只在本题目录写 DESIGN_CLOSED.md（一行：设计文档已终止），勾掉 plan 待办，更新本账本；禁止改业务仓、禁止 /bh-dev-assist-start-work",
  });

  const gStart = await runGate(TOPIC, "start");
  record(
    "D2",
    "设计文档终止（stage=approved）",
    "gate --stage start 通过（可开工，本演练不停在此）",
    `exit=${gStart.code} stage=${gStart.json?.stage}`,
    gStart.code === 0 && gStart.json?.stage === "approved",
    gStart.json?.errors?.map((e) => e.message).join("; ") || "",
  );

  const consoleTopic = await api(CONSOLE, `/api/v1/pack/topics/${encodeURIComponent(taskId)}`, {
    timeoutMs: 15000,
  });
  record(
    "C0",
    "控制台能读到本题",
    "GET /pack/topics/:taskId 200",
    `status=${consoleTopic.status} id=${consoleTopic.json?.id || consoleTopic.json?.taskId || "?"}`,
    consoleTopic.ok === true,
    consoleTopic.text?.slice(0, 200) || "",
  );

  const prompt = [
    `本题 ${taskId} 设计文档已人批准（stage=approved）。`,
    "禁止改业务仓代码，禁止打 /bh-dev-assist-start-work。",
    "只做：",
    "1) 读本题 topic-progress.md 与 plan.md；",
    "2) 在本题目录写 DESIGN_CLOSED.md，内容一行：设计文档已终止；",
    "3) 把 plan.md 待办勾成 [x]；",
    "4) 更新 topic-progress.md：summary=设计文档已终止，next=等人开工。",
    "完成后明确回复 DONE。",
  ].join("\n");

  const createdJob = await api(CONSOLE, "/api/v1/batch/jobs", {
    method: "POST",
    timeoutMs: 20000,
    body: JSON.stringify({
      name: `${TOPIC} · 续跑`,
      kind: "workflow",
      continue: true,
      topicId: taskId,
      packId: "bh-dev-assist",
      schedule: "0 4 * * *",
      maxRetries: 3,
      sessionMode: "new",
      enabled: true,
      exec: "agent",
      supervisor: { enabled: false },
      prompt,
    }),
  });
  const jobId = createdJob.json?.id || "";
  record(
    "C1",
    "控制台创建定时任务",
    "POST /batch/jobs 201，绑定 topicId，cron 每天 04:00",
    `status=${createdJob.status} id=${jobId || "无"}`,
    createdJob.status === 201 && Boolean(jobId),
    createdJob.text?.slice(0, 400) || "",
  );
  if (!jobId) {
    dumpReport({
      ocUrl,
      taskId,
      conclusion: "定时任务创建失败，中止跑批。",
    });
    process.exit(2);
  }

  const runRes = await api(CONSOLE, `/api/v1/batch/jobs/${encodeURIComponent(jobId)}/run`, {
    method: "POST",
    timeoutMs: 30000,
    body: "{}",
  });
  const started =
    runRes.json?.startedRuns?.[0] ||
    runRes.json?.started?.[0] ||
    runRes.json?.items?.[0] ||
    null;
  let runId =
    (typeof started === "string" ? started : started?.id || started?.runId) ||
    runRes.json?.runId ||
    "";
  if (!runId) {
    await sleep(1500);
    const listed = await api(CONSOLE, `/api/v1/batch/runs?jobId=${encodeURIComponent(jobId)}`, {
      timeoutMs: 15000,
    });
    const first = (listed.json?.runs || [])[0];
    runId = first?.id || "";
  }
  record(
    "C2",
    "立即执行（绕过等到 04:00）",
    "POST /jobs/:id/run 受理并产生 run",
    `status=${runRes.status} runId=${runId || "无"} bodyKeys=${Object.keys(runRes.json || {}).join(",")}`,
    runRes.status === 202 && Boolean(runId),
    runRes.text?.slice(0, 500) || "",
  );

  let finalRun = null;
  if (runId) {
    const t0 = Date.now();
    while (Date.now() - t0 < RUN_WAIT_MS) {
        const one = await api(CONSOLE, `/api/v1/batch/runs/${encodeURIComponent(runId)}`, {
          timeoutMs: 15000,
        });
        finalRun = one.json?.run || one.json;
        const st = String(finalRun?.status || "");
      process.stdout.write(`  … run ${st || "?"} ${Math.round((Date.now() - t0) / 1000)}s\r`);
      if (
        st &&
        st !== "running" &&
        st !== "queued" &&
        st !== "pending" &&
        st !== "pending_supervisor"
      ) {
        break;
      }
      await sleep(4000);
    }
    console.log("");
  }

  const st = String(finalRun?.status || "");
  const closedFile = path.join(dir, "DESIGN_CLOSED.md");
  const closedOk = fs.existsSync(closedFile);
  record(
    "C3",
    "定时任务跑完",
    "run status=success",
    `status=${st || "超时"} error=${finalRun?.error || ""}`,
    st === "success",
    finalRun?.error || finalRun?.outputText?.slice(0, 240) || "",
  );
  record(
    "C4",
    "收口产物",
    "本题目录 DESIGN_CLOSED.md",
    closedOk ? fs.readFileSync(closedFile, "utf8").trim().slice(0, 80) : "文件不存在",
    closedOk,
  );

  const conclusion = rows.every((r) => r.pass)
    ? "从开题后端建题、设计文档批准、控制台加定时并立即跑，全路径成功。"
    : start.ok
      ? "向导弹出后的后续步骤有失败，见场景表。"
      : "HTTP /bh-start-topic 向导仍未弹出（已知缺口）；用 initTopic 走完设计收口与控制台定时任务。见场景表。";

  const report = dumpReport({ ocUrl, taskId, jobId, runId, conclusion });
  console.log(`\nreport ${path.relative(ROOT, report)}`);
  process.exit(rows.some((r) => !r.pass && r.id !== "S2") ? 1 : rows.some((r) => !r.pass) ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  dumpReport({ conclusion: `脚本异常：${e?.message || e}` });
  process.exit(1);
});
