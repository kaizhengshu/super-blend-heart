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
        return { ...data, file };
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
    return { ...JSON.parse(fs.readFileSync(abs, "utf8")), file };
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

// This is deliberately separate from the mutable run record. A dispatch
// survives an unreadable run file as a known, unreconciled operation.
const TRIGGER_DISPATCH_REL = "control/batch/trigger-dispatch";
export const QUEUE_ITEM_PREFIX = "queue-item:";
const validTriggerId = /^queue-item:[a-f0-9]{64}$/;
const validRunId = /^run-\d{8}-\d{6}-[a-f0-9]{6}$/;

function markerPath(blendHeartRoot, triggerId) {
  if (!validTriggerId.test(triggerId)) throw new Error("invalid trigger dispatch ID");
  return path.join(blendHeartRoot, TRIGGER_DISPATCH_REL, triggerId.slice(QUEUE_ITEM_PREFIX.length) + ".json");
}

export function readTriggerDispatch(blendHeartRoot, triggerId) {
  const abs = markerPath(blendHeartRoot, triggerId);
  let raw;
  try {
    raw = fs.readFileSync(abs, "utf8");
  } catch (error) {
    return { state: error.code === "ENOENT" ? "absent" : "unreadable" };
  }
  try {
    const marker = JSON.parse(raw);
    if (marker?.version !== 1 || marker.triggerId !== triggerId || typeof marker.runId !== "string" || !validRunId.test(marker.runId) ||
        typeof marker.jobId !== "string" || !marker.jobId ||
        (marker.topicId !== null && typeof marker.topicId !== "string")) {
      return { state: "unreadable" };
    }
    return { state: "stored", marker };
  } catch {
    return { state: "unreadable" };
  }
}

// Caller holds the local scheduler owner claim. Publish a complete file on
// the same filesystem, and never replace a previously observed binding.
export function writeTriggerDispatch(blendHeartRoot, { triggerId, id: runId, jobId, topicId }) {
  const abs = markerPath(blendHeartRoot, triggerId);
  if (typeof runId !== "string" || !validRunId.test(runId) || typeof jobId !== "string" || !jobId ||
      (topicId != null && typeof topicId !== "string")) throw new Error("invalid trigger dispatch binding");
  const current = readTriggerDispatch(blendHeartRoot, triggerId);
  const marker = { version: 1, triggerId, runId, jobId, topicId: topicId || null };
  if (current.state !== "absent") {
    if (current.state === "stored" && Object.keys(marker).every(key => current.marker[key] === marker[key])) {
      return current.marker;
    }
    throw new Error("trigger dispatch binding already exists or is unreadable");
  }
  const dir = path.dirname(abs);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = abs + "." + crypto.randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify(marker) + "\n", { encoding: "utf8", flag: "wx", mode: 0o600, flush: true });
    fs.renameSync(tmp, abs);
  } finally {
    try { fs.unlinkSync(tmp); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  return marker;
}
