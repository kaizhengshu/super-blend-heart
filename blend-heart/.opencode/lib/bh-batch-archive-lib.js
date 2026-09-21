import fs from "node:fs";
import path from "node:path";
import { listAllRunsFull, readRunsIndex, writeRunsIndex } from "./bh-batch-runs-lib.js";
import { retainDedupeReceipts } from "./bh-notification-pool-lib.js";

export const ARCHIVE_REL = "../archives/batch";
export const MESSAGE_ARCHIVE_REL = "../archives/messages";
function archiveRoot(root) { return path.resolve(root, ARCHIVE_REL); }
function messageArchiveRoot(root) { return path.resolve(root, MESSAGE_ARCHIVE_REL); }
function category(job) { return String(job?.type || "").startsWith("system-") || job?.scope === "base" ? "system-maintenance" : "engineering"; }

export function archiveRuns(root, jobs = new Map(), keep = 100) {
  const runs = listAllRunsFull(root).filter((r) => !["running", "queued"].includes(String(r.status)));
  const groups = new Map();
  for (const r of runs) { const key = category(jobs.get(String(r.jobId))); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r); }
  const archived = [];
  for (const [key, rows] of groups) {
    rows.sort((a,b) => String(b.finishedAt || b.startedAt || b.createdAt || "").localeCompare(String(a.finishedAt || a.startedAt || a.createdAt || "")));
    for (const run of rows.slice(keep)) {
      const id = String(run.id); const sourceJson = path.join(root, "control/batch/runs", `${id}.json`); const sourceDir = path.join(root, "control/batch/runs", id);
      const stamp = new Date(run.finishedAt || run.startedAt || Date.now()); const dest = path.join(archiveRoot(root), key, String(stamp.getFullYear()), String(stamp.getMonth()+1).padStart(2,"0"), id);
      fs.mkdirSync(dest, { recursive: true }); if (fs.existsSync(sourceJson)) fs.copyFileSync(sourceJson, path.join(dest, "run.json")); if (fs.existsSync(sourceDir)) fs.cpSync(sourceDir, dest, { recursive: true, force: true });
      try { if (fs.existsSync(sourceJson)) fs.rmSync(sourceJson); if (fs.existsSync(sourceDir)) fs.rmSync(sourceDir, { recursive:true, force:true }); } catch { continue; }
      archived.push({ id, category:key, path:path.relative(root, dest), archivedAt:new Date().toISOString() });
    }
  }
  if (archived.length) { const ids = new Set(archived.map((x) => x.id)); const index = readRunsIndex(root); index.runs = (index.runs || []).filter((r) => !ids.has(String(r.id))); writeRunsIndex(root, index); }
  return { ok:true, archived, kept:keep };
}

export function listArchives(root) {
  const base = archiveRoot(root); const out = [];
  if (!fs.existsSync(base)) return out;
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (!entry.isDirectory()) continue;
      const runFile = path.join(p, "run.json");
      if (fs.existsSync(runFile)) { try { out.push({ ...JSON.parse(fs.readFileSync(runFile, "utf8")), archivePath: path.relative(root, p) }); } catch {} }
      else walk(p);
    }
  }
  walk(base); return out;
}

/**
 * 将已读且不再等待用户决策的消息及其完整内容移入归档区。
 * 未读消息、待用户接受/拒绝的可执行消息、欢迎种子消息始终保留在消息池。
 */
export function archiveReadMessages(root) {
  const file = path.join(root, "control/notifications/messages.json");
  if (!fs.existsSync(file)) return { ok: true, archived: [], kept: 0 };
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { ok: false, archived: [], kept: 0 }; }
  const rows = Array.isArray(doc.messages) ? doc.messages : [];
  const candidates = rows.filter((m) => {
    const executionState = m.metadata?.execution?.state || "pending";
    return m && m.readAt && m.seedId !== "welcome-ronghe" && !(m.metadata?.prompt && executionState === "pending");
  });
  const archived = [];
  for (const message of candidates) {
    const id = String(message.id || "").trim();
    if (!id) continue;
    const stamp = new Date(message.readAt || message.createdAt || Date.now());
    const dest = path.join(messageArchiveRoot(root), String(stamp.getFullYear()), String(stamp.getMonth() + 1).padStart(2, "0"), id);
    fs.mkdirSync(dest, { recursive: true });
    fs.writeFileSync(path.join(dest, "message.json"), JSON.stringify(message, null, 2) + "\n", "utf8");
    archived.push({ id, path: path.relative(root, dest), archivedAt: new Date().toISOString() });
  }
  if (archived.length) {
    const ids = new Set(archived.map((x) => x.id));
    retainDedupeReceipts(doc);
    doc.messages = rows.filter((m) => !ids.has(String(m.id)));
    fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n", "utf8");
  }
  return { ok: true, archived, kept: doc.messages.length };
}

export function listMessageArchives(root) {
  const base = messageArchiveRoot(root); const out = [];
  if (!fs.existsSync(base)) return out;
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name); if (!entry.isDirectory()) continue;
      const f = path.join(p, "message.json");
      if (fs.existsSync(f)) { try { out.push({ ...JSON.parse(fs.readFileSync(f, "utf8")), archivePath: path.relative(root, p) }); } catch {} }
      else walk(p);
    }
  }
  walk(base); return out;
}

export const EVENT_ARCHIVE_REL = "../archives/observability";
function eventArchiveRoot(root) { return path.resolve(root, EVENT_ARCHIVE_REL); }

/**
 * 把超过保留窗口的观测事件（control/observability/events.jsonl）按月归档到
 * ../archives/observability/YYYY/MM/events.jsonl，活动文件只保留最近 keepDays 天。
 * 无 ts / 时间无法解析的行留在活动文件，避免误归档。
 * @param {string} root
 * @param {number} [keepDays]
 */
export function archiveEvents(root, keepDays = 30) {
  const file = path.join(root, "control/observability/events.jsonl");
  if (!fs.existsSync(file)) return { ok: true, archived: 0, kept: 0 };
  const cutoff = Date.now() - Math.max(1, Number(keepDays) || 30) * 24 * 60 * 60 * 1000;
  const kept = [];
  const groups = new Map();
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line) continue;
    let e;
    try { e = JSON.parse(line); } catch { kept.push(line); continue; }
    const ts = typeof e?.ts === "string" ? e.ts : "";
    const at = Date.parse(ts);
    if (!ts || Number.isNaN(at) || at >= cutoff) { kept.push(line); continue; }
    const key = ts.slice(0, 7).replace("-", "/");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  let archived = 0;
  for (const [key, rows] of groups) {
    const dest = path.join(eventArchiveRoot(root), key, "events.jsonl");
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const existing = fs.existsSync(dest) ? fs.readFileSync(dest, "utf8") : "";
    const prefix = existing && !existing.endsWith("\n") ? existing + "\n" : existing;
    fs.writeFileSync(dest, prefix + rows.join("\n") + "\n", "utf8");
    archived += rows.length;
  }
  fs.writeFileSync(file, kept.length ? kept.join("\n") + "\n" : "", "utf8");
  return { ok: true, archived, kept: kept.length };
}
