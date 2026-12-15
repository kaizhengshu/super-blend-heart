/**
 * control/batch/trigger-queue/ — 立即跑入队 SSOT
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const TRIGGER_QUEUE_REL = "control/batch/trigger-queue";

/**
 * @param {string} blendHeartRoot
 */
export function triggerQueueDir(blendHeartRoot) {
  return path.join(blendHeartRoot, TRIGGER_QUEUE_REL);
}

/**
 * @param {string} blendHeartRoot
 * @param {{ jobId?: string, topicIds?: string[], trigger?: string, enqueuedAt?: string, jobSnapshot?: Record<string, unknown>, templateId?: string }} payload
 */
export function enqueueTrigger(blendHeartRoot, payload) {
  const jobId = String(payload.jobId || payload.jobSnapshot?.id || "catalog").trim();
  if (!jobId) throw new Error("jobId required");
  const dir = triggerQueueDir(blendHeartRoot);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = Date.now();
  const file = `${jobId}-${stamp}-${crypto.randomBytes(2).toString("hex")}.json`;
  const abs = path.join(dir, file);
  const body = {
    jobId: payload.jobId || null,
    jobSnapshot: payload.jobSnapshot || null,
    templateId: payload.templateId || null,
    topicIds: Array.isArray(payload.topicIds) ? payload.topicIds.map(String) : [],
    trigger: payload.trigger || "manual",
    enqueuedAt: payload.enqueuedAt || new Date().toISOString(),
  };
  fs.writeFileSync(abs, JSON.stringify(body, null, 2) + "\n", "utf8");
  return { file, path: abs, ...body };
}

/**
 * @param {string} blendHeartRoot
 */
export function listTriggers(blendHeartRoot) {
  const dir = triggerQueueDir(blendHeartRoot);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file) => {
      const abs = path.join(dir, file);
      try {
        const data = JSON.parse(fs.readFileSync(abs, "utf8"));
        return { file, ...data };
      } catch {
        return { file, jobId: null, topicIds: [], trigger: "manual" };
      }
    });
}

/**
 * @param {string} blendHeartRoot
 * @param {string} file
 */
export function readTrigger(blendHeartRoot, file) {
  const abs = path.join(triggerQueueDir(blendHeartRoot), file);
  if (!fs.existsSync(abs)) return null;
  try {
    return { file, ...JSON.parse(fs.readFileSync(abs, "utf8")) };
  } catch {
    return null;
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {string} file
 */
export function consumeTrigger(blendHeartRoot, file) {
  const item = readTrigger(blendHeartRoot, file);
  const abs = path.join(triggerQueueDir(blendHeartRoot), file);
  if (fs.existsSync(abs)) fs.unlinkSync(abs);
  return item;
}
