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
 *   GET  /api/v1/requirements?scope=team|mine&team=CTT449
 *   GET  /api/v1/requirements/:team/:requirementId
 *   POST /api/v1/batch/opencode/restart
 *   POST /api/v1/batch/opencode/stop
 *   GET  /api/v1/modules
 *   GET  /api/v1/pack/topics[?pack=&q=&limit=]
 *   GET  /api/v1/pack/topics/:taskId
 *   PATCH /api/v1/pack/topics/:taskId/progress  { summary?, next?, native_hint? }
 *   GET  /api/v1/pack/topics/:taskId/files
 *   GET/PUT /api/v1/pack/topics/:taskId/files/content?path=&root=
 *   POST /api/v1/pack/topics/:taskId/files/open-folder  { path, root? }
 *   GET/POST/PATCH/DELETE /api/v1/batch/jobs
 *   POST /api/v1/batch/jobs/batch-delete
 *   POST /api/v1/batch/templates/custom/:id/promote
 *   POST /api/v1/batch/templates/platform/:id/copy
 *   POST /api/v1/batch/templates/platform/:id/review
 *   GET /api/v1/batch/agents
 *   POST /api/v1/batch/jobs/:id/run
 *   GET /api/v1/batch/runs
 *   GET /api/v1/batch/runs/:id
 *   GET /api/v1/batch/overview
 *   GET/PUT /api/v1/batch/execution-standards  { content }
 *   GET /api/v1/docs/index
 *   GET /api/v1/docs/content?path=
 *   POST /api/v1/base-update/open-folder  { kind?, version? }
 *   GET/PUT /api/v1/base-update/release-notes  { version, content? }
 *   GET/PUT /api/v1/base-update/version  { version }
 *   GET /api/v1/system/info
 *   GET /api/v1/system/doctor
 *   GET/POST /api/v1/config/work-types
 *   GET/PATCH/DELETE /api/v1/config/work-types/:id
 *   GET/POST /api/v1/config/systems  { id, path, guide }
 *   POST /api/v1/config/systems/import  { sourcePath, selections: [{ folderName, id }] }
 *   POST /api/v1/config/systems/import/preview  { sourcePath }
 *   PATCH/DELETE /api/v1/config/systems/:id
 *   GET/PUT /api/v1/config/agents-md  { file: root|base, content? }
 */
import { batchTopicOwner } from '../../.opencode/lib/bh-batch-topic-lib.js';
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile, spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isSafeRel, resolveSafe } from "../bh-base-update/lib/util.mjs";
import { nowBeijingTime } from "../../.opencode/lib/bh-beijing-time-lib.js";
import {
  saveBudget,
  tokenMeterBudgetAudit,
  tokenMeterAlerts,
  tokenMeterBreakdown,
  tokenMeterEvents,
  tokenMeterOverview,
  tokenMeterTimeseries,
  tokenMeterTasks,
  cleanupTokenMeter,
  validateBudget,
} from "../bh-token-meter/token-meter-api.mjs";
import { readProviderQuota, writeProviderQuotaSnapshot } from "../bh-token-meter/quota-provider.mjs";
import { agentReplyRowUpdates } from "../bh-batch-runner/opencode-message-lib.mjs";
import {
  listConflicts,
  getConflict,
  resolveConflict,
  resolveAllConflicts,
  stateDirOf,
} from "../bh-base-update/lib/conflicts-lib.mjs";
import {
  listPendingDeletions,
  loadUserKeeps,
  resolvePendingDeletion,
  resolveAllPendingDeletions,
  readTextFileSafe,
} from "../bh-base-update/lib/deletions-lib.mjs";
import { listMessages, getUnreadCount, writeMessage, markRead, markUnread, markAllRead, deleteMessage, clearReadMessages, updateMessage } from "../../.opencode/lib/bh-notification-pool-lib.js";
import { listArchives } from "../../.opencode/lib/bh-batch-archive-lib.js";
import {
  promoteCustomTemplate,
  copyPlatformTemplateToCustom,
  reviewPlatformTemplate,
} from "../../.opencode/lib/bh-batch-templates-lib.js";
import {
  loadWorkTypes,
  workTypeTree,
  matchesType,
  listWorkTypeUsage,
  getWorkTypeUsage,
  createCustomWorkType,
  updateCustomWorkType,
  deleteCustomWorkType,
} from "../../.opencode/lib/bh-work-types-lib.js";
import { getRequirementDetail, getRequirementList } from "./requirements-mock-data.mjs";
import { handlePersonalRoute } from "../../bh-agent/personal/routes.mjs";
import { startPersonalRuntime } from "../../bh-agent/personal/runtime.mjs";
import { handleRongrongChatRoute } from "./rongrong-chat-routes.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const CONSOLE_LOG_REL = "control/batch/console-api.log";
const WORKSPACE_ROOT = path.resolve(ROOT, "..");

/** AGENTS.md 编辑白名单（rel 相对工作区根；不暴露本机绝对路径） */
const AGENTS_MD_FILES = {
  root: { rel: "AGENTS.md" },
  base: { rel: "blend-heart/AGENTS.md" },
};
const AGENTS_MD_MAX_BYTES = 20000;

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

/** 用系统文件管理器打开/定位发布目录（纯页面操作：浏览器点击 → 控制台拉起 Explorer） */
function openFolderInExplorer(abs) {
  if (process.platform === "win32") {
    // cmd start 走 ShellExecute 语义：从后台/隐藏进程直接 spawn explorer.exe 常不显示窗口
    // （与 .opencode/lib/bh-topic-files-lib.js 的 revealInFolder 同一套做法）。
    // 文件用 /select, 定位；目录直接打开。
    const isFile = fs.existsSync(abs) && fs.statSync(abs).isFile();
    const arg = isFile ? `/select,${abs}` : abs;
    const child = spawn("cmd.exe", ["/c", "start", "", "explorer.exe", arg], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.on("error", () => {});
    child.unref();
    return;
  }
  if (process.platform === "darwin") {
    const child = spawn("open", [abs], { detached: true, stdio: "ignore" });
    child.unref();
    return;
  }
  const child = spawn("xdg-open", [abs], { detached: true, stdio: "ignore" });
  child.unref();
}

/** 控制台是否运行在用户可见的交互桌面（沙箱/隔离桌面拉起的 Explorer 用户看不到）。结果缓存。 */
let interactiveDesktopCache = null;
let interactiveDesktopName = null;
function isInteractiveDesktop() {
  if (interactiveDesktopCache !== null) return interactiveDesktopCache;
  // 1) 桌面名探测（诊断 + 辅助）：明确命中 Codex 沙箱桌面名才判定隔离；
  //    探测失败 / 返回空值一律视为可见桌面，避免把用户正常启动的控制台误拦。
  try {
    const ps = `Add-Type 'using System;using System.Runtime.InteropServices;public class D{
[DllImport("kernel32.dll")]public static extern uint GetCurrentThreadId();
[DllImport("user32.dll")]public static extern IntPtr GetThreadDesktop(uint t);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern bool GetUserObjectInformation(IntPtr h,int n,System.Text.StringBuilder s,int l,out int r);};'
$sb=New-Object System.Text.StringBuilder 512;$n=0;
[D]::GetUserObjectInformation([D]::GetThreadDesktop([D]::GetCurrentThreadId()),2,$sb,512,[ref]$n)|Out-Null;
$sb.ToString()`;
    // 用 -EncodedCommand（UTF-16LE Base64）传脚本，避免 C# 代码里的双引号破坏命令行引号解析
    const enc = Buffer.from(ps, "utf16le").toString("base64");
    const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", enc], {
      encoding: "utf8",
      timeout: 8000,
      windowsHide: true,
    });
    interactiveDesktopName = String(r.stdout || "").trim().split(/\r?\n/)[0] || "";
  } catch {
    interactiveDesktopName = "";
  }
  // 2) Codex 沙箱环境标记：由 agent 沙箱拉起的进程会继承 CODEX_* 变量；命中即隔离会话。
  //    这是最可靠的信号（用户双击启动的控制台来自 Explorer，不带这些变量）。
  if (process.env.CODEX_CI || process.env.CODEX_SANDBOX_NETWORK_DISABLED) {
    interactiveDesktopCache = false;
    return false;
  }
  interactiveDesktopCache = !String(interactiveDesktopName).toLowerCase().startsWith("codexsandboxdesktop");
  return interactiveDesktopCache;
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

function isPackIdLike(v) {
  return /^[a-z][a-z0-9-]*$/.test(String(v || "").trim());
}

function normalizeRepoPackItem(item = {}, fallback = {}) {
  const id = String(item.id || fallback.id || "").trim();
  if (!isPackIdLike(id)) return null;
  return {
    id,
    package: String(item.package || fallback.package || `packages/${id}.zip`).trim(),
    version: String(item.version || fallback.version || "0.1.0"),
    category: String(item.category || fallback.category || "other").trim() || "other",
    uploader: String(item.uploader || fallback.uploader || "").trim(),
    description: String(item.description || fallback.description || "").trim(),
  };
}

async function listPackRepositoryRows() {
  const { loadYaml, loadPackConfig } = await import(pathToFileURL(path.join(LIB, "bh-pack-mount-lib.js")).href);
  const catalog = fs.existsSync(catalogPath) ? loadYaml(catalogPath) || {} : {};
  const currentRegistry = loadPackConfig(ROOT).packs || {};
  const rows = new Map();

  for (const raw of Array.isArray(catalog.packs) ? catalog.packs : []) {
    const row = normalizeRepoPackItem(raw);
    if (row) rows.set(row.id, row);
  }

  for (const [id, cfg] of Object.entries(currentRegistry)) {
    const installed = fs.existsSync(path.join(ROOT, "packs", id)) || fs.existsSync(path.join(ROOT, "skills", "pack", id));
    const existing = rows.get(id);
    const fallback = {
      id,
      version: String(cfg?.version || "0.1.0"),
      category: String(cfg?.category || "other"),
      uploader: String(cfg?.uploader || ""),
      description: String(cfg?.description || ""),
      package: `packages/${id}.zip`,
    };
    if (existing) {
      const merged = { ...fallback, ...existing, id };
      rows.set(id, {
        id,
        installed,
        package: merged.package,
        version: String(merged.version || fallback.version),
        category: String(existing.category || fallback.category || "other").trim() || "other",
        uploader: String(merged.uploader || fallback.uploader || "").trim(),
        description: String(merged.description || fallback.description || "").trim(),
      });
      continue;
    }
    rows.set(id, { ...normalizeRepoPackItem({}, fallback), installed });
  }

  return [...rows.values()].sort((a, b) => a.id.localeCompare(b.id));
}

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
  await workflows?.wake();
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

function rejectOrdinaryOwnedTopics(res,topicIds,packId) {
  for (const topicId of new Set(topicIds.filter(Boolean))) {
    const ownership=batchTopicOwner(ROOT,topicId,packId);
    if (ownership) {
      json(res,409,{error:"workflow_owned",...ownership,topicId});
      return true;
    }
  }
  return false;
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
  const triggerBlocks=(tickResult?.triggerBlocks || []).filter(x=>x.reason==='workflow_owned')
    .map(({jobId,topicId,reason,workflow,message})=>({jobId,topicId,reason,workflow,message}));
  return { startedRuns: started, skippedRuns: skipped, ...(triggerBlocks.length&&{triggerBlocks}), opencodeBlocked: tickResult?.opencodeBlocked === true, autoOpened: tickResult?.autoOpened === true };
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
  } else if (tick?.autoOpened === true) {
    consoleLog("info", "opencode", `[${source}] 到点任务自动开启链接成功`);
  }
}

async function rejectIfOpencodeDown(res) {
  const { checkBatchRunnerGate, openOpencodeForRun } = await import(
    pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href
  );
  let gate = await checkBatchRunnerGate(ROOT);
  if (!gate.allowed) {
    // 手动/立即跑也要真正执行：openCode 关闭/未连时先自动「开启链接」一次，再放行
    const opened = await openOpencodeForRun(ROOT).catch((e) => ({
      ok: false,
      error: String(e?.message || e),
    }));
    if (opened.ok) {
      gate = await checkBatchRunnerGate(ROOT);
    } else {
      gate = { ...gate, autoOpenFailed: true, autoOpenError: opened.error || gate.message };
    }
  }
  if (!gate.allowed) {
    json(res, 503, {
      error: gate.reason || "opencode_unavailable",
      message: gate.autoOpenFailed
        ? `自动开启链接失败（${gate.autoOpenError || gate.message}），请稍后再试或手动点顶栏「开启链接」`
        : gate.message,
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
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(text);
}

function markBatchAcceptance(rows){
  for(const row of rows){
    const meta=row.metadata
    if(row.source?.kind!=='batch'||!meta?.acceptanceToken||!/^run-[a-z0-9-]+$/i.test(meta.runId))continue
    const run=batchRuns.readRun(ROOT,meta.runId)
    if(run&&run.jobId===row.source.id&&run.jobId===meta.jobId)
      row.workflowActive=run.status==='needs_user'&&run.acceptance?.token===meta.acceptanceToken
  }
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

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > 300 * 1024 * 1024) {
        req.destroy();
        reject(new Error("body_too_large"));
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function runNode(script, args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [script, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      resolve({ status: code, stdout: stdout || "", stderr: stderr || "" });
    });
  });
}

function readBaseState() {
  try {
    return JSON.parse(fs.readFileSync(path.join(stateDirOf(ROOT), "state.json"), "utf8"));
  } catch {
    return null;
  }
}

function readLastUpdate() {
  try {
    return JSON.parse(fs.readFileSync(path.join(stateDirOf(ROOT), "last-update.json"), "utf8"));
  } catch {
    /* 旧包/旧版本升级没有 last-update.json：从最新报告推导，保证页面仍有变更清单 */
  }
  try {
    const dir = stateDirOf(ROOT);
    const reports = fs.readdirSync(dir).filter((f) => /^report-(\d+\.\d+\.\d+)\.md$/.test(f)).sort();
    if (!reports.length) return null;
    const name = reports[reports.length - 1];
    const version = (name.match(/^report-(\d+\.\d+\.\d+)\.md$/) || [])[1] || null;
    const txt = fs.readFileSync(path.join(dir, name), "utf8");
    const m = txt.match(/覆盖 (\d+) ｜ 新增 (\d+) ｜ 自动合并 (\d+) ｜ 删除 (\d+) ｜ 保留本地 (\d+) ｜ 冲突\/人工 (\d+)/);
    const stats = m
      ? { apply: +m[1], add: +m[2], merge: +m[3], del: +m[4], keep: +m[5], conflict: +m[6] }
      : null;
    const changes = [];
    const sec = txt.match(/## 变更明细[\s\S]*?(?=\n## |$)/);
    if (sec) {
      for (const line of sec[0].split(/\r?\n/)) {
        const lm = line.match(/^-\s*(新增|覆盖|自动合并|删除|保留本地|冲突)\s+(.+)$/);
        if (lm) changes.push({ action: lm[1], rel: String(lm[2]).split(" → ")[0].trim() });
      }
    }
    return {
      version,
      updatedAt: null,
      stats,
      changes,
      conflicts: [],
      releaseNotes: "",
      reportPath: name,
      legacyFallback: true,
    };
  } catch {
    return null;
  }
}

function readCurrentVersion() {
  try {
    const head = fs.readFileSync(path.join(ROOT, "README.md"), "utf8").split(/\r?\n/).slice(0, 5).join("\n");
    return (head.match(/v(\d+\.\d+\.\d+)/) || [])[1] || "";
  } catch {
    return "";
  }
}

function parseReportStats(text) {
  const m = String(text).match(/覆盖 (\d+) ｜ 新增 (\d+) ｜ 自动合并 (\d+) ｜ 删除 (\d+) ｜ 保留本地 (\d+) ｜ 冲突\/人工 (\d+)/);
  if (!m) return null;
  return { apply: +m[1], add: +m[2], merge: +m[3], del: +m[4], keep: +m[5], conflict: +m[6] };
}

/**
 * @param {import('../../.opencode/lib/bh-topic-contract-lib.js').listTopicsNewestFirst extends (...a:any)=>infer R ? R extends (infer U)[] ? U : never : never} item
 */
function enrichTopic(item) {
  // listTopicsNewestFirst 已解析过 task-topic.md 并给出 system_ids，无需再读一次契约文件。
  /** @type {string[]} */
  const systemIds = Array.isArray(item.system_ids) ? item.system_ids.map(String) : [];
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
    ...(item.workflow && { workflow: item.workflow }),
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
    contractMissing: !!item.contract_missing,
    contractErrors: Array.isArray(item.contract_errors) ? item.contract_errors : [],
    progressLabel: item.progress_label,
    mtime: item.mtime_iso,
  };
}

/** @param {{ version?: string } | null} oc */
function buildOpencodeCompat(oc) {
  const ocVersion = String(oc?.version || "").trim();
  return ocVersion
    ? { version: ocVersion, compatible: /^1\.18\.\d+$/.test(ocVersion), range: "1.18.x" }
    : { version: null, compatible: false, range: null };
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
  const legacyPath = path.join(dir, "index.md");
  const check = topicContract.checkTopic(ROOT, {
    topic: path.basename(dir),
    pack_id: found.pack_id,
    expectActive: false,
    audit: false,
    allowMissingContract: false,
    soft: true,
  });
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
    contract_ok: check.ok,
    contract_missing: !fs.existsSync(contractPath) && !fs.existsSync(legacyPath),
    contract_errors: Array.isArray(check.errors) ? check.errors : [],
    ...progress,
  };
}

async function buildLocalEnvView(envLib) {
  const cfg = envLib.loadLocalEnvConfig(ROOT);
  const snapshot = await envLib.probeLocalEnv(ROOT, cfg);
  const agentGate = envLib.buildEnvGate(snapshot, "agent");
  const supervisorGate = envLib.buildEnvGate(snapshot, "supervisor");
  let applied = false;
  let nudgeContent = "";
  try {
    nudgeContent = fs.readFileSync(path.join(ROOT, "registry/system-nudge.md"), "utf8");
    applied = nudgeContent.includes(envLib.ENV_GATE_BEGIN);
  } catch {
    /* file missing */
  }
  let nudgeEnabled = true;
  try {
    const { resolveGlobalSystemNudgePath } = await import(
      pathToFileURL(path.join(LIB, "bh-pack-system-lib.js")).href
    );
    nudgeEnabled = Boolean(resolveGlobalSystemNudgePath(ROOT));
  } catch {
    /* ignore */
  }
  return {
    config: cfg,
    probe: snapshot,
    agentGate,
    supervisorGate,
    applied,
    nudgeEnabled,
    nudgeContent,
  };
}

const STATIC_TYPES = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".map": "application/json",
  ".txt": "text/plain",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const TEXTUAL_STATIC = new Set([".html", ".js", ".mjs", ".css", ".svg", ".json", ".map", ".txt"]);

const COMPRESSIBLE_STATIC = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css)$/;

function staticEncoding(header, hasGzip) {
  const prefs = new Map();
  for (const item of String(header ?? "").toLowerCase().split(",")) {
    const [name, ...params] = item.trim().split(/\s*;\s*/);
    if (!name) continue;
    const qParam = params.find(p => /^q\s*=/.test(p));
    const q = qParam == null ? 1 : (/^q\s*=\s*(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(qParam)
      ? Number(qParam.split("=")[1]) : 0);
    // Contradictory duplicates are treated conservatively (q=0 wins).
    prefs.set(name, Math.min(q, prefs.get(name) ?? 1));
  }
  const gzip = hasGzip ? (prefs.get("gzip") ?? prefs.get("*") ?? 0) : 0;
  const identity = prefs.get("identity") ?? (prefs.get("*") === 0 ? 0 : 1);
  return gzip > 0 && gzip >= identity ? "gzip" : identity > 0 ? "identity" : null;
}

/**
 * 托管 bh-web 构建产物。内容哈希资源（/assets/*）加 immutable 长缓存，
 * 避免低配机每次整页加载都重下 ~1.5MB；index.html 仍 no-cache 以便发新版即生效。
 * 支持 ETag/Last-Modified 304，省掉重复传输与解析。
 */
function serveStaticFile(req, res, filePath, urlPath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return json(res, 404, { error: "not_found" });
  }
  if (!stat.isFile()) return json(res, 404, { error: "not_found" });
  const ext = path.extname(filePath).toLowerCase();
  const type = STATIC_TYPES[ext] || "application/octet-stream";
  const candidate = COMPRESSIBLE_STATIC.test(urlPath);
  let bodyPath = filePath;
  let encoding = "identity";
  let gzipStat;
  if (candidate) {
    // Build output is immutable; there is no per-request compression or fallback for non-assets.
    try {
      const sidecar = fs.lstatSync(filePath + ".gz");
      if (sidecar.isFile() && sidecar.size < stat.size) gzipStat = sidecar;
    } catch {}
    encoding = staticEncoding(req.headers["accept-encoding"], !!gzipStat);
    if (!encoding) {
      res.writeHead(406, { Vary: "Accept-Encoding", "Cache-Control": "no-store" });
      return res.end();
    }
    if (encoding === "gzip") bodyPath += ".gz";
  }
  const rawTag = `${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}`;
  const etag = encoding === "gzip"
    ? `W/"${rawTag}-gzip-${gzipStat.size.toString(16)}-${Math.floor(gzipStat.mtimeMs).toString(16)}"`
    : `W/"${rawTag}"`;
  const lastModified = stat.mtime.toUTCString();
  const hashed = urlPath.startsWith("/assets/");
  const cacheControl = hashed ? "public, max-age=31536000, immutable" : "no-cache";
  const headers = {
    "Cache-Control": cacheControl, ETag: etag, "Last-Modified": lastModified,
    ...(candidate && { Vary: "Accept-Encoding" }),
  };
  const inm = req.headers["if-none-match"];
  const ims = req.headers["if-modified-since"];
  const matchedTag = candidate
    ? String(inm||"").split(",").some(tag => tag.trim() === "*" || tag.trim().replace(/^W\//, "") === etag.slice(2))
    : inm === etag;
  if (
    matchedTag ||
    // Without an encoding-specific ETag, a browser could reuse a different representation.
    (!candidate && !inm && ims && new Date(ims).getTime() >= Math.floor(stat.mtimeMs / 1000) * 1000)
  ) {
    res.writeHead(304, headers);
    return res.end();
  }
  const body = fs.readFileSync(bodyPath);
  res.writeHead(200, {
    ...headers,
    "Content-Type": type + (TEXTUAL_STATIC.has(ext) ? "; charset=utf-8" : ""),
    "Content-Length": String(body.length),
    ...(encoding === "gzip" && { "Content-Encoding": "gzip" }),
  });
  return res.end(body);
}

async function handle(req, res) {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname.replace(/\/+$/, "") || "/";

  if (pathname === "/api/v1/workflows" || pathname.startsWith("/api/v1/workflows/")) {
    if (!workflows) return json(res, workflowDisabled ? 404 : 503, {
      error: workflowDisabled ? "workflow_disabled" : "workflow_unavailable",
      message: workflowDisabled ? "工作流模块未启用" : "工作流模块载入失败，请查看控制台日志",
    });
    return workflows.handle(req, res, pathname.slice("/api/v1/workflows".length));
  }
  if (await handlePersonalRoute(ROOT, req, res, pathname)) return;
  if (await handleRongrongChatRoute(ROOT, req, res, url)) return;

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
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
    const opencodeCompat = buildOpencodeCompat(oc);
    return json(res, 200, {
      ok: true,
      service: "bh-console-api",
      root: ROOT,
      batch: { runningRuns: running, stub },
      opencode: oc,
      opencodeCompat,
      degraded: !stub && !oc.ok,
    });
  }

  if (pathname === "/api/v1/requirements" && req.method === "GET") {
    const teamId = url.searchParams.get("team") || "CTT449";
    const scope = url.searchParams.get("scope") || "team";
    const result = getRequirementList({ teamId, scope });
    if (!result) return json(res, 404, { error: "team_not_found", message: `团队 ${teamId} 不存在` });
    return json(res, 200, result);
  }
  const requirementDetailMatch = pathname.match(/^\/api\/v1\/requirements\/([^/]+)\/([^/]+)$/);
  if (requirementDetailMatch && req.method === "GET") {
    const teamId = decodeURIComponent(requirementDetailMatch[1]);
    const requirementId = decodeURIComponent(requirementDetailMatch[2]);
    const result = getRequirementDetail({ teamId, requirementId });
    if (!result) return json(res, 404, { error: "requirement_not_found", message: "需求不存在或不属于该团队" });
    return json(res, 200, result);
  }
  if (pathname === "/api/v1/config/work-types" && req.method === "GET") {
    const usage = listWorkTypeUsage(ROOT);
    const types = loadWorkTypes(ROOT).map((type) => ({ ...type, usage: usage[type.id] || { templates: 0, jobs: 0, runs: 0, messages: 0, total: 0 } }));
    const decorate = (node) => ({ ...node, usage: usage[node.id] || { templates: 0, jobs: 0, runs: 0, messages: 0, total: 0 }, children: (node.children || []).map(decorate) });
    return json(res, 200, { version: 1, types, usage, tree: workTypeTree(ROOT).map(decorate) });
  }
  if (pathname === "/api/v1/config/work-types/tree" && req.method === "GET") {
    const usage = listWorkTypeUsage(ROOT);
    const decorate = (node) => ({ ...node, usage: usage[node.id] || { templates: 0, jobs: 0, runs: 0, messages: 0, total: 0 }, children: (node.children || []).map(decorate) });
    return json(res, 200, { tree: workTypeTree(ROOT).map(decorate) });
  }
  if (pathname === "/api/v1/config/work-types" && req.method === "POST") {
    let payload;
    try { payload = await readBody(req); } catch { return json(res, 400, { error: "invalid_json" }); }
    const result = createCustomWorkType(ROOT, payload || {});
    return json(res, result.ok ? 201 : 422, result);
  }
  const workTypeMatch = pathname.match(/^\/api\/v1\/config\/work-types\/([^/]+)$/);
  if (workTypeMatch && req.method === "GET") {
    const id = decodeURIComponent(workTypeMatch[1]);
    const type = loadWorkTypes(ROOT).find((item) => String(item.id) === id);
    if (!type) return json(res, 404, { error: "not_found", message: "类型不存在" });
    return json(res, 200, { type, usage: getWorkTypeUsage(ROOT, id) });
  }
  if (workTypeMatch && req.method === "PATCH") {
    let payload;
    try { payload = await readBody(req); } catch { return json(res, 400, { error: "invalid_json" }); }
    const result = updateCustomWorkType(ROOT, decodeURIComponent(workTypeMatch[1]), payload || {});
    const status = result.ok ? 200 : result.error === "not_found" ? 404 : 409;
    return json(res, status, result);
  }
  if (workTypeMatch && req.method === "DELETE") {
    const result = deleteCustomWorkType(ROOT, decodeURIComponent(workTypeMatch[1]));
    const status = result.ok ? 200 : result.error === "not_found" ? 404 : 409;
    return json(res, status, result);
  }
  if (pathname === "/api/v1/control-center/identity" && req.method === "GET") {
    const { getControlUm } = await import("../../.opencode/lib/bh-control-service-lib.js");
    return json(res, 200, { um: await getControlUm() });
  }
  if (pathname === "/api/v1/notifications/unread-count" && req.method === "GET") return json(res, 200, { count: getUnreadCount(ROOT) });
  if (pathname === "/api/v1/notifications" && req.method === "GET") {
    const page = listMessages(ROOT, {
      status: url.searchParams.get("status") || undefined,
      messageKind: url.searchParams.get("messageKind") || undefined,
      type: url.searchParams.get("type") || undefined,
      source: url.searchParams.get("source"),
      offset: url.searchParams.get("offset"),
      limit: url.searchParams.get("limit"),
    });
    workflows?.markActive(page.messages);
    markBatchAcceptance(page.messages);
    return json(res, 200, page);
  }
  if (pathname === "/api/v1/notifications" && req.method === "POST") {
    let payload; try { payload = await readBody(req); } catch { return json(res, 400, { error: "invalid_json" }); }
    const result = writeMessage(ROOT, payload || {}, { source: { kind: "console" } });
    return json(res, result.ok ? 201 : 422, result);
  }
  if (pathname === "/api/v1/notifications/read-all" && req.method === "POST") return json(res, 200, markAllRead(ROOT));
  const notificationActionMatch = pathname.match(/^\/api\/v1\/notifications\/([^/]+)\/(accept|reject|execute|cancel)$/);
  if (notificationActionMatch && req.method === "POST") {
    const messageId = decodeURIComponent(notificationActionMatch[1]);
    const action = notificationActionMatch[2];
    const current = listMessages(ROOT, { id: messageId, limit: 1 }).messages[0];
    if (current?.source?.kind === "workflow") {
      return json(res, 409, { error: "workflow_owned", message: "请回到流程节点核对最新进度后处理" });
    }
    if (!current) return json(res, 404, { error: "not_found" });
    const execution = current.metadata?.execution || {};
    if (["rejected", "cancelled"].includes(execution.state)) return json(res, 409, { error: "already_decided", state: execution.state });
    if (action === "reject") {
      if (execution.state && execution.state !== "pending") return json(res, 409, { error: "already_decided", state: execution.state });
      return json(res, 200, updateMessage(ROOT, messageId, (m) => ({ ...m, metadata: { ...m.metadata, execution: { state: "rejected", decidedAt: new Date().toISOString() } } })));
    }
    if (action === "cancel") {
      if (!execution.jobId) return json(res, 409, { error: "not_accepted" });
      const out = batchJobs.patchJob(ROOT, execution.jobId, (j) => ({ ...j, enabled: false, completedAt: new Date().toISOString() }));
      return json(res, out.ok ? 200 : 404, updateMessage(ROOT, messageId, (m) => ({ ...m, metadata: { ...m.metadata, execution: { ...execution, state: "cancelled", cancelledAt: new Date().toISOString() } } })));
    }
    let jobId = execution.jobId;
    if (!jobId) {
      // 接受后 10 分钟执行一次：cron 用 * * * * *，由 runAt 控到点；到点起跑后 runOnce 关闭。
      const runAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const created = batchJobs.upsertJob(ROOT, {
        id: batchJobs.allocateJobId(ROOT), name: `消息任务：${current.title}`, enabled: true, kind: "prompt", type: current.type || "other",
        exec: "agent", schedule: "* * * * *", runAt, runOnce: true, maxRetries: 0, timeoutMs: 3600000,
        completionCheck: { closeJobOnSuccess: true },
        prompt: String(current.metadata?.prompt || current.content), sourceMessageId: messageId,
      });
      if (!created.ok) return json(res, 422, { error: "job_create_failed", details: created.errors });
      jobId = created.job.id;
      const accepted = updateMessage(ROOT, messageId, (m) => ({ ...m, metadata: { ...m.metadata, execution: { state: "accepted", jobId, acceptedAt: new Date().toISOString(), runAt } } }));
      if (action === "accept") return json(res, 200, accepted);
    }
    if (action === "execute") {
      if (execution.state === "queued") return json(res, 200, { ok: true, alreadyQueued: true, jobId });
      const triggerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-trigger-lib.js")).href);
      const item = triggerLib.enqueueTrigger(ROOT, { jobId, trigger: "manual" });
      batchJobs.patchJob(ROOT, jobId, (j) => ({ ...j, runAt: new Date().toISOString() }));
      return json(res, 202, updateMessage(ROOT, messageId, (m) => ({ ...m, metadata: { ...m.metadata, execution: { ...execution, state: "queued", jobId, queuedAt: new Date().toISOString() } }, readAt: m.readAt || new Date().toISOString() })));
    }
    return json(res, 200, updateMessage(ROOT, messageId, (m) => ({ ...m, metadata: { ...m.metadata, execution: { ...execution, state: "accepted", jobId } } })));
  }
  const notificationMatch = pathname.match(/^\/api\/v1\/notifications\/([^/]+)(?:\/(read|unread))?$/);
  if (notificationMatch && req.method === "GET" && !notificationMatch[2]) {
    const row = listMessages(ROOT, { id: decodeURIComponent(notificationMatch[1]), limit: 1 }).messages[0];
    if (row) {workflows?.markActive([row]);markBatchAcceptance([row])}
    return row ? json(res, 200, row) : json(res, 404, { error: "not_found" });
  }
  if (notificationMatch && req.method === "POST") {
    const id = decodeURIComponent(notificationMatch[1]);
    if (notificationMatch[2] === "read") return json(res, 200, markRead(ROOT, id));
    if (notificationMatch[2] === "unread") return json(res, 200, markUnread(ROOT, id));
  }
  if (pathname === "/api/v1/notifications/read" && req.method === "DELETE") return json(res, 200, clearReadMessages(ROOT));
  if (notificationMatch && req.method === "DELETE") return json(res, 200, deleteMessage(ROOT, decodeURIComponent(notificationMatch[1])));

  if (pathname === "/api/v1/token-meter/overview" && req.method === "GET") {
    const day = url.searchParams.get("day");
    const now = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T12:00:00+08:00`) : new Date();
    return json(res, 200, tokenMeterOverview(ROOT, now));
  }

  if (pathname === "/api/v1/token-meter/provider-quota" && req.method === "GET") {
    const { readBudget } = await import(pathToFileURL(path.join(LIB, "bh-token-observation-lib.js")).href);
    const config = readBudget(ROOT);
    return json(res, 200, { quota: readProviderQuota(ROOT, config.provider_quota || config.providerQuota || {}) });
  }

  if (pathname === "/api/v1/token-meter/provider-quota/snapshot" && req.method === "PUT") {
    let payload;
    try { payload = await readBody(req); } catch { return json(res, 400, { error: "invalid_json" }); }
    return json(res, 200, { quota: writeProviderQuotaSnapshot(ROOT, payload) });
  }

  if (pathname === "/api/v1/token-meter/events" && req.method === "GET") {
    return json(res, 200, { events: tokenMeterEvents(ROOT, { day: url.searchParams.get("day"), limit: url.searchParams.get("limit") }) });
  }

  if (pathname === "/api/v1/token-meter/breakdown" && req.method === "GET") {
    return json(res, 200, tokenMeterBreakdown(ROOT, {
      day: url.searchParams.get("day"),
      limit: url.searchParams.get("limit"),
      taskId: url.searchParams.get("taskId"),
      jobId: url.searchParams.get("jobId"),
      packId: url.searchParams.get("packId"),
      modelId: url.searchParams.get("modelId"),
      nodeId: url.searchParams.get("nodeId"),
    }));
  }

  if (pathname === "/api/v1/token-meter/timeseries" && req.method === "GET") {
    return json(res, 200, tokenMeterTimeseries(ROOT, {
      day: url.searchParams.get("day"),
      limit: url.searchParams.get("limit"),
      taskId: url.searchParams.get("taskId"),
      jobId: url.searchParams.get("jobId"),
      packId: url.searchParams.get("packId"),
      modelId: url.searchParams.get("modelId"),
      nodeId: url.searchParams.get("nodeId"),
    }));
  }

  if (pathname === "/api/v1/token-meter/tasks" && req.method === "GET") {
    return json(res, 200, tokenMeterTasks(ROOT, {
      day: url.searchParams.get("day"),
      limit: url.searchParams.get("limit"),
      taskId: url.searchParams.get("taskId"),
      jobId: url.searchParams.get("jobId"),
      packId: url.searchParams.get("packId"),
      modelId: url.searchParams.get("modelId"),
      nodeId: url.searchParams.get("nodeId"),
    }));
  }

  if (pathname === "/api/v1/token-meter/alerts" && req.method === "GET") {
    return json(res, 200, tokenMeterAlerts(ROOT));
  }

  if (pathname === "/api/v1/token-meter/budget" && req.method === "GET") {
    const { readBudget } = await import(pathToFileURL(path.join(LIB, "bh-token-observation-lib.js")).href);
    return json(res, 200, { budget: readBudget(ROOT), audit: tokenMeterBudgetAudit(ROOT) });
  }

  if (pathname === "/api/v1/token-meter/budget/validate" && req.method === "POST") {
    let payload;
    try { payload = await readBody(req); } catch { return json(res, 400, { error: "invalid_json" }); }
    const checked = validateBudget(payload);
    return json(res, checked.ok ? 200 : 422, checked);
  }

  if (pathname === "/api/v1/token-meter/budget" && req.method === "PUT") {
    let payload;
    try { payload = await readBody(req); } catch { return json(res, 400, { error: "invalid_json" }); }
    const saved = saveBudget(ROOT, payload, String(req.headers["x-bh-user"] || "console"));
    return json(res, saved.ok ? 200 : 422, saved);
  }

  if (pathname === "/api/v1/token-meter/budget/audit" && req.method === "GET") {
    return json(res, 200, { audit: tokenMeterBudgetAudit(ROOT) });
  }

  if (pathname === "/api/v1/token-meter/events" && req.method === "DELETE") {
    return json(res, 200, cleanupTokenMeter(ROOT, { beforeDay: url.searchParams.get("beforeDay") }));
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
    const opencodeCompat = buildOpencodeCompat(oc);
    return json(res, result.ok ? 200 : 503, {
      ok: result.ok,
      opencode: oc,
      opencodeCompat,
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
    const opencodeCompat = buildOpencodeCompat(oc);
    return json(res, 200, {
      ok: true,
      opencode: oc,
      opencodeCompat,
      message: "OpenCode 客户端已关闭",
    });
  }

  if (pathname === "/api/v1/modules" && req.method === "GET") {
    return json(res, 200, {
      modules: [
        { id: "pack", title: "研发任务", status: "live" },
        { id: "batch", title: "定时任务", status: "live" },
        { id: "token-meter", title: "Token 观测", status: "live" },
        { id: "config", title: "设置", status: "live" },
        { id: "help", title: "帮助", status: "live" },
      ],
    });
  }

  if (pathname === "/api/v1/pack/topics" && req.method === "GET") {
    const pack = url.searchParams.get("pack") || "";
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const limit = Math.min(Number(url.searchParams.get("limit") || 50), 200);
    const view = url.searchParams.get("view") || "all";
    if (!["all", "ordinary", "workflow"].includes(view)) return json(res, 400, { error: "invalid_view" });
    let list = topicContract.listTopicsNewestFirst(ROOT, {
      limit: Infinity,
      includeChat: true,
    });
    if (view !== "all") list = list.filter((item) => Boolean(item.workflow) === (view === "workflow"));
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
  const method = String(req.method || "").toLowerCase();
  const topicFilesContentMatch = pathname.match(/^\/api\/v1\/pack\/topics\/([^/]+)\/files\/content$/);
  if (topicFilesContentMatch && method === "get") {
    const taskId = decodeURIComponent(topicFilesContentMatch[1]);
    const fileRel = url.searchParams.get("path") || "";
    const rootKind = url.searchParams.get("root") === "output" ? "output" : "topic";
    const filesLib = await import(pathToFileURL(path.join(LIB, "bh-topic-files-lib.js")).href);
    const result = filesLib.readTopicFile(ROOT, taskId, fileRel, rootKind);
    if (!result.ok) return json(res, 404, result);
    return json(res, 200, result);
  }

  if (topicFilesContentMatch && method === "put") {
    const taskId = decodeURIComponent(topicFilesContentMatch[1]);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const fileRel = String(payload.path || url.searchParams.get("path") || "");
    const rootKind = payload.root === "output" ? "output" : "topic";
    const content = payload.content;
    const expectedModifiedAt = Object.prototype.hasOwnProperty.call(payload, "expectedModifiedAt")
      ? payload.expectedModifiedAt
      : null;
    const filesLib = await import(pathToFileURL(path.join(LIB, "bh-topic-files-lib.js")).href);
    const result = filesLib.writeTopicFile(
      ROOT,
      taskId,
      fileRel,
      content == null ? "" : String(content),
      rootKind,
      expectedModifiedAt,
    );
    if (!result.ok) {
      if (result.code === "file_not_found") return json(res, 404, result);
      if (result.code === "file_conflict") return json(res, 409, result);
      if (result.code === "path_escape" || result.code === "invalid_path") return json(res, 400, result);
      return json(res, 400, result);
    }
    return json(res, 200, result);
  }

  const topicOpenFolderMatch = pathname.match(/^\/api\/v1\/pack\/topics\/([^/]+)\/files\/open-folder$/);
  if (topicOpenFolderMatch && method === "post") {
    const taskId = decodeURIComponent(topicOpenFolderMatch[1]);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const fileRel = String(payload.path || "");
    const rootKind = payload.root === "output" ? "output" : "topic";
    consoleLog("info", "topic-files", `open-folder requested path=${fileRel} root=${rootKind} task=${taskId}`);
    const filesLib = await import(pathToFileURL(path.join(LIB, "bh-topic-files-lib.js")).href);
    const result = filesLib.openTopicFileFolder(ROOT, taskId, fileRel, rootKind, (info) => {
      const detail = info?.code !== undefined ? ` code=${info.code}` : "";
      const msg = info?.message ? ` msg=${info.message}` : "";
      consoleLog("info", "topic-files", `open-folder ${info?.event || "?"} path=${fileRel} root=${rootKind}${detail}${msg}`);
    });
    if (!result.ok) return json(res, 404, result);
    return json(res, 200, result);
  }

  const topicFilesMatch = pathname.match(/^\/api\/v1\/pack\/topics\/([^/]+)\/files$/);
  if (topicFilesMatch && method === "get") {
    const taskId = decodeURIComponent(topicFilesMatch[1]);
    const filesLib = await import(pathToFileURL(path.join(LIB, "bh-topic-files-lib.js")).href);
    const result = filesLib.buildTopicFileTrees(ROOT, taskId);
    if (!result.ok) return json(res, 404, result);
    return json(res, 200, result);
  }

  const topicEnrollMatch = pathname.match(/^\/api\/v1\/pack\/topics\/([^/]+)\/enrollment$/);

  // ─── 底座更新冲突（IDEA 式合并解决器后端） ───
  if (pathname === "/api/v1/base-update/conflicts" && req.method === "GET") {
    try {
      return json(res, 200, listConflicts(ROOT));
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (pathname === "/api/v1/base-update/conflicts/content" && req.method === "GET") {
    const rel = url.searchParams.get("path") || "";
    try {
      return json(res, 200, getConflict(ROOT, rel));
    } catch (e) {
      consoleLog("error", "base-update", `conflict detail failed rel=${rel}: ${e.stack || e.message}`);
      return json(res, 400, { error: e.message });
    }
  }
  if (pathname === "/api/v1/base-update/conflicts/resolve" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    try {
      const out = resolveConflict(ROOT, String(payload.path || ""), payload);
      consoleLog("info", "base-update", `conflict resolved: ${out.rel} mode=${out.mode}`);
      return json(res, 200, out);
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (pathname === "/api/v1/base-update/conflicts/resolve-all" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    try {
      const out = resolveAllConflicts(ROOT, String(payload.mode || ""));
      consoleLog(
        "info",
        "base-update",
        `resolve-all mode=${out.mode} resolved=${out.resolved.length} failed=${out.failed.length}`
      );
      return json(res, 200, out);
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (pathname === "/api/v1/base-update/deletions/resolve" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    try {
      const action = String(payload.action || "");
      const pathRel = String(payload.path || "");
      const out = pathRel
        ? resolvePendingDeletion(ROOT, pathRel, action)
        : resolveAllPendingDeletions(ROOT, action);
      consoleLog(
        "info",
        "base-update",
        `deletions resolve action=${action}${pathRel ? ` path=${pathRel}` : " all"}`
      );
      return json(res, 200, out);
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (pathname === "/api/v1/base-update/file-content" && req.method === "GET") {
    const rel = url.searchParams.get("path") || "";
    try {
      const content = readTextFileSafe(ROOT, rel);
      return json(res, 200, { path: rel, content });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }
  if (pathname === "/api/v1/base-update/reveal-file" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const rel = String(payload.path || "");
    try {
      if (!isSafeRel(rel)) throw new Error("不安全路径");
      const abs = resolveSafe(ROOT, rel);
      if (!fs.existsSync(abs)) return json(res, 404, { error: "file_not_found", path: rel });
      openFolderInExplorer(abs);
      return json(res, 200, { ok: true, opened: abs, interactive: isInteractiveDesktop() });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  }

  // ─── 底座更新 · 离线升级（纯页面操作） ───
  if (pathname === "/api/v1/base-update/status" && req.method === "GET") {
    const installed = readBaseState();
    const conflicts = listConflicts(ROOT);
    let lastReport = null;
    try {
      const dir = stateDirOf(ROOT);
      const reports = fs
        .readdirSync(dir)
        .filter((f) => /^report-\d+\.\d+\.\d+\.md$/.test(f))
        .sort();
      if (reports.length) lastReport = reports[reports.length - 1];
    } catch {
      /* no state dir */
    }
    return json(res, 200, {
      currentVersion: readCurrentVersion(),
      installedVersion: installed?.version || null,
      shadowVersion: installed?.shadow_version || null,
      hasState: !!installed,
      lastUpdate: readLastUpdate(),
      pendingConflicts: conflicts.files.length,
      conflicts: conflicts.files,
      lastReport,
      features: ["conflicts-resolve-all"],
      interactive: isInteractiveDesktop(),
      desktopName: interactiveDesktopName || "",
      releasesDir: path.resolve(ROOT, "../bh-releases"),
      pendingDeletions: listPendingDeletions(ROOT).files,
      keptFiles: loadUserKeeps(ROOT).files,
    });
  }

  if (pathname === "/api/v1/base-update/package" && req.method === "POST") {
    let buf;
    try {
      buf = await readRawBody(req);
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
    if (!buf || buf.length < 4) return json(res, 400, { error: "empty_upload" });
    const tmp = path.join(os.tmpdir(), `bh-upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.zip`);
    fs.writeFileSync(tmp, buf);
    const before = readBaseState();
    const updateArgs = [
      "--package",
      tmp,
      "--target",
      ROOT,
      "--skip-restart",
    ];
    if (url.searchParams.get("includeTemplateJobs") === "true") updateArgs.push("--include-template-jobs");
    const r = await runNode(path.join(ROOT, "tools/bh-base-update/apply-update.mjs"), updateArgs);
    fs.rmSync(tmp, { force: true });
    const after = readBaseState();
    const lastUpdate = readLastUpdate();
    const conflicts = listConflicts(ROOT);
    const changed = !!after && after.version !== before?.version;
    let reportPath = null;
    let stats = null;
    if (after?.version) {
      const rp = `.bh-base/report-${after.version}.md`;
      const abs = path.join(ROOT, rp);
      if (fs.existsSync(abs)) {
        reportPath = rp;
        stats = parseReportStats(fs.readFileSync(abs, "utf8"));
      }
    }
    const willRestart = changed && r.status !== 1;
    if (willRestart) {
      const helper = path.join(ROOT, "tools/bh-base-update/restart-console.mjs");
      const h = spawn(process.execPath, [helper, "--delay", "2000", "--port", String(PORT)], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      h.unref();
      consoleLog("info", "base-update", "升级完成，已安排延迟重启控制台（2s）");
    }
    const errTail = (r.stderr || "").split("\n").slice(-8).join("\n");
    return json(res, 200, {
      ok: r.status !== 1,
      exitCode: r.status,
      alreadyLatest: r.status === 3,
      version: after?.version || null,
      previousVersion: before?.version || null,
      changed,
      lastUpdate,
      stats,
      pendingConflicts: conflicts.files.length,
      conflicts: conflicts.files,
      pendingDeletions: listPendingDeletions(ROOT).files,
      keptFiles: loadUserKeeps(ROOT).files,
      reportPath,
      willRestart,
      templateJobs: lastUpdate?.templateJobs || null,
      error: r.status === 1 ? errTail || "升级失败" : undefined,
    });
  }

  if (pathname === "/api/v1/base-update/generate" && req.method === "POST") {
    const kind = url.searchParams.get("kind") || "upgrade";
    const outDir = path.resolve(ROOT, "../bh-releases");
    const args = ["--out", outDir, "--force"];
    if (kind === "workspace") args.push("--workspace");
    else args.push("--auto-bump");
    const includeTemplateJobs = url.searchParams.get("includeTemplateJobs") === "true";
    if (includeTemplateJobs && kind !== "workspace") args.push("--include-template-jobs");
    const r = await runNode(path.join(ROOT, "tools/bh-base-update/make-release.mjs"), args);
    if (r.status !== 0) {
      return json(res, 500, {
        error: (r.stderr || r.stdout || "").split("\n").slice(-8).join("\n"),
      });
    }
    const version = readCurrentVersion();
    if (kind === "workspace") {
      const wsAbs = path.join(outDir, `super-blend-heart-${version}-clean.zip`);
      const wsSize = version && fs.existsSync(wsAbs) ? fs.statSync(wsAbs).size : 0;
      return json(res, 200, {
        ok: true,
        kind: "workspace",
        version,
        zipPath: version ? `../bh-releases/super-blend-heart-${version}-clean.zip` : null,
        zipSize: wsSize,
        summary: r.stdout.split("\n").filter(Boolean).slice(-2).join("\n"),
      });
    }
    let zipSize = 0;
    const zipAbs = path.join(outDir, `bh-base-${version}.zip`);
    if (version && fs.existsSync(zipAbs)) zipSize = fs.statSync(zipAbs).size;
    return json(res, 200, {
      ok: true,
      kind: "upgrade",
      version,
      zipPath: version ? `../bh-releases/bh-base-${version}.zip` : null,
      zipSize,
      summary: r.stdout.split("\n").filter(Boolean).slice(-4).join("\n"),
      includeTemplateJobs,
    });
  }

  if (pathname === "/api/v1/base-update/download" && req.method === "GET") {
    const version = url.searchParams.get("version") || "";
    if (!/^\d+\.\d+\.\d+$/.test(version)) return json(res, 400, { error: "invalid_version" });
    const kind = url.searchParams.get("kind") || "upgrade";
    const fileName =
      kind === "workspace" ? `super-blend-heart-${version}-clean.zip` : `bh-base-${version}.zip`;
    const zip = path.join(ROOT, "../bh-releases", fileName);
    if (!fs.existsSync(zip)) return json(res, 404, { error: "package_not_found" });
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="bh-base-${version}.zip"`,
      "Content-Length": fs.statSync(zip).size,
    });
    fs.createReadStream(zip).pipe(res);
    return;
  }

  if (pathname === "/api/v1/base-update/packages" && req.method === "GET") {
    const dir = path.join(ROOT, "../bh-releases");
    let packages = [];
    try {
      packages = fs
        .readdirSync(dir)
        .map((f) => {
          let m = f.match(/^bh-base-(\d+\.\d+\.\d+)\.zip$/);
          let kind = null;
          if (m) kind = "upgrade";
          else {
            m = f.match(/^super-blend-heart-(\d+\.\d+\.\d+)-clean\.zip$/);
            if (m) kind = "workspace";
          }
          if (!kind) return null;
          const st = fs.statSync(path.join(dir, f));
          return { file: f, kind, version: m[1], size: st.size, mtime: st.mtimeMs };
        })
        .filter(Boolean)
        .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
    } catch {
      /* no releases dir */
    }
    return json(res, 200, { packages });
  }

  if (pathname === "/api/v1/base-update/open-folder" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const kind = payload?.kind === "workspace" ? "workspace" : "upgrade";
    const version = String(payload?.version || "");
    const dir = path.resolve(ROOT, "../bh-releases");
    if (!fs.existsSync(dir)) return json(res, 404, { error: "release_dir_not_found", dir });
    const fileName = /^\d+\.\d+\.\d+$/.test(version)
      ? kind === "workspace"
        ? `super-blend-heart-${version}-clean.zip`
        : `bh-base-${version}.zip`
      : null;
    const fileAbs = fileName ? path.join(dir, fileName) : null;
    const target = fileAbs && fs.existsSync(fileAbs) ? fileAbs : dir;
    consoleLog("info", "base-update", `open-folder kind=${kind} version=${version || "-"} target=${target}`);
    openFolderInExplorer(target);
    return json(res, 200, {
      ok: true,
      dir,
      opened: target,
      interactive: isInteractiveDesktop(),
    });
  }

  if (pathname === "/api/v1/base-update/release-notes" && req.method === "GET") {
    const version = url.searchParams.get("version") || readCurrentVersion();
    if (!/^\d+\.\d+\.\d+$/.test(version)) return json(res, 400, { error: "invalid_version" });
    const rel = `docs/releases/v${version}.md`;
    const abs = path.join(ROOT, rel);
    let content = "";
    let exists = false;
    if (fs.existsSync(abs)) {
      try {
        content = fs.readFileSync(abs, "utf8");
        exists = true;
      } catch {
        return json(res, 500, { error: "read_failed", path: rel });
      }
    }
    return json(res, 200, { version, exists, path: rel, content });
  }

  if (pathname === "/api/v1/base-update/release-notes" && req.method === "PUT") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const version = String(payload?.version || "");
    if (!/^\d+\.\d+\.\d+$/.test(version)) return json(res, 400, { error: "invalid_version" });
    const rel = `docs/releases/v${version}.md`;
    const abs = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, String(payload?.content ?? ""), "utf8");
    consoleLog("info", "base-update", `release-notes saved ${rel}`);
    return json(res, 200, { ok: true, version, path: rel });
  }

  if (pathname === "/api/v1/batch/execution-standards/common" && ["GET","PUT"].includes(req.method)) {
    const {commonPath,defaultCommon,readRules,nodePolicy}=await import("../bh-batch-runner/execution-policy.mjs");
    const {RUN_DISCIPLINE_BLOCK}=await import("../bh-batch-runner/opencode-completion-lib.mjs");
    if(req.method==="PUT"){
      let payload;
      try{payload=await readBody(req)}catch{return json(res,400,{error:"invalid_json"})}
      const text=payload?.content;
      if(typeof text!=="string"||!text.trim()||text.length>20000||/batch_completion|BH_RESULT|【无人值守约束】/i.test(text))
        return json(res,400,{error:"公共规范不能为空、超过 20000 字或包含专属回执协议"});
      const file=path.join(ROOT,commonPath);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      const tmp=file+"."+(await import("node:crypto")).randomUUID()+".tmp";
      fs.writeFileSync(tmp,text.trim(),{flag:"wx"});
      fs.renameSync(tmp,file);
    }
    return json(res,200,{content:readRules(ROOT,commonPath,defaultCommon),path:commonPath,discipline:RUN_DISCIPLINE_BLOCK,nodePolicy});
  }
  if (pathname === "/api/v1/batch/execution-standards" && req.method === "GET") {
    const rel = "control/batch/execution-standards.md";
    const abs = path.join(ROOT, rel);
    let content = "";
    if (fs.existsSync(abs)) {
      try {
        content = fs.readFileSync(abs, "utf8");
      } catch {
        return json(res, 500, { error: "read_failed", path: rel });
      }
    }
    return json(res, 200, { ok: true, path: rel, content });
  }

  if (pathname === "/api/v1/batch/execution-standards" && req.method === "PUT") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const content = String(payload?.content ?? "");
    if (content.length > 20000) {
      return json(res, 400, { error: "too_long", max: 20000 });
    }
    const rel = "control/batch/execution-standards.md";
    const abs = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
    consoleLog("info", "batch", `execution-standards saved ${rel} (${content.length} chars)`);
    return json(res, 200, { ok: true, path: rel });
  }

  if (pathname === "/api/v1/base-update/version" && req.method === "GET") {
    return json(res, 200, { version: readCurrentVersion(), path: "README.md" });
  }

  if (pathname === "/api/v1/base-update/version" && req.method === "PUT") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const next = String(payload?.version || "");
    if (!/^\d+\.\d+\.\d+$/.test(next)) return json(res, 400, { error: "invalid_version" });
    const readmeAbs = path.join(ROOT, "README.md");
    if (!fs.existsSync(readmeAbs)) return json(res, 404, { error: "readme_not_found" });
    const text = fs.readFileSync(readmeAbs, "utf8");
    const cur = readCurrentVersion();
    const re = new RegExp(`v${cur.replace(/\./g, "\\.")}`);
    const lines = text.split(/\r?\n/);
    let hit = false;
    for (let i = 0; i < Math.min(5, lines.length); i++) {
      if (re.test(lines[i])) {
        lines[i] = lines[i].replace(re, `v${next}`);
        hit = true;
        break;
      }
    }
    if (!hit) return json(res, 409, { error: "version_not_found", current: cur });
    fs.writeFileSync(readmeAbs, lines.join(text.includes("\r\n") ? "\r\n" : "\n"), "utf8");
    consoleLog("info", "base-update", `version v${cur} → v${next} (README.md)`);
    return json(res, 200, { ok: true, version: next, previous: cur, path: "README.md" });
  }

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
  if (pathname === "/api/v1/agent/chat/cancel" && req.method === "POST") {
    let payload;
    try { payload = await readBody(req); } catch { return json(res, 400, { error: "invalid_json" }); }
    const agentLib = await import(pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href);
    return json(res, 200, await agentLib.cancelRongrongChat(ROOT, payload.requestId));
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
    const ownership = batchTopicOwner(ROOT, taskId);
    return json(res, 200, { enrolled: !!job, job: job || null, canEnroll: !ownership, ...(ownership || {}) });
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
      const contractPath = path.join(found.dir, topicContract.CONTRACT_FILE);
      if (!fs.existsSync(contractPath)) {
        return json(res, 409, {
          error: "topic_not_opened",
          message:
            "该目录缺少 task-topic.md（未开题），无法写进度；若是误落产物请删除目录，若是真需求请先开题。",
        });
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

  // ─── local Pack repository ───
  if (pathname === "/api/v1/agent/chat/stream" && req.method === "POST") {
    let payload;
    try { payload = await readBody(req); } catch { return json(res, 400, { error: "invalid_json" }); }
    const agentLib = await import(pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href);
    const controller = new AbortController();
    const requestId = String(payload.requestId || crypto.randomUUID());
    const close = () => controller.abort();
    res.on("close", close);
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", Connection: "keep-alive" });
    res.flushHeaders();
    const send = (event, data) => {
      if (!res.destroyed && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const heartbeat = setInterval(() => { if (!res.destroyed) res.write(": heartbeat\n\n"); }, 10000);
    send("start", { requestId });
    try {
      const out = await agentLib.streamRongrongChat(ROOT, payload.message || payload.text, {
        requestId, signal: controller.signal, onEvent: send,
      });
      send("done", out);
    } catch (error) {
      send("error", { message: String(error?.message || error) });
    } finally {
      clearInterval(heartbeat);
      res.off("close", close);
      res.end();
    }
    return;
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
  if (pathname === "/api/v1/config/skill-mounts" && req.method === "GET") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    return json(res, 200, configLib.getSkillMountConfigView(ROOT));
  }
  if (pathname === "/api/v1/config/skill-mounts" && req.method === "PATCH") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { ok: false, error: "invalid_json" });
    }
    const result = configLib.patchSkillMountConfig(ROOT, payload);
    if (!result.ok) return json(res, 400, result);
    return json(res, 200, result.view);
  }
  if (pathname === "/api/v1/config/platform" && req.method === "GET") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    return json(res, 200, configLib.buildPlatformConfigView(ROOT));
  }
  if (pathname === "/api/v1/config/systems" && req.method === "GET") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    return json(res, 200, configLib.buildSystemsView(ROOT));
  }
  if (pathname === "/api/v1/config/systems" && req.method === "POST") {
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const result = configLib.addSystemsRow(ROOT, payload);
    if (!result.ok) return json(res, 400, result);
    return json(res, 200, result);
  }
  if (pathname === "/api/v1/config/systems/import" && req.method === "POST") {
    const importLib = await import(pathToFileURL(path.join(LIB, "bh-system-import-lib.js")).href);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const result = importLib.importSystemsDirectory(ROOT, payload);
    if (!result.ok) return json(res, 400, result);
    return json(res, 200, result);
  }
  if (pathname === "/api/v1/config/systems/import/preview" && req.method === "POST") {
    const importLib = await import(pathToFileURL(path.join(LIB, "bh-system-import-lib.js")).href);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const result = importLib.previewSystemsDirectory(ROOT, payload);
    if (!result.ok) return json(res, 400, result);
    return json(res, 200, result);
  }
  const systemsMatch = pathname.match(/^\/api\/v1\/config\/systems\/([^/]+)$/);
  if (systemsMatch && req.method === "PATCH") {
    const id = decodeURIComponent(systemsMatch[1]);
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const result = configLib.updateSystemsRow(ROOT, id, payload);
    if (!result.ok) return json(res, result.error === "not_found" ? 404 : 400, result);
    return json(res, 200, result);
  }
  if (systemsMatch && req.method === "DELETE") {
    const id = decodeURIComponent(systemsMatch[1]);
    const configLib = await import(pathToFileURL(path.join(LIB, "bh-console-config-lib.js")).href);
    const result = configLib.deleteSystemsRow(ROOT, id);
    if (!result.ok) return json(res, result.error === "not_found" ? 404 : 400, result);
    return json(res, 200, result);
  }
  if (pathname === "/api/v1/config/doctor" && req.method === "GET") {
    const systemLib = await import(pathToFileURL(path.join(LIB, "bh-console-system-lib.js")).href);
    return json(res, 200, systemLib.runDoctorJson(ROOT));
  }
  if (pathname === "/api/v1/config/env" && req.method === "GET") {
    const envLib = await import(pathToFileURL(path.join(LIB, "bh-local-env-lib.js")).href);
    return json(res, 200, await buildLocalEnvView(envLib));
  }
  if (pathname === "/api/v1/config/env" && req.method === "PUT") {
    const envLib = await import(pathToFileURL(path.join(LIB, "bh-local-env-lib.js")).href);
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const config = envLib.saveLocalEnvConfig(ROOT, payload);
    const snapshot = await envLib.probeLocalEnv(ROOT, config);
    const result = envLib.applyEnvNudgeToSystemNudge(
      ROOT,
      envLib.buildEnvGate(snapshot, "agent"),
    );
    if (!result.ok) return json(res, 400, result);
    return json(res, 200, await buildLocalEnvView(envLib));
  }
  if (pathname === "/api/v1/config/env/probe" && req.method === "POST") {
    const envLib = await import(pathToFileURL(path.join(LIB, "bh-local-env-lib.js")).href);
    return json(res, 200, await buildLocalEnvView(envLib));
  }
  if (pathname === "/api/v1/config/env/path-check" && req.method === "POST") {
    const envLib = await import(pathToFileURL(path.join(LIB, "bh-local-env-lib.js")).href);
    const payload = await readBody(req).catch(() => ({}));
    if (!['mvn', 'java_home'].includes(String(payload.key || ''))) {
      return json(res, 422, { error: "invalid_tool" });
    }
    return json(res, 200, { key: String(payload.key), ...envLib.checkLocalEnvPath(String(payload.key), payload.path) });
  }
  if (pathname === "/api/v1/config/env/nudge" && req.method === "POST") {
    const envLib = await import(pathToFileURL(path.join(LIB, "bh-local-env-lib.js")).href);
    const snapshot = await envLib.probeLocalEnv(ROOT, envLib.loadLocalEnvConfig(ROOT));
    const block = envLib.buildEnvGate(snapshot, "agent");
    const result = envLib.applyEnvNudgeToSystemNudge(ROOT, block);
    if (!result.ok) return json(res, 400, result);
    return json(res, 200, { ...result, block, snapshot });
  }

  // ─── AGENTS.md（环境与能力 · 单独展示/编辑） ───
  if (pathname === "/api/v1/config/agents-md" && req.method === "GET") {
    const fileKey = String(url.searchParams.get("file") || "root");
    const spec = AGENTS_MD_FILES[fileKey];
    if (!spec) {
      return json(res, 400, { error: "invalid_file", valid: Object.keys(AGENTS_MD_FILES) });
    }
    const abs = path.join(WORKSPACE_ROOT, spec.rel);
    let exists = false;
    let content = "";
    let size = 0;
    try {
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        content = fs.readFileSync(abs, "utf8");
        exists = true;
        size = Buffer.byteLength(content, "utf8");
      }
    } catch (e) {
      return json(res, 500, { error: "read_failed", message: e.message, path: spec.rel });
    }
    return json(res, 200, { ok: true, file: fileKey, rel: spec.rel, exists, size, content });
  }
  if (pathname === "/api/v1/config/agents-md" && req.method === "PUT") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const fileKey = String(payload?.file || "root");
    const spec = AGENTS_MD_FILES[fileKey];
    if (!spec) {
      return json(res, 400, { error: "invalid_file", valid: Object.keys(AGENTS_MD_FILES) });
    }
    const content = String(payload?.content ?? "");
    if (Buffer.byteLength(content, "utf8") > AGENTS_MD_MAX_BYTES) {
      return json(res, 400, { error: "too_long", max: AGENTS_MD_MAX_BYTES });
    }
    const abs = path.join(WORKSPACE_ROOT, spec.rel);
    try {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, "utf8");
    } catch (e) {
      return json(res, 500, { error: "write_failed", message: e.message, path: spec.rel });
    }
    consoleLog("info", "config", `AGENTS.md saved ${spec.rel} (${content.length} chars)`);
    return json(res, 200, {
      ok: true,
      file: fileKey,
      rel: spec.rel,
      size: Buffer.byteLength(content, "utf8"),
    });
  }

  if (pathname === "/api/v1/observability/push-test" && req.method === "POST") { const body = await readJson(req); const { recordEvent, currentDay } = await import("./bh-observability-lib.mjs"); recordEvent(ROOT, { type: "dashboard_test", status: "received", payload: body }); return json(res, 200, { ok: true, day: currentDay() }); }
  if (pathname === "/api/v1/observability/daily" && req.method === "GET") { const {dailySummary,currentDay}=await import("./bh-observability-lib.mjs"); const day=new URL(req.url,"http://localhost").searchParams.get("day")||currentDay(); return json(res,200,dailySummary(ROOT,day)); }
  // ─── batch cron 校验/预览 ───
  if (pathname === "/api/v1/batch/cron/preview" && req.method === "GET") {
    const { validateCron, nextRuns } = await import(pathToFileURL(path.join(LIB, "bh-cron-lib.js")).href);
    const u = new URL(req.url, "http://127.0.0.1");
    const schedule = String(u.searchParams.get("schedule") || "");
    const rawCount = Number(u.searchParams.get("count") || "3");
    const count = Number.isFinite(rawCount) ? Math.max(1, Math.min(10, Math.floor(rawCount))) : 3;
    const v = validateCron(schedule);
    if (!v.ok) return json(res, 400, { ok: false, error: v.error, runs: [] });
    const runs = nextRuns(schedule, count).map((d) => ({
      iso: d.toISOString(),
      local: d.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }),
      tz: "Asia/Shanghai",
    }));
    return json(res, 200, { ok: true, schedule, runs });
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
    const typeLib = await import(pathToFileURL(path.join(LIB, "bh-work-types-lib.js")).href);
    const type = url.searchParams.get("type") || "";
    const group = (rows) => rows.filter((t) => !type || typeLib.matchesType(ROOT, t, type));
    withAgents.platform = group(withAgents.platform);
    withAgents.custom = group(withAgents.custom);
    const tree = typeLib.workTypeTree(ROOT).map((parent) => ({ ...parent, templates: withAgents.platform.filter((t) => typeLib.matchesType(ROOT, t, parent.id)) }));
    const review = withAgents.platform.reduce((out, item) => {
      const key = String(item.reviewStatus || "published");
      out[key] = (out[key] || 0) + 1;
      return out;
    }, {});
    return json(res, 200, { ...withAgents, groups: tree, review });
  }

  const promoteTplMatch = pathname.match(/^\/api\/v1\/batch\/templates\/custom\/([^/]+)\/promote$/);
  if (promoteTplMatch && req.method === "POST") {
    const result = promoteCustomTemplate(ROOT, decodeURIComponent(promoteTplMatch[1]));
    if (!result.ok) return json(res, result.error === "template_not_found" ? 404 : 409, result);
    return json(res, result.created ? 201 : 200, result);
  }

  const copyTplMatch = pathname.match(/^\/api\/v1\/batch\/templates\/platform\/([^/]+)\/copy$/);
  if (copyTplMatch && req.method === "POST") {
    const result = copyPlatformTemplateToCustom(ROOT, decodeURIComponent(copyTplMatch[1]));
    if (!result.ok) return json(res, result.error === "template_not_found" ? 404 : 409, result);
    return json(res, 201, result);
  }

  const reviewTplMatch = pathname.match(/^\/api\/v1\/batch\/templates\/platform\/([^/]+)\/review$/);
  if (reviewTplMatch && req.method === "POST") {
    const payload = await readBody(req).catch(() => ({}));
    const result = reviewPlatformTemplate(
      ROOT,
      decodeURIComponent(reviewTplMatch[1]),
      payload.status,
      payload.note,
    );
    if (!result.ok) return json(res, result.error === "template_not_found" ? 404 : 422, result);
    return json(res, 200, result);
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

  const platformTplMatch = pathname.match(/^\/api\/v1\/batch\/templates\/platform\/([^/]+)$/);
  if (platformTplMatch) {
    const templatesLib = await import(pathToFileURL(path.join(LIB, "bh-batch-templates-lib.js")).href);
    const tplId = decodeURIComponent(platformTplMatch[1]);
    if (req.method === "PATCH") {
      const payload = await readBody(req).catch(() => ({}));
      const existing = templatesLib.listPlatformTemplates(ROOT).find((item) => String(item.id) === tplId);
      const { source: _s, ...base } = /** @type {any} */ (existing || {});
      // 编辑底座模板后重新进入待审核队列；来源链和分发边界必须保留。
      const merged = {
        ...base,
        ...payload,
        id: tplId,
        scope: "base",
        distribution: "git",
        reviewStatus: payload.reviewStatus || "pending",
        sourceTemplateId: payload.sourceTemplateId ?? base.sourceTemplateId,
        lineageId: payload.lineageId ?? base.lineageId,
        promotedFromId: payload.promotedFromId ?? base.promotedFromId,
      };
      const result = templatesLib.upsertPlatformTemplate(ROOT, merged);
      if (!result.ok) return json(res, 422, { error: "validation_failed", details: result.errors });
      return json(res, 200, result.template);
    }
    if (req.method === "DELETE") {
      const result = templatesLib.deletePlatformTemplate(ROOT, tplId);
      if (!result.ok) return json(res, 404, { error: "template_not_found", templateId: tplId });
      return json(res, 200, { ok: true });
    }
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

  if (pathname === "/api/v1/batch/agents" && req.method === "GET") {
    // 内置 Agent + blend-heart/.opencode/agents 下配置的 Agent（排除 mode: subagent 的工人 Agent，
    // 它们不能作为会话主 Agent：OpenCode 会拒绝投递 prompt，实测 prompt_not_in_session）
    const builtin = ["build", "plan"];
    const agentsDir = path.join(ROOT, ".opencode/agents");
    const scanned = [];
    try {
      const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (entry.isFile() && /\.md$/i.test(entry.name)) {
            const id = entry.name.replace(/\.md$/i, "");
            if (!id || id.startsWith(".")) continue;
            try {
              const head = fs.readFileSync(full, "utf8").slice(0, 2000);
              const fm = head.match(/^---\r?\n([\s\S]*?)\r?\n---/);
              if (fm && /^mode\s*:\s*subagent\s*$/m.test(fm[1])) continue;
            } catch {
              /* 读不到就按名字收录 */
            }
            scanned.push(id);
          }
        }
      };
      if (fs.existsSync(agentsDir)) walk(agentsDir);
    } catch (err) {
      consoleLog("warn", "batch-agents", `扫描 agents 目录失败: ${String(err?.message || err)}`);
    }
    const ids = [...new Set([...builtin, ...scanned.sort((a, b) => a.localeCompare(b))])];
    return json(res, 200, {
      agents: ids.map((id) => ({ id, label: id, builtin: builtin.includes(id) })),
    });
  }

  if (pathname === "/api/v1/batch/run" && req.method === "POST") {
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
      if (rejectOrdinaryOwnedTopics(res,topicIds,snapshot.packId) || await rejectIfOpencodeDown(res)) return;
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
    if (rejectOrdinaryOwnedTopics(res,mergedTopics,job.packId) || await rejectIfOpencodeDown(res)) return;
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
    const requestedScope = String(url.searchParams.get("scope") || "").trim();
    const includeBase = url.searchParams.get("includeBase") === "true" || requestedScope === "base";
    if (requestedScope === "base") jobs = jobs.filter((job) => batchJobs.isBaseMaintenanceJob(job));
    else if (requestedScope === "user" || !includeBase) jobs = jobs.filter((job) => !batchJobs.isBaseMaintenanceJob(job));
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
    const type = url.searchParams.get("type") || "";
    const typeFilters = type.split(",").map((item) => item.trim()).filter(Boolean);
    if (typeFilters.length) jobs = jobs.filter((job) => typeFilters.some((filter) => matchesType(ROOT, job, filter)));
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
    if (incoming.scope == null) incoming.scope = "user";
    const result = batchJobs.upsertJob(ROOT, incoming);
    if (!result.ok) {
      const code = ["workflow_owned","topic_already_enrolled"].find(code=>result.errors?.some(e=>e.code===code))
        || "validation_failed";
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
    const summaryOnly = url.searchParams.get("summaryOnly") !== "false";
    let runs = batchRuns.listRuns(ROOT, {
      jobId: jobId || undefined,
      topicId: topicId || undefined,
      limit: Infinity,
      summaryOnly,
    });
    const explicitAll = url.searchParams.get("all") === "true";
    const from = url.searchParams.get("from") || (explicitAll ? "" : new Date(Date.now() - 7 * 86400000).toISOString());
    const until = url.searchParams.get("until") || "";
    const status = url.searchParams.get("status") || "";
    const type = url.searchParams.get("type") || "";
    const typeFilters = type.split(",").map((item) => item.trim()).filter(Boolean);
    const q = String(url.searchParams.get("q") || "").toLowerCase();
    const jobs = new Map(batchJobs.listJobsWithUiStatus(ROOT).map((j) => [String(j.id), j]));
    const view = url.searchParams.get("view") || "all";
    if (!["all", "ordinary", "maintenance", "workflow"].includes(view)) return json(res, 400, { error: "invalid_view" });
    runs = runs.filter((r) => {
      const job = jobs.get(String(r.jobId)) || { type: r.type || "other" };
      const maintenance = job.type === "system-maintenance";
      const workflow = batchRuns.isWorkflowRun(r);
      const included = view === "all" || (workflow ? view === "workflow" : view === (maintenance ? "maintenance" : "ordinary"));
      return included
        && (!from || String(r.startedAt || r.createdAt || "") >= from)
        && (!until || String(r.startedAt || r.createdAt || "") <= until)
        && (!status || String(r.status) === status)
        && (!typeFilters.length || typeFilters.some((filter) => matchesType(ROOT, job, filter)))
        && (!q || `${r.id} ${r.jobId} ${r.jobName || ""}`.toLowerCase().includes(q));
    });
    const total = runs.length;
    return json(res, 200, { runs: runs.slice(0, 100), total, filters: { view, from: from || null, until: until || null, status: status || null, type: type || null, q: q || null, defaultApplied: !explicitAll && !url.searchParams.has("from") } });
  }
  if (pathname === "/api/v1/batch/archives" && req.method === "GET") return json(res, 200, { archives: listArchives(ROOT) });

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
  if (pathname === "/api/v1/batch/runs/batch-delete" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const runIds = Array.isArray(payload.runIds)
      ? payload.runIds.map(String).filter(Boolean)
      : [];
    if (!runIds.length) return json(res, 422, { error: "empty_runIds" });
    // 批量删除与单条删除保持一致：直接移除记录及其索引/日志，
    // 不先修改运行状态，避免活动记录的取消写入与删除之间产生竞态。
    const result = batchRuns.deleteRuns(ROOT, runIds);
    return json(res, 200, result);
  }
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
  if (runMatch && req.method === "DELETE") {
    const runId = decodeURIComponent(runMatch[1]);
    const run = batchRuns.readRun(ROOT, runId);
    if (batchRuns.isWorkflowRun(run)) return json(res, 409, { error: "workflow_owned", message: "请在对应流程中处理此记录" });
    if (!run) return json(res, 404, { error: "run_not_found", runId });
    const st = String(/** @type {any} */ (run).status);
    if (st === "running") {
      batchRuns.requestRunCancel(ROOT, runId);
    } else if (["queued", "pending_supervisor", "needs_user"].includes(st)) {
      batchRuns.markRunCancelled(ROOT, runId, "cancelled by delete");
    }
    try {
      const { cancelActiveRun } = await import(pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/active-runs.mjs")).href);
      cancelActiveRun(runId);
    } catch { /* runner 不在同进程 */ }
    const result = batchRuns.deleteRun(ROOT, runId);
    if (!result.ok) {
      return json(res, 500, { error: result.code || "delete_failed", runId });
    }
    consoleLog("info", "batch", `delete run=${runId}`);
    return json(res, 200, { ok: true });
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

    const seen = new Map();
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
    let ticking = false;
    const tick = async () => {
      if (closed || ticking) return;
      ticking = true;
      try {
        const current = batchRuns.readRun(ROOT, runId);
        if (!current) {
          end({ error: "run_not_found" });
          return;
        }
        // v2 路由优先：1.18.19 的 /api/session/:id/message 只回部分消息（如 agent-switched），
        // 会漏掉 user/assistant 正文；/session/:id/message 返回完整消息流。
        const msgs =
          (await ocGetJson(base, `/session/${sessionId}/message`).catch(() => null)) ||
          (await ocGetJson(base, `/api/session/${sessionId}/message`).catch(() => null));
        if (msgs) {
          const list = Array.isArray(msgs) ? msgs : Array.isArray(msgs.data) ? msgs.data : [];
          const rows = agentReplyRowUpdates(list, seen);
          if (rows.length) res.write(`data: ${JSON.stringify({ rows })}\n\n`);
        }
        if (String(current.status) !== "running") {
          end({ status: current.status });
        }
      } catch (e) {
        // 会话/服务暂时不可用：静默重试，避免启动间隙给前端闪错误
      } finally {
        ticking = false;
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

  const acceptanceMatch = pathname.match(/^\/api\/v1\/batch\/runs\/(run-[a-z0-9-]+)\/acceptance$/i)
  if (acceptanceMatch && req.method === "POST") {
    try {
      const {decideBatch}=await import('../bh-batch-runner/acceptance-command.mjs')
      const run=await decideBatch(ROOT,acceptanceMatch[1],await readBody(req))
      return json(res,200,{run})
    } catch(e){return json(res,409,{error:"acceptance_conflict",message:e.message})}
  }

  const cancelMatch = pathname.match(/^\/api\/v1\/batch\/runs\/([^/]+)\/cancel$/);
  if (cancelMatch && req.method === "POST") {
    const runId = decodeURIComponent(cancelMatch[1]);
    const result = batchRuns.requestRunCancel(ROOT, runId);
    if (!result.ok) {
      if (result.code === "not_found") return json(res, 404, { error: "run_not_found", runId });
      return json(res, 409, { error: result.code, runId, status: result.status });
    }
    let aborted = false;
    try {
      const { cancelActiveRun } = await import(
        pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/active-runs.mjs")).href
      );
      aborted = cancelActiveRun(runId);
    } catch {
      /* runner 不在同进程 */
    }
    // running 跑次但 runner 已不在活跃表（进程已死/卡死）：直接收口为 cancelled，避免永远 running 无法取消/删除
    if (result.run && String(/** @type {any} */ (result.run).status) === "running" && !aborted) {
      const marked = batchRuns.markRunCancelled(ROOT, runId, "cancelled (runner not active)");
      consoleLog("info", "batch", `cancel run=${runId} (runner not active, force cancelled)`);
      return json(res, 200, { ok: true, run: marked });
    }
    consoleLog("info", "batch", `cancel run=${runId}`);
    return json(res, 200, { ok: true, run: result.run });
  }

  const jobMatch = pathname.match(/^\/api\/v1\/batch\/jobs\/([^/]+)(\/run)?$/);
  if (pathname === "/api/v1/batch/jobs/batch-delete" && req.method === "POST") {
    let payload;
    try {
      payload = await readBody(req);
    } catch {
      return json(res, 400, { error: "invalid_json" });
    }
    const jobIds = Array.isArray(payload.jobIds)
      ? payload.jobIds.map(String).filter(Boolean)
      : [];
    if (!jobIds.length) return json(res, 422, { error: "empty_jobIds" });
    const results = [];
    let removed = 0;
    const guardOpts = { confirmBaseImpact: payload.confirmBaseImpact === true, reason: payload.reason };
    for (const jobId of jobIds) {
      const existingJob = batchJobs.getJob(ROOT, jobId);
      if (!existingJob) {
        results.push({ id: jobId, ok: false, code: "not_found" });
        continue;
      }
      const guard = batchJobs.validateJobBatchDeletion(existingJob, guardOpts);
      if (!guard.ok) {
        results.push({ id: jobId, ok: false, code: guard.code, message: guard.message });
        continue;
      }
      for (const run of batchRuns.listRuns(ROOT, { jobId, limit: 200 })) {
        const st = String(/** @type {any} */ (run).status);
        if (st === "running") batchRuns.requestRunCancel(ROOT, String(/** @type {any} */ (run).id));
        else if (["queued", "pending_supervisor", "needs_user"].includes(st)) batchRuns.markRunCancelled(ROOT, String(/** @type {any} */ (run).id), "cancelled by job delete");
      }
      const r = batchJobs.deleteJob(ROOT, jobId, guardOpts);
      if (r.ok) removed++;
      results.push({ id: jobId, ...r });
    }
    return json(res, 200, {
      ok: results.every((r) => r.ok),
      removed,
      results,
    });
  }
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
      const existing = batchJobs.getJob(ROOT, jobId);
      if (!existing) return json(res, 404, { error: "job_not_found", jobId });
      const guard = batchJobs.validateJobDisableConfirmation(existing, payload);
      if (existing.enabled !== false && payload.enabled === false && !guard.ok) {
        return json(res, 409, { error: guard.code, message: guard.message });
      }
      const result = batchJobs.patchJob(
        ROOT,
        jobId,
        (j) => ({ ...j, ...payload, id: jobId }),
        { confirmBaseImpact: payload.confirmBaseImpact === true, confirmSystemMaintenance: payload.confirmSystemMaintenance === true, reason: payload.reason },
      );
      if (result.code === "not_found") return json(res, 404, { error: "job_not_found", jobId });
      if (!result.ok) {
        const code = ["workflow_owned","topic_already_enrolled"].find(code=>result.errors?.some(e=>e.code===code))
          || "validation_failed";
        return json(res, 422, { error: code, details: result.errors });
      }
      return json(res, 200, result.job);
    }

    if (req.method === "DELETE" && !isRun) {
      const existing = batchJobs.getJob(ROOT, jobId);
      if (!existing) return json(res, 404, { error: "job_not_found", jobId });
      const payload = await readBody(req).catch(() => ({}));
      const guard = batchJobs.validateJobDeletion(existing, payload);
      if (!guard.ok) return json(res, 409, { error: guard.code, message: guard.message });
      for (const run of batchRuns.listRuns(ROOT, { jobId, limit: 200 })) {
        const st = String(/** @type {any} */ (run).status);
        if (st === "running") batchRuns.requestRunCancel(ROOT, String(/** @type {any} */ (run).id));
        else if (["queued", "pending_supervisor", "needs_user"].includes(st)) batchRuns.markRunCancelled(ROOT, String(/** @type {any} */ (run).id), "cancelled by job delete");
      }
      const result = batchJobs.deleteJob(ROOT, jobId, payload);
      if (!result.ok) return json(res, 404, { error: "job_not_found", jobId });
      return json(res, 200, { ok: true });
    }

    if (req.method === "POST" && isRun) {
      const job = batchJobs.getJob(ROOT, jobId);
      if (!job) return json(res, 404, { error: "job_not_found", jobId });
      if (/** @type {any} */ (job).enabled === false) {
        return json(res, 409, { error: "job_disabled", jobId });
      }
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
      // Check the complete selection before submitting any item, including
      // older saved jobs and ad hoc multi-topic choices.
      if (rejectOrdinaryOwnedTopics(res,topicIds,job.packId) || await rejectIfOpencodeDown(res)) return;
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

  // 旧版 superagent 兼容读取。新工作流使用 /api/v1/workflows。
  // GET  /api/v1/superagent/templates
  // GET  /api/v1/superagent/missions
  // GET  /api/v1/superagent/missions/:id
  // POST /api/v1/superagent/missions/:id/node/:nodeId/command   { text }
  // POST /api/v1/superagent/missions/:id/node/:nodeId/recover   { action, reason }
  // POST /api/v1/superagent/missions/:id/node/:nodeId/change    { patch, reason }
  // Legacy records remain readable when the module is installed. Starting
  // or mutating a legacy mission still requires the explicit legacy flag.
  if (process.env.SUPERAGENT_ENABLED === "1" || (workflows && req.method === "GET")) {
    const saMatch = pathname.match(/^\/api\/v1\/superagent\/([^/]+)(\/[^?]*)?/);
    if (saMatch) {
      try {
        const sa = await import(pathToFileURL(path.join(ROOT, "agentic-workflow", "lib", "index.js")).href);
        const seg = (saMatch[2] || "").split("/").filter(Boolean);
        if (saMatch[1] === "templates" && req.method === "GET") {
          return json(res, 200, { templates: sa.listTemplates() });
        }
        if (saMatch[1] === "missions" && req.method === "GET" && seg.length === 0) {
          const dir = path.join(sa.stateDir(), "missions");
          const ids = fs.existsSync(dir)
            ? fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, "context.json")))
            : [];
          const missions = ids.map((id) => {
            const j = sa.loadMission(id);
            const ns = Array.isArray(j?.nodes) ? j.nodes : Object.values(j?.nodes || {});
            const done = ns.filter((n) => ["done", "skipped_manual", "skipped_stuck"].includes(n.status)).length;
            return { id, status: j?.status || "unknown", title: j?.plan?.title || id, clockMin: j?.clockMin || 0, tokens: j?.tokens || 0, nodesDone: done, nodesTotal: ns.length };
          });
          missions.sort((a, b) => (a.clockMin || 0) - (b.clockMin || 0));
          return json(res, 200, { missions, canManage: process.env.SUPERAGENT_ENABLED === "1" });
        }
        if (saMatch[1] === "missions" && req.method === "POST" && seg.length === 0) {
          const payload = await readBody(req).catch(() => ({}));
          const requirement = String(payload.requirement || "").trim();
          if (!requirement) return json(res, 422, { error: "requirement required" });
          const tpl = sa.resolveTemplate(String(payload.templateId ?? "rd-5step"), payload.source);
          if (!tpl) return json(res, 404, { error: "template_not_found", message: "未找到唯一模板，请检查标识和来源" });
          const plan = sa.instantiate(tpl, { requirement });
          const client = sa.createConsoleClient(`http://127.0.0.1:${PORT}`);
          const r = await sa.registerMission(plan, { cron: String(payload.cron || "0 21 * * *"), client, autoApprove: false });
          return json(res, r.ok ? 201 : 422, r);
        }
        if (saMatch[1] === "missions" && req.method === "POST" && seg.length === 2 && seg[1] === "tick") {
          const payload = await readBody(req).catch(() => ({}));
          const client = sa.createConsoleClient(`http://127.0.0.1:${PORT}`);
          const r = await sa.tickOne(seg[0], client, { now: payload.now });
          return json(res, r.ok ? 200 : 404, r);
        }
        if (saMatch[1] === "missions" && req.method === "GET" && seg.length === 1) {
          const j = sa.loadMission(seg[0]);
          if (!j) return json(res, 404, { error: "mission_not_found" });
          const m = sa.Mission.restore(j, { mode: "console" });
          return json(res, 200, { state: m.state(), canManage: process.env.SUPERAGENT_ENABLED === "1" });
        }
        if (saMatch[1] === "missions" && req.method === "DELETE" && seg.length === 1) {
          const client = sa.createConsoleClient(`http://127.0.0.1:${PORT}`);
          const j = sa.loadMission(seg[0]);
          const removed = [];
          if (j && j.jobIds) {
            const ids = [j.entryJobId, ...Object.values(j.jobIds)].filter(Boolean);
            for (const jobId of ids) {
              try { await client.patchJob(jobId, { enabled: false }); removed.push(jobId); } catch { /* 忽略禁用失败 */ }
            }
          }
          const dir = path.join(sa.stateDir(), "missions", seg[0]);
          const existed = fs.existsSync(dir);
          if (existed) fs.rmSync(dir, { recursive: true, force: true });
          return json(res, existed ? 200 : 404, { ok: existed, removed });
        }
        if (saMatch[1] === "missions" && req.method === "GET" && seg.length === 4 && seg[1] === "node" && seg[3] === "session") {
          const transcripts = sa.createTranscriptStore(path.join(sa.stateDir(), "missions", seg[0], "sessions"));
          return json(res, 200, { entries: transcripts.tail(seg[2], 50) });
        }
        if (saMatch[1] === "missions" && seg.length === 4 && seg[1] === "node") {
          const [missionId, , nodeId, op] = seg;
          const payload = await readBody(req).catch(() => ({}));
          const j = sa.loadMission(missionId);
          if (!j) return json(res, 404, { error: "mission_not_found" });
          const m = sa.Mission.restore(j, { mode: "console" });
          let out;
          if (req.method === "POST" && op === "command") out = m.nodeCommand(nodeId, String(payload.text || ""), { by: payload.by || "web" });
          else if (req.method === "POST" && op === "recover") out = m.recover(nodeId, String(payload.action || "retry"), { reason: payload.reason, by: payload.by || "web" });
          else if (req.method === "POST" && op === "change") out = m.changeNode(nodeId, payload.patch || {}, { reason: payload.reason, by: payload.by || "web" });
          else if (req.method === "POST" && op === "approve") out = { ok: m.approve(nodeId, String(payload.decision || "通过"), payload.note || "") };
          else if (req.method === "POST" && op === "reject") out = { ok: m.reject(nodeId, payload.reason || "驳回") };
          else return json(res, 404, { error: "unknown_op" });
          if (!out.ok) return json(res, 422, out);
          sa.saveMission(m.toJSON());
          return json(res, 200, { ok: true, result: out, state: m.state() });
        }
        if (saMatch[1] === "butler" && seg.length === 1 && seg[0] === "ask" && req.method === "POST") {
          const payload = await readBody(req).catch(() => ({}));
          let missionState = null;
          if (payload.missionId) {
            const j = sa.loadMission(String(payload.missionId));
            if (j) missionState = sa.Mission.restore(j, { mode: "console" }).state();
          }
          const client = sa.createConsoleClient(`http://127.0.0.1:${PORT}`);
          const r = await sa.butlerAsk(client, String(payload.question || ""), { missionState });
          return json(res, 200, r);
        }
        return json(res, 404, { error: "not_found" });
      } catch (e) {
        return json(res, 500, { error: "superagent_error", message: String(e?.message || e) });
      }
    }
  }

  // bh-web 静态托管（build 后）
  if (req.method === "GET" && fs.existsSync(WEB_DIST)) {
    const rel = pathname === "/" ? "/index.html" : pathname;
    if (rel.endsWith(".gz") && COMPRESSIBLE_STATIC.test(rel.slice(0, -3))) {
      return json(res, 404, { error: "not_found" });
    }
    const filePath = path.join(WEB_DIST, rel.replace(/^\//, ""));
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return serveStaticFile(req, res, filePath, rel);
    }
    const indexHtml = path.join(WEB_DIST, "index.html");
    if (fs.existsSync(indexHtml) && !pathname.startsWith("/api/")) {
      return serveStaticFile(req, res, indexHtml, "/index.html");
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
try{
  const {recoverPublications}=await import('../bh-batch-runner/acceptance-command.mjs')
  recoverPublications(ROOT)
}catch(e){console.warn('待发通知恢复失败',e.message)}

// Optional module. Keep ordinary BH functions available during partial upgrades.
let workflows = null;
const workflowDisabled = process.env.SUPERAGENT_ENABLED === "0" || !fs.existsSync(path.join(ROOT, "agentic-workflow/workflow/index.mjs"));
if (!workflowDisabled) {
  try {
    const { mountWorkflows } = await import("./workflows/http.mjs");
    workflows = mountWorkflows(ROOT, { log: consoleLog });
  } catch (err) {
    consoleLog("error", "workflow", String(err?.stack || err));
  }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(e);
    json(res, 500, { error: "internal", message: String(e?.message || e) });
  });
});

server.listen(PORT, async () => {
  try {
    fs.writeFileSync(path.join(ROOT, "control/batch/console-api.pid"), String(process.pid));
  } catch {
    /* 写失败不影响启动 */
  }
  // 启动时按当前本机环境配置同步 system-nudge：配置过才写门禁块，未配置则清理旧门禁块。
  try {
    const envLib = await import(pathToFileURL(path.join(LIB, "bh-local-env-lib.js")).href);
    const envConfig = envLib.loadLocalEnvConfig(ROOT);
    const envSnapshot = await envLib.probeLocalEnv(ROOT, envConfig);
    envLib.applyEnvNudgeToSystemNudge(ROOT, envLib.buildEnvGate(envSnapshot, "agent"));
  } catch {
    /* 环境门禁同步失败不影响启动 */
  }
  const { isBatchStubMode } = await import(
    pathToFileURL(path.join(LIB, "bh-batch-runner-config-lib.js")).href
  );
  const stub = isBatchStubMode();
  consoleLog("info", "system", `server listening on http://127.0.0.1:${PORT}`);
  startPersonalRuntime(ROOT, { log: (message) => consoleLog("warn", "personal", message) });
  consoleLog("info", "runner", `batch runner: ${stub ? "STUB (模拟，不连 OpenCode)" : "LIVE (实连 OpenCode HTTP)"}`);
  if (stub) {
    console.log("  模拟请设 BH_BATCH_STUB=1 后重启；默认不设即实连（也可运行 tools/bh-console-api/start-live.bat）");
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
  console.log(`  files    GET /api/v1/pack/topics/:taskId/files · content GET/PUT · open-folder POST`);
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
