/**
 * bh-agent-lib — 融融：中途答疑 · L2 验收 · 对话 · 报告
 */
import fs from "node:fs";
import path from "node:path";
import { composePersonalContext } from "../../bh-agent/personal/context.mjs";
import { handlePersonalIntent } from "../../bh-agent/personal/chat-intents.mjs";
import { handleBHAction, composeBHContext } from "../../bh-agent/personal/bh-actions.mjs";
import { normalizeChatMessageTimes, mergeChatRows } from "../../bh-agent/personal/chat-history.mjs";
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
import {
  envMissingToolLabels,
  getEnvSnapshot,
  resolveSupervisorEnvGate,
} from "./bh-local-env-lib.js";
import {
  parseBatchCompletion,
  isL1Complete,
  isWelcomeGateText,
} from "../../tools/bh-batch-runner/opencode-completion-lib.mjs";

/**
 * 融融聊天孤儿判定阈值：前后端等待均为 60s，超过 90s（+30s 缓冲）仍未完成的
 * assistant 消息视为中断残留（空壳），由后台自愈中止会话收口，避免永久卡“思考中”。
 */
const RONGRONG_ORPHAN_MS = 90000;

/**
 * @param {string} blendHeartRoot
 */
export function reportsDir(blendHeartRoot, cfg) {
  return path.join(blendHeartRoot, "config/blend-heart/reports");
}

/**
 * @param {string} blendHeartRoot
 */
export function dialoguesDir(blendHeartRoot, cfg) {
  return path.join(blendHeartRoot, "config/blend-heart/dialogues");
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
    "config/blend-heart/chat/session.json",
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
      { ...readRongrongSession(blendHeartRoot), sessionId, at: new Date().toISOString(), opencode: fingerprint || null },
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

async function ocPost(base, sessionId, agentId, text, opts = {}) {
  const { postUserMessage, fetchSessionMessages, waitForAssistantReply } = await import(
    "../../tools/bh-batch-runner/opencode.mjs"
  );
  const { extractAssistantText, latestCompletedAssistantTurn } = await import(
    "../../tools/bh-batch-runner/opencode-message-lib.mjs"
  );
  const prior = await fetchSessionMessages(base, sessionId);
  const before = extractAssistantText(prior);
  const beforeLast = latestCompletedAssistantTurn(prior).text;
  const posted = await postUserMessage(base, sessionId, agentId, text, opts.system);
  if (!posted?.ok) {
    throw new Error(
      `postPrompt failed: ${posted?.status} ${String(posted?.raw || "").slice(0, 240)}`,
    );
  }
  // 会话失效自动补建后，用新会话继续等待回复
  const sid = posted.sessionId || sessionId;
  const waitMs = Number(opts.timeoutMs || 120000);
  return waitForAssistantReply(base, sid, {
    beforeLen: before.length,
    beforeLast,
    timeoutMs: waitMs,
    pollMs: opts.pollMs,
    quietMs: opts.quietMs,
    // 旧孤儿消息超阈值后不再算在途：新一轮回复一完成即可返回，不被空壳卡满
    orphanMs: waitMs + 30000,
  });
}

/**
 * 取执行 Agent 会话里最近的工具证据（write/bash 等：输入路径/内容 + 结果）。
 * 融融据此按"实际落盘证据"验收，而不是只信回复口播。
 * @param {string} base
 * @param {string} sessionId
 */
async function workerToolEvidence(base, sessionId) {
  if (!base || !sessionId) return "";
  try {
    const { fetchSessionMessages } = await import("../../tools/bh-batch-runner/opencode.mjs");
    const msgs = await fetchSessionMessages(base, sessionId);
    if (!Array.isArray(msgs) || !msgs.length) return "";
    const lines = [];
    for (const msg of msgs) {
      const role = String(msg?.type || msg?.role || "");
      if (role && !/assistant/i.test(role)) continue;
      const content = Array.isArray(msg?.content) ? msg.content : [];
      for (const p of content) {
        if (String(p?.type || "") !== "tool") continue;
        const name = String(p?.name || p?.tool || "tool");
        const st = /** @type {any} */ (p?.state);
        const input = st?.input;
        const inputStr =
          input != null && typeof input === "object"
            ? JSON.stringify(input)
            : String(input ?? "");
        const outParts = Array.isArray(st?.content) ? st.content : [];
        const outStr = outParts
          .map((o) => (o?.type === "text" ? String(o.text || "") : ""))
          .join(" ")
          .trim();
        const bit = `${name} input=${inputStr.slice(0, 300)}${outStr ? ` out=${outStr.slice(0, 300)}` : ""}`;
        lines.push(bit.slice(0, 420));
        if (lines.length >= 6) break;
      }
      if (lines.length >= 6) break;
    }
    return lines.join("\n").slice(0, 3000);
  } catch {
    return "";
  }
}

/**
 * 调融融并自动重试一次：冷启动/卡生成导致空回复时换新会话再问，
 * 避免偶发超时直接回退 confirm 白耗一轮。
 * @param {string} blendHeartRoot
 * @param {string} prompt
 * @param {{ timeoutMs?: number }} [opts]
 */
async function askRongrong(blendHeartRoot, prompt, opts = {}) {
  const base = await resolveOpencodeBaseUrl(blendHeartRoot);
  const timeoutMs = Number(opts.timeoutMs || 120000);
  let sid = await ensureRongrongSession(blendHeartRoot, { fresh: true });
  let raw = await ocPost(base, sid, "bh-rongrong", prompt, { timeoutMs });
  if (!String(raw || "").trim()) {
    sid = await ensureRongrongSession(blendHeartRoot, { fresh: true });
    raw = await ocPost(base, sid, "bh-rongrong", prompt, { timeoutMs });
  }
  return raw;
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

/**
 * completed=false 的完成确认是否仅因本机缺失工具被阻塞（forceComplete 收口判据）。
 * 用缺失工具名匹配 blocked_reason / open_question / summary，确定性判断、不依赖模型强弱。
 * @param {Record<string, unknown>} completion
 * @param {string[]} missingLabels
 */
function isEnvBlockedByMissingTools(completion, missingLabels) {
  if (!Array.isArray(missingLabels) || !missingLabels.length) return false;
  const hay = [
    completion?.blocked_reason,
    completion?.open_question,
    completion?.summary,
  ]
    .map((x) => String(x || ""))
    .join(" ")
    .toLowerCase();
  if (!hay.trim()) return false;
  return missingLabels.some((label) => hay.includes(String(label).toLowerCase()));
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

  // 结构化完成握手：执行 Agent 已按约定格式回复 batch_completion 且 completed=true
  // （含 blocked_reason 的“可做部分完成、剩余步骤被环境/约束阻塞”情形）→ 直接 verified，
  // 与 L1 完成问询口径一致；不交给融融反复判停驻，避免 forceComplete 下确认死循环。
  const fullLatest = String(opts.latestReply || "").trim();
  const structured = fullLatest ? parseBatchCompletion(fullLatest) : { ok: false };
  if (structured.ok && !isWelcomeGateText(String(structured.completion.summary || ""))) {
    if (isL1Complete(structured.completion)) {
      const blocked = String(structured.completion.blocked_reason || "").trim();
      const message = blocked
        ? `执行 Agent 已按约定格式确认完成（completed=true）；剩余步骤被阻塞：${blocked}。可做部分完成即按完成收口，不再转待用户/反复确认。`
        : "执行 Agent 已按约定格式确认完成（completed=true）。";
      patchRun(blendHeartRoot, opts.runId, { supervisorRound: round });
      appendDialogue(
        blendHeartRoot,
        opts.runId,
        `[${nowBeijingTime()}] [融融] action=verified source=batch_completion round=${round}/${maxRounds}\n${message}`,
      );
      writeReport(
        blendHeartRoot,
        opts.runId,
        `# 融融验收 ${opts.runId}\n\n- 结论：**verified**（结构化 batch_completion）\n- round: ${round}\n- source: batch_completion\n- ${message}\n`,
      );
      return { action: "verified", round, source: "batch_completion" };
    }
    // 作业要求必须完成（forceComplete）+ 阻塞原因指向本机缺失工具：
    // 确定性判"可做部分完成即按完成收口"，不依赖融融模型强弱，避免 confirm 死循环。
    if (fn.forceComplete === true) {
      const missing = envMissingToolLabels(
        await getEnvSnapshot(blendHeartRoot).catch(() => null),
      );
      if (isEnvBlockedByMissingTools(structured.completion, missing)) {
        const message = `作业设置必须完成（forceComplete），且阻塞原因为本机缺失工具（${missing.join("、")}）：执行 Agent 已完成本机可执行步骤（completed=false，blocked_reason 指向缺失工具）。按"可做部分完成即按完成收口"验收放行，不再转待用户/反复确认。`;
        patchRun(blendHeartRoot, opts.runId, { supervisorRound: round });
        appendDialogue(
          blendHeartRoot,
          opts.runId,
          `[${nowBeijingTime()}] [融融] action=verified source=forceComplete_env_blocked round=${round}/${maxRounds}\n${message}`,
        );
        writeReport(
          blendHeartRoot,
          opts.runId,
          `# 融融验收 ${opts.runId}\n\n- 结论：**verified**（forceComplete · 环境阻塞收口）\n- round: ${round}\n- source: forceComplete_env_blocked\n- ${message}\n`,
        );
        return { action: "verified", round, source: "forceComplete_env_blocked" };
      }
    }
  }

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
      const base = await resolveOpencodeBaseUrl(blendHeartRoot);
      const evidence = await workerToolEvidence(base, String(opts.workerSessionId));
      const envFacts = await resolveSupervisorEnvGate(blendHeartRoot).catch(() => "");
      const planned = await askRongrong(
        blendHeartRoot,
        composeRongrongIdlePrompt({
          instruction: normalizeSupervisorInstruction(fn.instruction),
          jobPrompt: job?.prompt || "",
          latestReply: evidence ? `${latest}\n\n【本轮工具证据】\n${evidence}` : latest,
          round,
          maxRounds,
          envFacts,
          forceComplete: fn.forceComplete === true,
        }),
        { timeoutMs: 120000 },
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

  let action = parsed.action;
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
    // 作业要求必须完成（forceComplete）：不转待用户，降级为 confirm 继续推进，
    // 由执行 Agent 按默认口径收口，直到 verified 或轮次用尽。
    if (fn.forceComplete === true) {
      appendDialogue(
        blendHeartRoot,
        opts.runId,
        `[${nowBeijingTime()}] [自动继续] action=needs_user source=${source} round=${round}/${maxRounds}，但作业要求必须完成（forceComplete），不转待用户，转 confirm 继续\n${parsed.message || "（需继续完成）"}`,
      );
      action = "confirm";
      parsed.message = `${parsed.message || "请继续完成剩余工作。"}（作业设置为必须完成，不转待用户）`;
    } else {
      appendDialogue(
        blendHeartRoot,
        opts.runId,
        `[${nowBeijingTime()}] [融融] action=needs_user source=${source} round=${round}/${maxRounds}\n${parsed.message || "（需用户确认）"}`,
      );
      patchRun(blendHeartRoot, opts.runId, { status: "needs_user" });
      return { action: "needs_user", round, source };
    }
  }

  const prefix = action === "confirm" ? "【融融确认是否完成】" : "【融融代用户】";
  const body =
    parsed.message ||
    (action === "confirm"
      ? "请对照任务目标说明：做完了哪些、产物在哪、还有没有没做的。"
      : "[融融代决] 按任务范围继续。");
  const { composeCompletionAskPrompt } = await import(
    "../../tools/bh-batch-runner/opencode-completion-lib.mjs"
  );
  const completionAsk = composeCompletionAskPrompt("", {
    forceComplete: fn.forceComplete === true,
  });
  const posted =
    action === "confirm" ? `${prefix}${body}\n\n${completionAsk}` : `${prefix}${body}`;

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
  const force = fn.forceComplete === true;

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
    // 作业要求必须完成（forceComplete）：不转待用户，落到下面的默认代答继续。
    if (force) {
      appendDialogue(
        blendHeartRoot,
        opts.runId,
        `[${nowBeijingTime()}] [自动继续] clarify 判需用户决策，但作业要求必须完成（forceComplete），不转待用户\n问：${opts.openQuestion}`,
      );
    } else {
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
  }

  const prefix = "[融融代决]";
  let answer = `${prefix} 按任务范围内可逆选择继续：${opts.openQuestion}`;
  if (!isBatchStubMode() && opts.workerSessionId) {
    try {
      const envFacts = await resolveSupervisorEnvGate(blendHeartRoot).catch(() => "");
      const planned = await askRongrong(
        blendHeartRoot,
        composeRongrongIdlePrompt({
          instruction: normalizeSupervisorInstruction(fn.instruction),
          jobPrompt: job?.prompt || "",
          latestReply: opts.openQuestion,
          round: used + 1,
          maxRounds: maxC,
          envFacts,
          forceComplete: fn.forceComplete === true,
        }),
        { timeoutMs: 120000 },
      );
      const fromLlm = parseSupervisorJson(planned);
      if (String(fromLlm?.action || "") === "needs_user" && !force) {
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
      if (String(fromLlm?.action || "") === "needs_user") {
        // forceComplete：把融融的待决说明当自动继续指令回帖，不转待用户。
        answer = `${prefix}（作业要求必须完成，不转待用户）${fromLlm.message ? ` ${fromLlm.message}` : ` 按任务范围内可逆默认继续：${opts.openQuestion}`}`;
      } else if (planned) {
        answer = `${prefix} ${planned}`;
      }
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
 * 执行 Agent 停在 question 弹窗（opencode question 工具）：
 * 交给融融判定——可逆则代答（返回所选选项 label），不可逆/红线则转 needs_user。
 * Runner 拿到返回值后再调 /question/:id/reply 落盘选项。
 * @param {string} blendHeartRoot
 * @param {{ runId: string, question: string, options: string[], workerSessionId?: string|null, agentId?: string }} opts
 */
export async function answerPendingQuestion(blendHeartRoot, opts) {
  const run = readRun(blendHeartRoot, opts.runId);
  const job = run?.jobId ? getJob(blendHeartRoot, String(run.jobId)) : null;
  const companion = readCompanionConfig(blendHeartRoot);
  const sup = /** @type {any} */ (job)?.supervisor || {};
  const functionId = String(sup.function || "batch_supervisor");
  const fn = loadFunctionConfig(companion, functionId, sup);
  const clarCount = Number(run?.clarificationCount || 0);
  const round = clarCount + Number(run?.supervisorRound || 0) + 1;
  const maxRounds = Number(fn.maxRounds ?? 5);
  const question = String(opts.question || "").slice(-2000);
  const options = (Array.isArray(opts.options) ? opts.options : [])
    .map((o) => String(o || "").trim())
    .filter(Boolean);
  const optionLine = options.length ? `\n可选：${options.join(" / ")}` : "";

  if (round > maxRounds) {
    patchRun(blendHeartRoot, opts.runId, {
      status: "needs_user",
      error: "question_max_rounds",
      clarificationCount: clarCount + 1,
    });
    appendDialogue(
      blendHeartRoot,
      opts.runId,
      `[${nowBeijingTime()}] [待用户] question maxRounds=${maxRounds}\n问：${question}`,
    );
    return { action: "needs_user", reason: "max_rounds", round };
  }

  if (!fn.enabled) {
    patchRun(blendHeartRoot, opts.runId, {
      status: "needs_user",
      clarificationCount: clarCount + 1,
    });
    appendDialogue(
      blendHeartRoot,
      opts.runId,
      `[${nowBeijingTime()}] [待用户] question function_disabled\n问：${question}`,
    );
    return { action: "needs_user", reason: "function_disabled", round };
  }

  // 作业要求必须完成（forceComplete）：融融判 needs_user 时不转待用户，
  // 按任务范围内可逆默认（第一个选项）代答继续，日志留痕。
  const force = fn.forceComplete === true;

  appendDialogue(
    blendHeartRoot,
    opts.runId,
    `[${nowBeijingTime()}] [执行 Agent] 挂起提问\n${question}${optionLine}`,
  );

  let action = "answer";
  let message = "";
  let source = "fallback";
  if (!isBatchStubMode() && opts.workerSessionId) {
    try {
      const envFacts = await resolveSupervisorEnvGate(blendHeartRoot).catch(() => "");
      const planned = await askRongrong(
        blendHeartRoot,
        composeRongrongIdlePrompt({
          instruction: normalizeSupervisorInstruction(fn.instruction),
          jobPrompt: job?.prompt || "",
          latestReply: `${question}${optionLine}`,
          round,
          maxRounds,
          envFacts,
          forceComplete: fn.forceComplete === true,
        }),
        { timeoutMs: 120000 },
      );
      const fromLlm = parseSupervisorJson(planned);
      const llmAction = String(fromLlm?.action || "");
      if (["answer", "confirm", "verified", "needs_user"].includes(llmAction)) {
        action = llmAction;
        message = String(fromLlm?.message || "");
        source = "llm";
      } else {
        appendDialogue(
          blendHeartRoot,
          opts.runId,
          `[${nowBeijingTime()}] [融融] question LLM 未给出合法 action，回退默认代答。原文：${idleLlmRawPreview(planned)}`,
        );
      }
    } catch (e) {
      appendDialogue(
        blendHeartRoot,
        opts.runId,
        `[${nowBeijingTime()}] [融融] question OpenCode 失败 ${e?.message || e}`,
      );
    }
  }

  if (action === "needs_user") {
    if (force) {
      const fallback = options[0] || "";
      patchRun(blendHeartRoot, opts.runId, { clarificationCount: clarCount + 1 });
      appendDialogue(
        blendHeartRoot,
        opts.runId,
        `[${nowBeijingTime()}] [自动继续] question 融融判需用户决策，但作业要求必须完成（forceComplete），不转待用户，按可逆默认选项代答：${fallback}${message ? `\n融融说明：${message}` : ""}`,
      );
      return { action: "answer", answer: fallback, round, source: "forceComplete", message };
    }
    patchRun(blendHeartRoot, opts.runId, {
      status: "needs_user",
      clarificationCount: clarCount + 1,
    });
    appendDialogue(
      blendHeartRoot,
      opts.runId,
      `[${nowBeijingTime()}] [融融] question needs_user source=${source} round=${round}/${maxRounds}\n${message || question}`,
    );
    return { action: "needs_user", round, source, message };
  }

  // 选定选项：融融 message 命中的 label 优先；吃不准给第一个可立即执行的默认。
  let answer = options[0] || "";
  if (source === "llm" && options.length > 1) {
    const hit = options.find((o) => message.includes(o));
    if (hit) answer = hit;
  }
  patchRun(blendHeartRoot, opts.runId, { clarificationCount: clarCount + 1 });
  appendDialogue(
    blendHeartRoot,
    opts.runId,
    `[${nowBeijingTime()}] [融融] question action=${action} source=${source} round=${round}/${maxRounds}\n代答：${answer}${message ? `\n${message}` : ""}`,
  );
  return { action: "answer", answer, round, source, message };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} message
 */
export async function chatWithRongrong(blendHeartRoot, message) {
  const text = String(message || "").trim();
  if (!text) return { reply: "你想问融融什么？", sessionId: null };
  const local = handlePersonalIntent(blendHeartRoot, text) || handleBHAction(blendHeartRoot, text);
  if (local) {
    saveLocalPersonalChat(blendHeartRoot, text, local.reply);
    return { ...local, status: "done", sessionId: null };
  }
  const { probeOpencode } = await import("./bh-batch-runner-config-lib.js");
  // 托管 opencode 偶发崩溃/自动重启：probe 本身会触发自愈，这里短时重试，
  // 避免用户消息恰好撞上「实例刚死 / 刚拉起」的重启窗口而立刻失败。
  let probe = await probeOpencode(blendHeartRoot);
  for (let attempt = 0; !probe.ok && attempt < 4; attempt++) {
    await new Promise((r) => setTimeout(r, 5000));
    probe = await probeOpencode(blendHeartRoot);
  }
  if (!probe.ok) {
    return {
      reply:
        "OpenCode 未连接，融融现在无法真正对话。请点控制台顶栏「开启链接」（若处于模拟模式，先设 BH_BATCH_STUB=0 或不设后重启 API），连上后再发一句。",
      error: "opencode_unavailable",
      sessionId: null,
      stub: false,
    };
  }
  const sid = await ensureRongrongSession(blendHeartRoot);
  const base = await resolveOpencodeBaseUrl(blendHeartRoot);
  // 后台自愈：会话残留超时未完成的孤儿消息时先中止收口，
  // 避免本轮发送又被空壳卡满等待，也避免界面继续报“思考中”。
  await healOrphanedRongrongSession(base, sid);
  // 聊天场景用更快的轮询/静默确认，缩短「模型已生成但界面还没收到」的等待
  const reply = await ocPost(base, sid, "bh-rongrong", text, {
    system: composePersonalContext(blendHeartRoot) + composeBHContext(blendHeartRoot, text),
    pollMs: 500,
    quietMs: 1200,
    timeoutMs: 60000,
  });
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
  return { reply: "回复超时（60 秒未收到回复），请再试一次。", sessionId: sid };
}

/**
 * 后台自愈：检测融融会话里超过阈值仍未完成的孤儿消息（assistant 只有
 * time.created、无 time.completed），命中则中止会话，让 OpenCode 把在途
 * 消息置为终态，解除“永久思考中”与下一轮被卡满超时。
 * @param {string} base
 * @param {string} sid
 * @returns {Promise<boolean>} true=检测到孤儿并已触发中止
 */
async function healOrphanedRongrongSession(base, sid) {
  try {
    const { fetchSessionMessages, abortSession } = await import(
      "../../tools/bh-batch-runner/opencode.mjs"
    );
    const { isOrphanedAssistant } = await import(
      "../../tools/bh-batch-runner/opencode-message-lib.mjs"
    );
    const raw = await fetchSessionMessages(base, sid);
    if (!Array.isArray(raw)) return false;
    const orphan = raw.some((m) => isOrphanedAssistant(m, RONGRONG_ORPHAN_MS));
    if (!orphan) return false;
    await abortSession(base, sid).catch(() => false);
    return true;
  } catch {
    return false;
  }
}

/**
 * 读融融会话历史（不新建 session）
 * @param {string} blendHeartRoot
 */
const activeChats = new Map();

function saveLocalPersonalChat(root, text, reply, requestId = crypto.randomUUID()) {
  const state = readRongrongSession(root);
  const time = Date.now();
  const localChats = [...(state.localChats || []),
    { id: `local-user-${requestId}`, role: "user", text, time },
    { id: `local-reply-${requestId}`, role: "rongrong", text: reply, time: time + 1 }].slice(-100);
  const abs = sessionStatePath(root, readCompanionConfig(root));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify({ ...state, localChats }, null, 2) + "\n", "utf8");
}

function withLocalPersonalChat(root, messages = []) {
  return mergeChatRows(messages, readRongrongSession(root).localChats || []);
}

function saveChatTurn(root, turn) {
  const state = readRongrongSession(root);
  const terminals = (state.chatTerminals || []).filter((entry) => entry.requestId !== turn.requestId && entry.sessionId === turn.sessionId);
  if (turn.status !== "done") terminals.push(turn);
  const abs = sessionStatePath(root, readCompanionConfig(root));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify({ ...state, chatTurn: turn, chatTerminals: terminals.slice(-30) }, null, 2) + "\n", "utf8");
}

export async function streamRongrongChat(root, message, { requestId, signal, onEvent }) {
  const text = String(message || "").trim();
  if (!text) throw new Error("请输入消息。");
  if (activeChats.has(root)) throw new Error("融融正在回复，请先取消当前生成。");
  if (readRongrongSession(root).chatTurn?.needsAbortConfirmation) throw Object.assign(new Error("上一次停止尚未确认，请重试停止后再发送。"), { code: "cancel_unconfirmed" });
  signal.throwIfAborted();
  const local = handlePersonalIntent(root, text) || handleBHAction(root, text);
  if (local) {
    saveLocalPersonalChat(root, text, local.reply, requestId);
    onEvent("delta", { text: local.reply, requestId });
    return { ...local, status: "done", sessionId: null };
  }
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort, { once: true });
  const turn = { requestId, controller, sessionId: null, text, reply: "", startedAt: Date.now() };
  turn.finished = new Promise((resolve) => { turn.resolveFinished = resolve; });
  activeChats.set(root, turn);
  let status = "error";
  let errorText = "";
  try {
    controller.signal.throwIfAborted();
    const { probeOpencode } = await import("./bh-batch-runner-config-lib.js");
    const probe = await probeOpencode(root);
    controller.signal.throwIfAborted();
    if (!probe.ok) throw new Error("OpenCode 未连接，请先开启链接。");
    turn.sessionId = await ensureRongrongSession(root);
    controller.signal.throwIfAborted();
    const base = await resolveOpencodeBaseUrl(root);
    turn.base = base;
    await healOrphanedRongrongSession(base, turn.sessionId);
    controller.signal.throwIfAborted();
    const { streamOpencodeChat } = await import("../../tools/bh-batch-runner/opencode-chat-stream.mjs");
    const out = await streamOpencodeChat({ base, sessionId: turn.sessionId, text, system: composePersonalContext(root) + composeBHContext(root, text),
      signal: controller.signal,
      onEvent: (type, data) => {
        if (type === "delta") turn.reply = data.text;
        if (type === "status") turn.phase = data.phase;
        onEvent(type, { ...data, requestId });
      },
    });
    status = "done";
    return out;
  } catch (error) {
    if (error?.code === "cancel_unconfirmed") {
      turn.needsAbortConfirmation = true;
      turn.phase = "cancel_pending";
      turn.error = String(error.message || error);
      status = "cancel_pending";
      errorText = turn.error;
      throw error;
    }
    status = controller.signal.aborted ? "cancelled" : "error";
    errorText = status === "error" ? String(error?.message || error) : "";
    if (status === "cancelled") return { status, reply: turn.reply, sessionId: turn.sessionId };
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
    turn.terminalStatus = status;
    try { if (turn.sessionId) saveChatTurn(root, {
      requestId, sessionId: turn.sessionId, userText: text, reply: turn.reply,
      status, error: errorText, startedAt: turn.startedAt, needsAbortConfirmation: Boolean(turn.needsAbortConfirmation),
    }); } finally {
      if (activeChats.get(root) === turn && !turn.needsAbortConfirmation) activeChats.delete(root);
      turn.resolveFinished();
    }
  }
}

export async function readRongrongChat(blendHeartRoot) {
  const saved = readRongrongSession(blendHeartRoot);
  const sid = saved.sessionId;
  const active = activeChats.get(blendHeartRoot);
  const pending = Boolean(active?.needsAbortConfirmation || saved.chatTurn?.needsAbortConfirmation);
  const current = active || (pending ? saved.chatTurn : null);
  const metadata = { busy: Boolean(active || pending), requestId: current?.requestId || null, status: pending ? "cancel_pending" : active ? "running" : null, phase: pending ? "cancel_pending" : active?.phase || null, reply: current?.reply || "", code: pending ? "cancel_unconfirmed" : null, startedAt: current?.startedAt || null, userText: active?.text || current?.userText || "" };
  if (!sid || sid === "stub-rongrong-session") {
    return { sessionId: null, messages: withLocalPersonalChat(blendHeartRoot), ...metadata };
  }
  const { probeOpencode } = await import("./bh-batch-runner-config-lib.js");
  const probe = await probeOpencode(blendHeartRoot);
  if (!probe.ok) {
    return { sessionId: sid, messages: withLocalPersonalChat(blendHeartRoot), error: "opencode_unavailable", ...metadata };
  }
  try {
    const base = await resolveOpencodeBaseUrl(blendHeartRoot);
    const { fetchSession, fetchSessionMessages } = await import(
      "../../tools/bh-batch-runner/opencode.mjs"
    );
    const sess = await fetchSession(base, String(sid));
    if (!sess) return { sessionId: sid, messages: withLocalPersonalChat(blendHeartRoot), ...metadata };
    const {
      sessionMessagesToChatLog,
      hasInFlightAssistant,
      sessionLooksIdle,
      isOrphanedAssistant,
    } = await import("../../tools/bh-batch-runner/opencode-message-lib.mjs");
    const raw = await fetchSessionMessages(base, String(sid));
    const orphanStuck =
      Array.isArray(raw) && raw.some((m) => isOrphanedAssistant(m, RONGRONG_ORPHAN_MS));
    let busy =
      sessionLooksIdle(sess) === false ||
      hasInFlightAssistant(raw, { orphanMs: RONGRONG_ORPHAN_MS });
    if (orphanStuck && !active && !pending) {
      // 后台自愈：孤儿消息卡死会话 → 中止一次，让 OpenCode 把在途消息置终态
      const { abortSession } = await import("../../tools/bh-batch-runner/opencode.mjs");
      const stopped = await abortSession(base, String(sid)).catch(() => false);
      busy = !stopped;
    }
    const messages = sessionMessagesToChatLog(normalizeChatMessageTimes(raw));
    const chatState = readRongrongSession(blendHeartRoot);
    const last = chatState.chatTurn;
    if (last?.sessionId === sid && !active && !pending) busy = false;
    {
      const correlations = [...(chatState.chatTerminals || []), ...(last ? [last] : []), ...(active ? [{ requestId: active.requestId, sessionId: active.sessionId, userText: active.text, reply: active.reply, status: active.needsAbortConfirmation ? "cancel_pending" : "streaming", startedAt: active.startedAt, error: active.error }] : [])];
      const unique = [...new Map(correlations.filter(x => x.sessionId === sid).map(x => [x.requestId, x])).values()];
      for (const terminal of unique) {
        let userIndex = messages.findIndex((m) => m.role === "user" && m.text === terminal.userText && m.time >= terminal.startedAt);
        if (userIndex < 0) userIndex = messages.findIndex((m) => m.role === "user" && m.text === terminal.userText && m.time >= terminal.startedAt - 2000);
        if (userIndex < 0) continue;
        messages[userIndex].requestId = terminal.requestId;
        const nextUser = messages.findIndex((m, index) => index > userIndex && m.role === "user");
        const end = nextUser < 0 ? messages.length : nextUser;
        const userTime = Number(messages[userIndex].time) || Number(terminal.startedAt) || 0;
        const row = { role: "rongrong", text: terminal.reply || "", status: terminal.status, error: terminal.error, time: userTime + 1, requestId: terminal.requestId };
        messages.splice(userIndex + 1, end - userIndex - 1, row);
      }
    }
    return { sessionId: sid, messages: withLocalPersonalChat(blendHeartRoot, messages), ...metadata, busy: active || pending ? true : busy };
  } catch (e) {
    return { sessionId: sid, messages: withLocalPersonalChat(blendHeartRoot), error: String(e?.message || e), ...metadata };
  }
}

export async function cancelRongrongChat(blendHeartRoot, requestId) {
  const active = activeChats.get(blendHeartRoot);
  if (active) {
    if (requestId && requestId !== active.requestId) return { ok: true, cancelled: false };
    if (active.needsAbortConfirmation) {
      if (active.cancelPromise) return active.cancelPromise;
      active.cancelPromise = (async () => {
        const { confirmOpencodeAbort } = await import("../../tools/bh-batch-runner/opencode-chat-stream.mjs");
        const confirmed = await confirmOpencodeAbort(active.base || await resolveOpencodeBaseUrl(blendHeartRoot), active.sessionId);
        if (!confirmed) return { ok: false, cancelled: false, busy: true, code: "cancel_unconfirmed", phase: "cancel_pending", requestId: active.requestId, sessionId: active.sessionId, reply: active.reply, message: "停止请求尚未得到 OpenCode 确认，请重试停止。" };
        saveChatTurn(blendHeartRoot, { requestId: active.requestId, sessionId: active.sessionId, userText: active.text, reply: active.reply, status: "cancelled", error: "", startedAt: active.startedAt, needsAbortConfirmation: false });
        if (activeChats.get(blendHeartRoot) === active) activeChats.delete(blendHeartRoot);
        return { ok: true, cancelled: true, busy: false, requestId: active.requestId, sessionId: active.sessionId, reply: active.reply };
      })();
      try { return await active.cancelPromise; } finally { active.cancelPromise = null; }
    }
    active.controller.abort();
    await active.finished;
    if (active.needsAbortConfirmation) return { ok: false, cancelled: false, busy: true, code: "cancel_unconfirmed", phase: "cancel_pending", requestId: active.requestId, sessionId: active.sessionId, reply: active.reply, message: active.error };
    if (active.terminalStatus === "done") return { ok: true, cancelled: false, requestId: active.requestId, reply: active.reply };
    return { ok: true, cancelled: true, requestId: active.requestId };
  }
  const saved = readRongrongSession(blendHeartRoot);
  if (saved.chatTurn?.needsAbortConfirmation && (!requestId || requestId === saved.chatTurn.requestId)) {
    const { confirmOpencodeAbort } = await import("../../tools/bh-batch-runner/opencode-chat-stream.mjs");
    const confirmed = await confirmOpencodeAbort(await resolveOpencodeBaseUrl(blendHeartRoot), saved.chatTurn.sessionId);
    if (!confirmed) return { ok: false, cancelled: false, busy: true, code: "cancel_unconfirmed", phase: "cancel_pending", requestId: saved.chatTurn.requestId, message: "停止请求尚未得到 OpenCode 确认，请重试停止。" };
    saveChatTurn(blendHeartRoot, { ...saved.chatTurn, status: "cancelled", error: "", needsAbortConfirmation: false });
    return { ok: true, cancelled: true, busy: false, requestId: saved.chatTurn.requestId, sessionId: saved.chatTurn.sessionId, reply: saved.chatTurn.reply };
  }
  // A delayed cancellation must never stop a later turn.
  if (requestId) return { ok: true, cancelled: false };
  const sid = readRongrongSession(blendHeartRoot).sessionId;
  if (!sid || sid === "stub-rongrong-session") return { ok: true, cancelled: false };
  try {
    const base = await resolveOpencodeBaseUrl(blendHeartRoot);
    const { confirmOpencodeAbort } = await import("../../tools/bh-batch-runner/opencode-chat-stream.mjs");
    const cancelled = await confirmOpencodeAbort(base, String(sid));
    return { ok: cancelled, cancelled, sessionId: sid, ...(cancelled ? {} : { code: "cancel_unconfirmed", message: "停止请求尚未得到 OpenCode 确认，请重试停止。" }) };
  } catch (e) {
    return { ok: false, cancelled: false, error: String(e?.message || e) };
  }
}

/**
 * 清空融融聊天记录：删除会话状态，下次对话从新会话开始。
 * @param {string} blendHeartRoot
 */
export function clearRongrongChat(blendHeartRoot) {
  if (activeChats.has(blendHeartRoot) || readRongrongSession(blendHeartRoot).chatTurn?.needsAbortConfirmation) throw Object.assign(new Error("请先确认当前回复已经停止，再清空聊天记录。"), { status: 409, code: "cancel_unconfirmed" });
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
      const base = await resolveOpencodeBaseUrl(blendHeartRoot);
      const logAbs = runLogPath(blendHeartRoot, String(run.id));
      const logTail = fs.existsSync(logAbs) ? fs.readFileSync(logAbs, "utf8").slice(-3000) : "";
      const envFacts = await resolveSupervisorEnvGate(blendHeartRoot).catch(() => "");
      const planned = await askRongrong(
        blendHeartRoot,
        [
          "# 融融监工指令（无人值守批跑 · L2 验收）",
          "",
          "## 一、你的角色",
          "你是 blend-heart 定时任务（无人值守批跑）的监工 Agent「融融」（batch_supervisor）。你不执行任务本身，只负责对照任务与 run.log 验收跑批结论。",
          "",
          "## 二、本轮上下文",
          `任务：${job?.prompt || ""}`,
          "",
          `run.log（尾）：\n${logTail}`,
          "",
          "## 三、监看要求",
          ...(envFacts ? [envFacts, ""] : []),
          watchingRulesText(normalizeSupervisorInstruction(fn.instruction)),
          '只回复 JSON：{"verdict":"verified"|"rejected"|"continue","summary":"...","instruction":"给执行 Agent 的下一句或null"}。',
        ]
          .filter(Boolean)
          .join("\n"),
        { timeoutMs: 120000 },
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
