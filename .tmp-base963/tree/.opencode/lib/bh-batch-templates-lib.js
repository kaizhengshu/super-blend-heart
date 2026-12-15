/**
 * 跑批任务模板 — platform-templates.yaml + templates.yaml
 */
import fs from "node:fs";
import path from "node:path";
import { parsePackYaml } from "./bh-pack-mount-lib.js";

export const PLATFORM_TEMPLATES_REL = "control/batch/platform-templates.yaml";
export const CUSTOM_TEMPLATES_REL = "control/batch/templates.yaml";

const TEMPLATE_SCOPES = new Set(["user", "base"]);
const TEMPLATE_DISTRIBUTIONS = new Set(["local", "git"]);
const TEMPLATE_REVIEW_STATES = new Set(["none", "pending", "rejected", "published"]);
const TEMPLATE_VISIBILITIES = new Set(["normal", "maintenance"]);

function stableLineageId(template, source) {
  const raw = String(template?.lineageId || template?.sourceTemplateId || template?.id || "").trim();
  return raw || `${source || "template"}-unknown`;
}

/**
 * 给旧模板补齐管理字段。source 仅是兼容字段，不能代替 scope。
 * @param {Record<string, unknown>} template
 * @param {"platform"|"custom"} source
 */
export function normalizeTemplateRecord(template, source) {
  const t = { ...template };
  // 兼容旧数据：kind=prompt + exec=script 迁移为 kind=script。
  if (String(t.kind || "") === "prompt" && String(t.exec || "") === "script") {
    t.kind = "script";
    delete t.exec;
  }
  const isPlatform = source === "platform";
  t.source = source;
  t.scope = TEMPLATE_SCOPES.has(String(t.scope)) ? String(t.scope) : (isPlatform ? "base" : "user");
  t.distribution = TEMPLATE_DISTRIBUTIONS.has(String(t.distribution))
    ? String(t.distribution)
    : (t.scope === "base" ? "git" : "local");
  const defaultReview = t.scope === "base" ? "published" : "none";
  t.reviewStatus = TEMPLATE_REVIEW_STATES.has(String(t.reviewStatus)) ? String(t.reviewStatus) : defaultReview;
  t.visibility = TEMPLATE_VISIBILITIES.has(String(t.visibility))
    ? String(t.visibility)
    : (t.scope === "base" && t.type === "system-maintenance" ? "maintenance" : "normal");
  t.lineageId = stableLineageId(t, source);
  if (t.sourceTemplateId != null && String(t.sourceTemplateId).trim()) t.sourceTemplateId = String(t.sourceTemplateId).trim();
  else if (t.promotedFromId) t.sourceTemplateId = String(t.promotedFromId);
  return t;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} rel
 */
function readTemplatesDoc(blendHeartRoot, rel) {
  const abs = path.join(blendHeartRoot, rel);
  if (!fs.existsSync(abs)) return { version: 1, templates: [] };
  try {
    const doc = parsePackYaml(fs.readFileSync(abs, "utf8"));
    return {
      version: doc?.version ?? 1,
      templates: Array.isArray(doc?.templates) ? doc.templates : [],
    };
  } catch {
    return { version: 1, templates: [] };
  }
}

/**
 * @param {string} blendHeartRoot
 */
export function listPlatformTemplates(blendHeartRoot) {
  return readTemplatesDoc(blendHeartRoot, PLATFORM_TEMPLATES_REL).templates.map((t) => ({
    ...normalizeTemplateRecord(/** @type {Record<string, unknown>} */ (t), "platform"),
  }));
}

/**
 * @param {string} blendHeartRoot
 */
export function listCustomTemplates(blendHeartRoot) {
  return readTemplatesDoc(blendHeartRoot, CUSTOM_TEMPLATES_REL).templates.map((t) => ({
    ...normalizeTemplateRecord(/** @type {Record<string, unknown>} */ (t), "custom"),
  }));
}

/**
 * @param {string} blendHeartRoot
 */
export function listAllTemplates(blendHeartRoot) {
  return {
    platform: listPlatformTemplates(blendHeartRoot),
    custom: listCustomTemplates(blendHeartRoot),
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} templateId
 */
export function resolveTemplate(blendHeartRoot, templateId) {
  const id = String(templateId || "").trim();
  if (!id) return null;
  for (const t of listPlatformTemplates(blendHeartRoot)) {
    if (String(/** @type {any} */ (t).id) === id) return /** @type {Record<string, unknown>} */ (t);
  }
  for (const t of listCustomTemplates(blendHeartRoot)) {
    if (String(/** @type {any} */ (t).id) === id) return /** @type {Record<string, unknown>} */ (t);
  }
  return null;
}

/**
 * 模板 → 可入队 job 快照（不含 id/schedule/delivery，由 BFF 补齐）
 * @param {Record<string, unknown>} template
 * @param {{ topicId?: string, name?: string, id?: string, schedule?: string, scope?: "user"|"base", managedBy?: "user"|"base", visibility?: "normal"|"maintenance" }} [opts]
 */
export function templateToJobSnapshot(template, opts = {}) {
  const tplId = String(template.id || "template");
  const kind = template.kind || "workflow";
  const isScript = kind === "script";
  const exec = isScript ? "script" : "agent";
  const scriptPath = isScript ? String(template.scriptPath || "").trim() || undefined : undefined;
  const skillPaths = !isScript && Array.isArray(template.skillPaths)
    ? template.skillPaths.map(String).filter(Boolean)
    : undefined;
  return {
    id: opts.id || `from-${tplId}`,
    name: opts.name || String(template.name || tplId),
    kind,
    type: template.type || "other",
    exec: isScript ? undefined : exec,
    scriptPath,
    packId: template.packId || null,
    agentId: !isScript ? template.agentId || undefined : undefined,
    continue: template.continue === true,
    topicId: opts.topicId || template.topicId || null,
    prompt: isScript ? "" : String(template.prompt || ""),
    enabled: true,
    schedule: opts.schedule || template.schedule || "0 4 * * *",
    maxRetries: template.maxRetries ?? 3,
    timeoutMs: template.timeoutMs ?? null,
    sessionMode: isScript ? undefined : template.sessionMode || "new",
    sessionId: isScript ? undefined : template.sessionId || undefined,
    skillPaths,
    supervisor: !isScript && template.supervisor && typeof template.supervisor === "object"
      ? { enabled: template.supervisor.enabled === true }
      : undefined,
    notification: template.notification && typeof template.notification === "object"
      ? { ...template.notification }
      : undefined,
    _fromTemplate: tplId,
    sourceTemplateId: tplId,
    scope: opts.scope || "user",
    managedBy: opts.managedBy || (opts.scope === "base" ? "base" : "user"),
    visibility: opts.visibility || (opts.scope === "base" ? "maintenance" : "normal"),
    baseProtection: opts.scope === "base",
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} templateId
 * @param {{ topicId?: string }} [opts]
 */
export function jobSnapshotFromTemplate(blendHeartRoot, templateId, opts = {}) {
  const tpl = resolveTemplate(blendHeartRoot, templateId);
  if (!tpl) return { ok: false, code: "template_not_found", templateId };
  return { ok: true, snapshot: templateToJobSnapshot(tpl, opts) };
}

/**
 * @param {unknown} v
 */
function yamlScalar(v) {
  if (v == null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return String(v);
  const s = String(v);
  if (/[:#\[\]{}|>&*!%@`,]/.test(s) || /^\s/.test(s) || /\s$/.test(s)) {
    return JSON.stringify(s);
  }
  return s;
}

/**
 * @param {Record<string, unknown>} tpl
 */
function formatTemplateYamlBlock(tpl) {
  const lines = ["  - id: " + yamlScalar(tpl.id)];
  for (const key of [
    "name",
    "desc",
    "kind",
    "type",
    "packId",
    "continue",
    "agentId",
    "exec",
    "scriptPath",
    "schedule",
    "maxRetries",
    "timeoutMs",
    "sessionMode",
    "sessionId",
    "scope",
    "distribution",
    "reviewStatus",
    "sourceTemplateId",
    "lineageId",
    "visibility",
    "promotedFromId",
    "promotedToId",
    "promotionStatus",
    "promotedAt",
    "copiedFromVersion",
  ]) {
    if (!(key in tpl) || tpl[key] === undefined || tpl[key] === null || tpl[key] === "") continue;
    lines.push(`    ${key}: ${yamlScalar(tpl[key])}`);
  }
  if (tpl.supervisor && typeof tpl.supervisor === "object") {
    lines.push("    supervisor:");
    lines.push(`      enabled: ${tpl.supervisor.enabled === true ? "true" : "false"}`);
  }
  if (tpl.notification && typeof tpl.notification === "object") {
    lines.push("    notification:");
    for (const [key, value] of Object.entries(tpl.notification)) {
      if (value == null || typeof value === "object") continue;
      lines.push(`      ${key}: ${yamlScalar(value)}`);
    }
  }
  if (tpl.review && typeof tpl.review === "object") {
    const review = /** @type {Record<string, unknown>} */ (tpl.review);
    lines.push("    review:");
    for (const [key, value] of Object.entries(review)) {
      if (value == null || typeof value === "object") continue;
      lines.push(`      ${key}: ${yamlScalar(value)}`);
    }
  }
  if (Array.isArray(tpl.skillPaths) && tpl.skillPaths.length) {
    lines.push("    skillPaths:");
    for (const sp of tpl.skillPaths) lines.push("      - " + yamlScalar(sp));
  }
  if (tpl.prompt !== undefined && tpl.prompt !== null) {
    const p = String(tpl.prompt);
    if (p.includes("\n")) {
      lines.push("    prompt: |");
      for (const ln of p.split("\n")) lines.push("      " + ln);
    } else {
      lines.push(`    prompt: ${yamlScalar(p)}`);
    }
  }
  return lines;
}

/**
 * @param {{ version?: number, templates: Record<string, unknown>[] }} doc
 */
export function formatCustomTemplatesYaml(doc) {
  const lines = [`version: ${doc.version ?? 1}`, "", "templates:"];
  if (!doc.templates.length) lines.push("  []");
  else {
    for (const t of doc.templates) lines.push(...formatTemplateYamlBlock(t));
  }
  return lines.join("\n") + "\n";
}

/**
 * @param {string} blendHeartRoot
 */
function readCustomTemplatesDoc(blendHeartRoot) {
  return readTemplatesDoc(blendHeartRoot, CUSTOM_TEMPLATES_REL);
}

/**
 * @param {string} blendHeartRoot
 * @param {{ version?: number, templates: Record<string, unknown>[] }} doc
 */
export function writeCustomTemplatesDoc(blendHeartRoot, doc) {
  const abs = path.join(blendHeartRoot, CUSTOM_TEMPLATES_REL);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, formatCustomTemplatesYaml(doc), "utf8");
}

/**
 * @param {string} blendHeartRoot
 * @param {{ version?: number, templates: Record<string, unknown>[] }} doc
 */
export function writePlatformTemplatesDoc(blendHeartRoot, doc) {
  const abs = path.join(blendHeartRoot, PLATFORM_TEMPLATES_REL);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, formatCustomTemplatesYaml(doc), "utf8");
}

/**
 * 页面编辑底座模板（会随升级包分发，调用方需提示谨慎）。
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} tpl
 */
export function upsertPlatformTemplate(blendHeartRoot, tpl) {
  const id = String(tpl.id || "").trim();
  const validation = validateCustomTemplate(tpl);
  if (!validation.ok) return { ok: false, errors: validation.errors };
  for (const ct of listCustomTemplates(blendHeartRoot)) {
    if (String(ct.id) === id) {
      return { ok: false, errors: [{ code: "id_conflict_custom", message: "与自定义模板 ID 冲突" }] };
    }
  }
  const doc = readTemplatesDoc(blendHeartRoot, PLATFORM_TEMPLATES_REL);
  const normalized = {
    id,
    name: String(tpl.name || id),
    desc: tpl.desc ? String(tpl.desc) : undefined,
    kind: tpl.kind || "workflow",
    type: tpl.type || "other",
    packId: tpl.kind === "workflow" ? tpl.packId || undefined : undefined,
    agentId: tpl.kind === "prompt" ? tpl.agentId || "build" : undefined,
    exec: undefined,
    scriptPath: tpl.kind === "script" && tpl.scriptPath ? String(tpl.scriptPath) : undefined,
    continue: tpl.continue === true ? true : undefined,
    prompt: tpl.kind === "script" ? undefined : String(tpl.prompt || ""),
    schedule: tpl.schedule ? String(tpl.schedule) : undefined,
    maxRetries: tpl.maxRetries != null ? Number(tpl.maxRetries) : undefined,
    timeoutMs: tpl.timeoutMs != null ? tpl.timeoutMs : undefined,
    sessionMode: tpl.kind === "script" ? undefined : tpl.sessionMode ? String(tpl.sessionMode) : undefined,
    sessionId: tpl.kind === "script" ? undefined : tpl.sessionId ? String(tpl.sessionId) : undefined,
    skillPaths:
      tpl.kind === "prompt" && Array.isArray(tpl.skillPaths)
        ? tpl.skillPaths.map(String).filter(Boolean)
        : undefined,
    supervisor: tpl.kind === "script" ? undefined : tpl.supervisor && typeof tpl.supervisor === "object" ? { enabled: tpl.supervisor.enabled === true } : undefined,
    notification: tpl.notification && typeof tpl.notification === "object" ? { ...tpl.notification } : undefined,
    scope: "base",
    distribution: "git",
    reviewStatus: TEMPLATE_REVIEW_STATES.has(String(tpl.reviewStatus)) ? String(tpl.reviewStatus) : "pending",
    sourceTemplateId: tpl.sourceTemplateId ? String(tpl.sourceTemplateId) : undefined,
    lineageId: tpl.lineageId ? String(tpl.lineageId) : id,
    visibility: tpl.visibility === "maintenance" || tpl.type === "system-maintenance" ? "maintenance" : "normal",
    promotedFromId: tpl.promotedFromId ? String(tpl.promotedFromId) : undefined,
    promotionStatus: tpl.promotionStatus ? String(tpl.promotionStatus) : undefined,
    review: tpl.review && typeof tpl.review === "object" ? { ...tpl.review } : undefined,
  };
  const idx = doc.templates.findIndex((t) => String(t.id) === id);
  if (idx >= 0) doc.templates[idx] = normalized;
  else doc.templates.push(normalized);
  writePlatformTemplatesDoc(blendHeartRoot, doc);
  return { ok: true, template: normalizeTemplateRecord(normalized, "platform") };
}

/**
 * @param {Record<string, unknown>} tpl
 */
export function validateCustomTemplate(tpl) {
  /** @type {{ code: string, message: string }[]} */
  const errors = [];
  const id = String(tpl.id || "").trim();
  if (!id) errors.push({ code: "id_required", message: "id 必填" });
  if (!/^[a-z][a-z0-9-]*$/i.test(id)) {
    errors.push({ code: "id_invalid", message: "id 仅允许字母数字连字符" });
  }
  if (!String(tpl.name || "").trim()) errors.push({ code: "name_required", message: "name 必填" });
  const kind = String(tpl.kind || "workflow");
  if (kind !== "workflow" && kind !== "prompt" && kind !== "script") {
    errors.push({ code: "kind_invalid", message: "kind 须 workflow、prompt 或 script" });
  }
  if (kind !== "script" && !String(tpl.prompt || "").trim()) {
    errors.push({ code: "prompt_required", message: "prompt 必填" });
  }
  if (kind === "workflow" && !String(tpl.packId || "").trim()) {
    errors.push({ code: "packId_required", message: "workflow 须 packId" });
  }
  if (kind === "prompt" && !String(tpl.agentId || "").trim()) {
    errors.push({ code: "agentId_required", message: "prompt 须 agentId" });
  }
  if (kind === "script" && !String(tpl.scriptPath || "").trim()) {
    errors.push({ code: "scriptPath_required", message: "脚本任务须填写脚本路径" });
  }
  if (String(tpl.exec || "agent") === "script" && kind !== "script") {
    errors.push({ code: "exec_script_kind", message: "script 执行仅用于脚本任务（kind=script）" });
  }
  const forbidden = ["topicId", "delivery", "enabled"];
  for (const k of forbidden) {
    if (k in tpl && tpl[k] != null && tpl[k] !== "") {
      errors.push({ code: "field_forbidden", message: `模板不可含 ${k}` });
    }
  }
  if (tpl.sessionMode && !["new", "bind"].includes(String(tpl.sessionMode))) {
    errors.push({ code: "sessionMode_invalid", message: "sessionMode 须 new 或 bind" });
  }
  return { ok: errors.length === 0, errors };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} id
 */
export function getCustomTemplate(blendHeartRoot, id) {
  return listCustomTemplates(blendHeartRoot).find((t) => String(t.id) === id) || null;
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} tpl
 */
export function upsertCustomTemplate(blendHeartRoot, tpl) {
  const id = String(tpl.id || "").trim();
  const validation = validateCustomTemplate(tpl);
  if (!validation.ok) return { ok: false, errors: validation.errors };

  for (const pt of listPlatformTemplates(blendHeartRoot)) {
    if (String(pt.id) === id) {
      return { ok: false, errors: [{ code: "id_conflict_platform", message: "与底座模板 ID 冲突" }] };
    }
  }

  const doc = readCustomTemplatesDoc(blendHeartRoot);
  const normalized = {
    id,
    name: String(tpl.name || id),
    desc: tpl.desc ? String(tpl.desc) : undefined,
    kind: tpl.kind || "workflow",
    type: tpl.type || "other",
    packId: tpl.kind === "workflow" ? tpl.packId || undefined : undefined,
    agentId: tpl.kind === "prompt" ? tpl.agentId || "build" : undefined,
    exec: undefined,
    scriptPath: tpl.kind === "script" && tpl.scriptPath ? String(tpl.scriptPath) : undefined,
    continue: tpl.continue === true ? true : undefined,
    prompt: tpl.kind === "script" ? undefined : String(tpl.prompt || ""),
    schedule: tpl.schedule ? String(tpl.schedule) : undefined,
    maxRetries: tpl.maxRetries != null ? Number(tpl.maxRetries) : undefined,
    timeoutMs: tpl.timeoutMs != null ? tpl.timeoutMs : undefined,
    sessionMode: tpl.kind === "script" ? undefined : tpl.sessionMode ? String(tpl.sessionMode) : undefined,
    sessionId: tpl.kind === "script" ? undefined : tpl.sessionId ? String(tpl.sessionId) : undefined,
    skillPaths:
      tpl.kind === "prompt" && Array.isArray(tpl.skillPaths)
        ? tpl.skillPaths.map(String).filter(Boolean)
        : undefined,
    supervisor: tpl.kind === "script" ? undefined : tpl.supervisor && typeof tpl.supervisor === "object"
      ? { enabled: tpl.supervisor.enabled === true }
      : undefined,
    notification: tpl.notification && typeof tpl.notification === "object" ? { ...tpl.notification } : undefined,
    scope: "user",
    distribution: "local",
    reviewStatus: "none",
    sourceTemplateId: tpl.sourceTemplateId ? String(tpl.sourceTemplateId) : undefined,
    lineageId: tpl.lineageId ? String(tpl.lineageId) : id,
    visibility: "normal",
    promotedToId: tpl.promotedToId ? String(tpl.promotedToId) : undefined,
    promotionStatus: tpl.promotionStatus ? String(tpl.promotionStatus) : undefined,
    promotedAt: tpl.promotedAt ? String(tpl.promotedAt) : undefined,
    copiedFromVersion: tpl.copiedFromVersion ? String(tpl.copiedFromVersion) : undefined,
  };
  const idx = doc.templates.findIndex((t) => String(/** @type {any} */ (t).id) === id);
  if (idx >= 0) doc.templates[idx] = normalized;
  else doc.templates.push(normalized);
  writeCustomTemplatesDoc(blendHeartRoot, doc);
  return { ok: true, template: normalizeTemplateRecord(normalized, "custom") };
}

function allocateTemplateId(prefix, existing) {
  const set = new Set(existing.map((item) => String(item.id)));
  const base = `${prefix}-${Date.now().toString(36).slice(-7)}`;
  if (!set.has(base)) return base;
  for (let n = 2; n < 100; n++) {
    const id = `${base}-${n}`;
    if (!set.has(id)) return id;
  }
  return `${base}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 用户模板升级为待人工审核的底座模板；重复调用返回同一候选。 */
export function promoteCustomTemplate(blendHeartRoot, id) {
  const customDoc = readCustomTemplatesDoc(blendHeartRoot);
  const index = customDoc.templates.findIndex((item) => String(/** @type {any} */ (item).id) === String(id));
  if (index < 0) return { ok: false, error: "template_not_found", message: "用户模板不存在" };
  const original = normalizeTemplateRecord(/** @type {Record<string, unknown>} */ (customDoc.templates[index]), "custom");
  if (original.promotedToId) {
    const candidate = listPlatformTemplates(blendHeartRoot).find((item) => String(item.id) === String(original.promotedToId));
    if (candidate) return { ok: true, created: false, template: candidate, source: original };
  }
  const platformDoc = readTemplatesDoc(blendHeartRoot, PLATFORM_TEMPLATES_REL);
  const candidateId = allocateTemplateId(`base-${String(original.id).replace(/[^a-zA-Z0-9-]/g, "-")}`, platformDoc.templates);
  const candidate = {
    ...original,
    id: candidateId,
    source: undefined,
    scope: "base",
    distribution: "git",
    reviewStatus: "pending",
    sourceTemplateId: String(original.id),
    lineageId: original.lineageId || String(original.id),
    visibility: original.type === "system-maintenance" ? "maintenance" : "normal",
    promotedFromId: String(original.id),
    review: undefined,
  };
  delete candidate.source;
  platformDoc.templates.push(candidate);
  writePlatformTemplatesDoc(blendHeartRoot, platformDoc);
  customDoc.templates[index] = {
    ...customDoc.templates[index],
    promotedToId: candidateId,
    promotionStatus: "promoted",
    promotedAt: new Date().toISOString(),
  };
  writeCustomTemplatesDoc(blendHeartRoot, customDoc);
  return { ok: true, created: true, template: normalizeTemplateRecord(candidate, "platform"), source: normalizeTemplateRecord(customDoc.templates[index], "custom") };
}

/** 底座模板复制为独立用户模板。 */
export function copyPlatformTemplateToCustom(blendHeartRoot, id) {
  const source = listPlatformTemplates(blendHeartRoot).find((item) => String(item.id) === String(id));
  if (!source) return { ok: false, error: "template_not_found", message: "底座模板不存在" };
  const customDoc = readCustomTemplatesDoc(blendHeartRoot);
  const copyId = allocateTemplateId("tpl", customDoc.templates);
  const copy = {
    ...source,
    id: copyId,
    scope: "user",
    distribution: "local",
    reviewStatus: "none",
    sourceTemplateId: String(source.id),
    lineageId: source.lineageId || String(source.id),
    visibility: "normal",
    copiedFromVersion: source.review?.at || null,
    promotedToId: undefined,
    promotionStatus: undefined,
    review: undefined,
  };
  delete copy.source;
  customDoc.templates.push(copy);
  writeCustomTemplatesDoc(blendHeartRoot, customDoc);
  return { ok: true, created: true, template: normalizeTemplateRecord(copy, "custom"), source };
}

/** 人工审核只改本地模板状态和记录，不执行 Git。 */
export function reviewPlatformTemplate(blendHeartRoot, id, status, note = "") {
  const nextStatus = String(status || "").trim();
  if (!new Set(["published", "rejected"]).has(nextStatus)) {
    return { ok: false, error: "invalid_review_status", message: "审核状态只能是通过或驳回" };
  }
  const doc = readTemplatesDoc(blendHeartRoot, PLATFORM_TEMPLATES_REL);
  const index = doc.templates.findIndex((item) => String(/** @type {any} */ (item).id) === String(id));
  if (index < 0) return { ok: false, error: "template_not_found", message: "底座模板不存在" };
  const current = normalizeTemplateRecord(/** @type {Record<string, unknown>} */ (doc.templates[index]), "platform");
  const normalizedNote = String(note || "").trim();
  if (current.reviewStatus === nextStatus && String(current.review?.note || "") === normalizedNote) {
    return { ok: true, changed: false, gitAction: "manual", template: current };
  }
  const review = {
    status: nextStatus,
    note: normalizedNote,
    at: new Date().toISOString(),
  };
  const history = Array.isArray(current.reviewHistory) ? [...current.reviewHistory, review] : [review];
  doc.templates[index] = { ...doc.templates[index], reviewStatus: nextStatus, review, reviewHistory: history };
  writePlatformTemplatesDoc(blendHeartRoot, doc);
  return { ok: true, gitAction: "manual", template: normalizeTemplateRecord(doc.templates[index], "platform") };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} id
 */
export function deleteCustomTemplate(blendHeartRoot, id) {
  const doc = readCustomTemplatesDoc(blendHeartRoot);
  const before = doc.templates.length;
  doc.templates = doc.templates.filter((t) => String(/** @type {any} */ (t).id) !== id);
  if (doc.templates.length === before) return { ok: false, code: "template_not_found", id };
  writeCustomTemplatesDoc(blendHeartRoot, doc);
  return { ok: true };
}

/**
 * 删除底座模板（随升级包分发，调用方需提示谨慎）。
 * @param {string} blendHeartRoot
 * @param {string} id
 */
export function deletePlatformTemplate(blendHeartRoot, id) {
  const doc = readTemplatesDoc(blendHeartRoot, PLATFORM_TEMPLATES_REL);
  const before = doc.templates.length;
  doc.templates = doc.templates.filter((t) => String(/** @type {any} */ (t).id) !== id);
  if (doc.templates.length === before) return { ok: false, code: "template_not_found", id };
  writePlatformTemplatesDoc(blendHeartRoot, doc);
  return { ok: true };
}
