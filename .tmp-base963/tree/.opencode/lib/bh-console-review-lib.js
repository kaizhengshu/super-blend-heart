/**
 * 审查工作台 — review-notes · CR 相关跑次
 */
import fs from "node:fs";
import path from "node:path";
import { findTopicDirectory, listTopicsNewestFirst } from "./bh-topic-contract-lib.js";
import { listAllRunsFull } from "./bh-batch-runs-lib.js";
import { listJobs } from "./bh-batch-jobs-lib.js";
import { listPlatformTemplates } from "./bh-batch-templates-lib.js";

const REVIEW_NOTE_FILES = ["review-notes.md", "review.md", "code-review.md"];

/**
 * @param {string} dir
 */
function findReviewNote(dir) {
  for (const name of REVIEW_NOTE_FILES) {
    const abs = path.join(dir, name);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return { rel: name, abs, mtime_ms: fs.statSync(abs).mtimeMs };
    }
  }
  return null;
}

/**
 * @param {string} blendHeartRoot
 */
export function buildReviewIndex(blendHeartRoot) {
  const topics = listTopicsNewestFirst(blendHeartRoot, { limit: 200, includeChat: true });
  /** @type {any[]} */
  const withNotes = [];
  for (const t of topics) {
    const note = findReviewNote(t.dir);
    if (!note) continue;
    withNotes.push({
      taskId: t.task_id || path.basename(t.dir),
      topic: t.topic || t.task_id,
      packId: t.pack_id,
      dir: t.rel,
      noteFile: note.rel,
      noteMtime: new Date(note.mtime_ms).toISOString(),
    });
  }

  const jobs = listJobs(blendHeartRoot);
  const crJobIds = new Set(
    jobs
      .filter((j) => /cr|review|审查/i.test(String(j.name || j.id)))
      .map((j) => String(j.id)),
  );

  const runs = listAllRunsFull(blendHeartRoot)
    .filter((r) => {
      const jobId = String(r.jobId || "");
      if (crJobIds.has(jobId)) return true;
      if (/cr|review|审查/i.test(jobId)) return true;
      return false;
    })
    .sort((a, b) =>
      String(b.finishedAt || b.startedAt || b.id).localeCompare(
        String(a.finishedAt || a.startedAt || a.id),
      ),
    )
    .slice(0, 20)
    .map((r) => ({
      id: r.id,
      jobId: r.jobId,
      topicId: r.topicId ?? null,
      status: r.status,
      startedAt: r.startedAt ?? null,
      finishedAt: r.finishedAt ?? null,
    }));

  return {
    stats: {
      topicsWithNotes: withNotes.length,
      recentCrRuns: runs.length,
    },
    topicsWithNotes: withNotes,
    recentCrRuns: runs,
    crTemplateIds: listPlatformTemplates(blendHeartRoot)
      .filter((t) => /cr|review|审查/i.test(String(t.name || t.id)))
      .map((t) => t.id),
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} taskId
 */
export function readReviewNotes(blendHeartRoot, taskId) {
  const found = findTopicDirectory(blendHeartRoot, taskId);
  if (!found) return { ok: false, code: "topic_not_found", taskId };
  const note = findReviewNote(found.dir);
  if (!note) return { ok: false, code: "review_notes_not_found", taskId };
  const content = fs.readFileSync(note.abs, "utf8");
  return {
    ok: true,
    taskId,
    path: note.rel,
    content,
    bytes: Buffer.byteLength(content, "utf8"),
  };
}
