/**
 * control/batch/jobs.yaml SSOT — 读写与校验（P1 起步 · prompt + workflow 存盘）
 */
import fs from "node:fs";
import path from "node:path";
import { loadPackConfig, parsePackYaml, resolveSkillPath } from "./bh-pack-mount-lib.js";
import { syncWorkflowPackFromTopic, resolveTopicContext, WORKFLOW_OWNED_TOPIC, WORKFLOW_OWNER_PENDING } from "./bh-batch-topic-lib.js";
import { hasRunningForJob } from "./bh-batch-runs-lib.js";
import { initTopic } from "./bh-topic-contract-lib.js";
import { validateCron } from "./bh-cron-lib.js";
import { validateSuccessNotification } from "./bh-batch-notification-lib.js";

export const JOBS_YAML_REL = "control/batch/jobs.yaml";
export const MAINTENANCE_AUDIT_REL = "control/batch/maintenance-audit.json";

const JOB_SCOPES = new Set(["user", "base"]);
const JOB_MANAGERS = new Set(["user", "base"]);
const JOB_VISIBILITIES = new Set(["normal", "maintenance"]);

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
  // 旧版将空通知文本写为 YAML 空节点，读回会得到对象；这里纠正为空字符串，
  // 保留开关与有效草稿（否则空文本保存后读回类型改变，前端与验收都会异常）。
  if (j.successNotification && typeof j.successNotification === "object" && !Array.isArray(j.successNotification)) {
    j.successNotification = { ...j.successNotification };
    for (const key of ["title", "content"]) {
      const value = j.successNotification[key];
      if (typeof value !== "string" || value === "[object Object]") j.successNotification[key] = "";
    }
  }
  // 兼容旧数据：kind=prompt + exec=script 迁移为 kind=script（脚本是一等类型）。
  if (String(j.kind || "") === "prompt" && String(j.exec || "") === "script") {
    j.kind = "script";
    delete j.exec;
  }
  const kind = String(j.kind || "");
  j.type = (j.type == null || String(j.type).trim() === "") ? "other" : String(j.type).trim();
  const legacyBase = String(j.sourceTemplateId || "") === "bh-pull-base-notifications" ||
    (j.type === "system-maintenance" && j.notification && typeof j.notification === "object" && String(j.notification.mode || "") === "ingest");
  j.scope = JOB_SCOPES.has(String(j.scope)) ? String(j.scope) : (legacyBase ? "base" : "user");
  j.managedBy = JOB_MANAGERS.has(String(j.managedBy)) ? String(j.managedBy) : (j.scope === "base" ? "base" : "user");
  j.visibility = JOB_VISIBILITIES.has(String(j.visibility)) ? String(j.visibility) : (j.scope === "base" ? "maintenance" : "normal");
  j.baseProtection = j.baseProtection === true || j.scope === "base";
  const topicId = coerceScalarId(j.topicId);
  if (kind === "prompt" || kind === "script") {
    delete j.topicId;
    delete j.packId;
  } else if (topicId) {
    j.topicId = topicId;
  } else {
    delete j.topicId;
  }
  if (kind === "prompt") {
    j.continue = false;
    j.skillPaths = coerceSkillPaths(j.skillPaths);
  } else if (kind === "script") {
    delete j.continue;
    delete j.agentId;
    delete j.skillPaths;
    delete j.sessionMode;
    delete j.sessionId;
    delete j.supervisor;
    delete j.exec;
    delete j.prompt;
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
    "type",
    "exec",
    "schedule",
    "catchUp",
    "dependsOnPrevious",
    "acceptFormat", "acceptCriteria", "acceptManual",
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
    "runAt",
    "runOnce",
    "sourceMessageId",
    "sourceTemplateId",
    "notification",
    "successNotification",
    "scope",
    "managedBy",
    "visibility",
    "baseProtection",
    "disableAudit",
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
    if ((key === "notification" || key === "successNotification") && val && typeof val === "object") {
      const notification = /** @type {Record<string, unknown>} */ (val);
      lines.push(`    ${key}:`);
      for (const [nestedKey, nestedValue] of Object.entries(notification)) {
        if (nestedValue == null || typeof nestedValue === "object") continue;
        // 成功通知的文本一律带引号输出：空串若写成空节点，读回会变成对象，破坏类型与前端展示。
        const scalar = key === "successNotification" && typeof nestedValue === "string"
          ? JSON.stringify(nestedValue) : yamlScalar(nestedValue);
        lines.push(`      ${nestedKey}: ${scalar}`);
      }
      continue;
    }
    if (key === "disableAudit" && val && typeof val === "object") {
      const audit = /** @type {Record<string, unknown>} */ (val);
      lines.push("    disableAudit:");
      for (const [nestedKey, nestedValue] of Object.entries(audit)) {
        if (nestedValue == null || typeof nestedValue === "object") continue;
        lines.push(`      ${nestedKey}: ${yamlScalar(nestedValue)}`);
      }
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
    if (s.forceComplete != null) {
      lines.push(`      forceComplete: ${s.forceComplete === true}`);
    }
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
  if ((job.acceptFormat && !["json","markdown","noDifferences"].includes(job.acceptFormat)) ||
      (job.acceptCriteria != null && (typeof job.acceptCriteria !== "string" || job.acceptCriteria.length>2000 || /[\r\n]/.test(job.acceptCriteria))) ||
      (job.acceptManual != null && typeof job.acceptManual !== "boolean"))
    errors.push({code:"J20",message:"验收配置无效，请使用单行复核标准"})
  if (job.dependsOnPrevious != null && typeof job.dependsOnPrevious !== "boolean") errors.push({code:"J19",message:"跨期依赖配置无效"});
  if (job.catchUp != null && !["skip","latest","all"].includes(job.catchUp)) errors.push({code:"J18",message:"补跑策略无效"});
  const notificationError = validateSuccessNotification(job.successNotification);
  if (notificationError) errors.push({ code: "J17", message: notificationError });
  const id = String(job.id || "").trim();
  if (!id || !/^[a-z][a-z0-9-]*$/.test(id)) {
    errors.push({ code: "J01", message: "id 必填，小写 kebab-case" });
  }
  if (!String(job.name || "").trim()) {
    errors.push({ code: "J02", message: "name 必填" });
  }
  const kind = String(job.kind || "");
  if (kind !== "prompt" && kind !== "workflow" && kind !== "script") {
    errors.push({ code: "J03", message: "kind 须为 prompt、workflow 或 script" });
  }
  const exec = kind === "script" ? "script" : String(job.exec || "agent");
  if (exec !== "agent" && exec !== "script") {
    errors.push({ code: "J04", message: "exec 仅支持 agent 或 script" });
  }
  if (exec === "script" && kind !== "script") {
    errors.push({ code: "J04b", message: "script 执行仅用于脚本任务（kind=script）" });
  }
  if (kind === "script" && !String(job.scriptPath || "").trim()) {
    errors.push({ code: "J04c", message: "脚本任务须填写 scriptPath" });
  }
  if (!String(job.schedule || "").trim()) {
    errors.push({ code: "J05", message: "schedule 必填（cron）" });
  }
  if (job.runAt != null && Number.isNaN(Date.parse(String(job.runAt)))) {
    errors.push({ code: "J16", message: "runAt 必须是有效时间" });
  }
  const cronCheck = validateCron(String(job.schedule || ""));
  if (!cronCheck.ok) {
    errors.push({ code: "J15", message: `schedule 非法（cron）：${cronCheck.error}` });
  }
  const topicId = coerceScalarId(job.topicId);
  if (topicId) job.topicId = topicId;
  else delete job.topicId;

  if (kind === "script") {
    delete job.packId;
    delete job.topicId;
    delete job.continue;
    delete job.agentId;
    delete job.skillPaths;
    delete job.sessionMode;
    delete job.sessionId;
    delete job.supervisor;
    delete job.exec;
    delete job.prompt;
  }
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
      } else if ((ctx.workflow || ctx.workflowOwnerPending) && !(job.enabled === false && opts.disableOwnedTopic === wfTopicId)) {
        errors.push({ code: "workflow_owned", message: ctx.workflow ? WORKFLOW_OWNED_TOPIC : WORKFLOW_OWNER_PENDING,
          ...(ctx.workflow && { workflow: ctx.workflow }) });
      } else if (String(job.packId || "") !== ctx.packId) {
        errors.push({
          code: "J13",
          message: `Pack 须与研发Id 一致（应为 ${ctx.packId}）`,
        });
      }
    }
    delete job.agentId;
    job.skillPaths = coerceSkillPaths(job.skillPaths);
  }
  const sp = coerceSkillPaths(job.skillPaths);
  if (sp.length && opts.blendHeartRoot) {
    for (const rel of sp) {
      if (!fs.existsSync(resolveSkillPath(opts.blendHeartRoot, rel))) {
        errors.push({ code: "J14", message: `skillPath 不存在：${rel}` });
      }
    }
    job.skillPaths = sp;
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
  delete draft.workflow; // persisted ordinary jobs cannot supply the controller binding
  /** 自动开题创建的目录；后续任一环节失败时回滚，避免孤儿题堆积 */
  let createdTopicDir = null;
  const rollbackCreatedTopic = () => {
    if (!createdTopicDir) return;
    try {
      fs.rmSync(createdTopicDir, { recursive: true, force: true });
    } catch {
      /* 回滚失败不阻断报错 */
    }
    createdTopicDir = null;
  };
  if (String(draft.kind) === "workflow") {
    const sync = syncWorkflowPackFromTopic(blendHeartRoot, draft);
    if (!sync.ok) return { ok: false, errors: sync.errors || [] };
    draft = sync.job;
    const topicId = String(draft.topicId || "").trim();
    const systemIds = Array.isArray(draft.systemIds)
      ? draft.systemIds.map(String).filter(Boolean)
      : [];
    // Pack 任务开题不变量：workflow 未填研发Id 时，无论是否选择业务系统都必须
    // 自动开题并绑定（task-topic.md + topic-progress.md + Pack 种子产物），
    // 保证 jobs.yaml 里不存在“无 topicId 的 workflow”——否则每次运行都会另开新题、
    // 无法续跑、产物不落固定题目录。
    if (!topicId && draft.packId) {
      try {
        const created = initTopic(blendHeartRoot, {
          pack_id: String(draft.packId),
          topic:
            String(draft.name || "batch-topic")
              .replace(/[\/\\:*?"<>|]/g, "-")
              .replace(/\s+/g, " ")
              .trim() || "batch-topic",
          system_ids: systemIds,
        });
        createdTopicDir = created?.dir || null;
        draft.topicId = String(created?.meta?.task_id || created?.task_id || "").trim();
        if (!draft.topicId) throw new Error("initTopic 未返回 task_id");
        draft.continue = draft.continue !== false;
      } catch (e) {
        rollbackCreatedTopic();
        return {
          ok: false,
          errors: [{ code: "init_topic_failed", message: String(e?.message || e) }],
        };
      }
    }
  }
  const v = validateJob(draft, { ...opts, blendHeartRoot });
  if (!v.ok) {
    rollbackCreatedTopic();
    return v;
  }
  if (String(v.job.kind) === "workflow" && v.job.packId && !packExists(blendHeartRoot, String(v.job.packId))) {
    rollbackCreatedTopic();
    return {
      ok: false,
      errors: [{ code: "J11", message: `未知 packId: ${v.job.packId}` }],
    };
  }
  const enroll = checkTopicEnrollment(blendHeartRoot, v.job, String(job.id || ""));
  if (!enroll.ok) {
    rollbackCreatedTopic();
    return { ok: false, errors: enroll.errors };
  }

  const doc = readJobsDoc(blendHeartRoot);
  const normalized = normalizeJobRecord(/** @type {Record<string, unknown>} */ ({ ...v.job }));
  normalized.enabled = normalized.enabled !== false;
  if (normalized.kind === "script") delete normalized.exec;
  else normalized.exec = String(normalized.exec || "agent");
  normalized.maxRetries = normalized.maxRetries ?? 3;
  normalized.maxConcurrent = Math.max(1, Number(normalized.maxConcurrent || 1));
  if (normalized.timeoutMs === undefined) normalized.timeoutMs = null;
  const idx = doc.jobs.findIndex((j) => String(/** @type {any} */ (j).id) === normalized.id);
  if (idx >= 0) doc.jobs[idx] = normalized;
  else doc.jobs.push(normalized);
  try {
    writeJobsDoc(blendHeartRoot, doc);
  } catch (e) {
    rollbackCreatedTopic();
    return {
      ok: false,
      errors: [{ code: "write_failed", message: String(e?.message || e) }],
    };
  }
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
 * @param {{ confirmBaseImpact?: boolean, confirmSystemMaintenance?: boolean, reason?: string }} [opts]
 */
export function patchJob(blendHeartRoot, id, patchFn, opts = {}) {
  const existing = getJob(blendHeartRoot, id);
  if (!existing) return { ok: false, code: "not_found" };
  const merged = patchFn({ .../** @type {Record<string, unknown>} */ (existing) });
  const disabling = existing.enabled !== false && merged.enabled === false;
  const restoring = existing.enabled === false && merged.enabled !== false;
  const guard = disabling ? validateJobDisableConfirmation(existing, opts) : { ok: true };
  if (!guard.ok) return guard;
  delete merged.confirmBaseImpact;
  delete merged.confirmSystemMaintenance;
  delete merged.reason;
  let auditAction = "";
  let auditReason = "";
  if (guard.reason) {
    auditAction = "disable";
    auditReason = guard.reason;
    merged.disableAudit = { at: new Date().toISOString(), reason: auditReason, action: auditAction };
  } else if (restoring && isBaseMaintenanceJob(existing)) {
    auditAction = "restore";
    auditReason = String(opts.reason || "").trim() || "恢复底座维护任务";
    merged.disableAudit = { at: new Date().toISOString(), reason: auditReason, action: auditAction };
  }
  // Permit cleanup of an already attached legacy job, never a new binding.
  const disableOwnedTopic = merged.enabled === false && existing.kind === "workflow" && merged.kind === "workflow" &&
    coerceScalarId(existing.topicId) === coerceScalarId(merged.topicId) ? coerceScalarId(existing.topicId) : undefined;
  const result = upsertJob(blendHeartRoot, merged, { disableOwnedTopic });
  if (result.ok && auditAction) appendMaintenanceAudit(blendHeartRoot, result.job || merged, auditAction, auditReason);
  return result;
}

/** 判断是否为需要额外保护的底座维护任务。 */
export function isBaseMaintenanceJob(job) {
  if (!job || typeof job !== "object") return false;
  if (job.scope === "base" || job.managedBy === "base" || job.baseProtection === true) return true;
  // 显式用户任务不因模板来源是底座就升级为底座维护任务（2026-09-09 设计 §2.2）。
  if (job.scope === "user" || job.managedBy === "user") return false;
  // 兼容缺少管理字段的旧任务：按已知底座通知来源识别。
  return String(job.sourceTemplateId || "") === "bh-pull-base-notifications";
}

/** 系统维护任务单删确认标记缺失时的错误码。 */
export const SYSTEM_MAINTENANCE_CONFIRM_REQUIRED = "system_maintenance_confirmation_required";
/** 系统维护任务批量删除被拒时的错误码。 */
export const SYSTEM_MAINTENANCE_BATCH_FORBIDDEN = "system_maintenance_batch_forbidden";

/** 工作类型是否为「系统维护」（system-maintenance）。 */
export function isSystemMaintenanceJob(job) {
  if (!job || typeof job !== "object") return false;
  return String(job.type || "") === "system-maintenance";
}

/**
 * 用户侧系统维护任务：受「不可批量删除、单删需二次确认」保护。
 * 底座维护任务不在此列（走 base 守卫，行为不变）。
 */
export function isUserSystemMaintenanceJob(job) {
  return isSystemMaintenanceJob(job) && !isBaseMaintenanceJob(job);
}

export function validateJobDisableConfirmation(job, opts = {}) {
  if (isUserSystemMaintenanceJob(job) && opts.confirmSystemMaintenance !== true) {
    return { ok: false, code: SYSTEM_MAINTENANCE_CONFIRM_REQUIRED, message: "关闭系统维护任务会停止自动维护，必须确认风险后再关闭" };
  }
  return validateBaseImpactConfirmation(job, opts);
}

/**
 * 统一删除守卫：用户侧系统维护任务需二次确认；底座维护任务沿用 base 守卫。
 * @param {Record<string, unknown>} job
 * @param {{ confirmSystemMaintenance?: boolean, confirmBaseImpact?: boolean, reason?: string }} [opts]
 */
export function validateJobDeletion(job, opts = {}) {
  if (isUserSystemMaintenanceJob(job) && opts.confirmSystemMaintenance !== true) {
    return {
      ok: false,
      code: SYSTEM_MAINTENANCE_CONFIRM_REQUIRED,
      message: "系统维护任务仅支持单个删除，删除前必须二次确认",
    };
  }
  return validateBaseImpactConfirmation(job, opts);
}

/**
 * 批量删除守卫：用户侧系统维护任务一律硬拒（即使带确认标记）。
 * @param {Record<string, unknown>} job
 * @param {{ confirmSystemMaintenance?: boolean, confirmBaseImpact?: boolean, reason?: string }} [opts]
 */
export function validateJobBatchDeletion(job, opts = {}) {
  if (isUserSystemMaintenanceJob(job)) {
    return {
      ok: false,
      code: SYSTEM_MAINTENANCE_BATCH_FORBIDDEN,
      message: "系统维护任务不支持批量删除，请单独删除",
    };
  }
  return validateJobDeletion(job, opts);
}

/**
 * 底座任务暂停、删除、批量删除必须由调用方明确确认影响并填写原因。
 * @param {Record<string, unknown>} job
 * @param {{ confirmBaseImpact?: boolean, reason?: string }} [opts]
 */
export function validateBaseImpactConfirmation(job, opts = {}) {
  if (!isBaseMaintenanceJob(job)) return { ok: true };
  const reason = String(opts.reason || "").trim();
  if (opts.confirmBaseImpact !== true) {
    return { ok: false, code: "base_job_confirmation_required", message: "底座维护任务会影响系统维护，必须二次确认" };
  }
  return { ok: true, reason };
}

function appendMaintenanceAudit(blendHeartRoot, row, action, reason) {
  const abs = path.join(blendHeartRoot, MAINTENANCE_AUDIT_REL);
  let doc = { version: 1, entries: [] };
  try {
    if (fs.existsSync(abs)) doc = JSON.parse(fs.readFileSync(abs, "utf8"));
  } catch { doc = { version: 1, entries: [] }; }
  const entries = Array.isArray(doc.entries) ? doc.entries : [];
  entries.unshift({
    at: new Date().toISOString(),
    jobId: String(row.id || ""),
    jobName: String(row.name || ""),
    sourceTemplateId: row.sourceTemplateId || null,
    action,
    reason: String(reason || "").trim(),
  });
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify({ version: 1, entries: entries.slice(0, 200) }, null, 2) + "\n", "utf8");
}

/**
 * @param {string} blendHeartRoot
 * @param {string} id
 */
export function deleteJob(blendHeartRoot, id, opts = {}) {
  const doc = readJobsDoc(blendHeartRoot);
  const existing = doc.jobs.find((j) => String(/** @type {any} */ (j).id) === String(id));
  if (!existing) return { ok: false, code: "not_found" };
  const guard = validateJobDeletion(normalizeJobRecord(/** @type {Record<string, unknown>} */ (existing)), opts);
  if (!guard.ok) return guard;
  const next = doc.jobs.filter((j) => String(/** @type {any} */ (j).id) !== id);
  const removed = normalizeJobRecord(/** @type {Record<string, unknown>} */ (existing));
  if (guard.reason) removed.disableAudit = { at: new Date().toISOString(), reason: guard.reason, action: "delete" };
  if (guard.reason) appendMaintenanceAudit(blendHeartRoot, removed, "delete", guard.reason);
  writeJobsDoc(blendHeartRoot, { ...doc, jobs: next });
  return { ok: true, job: removed };
}

/**
 * 批量删除定时任务。逐个返回结果，已存在才计 removed；不存在的记 not_found。
 * @param {string} blendHeartRoot
 * @param {string[]} ids
 */
export function deleteJobs(blendHeartRoot, ids, opts = {}) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean);
  const doc = readJobsDoc(blendHeartRoot);
  const byId = new Map(doc.jobs.map((j) => [String(/** @type {any} */ (j).id), j]));
  const set = new Set(list);
  const removable = new Set();
  const results = list.map((id) => {
    const row = byId.get(id);
    if (!row) return { id, ok: false, code: "not_found" };
    const guard = validateJobBatchDeletion(normalizeJobRecord(/** @type {Record<string, unknown>} */ (row)), opts);
    if (!guard.ok) return { id, ok: false, code: guard.code, message: guard.message };
    removable.add(id);
    if (guard.reason) appendMaintenanceAudit(blendHeartRoot, normalizeJobRecord(/** @type {Record<string, unknown>} */ (row)), "delete", guard.reason);
    return { id, ok: true };
  });
  const next = doc.jobs.filter((j) => !removable.has(String(/** @type {any} */ (j).id)));
  if (next.length !== doc.jobs.length) {
    writeJobsDoc(blendHeartRoot, { ...doc, jobs: next });
  }
  return {
    ok: results.every((r) => r.ok),
    removed: results.filter((r) => r.ok).length,
    results,
  };
}
