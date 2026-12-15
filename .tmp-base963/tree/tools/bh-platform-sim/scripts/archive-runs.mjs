#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { archiveRuns, archiveReadMessages } from "../../../.opencode/lib/bh-batch-archive-lib.js";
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
  const jobMap = buildJobMap();
  const result = archiveRuns(root, jobMap, keep);
  const msgResult = archiveReadMessages(root);

  const summary = {
    ok: result.ok && msgResult.ok,
    archivedRuns: result.archived || [],
    archivedMessages: msgResult.archived || [],
    kept: result.kept,
    keptMessages: msgResult.kept,
    keepPerCategory: keep,
  };

  safeWrite(path.join(root, "control/batch/platform-archive-last.json"), summary);
  console.log(JSON.stringify(summary, null, 2));
}

main();
