/**
 * control/batch/jobs.yaml SSOT — 读写与校验（P1 起步 · prompt + workflow 存盘）
 */
import fs from "node:fs";
import path from "node:path";
import { loadPackConfig, parsePackYaml } from "./bh-pack-mount-lib.js";
import { syncWorkflowPackFromTopic, resolveTopicContext } from "./bh-batch-topic-lib.js";
import { hasRunningForJob } from "./bh-batch-runs-lib.js";
import { initTopic } from "./bh-topic-contract-lib.js";

export const JOBS_YAML_REL = "control/batch/jobs.yaml";

/**
 * @param {string} blendHeartRoot
 */
export function jobsYamlPath(blendHeartRoot) {
  return path.join(blendHeartRoot, JOBS_YAML_REL);
}

/**
 * 把误写入的对象 / "[object Object]" 收成真正的 id 字符串。
 * @param {unknown} v
 */
export function coerceScalarId(v) {
  if (v == null || v === "") return "";
  if (typeof v === "object") {
    const inner = /** @type {any} */ (v).id ?? /** @type {any} */ (v).topicId ?? /** @type {any} */ (v).value;
    if (inner != null && typeof inner !== "object") return String(inner).trim();
    return "";
  }
  const s = String(v).trim();
  if (!s || s === "[object Object]") return "";
  return s;
}

/**
 * @param {unknown} v
 */
export function coerceSkillPaths(v) {
  if (!Array.isArray(v)) return [];
  return v.map((p) => (typeof p === "string" ? p.trim() : "")).filter(Boolean);
}

/**
 * @param {string} blendHeartRoot
 */
export function allocateJobId(blendHeartRoot) {
  const existing = new Set(listJobs(blendHeartRoot).map((j) => String(/** @type {any} */ (j).id)));
  for (let n = 0; n < 32; n++) {
    const id = "job-" + Math.random().toString(36).slice(2, 8);
    if (!existing.has(id)) return id;
  }
  return "job-" + Date.now().toString(36);
}

/**
 * @param {Record<string, unknown>} job
 */
export function normalizeJobRecord(job) {
  const j = { ...job };
  const kind = String(j.kind || "");
  const topicId = coerceScalarId(j.topicId);
  if (kind === "prompt") {
    delete j.topicId;
    delete j.packId;
    j.continue = false;
    j.skillPaths = coerceSkillPaths(j.skillPaths);
  } else if (topicId) {
    j.topicId = topicId;
  } else {
    delete j.topicId;
  }
  return j;
}

/**
 * @param {unknown} v
 */
function yamlScalar(v) {
  if (v == null) return "null";
  if (typeof v === "object") return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return String(v);
  const s = String(v);
  if (s === "[object Object]") return "null";
  if (/[:#\[\]{}|>&*!%@`,]/.test(s) || /^\s/.test(s) || /\s$/.test(s)) {
    return JSON.stringify(s);
  }
  return s;
}

/**
 * @param {Record<string, unknown>} job
 */
function formatJobYaml(job) {
  const lines = ["  - id: " + yamlScalar(job.id)];
  const keys = [
    "name",
    "enabled",
    "kind",
    "exec",
    "schedule",
    "prompt",
    "agentId",
    "packId",
    "topicId",
    "continue",
    "sessionMode",
    "sessionId",
    "maxRetries",
    "timeoutMs",
    "maxConcurrent",
    "model",
    "skillPaths",
    "scriptPath",
    "workdir",
    "systemId",
    "completedAt",
    "completionRunId",
  ];
  for (const key of keys) {
    if (!(key in job) || job[key] === undefined) continue;
    const val = job[key];
    if (key === "skillPaths") {
      const paths = coerceSkillPaths(val);
      if (!paths.length) continue;
      lines.push("    skillPaths:");
      for (const p of paths) lines.push("      - " + yamlScalar(p));
      continue;
    }
    if (val != null && typeof val === "object") continue;
    if (key === "topicId" && !coerceScalarId(val)) continue;
    if (key === "prompt" && String(val).includes("\n")) {
      lines.push("    prompt: |");
      for (const ln of String(val).split("\n")) lines.push("      " + ln);
      continue;
    }
    lines.push(`    ${key}: ${yamlScalar(val)}`);
  }
  if (Array.isArray(job.systemIds) && job.systemIds.length) {
    lines.push("    systemIds:");
    for (const id of job.systemIds.map(String).filter(Boolean)) {
      lines.push("      - " + yamlScalar(id));
    }
  }
  if (job.supervisor && typeof job.supervisor === "object") {
    const s = /** @type {any} */ (job.supervisor);
    lines.push("    supervisor:");
    if (s.enabled != null) lines.push(`      enabled: ${s.enabled === true}`);
    if (s.function) lines.push(`      function: ${yamlScalar(s.function)}`);
    if (s.maxRounds != null) lines.push(`      maxRounds: ${Number(s.maxRounds)}`);
  }
  if (job.completionCheck && typeof job.completionCheck === "object") {
    const c = /** @type {any} */ (job.completionCheck);
    lines.push("    completionCheck:");
    if (c.maxAsks != null) lines.push(`      maxAsks: ${Number(c.maxAsks)}`);
    if (c.idleConfirmMs != null) lines.push(`      idleConfirmMs: ${Number(c.idleConfirmMs)}`);
    if (c.closeJobOnSuccess != null) {
      lines.push(`      closeJobOnSuccess: ${c.closeJobOnSuccess === true}`);
    }
    if (c.userPrompt) lines.push(`      userPrompt: ${yamlScalar(c.userPrompt)}`);
  }
  if (job.delivery && typeof job.delivery === "object") {
    const d = /** @type {{ type?: string, file?: { path?: string }, webhook?: { url?: string, headers?: Record<string, string> } }} */ (job.delivery);
    lines.push(`    delivery:`);
    lines.push(`      type: ${yamlScalar(d.type || "file")}`);
    if (d.file?.path) {
      lines.push(`      file:`);
      lines.push(`        path: ${yamlScalar(d.file.path)}`);
    }
    if (d.webhook?.url) {
      lines.push(`      webhook:`);
      lines.push(`        url: ${yamlScalar(d.webhook.url)}`);
      if (d.webhook.headers && Object.keys(d.webhook.headers).length) {
        lines.push(`        headers:`);
        for (const [hk, hv] of Object.entries(d.webhook.headers)) {
          lines.push(`          ${hk}: ${yamlScalar(hv)}`);
        }
      }
    }
  }
  return lines.join("\n");
}

/**
 * @param {{ jobs_version?: number, jobs?: unknown[] }} doc
 */
export function formatJobsYaml(doc) {
  const version = doc.jobs_version ?? 1;
  const jobs = Array.isArray(doc.jobs) ? doc.jobs : [];
  const head = `# control/batch/jobs.yaml · 由 bh-console-api 维护\njobs_version: ${version}\n\njobs:\n`;
  if (!jobs.length) return head + "  []\n";
  return head + jobs.map((j) => formatJobYaml(/** @type {Record<string, unknown>} */ (j))).join("\n") + "\n";
}

/**
 * @param {string} blendHeartRoot
 */
export function readJobsDoc(blendHeartRoot) {
  const abs = jobsYamlPath(blendHeartRoot);
  if (!fs.existsSync(abs)) {
    return { jobs_version: 1, jobs: [] };
  }
  const raw = fs.readFileSync(abs, "utf8");
  const doc = parsePackYaml(raw);
  if (!doc || typeof doc !== "object") {
    return { jobs_version: 1, jobs: [] };
  }
  return {
    jobs_version: doc.jobs_version ?? 1,
    jobs: Array.isArray(doc.jobs) ? doc.jobs : [],
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {{ jobs_version?: number, jobs: unknown[] }} doc
 */
export function writeJobsDoc(blendHeartRoot, doc) {
  const abs = jobsYamlPath(blendHeartRoot);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, formatJobsYaml(doc), "utf8");
  return abs;
}

/**
 * @param {Record<string, unknown>} job
 * @param {{ p1PromptOnly?: boolean, blendHeartRoot?: string }} [opts]
 */
export function validateJob(job, opts = {}) {
  /** @type {{ code: string, message: string }[]} */
  const errors = [];
  const id = String(job.id || "").trim();
  if (!id || !/^[a-z][a-z0-9-]*$/.test(id)) {
    errors.push({ code: "J01", message: "id 必填，小写 kebab-case" });
  }
  if (!String(job.name || "").trim()) {
    errors.push({ code: "J02", message: "name 必填" });
  }
  const kind = String(job.kind || "");
  if (kind !== "prompt" && kind !== "workflow") {
    errors.push({ code: "J03", message: "kind 须为 prompt 或 workflow" });
  }
  const exec = String(job.exec || "agent");
  if (exec !== "agent" && exec !== "script") {
    errors.push({ code: "J04", message: "v1 仅支持 exec=agent 或 exec=script" });
  }
  if (exec === "script" && kind !== "prompt") {
    errors.push({ code: "J04b", message: "script 仅用于 prompt 任务" });
  }
  if (exec === "script" && !String(job.scriptPath || "").trim()) {
    errors.push({ code: "J04c", message: "script 任务须填写 scriptPath" });
  }
  if (!String(job.schedule || "").trim()) {
    errors.push({ code: "J05", message: "schedule 必填（cron）" });
  }
  const topicId = coerceScalarId(job.topicId);
  if (topicId) job.topicId = topicId;
  else delete job.topicId;

  if (kind === "prompt") {
    delete job.packId;
    delete job.topicId;
    job.continue = false;
    job.skillPaths = coerceSkillPaths(job.skillPaths);
    if (!String(job.prompt || "").trim()) {
      errors.push({ code: "J07", message: "prompt 任务须填写 prompt" });
    }
  }
  if (kind === "workflow") {
    if (exec === "script") {
      errors.push({ code: "J04d", message: "workflow 不支持 script" });
    }
    if (!String(job.packId || "").trim()) {
      errors.push({ code: "J08", message: "workflow 任务须填写 packId" });
    }
    if (!String(job.prompt || "").trim()) {
      errors.push({ code: "J09", message: "workflow 任务须填写 prompt" });
    }
    if (job.continue === true && !String(job.topicId || "").trim()) {
      errors.push({ code: "J10", message: "continue=true 时须填写 topicId" });
    }
    const wfTopicId = String(job.topicId || "").trim();
    if (wfTopicId && opts.blendHeartRoot) {
      const ctx = resolveTopicContext(opts.blendHeartRoot, { topicId: wfTopicId });
      if (!ctx.ok) {
        errors.push({ code: "J12", message: `研发Id 不存在：${wfTopicId}` });
      } else if (String(job.packId || "") !== ctx.packId) {
        errors.push({
          code: "J13",
          message: `Pack 须与研发Id 一致（应为 ${ctx.packId}）`,
        });
      }
    }
    delete job.agentId;
    delete job.skillPaths;
  }
  if (!job.delivery || typeof job.delivery !== "object") {
    job.delivery = {
      type: "file",
      file: { path: `control/batch/deliveries/${id || "job"}/latest.txt` },
    };
  }
  return { ok: errors.length === 0, errors, job };
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {string} [excludeJobId]
 */
export function checkTopicEnrollment(blendHeartRoot, job, excludeJobId = "") {
  /** @type {{ code: string, message: string }[]} */
  const errors = [];
  if (String(job.kind) !== "workflow" || job.continue !== true) {
    return { ok: true, errors };
  }
  const topicId = String(job.topicId || "").trim();
  if (!topicId) return { ok: true, errors };

  const doc = readJobsDoc(blendHeartRoot);
  for (const other of doc.jobs) {
    const oid = String(/** @type {any} */ (other).id || "");
    if (oid === excludeJobId || oid === String(job.id || "")) continue;
    if (
      String(/** @type {any} */ (other).kind) === "workflow" &&
      /** @type {any} */ (other).continue === true &&
      String(/** @type {any} */ (other).topicId || "") === topicId
    ) {
      errors.push({
        code: "topic_already_enrolled",
        message: `研发Id ${topicId} 已被续跑 job ${oid} 占用`,
      });
      break;
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
function packExists(blendHeartRoot, packId) {
  try {
    const { packs } = loadPackConfig(blendHeartRoot);
    return !!packs[packId];
  } catch {
    return false;
  }
}

/**
 * @param {string} blendHeartRoot
 */
export function listJobs(blendHeartRoot) {
  return readJobsDoc(blendHeartRoot).jobs.map((j) =>
    normalizeJobRecord(/** @type {Record<string, unknown>} */ (j)),
  );
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 */
export function deriveJobUiStatus(blendHeartRoot, job) {
  const id = String(job.id || "");
  if (id && hasRunningForJob(blendHeartRoot, id)) return "running";
  if (job.enabled === false) {
    if (job.completedAt) return "completed";
    return "closed";
  }
  return "pending";
}

/**
 * @param {string} blendHeartRoot
 */
export function listJobsWithUiStatus(blendHeartRoot) {
  return listJobs(blendHeartRoot).map((j) => ({
    ...j,
    uiStatus: deriveJobUiStatus(blendHeartRoot, /** @type {Record<string, unknown>} */ (j)),
  }));
}

/**
 * @param {string} blendHeartRoot
 * @param {string} id
 */
export function getJob(blendHeartRoot, id) {
  return listJobs(blendHeartRoot).find((j) => String(/** @type {any} */ (j).id) === id) || null;
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {{ p1PromptOnly?: boolean }} [opts]
 */
export function upsertJob(blendHeartRoot, job, opts = {}) {
  let draft = { ...job };
  if (String(draft.kind) === "workflow") {
    const sync = syncWorkflowPackFromTopic(blendHeartRoot, draft);
    if (!sync.ok) return { ok: false, errors: sync.errors || [] };
    draft = sync.job;
    const topicId = String(draft.topicId || "").trim();
    const systemIds = Array.isArray(draft.systemIds)
      ? draft.systemIds.map(String).filter(Boolean)
      : [];
    if (!topicId && draft.packId && systemIds.length) {
      try {
        const created = initTopic(blendHeartRoot, {
          pack_id: String(draft.packId),
          topic: String(draft.name || "batch-topic"),
          system_ids: systemIds,
        });
        draft.topicId = created.task_id;
        draft.continue = draft.continue !== false;
      } catch (e) {
        return {
          ok: false,
          errors: [{ code: "init_topic_failed", message: String(e?.message || e) }],
        };
      }
    }
  }
  const v = validateJob(draft, { ...opts, blendHeartRoot });
  if (!v.ok) return v;
  if (String(v.job.kind) === "workflow" && v.job.packId && !packExists(blendHeartRoot, String(v.job.packId))) {
    return {
      ok: false,
      errors: [{ code: "J11", message: `未知 packId: ${v.job.packId}` }],
    };
  }
  const enroll = checkTopicEnrollment(blendHeartRoot, v.job, String(job.id || ""));
  if (!enroll.ok) return { ok: false, errors: enroll.errors };

  const doc = readJobsDoc(blendHeartRoot);
  const normalized = normalizeJobRecord(/** @type {Record<string, unknown>} */ ({ ...v.job }));
  normalized.enabled = normalized.enabled !== false;
  normalized.exec = String(normalized.exec || "agent");
  normalized.maxRetries = normalized.maxRetries ?? 3;
  normalized.maxConcurrent = Math.max(1, Number(normalized.maxConcurrent || 1));
  if (normalized.timeoutMs === undefined) normalized.timeoutMs = null;
  const idx = doc.jobs.findIndex((j) => String(/** @type {any} */ (j).id) === normalized.id);
  if (idx >= 0) doc.jobs[idx] = normalized;
  else doc.jobs.push(normalized);
  writeJobsDoc(blendHeartRoot, doc);
  return { ok: true, job: normalized };
}

/**
 * workflow 一次性（continue=false）或显式 closeJobOnSuccess 才关；prompt 定时任务默认反复运行，仅显式 closeJobOnSuccess 才关。
 * supervisor.enabled 时必须 L2 supervisorVerified。
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {{ status: string, supervisorVerified?: boolean, runId?: string }} result
 */
export function maybeCloseJobOnSuccess(blendHeartRoot, job, result) {
  if (result.status !== "success") return { closed: false };
  const sup = /** @type {any} */ (job).supervisor;
  if (sup?.enabled && result.supervisorVerified !== true) return { closed: false };
  const check = /** @type {any} */ (job).completionCheck || {};
  const isWorkflow = String(job.kind) === "workflow";
  const continueJob = job.continue === true;
  const close =
    check.closeJobOnSuccess === true ||
    (check.closeJobOnSuccess !== false && isWorkflow && !continueJob);
  if (!close) return { closed: false };
  const id = String(job.id || "");
  if (!id) return { closed: false };
  const patched = patchJob(blendHeartRoot, id, (j) => ({
    ...j,
    enabled: false,
    completedAt: new Date().toISOString(),
    completionRunId: result.runId || j.completionRunId || null,
  }));
  return { closed: patched.ok === true };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} id
 * @param {(j: Record<string, unknown>) => Record<string, unknown>} patchFn
 */
export function patchJob(blendHeartRoot, id, patchFn) {
  const existing = getJob(blendHeartRoot, id);
  if (!existing) return { ok: false, code: "not_found" };
  const merged = patchFn({ .../** @type {Record<string, unknown>} */ (existing) });
  return upsertJob(blendHeartRoot, merged);
}

/**
 * @param {string} blendHeartRoot
 * @param {string} id
 */
export function deleteJob(blendHeartRoot, id) {
  const doc = readJobsDoc(blendHeartRoot);
  const next = doc.jobs.filter((j) => String(/** @type {any} */ (j).id) !== id);
  if (next.length === doc.jobs.length) return { ok: false, code: "not_found" };
  writeJobsDoc(blendHeartRoot, { ...doc, jobs: next });
  return { ok: true };
}
