#!/usr/bin/env node
/**
 * bh-console-api — blend-heart 控制台薄 BFF（P0 起步）
 *
 * 用法:
 *   cd blend-heart && node tools/bh-console-api/index.mjs
 *   node tools/bh-console-api/index.mjs --port 8787
 *
 * 路由:
 *   GET  /api/v1/health
 *   POST /api/v1/batch/opencode/restart
 *   POST /api/v1/batch/opencode/stop
 *   GET  /api/v1/modules
 *   GET  /api/v1/pack/topics[?pack=&q=&limit=]
 *   GET  /api/v1/pack/topics/:taskId
 *   PATCH /api/v1/pack/topics/:taskId/progress  { summary?, next?, native_hint? }
 *   GET/POST/PATCH/DELETE /api/v1/batch/jobs
 *   POST /api/v1/batch/jobs/:id/run
 *   GET /api/v1/batch/runs
 *   GET /api/v1/batch/runs/:id
 *   GET /api/v1/batch/overview
 *   GET /api/v1/docs/index
 *   GET /api/v1/docs/content?path=
 *   GET /api/v1/system/info
 *   GET /api/v1/system/doctor
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { nowBeijingTime } from "../../.opencode/lib/bh-beijing-time-lib.js";
import { agentReplyRows } from "../bh-batch-runner/opencode-message-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const CONSOLE_LOG_REL = "control/batch/console-api.log";

/**
 * 控制台结构化日志：写 control/batch/console-api.log 并镜像到 stdout/stderr。
 * @param {"info"|"warn"|"error"|"debug"} level
 * @param {string} category
 * @param {string} message
 */
function consoleLog(level, category, message) {
  const line = `[${nowBeijingTime()}] [${String(level || "info").toUpperCase().padEnd(5, " ")}] [${category || "system"}] ${message}`;
  try {
    fs.appendFileSync(path.join(ROOT, CONSOLE_LOG_REL), line + "\n", "utf8");
  } catch {
    /* ignore */
  }
  if (level === "error") console.error(line);
  else console.log(line);
}

/** 从托管 OpenCode 拉 JSON（带鉴权头与超时） */
async function ocGetJson(base, p) {
  const { opencodeAuthHeaders } = await import(
    pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode-probe-lib.mjs")).href
  );
  const res = await fetch(`${String(base || "").replace(/\/$/, "")}${p}`, {
    headers: { accept: "application/json", ...opencodeAuthHeaders(base) },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`opencode ${p} ${res.status}`);
  return res.json();
}

const portArg = process.argv.find((a, i) => process.argv[i - 1] === "--port");
const PORT = Number(portArg || process.env.BH_CONSOLE_PORT || 8787);

/** @type {typeof import('../../.opencode/lib/bh-topic-contract-lib.js')} */
let topicContract;
/** @type {typeof import('../../.opencode/lib/bh-topic-progress-lib.js')} */
let topicProgress;
/** @type {typeof import('../../.opencode/lib/bh-batch-jobs-lib.js')} */
let batchJobs;
/** @type {typeof import('../../.opencode/lib/bh-batch-runs-lib.js')} */
let batchRuns;
/** @type {typeof import('../../.opencode/lib/bh-batch-scheduler-lib.js')|null} */
let schedulerLib = null;
/** @type {typeof import('../bh-batch-runner/index.mjs')|null} */
let runnerMod = null;

const WEB_DIST = path.join(ROOT, "bh-web/dist");

/** @type {Record<string, { label?: string }>} */
let packRegistry = {};

async function loadLibs() {
  topicContract = await import(pathToFileURL(path.join(LIB, "bh-topic-contract-lib.js")).href);
  topicProgress = await import(pathToFileURL(path.join(LIB, "bh-topic-progress-lib.js")).href);
  batchJobs = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
  batchRuns = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
  const { loadPackConfig } = await import(pathToFileURL(path.join(LIB, "bh-pack-mount-lib.js")).href);
  packRegistry = loadPackConfig(ROOT).packs || {};
}

async function ensureSchedulerRunner() {
  if (!schedulerLib) {
    schedulerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-scheduler-lib.js")).href);
    runnerMod = await import(pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/index.mjs")).href);
  }
}

/** 消费 trigger-queue；executeRun 后台执行，不阻塞 HTTP */
async function dispatchSchedulerTick() {
  await ensureSchedulerRunner();
  const tickResult = await schedulerLib.schedulerTick(ROOT, {
    executeRunner: (run, job, loadResult) => {
      runnerMod
        .executeRun(ROOT, String(run.id), job, loadResult)
        .catch((e) => consoleLog("error", "runner", `run ${run.id} error: ${String(e?.message || e)}`));
      return Promise.resolve();
    },
  });
  try {
    const agentLib = await import(pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href);
    await agentLib.agentTick(ROOT);
  } catch (e) {
    consoleLog("error", "agent", `agent tick failed: ${String(e?.message || e)}`);
  }
  return tickResult;
}

function formatTickRuns(tickResult) {
  const started = (tickResult?.startedRuns || []).map((r) => ({
    id: r.id,
    jobId: r.jobId,
    topicId: r.topicId,
    status: r.status,
  }));
  const skipped = (tickResult?.skippedRuns || []).map((r) => ({
    id: r.id,
    jobId: r.jobId,
    topicId: r.topicId,
    status: r.status,
    message: r.message,
  }));
  return { startedRuns: started, skippedRuns: skipped, opencodeBlocked: tickResult?.opencodeBlocked === true };
}

/** 把一次 tick 的结果写进控制台日志（有起跑/跳过/阻塞时才记，避免每分钟刷屏） */
function logTickOutcome(tick, source) {
  const started = (tick?.startedRuns || []).map((r) => r.id).filter(Boolean);
  if (started.length) {
    consoleLog("info", "batch", `[${source}] 起跑 ${started.join(", ")}`);
  }
  const skipped = (tick?.skippedRuns || []).filter((r) => r && r.status);
  for (const r of skipped.slice(0, 5)) {
    consoleLog("warn", "batch", `[${source}] 跳过 ${r.id} status=${r.status}${r.message ? ` · ${r.message}` : ""}`);
  }
  if (tick?.opencodeBlocked === true) {
    consoleLog("warn", "opencode", `[${source}] OpenCode 不可用，run 被阻塞`);
  }
}

async function rejectIfOpencodeDown(res) {
  const { checkBatchRunnerGate } = await import(
    pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href
  );
  const gate = await checkBatchRunnerGate(ROOT);
  if (!gate.allowed) {
    json(res, 503, {
      error: gate.reason || "opencode_unavailable",
      message: gate.message,
      opencode: gate.opencode,
    });
    return true;
  }
  return false;
}

function importLib(file) {
  const abs = path.join(LIB, file);
  let href = pathToFileURL(abs).href;
  try {
    href += `?m=${fs.statSync(abs).mtimeMs}`;
  } catch {
    /* keep */
  }
  return import(href);
}

function json(res, status, body) {
  const text = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error("invalid_json"));
      }
    });
    req.on("error", reject);
  });
}

/**
 * @param {import('../../.opencode/lib/bh-topic-contract-lib.js').listTopicsNewestFirst extends (...a:any)=>infer R ? R extends (infer U)[] ? U : never : never} item
 */
function enrichTopic(item) {
  const contractPath = path.join(item.dir, topicContract.CONTRACT_FILE);
  /** @type {string[]} */
  let systemIds = [];
  if (fs.existsSync(contractPath)) {
    const parsed = topicContract.parseFrontmatterFile(fs.readFileSync(contractPath, "utf8"));
    const ids = parsed?.meta?.system_ids;
    if (Array.isArray(ids)) systemIds = ids.map(String);
  }
  let progress = {
    updated: "",
    summary: "",
    next: "",
    native_hint: /** @type {string[]} */ ([]),
  };
  const pf = path.join(item.dir, topicProgress.TOPIC_PROGRESS_FILE);
  if (fs.existsSync(pf)) {
    try {
      progress = { ...progress, ...topicProgress.parseTopicProgress(fs.readFileSync(pf, "utf8")) };
    } catch {
      /* ignore */
    }
  }
  return {
    id: item.task_id,
    title: item.topic,
    packId: item.pack_id,
    packLabel: packRegistry[item.pack_id]?.label
      ? String(packRegistry[item.pack_id].label)
      : item.pack_id,
    dir: item.rel,
    systemIds,
    summary: progress.summary,
    next: progress.next,
    updated: progress.updated,
    native_hint: progress.native_hint,
    contractOk: item.contract_ok,
    progressLabel: item.progress_label,
    mtime: item.mtime_iso,
  };
}

function resolveTopic(taskId) {
  const list = topicContract.listTopicsNewestFirst(ROOT, { limit: 200, includeChat: true });
  const hit =
    list.find((x) => x.task_id === taskId) ||
    list.find((x) => x.task_id.toLowerCase() === taskId.toLowerCase()) ||
    list.find((x) => x.topic === taskId);
  if (hit) return hit;
  const found = topicContract.findTopicDirectory(ROOT, taskId);
  if (!found) return null;
  const dir = found.dir;
  const contractPath = path.join(dir, topicContract.CONTRACT_FILE);
  let meta = { topic: path.basename(dir), pack_id: found.pack_id, task_id: taskId };
  if (fs.existsSync(contractPath)) {
    const parsed = topicContract.parseFrontmatterFile(fs.readFileSync(contractPath, "utf8"));
    if (parsed?.meta) meta = { ...meta, ...parsed.meta };
  }
  const progress = topicContract.readTopicProgress(dir);
  let mtime_ms = 0;
  try {
    mtime_ms = fs.statSync(dir).mtimeMs;
  } catch {
    /* ignore */
  }
  return {
    continue_id: "",
    task_id: String(meta.task_id || taskId),
    topic: String(meta.topic || path.basename(dir)),
    pack_id: found.pack_id,
    dir,
    rel: path.relative(ROOT, dir).replace(/\\/g, "/"),
    mtime_ms,
    mtime_iso: new Date(mtime_ms).toISOString(),
    contract_ok: fs.existsSync(contractPath),
    ...progress,
  };
}

async function handle(req, res) {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname.replace(/\/+$/, "") || "/";

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    return res.end();
  }

  if (pathname === "/api/v1/health" && req.method === "GET") {
    const { probeOpencode, isBatchStubMode } = await import(
      pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href
    );
    const oc = await probeOpencode(ROOT);
    const running = batchRuns.countRunningRuns(ROOT);
    const stub = isBatchStubMode();
    return json(res, 200, {
      ok: true,
      service: "bh-console-api",
      root: ROOT,
      batch: { runningRuns: running, stub },
      opencode: oc,
      degraded: !stub && !oc.ok,
    });
  }

  if (pathname === "/api/v1/batch/stub/off" && req.method === "POST") {
    process.env.BH_BATCH_STUB = "0";
    return json(res, 200, { stub: false });
  }

  if (pathname === "/api/v1/batch/stub/on" && req.method === "POST") {
    process.env.BH_BATCH_STUB = "1";
    return json(res, 200, { stub: true });
  }

  if (pathname === "/api/v1/batch/opencode/restart" && req.method === "POST") {
    const { isBatchStubMode, readRunnerConfig } = await import(
      pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href
    );
    if (isBatchStubMode()) {
      return json(res, 400, { error: "stub_mode", message: "stub 模式下不启动 OpenCode 客户端" });
    }
    const { restartManagedOpencode, probeManagedOpencode } = await import(
      pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode-managed-lib.mjs")).href
    );
    const cfg = readRunnerConfig(ROOT);
    const timeoutMs = Number(cfg.opencode.startupTimeoutMs || 10000);
    const result = await restartManagedOpencode(ROOT, { startupTimeoutMs: timeoutMs });
    const oc = await probeManagedOpencode(ROOT, { startupTimeoutMs: timeoutMs });
    return json(res, result.ok ? 200 : 503, {
      ok: result.ok,
      opencode: oc,
      message: result.ok ? "OpenCode 客户端已启动" : oc.error || "启动失败",
    });
  }

  if (pathname === "/api/v1/batch/opencode/stop" && req.method === "POST") {
    const { isBatchStubMode, readRunnerConfig } = await import(
      pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href
    );
    if (isBatchStubMode()) {
      return json(res, 400, { error: "stub_mode", message: "stub 模式下无 OpenCode 客户端" });
    }
    const { stopManagedOpencode, probeManagedOpencode } = await import(
      pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode-managed-lib.mjs")).href
    );
    const cfg = readRunnerConfig(ROOT);
    const timeoutMs = Number(cfg.opencode.startupTimeoutMs || 10000);
    await stopManagedOpencode({ root: ROOT });
    const oc = await probeManagedOpencode(ROOT, { startupTimeoutMs: timeoutMs });
    return json(res, 200, {
      ok: true,
      opencode: oc,
      message: "OpenCode 客户端已关闭",
    });
  }

  if (pathname === "/api/v1/modules" && req.method === "GET") {
    return json(res, 200, {
      modules: [
        { id: "pack", title: "研发任务", status: "live" },
        { id: "batch", title: "定时任务", status: "live" },
        { id: "config", title: "设置", status: "live" },
        { id: "help", title: "帮助", status: "live" },
      ],
    });
  }

  if (pathname === "/api/v1/pack/topics" && req.method === "GET") {
    const pack = url.searchParams.get("pack") || "";
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const limit = Math.min(Number(url.searchParams.get("limit") || 50), 200);
    let list = topicContract.listTopicsNewestFirst(ROOT, {
      limit: 200,
      includeChat: true,
    });
    if (pack) list = list.filter((x) => x.pack_id === pack);
    if (q) {
      list = list.filter((x) => {
        const hay = [x.task_id, x.topic, x.pack_id, x.rel].join(" ").toLowerCase();
        return hay.includes(q);
      });
    }
    list = list.slice(0, limit);
    return json(res, 200, { topics: list.map(enrichTopic), total: list.length });
  }

  if (pathname === "/api/v1/pack/topics/batch-delete" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const taskIds = Array.isArray(payload.taskIds)
      ? payload.taskIds.map(String).filter(Boolean)
      : [];
    if (!taskIds.length) return json(res, 422, { error: "empty_taskIds" });
    const out = topicContract.deleteTopics(ROOT, taskIds);
    return json(res, 200, out);
  }
  const topicFilesContentMatch = pathname.match(/^\/api\/v1\/pack\/topics\/([^/]+)\/files\/content$/);
  if (topicFilesContentMatch && req.method === "GET") {
    const taskId = decodeURIComponent(topicFilesContentMatch[1]);
    const fileRel = url.searchParams.get("path") || "";
    const rootKind = url.searchParams.get("root") === "output" ? "output" : "topic";
    const filesLib = await import(pathToFileURL(path.join(LIB, "bh-topic-files-lib.js")).href);
    const result = filesLib.readTopicFile(ROOT, taskId, fileRel, rootKind);
    if (!result.ok) return json(res, 404, result);
    return json(res, 200, result);
  }

  const topicFilesMatch = pathname.match(/^\/api\/v1\/pack\/topics\/([^/]+)\/files$/);
  if (topicFilesMatch && req.method === "GET") {
    const taskId = decodeURIComponent(topicFilesMatch[1]);
    const filesLib = await import(pathToFileURL(path.join(LIB, "bh-topic-files-lib.js")).href);
    const result = filesLib.buildTopicFileTrees(ROOT, taskId);
    if (!result.ok) return json(res, 404, result);
    return json(res, 200, result);
  }

  const topicEnrollMatch = pathname.match(/^\/api\/v1\/pack\/topics\/([^/]+)\/enrollment$/);

  // ─── 融融 companion config ───
  if (pathname === "/api/v1/agent/companion/config" && req.method === "GET") {
    const companionLib = await importLib("bh-companion-config-lib.js");
    return json(res, 200, companionLib.readCompanionConfig(ROOT));
  }
  if (pathname === "/api/v1/agent/companion/config" && req.method === "PATCH") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const companionLib = await importLib("bh-companion-config-lib.js");
    return json(res, 200, companionLib.patchCompanionConfig(ROOT, payload));
  }

  if (pathname === "/api/v1/batch/completion-ask" && req.method === "GET") {
    const runnerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href);
    const askLib = await import(
      pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode-completion-lib.mjs")).href
    );
    const cfg = runnerLib.readRunnerConfig(ROOT);
    const userPrompt = String(cfg.opencode?.completionUserPrompt || "").trim();
    return json(res, 200, {
      systemPrompt: askLib.SYSTEM_COMPLETION_ASK_PROMPT,
      defaultUserPrompt: askLib.DEFAULT_USER_COMPLETION_ASK_PROMPT,
      userPrompt,
      idleConfirmMs: Number(cfg.opencode?.idleConfirmMs || 90000),
      completionMaxAsks: Number(cfg.opencode?.completionMaxAsks || 3),
      composed: askLib.composeCompletionAskPrompt(userPrompt),
    });
  }
  if (pathname === "/api/v1/batch/completion-ask" && req.method === "PATCH") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const runnerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href);
    const askLib = await import(
      pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode-completion-lib.mjs")).href
    );
    const oc = {};
    if (payload.userPrompt != null) oc.completionUserPrompt = String(payload.userPrompt);
    if (payload.idleConfirmMs != null) oc.idleConfirmMs = Number(payload.idleConfirmMs);
    if (payload.completionMaxAsks != null) oc.completionMaxAsks = Number(payload.completionMaxAsks);
    const cfg = runnerLib.patchRunnerConfig(ROOT, { opencode: oc });
    const userPrompt = String(cfg.opencode?.completionUserPrompt || "").trim();
    return json(res, 200, {
      systemPrompt: askLib.SYSTEM_COMPLETION_ASK_PROMPT,
      defaultUserPrompt: askLib.DEFAULT_USER_COMPLETION_ASK_PROMPT,
      userPrompt,
      idleConfirmMs: Number(cfg.opencode?.idleConfirmMs || 90000),
      completionMaxAsks: Number(cfg.opencode?.completionMaxAsks || 3),
      composed: askLib.composeCompletionAskPrompt(userPrompt),
    });
  }

  if (pathname === "/api/v1/agent/chat" && req.method === "DELETE") {
    const agentLib = await import(pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href);
    const out = agentLib.clearRongrongChat(ROOT);
    return json(res, 200, out);
  }
  if (pathname === "/api/v1/agent/chat" && req.method === "GET") {
    const agentLib = await import(pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href);
    const out = await agentLib.readRongrongChat(ROOT);
    return json(res, 200, out);
  }

  if (pathname === "/api/v1/agent/chat" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const agentLib = await import(pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href);
    const out = await agentLib.chatWithRongrong(ROOT, String(payload.message || payload.text || ""));
    return json(res, 200, out);
  }

  if (pathname === "/api/v1/agent/reports" && req.method === "GET") {
    const agentLib = await import(pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href);
    return json(res, 200, { reports: agentLib.listReports(ROOT) });
  }

  const reportMatch = pathname.match(/^\/api\/v1\/agent\/reports\/([^/]+)$/);
  if (reportMatch && req.method === "GET") {
    const runId = decodeURIComponent(reportMatch[1]);
    const agentLib = await import(pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href);
    const report = agentLib.readReport(ROOT, runId);
    const dialogue = agentLib.readDialogue(ROOT, runId);
    if (!report && !dialogue) return json(res, 404, { error: "report_not_found", runId });
    return json(res, 200, { runId, report, dialogue });
  }

  if (process.env.BH_CONSOLE_DEV !== "0") {
    const devMount = await import(pathToFileURL(path.join(ROOT, "tools/bh-console-dev/mount.mjs")).href);
    const handled = await devMount.handleDevRequest(req, res, pathname, url, ROOT, json);
    if (handled) return;
  }

  if (topicEnrollMatch && req.method === "GET") {
    const taskId = decodeURIComponent(topicEnrollMatch[1]);
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    const job = configLib.findEnrollJobForTopic(ROOT, taskId);
    return json(res, 200, { enrolled: !!job, job: job || null });
  }

  const topicMatch = pathname.match(/^\/api\/v1\/pack\/topics\/([^/]+)(\/progress)?$/);
  if (topicMatch) {
    const taskId = decodeURIComponent(topicMatch[1]);
    const isProgress = topicMatch[2] === "/progress";

    if (req.method === "GET" && !isProgress) {
      const item = resolveTopic(taskId);
      if (!item) return json(res, 404, { error: "topic_not_found", taskId });
      const body = enrichTopic(item);
      const contractPath = path.join(item.dir, topicContract.CONTRACT_FILE);
      if (fs.existsSync(contractPath)) {
        const parsed = topicContract.parseFrontmatterFile(fs.readFileSync(contractPath, "utf8"));
        body.contract = parsed?.meta || null;
      }
      return json(res, 200, body);
    }

    if (req.method === "PATCH" && isProgress) {
      const found = topicContract.findTopicDirectory(ROOT, taskId);
      if (!found) return json(res, 404, { error: "topic_not_found", taskId });
      let payload;
      try {
        payload = await readBody(req);
      } catch {
        return json(res, 400, { error: "invalid_json" });
      }
      const allowed = ["summary", "next", "native_hint"];
      const extra = Object.keys(payload).filter((k) => !allowed.includes(k));
      if (extra.length) {
        return json(res, 422, { error: "invalid_fields", fields: extra });
      }
      try {
        topicProgress.writeTopicProgress(found.dir, {
          summary: payload.summary,
          next: payload.next,
          native_hint: payload.native_hint,
          blendHeartRoot: ROOT,
        });
      } catch (e) {
        return json(res, 500, { error: "write_failed", message: String(e?.message || e) });
      }
      const item = resolveTopic(taskId);
      return json(res, 200, item ? enrichTopic(item) : { ok: true });
    }
  }

  // ─── config / settings ───
  if (pathname === "/api/v1/config/pack-load" && req.method === "GET") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    return json(res, 200, configLib.buildPackLoadConfig(ROOT));
  }
  if (pathname === "/api/v1/config/pack-load" && req.method === "PATCH") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    return json(res, 200, configLib.patchPackLoadConfig(ROOT, payload));
  }
  if (pathname === "/api/v1/config/packs" && req.method === "GET") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    return json(res, 200, { packs: configLib.listConfigPacks(ROOT) });
  }
  const configPackMatch = pathname.match(/^\/api\/v1\/config\/packs\/([^/]+)$/);
  if (configPackMatch && req.method === "GET") {
    const packId = decodeURIComponent(configPackMatch[1]);
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    const detail = configLib.getConfigPackDetail(ROOT, packId);
    if (!detail) return json(res, 404, { error: "pack_not_found", packId });
    return json(res, 200, detail);
  }

  const packFileContentMatch = pathname.match(/^\/api\/v1\/config\/packs\/([^/]+)\/files\/content$/);
  if (packFileContentMatch && req.method === "GET") {
    const packId = decodeURIComponent(packFileContentMatch[1]);
    const fileRel = url.searchParams.get("path") || "";
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    const result = configLib.readPackConfigFile(ROOT, packId, fileRel);
    if (!result.ok) return json(res, 400, result);
    return json(res, 200, result);
  }

  const packDocIndexMatch = pathname.match(/^\/api\/v1\/config\/packs\/([^/]+)\/doc-index$/);
  if (packDocIndexMatch && req.method === "GET") {
    const packId = decodeURIComponent(packDocIndexMatch[1]);
    const scope = url.searchParams.get("scope") || "effective";
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    const view = configLib.buildPackDocIndexView(ROOT, packId, scope);
    if (!view) return json(res, 404, { error: "pack_not_found", packId });
    return json(res, 200, view);
  }

  const packCapMatch = pathname.match(/^\/api\/v1\/config\/packs\/([^/]+)\/capabilities\/([^/]+)$/);
  if (packCapMatch && req.method === "PATCH") {
    const packId = decodeURIComponent(packCapMatch[1]);
    const capId = decodeURIComponent(packCapMatch[2]);
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const result = configLib.patchPackCapability(ROOT, packId, capId, payload);
    if (!result.ok) return json(res, 400, result);
    return json(res, 200, result);
  }
  if (packCapMatch && req.method === "GET") {
    const packId = decodeURIComponent(packCapMatch[1]);
    const capId = decodeURIComponent(packCapMatch[2]);
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    const detail = configLib.getConfigPackDetail(ROOT, packId);
    if (!detail) return json(res, 404, { error: "pack_not_found", packId });
    const override = configLib.buildPackCapOverrideView(ROOT, packId, capId);
    return json(res, 200, override);
  }

  const packDocPreviewMatch = pathname.match(/^\/api\/v1\/config\/packs\/([^/]+)\/doc-index\/preview$/);
  if (packDocPreviewMatch && req.method === "GET") {
    const packId = decodeURIComponent(packDocPreviewMatch[1]);
    const fileRel = url.searchParams.get("path") || "";
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    const detail = configLib.getConfigPackDetail(ROOT, packId);
    if (!detail) return json(res, 404, { error: "pack_not_found", packId });
    const result = configLib.readRepoRelativeFile(ROOT, fileRel);
    if (!result.ok) return json(res, 400, result);
    return json(res, 200, result);
  }
  if (pathname === "/api/v1/config/skills" && req.method === "GET") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    return json(res, 200, { skills: configLib.listSkillsCatalog(ROOT) });
  }
  if (pathname === "/api/v1/config/platform" && req.method === "GET") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    return json(res, 200, configLib.buildPlatformConfigView(ROOT));
  }
  if (pathname === "/api/v1/config/systems" && req.method === "GET") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    return json(res, 200, configLib.buildSystemsView(ROOT));
  }
  if (pathname === "/api/v1/config/doctor" && req.method === "GET") {
    const systemLib = await import(pathToFileURL(path.join(LIB, "bh-console-system-lib.js")).href);
    return json(res, 200, systemLib.runDoctorJson(ROOT));
  }

  // ─── batch templates / packs / unified run ───
  if (pathname === "/api/v1/batch/templates" && req.method === "GET") {
    const templatesLib = await import(pathToFileURL(path.join(LIB, "bh-batch-templates-lib.js")).href);
    const { loadPackConfig } = await import(pathToFileURL(path.join(LIB, "bh-pack-mount-lib.js")).href);
    const { packs } = loadPackConfig(ROOT);
    const templates = templatesLib.listAllTemplates(ROOT);
    const withAgents = {
      platform: templates.platform.map((t) => ({
        ...t,
        agent: t.packId && packs[t.packId]?.agent ? String(packs[t.packId].agent) : null,
      })),
      custom: templates.custom,
    };
    return json(res, 200, withAgents);
  }

  if (pathname === "/api/v1/batch/templates/custom" && req.method === "POST") {
    const templatesLib = await import(pathToFileURL(path.join(LIB, "bh-batch-templates-lib.js")).href);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const result = templatesLib.upsertCustomTemplate(ROOT, payload);
    if (!result.ok) return json(res, 422, { error: "validation_failed", details: result.errors });
    return json(res, 201, result.template);
  }

  const customTplMatch = pathname.match(/^\/api\/v1\/batch\/templates\/custom\/([^/]+)$/);
  if (customTplMatch) {
    const templatesLib = await import(pathToFileURL(path.join(LIB, "bh-batch-templates-lib.js")).href);
    const tplId = decodeURIComponent(customTplMatch[1]);
    if (req.method === "PATCH") {
      let payload;
      try {
        payload = await readBody(req);
      } catch {
        return json(res, 400, { error: "invalid_json" });
      }
      const existing = templatesLib.getCustomTemplate(ROOT, tplId);
      if (!existing) return json(res, 404, { error: "template_not_found", templateId: tplId });
      const { source: _s, ...base } = /** @type {any} */ (existing);
      const result = templatesLib.upsertCustomTemplate(ROOT, { ...base, ...payload, id: tplId });
      if (!result.ok) return json(res, 422, { error: "validation_failed", details: result.errors });
      return json(res, 200, result.template);
    }
    if (req.method === "DELETE") {
      const result = templatesLib.deleteCustomTemplate(ROOT, tplId);
      if (!result.ok) return json(res, 404, { error: "template_not_found", templateId: tplId });
      return json(res, 200, { ok: true });
    }
  }

  if (pathname === "/api/v1/review/index" && req.method === "GET") {
    const reviewLib = await import(pathToFileURL(path.join(LIB, "bh-console-review-lib.js")).href);
    return json(res, 200, reviewLib.buildReviewIndex(ROOT));
  }

  if (pathname === "/api/v1/review/notes" && req.method === "GET") {
    const taskId = url.searchParams.get("taskId") || "";
    if (!taskId) return json(res, 422, { error: "taskId required" });
    const reviewLib = await import(pathToFileURL(path.join(LIB, "bh-console-review-lib.js")).href);
    const result = reviewLib.readReviewNotes(ROOT, taskId);
    if (!result.ok) return json(res, 404, result);
    return json(res, 200, result);
  }

  if (pathname === "/api/v1/batch/packs" && req.method === "GET") {
    const { loadPackConfig } = await import(pathToFileURL(path.join(LIB, "bh-pack-mount-lib.js")).href);
    const { packs } = loadPackConfig(ROOT);
    const rows = Object.entries(packs).map(([id, def]) => ({
      id,
      label: def?.label ? String(def.label) : id,
      agent: def?.agent ? String(def.agent) : null,
      output: def?.output ? String(def.output) : null,
    }));
    return json(res, 200, { packs: rows });
  }

  if (pathname === "/api/v1/batch/run" && req.method === "POST") {
    if (await rejectIfOpencodeDown(res)) return;
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const source = String(payload.source || "job");
    const topicIds = Array.isArray(payload.topicIds) ? payload.topicIds.map(String).filter(Boolean) : [];
    if (!topicIds.length) return json(res, 422, { error: "empty_topicIds" });

    const triggerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-trigger-lib.js")).href);
    const templatesLib = await import(pathToFileURL(path.join(LIB, "bh-batch-templates-lib.js")).href);

    if (source === "catalog") {
      const templateId = payload.catalog?.templateId || payload.templateId;
      if (!templateId) return json(res, 422, { error: "templateId required" });
      const resolved = templatesLib.jobSnapshotFromTemplate(ROOT, String(templateId));
      if (!resolved.ok) return json(res, 404, { error: "template_not_found", templateId });
      const snapshot = /** @type {Record<string, unknown>} */ ({ ...resolved.snapshot });
      if (topicIds.length === 1 && snapshot.continue) snapshot.topicId = topicIds[0];
      const item = triggerLib.enqueueTrigger(ROOT, {
        jobSnapshot: snapshot,
        templateId: String(templateId),
        topicIds,
        trigger: "manual",
      });
      consoleLog("info", "batch", `manual 触发 catalog=${templateId} topicIds=${topicIds.join(",") || "-"}`);
      let tick = null;
      try {
        tick = await dispatchSchedulerTick();
      } catch (e) {
        consoleLog("error", "scheduler", `tick failed: ${String(e?.message || e)}`);
      }
      logTickOutcome(tick, "manual-catalog");
      return json(res, 202, {
        queued: true,
        items: [item],
        source: "catalog",
        ...formatTickRuns(tick),
      });
    }

    const jobId = String(payload.jobId || "").trim();
    if (!jobId) return json(res, 422, { error: "jobId required" });
    const job = batchJobs.getJob(ROOT, jobId);
    if (!job) return json(res, 404, { error: "job_not_found", jobId });
    if (/** @type {any} */ (job).enabled === false) {
      return json(res, 409, { error: "job_disabled", jobId });
    }
    const mergedTopics = [...topicIds];
    const boundTopic = batchJobs.coerceScalarId(/** @type {any} */ (job).topicId);
    if (boundTopic) mergedTopics.unshift(boundTopic);
    const item = triggerLib.enqueueTrigger(ROOT, {
      jobId,
      topicIds: [...new Set(mergedTopics.filter(Boolean))],
      trigger: "manual",
    });
    consoleLog("info", "batch", `manual 触发 job=${jobId} topicIds=${[...new Set(mergedTopics.filter(Boolean))].join(",") || "-"}`);
    let tick = null;
    try {
      tick = await dispatchSchedulerTick();
    } catch (e) {
      consoleLog("error", "scheduler", `tick failed: ${String(e?.message || e)}`);
    }
    logTickOutcome(tick, "manual-job");
    return json(res, 202, {
      queued: true,
      items: [item],
      source: "job",
      ...formatTickRuns(tick),
    });
  }

  if (pathname === "/api/v1/batch/overview" && req.method === "GET") {
    const overviewLib = await import(pathToFileURL(path.join(LIB, "bh-batch-overview-lib.js")).href);
    return json(res, 200, overviewLib.buildBatchOverview(ROOT));
  }

  if (pathname === "/api/v1/docs/index" && req.method === "GET") {
    const docsLib = await import(pathToFileURL(path.join(LIB, "bh-console-docs-lib.js")).href);
    const packId = url.searchParams.get("pack") || "";
    return json(res, 200, docsLib.buildDocsIndex(ROOT, { packId: packId || null }));
  }

  if (pathname === "/api/v1/docs/content" && req.method === "GET") {
    const rel = url.searchParams.get("path") || "";
    const overviewLib = await import(pathToFileURL(path.join(LIB, "bh-batch-overview-lib.js")).href);
    const resolved = overviewLib.resolveDocContentPath(ROOT, rel);
    if (!resolved) return json(res, 404, { error: "doc_not_found", path: rel });
    const content = fs.readFileSync(resolved.abs, "utf8");
    return json(res, 200, { path: resolved.rel, content, bytes: Buffer.byteLength(content, "utf8") });
  }

  if (pathname === "/api/v1/system/info" && req.method === "GET") {
    const systemLib = await import(pathToFileURL(path.join(LIB, "bh-console-system-lib.js")).href);
    return json(res, 200, systemLib.buildSystemInfo(ROOT));
  }

  if (pathname === "/api/v1/system/doctor" && req.method === "GET") {
    const systemLib = await import(pathToFileURL(path.join(LIB, "bh-console-system-lib.js")).href);
    return json(res, 200, systemLib.runDoctorJson(ROOT));
  }

  // ─── batch jobs / runs ───
  if (pathname === "/api/v1/batch/jobs" && req.method === "GET") {
    let jobs = batchJobs.listJobsWithUiStatus(ROOT);
    const topicId = url.searchParams.get("topicId") || "";
    if (topicId) {
      jobs = jobs.filter((j) => {
        if (String(/** @type {any} */ (j).topicId || "") === topicId) return true;
        return (
          String(/** @type {any} */ (j).kind) === "workflow" &&
          /** @type {any} */ (j).continue === true &&
          String(/** @type {any} */ (j).topicId || "") === topicId
        );
      });
    }
    return json(res, 200, { jobs: jobs.slice().reverse() });
  }
  if (pathname === "/api/v1/batch/jobs" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const incoming = { ...payload };
    incoming.id = batchJobs.allocateJobId(ROOT);
    const result = batchJobs.upsertJob(ROOT, incoming);
    if (!result.ok) {
      const code = result.errors?.some((e) => e.code === "topic_already_enrolled")
        ? "topic_already_enrolled"
        : "validation_failed";
      return json(res, 422, { error: code, details: result.errors });
    }
    return json(res, 201, result.job);
  }

  if (pathname === "/api/v1/batch/runs" && req.method === "DELETE") {
    const only = url.searchParams.get("only") || "";
    // 防护：只允许 "skipped"（清无效记录）或空（清全部）；其它值直接拒绝，
    // 避免误传 runId 之类的值被当成"清空全部"。
    if (only && only !== "skipped") {
      return json(res, 400, {
        error: "invalid_only",
        message: 'only 仅支持 "skipped" 或留空',
      });
    }
    const statuses = only === "skipped" ? batchRuns.SKIPPED_RUN_STATUSES : undefined;
    const result = batchRuns.clearRuns(ROOT, statuses ? { statuses } : {});
    return json(res, 200, { ok: true, removed: result.removed });
  }
  if (pathname === "/api/v1/batch/runs" && req.method === "GET") {
    const jobId = url.searchParams.get("jobId") || "";
    const topicId = url.searchParams.get("topicId") || "";
    const runs = batchRuns.listRuns(ROOT, {
      jobId: jobId || undefined,
      topicId: topicId || undefined,
      limit: 100,
    });
    return json(res, 200, { runs });
  }

  const logStreamMatch = pathname.match(/^\/api\/v1\/batch\/runs\/([^/]+)\/log\/stream$/);
  if (logStreamMatch && req.method === "GET") {
    const runId = decodeURIComponent(logStreamMatch[1]);
    const run = batchRuns.readRun(ROOT, runId);
    if (!run) return json(res, 404, { error: "run_not_found", runId });
    // 客户端已通过 run detail 拿到 logTail（历史），从 offset 起推增量，避免整文件重放导致重复
    const qs = new URL(req.url, "http://localhost").searchParams;
    const wantOffset = Math.max(0, Number(qs.get("offset") || 0) || 0);

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });
    res.write(": connected\n\n");

    let offset = wantOffset;
    const logAbs = batchRuns.runLogPath(ROOT, runId);

    const tick = () => {
      const current = batchRuns.readRun(ROOT, runId);
      if (!current) {
        res.write(`event: end\ndata: ${JSON.stringify({ reason: "not_found" })}\n\n`);
        res.end();
        return false;
      }
      if (fs.existsSync(logAbs)) {
        const stat = fs.statSync(logAbs);
        if (offset > stat.size) offset = stat.size;
        if (stat.size > offset) {
          const fd = fs.openSync(logAbs, "r");
          const buf = Buffer.alloc(stat.size - offset);
          fs.readSync(fd, buf, 0, buf.length, offset);
          fs.closeSync(fd);
          offset = stat.size;
          res.write(`data: ${JSON.stringify({ chunk: buf.toString("utf8") })}\n\n`);
        }
      }
      if (String(/** @type {any} */ (current).status) !== "running") {
        res.write(
          `event: end\ndata: ${JSON.stringify({ status: /** @type {any} */ (current).status })}\n\n`,
        );
        res.end();
        return false;
      }
      return true;
    };

    if (!tick()) return;
    const timer = setInterval(() => {
      if (!tick()) clearInterval(timer);
    }, 500);
    req.on("close", () => clearInterval(timer));
    return;
  }

  const runMatch = pathname.match(/^\/api\/v1\/batch\/runs\/([^/]+)$/);
  if (runMatch && req.method === "GET") {
    const runId = decodeURIComponent(runMatch[1]);
    const run = batchRuns.readRun(ROOT, runId);
    if (!run) return json(res, 404, { error: "run_not_found", runId });
    const logAbs = batchRuns.runLogPath(ROOT, runId);
    let logTail = "";
    if (fs.existsSync(logAbs)) {
      const raw = fs.readFileSync(logAbs, "utf8");
      logTail = raw.split("\n").slice(-80).join("\n");
    }
    const job = batchJobs.getJob(ROOT, String(/** @type {any} */ (run).jobId));
    let deliveryContent = null;
    {
      const { readRunDeliveryContent } = await import(
        pathToFileURL(path.join(LIB, "bh-batch-delivery-lib.js")).href
      );
      deliveryContent = readRunDeliveryContent(ROOT, job, /** @type {any} */ (run));
    }
    return json(res, 200, { run, logTail, deliveryContent });
  }

  const agentMsgMatch = pathname.match(/^\/api\/v1\/batch\/runs\/([^/]+)\/agent-messages$/);
  if (agentMsgMatch && req.method === "GET") {
    const runId = decodeURIComponent(agentMsgMatch[1]);
    const run = batchRuns.readRun(ROOT, runId);
    if (!run) return json(res, 404, { error: "run_not_found", runId });
    const sessionId = String(run.sessionId || "").trim();

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });
    res.write(": connected\n\n");

    if (!sessionId) {
      res.write(`event: end\ndata: ${JSON.stringify({ error: "no_session", runId })}\n\n`);
      res.end();
      return;
    }

    let base = null;
    try {
      const { resolveOpencodeBase } = await import(
        pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode.mjs")).href
      );
      base = await resolveOpencodeBase(ROOT);
    } catch {
      base = null;
    }
    if (!base) {
      res.write(`event: end\ndata: ${JSON.stringify({ error: "opencode_unreachable", runId })}\n\n`);
      res.end();
      return;
    }

    const seen = new Set();
    let closed = false;
    let timer = null;
    const end = (payload = {}) => {
      if (closed) return;
      closed = true;
      if (timer) clearInterval(timer);
      try {
        res.write(`event: end\ndata: ${JSON.stringify({ status: payload.status || "ended", ...payload })}\n\n`);
        res.end();
      } catch {
        /* ignore */
      }
    };
    const tick = async () => {
      if (closed) return;
      try {
        const current = batchRuns.readRun(ROOT, runId);
        if (!current) {
          end({ error: "run_not_found" });
          return;
        }
        const msgs =
          (await ocGetJson(base, `/api/session/${sessionId}/message`).catch(() => null)) ||
          (await ocGetJson(base, `/session/${sessionId}/message`).catch(() => null));
        if (msgs) {
          const list = Array.isArray(msgs) ? msgs : Array.isArray(msgs.data) ? msgs.data : [];
          const rows = agentReplyRows(list).filter((r) => !seen.has(r.id));
          for (const r of rows) seen.add(r.id);
          if (rows.length) res.write(`data: ${JSON.stringify({ rows })}\n\n`);
        }
        if (String(current.status) !== "running") {
          end({ status: current.status });
        }
      } catch (e) {
        // 会话/服务暂时不可用：静默重试，避免启动间隙给前端闪错误
      }
    };
    void tick();
    timer = setInterval(() => {
      void tick();
    }, 1500);
    req.on("close", () => {
      closed = true;
      if (timer) clearInterval(timer);
    });
    return;
  }

  const cancelMatch = pathname.match(/^\/api\/v1\/batch\/runs\/([^/]+)\/cancel$/);
  if (cancelMatch && req.method === "POST") {
    const runId = decodeURIComponent(cancelMatch[1]);
    const result = batchRuns.requestRunCancel(ROOT, runId);
    if (!result.ok) {
      if (result.code === "not_found") return json(res, 404, { error: "run_not_found", runId });
      return json(res, 409, { error: result.code, runId, status: result.status });
    }
    try {
      const { cancelActiveRun } = await import(
        pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/active-runs.mjs")).href
      );
      cancelActiveRun(runId);
    } catch {
      /* runner 不在同进程 */
    }
    consoleLog("info", "batch", `cancel run=${runId}`);
    return json(res, 200, { ok: true, run: result.run });
  }

  const jobMatch = pathname.match(/^\/api\/v1\/batch\/jobs\/([^/]+)(\/run)?$/);
  if (jobMatch) {
    const jobId = decodeURIComponent(jobMatch[1]);
    const isRun = jobMatch[2] === "/run";

    if (req.method === "GET" && !isRun) {
      const job = batchJobs.getJob(ROOT, jobId);
      if (!job) return json(res, 404, { error: "job_not_found", jobId });
      return json(res, 200, job);
    }

    if (req.method === "PATCH" && !isRun) {
      let payload;
      try {
        payload = await readBody(req);
      } catch {
        return json(res, 400, { error: "invalid_json" });
      }
      const result = batchJobs.patchJob(ROOT, jobId, (j) => ({ ...j, ...payload, id: jobId }));
      if (result.code === "not_found") return json(res, 404, { error: "job_not_found", jobId });
      if (!result.ok) {
        const code = result.errors?.some((e) => e.code === "topic_already_enrolled")
          ? "topic_already_enrolled"
          : "validation_failed";
        return json(res, 422, { error: code, details: result.errors });
      }
      return json(res, 200, result.job);
    }

    if (req.method === "DELETE" && !isRun) {
      const active = batchRuns.countActiveRunsForJob(ROOT, jobId);
      if (active > 0) return json(res, 409, { error: "job_has_active_runs", count: active });
      const result = batchJobs.deleteJob(ROOT, jobId);
      if (!result.ok) return json(res, 404, { error: "job_not_found", jobId });
      return json(res, 200, { ok: true });
    }

    if (req.method === "POST" && isRun) {
      const job = batchJobs.getJob(ROOT, jobId);
      if (!job) return json(res, 404, { error: "job_not_found", jobId });
      if (/** @type {any} */ (job).enabled === false) {
        return json(res, 409, { error: "job_disabled", jobId });
      }
      if (await rejectIfOpencodeDown(res)) return;
      let payload = {};
      try {
        payload = await readBody(req);
      } catch {
        return json(res, 400, { error: "invalid_json" });
      }
      const topicIds = Array.isArray(payload.topicIds) ? payload.topicIds.map(String) : [];
      const boundTopic = batchJobs.coerceScalarId(/** @type {any} */ (job).topicId);
      if (boundTopic) {
        topicIds.unshift(boundTopic);
      }
      const queued = batchRuns.triggerJobRun(ROOT, jobId, {
        topicIds: [...new Set(topicIds.filter(Boolean))],
      });
      consoleLog("info", "batch", `manual 触发 job=${jobId} topicIds=${[...new Set(topicIds.filter(Boolean))].join(",") || "-"}`);
      let tick = null;
      try {
        tick = await dispatchSchedulerTick();
      } catch (e) {
        consoleLog("error", "scheduler", `tick failed: ${String(e?.message || e)}`);
      }
      logTickOutcome(tick, "manual-job-run");
      return json(res, 202, { queued: true, items: queued, ...formatTickRuns(tick) });
    }
  }

  // bh-web 静态托管（build 后）
  if (req.method === "GET" && fs.existsSync(WEB_DIST)) {
    const rel = pathname === "/" ? "/index.html" : pathname;
    const filePath = path.join(WEB_DIST, rel.replace(/^\//, ""));
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath);
      const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
      const nocache = ext === ".html" ? { "Cache-Control": "no-cache, no-store, must-revalidate" } : {};
      res.writeHead(200, {
        "Content-Type": (types[ext] || "application/octet-stream") + "; charset=utf-8",
        ...nocache,
      });
      return res.end(fs.readFileSync(filePath));
    }
    const indexHtml = path.join(WEB_DIST, "index.html");
    if (fs.existsSync(indexHtml) && !pathname.startsWith("/api/")) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache, no-store, must-revalidate",
      });
      return res.end(fs.readFileSync(indexHtml));
    }
  }

  // 可选：托管 IA Demo（开发）
  const demoPath = path.resolve(ROOT, "../design-blend-heart/batch-redesign/bh-console-ia-demo.html");
  if (req.method === "GET" && (pathname === "/" || pathname === "/demo")) {
    if (fs.existsSync(demoPath)) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(fs.readFileSync(demoPath));
    }
  }

  return json(res, 404, { error: "not_found", path: pathname });
}

await loadLibs();

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(e);
    json(res, 500, { error: "internal", message: String(e?.message || e) });
  });
});

server.listen(PORT, async () => {
  const { isBatchStubMode } = await import(
    pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href
  );
  const stub = isBatchStubMode();
  consoleLog("info", "system", `server listening on http://127.0.0.1:${PORT}`);
  consoleLog("info", "runner", `batch runner: ${stub ? "STUB (模拟，不连 OpenCode)" : "LIVE (实连 OpenCode HTTP)"}`);
  if (stub) {
    console.log("  实连请设 BH_BATCH_STUB=0 并重启；或运行 tools/bh-console-api/start-live.ps1");
  } else {
    const { readRunnerConfig } = await import(
      pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href
    );
    const { ensureManagedOpencode } = await import(
      pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode-managed-lib.mjs")).href
    );
    const cfg = readRunnerConfig(ROOT);
    const timeoutMs = Number(cfg.opencode.startupTimeoutMs || 10000);
    ensureManagedOpencode(ROOT, { startupTimeoutMs: timeoutMs })
      .then((r) => {
        if (r.ok) {
          consoleLog("info", "opencode", `managed opencode ready ${r.state?.url} pid=${r.state?.pid}`);
        } else {
          consoleLog("warn", "opencode", `managed opencode failed: ${r.probe?.error || r.state?.lastError || "unknown"}`);
        }
      })
      .catch((e) => consoleLog("error", "opencode", `ensureManagedOpencode: ${String(e?.message || e)}`));
  }
  console.log(`  health   GET /api/v1/health`);
  console.log(`  topics   GET /api/v1/pack/topics`);
  console.log(`  progress PATCH /api/v1/pack/topics/:taskId/progress`);
  console.log(`  jobs     GET/POST /api/v1/batch/jobs`);
  console.log(`  templates GET /api/v1/batch/templates`);
  console.log(`  batch/run POST /api/v1/batch/run`);
  console.log(`  overview GET /api/v1/batch/overview`);
  console.log(`  docs     GET /api/v1/docs/index`);
  console.log(`  system   GET /api/v1/system/info · GET /api/v1/system/doctor`);
  if (fs.existsSync(WEB_DIST)) {
    console.log(`  web      GET / (bh-web/dist)`);
  } else if (fs.existsSync(path.resolve(ROOT, "../design-blend-heart/batch-redesign/bh-console-ia-demo.html"))) {
    console.log(`  demo     GET /demo`);
  }
  ensureSchedulerRunner()
    .then(() => {
      const cfg = schedulerLib.readSchedulerConfig(ROOT);
      const interval = Number(cfg.tickIntervalMs || 60000);
      const bgTick = () => {
        dispatchSchedulerTick()
          .then((tick) => logTickOutcome(tick, "cron"))
          .catch((e) => consoleLog("error", "scheduler", `bg tick failed: ${String(e?.message || e)}`));
      };
      console.log(`  scheduler background tick every ${interval}ms`);
      setTimeout(bgTick, 3000);
      setInterval(bgTick, interval);
    })
    .catch((e) => consoleLog("error", "scheduler", `failed to start background scheduler: ${String(e?.message || e)}`));
});
