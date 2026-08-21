/**
 * bh-agent-lib — 融融：中途答疑 · L2 验收 · 对话 · 报告
 */
import fs from "node:fs";
import path from "node:path";
import {
  readCompanionConfig,
  loadFunctionConfig,
  normalizeSupervisorInstruction,
} from "./bh-companion-config-lib.js";
import { nowBeijingTime } from "./bh-beijing-time-lib.js";
import { listRuns, readRun, touchHeartbeat, patchRun, runLogPath } from "./bh-batch-runs-lib.js";
import { getJob, maybeCloseJobOnSuccess } from "./bh-batch-jobs-lib.js";
import { isBatchStubMode, resolveOpencodeBaseUrl } from "./bh-batch-runner-config-lib.js";
import { composeRongrongIdlePrompt, watchingRulesText } from "./bh-supervisor-prompt-lib.js";

/**
 * @param {string} blendHeartRoot
 */
export function reportsDir(blendHeartRoot, cfg) {
  return path.join(blendHeartRoot, String(cfg?.reportsDir || "bh-agent/reports"));
}

/**
 * @param {string} blendHeartRoot
 */
export function dialoguesDir(blendHeartRoot, cfg) {
  return path.join(blendHeartRoot, String(cfg?.dialogueDir || "bh-agent/dialogues"));
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 * @param {string} line
 */
export function appendDialogue(blendHeartRoot, runId, line) {
  const cfg = readCompanionConfig(blendHeartRoot);
  const dir = dialoguesDir(blendHeartRoot, cfg);
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${runId}.md`), `${line}\n`, "utf8");
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 * @param {string} markdown
 */
export function writeReport(blendHeartRoot, runId, markdown) {
  const cfg = readCompanionConfig(blendHeartRoot);
  const dir = reportsDir(blendHeartRoot, cfg);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${runId}.md`), markdown, "utf8");
}

/**
 * @param {string} blendHeartRoot
 */
export function listReports(blendHeartRoot) {
  const cfg = readCompanionConfig(blendHeartRoot);
  const dir = reportsDir(blendHeartRoot, cfg);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const runId = f.replace(/\.md$/, "");
      const abs = path.join(dir, f);
      return {
        runId,
        path: path.relative(blendHeartRoot, abs).replace(/\\/g, "/"),
        mtime: fs.statSync(abs).mtime.toISOString(),
      };
    })
    .sort((a, b) => String(b.mtime).localeCompare(String(a.mtime)));
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function readReport(blendHeartRoot, runId) {
  const cfg = readCompanionConfig(blendHeartRoot);
  const abs = path.join(reportsDir(blendHeartRoot, cfg), `${runId}.md`);
  if (!fs.existsSync(abs)) return null;
  return {
    runId,
    markdown: fs.readFileSync(abs, "utf8"),
    path: path.relative(blendHeartRoot, abs).replace(/\\/g, "/"),
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function readDialogue(blendHeartRoot, runId) {
  const cfg = readCompanionConfig(blendHeartRoot);
  const abs = path.join(dialoguesDir(blendHeartRoot, cfg), `${runId}.md`);
  if (!fs.existsSync(abs)) return null;
  return {
    runId,
    markdown: fs.readFileSync(abs, "utf8"),
    path: path.relative(blendHeartRoot, abs).replace(/\\/g, "/"),
  };
}

/**
 * @param {string} question
 * @param {string} [context]
 * @param {{ functionId?: string, companion?: Record<string, unknown>, jobSupervisor?: Record<string, unknown> }} [opts]
 */
export function classifyDecision(question, context = "", opts = {}) {
  const companion = opts.companion || { functions: {} };
  const functionId = String(opts.functionId || "batch_supervisor");
  const fn = loadFunctionConfig(companion, functionId, opts.jobSupervisor || {});
  if (!fn.enabled) {
    return { level: "block", reason: "function_disabled", functionId };
  }
  return { level: "auto", reason: "instruction", functionId };
}

function sessionStatePath(blendHeartRoot, cfg) {
  return path.join(
    blendHeartRoot,
    String(cfg?.sessionState || "control/agents/rongrong-session.json"),
  );
}

/**
 * @param {string} blendHeartRoot
 */
export function readRongrongSession(blendHeartRoot) {
  const cfg = readCompanionConfig(blendHeartRoot);
  const abs = sessionStatePath(blendHeartRoot, cfg);
  try {
    return JSON.parse(fs.readFileSync(abs, "utf8"));
  } catch {
    return { sessionId: null };
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {string} sessionId
 */
export function writeRongrongSession(blendHeartRoot, sessionId, fingerprint = null) {
  const cfg = readCompanionConfig(blendHeartRoot);
  const abs = sessionStatePath(blendHeartRoot, cfg);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(
    abs,
    `${JSON.stringify(
      { sessionId, at: new Date().toISOString(), opencode: fingerprint || null },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

async function opencodeInstanceFingerprint() {
  try {
    const { getManagedOpencodeState, getManagedOpencodeUrl } = await import(
      "../../tools/bh-batch-runner/opencode-managed-lib.mjs"
    );
    const st = getManagedOpencodeState();
    if (st?.pid) return `pid:${st.pid}`;
    const url = getManagedOpencodeUrl();
    if (url) return `url:${url}`;
  } catch {
    /* ignore */
  }
  return "";
}

async function ocPost(base, sessionId, agentId, text) {
  const { postUserMessage, fetchSessionMessages, waitForAssistantReply } = await import(
    "../../tools/bh-batch-runner/opencode.mjs"
  );
  const { extractAssistantText, latestCompletedAssistantTurn } = await import(
    "../../tools/bh-batch-runner/opencode-message-lib.mjs"
  );
  const prior = await fetchSessionMessages(base, sessionId);
  const before = extractAssistantText(prior);
  const beforeLast = latestCompletedAssistantTurn(prior).text;
  const posted = await postUserMessage(base, sessionId, agentId, text);
  if (!posted?.ok) {
    throw new Error(
      `postPrompt failed: ${posted?.status} ${String(posted?.raw || "").slice(0, 240)}`,
    );
  }
  // 会话失效自动补建后，用新会话继续等待回复
  const sid = posted.sessionId || sessionId;
  return waitForAssistantReply(base, sid, {
    beforeLen: before.length,
    beforeLast,
    timeoutMs: 120000,
  });
}

/**
 * @param {string} blendHeartRoot
 */
export async function ensureRongrongSession(blendHeartRoot, opts = {}) {
  const { persistBatchRoutedSession } = await import("./bh-batch-session-bootstrap-lib.js");
  const { createSession, fetchSession, switchSessionAgent, fetchSessionMessages } = await import(
    "../../tools/bh-batch-runner/opencode.mjs"
  );
  const fresh = opts.fresh === true;
  const existing = fresh ? { sessionId: null } : readRongrongSession(blendHeartRoot);
  const fp = fresh ? null : await opencodeInstanceFingerprint();
  const sid0 = existing?.sessionId;
  const sameInstance = Boolean(fp) && String(existing.opencode || "") === fp;
  if (sid0 && sid0 !== "stub-rongrong-session" && sameInstance) {
    try {
      const base = await resolveOpencodeBaseUrl(blendHeartRoot);
      const sess = await fetchSession(base, String(sid0));
      if (sess) {
        const msgs = await fetchSessionMessages(base, String(sid0));
        if (!(Array.isArray(msgs) && msgs.length > 30)) {
          persistBatchRoutedSession(blendHeartRoot, String(sid0), {
            agent: "bh-rongrong",
          });
          return String(sid0);
        }
      }
    } catch {
      /* 失效 session，下面新建 */
    }
  }
  const base = await resolveOpencodeBaseUrl(blendHeartRoot);
  const sid = await createSession(base, { title: "bh-rongrong" });
  if (!fresh) {
    writeRongrongSession(blendHeartRoot, sid, fp || null);
  }
  persistBatchRoutedSession(blendHeartRoot, sid, { agent: "bh-rongrong" });
  await switchSessionAgent(base, sid, "bh-rongrong").catch(() => false);
  await new Promise((r) => setTimeout(r, 200));
  return sid;
}

export function parseSupervisorJson(text) {
  const raw = String(text || "");
  const key = raw.lastIndexOf('"action"');
  if (key < 0) return null;
  const start = raw.lastIndexOf("{", key);
  if (start < 0) return null;
  let depth = 0;
  /** @type {string|null} */
  let jsonStr = null;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        jsonStr = raw.slice(start, i + 1);
        break;
      }
    }
  }
  if (!jsonStr) return null;
  try {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function idleLlmRawPreview(planned) {
  const s = String(planned || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "（空）";
  if (/here's a thinking process/i.test(s) || /thinking process/i.test(s)) {
    return "（思考过程，无合法 JSON）";
  }
  return s.slice(0, 80);
}

/**
 * idle 时把执行 Agent 最新回复交给融融：答疑 / 确认是否完成 / 收工。
 * 开了融融监看时 Runner 不再发 L1 完成问询。
 * @param {string} blendHeartRoot
 * @param {{ runId: string, latestReply: string, workerSessionId?: string|null, agentId?: string }} opts
 */
export async function handleIdleWithRongrong(blendHeartRoot, opts) {
  const run = readRun(blendHeartRoot, opts.runId);
  const job = run?.jobId ? getJob(blendHeartRoot, String(run.jobId)) : null;
  const companion = readCompanionConfig(blendHeartRoot);
  const sup = /** @type {any} */ (job)?.supervisor || {};
  const functionId = String(sup.function || "batch_supervisor");
  const fn = loadFunctionConfig(companion, functionId, sup);
  const round = Number(run?.supervisorRound || 0) + 1;
  const maxRounds = Number(fn.maxRounds ?? 5);
  const latest = String(opts.latestReply || "").slice(-4000);

  if (round > maxRounds) {
    patchRun(blendHeartRoot, opts.runId, {
      status: "supervisor_exhausted",
      supervisorRound: round,
      error: "supervisor_exhausted",
    });
    appendDialogue(
      blendHeartRoot,
      opts.runId,
      `[${nowBeijingTime()}] [融融] idle round=${round}/${maxRounds} exhausted`,
    );
    return { action: "exhausted", round, source: "max" };
  }

  if (!fn.enabled) {
    patchRun(blendHeartRoot, opts.runId, {
      status: "needs_user",
      supervisorRound: round,
    });
    appendDialogue(
      blendHeartRoot,
      opts.runId,
      `[${nowBeijingTime()}] [待用户] idle function=${functionId} reason=function_disabled`,
    );
    return { action: "needs_user", round, source: "disabled" };
  }

  appendDialogue(
    blendHeartRoot,
    opts.runId,
    `[${nowBeijingTime()}] [执行 Agent]\n${latest.slice(0, 4000)}`,
  );

  /** @type {{ action: string, message: string }} */
  let parsed = isBatchStubMode()
    ? stubIdleAction(latest)
    : {
        action: "confirm",
        message: "请对照任务目标说明：做完了哪些、产物在哪、还有没有没做的。",
      };
  let source = isBatchStubMode() ? "stub" : "fallback";

  if (!isBatchStubMode() && opts.workerSessionId) {
    try {
      const rongSid = await ensureRongrongSession(blendHeartRoot, { fresh: true });
      const base = await resolveOpencodeBaseUrl(blendHeartRoot);
      const planned = await ocPost(
        base,
        rongSid,
        "bh-rongrong",
        composeRongrongIdlePrompt({
          instruction: normalizeSupervisorInstruction(fn.instruction),
          jobPrompt: job?.prompt || "",
          latestReply: latest,
          round,
          maxRounds,
        }),
      );
      const fromLlm = parseSupervisorJson(planned);
      const llmAction = String(fromLlm?.action || "");
      if (["answer", "confirm", "verified", "needs_user"].includes(llmAction)) {
        parsed = { action: llmAction, message: String(fromLlm?.message || "") };
        source = "llm";
      } else {
        appendDialogue(
          blendHeartRoot,
          opts.runId,
          `[${nowBeijingTime()}] [融融] idle LLM 未给出合法 action，回退 confirm。原文：${idleLlmRawPreview(planned)}`,
        );
      }
    } catch (e) {
      appendDialogue(
        blendHeartRoot,
        opts.runId,
        `[${nowBeijingTime()}] [融融] idle OpenCode 失败 ${e?.message || e}`,
      );
    }
  }

  const action = parsed.action;
  patchRun(blendHeartRoot, opts.runId, { supervisorRound: round });

  if (action === "verified") {
    appendDialogue(
      blendHeartRoot,
      opts.runId,
      `[${nowBeijingTime()}] [融融] action=verified source=${source} round=${round}/${maxRounds}\n${parsed.message || "对照任务目标已完成。"}`,
    );
    writeReport(
      blendHeartRoot,
      opts.runId,
      `# 融融验收 ${opts.runId}\n\n- 结论：**verified**（idle 对话确认）\n- round: ${round}\n- source: ${source}\n- ${parsed.message || "对照任务目标已完成。"}\n`,
    );
    return { action: "verified", round, source };
  }

  if (action === "needs_user") {
    appendDialogue(
      blendHeartRoot,
      opts.runId,
      `[${nowBeijingTime()}] [融融] action=needs_user source=${source} round=${round}/${maxRounds}\n${parsed.message || "（需用户确认）"}`,
    );
    patchRun(blendHeartRoot, opts.runId, { status: "needs_user" });
    return { action: "needs_user", round, source };
  }

  const prefix = action === "confirm" ? "【融融确认是否完成】" : "【融融代用户】";
  const body =
    parsed.message ||
    (action === "confirm"
      ? "请对照任务目标说明：做完了哪些、产物在哪、还有没有没做的。"
      : "[融融代决] 按任务范围继续。");
  const { SYSTEM_COMPLETION_ASK_PROMPT } = await import(
    "../../tools/bh-batch-runner/opencode-completion-lib.mjs"
  );
  const posted =
    action === "confirm" ? `${prefix}${body}\n\n${SYSTEM_COMPLETION_ASK_PROMPT}` : `${prefix}${body}`;

  appendDialogue(
    blendHeartRoot,
    opts.runId,
    `[${nowBeijingTime()}] [融融] action=${action} source=${source} round=${round}/${maxRounds}\n转给执行 Agent：${body}`,
  );

  if (!isBatchStubMode() && opts.workerSessionId) {
    try {
      const base = await resolveOpencodeBaseUrl(blendHeartRoot);
      const { postUserMessage } = await import("../../tools/bh-batch-runner/opencode.mjs");
      await postUserMessage(
        base,
        String(opts.workerSessionId),
        opts.agentId || "build",
        `${posted}`,
      );
    } catch (e) {
      appendDialogue(
        blendHeartRoot,
        opts.runId,
        `[${nowBeijingTime()}] [融融] 回帖执行 Agent 失败 ${e?.message || e}`,
      );
    }
  }

  return { action: action === "confirm" ? "confirm" : "answer", round, message: body, source };
}

function stubIdleAction(latest) {
  const t = String(latest || "");
  if (/删除大量|清空目录|批量删|wipe|rm\s+-rf/i.test(t)) {
    return { action: "needs_user", message: "" };
  }
  if (/\[stub\] completed|"completed"\s*:\s*true|已完成|做完了/i.test(t)) {
    return { action: "verified", message: "stub 对照完成描述，判定已完成。" };
  }
  if (/[？?]|请确认|等你|open_question|needs_clarification/i.test(t)) {
    return { action: "answer", message: "[融融代决] 按任务范围内可逆选择继续。" };
  }
  return { action: "confirm", message: "请对照任务目标说明是否已经做完。" };
}

/**
 * 中途答疑：执行 Agent 有疑问 → 融融代答（不计 L1 askCount）
 * @param {string} blendHeartRoot
 * @param {{ runId: string, openQuestion: string, workerSessionId?: string|null, agentId?: string }} opts
 */
export async function clarifyForWorker(blendHeartRoot, opts) {
  const run = readRun(blendHeartRoot, opts.runId);
  const job = run?.jobId ? getJob(blendHeartRoot, String(run.jobId)) : null;
  const companion = readCompanionConfig(blendHeartRoot);
  const sup = /** @type {any} */ (job)?.supervisor || {};
  const functionId = String(sup.function || "batch_supervisor");
  const fn = loadFunctionConfig(companion, functionId, sup);
  const clarCount = Number(run?.clarificationCount || 0);
  const used = clarCount + Number(run?.supervisorRound || 0);
  const maxC = Number(fn.maxRounds ?? 5);

  if (used >= maxC) {
    patchRun(blendHeartRoot, opts.runId, {
      status: "needs_user",
      message: "maxRounds exhausted",
    });
    appendDialogue(
      blendHeartRoot,
      opts.runId,
      `[${nowBeijingTime()}] [待用户] function=${functionId} maxRounds=${maxC}`,
    );
    return { status: "needs_user", reason: "max_rounds" };
  }

  const decision = classifyDecision(opts.openQuestion, String(run?.outputText || ""), {
    functionId,
    companion,
    jobSupervisor: sup,
  });

  if (decision.level === "block") {
    patchRun(blendHeartRoot, opts.runId, {
      status: "needs_user",
      clarificationCount: clarCount + 1,
    });
    appendDialogue(
      blendHeartRoot,
      opts.runId,
      `[${nowBeijingTime()}] [待用户] pending_user_decision function=${functionId} reason=${decision.reason}\n问：${opts.openQuestion}`,
    );
    return { status: "needs_user", decision };
  }

  const prefix = "[融融代决]";
  let answer = `${prefix} 按任务范围内可逆选择继续：${opts.openQuestion}`;
  if (!isBatchStubMode() && opts.workerSessionId) {
    try {
      const rongSid = await ensureRongrongSession(blendHeartRoot, { fresh: true });
      const base = await resolveOpencodeBaseUrl(blendHeartRoot);
      const planned = await ocPost(
        base,
        rongSid,
        "bh-rongrong",
        composeRongrongIdlePrompt({
          instruction: normalizeSupervisorInstruction(fn.instruction),
          jobPrompt: job?.prompt || "",
          latestReply: opts.openQuestion,
          round: used + 1,
          maxRounds: maxC,
        }),
      );
      const fromLlm = parseSupervisorJson(planned);
      if (String(fromLlm?.action || "") === "needs_user") {
        patchRun(blendHeartRoot, opts.runId, {
          status: "needs_user",
          clarificationCount: clarCount + 1,
        });
        appendDialogue(
          blendHeartRoot,
          opts.runId,
          `[${nowBeijingTime()}] [待用户] clarify function=${functionId} source=llm\n${fromLlm.message || opts.openQuestion}`,
        );
        return { status: "needs_user", decision: { level: "block", reason: "instruction" } };
      }
      if (planned) answer = `${prefix} ${planned}`;
      const { postUserMessage } = await import("../../tools/bh-batch-runner/opencode.mjs");
      await postUserMessage(
        base,
        String(opts.workerSessionId),
        opts.agentId || "build",
        `【融融代用户】${answer}`,
      );
    } catch (e) {
      answer = `${prefix} （OpenCode 不可达，使用默认继续）${e?.message || e}`;
    }
  }

  patchRun(blendHeartRoot, opts.runId, { clarificationCount: clarCount + 1 });
  appendDialogue(
    blendHeartRoot,
    opts.runId,
    `[${nowBeijingTime()}] ${answer}\nfunction=${functionId} decision=${decision.level}`,
  );
  return { status: "continued", decision, answer };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} message
 */
export async function chatWithRongrong(blendHeartRoot, message) {
  const text = String(message || "").trim();
  if (!text) return { reply: "你想问融融什么？", sessionId: null };
  const { probeOpencode } = await import("./bh-batch-runner-config-lib.js");
  const probe = await probeOpencode(blendHeartRoot);
  if (!probe.ok) {
    return {
      reply:
        "OpenCode 未连接，融融现在无法真正对话。请点控制台顶栏「开启链接」（需 BH_BATCH_STUB=0），连上后再发一句。",
      error: "opencode_unavailable",
      sessionId: null,
      stub: false,
    };
  }
  const sid = await ensureRongrongSession(blendHeartRoot);
  const base = await resolveOpencodeBaseUrl(blendHeartRoot);
  const reply = await ocPost(base, sid, "bh-rongrong", text);
  if (reply) return { reply, sessionId: sid };
  const { fetchSessionMessages } = await import("../../tools/bh-batch-runner/opencode.mjs");
  const { latestCompletedAssistantTurn } = await import(
    "../../tools/bh-batch-runner/opencode-message-lib.mjs"
  );
  const raw = await fetchSessionMessages(base, sid);
  const turn = latestCompletedAssistantTurn(raw);
  if (turn.text && turn.completed > turn.userCreated) {
    return { reply: turn.text, sessionId: sid };
  }
  if (turn.finish === "error" || turn.error) {
    const detail = String(turn.error || "模型流式中断").slice(0, 120);
    return {
      reply: `融融这轮生成失败（${detail}），请再试一次。`,
      sessionId: sid,
      error: "generation_failed",
    };
  }
  return { reply: "融融这轮想太久了，请再试一次。", sessionId: sid };
}

/**
 * 读融融会话历史（不新建 session）
 * @param {string} blendHeartRoot
 */
export async function readRongrongChat(blendHeartRoot) {
  const sid = readRongrongSession(blendHeartRoot).sessionId;
  if (!sid || sid === "stub-rongrong-session") {
    return { sessionId: null, messages: [] };
  }
  const { probeOpencode } = await import("./bh-batch-runner-config-lib.js");
  const probe = await probeOpencode(blendHeartRoot);
  if (!probe.ok) {
    return { sessionId: sid, messages: [], error: "opencode_unavailable" };
  }
  try {
    const base = await resolveOpencodeBaseUrl(blendHeartRoot);
    const { fetchSession, fetchSessionMessages } = await import(
      "../../tools/bh-batch-runner/opencode.mjs"
    );
    const sess = await fetchSession(base, String(sid));
    if (!sess) return { sessionId: sid, messages: [], busy: false };
    const { sessionMessagesToChatLog, hasInFlightAssistant, sessionLooksIdle } = await import(
      "../../tools/bh-batch-runner/opencode-message-lib.mjs"
    );
    const raw = await fetchSessionMessages(base, String(sid));
    const busy =
      sessionLooksIdle(sess) === false || hasInFlightAssistant(raw);
    return { sessionId: sid, messages: sessionMessagesToChatLog(raw), busy };
  } catch (e) {
    return { sessionId: sid, messages: [], error: String(e?.message || e) };
  }
}

/**
 * 清空融融聊天记录：删除会话状态，下次对话从新会话开始。
 * @param {string} blendHeartRoot
 */
export function clearRongrongChat(blendHeartRoot) {
  const cfg = readCompanionConfig(blendHeartRoot);
  const abs = sessionStatePath(blendHeartRoot, cfg);
  try {
    fs.rmSync(abs, { force: true });
  } catch {
    /* ignore */
  }
  return { ok: true };
}
function defaultL2Verdict(run, round, maxRounds) {
  const text = String(run?.outputText || "");
  if (/batch_completion[\s\S]*"completed"\s*:\s*true/i.test(text) || /\[stub\] completed/i.test(text)) {
    return { verdict: "verified", instruction: null, summary: "L1 明确完成，产出可对照任务目标。" };
  }
  if (round >= maxRounds) {
    return { verdict: "exhausted", instruction: null, summary: "监督轮次用尽仍无法确认。" };
  }
  return {
    verdict: "continue",
    instruction: "请对照任务目标补齐未完成项，并再次明确 completed。",
    summary: "尚不能判定完成。",
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} run
 */
async function tickL2(blendHeartRoot, run) {
  const job = run.jobId ? getJob(blendHeartRoot, String(run.jobId)) : null;
  const sup = /** @type {any} */ (job)?.supervisor;
  if (!sup?.enabled) return { skipped: true };
  const companion = readCompanionConfig(blendHeartRoot);
  const functionId = String(sup.function || "batch_supervisor");
  const fn = loadFunctionConfig(companion, functionId, sup);
  if (!fn.enabled) return { skipped: true };

  const round = Number(run.supervisorRound || 0) + 1;
  const maxRounds = Number(fn.maxRounds ?? 5);
  let verdict = defaultL2Verdict(run, round, maxRounds);

  if (!isBatchStubMode() && run.sessionId) {
    try {
      const rongSid = await ensureRongrongSession(blendHeartRoot, { fresh: true });
      const base = await resolveOpencodeBaseUrl(blendHeartRoot);
      const logAbs = runLogPath(blendHeartRoot, String(run.id));
      const logTail = fs.existsSync(logAbs) ? fs.readFileSync(logAbs, "utf8").slice(-3000) : "";
      const planned = await ocPost(
        base,
        rongSid,
        "bh-rongrong",
        `${watchingRulesText(normalizeSupervisorInstruction(fn.instruction))}\n你是融融，验收跑批。只回复 JSON：{"verdict":"verified"|"rejected"|"continue","summary":"...","instruction":"给执行 Agent 的下一句或null"}。\n任务：${job?.prompt || ""}\nlog:\n${logTail}`,
      );
      const parsed = parseSupervisorJson(planned);
      if (parsed?.verdict) {
        verdict = {
          verdict: String(parsed.verdict),
          summary: String(parsed.summary || ""),
          instruction: parsed.instruction || null,
        };
      }
      if (verdict.verdict === "continue" && verdict.instruction) {
        const { postUserMessage } = await import("../../tools/bh-batch-runner/opencode.mjs");
        await postUserMessage(
          base,
          String(run.sessionId),
          String(job?.agentId || "build"),
          `【融融监工】${verdict.instruction}`,
        );
      }
    } catch (e) {
      appendDialogue(
        blendHeartRoot,
        String(run.id),
        `[${nowBeijingTime()}] [融融] L2 OpenCode 失败 ${e?.message || e}`,
      );
    }
  }

  appendDialogue(
    blendHeartRoot,
    String(run.id),
    `[${nowBeijingTime()}] [融融] L2 round=${round}/${maxRounds} verdict=${verdict.verdict}\n${verdict.summary || ""}`,
  );

  if (verdict.verdict === "verified") {
    writeReport(
      blendHeartRoot,
      String(run.id),
      `# 融融验收 ${run.id}\n\n- 结论：**verified**\n- round: ${round}\n- ${verdict.summary || ""}\n`,
    );
    patchRun(blendHeartRoot, String(run.id), {
      status: "success",
      supervisorVerified: true,
      supervisorRound: round,
      finishedAt: new Date().toISOString(),
    });
    if (job) maybeCloseJobOnSuccess(blendHeartRoot, job, { status: "success", supervisorVerified: true, runId: String(run.id) });
    return { verdict: "verified" };
  }

  if (verdict.verdict === "rejected" || verdict.verdict === "exhausted" || round >= maxRounds) {
    const status = verdict.verdict === "rejected" ? "supervisor_rejected" : "supervisor_exhausted";
    writeReport(
      blendHeartRoot,
      String(run.id),
      `# 融融验收 ${run.id}\n\n- 结论：**${status}**\n- round: ${round}\n- ${verdict.summary || ""}\n`,
    );
    patchRun(blendHeartRoot, String(run.id), {
      status,
      supervisorRound: round,
      finishedAt: new Date().toISOString(),
      error: status,
    });
    return { verdict: status };
  }

  patchRun(blendHeartRoot, String(run.id), { supervisorRound: round });
  return { verdict: "continue", round };
}

/**
 * @param {string} blendHeartRoot
 */
export async function agentTick(blendHeartRoot) {
  const pending = listRuns(blendHeartRoot, { limit: 80 }).filter((r) =>
    ["pending_supervisor", "needs_user"].includes(String(r.status)),
  );
  /** @type {unknown[]} */
  const actions = [];
  for (const run of pending) {
    touchHeartbeat(blendHeartRoot, String(run.id));
    if (run.status === "needs_user") continue;
    actions.push(await tickL2(blendHeartRoot, run));
  }
  return { pending: pending.length, actions };
}
