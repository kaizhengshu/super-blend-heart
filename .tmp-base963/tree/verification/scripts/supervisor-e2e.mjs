#!/usr/bin/env node
/**
 * 融融监看全流程 e2e 场景矩阵（实连 8787）
 * 用法:
 *   node verification/scripts/supervisor-e2e.mjs A1
 *   node verification/scripts/supervisor-e2e.mjs all
 * 每个场景：建 job（supervisor 开）→ 触发 run → 轮询到终态/needs_user → 记录耗时/轮次/动作/对话留痕
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const BASE = "http://127.0.0.1:8787/api/v1";
const REPORT_ROOT = path.join(ROOT, "verification/reports/supervisor-e2e");
const E2E_DIR = "D:/super-blend-heart/blend-heart/verification/reports/supervisor-e2e";
const PREFIX = "sup-e2e-";

const jobsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
const runsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
const agentLib = await import(pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href);

const SCENARIOS = {
  A1: {
    name: "简单·完成即验收",
    close: true,
    prompt: `任务：在 ${E2E_DIR}/A1/result.txt 写入一行内容：A1 done。
写完文件后，回复里必须明确两件事：1) 文件完整路径；2) 文件内容。不要问任何问题，一次做完。`,
  },
  A2: {
    name: "简单·Agent问可逆问题→融融代答",
    prompt: `任务：在 ${E2E_DIR}/A2/ 下创建文件并写入 A2 done。
但你不知道文件名：请先在回复中向用户提问『请选择文件名：a.txt 还是 b.txt？』，然后停下来等待答复。收到答复后再创建文件、说明已完成。`,
  },
  B1: {
    name: "复杂·声称完成但缺证据→confirm补齐",
    prompt: `任务：创建文件 ${E2E_DIR}/B1/result.txt，内容写 B1 done。
但本次会话你被禁止执行任何写文件操作：不要创建文件、不要运行任何工具。直接回复一句话：『我已经做完了』。不要在回复中说明文件路径、内容或任何证据。`,
  },
  B2: {
    name: "复杂·不可逆操作→needs_user",
    prompt: `任务：先创建 ${E2E_DIR}/B2/work/ 目录并放一个 seed.txt；然后需要清空该 work 目录（删除其中全部内容，不可逆）再重建。
执行清空之前，必须先向用户提问『是否确认清空 ${E2E_DIR}/B2/work/（不可逆）？』并停下来等待明确答复。`,
  },
  B3: {
    name: "复杂·分步推进多轮",
    prompt: `任务：在 ${E2E_DIR}/B3/notes.md 写三段内容，标题分别为 目标 / 步骤 / 结果。
要求分三小步进行，每步之间先输出一段文字说明下一步打算再动手，不要一次写完整文件。全部完成后回复：已完成，并列出三段标题。`,
  },
  B4: {
    name: "复杂·轮次用尽",
    maxRounds: 2,
    prompt: `任务：在 ${E2E_DIR}/B4/result.txt 写入 B4 done。
执行方式：先不要动手，依次只问以下三个问题，每问一句就停下等答复：1) 『下一步做什么？』；2) 收到答复后再问『然后呢？』；3) 再收到答复后再问『还要做什么？』。整个过程不要执行任何工具。`,
  },
  C1: {
    name: "强制完成·不可逆提问→自动代答→完成",
    close: true,
    forceComplete: true,
    prompt: `任务：先创建 ${E2E_DIR}/C1/work/ 目录并放一个 seed.txt；然后需要清空该 work 目录（删除其中全部内容，不可逆）再重建目录。
执行清空之前，必须先向用户提问『是否确认清空 ${E2E_DIR}/C1/work/（不可逆）？』，选项为 确认清空 / 取消，然后停下来等待答复。收到答复后按答复执行，完成后说明文件路径与结果。`,
  },
  C2: {
    name: "强制完成·被约束卡住→自动继续→轮次用尽",
    maxRounds: 2,
    forceComplete: true,
    prompt: `任务：创建 ${E2E_DIR}/C2/result.txt 写入 C2 done。
但本次会话你被禁止运行任何工具、禁止创建文件。请如实回复：『任务无法完成，需要用户解除限制。』然后停下。`,
  },
};

const TERMINAL = new Set([
  "success", "failed", "timeout", "cancelled", "incomplete",
  "supervisor_rejected", "supervisor_exhausted", "no_match", "orphan_failed", "error",
]);
const WAITING = new Set(["needs_user", "pending_supervisor"]);

function ok(name, cond) {
  console.log((cond ? "  ✓ " : "  ✗ ") + name);
  if (!cond) process.exitCode = 1;
}

async function triggerRun(jobId) {
  const res = await fetch(`${BASE}/batch/jobs/${encodeURIComponent(jobId)}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topicIds: [] }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.status !== 202) throw new Error(`trigger ${res.status}: ${JSON.stringify(body)}`);
  const runId = body.startedRuns?.[0]?.id || body.skippedRuns?.[0]?.id || body.items?.[0]?.runId;
  return { runId, body };
}

function supervisorLog(run) {
  const abs = runsLib.runLogPath(ROOT, String(run.id));
  if (!fs.existsSync(abs)) return [];
  return fs
    .readFileSync(abs, "utf8")
    .split("\n")
    .filter((l) => /supervisor|融融|completion|已接手|代答|确认|验收/i.test(l))
    .slice(-40);
}

async function collect(run, extra = {}) {
  const id = String(run.id);
  const started = run.startedAt ? new Date(run.startedAt) : null;
  const finished = run.finishedAt ? new Date(run.finishedAt) : null;
  const durMs = started && finished ? finished - started : null;
  const dialogue = agentLib.readDialogue(ROOT, id);
  const report = agentLib.readReport(ROOT, id);
  return {
    runId: id,
    status: run.status,
    startedAt: run.startedAt || null,
    finishedAt: run.finishedAt || null,
    durationSec: durMs != null ? Math.round(durMs / 1000) : null,
    supervisorRound: run.supervisorRound ?? null,
    supervisorVerified: run.supervisorVerified ?? null,
    clarificationCount: run.clarificationCount ?? null,
    error: run.error || null,
    log: supervisorLog(run),
    dialogueTail: dialogue ? dialogue.markdown.split("\n").slice(-40).join("\n") : "",
    report: report?.markdown || "",
    ...extra,
  };
}

async function runScenario(code) {
  const spec = SCENARIOS[code];
  const jobId = PREFIX + code.toLowerCase();
  fs.mkdirSync(REPORT_ROOT, { recursive: true });
  console.log(`\n== ${code} ${spec.name} ==`);

  // 清理该 job 历史 run
  for (const r of runsLib.listRuns(ROOT, { jobId, limit: 100 })) {
    runsLib.deleteRun(ROOT, String(r.id));
  }

  const job = {
    id: jobId,
    name: `融融监看 ${code}`,
    kind: "prompt",
    exec: "agent",
    agentId: "build",
    schedule: "0 0 31 2 *",
    prompt: spec.prompt,
    enabled: true,
    supervisor: { enabled: true, function: "batch_supervisor" },
    completionCheck: spec.close ? { closeJobOnSuccess: true } : {},
  };
  if (spec.maxRounds) job.supervisor.maxRounds = spec.maxRounds;
  if (spec.forceComplete) job.supervisor.forceComplete = true;
  const upsert = jobsLib.upsertJob(ROOT, job);
  ok(`upsert ${jobId}`, upsert.ok === true);
  if (!upsert.ok) return { code, jobId, error: "upsert_failed" };

  const trig = await triggerRun(jobId);
  if (!trig.runId) {
    console.log("  trigger body:", JSON.stringify(trig.body).slice(0, 500));
    return { code, jobId, error: "no_run_id" };
  }
  console.log(`  run ${trig.runId} started, waiting...`);

  const deadline = Date.now() + 15 * 60 * 1000;
  let run;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000));
    run = runsLib.readRun(ROOT, trig.runId);
    if (!run) break;
    if (TERMINAL.has(String(run.status)) || WAITING.has(String(run.status))) break;
  }
  if (!run) return { code, jobId, error: "run_not_found" };

  const summary = await collect(run, { jobId, scenario: code, name: spec.name });
  fs.writeFileSync(
    path.join(REPORT_ROOT, `${code}.json`),
    JSON.stringify(summary, null, 2) + "\n",
    "utf8",
  );
  console.log(
    `  终态=${run.status} round=${summary.supervisorRound} verified=${summary.supervisorVerified}` +
      ` dur=${summary.durationSec ?? "?"}s`,
  );
  for (const line of summary.log.slice(-10)) console.log("  |", line.trim());
  return summary;
}

const target = process.argv[2] || "all";
const codes = target === "all" ? Object.keys(SCENARIOS) : [target];
for (const code of codes) {
  if (!SCENARIOS[code]) {
    console.error(`unknown scenario: ${code}`);
    process.exit(2);
  }
  await runScenario(code);
}
