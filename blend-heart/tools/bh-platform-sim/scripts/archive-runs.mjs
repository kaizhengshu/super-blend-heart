#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { archiveRuns, archiveReadMessages, archiveEvents } from "../../../.opencode/lib/bh-batch-archive-lib.js";
import { listJobs } from "../../../.opencode/lib/bh-batch-jobs-lib.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "../../..");

function buildJobMap() {
  const all = listJobs(root);
  const map = new Map();
  for (const job of all) {
    if (job?.id) map.set(String(job.id), job);
  }
  return map;
}

function safeWrite(file, payload) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

function main() {
  const keep = Number(process.env.KEEP_LAST || 100);
  const keepEventDays = Number(process.env.KEEP_EVENT_DAYS || 30);
  const jobMap = buildJobMap();
  const result = archiveRuns(root, jobMap, keep);
  const msgResult = archiveReadMessages(root);
  const eventResult = archiveEvents(root, keepEventDays);

  const summary = {
    ok: result.ok && msgResult.ok && eventResult.ok,
    archivedRuns: result.archived || [],
    archivedMessages: msgResult.archived || [],
    archivedEvents: eventResult.archived,
    kept: result.kept,
    keptMessages: msgResult.kept,
    keptEvents: eventResult.kept,
    keepPerCategory: keep,
    keepEventDays,
  };

  summary.summary = summary.ok
    ? `归档成功：执行历史 ${summary.archivedRuns.length} 条、已读消息 ${summary.archivedMessages.length} 条、观测事件 ${summary.archivedEvents} 条。每类保留 ${keep} 条执行历史，观测事件保留 ${keepEventDays} 天。`
    : "归档未全部完成，请查看执行结果。";
  if (!summary.ok) process.exitCode = 1;
  safeWrite(path.join(root, "control/batch/platform-archive-last.json"), summary);
  console.log(JSON.stringify(summary, null, 2));
}

main();
