/**
 * 跑批任务模板 — platform-templates.yaml + templates.yaml
 */
import fs from "node:fs";
import path from "node:path";
import { parsePackYaml } from "./bh-pack-mount-lib.js";

export const PLATFORM_TEMPLATES_REL = "control/batch/platform-templates.yaml";
export const CUSTOM_TEMPLATES_REL = "control/batch/templates.yaml";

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
    ...t,
    source: "platform",
  }));
}

/**
 * @param {string} blendHeartRoot
 */
export function listCustomTemplates(blendHeartRoot) {
  return readTemplatesDoc(blendHeartRoot, CUSTOM_TEMPLATES_REL).templates.map((t) => ({
    ...t,
    source: "custom",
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
 * @param {{ topicId?: string, name?: string, id?: string, schedule?: string }} [opts]
 */
export function templateToJobSnapshot(template, opts = {}) {
  const tplId = String(template.id || "template");
  const skillPaths = Array.isArray(template.skillPaths)
    ? template.skillPaths.map(String).filter(Boolean)
    : undefined;
  return {
    id: opts.id || `from-${tplId}`,
    name: opts.name || String(template.name || tplId),
    kind: template.kind || "workflow",
    exec: "agent",
    packId: template.packId || null,
    agentId: template.agentId || undefined,
    continue: template.continue === true,
    topicId: opts.topicId || template.topicId || null,
    prompt: String(template.prompt || ""),
    enabled: true,
    schedule: opts.schedule || template.schedule || "0 4 * * *",
    maxRetries: template.maxRetries ?? 3,
    timeoutMs: template.timeoutMs ?? null,
    sessionMode: template.sessionMode || "new",
    sessionId: template.sessionId || undefined,
    skillPaths,
    _fromTemplate: tplId,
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
    "packId",
    "continue",
    "agentId",
    "schedule",
    "maxRetries",
    "timeoutMs",
    "sessionMode",
    "sessionId",
  ]) {
    if (!(key in tpl) || tpl[key] === undefined || tpl[key] === null || tpl[key] === "") continue;
    lines.push(`    ${key}: ${yamlScalar(tpl[key])}`);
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
  if (kind !== "workflow" && kind !== "prompt") {
    errors.push({ code: "kind_invalid", message: "kind 须 workflow 或 prompt" });
  }
  if (!String(tpl.prompt || "").trim()) errors.push({ code: "prompt_required", message: "prompt 必填" });
  if (kind === "workflow" && !String(tpl.packId || "").trim()) {
    errors.push({ code: "packId_required", message: "workflow 须 packId" });
  }
  if (kind === "prompt" && !String(tpl.agentId || "").trim()) {
    errors.push({ code: "agentId_required", message: "prompt 须 agentId" });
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
    packId: tpl.kind === "prompt" ? undefined : tpl.packId || undefined,
    agentId: tpl.kind === "prompt" ? tpl.agentId || "build" : undefined,
    continue: tpl.continue === true ? true : undefined,
    prompt: String(tpl.prompt || ""),
    schedule: tpl.schedule ? String(tpl.schedule) : undefined,
    maxRetries: tpl.maxRetries != null ? Number(tpl.maxRetries) : undefined,
    timeoutMs: tpl.timeoutMs != null ? tpl.timeoutMs : undefined,
    sessionMode: tpl.sessionMode ? String(tpl.sessionMode) : undefined,
    sessionId: tpl.sessionId ? String(tpl.sessionId) : undefined,
    skillPaths: Array.isArray(tpl.skillPaths)
      ? tpl.skillPaths.map(String).filter(Boolean)
      : undefined,
  };
  const idx = doc.templates.findIndex((t) => String(/** @type {any} */ (t).id) === id);
  if (idx >= 0) doc.templates[idx] = normalized;
  else doc.templates.push(normalized);
  writeCustomTemplatesDoc(blendHeartRoot, doc);
  return { ok: true, template: { ...normalized, source: "custom" } };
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
