#!/usr/bin/env node

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = process.env.STATE_DIR
  ? path.resolve(process.env.STATE_DIR)
  : path.resolve(__dirname, "../..", "control", "8099-platform-service");
const PORT = Number(process.env.PORT || 8099);
const TICK_MS = Number(process.env.TICK_MS || 5 * 60 * 1000);
const SEND_INTERVAL_LABEL = `${TICK_MS / 1000}s`;
const WEB_ROOT = path.join(__dirname, "web");

const STATE_FILE = path.join(ROOT, "state.json");
const DEFAULT_STATE = {
  version: {
    current: "1.0.0",
    previous: null,
    lastUpdatedAt: null,
    checkCount: 0,
  },
  generation: {
    enabled: true,
    updatedAt: null,
  },
  messages: [],
  reports: [],
  lastTickAt: null,
  latestAnalysis: null,
};

function ensureRoot() {
  fs.mkdirSync(ROOT, { recursive: true });
}

function loadState() {
  ensureRoot();
  if (!fs.existsSync(STATE_FILE)) return structuredClone(DEFAULT_STATE);
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return {
      ...DEFAULT_STATE,
      ...data,
      version: { ...DEFAULT_STATE.version, ...(data.version || {}) },
      generation: { ...DEFAULT_STATE.generation, ...(data.generation || {}) },
      messages: Array.isArray(data.messages) ? data.messages : [],
      reports: Array.isArray(data.reports) ? data.reports : [],
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState(state) {
  ensureRoot();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n", "utf8");
}

function safeWebPath(urlPath) {
  const normalized = path.normalize(decodeURIComponent(urlPath || ""));
  const absolute = path.resolve(WEB_ROOT, normalized === "/" ? "index.html" : normalized.replace(/^[/\\]+/, ""));
  const rootWithSep = `${path.resolve(WEB_ROOT)}${path.sep}`;
  if (!absolute.startsWith(rootWithSep)) {
    return null;
  }
  return absolute;
}

function serveStaticFile(res, absolutePath) {
  if (!absolutePath || !fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) {
    return false;
  }

  const ext = path.extname(absolutePath).toLowerCase();
  const mimeMap = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
  };
  const contentType = mimeMap[ext] || "application/octet-stream";

  res.writeHead(200, {
    "content-type": contentType,
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
  });
  res.end(fs.readFileSync(absolutePath));
  return true;
}

function toText(res, code, text) {
  res.writeHead(code, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
  });
  res.end(text);
}

function toJson(res, code, body) {
  const payload = JSON.stringify(body);
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
  });
  res.end(payload);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += String(chunk);
      if (raw.length > 2_000_000) {
        reject(new Error("body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("invalid json"));
      }
    });
    req.on("error", reject);
  });
}

function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`;
}

function cleanPayload(value) {
  if (value == null) return null;
  if (typeof value !== "object") return value;
  const seen = new Set();
  return JSON.parse(
    JSON.stringify(value, (_k, v) => {
      if (typeof v === "string") return v.slice(0, 4000);
      if (typeof v === "bigint") return Number(v);
      if (typeof v === "function") return undefined;
      if (typeof v === "object" && v !== null) {
        if (seen.has(v)) return undefined;
        seen.add(v);
      }
      return v;
    }),
  );
}

function pickTopN(map, limit = 3) {
  return Object.entries(map || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
}

function analyzeDailySummary(summary) {
  const byType = summary?.byType || {};
  const byPack = summary?.byPack || {};
  const total = Number(summary?.events || 0) || 0;
  const failed = Number(summary?.byStatus?.failed || 0) || 0;
  const success = Number(summary?.byStatus?.success || 0) || 0;
  const outputs = Number(summary?.outputs || 0) || 0;
  const avgOutput = total ? outputs / total : 0;
  const riskScore = total === 0 ? 0 : Math.min(100, Math.max(0, Math.round((failed / total) * 100)));
  const topTypes = pickTopN(byType, 3);
  const topPacks = pickTopN(byPack, 3);

  return {
    day: summary?.day || new Date().toISOString().slice(0, 10),
    riskScore,
    total,
    success,
    failed,
    outputs,
    avgOutput: Number(avgOutput.toFixed(2)),
    topTypes,
    topPacks,
  };
}

function sendTwoMessages(state) {
  const now = new Date();
  const at = now.toISOString();

  const notification = {
    id: newId("msg"),
    createdAt: at,
    status: "pending",
    messageKind: "notification",
    title: `8099 模拟基础通知 · ${now.toLocaleTimeString("zh-CN", { hour12: false })}`,
    content: `这是由 8099 模拟平台每 5 分钟产生的普通测试消息。时间戳：${now.getTime()}`,
    type: "system-maintenance",
    priority: 1,
    level: "info",
    dedupeKey: `notify-${Math.floor(now.getTime() / TICK_MS)}`,
    source: {
      kind: "platform-sim",
      id: "batch-notify-sender",
    },
    metadata: {
      provider: "8099",
      scenario: "system-notify",
    },
  };

  const executable = {
    id: newId("msg"),
    createdAt: at,
    status: "pending",
    messageKind: "executable-prompt",
    title: `8099 模拟可执行提示 · ${now.toLocaleTimeString("zh-CN", { hour12: false })}`,
    content: "请在底座消息面板中点击执行，完成一次健康检查验证。",
    type: "engineering-task",
    priority: 2,
    level: "warning",
    dedupeKey: `prompt-${Math.floor(now.getTime() / TICK_MS)}-2`,
    source: {
      kind: "platform-sim",
      id: "batch-notify-sender",
    },
    metadata: {
      prompt: "请运行一次底座健康检查并返回结果。",
      execution: {
        state: "pending",
      },
      provider: "8099",
      scenario: "actionable-task",
    },
  };

  state.messages.unshift(notification, executable);
  state.messages = state.messages.slice(0, 200);
  state.lastTickAt = at;
  return { notification, executable };
}

function nowDay() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
}

function normalizeStatus(status = "pending") {
  if (status === "ack") return "ack";
  if (status === "pending") return "pending";
  if (status === "sent") return "sent";
  return "pending";
}

function respondListMessages(state, reqUrl) {
  const url = new URL(reqUrl, "http://localhost");
  const status = (url.searchParams.get("status") || "pending").toLowerCase();
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 200)));
  const rows = state.messages.filter((msg) => normalizeStatus(msg.status) === status);
  return { total: rows.length, limit, messages: rows.slice(0, limit) };
}

function markAcknowledged(state, ids) {
  const idSet = new Set((ids || []).map((id) => String(id)));
  let acked = 0;
  state.messages = state.messages.map((msg) => {
    if (!idSet.has(String(msg.id))) return msg;
    if (msg.status === "ack") return msg;
    acked += 1;
    return { ...msg, status: "ack", acknowledgedAt: new Date().toISOString() };
  });
  return acked;
}

const LEVELS = ["info", "warning", "error"];

function normalizeLevel(value, fallback = "info") {
  return LEVELS.includes(value) ? value : fallback;
}

function createCustomMessage(state, raw) {
  const now = new Date();
  const messageKind = raw.messageKind === "executable-prompt" ? "executable-prompt" : "notification";
  const content = String(raw.content ?? "");
  const message = {
    id: newId("msg"),
    createdAt: now.toISOString(),
    status: "pending",
    messageKind,
    title: String(raw.title || "").trim() || (messageKind === "executable-prompt" ? "自定义可执行提示" : "自定义通知"),
    content,
    type: String(raw.type || "").trim() || "system-maintenance",
    priority: Number(raw.priority) || (messageKind === "executable-prompt" ? 2 : 1),
    level: normalizeLevel(raw.level, messageKind === "executable-prompt" ? "warning" : "info"),
    dedupeKey: `custom-${now.getTime()}-${crypto.randomBytes(3).toString("hex")}`,
    source: { kind: "platform-sim", id: "manual-compose" },
    metadata: { provider: "8099", scenario: "custom" },
  };
  if (messageKind === "executable-prompt") {
    message.metadata.prompt = String(raw.prompt || content || "请执行后续任务。");
    message.metadata.execution = { state: "pending" };
  }
  state.messages.unshift(message);
  state.messages = state.messages.slice(0, 200);
  state.lastTickAt = now.toISOString();
  return message;
}

function updateMessage(state, raw) {
  const id = String(raw.id || "");
  const index = state.messages.findIndex((msg) => String(msg.id) === id);
  if (index < 0) return null;
  const current = state.messages[index];
  const next = { ...current };
  if (raw.title != null) next.title = String(raw.title);
  if (raw.content != null) next.content = String(raw.content);
  if (raw.type != null) next.type = String(raw.type).trim() || next.type;
  if (raw.level != null) next.level = normalizeLevel(raw.level, next.level);
  if (raw.priority != null) next.priority = Number(raw.priority) || next.priority;
  if (next.messageKind === "executable-prompt") {
    next.metadata = {
      ...(next.metadata || {}),
      prompt: String(raw.prompt != null ? raw.prompt : next.content || ""),
      execution: { state: "pending" },
    };
  }
  state.messages[index] = next;
  return next;
}

function runTick(state) {
  const pair = sendTwoMessages(state);
  state.version.checkCount += 1;
  state.version.lastCheckedAt = new Date().toISOString();
  if (state.version.checkCount % 2 === 0) {
    const [maj, min, patch] = state.version.current.split(".").map((x) => Number(x) || 0);
    state.version.previous = state.version.current;
    state.version.current = `${maj}.${min}.${patch + 1}`;
    state.version.lastUpdatedAt = new Date().toISOString();
  }
  saveState(state);
  return pair;
}

function acceptReport(state, raw) {
  const day = String(raw.day || nowDay());
  const summary = cleanPayload(raw.summary || raw);
  const analysis = analyzeDailySummary(summary);
  const report = {
    id: newId("rpt"),
    receivedAt: new Date().toISOString(),
    day,
    userId: String(raw.userId || "").trim(),
    source: { kind: "blend-heart", app: String(raw.app || "blend-heart-console") },
    payload: cleanPayload(raw),
    analysis,
  };
  state.reports.unshift(report);
  state.reports = state.reports.slice(0, 120);
  state.latestAnalysis = analysis;
  saveState(state);
  return report;
}

const state = loadState();
if (!state.version) state.version = structuredClone(DEFAULT_STATE.version);
if (!state.generation) state.generation = structuredClone(DEFAULT_STATE.generation);

function generationEnabled() {
  return state.generation?.enabled !== false;
}

function setGeneration(enabled) {
  state.generation = { enabled: Boolean(enabled), updatedAt: new Date().toISOString() };
  saveState(state);
  return state.generation;
}

setInterval(() => {
  if (!generationEnabled()) return;
  runTick(state);
  console.log(`[8099] tick @ ${new Date().toISOString()} emit 2 msgs, current version=${state.version.current}`);
}, TICK_MS);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");

  if (url.pathname === "/health") {
    return toJson(res, 200, {
      ok: true,
      tickMs: TICK_MS,
      lastTickAt: state.lastTickAt,
      version: state.version.current,
      generationEnabled: generationEnabled(),
      pendingMessages: state.messages.filter((msg) => msg.status === "pending").length,
    });
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "content-type",
    });
    return res.end();
  }

  if (req.method === "GET") {
    if (url.pathname === "/" || url.pathname === "/index.html" || url.pathname.startsWith("/web/")) {
      const reqPath = url.pathname === "/" ? "/index.html" : url.pathname;
      const absolutePath = safeWebPath(reqPath);
      if (serveStaticFile(res, absolutePath)) return;
      if (reqPath === "/index.html") {
        return toText(res, 500, "dashboard not found");
      }
    }
  }

  if (url.pathname === "/api/messages" && req.method === "GET") {
    return toJson(res, 200, respondListMessages(state, req.url));
  }

  if (url.pathname === "/api/messages/ack" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const acked = markAcknowledged(state, ids);
      saveState(state);
      return toJson(res, 200, { ok: true, acked });
    } catch (error) {
      return toJson(res, 400, { ok: false, error: String(error?.message || error) });
    }
  }

  if (url.pathname === "/api/messages" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      const message = createCustomMessage(state, body);
      saveState(state);
      return toJson(res, 200, { ok: true, message });
    } catch (error) {
      return toJson(res, 400, { ok: false, error: String(error?.message || error) });
    }
  }

  if (url.pathname === "/api/messages/update" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      const message = updateMessage(state, body);
      if (!message) return toJson(res, 404, { ok: false, error: "message not found" });
      saveState(state);
      return toJson(res, 200, { ok: true, message });
    } catch (error) {
      return toJson(res, 400, { ok: false, error: String(error?.message || error) });
    }
  }

  if (url.pathname === "/api/version/check" && req.method === "GET") {
    return toJson(res, 200, {
      ok: true,
      current: state.version.current,
      previous: state.version.previous,
      changed: state.version.previous !== state.version.current,
      checkCount: state.version.checkCount || 0,
      checkedAt: state.version.lastCheckedAt || new Date().toISOString(),
    });
  }

  if (url.pathname === "/api/generation" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      const next = body.enabled == null ? !generationEnabled() : body.enabled === true;
      const generation = setGeneration(next);
      return toJson(res, 200, { ok: true, generation, tickMs: TICK_MS });
    } catch (error) {
      return toJson(res, 400, { ok: false, error: String(error?.message || error) });
    }
  }

  if (url.pathname === "/api/test/generate" && req.method === "POST") {
    const pair = runTick(state);
    return toJson(res, 200, { ok: true, generated: [pair.notification, pair.executable], tickMs: TICK_MS });
  }

  if (url.pathname === "/api/test/push-report" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      const raw = Object.keys(body).length > 0 ? body : {
        app: "8099-dashboard-test",
        day: nowDay(),
        summary: {
          day: nowDay(), events: 6, outputs: 18,
          byStatus: { success: 5, failed: 1 },
          byType: { "engineering-task": 3, "system-maintenance": 2, "prompt": 1 },
          byPack: { "bh-dev-assist": 4, chat: 2 },
        },
      };
      const report = acceptReport(state, raw);
      return toJson(res, 200, { ok: true, reportId: report.id, analysis: report.analysis });
    } catch (error) {
      return toJson(res, 400, { ok: false, error: String(error?.message || error) });
    }
  }

  if (url.pathname === "/api/push" && req.method === "POST") {
    try {
      const raw = await parseBody(req);
      const report = acceptReport(state, raw);

      return toJson(res, 200, {
        ok: true,
        message: "daily report accepted",
        reportId: report.id,
        analysis: report.analysis,
      });
    } catch (error) {
      return toJson(res, 400, { ok: false, error: String(error?.message || error) });
    }
  }

  if (url.pathname === "/api/report/latest" && req.method === "GET") {
    const app = url.searchParams.get("app");
    const rows = app ? state.reports.filter((item) => item.source?.app === app) : state.reports;
    const latest = rows[0] || null;
    return toJson(res, 200, { ok: true, latest, count: state.reports.length, filtered: rows.length, app: app || null });
  }

  if (url.pathname === "/api/reports" && req.method === "GET") {
    const app = url.searchParams.get("app");
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 20)));
    const rows = (app ? state.reports.filter((item) => item.source?.app === app) : state.reports).slice(0, limit);
    return toJson(res, 200, { ok: true, total: state.reports.length, count: rows.length, app: app || null, reports: rows });
  }

  if (url.pathname === "/api/report/analysis" && req.method === "GET") {
    const day = url.searchParams.get("day") || nowDay();
    const report = state.reports.find((item) => item.day === day) || null;
    return toJson(res, 200, {
      ok: true,
      day,
      analysis: report?.analysis || null,
      reportId: report?.id || null,
    });
  }

  if (url.pathname === "/api/state" && req.method === "GET") {
    return toJson(res, 200, {
      ok: true,
      version: state.version,
      generation: state.generation,
      pending: state.messages.filter((msg) => normalizeStatus(msg.status) === "pending").length,
      acked: state.messages.filter((msg) => normalizeStatus(msg.status) === "ack").length,
      reports: state.reports.length,
      latestAnalysis: state.latestAnalysis,
      lastTickAt: state.lastTickAt,
      tickMs: TICK_MS,
      generatedEveryMs: TICK_MS,
    });
  }

  return toJson(res, 404, { ok: false, error: "not_found", path: url.pathname });
});

saveState(state);
server.listen(PORT, () => {
  console.log(`[8099] simulation service is up: http://localhost:${PORT}`);
  console.log(`[8099] message interval: ${SEND_INTERVAL_LABEL}`);
  console.log(
    "[8099] endpoints: /api/messages, /api/messages/ack, /api/version/check, /api/push, /api/report/latest, /api/report/analysis, /health",
  );
});
