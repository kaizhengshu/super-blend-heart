/**
 * 跑批 delivery — file · webhook · none（§4.4 · §4.8）
 */
import fs from "node:fs";
import path from "node:path";
import { readRunnerConfig } from "./bh-batch-runner-config-lib.js";
import { formatBeijingTime } from "./bh-beijing-time-lib.js";

const SKIP_STATUSES = [
  "skipped_overlap",
  "skipped_global_busy",
  "skipped_topic_busy",
  "no_match",
  "orphan_failed",
];

/**
 * @param {{ runId: string, jobId?: string, status: string, topicId?: string|null, outputText?: string, error?: string, finishedAt?: string, loadErrors?: string[]|null }} runResult
 */
export function buildDeliveryPayload(runResult) {
  return {
    deliveryVersion: 1,
    runId: runResult.runId,
    jobId: runResult.jobId || null,
    topicId: runResult.topicId ?? null,
    status: runResult.status,
    finishedAt: runResult.finishedAt || new Date().toISOString(),
    outputText: runResult.outputText || null,
    error: runResult.error || null,
    loadErrors: runResult.loadErrors || null,
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {{ runId: string, jobId?: string, status: string, topicId?: string|null, outputText?: string, error?: string, finishedAt?: string }} runResult
 */
export function writeFileDelivery(blendHeartRoot, job, runResult) {
  const delivery = /** @type {{ type?: string, file?: { path?: string } }} */ (job.delivery);
  if (!delivery || delivery.type !== "file") {
    return { ok: false, skipped: true, reason: "no_file_delivery" };
  }
  const relLatest = delivery.file?.path;
  if (!relLatest) return { ok: false, skipped: true, reason: "missing_path" };

  if (SKIP_STATUSES.includes(String(runResult.status))) {
    return { ok: false, skipped: true, reason: "status_skip" };
  }

  const runId = String(runResult.runId || "").trim();
  const absLatest = path.isAbsolute(relLatest) ? relLatest : path.join(blendHeartRoot, relLatest);
  const dirRel = path.dirname(relLatest).replace(/\\/g, "/");
  const relRun = runId ? `${dirRel}/${runId}.txt` : relLatest;
  const absRun = path.isAbsolute(relRun) ? relRun : path.join(blendHeartRoot, relRun);

  const payload = buildDeliveryPayload({ ...runResult, jobId: runResult.jobId || String(job.id || "") });
  const lines = [
    `# Run ${runResult.runId}`,
    `status: ${runResult.status}`,
    `at: ${formatBeijingTime(payload.finishedAt)}`,
    "",
    runResult.outputText || runResult.error || "(no output)",
    "",
    "--- json ---",
    JSON.stringify(payload, null, 2),
    "",
  ];
  const body = lines.join("\n");
  try {
    fs.mkdirSync(path.dirname(absLatest), { recursive: true });
    if (!job.historical || absRun === absLatest) fs.writeFileSync(absLatest, body, "utf8");
    if (absRun !== absLatest) {
      fs.mkdirSync(path.dirname(absRun), { recursive: true });
      fs.writeFileSync(absRun, body, "utf8");
    }
    return { ok: true, path: relRun.replace(/\\/g, "/"), latestPath: relLatest, abs: absRun, payload };
  } catch (e) {
    return { ok: false, deliveryError: String(e?.message || e), path: relLatest };
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {ReturnType<typeof buildDeliveryPayload>} payload
 */
export async function writeWebhookDelivery(blendHeartRoot, job, payload) {
  const delivery = /** @type {{ type?: string, webhook?: { url?: string, headers?: Record<string, string> } }} */ (
    job.delivery
  );
  if (!delivery || delivery.type !== "webhook") {
    return { ok: false, skipped: true, reason: "no_webhook_delivery" };
  }
  const url = delivery.webhook?.url;
  if (!url) return { ok: false, skipped: true, reason: "missing_webhook_url" };
  if (SKIP_STATUSES.includes(String(payload.status))) {
    return { ok: false, skipped: true, reason: "status_skip" };
  }

  const cfg = readRunnerConfig(blendHeartRoot);
  const maxRetries = Number(cfg.webhook?.maxRetries || 3);
  const retryDelayMs = Number(cfg.webhook?.retryDelayMs || 1000);
  const headers = {
    "content-type": "application/json",
    ...(delivery.webhook?.headers || {}),
  };
  const body = JSON.stringify(payload);

  /** @type {string | undefined} */
  let lastError;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(String(url), { method: "POST", headers, body });
      if (res.ok) {
        return { ok: true, url: String(url), attempt, status: res.status };
      }
      lastError = `HTTP ${res.status}`;
    } catch (e) {
      lastError = String(e?.message || e);
    }
    if (attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }
  return { ok: false, deliveryError: lastError || "webhook failed", url: String(url) };
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {{ runId: string, jobId?: string, status: string, topicId?: string|null, outputText?: string, error?: string, finishedAt?: string }} runResult
 */
export async function deliverRunResult(blendHeartRoot, job, runResult) {
  const delivery = /** @type {{ type?: string }} */ (job.delivery || { type: "file" });
  const type = delivery.type || "file";
  if (type === "none") {
    return { ok: true, skipped: true, reason: "delivery_none" };
  }

  const payload = buildDeliveryPayload({
    ...runResult,
    jobId: runResult.jobId || String(job.id || ""),
  });
  /** @type {Record<string, unknown>} */
  const results = {};

  if (type === "file" || type === "both") {
    results.file = writeFileDelivery(blendHeartRoot, job, runResult);
  }
  if (type === "webhook" || type === "both") {
    results.webhook = await writeWebhookDelivery(blendHeartRoot, job, payload);
  }

  const deliveryError =
    /** @type {any} */ (results.file)?.deliveryError ||
    /** @type {any} */ (results.webhook)?.deliveryError ||
    null;

  return { ok: !deliveryError, results, deliveryError, payload };
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 */
export function deliveryFilePath(blendHeartRoot, job) {
  const delivery = /** @type {{ type?: string, file?: { path?: string } }} */ (job.delivery);
  if (delivery?.type === "webhook") return null;
  const rel = delivery?.file?.path;
  if (!rel) return null;
  return path.isAbsolute(rel) ? rel : path.join(blendHeartRoot, rel);
}

/**
 * 执行详情只读本 run 的投递；不把 job 的 latest（可能是上一场）当成这场。
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>|null|undefined} job
 * @param {Record<string, unknown>} run
 * @param {number} [maxChars]
 */
export function readRunDeliveryContent(blendHeartRoot, job, run, maxChars = 8000) {
  const runId = String(run?.id || "").trim();
  if (!runId) return null;

  /** @type {string[]} */
  const candidates = [];
  const stored = String(run?.deliveryPath || "").trim();
  if (stored) {
    candidates.push(path.isAbsolute(stored) ? stored : path.join(blendHeartRoot, stored));
  }
  if (job) {
    const latestAbs = deliveryFilePath(blendHeartRoot, job);
    if (latestAbs) {
      candidates.push(path.join(path.dirname(latestAbs), `${runId}.txt`));
      candidates.push(latestAbs);
    }
  }

  const seen = new Set();
  for (const abs of candidates) {
    const key = path.resolve(abs);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    const raw = fs.readFileSync(abs, "utf8");
    const head = raw.slice(0, 240);
    // latest.txt 可能是别的 run：只在文首标明本 run 时才用
    if (path.basename(abs) === "latest.txt" && !head.includes(runId)) continue;
    if (path.basename(abs) !== "latest.txt" && path.basename(abs) !== `${runId}.txt`) {
      if (!head.includes(runId)) continue;
    }
    return raw.slice(0, maxChars);
  }
  return null;
}
