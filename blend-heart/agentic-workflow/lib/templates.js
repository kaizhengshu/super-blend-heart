/**
 * 团队流程模板：解析 / 校验 / 预览 / 应用（git 管理，应用内不审批）。
 * 零依赖、不 import BH 内部：自带 YAML 子集解析器（仅覆盖本模块模板 schema）。
 *
 * 数据隔离与分发（多用户）：
 * - 公用模板 = 团队级：blend-heart/agentic-workflow/templates/missions/（git 管理，负责人合并发布）；
 * - 个人模板 = 用户级：~/.config/blend-heart/superagent/templates/missions/（按来源区分，不进 BH）；
 * - 模板源随实例化记录（template.source），复盘沉淀默认落个人、人审后提升为团队。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validatePlan } from "./engine.js";
import { MODULE_ROOT } from "./state.js";

export const TEMPLATES_DIR = path.join(MODULE_ROOT, "templates", "missions");
export const USER_CONFIG_ROOT = process.env.BLEND_HEART_USER_CONFIG || process.env.BH_CONFIG_HOME || path.join(os.homedir(), ".config", "blend-heart");
export const PERSONAL_TEMPLATES_DIR = path.join(USER_CONFIG_ROOT, "superagent", "templates", "missions");

/** 把 `key: |` 块标量折成双引号单行字符串（JSON 转义），再交给子集解析器 */
export function unfoldBlockScalars(text) {
  const lines = String(text).split(/\r\n|\n|\r/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/^(\s*)([^:#][^:]*):\s*\|-?\s*$/);
    if (!m) { out.push(line); continue; }
    const indent = m[1].length;
    const chunks = [];
    while (i + 1 < lines.length) {
      const next = lines[i + 1];
      const nindent = next.match(/^ */)[0].length;
      if (!next.trim()) { chunks.push(""); i++; continue; }
      if (nindent <= indent) break;
      chunks.push(next.slice(indent));
      i++;
    }
    out.push(`${m[1]}${m[2]}: ${JSON.stringify(chunks.join("\n"))}`);
  }
  return out.join("\n");
}

/** YAML 子集（map/list/标量/内联数组/引号/注释），移植自 BH pack 解析器语义 */
export function parseYamlSubset(text) {
  const lines = String(text).split(/\r\n|\n|\r/);
  const stack = [{ indent: -1, value: {}, type: "map" }];

  const stripInlineComment = (raw) => {
    const s = String(raw);
    let inSingle = false, inDouble = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "'" && !inDouble) inSingle = !inSingle;
      else if (c === '"' && !inSingle) inDouble = !inDouble;
      else if (c === "#" && !inSingle && !inDouble) {
        if (i === 0 || /\s/.test(s[i - 1])) return s.slice(0, i).trimEnd();
      }
    }
    return s;
  };
  const parseScalar = (raw) => {
    const s = stripInlineComment(String(raw)).trim();
    if (!s || s === "null" || s === "~") return null;
    if (s === "{}") return {};
    if (s === "[]") return [];
    if (s === "true") return true;
    if (s === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    if (s.startsWith('"') && s.endsWith('"')) {
      try { const v = JSON.parse(s); if (typeof v === "string") return v; } catch { /* fallthrough */ }
      return s.slice(1, -1);
    }
    if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
    if (s.startsWith("[") && s.endsWith("]")) {
      const inner = s.slice(1, -1).trim();
      if (!inner) return [];
      return inner.split(",").map((x) => x.trim().replace(/^["']|["']$/g, ""));
    }
    return s;
  };
  /** 空值容器：看下一行内容决定 map 还是 list */
  const lookaheadIsList = (i, indent) => {
    for (let j = i + 1; j < lines.length; j++) {
      const t = lines[j];
      if (!t.trim() || /^\s*#/.test(t)) continue;
      const nind = t.match(/^ */)[0].length;
      if (nind <= indent) return false;
      return t.trim().startsWith("- ");
    }
    return false;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.match(/^ */)[0].length;
    const trimmed = line.trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1];

    if (trimmed.startsWith("- ")) {
      const rest = trimmed.slice(2).trim();
      if (parent.type !== "list") continue;
      const ci = rest.indexOf(":");
      const isSep = ci >= 0 && (ci === rest.length - 1 || /\s/.test(rest[ci + 1]));
      if (ci > 0 && isSep && !rest.startsWith("[") && !rest.startsWith("{") && !rest.startsWith('"') && !rest.startsWith("'")) {
        const child = {};
        parent.value.push(child);
        stack.push({ indent, value: child, type: "map" });
        let key = rest.slice(0, ci).trim();
        if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1);
        const val = rest.slice(ci + 1).trim();
        child[key] = val ? parseScalar(val) : null;
      } else {
        parent.value.push(parseScalar(rest));
      }
      continue;
    }

    const ci = trimmed.indexOf(":");
    const isSep = ci >= 0 && (ci === trimmed.length - 1 || /\s/.test(trimmed[ci + 1]));
    if (ci > 0 && isSep) {
      let key = trimmed.slice(0, ci).trim();
      if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1);
      const val = trimmed.slice(ci + 1).trim();
      if (parent.type === "map") {
        if (val) {
          parent.value[key] = parseScalar(val);
        } else if (lookaheadIsList(i, indent)) {
          const list = [];
          parent.value[key] = list;
          stack.push({ indent, value: list, type: "list" });
        } else {
          const child = {};
          parent.value[key] = child;
          stack.push({ indent, value: child, type: "map" });
        }
      }
    }
  }
  return stack[0].value;
}

export function loadTemplate(file) {
  const raw = fs.readFileSync(file, "utf8");
  const tpl = parseYamlSubset(unfoldBlockScalars(raw));
  if (!tpl || !tpl.id || !Array.isArray(tpl.nodes)) {
    throw new Error(`模板非法: ${file}`);
  }
  return tpl;
}

function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".yaml")).sort().map((f) => path.join(dir, f));
}

/**
 * 列出可用模板，来源属于模板身份的一部分。同名时交给调用端明确选择。
 * @returns {Array} 每项含 source: "personal" | "team"
 */
export function listTemplates({ personal = true, team = true } = {}) {
  const out = [];
  const add = (dir, source) => {
    for (const file of filesIn(dir)) {
      let tpl;
      try { tpl = loadTemplate(file); } catch { continue; }
      tpl.source = source;
      tpl.file = file;
      out.push(tpl);
    }
  };
  if (personal) add(PERSONAL_TEMPLATES_DIR, "personal");
  if (team) add(TEMPLATES_DIR, "team");
  return out;
}

/** Preserve unambiguous legacy calls. Never select from multiple definitions by order. */
export function resolveTemplate(id, source) {
  const matches = listTemplates().filter((t) => t.id === id && (source === undefined || source === t.source));
  return matches.length === 1 ? matches[0] : null;
}

/** 把参数注入模板，产出 plan（预览与应用共用；无副作用） */
export function instantiate(tpl, params = {}) {
  const requirement = String(params.requirement || "").trim() || tpl.description || tpl.name;
  const nodes = (tpl.nodes || []).map((n) => ({
    ...n,
    name: String(n.name || n.id).replace(/\{requirement\}/g, requirement),
    prompt: String(n.prompt || "").replace(/\{requirement\}/g, requirement),
    timeWindow: n.timeWindow || tpl.defaults?.timeWindow,
    canAsk: n.canAsk ?? tpl.defaults?.canAsk ?? "once",
    maxAttempts: n.maxAttempts ?? tpl.defaults?.maxAttempts ?? 3,
  }));
  const plan = {
    id: params.missionId || `${tpl.id}-${Date.now().toString(36)}`,
    title: `${tpl.name} · ${requirement.slice(0, 20)}`,
    goal: requirement,
    planBy: params.planBy || "融融管家",
    maxParallel: tpl.defaults?.maxParallel ?? 2,
    defaultWindow: tpl.defaults?.timeWindow,
    memory: tpl.memory || {},
    nodes,
    template: { id: tpl.id, name: tpl.name, version: tpl.version || "1.0.0", team: tpl.team || "", source: tpl.source || "team", schemaVersion: tpl.schemaVersion || 1 },
  };
  return plan;
}

export function preview(tpl, params = {}) {
  const plan = instantiate(tpl, params);
  const v = validatePlan(plan);
  return { ok: v.ok, errors: v.errors, plan };
}
