import fs from "node:fs";
import path from "node:path";
import { parsePackYaml } from "./bh-pack-mount-lib.js";
import { listAllTemplates } from "./bh-batch-templates-lib.js";
import { listJobs } from "./bh-batch-jobs-lib.js";
import { listAllRunsFull } from "./bh-batch-runs-lib.js";

export const WORK_TYPES_REL = "registry/work-types.yaml";
export const CUSTOM_WORK_TYPES_REL = "control/work-types.yaml";

function readYamlDoc(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  try { return parsePackYaml(fs.readFileSync(abs, "utf8")); } catch { return null; }
}

function parseLegacyFlowTypes(text) {
  return [...String(text || "").matchAll(/^\s*-\s*\{([^}]+)\}/gm)].map((m) => {
    const out = {};
    for (const part of m[1].split(/,\s*/)) {
      const i = part.indexOf(":");
      if (i < 0) continue;
      const k = part.slice(0, i).trim();
      let v = part.slice(i + 1).trim().replace(/^['\"]|['\"]$/g, "");
      out[k] = v === "null" ? null : v === "true" ? true : v === "false" ? false : /^\d+$/.test(v) ? Number(v) : v;
    }
    return out;
  });
}

function normalizeStoredType(type, source) {
  const item = type && typeof type === "object" ? { ...type } : {};
  const id = String(item.id || "").trim();
  if (!id) return null;
  return {
    ...item,
    id,
    label: String(item.label || item.name || id).trim(),
    parentId: item.parentId == null || String(item.parentId).trim() === "" ? null : String(item.parentId).trim(),
    selectable: item.selectable !== false,
    enabled: item.enabled !== false,
    sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : 100,
    source: source || item.source || "builtin",
  };
}

/** 读取不可被用户配置覆盖的底座类型。 */
export function loadBuiltinWorkTypes(root) {
  const abs = path.join(root, WORK_TYPES_REL);
  try {
    const text = fs.readFileSync(abs, "utf8");
    const doc = readYamlDoc(root, WORK_TYPES_REL);
    const rows = Array.isArray(doc?.types) && doc.types.length && doc.types.every((type) => type && typeof type === "object" && type.id)
      ? doc.types
      : parseLegacyFlowTypes(text);
    return rows.map((t) => normalizeStoredType(t, "builtin")).filter(Boolean);
  } catch { return []; }
}

/** 读取用户在控制台维护的扩展类型。 */
export function loadCustomWorkTypes(root) {
  const doc = readYamlDoc(root, CUSTOM_WORK_TYPES_REL);
  const rows = Array.isArray(doc?.types) ? doc.types : [];
  return rows.map((t) => normalizeStoredType(t, "custom")).filter(Boolean);
}

/** 内置类型 + 用户扩展类型，保持旧调用方只需读 loadWorkTypes。 */
export function loadWorkTypes(root) {
  const builtins = loadBuiltinWorkTypes(root);
  const ids = new Set(builtins.map((t) => String(t.id)));
  const customs = loadCustomWorkTypes(root).filter((t) => {
    if (ids.has(String(t.id))) return false;
    ids.add(String(t.id));
    return true;
  });
  return [...builtins, ...customs];
}

export function getWorkType(root, id) { return loadWorkTypes(root).find((t) => String(t.id) === String(id)) || null; }

export function normalizeType(record) {
  const raw = record?.type;
  return raw == null || String(raw).trim() === "" ? "other" : String(raw).trim();
}

export function typeLabel(root, record) {
  const id = normalizeType(record);
  const t = getWorkType(root, id);
  return t ? String(t.label) : id === "other" ? "其他" : `其他（原类型：${id}）`;
}

export function matchesType(root, record, filter) {
  if (!filter || filter === "all") return true;
  const id = normalizeType(record);
  if (filter === "other") return id === "other" || !getWorkType(root, id);
  if (id === filter) return true;
  let cur = getWorkType(root, id);
  const seen = new Set();
  while (cur?.parentId && !seen.has(String(cur.id))) {
    seen.add(String(cur.id));
    if (String(cur.parentId) === filter) return true;
    cur = getWorkType(root, cur.parentId);
  }
  return false;
}

export function workTypeTree(root) {
  const types = loadWorkTypes(root);
  const byParent = new Map();
  for (const type of types) {
    const key = type.parentId == null ? "" : String(type.parentId);
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(type);
  }
  const sort = (rows) => [...rows].sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0) || String(a.label).localeCompare(String(b.label), "zh-CN"));
  const build = (parent) => ({ ...parent, children: sort(byParent.get(String(parent.id)) || []).map((child) => build(child)) });
  return sort(byParent.get("") || []).map(build);
}

function yamlScalar(value) {
  if (value == null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  const text = String(value);
  if (/[:#\[\]{}|>&*!%@`,]/.test(text) || /^\s|\s$/.test(text)) return JSON.stringify(text);
  return text;
}

function formatCustomTypesYaml(types) {
  const lines = ["# control/work-types.yaml · 控制台维护的自定义工作类型", "version: 1", "", "types:"];
  if (!types.length) return `${lines.join("\n")}\n  []\n`;
  for (const type of types) {
    lines.push(`  - id: ${yamlScalar(type.id)}`);
    lines.push(`    label: ${yamlScalar(type.label)}`);
    lines.push(`    parentId: ${yamlScalar(type.parentId)}`);
    lines.push(`    selectable: ${type.selectable !== false}`);
    lines.push(`    enabled: ${type.enabled !== false}`);
    lines.push(`    sortOrder: ${Number(type.sortOrder || 100)}`);
    if (type.description) lines.push(`    description: ${yamlScalar(type.description)}`);
  }
  return `${lines.join("\n")}\n`;
}

function saveCustomWorkTypes(root, types) {
  const abs = path.join(root, CUSTOM_WORK_TYPES_REL);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, formatCustomTypesYaml(types), "utf8");
  try { fs.renameSync(tmp, abs); } catch {
    fs.copyFileSync(tmp, abs);
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
  return abs;
}

function validateTypeLabel(label) {
  const value = String(label || "").trim();
  if (!value) return { ok: false, error: "label_required", message: "类型名称不能为空" };
  if (value.length > 30) return { ok: false, error: "label_too_long", message: "类型名称不能超过 30 个字" };
  return { ok: true, value };
}

function makeCustomId() { return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; }

function hasDescendant(root, ancestorId, candidateId) {
  let cur = getWorkType(root, candidateId);
  const seen = new Set();
  while (cur?.parentId && !seen.has(String(cur.id))) {
    seen.add(String(cur.id));
    if (String(cur.parentId) === String(ancestorId)) return true;
    cur = getWorkType(root, cur.parentId);
  }
  return false;
}

export function createCustomWorkType(root, input = {}) {
  const labelResult = validateTypeLabel(input.label || input.name);
  if (!labelResult.ok) return labelResult;
  const parentId = input.parentId == null || String(input.parentId).trim() === "" ? null : String(input.parentId).trim();
  const all = loadWorkTypes(root);
  if (parentId && !all.some((t) => String(t.id) === parentId)) return { ok: false, error: "parent_not_found", message: "上级分类不存在" };
  if (all.some((t) => String(t.parentId || "") === String(parentId || "") && String(t.label) === labelResult.value)) return { ok: false, error: "duplicate_label", message: "同一层级下已有同名类型" };
  const siblings = all.filter((t) => String(t.parentId || "") === String(parentId || ""));
  const type = {
    id: makeCustomId(), label: labelResult.value, parentId,
    selectable: input.selectable !== false, enabled: input.enabled !== false,
    sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : (siblings.length + 1) * 10,
    description: String(input.description || "").trim() || undefined, source: "custom",
  };
  saveCustomWorkTypes(root, [...loadCustomWorkTypes(root), type]);
  return { ok: true, type };
}

export function updateCustomWorkType(root, id, patch = {}) {
  const targetId = String(id || "").trim();
  if (loadBuiltinWorkTypes(root).some((t) => String(t.id) === targetId)) return { ok: false, error: "builtin_type", message: "内置类型不能修改" };
  const custom = loadCustomWorkTypes(root);
  const index = custom.findIndex((t) => String(t.id) === targetId);
  if (index < 0) return { ok: false, error: "not_found", message: "类型不存在" };
  const current = custom[index];
  const next = { ...current };
  if (patch.label != null || patch.name != null) {
    const result = validateTypeLabel(patch.label ?? patch.name);
    if (!result.ok) return result;
    next.label = result.value;
  }
  if (patch.parentId !== undefined) {
    const parentId = patch.parentId == null || String(patch.parentId).trim() === "" ? null : String(patch.parentId).trim();
    if (parentId === targetId || (parentId && hasDescendant(root, targetId, parentId))) return { ok: false, error: "invalid_parent", message: "不能把类型移动到自己或子类型下" };
    if (parentId && !getWorkType(root, parentId)) return { ok: false, error: "parent_not_found", message: "上级分类不存在" };
    next.parentId = parentId;
  }
  if (patch.enabled !== undefined) next.enabled = patch.enabled !== false;
  if (patch.selectable !== undefined) next.selectable = patch.selectable !== false;
  if (patch.sortOrder !== undefined && Number.isFinite(Number(patch.sortOrder))) next.sortOrder = Number(patch.sortOrder);
  if (patch.description !== undefined) next.description = String(patch.description || "").trim() || undefined;
  if (custom.some((t, i) => i !== index && String(t.parentId || "") === String(next.parentId || "") && String(t.label) === next.label)) return { ok: false, error: "duplicate_label", message: "同一层级下已有同名类型" };
  custom[index] = next;
  saveCustomWorkTypes(root, custom);
  return { ok: true, type: next };
}

function readNotificationRows(root) {
  const abs = path.join(root, "control/notifications/messages.json");
  if (!fs.existsSync(abs)) return [];
  try {
    const doc = JSON.parse(fs.readFileSync(abs, "utf8"));
    return Array.isArray(doc?.messages) ? doc.messages.filter((row) => !row.deletedAt) : [];
  } catch { return []; }
}

function recordsForUsage(root) {
  const templates = listAllTemplates(root);
  const jobs = listJobs(root);
  const runs = listAllRunsFull(root);
  const messages = readNotificationRows(root);
  return { templates: [...templates.platform, ...templates.custom], jobs, runs, messages };
}

function buildTypeContext(root) {
  const types = loadWorkTypes(root);
  const byId = new Map(types.map((type) => [String(type.id), type]));
  const isInTree = (targetId, value) => {
    const type = String(value || "");
    if (targetId === "other") return type === "other" || !byId.has(type);
    if (type === targetId) return true;
    let current = byId.get(type);
    const seen = new Set();
    while (current?.parentId && !seen.has(String(current.id))) {
      seen.add(String(current.id));
      if (String(current.parentId) === targetId) return true;
      current = byId.get(String(current.parentId));
    }
    return false;
  };
  return { types, byId, isInTree };
}

function isUsageMatch(root, targetId, record, context = buildTypeContext(root)) {
  const type = normalizeType(record);
  return context.isInTree(String(targetId), type);
}

export function getWorkTypeUsage(root, id) {
  const targetId = String(id || "").trim();
  const rows = recordsForUsage(root);
  const context = buildTypeContext(root);
  const usage = {};
  for (const [key, list] of Object.entries(rows)) usage[key] = list.filter((row) => isUsageMatch(root, targetId, row, context)).length;
  usage.total = Object.values(usage).reduce((sum, count) => sum + count, 0);
  return usage;
}

export function listWorkTypeUsage(root) {
  const context = buildTypeContext(root);
  const rows = recordsForUsage(root);
  return Object.fromEntries(context.types.map((type) => {
    const usage = {};
    for (const [key, list] of Object.entries(rows)) usage[key] = list.filter((row) => isUsageMatch(root, type.id, row, context)).length;
    usage.total = Object.values(usage).reduce((sum, count) => sum + count, 0);
    return [String(type.id), usage];
  }));
}

export function deleteCustomWorkType(root, id) {
  const targetId = String(id || "").trim();
  const builtIn = loadBuiltinWorkTypes(root).some((t) => String(t.id) === targetId);
  if (targetId === "other") return { ok: false, error: "protected_type", message: "“其他”是兼容兜底类型，不能删除" };
  if (builtIn) return { ok: false, error: "builtin_type", message: "内置类型不能删除" };
  const custom = loadCustomWorkTypes(root);
  if (!custom.some((t) => String(t.id) === targetId)) return { ok: false, error: "not_found", message: "类型不存在" };
  const children = loadWorkTypes(root).filter((t) => String(t.parentId || "") === targetId);
  const usage = getWorkTypeUsage(root, targetId);
  if (children.length || usage.total > 0) return {
    ok: false, error: "type_in_use",
    message: children.length ? "该类型下还有子类型，不能删除" : "该类型已有绑定，不能删除",
    usage, children: children.map((t) => ({ id: t.id, label: t.label })),
  };
  saveCustomWorkTypes(root, custom.filter((t) => String(t.id) !== targetId));
  return { ok: true, id: targetId };
}
