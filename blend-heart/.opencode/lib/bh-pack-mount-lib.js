/**
 * Pack mount resolver — SSOT for skills.paths + permission.skill.
 * Spec: ../design-blend-heart/specs/2026-07-17-clean-base-hardcut-design.md
 *
 * Hard cut: pack-load.yaml ⊕ packs.yaml only (no active_profile / legacy profiles).
 * 兼容旧路径 control/session.yaml · control/user.yaml（只读回退）。
 */

import fs from "node:fs";
import path from "node:path";
import { resolveUserConfig } from "./bh-user-config-lib.js";
import {
  getSkillMountConfigSignature,
  loadSkillMountConfig,
} from "./bh-skill-mount-config-lib.js";

/** @type {string} */
export const PACK_LOAD_YAML_REL = "control/pack-load.yaml";
/** @deprecated 使用 PACK_LOAD_YAML_REL */
export const SESSION_YAML_REL = PACK_LOAD_YAML_REL;

/** 旧名候选（只读回退，按优先级） */
const PACK_LOAD_LEGACY_RELS = [
  "control/session.yaml",
  "control/user.yaml",
];

/**
 * 解析 Pack 装载选择文件：优先 pack-load.yaml，否则旧 session/user。
 * @param {string} blendHeartRoot
 * @returns {{ abs: string, rel: string, legacy: boolean }}
 */
export function resolvePackLoadYamlPath(blendHeartRoot) {
  const primaryAbs = path.join(blendHeartRoot, PACK_LOAD_YAML_REL);
  if (fs.existsSync(primaryAbs)) {
    return { abs: primaryAbs, rel: PACK_LOAD_YAML_REL, legacy: false };
  }
  for (const rel of PACK_LOAD_LEGACY_RELS) {
    const abs = path.join(blendHeartRoot, rel);
    if (fs.existsSync(abs)) {
      return { abs, rel, legacy: true };
    }
  }
  return { abs: primaryAbs, rel: PACK_LOAD_YAML_REL, legacy: false };
}

/** @deprecated 使用 resolvePackLoadYamlPath */
export function resolveSessionYamlPath(blendHeartRoot) {
  return resolvePackLoadYamlPath(blendHeartRoot);
}

/** 本机业务仓通讯录（必填） */
export const PROJECT_MAP_REL = "config/project_map.md";
export const PROJECT_MAP_USER_FILE = "project_map.md";
export const PROJECT_MAP_DEFAULT_REL = "config/project_map.example.md";
export function resolveSkillPath(blendHeartRoot, p) {
  const s = String(p || "").trim();
  if (!s) return "";
  if (path.isAbsolute(s)) return path.normalize(s);
  return path.resolve(blendHeartRoot, s);
}

/**
 * 解析 project_map 路径：用户目录优先，迁移期旧文件只读回退，最后读模板。
 * @param {string} blendHeartRoot
 * @returns {{ abs: string, userAbs: string, legacyAbs: string, defaultAbs: string, rel: string, legacy: boolean, source: string, exists: boolean, migrated: boolean, legacyRemoved: boolean, migrationError?: string }}
 */
export function resolveProjectMapPath(blendHeartRoot) {
  const location = resolveUserConfig({
    root: blendHeartRoot,
    fileName: PROJECT_MAP_USER_FILE,
    legacyRel: PROJECT_MAP_REL,
  });
  const defaultAbs = path.join(blendHeartRoot, PROJECT_MAP_DEFAULT_REL);
  const abs = location.exists
    ? location.abs
    : fs.existsSync(defaultAbs)
      ? defaultAbs
      : location.userAbs;
  return {
    abs,
    userAbs: location.userAbs,
    legacyAbs: location.legacyAbs,
    defaultAbs,
    rel: PROJECT_MAP_REL,
    legacy: location.source === "legacy",
    source: location.exists ? location.source : fs.existsSync(defaultAbs) ? "default" : "new",
    exists: fs.existsSync(abs),
    migrated: location.migrated,
    legacyRemoved: location.legacyRemoved,
    migrationError: location.migrationError,
  };
}

/**
 * Indent-aware YAML subset for packs.yaml / pack-load.yaml (no deps).
 * @param {string} text
 * @returns {any}
 */
export function parsePackYaml(text) {
  const lines = String(text || "").split(/\r\n|\n|\r/);
  /** @type {{ indent: number, value: any, type: 'map'|'list' }[]} */
  const stack = [{ indent: -1, value: {}, type: "map" }];

  /** 去掉未引号标量行尾 `# comment`（引号内的 # 保留） */
  const stripInlineComment = (raw) => {
    const s = String(raw);
    let inSingle = false;
    let inDouble = false;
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
      try {
        const v = JSON.parse(s);
        if (typeof v === "string") return v;
      } catch {
        /* 非 JSON 转义，退化为原样内文 */
      }
      return s.slice(1, -1);
    }
    if (s.startsWith("'") && s.endsWith("'")) {
      return s.slice(1, -1).replace(/''/g, "'");
    }
    if (s.startsWith("[") && s.endsWith("]")) {
      const inner = s.slice(1, -1).trim();
      if (!inner) return [];
      return inner.split(",").map((x) => x.trim().replace(/^["']|["']$/g, ""));
    }
    return s;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.match(/^ */)[0].length;
    const trimmed = line.trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];

    if (trimmed.startsWith("- ")) {
      const rest = trimmed.slice(2).trim();
      if (parent.type !== "list") continue;
      const colonInRest = rest.indexOf(":");
      const colonIsSeparator =
        colonInRest >= 0 &&
        (colonInRest === rest.length - 1 || /\s/.test(rest[colonInRest + 1]));
      if (
        colonInRest > 0 &&
        colonIsSeparator &&
        !rest.startsWith("[") &&
        !rest.startsWith("{") &&
        !rest.startsWith('"') &&
        !rest.startsWith("'")
      ) {
        const child = {};
        parent.value.push(child);
        stack.push({ indent, value: child, type: "map" });
        let key = rest.slice(0, colonInRest).trim();
        if (
          (key.startsWith('"') && key.endsWith('"')) ||
          (key.startsWith("'") && key.endsWith("'"))
        ) {
          key = key.slice(1, -1);
        }
        const restVal = stripInlineComment(rest.slice(colonInRest + 1).trim()).trim();
        if (restVal === "") {
          const nested = {};
          child[key] = nested;
          stack.push({ indent, value: nested, type: "map" });
        } else if (
          restVal === "|" ||
          restVal === "|-" ||
          restVal === "|+" ||
          restVal === ">" ||
          restVal === ">-" ||
          restVal === ">+"
        ) {
          const fold = restVal.startsWith(">");
          /** @type {string[]} */
          const blockLines = [];
          let contentIndent = null;
          let j = i + 1;
          for (; j < lines.length; j++) {
            const nl = lines[j];
            if (!nl.trim()) {
              if (contentIndent != null) blockLines.push("");
              continue;
            }
            const ni = nl.match(/^ */)[0].length;
            if (ni <= indent) break;
            if (contentIndent == null) contentIndent = ni;
            blockLines.push(nl.slice(contentIndent));
          }
          i = j - 1;
          while (blockLines.length && blockLines[blockLines.length - 1] === "") {
            blockLines.pop();
          }
          child[key] = fold
            ? blockLines.filter((l) => l !== "").join(" ")
            : blockLines.join("\n");
        } else {
          child[key] = parseScalar(restVal);
        }
        continue;
      }
      const item = parseScalar(rest);
      parent.value.push(item);
      continue;
    }

    const colon = trimmed.indexOf(":");
    if (colon < 0 || parent.type !== "map") continue;
    let key = trimmed.slice(0, colon).trim();
    if (
      (key.startsWith('"') && key.endsWith('"')) ||
      (key.startsWith("'") && key.endsWith("'"))
    ) {
      key = key.slice(1, -1);
    }
    // 行尾注释先剥掉，再判断空 / 块标量 / 标量
    const rest = stripInlineComment(trimmed.slice(colon + 1).trim()).trim();

    // 字面量/折叠块：message: |  /  >
    if (
      rest === "|" ||
      rest === "|-" ||
      rest === "|+" ||
      rest === ">" ||
      rest === ">-" ||
      rest === ">+"
    ) {
      const fold = rest.startsWith(">");
      /** @type {string[]} */
      const blockLines = [];
      let contentIndent = null;
      let j = i + 1;
      for (; j < lines.length; j++) {
        const nl = lines[j];
        if (!nl.trim()) {
          if (contentIndent != null) blockLines.push("");
          continue;
        }
        const ni = nl.match(/^ */)[0].length;
        if (ni <= indent) break;
        if (contentIndent == null) contentIndent = ni;
        blockLines.push(nl.slice(contentIndent));
      }
      i = j - 1;
      while (blockLines.length && blockLines[blockLines.length - 1] === "") {
        blockLines.pop();
      }
      parent.value[key] = fold
        ? blockLines.filter((l) => l !== "").join(" ")
        : blockLines.join("\n");
      continue;
    }

    if (rest === "") {
      let nextIndent = null;
      let nextTrim = null;
      let j = i + 1;
      for (; j < lines.length; j++) {
        const nl = lines[j];
        if (!nl.trim() || /^\s*#/.test(nl)) continue;
        nextIndent = nl.match(/^ */)[0].length;
        nextTrim = nl.trim();
        break;
      }
      if (
        nextTrim &&
        nextIndent != null &&
        nextIndent > indent &&
        nextTrim.startsWith("- ")
      ) {
        const arr = [];
        parent.value[key] = arr;
        stack.push({ indent, value: arr, type: "list" });
      } else if (
        nextTrim &&
        nextIndent != null &&
        nextIndent > indent &&
        ((nextTrim.startsWith("[") && nextTrim.endsWith("]")) ||
          (nextTrim.startsWith("{") && nextTrim.endsWith("}")))
      ) {
        // YAML flow collection can be indented on the following line:
        //   disabled_packs:
        //     [superpowers]
        parent.value[key] = parseScalar(nextTrim);
        i = j - 1;
      } else {
        const child = {};
        parent.value[key] = child;
        stack.push({ indent, value: child, type: "map" });
      }
      continue;
    }

    parent.value[key] = parseScalar(rest);
  }

  return stack[0].value;
}

/**
 * YAML 文本缓存（按路径 + mtime/size 失效）。
 * 列表类接口会对同一份 packs.yaml / pack-load.yaml 反复 loadYaml，
 * 缓存原始文本可避免重复磁盘读；每次仍重新解析，避免返回共享可变对象。
 * @type {Map<string, { mtimeMs: number, size: number, text: string | null }>}
 */
const yamlTextCache = new Map();

function readYamlTextCached(filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    yamlTextCache.delete(filePath);
    return null;
  }
  const hit = yamlTextCache.get(filePath);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) {
    return hit.text;
  }
  let text = null;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch {
    text = null;
  }
  yamlTextCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, text });
  return text;
}

export function loadYaml(filePath) {
  const text = readYamlTextCached(filePath);
  if (text == null) return null;
  try {
    return parsePackYaml(text);
  } catch {
    return null;
  }
}

function fileSignature(filePath) {
  try {
    const st = fs.statSync(filePath);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return "missing";
  }
}

/** @type {Map<string, { sig: string, value: ReturnType<typeof buildPackConfig> }>} */
const packConfigCache = new Map();

/**
 * @param {string} blendHeartRoot
 * @returns {{ user: any, packsDoc: any, packs: Record<string, any>, commonPaths: string[], packCommonPaths: string[] }}
 */
function buildPackConfig(blendHeartRoot) {
  const packsPath = path.join(blendHeartRoot, "registry/packs.yaml");
  if (!fs.existsSync(packsPath)) {
    throw new Error(`missing packs.yaml: ${packsPath}`);
  }
  const packsDoc = loadYaml(packsPath) || {};
  const sessionPath = resolvePackLoadYamlPath(blendHeartRoot).abs;
  const user = loadYaml(sessionPath) || {};
  const skillMounts = loadSkillMountConfig(blendHeartRoot);
  const packs = {};
  for (const [id, raw] of Object.entries(packsDoc.packs && typeof packsDoc.packs === "object" ? packsDoc.packs : {})) {
    const entry = raw && typeof raw === "object" ? raw : {};
    const manifest = entry.manifest ? (loadYaml(path.join(blendHeartRoot, String(entry.manifest))) || {}) : {};
    const merged = { ...manifest, ...entry, id };
    packs[id] = { ...merged, skills: [...new Set([...(Array.isArray(merged.skills) ? merged.skills : []), ...(skillMounts.packs[id] || [])])] };
  }
  const commonPaths = skillMounts.effective.common_skills.map(String);
  const packCommonPaths = skillMounts.effective.pack_common_skills.map(String);
  return { user, packsDoc, packs, commonPaths, packCommonPaths };
}

/**
 * 列表类接口会对同一份 packs.yaml / pack-load.yaml 反复调用本函数；
 * 按两份文件的 mtime/size 缓存结果，避免重复读盘与重复解析。
 * 调用方只读，缓存对象不共享可变状态。
 * @param {string} blendHeartRoot
 */
export function loadPackConfig(blendHeartRoot) {
  const packsPath = path.join(blendHeartRoot, "registry/packs.yaml");
  const sessionPath = resolvePackLoadYamlPath(blendHeartRoot).abs;
  const manifests = Object.values(loadYaml(packsPath)?.packs || {}).map(pack => pack?.manifest)
    .filter(Boolean).map(rel => fileSignature(path.resolve(blendHeartRoot, String(rel)))).join('|');
  const sig = `${fileSignature(packsPath)}|${fileSignature(sessionPath)}|${manifests}|${getSkillMountConfigSignature(blendHeartRoot)}`;
  const hit = packConfigCache.get(blendHeartRoot);
  if (hit && hit.sig === sig) return hit.value;
  const value = buildPackConfig(blendHeartRoot);
  packConfigCache.set(blendHeartRoot, { sig, value });
  return value;
}

/**
 * 本机禁用名单（空 = 全开）。新 Pack 登记进 packs.yaml 即可用，无需改 pack-load.yaml。
 * @param {Record<string, any>|null|undefined} user
 * @returns {string[]}
 */
export function listDisabledPacks(user) {
  return Array.isArray(user?.disabled_packs)
    ? user.disabled_packs.map(String)
    : [];
}

/**
 * @param {Record<string, any>|null|undefined} user
 * @param {string} packId
 */
export function isPackDisabled(user, packId) {
  return listDisabledPacks(user).includes(String(packId));
}

/** 本机暂存桶相对路径（用户/系统生成，默认不入库） */
export const LOCAL_SKILLS_REL = "skills/local";

/**
 * 是否挂载 skills/local/（默认开；pack-load.yaml `local_skills: false` 关闭）
 * @param {Record<string, any>|null|undefined} user
 */
export function isLocalSkillsEnabled(user) {
  const v = user?.local_skills;
  if (v === false || v === 0 || v === "false" || v === "0") return false;
  return true;
}

/**
 * 会话装载交接（替换旧 active_pack）：开题/续跑建会话前把该 Pack 落盘，
 * config 钩子经 resolveEffectiveLoadResult 读取。仅存 packId，读取时再解析。
 */
export const SESSION_LOAD_HANDOFF_REL = ".opencode/bh-session-load.json";

function sessionLoadHandoffPath(blendHeartRoot) {
  return path.join(blendHeartRoot, SESSION_LOAD_HANDOFF_REL);
}

/**
 * @param {string} blendHeartRoot
 * @param {string|null|undefined} packId
 */
export function writeSessionLoadHandoff(blendHeartRoot, packId) {
  const abs = sessionLoadHandoffPath(blendHeartRoot);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(
    abs,
    `${JSON.stringify(
      { packId: String(packId || "").trim() || null, writtenAt: new Date().toISOString() },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

/**
 * @param {string} blendHeartRoot
 */
export function readSessionLoadHandoff(blendHeartRoot) {
  const abs = sessionLoadHandoffPath(blendHeartRoot);
  if (!fs.existsSync(abs)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(abs, "utf8"));
    const packId = String(j?.packId || "").trim();
    return packId ? { packId } : null;
  } catch {
    return null;
  }
}

/**
 * 会话所属 Pack：session 映射 → 题契约 pack_id → null（无默认）。
 * @param {string} blendHeartRoot
 * @param {string|null|undefined} sessionID
 */
export function resolveSessionPack(blendHeartRoot, sessionID) {
  const sid = String(sessionID || "").trim();
  if (!sid) return null;
  try {
    const state = JSON.parse(
      fs.readFileSync(path.join(blendHeartRoot, ".opencode/bh-welcome-session.json"), "utf8"),
    );
    const meta = state?.sessions?.[sid] || {};
    const pack = String(meta.pack || "").trim();
    if (pack) return pack;
    const rel = String(meta.topic_rel || "").trim();
    if (rel) {
      const abs = path.isAbsolute(rel) ? rel : path.join(blendHeartRoot, rel);
      const text = fs.readFileSync(path.join(abs, "task-topic.md"), "utf8");
      const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const fm = m ? parsePackYaml(m[1]) : null;
      const pid = String(fm?.pack_id || "").trim();
      if (pid) return pid;
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** @deprecated 用 resolveSessionPack / readSessionLoadHandoff */
export function resolveActivePackId(blendHeartRoot) {
  const packId = readSessionLoadHandoff(blendHeartRoot)?.packId || "";
  return { packId, source: packId ? "session-load" : "none" };
}

/** @deprecated 用 readSessionLoadHandoff / resolveSessionPack */
export function readActivePack(blendHeartRoot) {
  return readSessionLoadHandoff(blendHeartRoot)?.packId || "";
}

/** Recursively collect skill folder names (dirs containing SKILL.md). */
export function listSkillNamesUnder(dir) {
  const names = [];
  if (!dir || !fs.existsSync(dir)) return names;
  // Single-skill dir: SKILL.md directly in dir
  if (fs.existsSync(path.join(dir, "SKILL.md"))) {
    return [path.basename(dir)];
  }
  const walk = (d) => {
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) {
        if (fs.existsSync(path.join(full, "SKILL.md"))) {
          names.push(ent.name);
        } else {
          walk(full);
        }
      }
    }
  };
  walk(dir);
  return [...new Set(names)].sort();
}

/** 规范化路径：正斜杠 + 去尾斜杠（角色分类用，相对/绝对路径混用均可识别） */
function normPathForRole(p) {
  let s = String(p || "").split(String.fromCharCode(92)).join("/");
  while (s.endsWith("/")) s = s.slice(0, -1);
  return s;
}

/** norm 等于 cn，或位于 cn 之下（含相对/绝对路径混用场景） */
function isUnderOrSame(norm, cn) {
  const n = normPathForRole(norm);
  const c = normPathForRole(cn);
  return (
    n === c ||
    n.endsWith("/" + c) ||
    n.startsWith(c + "/") ||
    n.includes("/" + c + "/")
  );
}

/** @param {string} rel @param {string[]} commonPaths @param {string[]} [packCommonPaths] */
function pathRole(rel, commonPaths, packCommonPaths = []) {
  const norm = String(rel || "").split(String.fromCharCode(92)).join("/");
  if (
    norm === LOCAL_SKILLS_REL ||
    norm.startsWith(`${LOCAL_SKILLS_REL}/`) ||
    norm.includes(`/${LOCAL_SKILLS_REL}/`) ||
    norm.endsWith(`/${LOCAL_SKILLS_REL}`)
  ) {
    return "local";
  }
  for (const c of commonPaths) {
    if (isUnderOrSame(norm, c)) return "common";
  }
  for (const c of packCommonPaths) {
    if (isUnderOrSame(norm, c)) return "pack_common";
  }
  return "flow";
}

/** @param {string} prevRole @param {string} nextRole */
function skillRoleWins(prevRole, nextRole) {
  // flow > pack_common > local > common
  const rank = { common: 0, local: 1, pack_common: 2, flow: 3 };
  return (rank[nextRole] ?? 0) > (rank[prevRole] ?? 0);
}

function emptyMount(packId, source, extra = {}) {
  return {
    active_pack: packId,
    source,
    paths: [],
    paths_abs: [],
    skill_permission: { "*": "deny" },
    skills: [],
    dropped: [],
    missing_paths: [],
    entry: null,
    entry_type: null,
    agent: null,
    label: null,
    route_id: null,
    include_common: true,
    local_skills: false,
    legacy_fallback: false,
    error: null,
    ...extra,
  };
}

/** @deprecated armed 标记已废弃（由 session-load 交接取代），保留空实现兼容旧调用 */
export function packMountArmedPath(blendHeartRoot) {
  return path.join(blendHeartRoot, ".opencode/bh-pack-mount-armed");
}

/** @deprecated 见 shouldMountActivePack */
export function isPackMountArmed(_blendHeartRoot) {
  return false;
}

/** @deprecated 见 shouldMountActivePack */
export function setPackMountArmed(_blendHeartRoot, _armed) {
  // no-op
}

/**
 * 是否应按当前交接挂 Pack 技能（有交接 → true）。
 * @param {string} blendHeartRoot
 */
export function shouldMountActivePack(blendHeartRoot) {
  return Boolean(readSessionLoadHandoff(blendHeartRoot));
}

/**
 * Welcome / 未选 Pack：common_skills +（可选）skills/local。
 * 不含 pack_common_skills。其余 skill 仍 deny。
 * @param {string} blendHeartRoot
 */
export function resolveGuideMount(blendHeartRoot) {
  /** @type {string[]} */
  let commonPaths = [];
  let localEnabled = true;
  try {
    const loaded = loadPackConfig(blendHeartRoot);
    if (Array.isArray(loaded.commonPaths) && loaded.commonPaths.length) {
      commonPaths = loaded.commonPaths.map(String);
    }
    localEnabled = isLocalSkillsEnabled(loaded.user);
  } catch {
    // keep empty
  }

  /** @type {string[]} */
  const rels = [...commonPaths];
  if (localEnabled) rels.push(LOCAL_SKILLS_REL);

  const existing = [];
  const seen = new Set();
  for (const rel of rels) {
    const norm = String(rel).replace(/\\/g, "/");
    if (seen.has(norm)) continue;
    seen.add(norm);
    const abs = resolveSkillPath(blendHeartRoot, norm);
    if (!fs.existsSync(abs)) continue;
    existing.push({ rel: norm, abs });
  }

  const skillNames = [];
  for (const e of existing) {
    for (const name of listSkillNamesUnder(e.abs)) {
      if (!skillNames.includes(name)) skillNames.push(name);
    }
  }
  skillNames.sort();

  /** @type {Record<string, string>} */
  const skill_permission = { "*": "deny" };
  for (const name of skillNames) skill_permission[name] = "allow";

  return {
    active_pack: "(guide)",
    source: "welcome-guide",
    paths: existing.map((e) => e.rel),
    paths_abs: existing.map((e) => e.abs),
    skill_permission,
    skills: skillNames,
    dropped: [],
    missing_paths: [],
    entry: null,
    entry_type: null,
    label: null,
    route_id: null,
    include_common: true,
    include_local: localEnabled,
    include_pack_common: false,
    legacy_fallback: false,
    error: null,
  };
}

/**
 * 开题或选 Pack 后写入宿主 skills（仅调试/手工用）。
 * 日常切 Pack 不要调用：改盘上 opencode.json 会触发编辑器自动打开该文件。
 * @param {string} blendHeartRoot
 * @param {ReturnType<typeof resolveMount>} mount
 */
export function applyMountToHostOpencode(blendHeartRoot, mount) {
  const ocPath = path.join(blendHeartRoot, ".opencode/opencode.json");
  let oc = {};
  try {
    oc = JSON.parse(fs.readFileSync(ocPath, "utf8"));
  } catch {
    oc = { $schema: "https://opencode.ai/config.json", permission: { "*": "allow" } };
  }
  applyMountToConfig(oc, mount);
  fs.writeFileSync(ocPath, `${JSON.stringify(oc, null, 2)}\n`, "utf8");
  return oc;
}

/**
 * 按显式 packId 解析挂载（批跑 override · 不读 pack-load.yaml 的 active_pack）
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {string} [source]
 */
export function resolveMountForPack(blendHeartRoot, packId, source = "batch-override") {
  let loaded;
  try {
    loaded = loadPackConfig(blendHeartRoot);
  } catch (e) {
    return emptyMount(packId, source, {
      error: String(e?.message || e),
      legacy_fallback: false,
    });
  }

  const { user, packs, commonPaths, packCommonPaths } = loaded;
  const pack = packs[packId];

  if (!pack) {
    return emptyMount(packId, source, { error: "unknown_pack" });
  }

  if (isPackDisabled(user, packId) && source !== "batch-override") {
    return emptyMount(packId, source + "+disabled", {
      entry: pack.entry ? String(pack.entry) : null,
      entry_type: pack.entry_type ? String(pack.entry_type) : null,
      label: pack.label ? String(pack.label) : null,
      route_id: pack.route_id != null ? String(pack.route_id) : null,
      error: "pack_disabled",
    });
  }

  const includeCommon = pack.include_common !== false;
  const includePackCommon = pack.include_pack_common !== false;
  const packSkills = Array.isArray(pack.skills) ? pack.skills.map(String) : [];

  const orderedRel = [];
  const seenRel = new Set();
  const pushRel = (rel) => {
    const n = rel.replace(/\\/g, "/");
    if (!n || seenRel.has(n)) return;
    seenRel.add(n);
    orderedRel.push(n);
  };
  if (includeCommon) {
    for (const c of commonPaths) pushRel(c);
  }
  if (includePackCommon) {
    for (const c of packCommonPaths) pushRel(c);
  }
  const localEnabled = isLocalSkillsEnabled(user);
  if (localEnabled) pushRel(LOCAL_SKILLS_REL);
  for (const p of packSkills) pushRel(p);

  const missing_paths = [];
  /** @type {{ rel: string, abs: string, role: string }[]} */
  const existing = [];
  for (const rel of orderedRel) {
    const abs = resolveSkillPath(blendHeartRoot, rel);
    if (!fs.existsSync(abs)) {
      missing_paths.push(rel);
      continue;
    }
    existing.push({
      rel,
      abs,
      role: pathRole(rel, commonPaths, packCommonPaths),
    });
  }

  /** @type {Map<string, { abs: string, role: string }>} */
  const nameOwner = new Map();
  /** @type {{ name: string, from: string, kept: string }[]} */
  const dropped = [];
  const orderedForScan = [
    ...existing.filter((e) => e.role === "common"),
    ...existing.filter((e) => e.role === "local"),
    ...existing.filter((e) => e.role === "pack_common"),
    ...existing.filter((e) => e.role === "flow"),
  ];
  for (const entry of orderedForScan) {
    for (const name of listSkillNamesUnder(entry.abs)) {
      const prev = nameOwner.get(name);
      if (!prev) {
        nameOwner.set(name, { abs: entry.abs, role: entry.role });
        continue;
      }
      if (skillRoleWins(prev.role, entry.role)) {
        dropped.push({ name, from: prev.abs, kept: entry.abs });
        nameOwner.set(name, { abs: entry.abs, role: entry.role });
      } else if (prev.abs !== entry.abs) {
        dropped.push({ name, from: entry.abs, kept: prev.abs });
      }
    }
  }

  const skills = [...nameOwner.keys()].sort();
  /** @type {Record<string, string>} */
  const skill_permission = { "*": "deny" };
  const allowList = Array.isArray(pack.allow) ? pack.allow.map(String) : [];
  if (allowList.length > 0) {
    for (const pattern of allowList) skill_permission[pattern] = "allow";
  } else {
    for (const name of skills) skill_permission[name] = "allow";
  }

  return {
    active_pack: packId,
    source,
    paths: existing.map((e) => e.rel),
    paths_abs: existing.map((e) => e.abs),
    skill_permission,
    skills,
    dropped,
    missing_paths,
    entry: pack.entry ? String(pack.entry) : null,
    entry_type: pack.entry_type ? String(pack.entry_type) : null,
    agent: pack.agent ? String(pack.agent) : null,
    label: pack.label ? String(pack.label) : null,
    route_id: pack.route_id != null ? String(pack.route_id) : null,
    include_common: includeCommon,
    include_pack_common: includePackCommon,
    local_skills: localEnabled,
    legacy_fallback: false,
    error: null,
  };
}

/**
 * @param {string} blendHeartRoot
 */
export function resolveMount(blendHeartRoot) {
  const packId = readSessionLoadHandoff(blendHeartRoot)?.packId || "";
  if (!packId) return resolveGuideMount(blendHeartRoot);
  return resolveMountForPack(blendHeartRoot, packId, "session-load");
}

/**
 * @param {Record<string, any>} config
 * @param {ReturnType<typeof resolveMount>} mount
 */
export function applyMountToConfig(config, mount) {
  const skills =
    config.skills && typeof config.skills === "object" ? { ...config.skills } : {};
  if (mount.paths_abs.length > 0) {
    skills.paths = [...mount.paths_abs];
    config.skills = skills;
  } else {
    delete skills.paths;
    if (Object.keys(skills).length === 0) delete config.skills;
    else config.skills = skills;
  }

  const skillRules = mount.skill_permission;
  const prev = config.permission;
  if (prev == null || prev === "allow") {
    config.permission = { "*": "allow", skill: skillRules };
  } else if (prev === "ask" || prev === "deny") {
    config.permission = { "*": prev, skill: skillRules };
  } else if (typeof prev === "object" && prev !== null) {
    config.permission = { ...prev, skill: skillRules };
  } else {
    config.permission = { "*": "allow", skill: skillRules };
  }
}

/**
 * 写入当前 Pack 选择（会话装载交接，不再写 pack-load.yaml）。
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
export function writePackLoadActivePack(blendHeartRoot, packId) {
  writeSessionLoadHandoff(blendHeartRoot, packId);
}

/** @deprecated 使用 writeSessionLoadHandoff */
export function writeSessionActivePack(blendHeartRoot, packId) {
  return writeSessionLoadHandoff(blendHeartRoot, packId);
}

/** @deprecated 使用 writeSessionLoadHandoff */
export function writeUserActivePack(blendHeartRoot, packId) {
  return writeSessionLoadHandoff(blendHeartRoot, packId);
}

/** Legacy CLI aliases → pack id */
export function normalizePackId(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "free" || s === "??" || s === "??") return "chat";
  if (s === "superpowers-try" || s === "sp") return "superpowers";
  return String(raw || "").trim();
}
