/**
 * Pack mount resolver — SSOT for skills.paths + permission.skill.
 * Spec: ../design-blend-heart/specs/2026-07-17-clean-base-hardcut-design.md
 *
 * Hard cut: pack-load.yaml ⊕ packs.yaml only (no active_profile / legacy profiles).
 * 兼容旧路径 control/session.yaml · control/user.yaml（只读回退）。
 */

import fs from "node:fs";
import path from "node:path";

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

/**
 * 解析 project_map 路径（仅 config/）。
 * @param {string} blendHeartRoot
 * @returns {{ abs: string, rel: string, legacy: boolean, exists: boolean }}
 */
export function resolveProjectMapPath(blendHeartRoot) {
  const abs = path.join(blendHeartRoot, PROJECT_MAP_REL);
  return {
    abs,
    rel: PROJECT_MAP_REL,
    legacy: false,
    exists: fs.existsSync(abs),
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
      if (
        colonInRest > 0 &&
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
            if (
              /^\s*#/.test(nl) &&
              (contentIndent == null || nl.match(/^ */)[0].length < contentIndent)
            ) {
              break;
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
        if (
          /^\s*#/.test(nl) &&
          (contentIndent == null || nl.match(/^ */)[0].length < contentIndent)
        ) {
          break;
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
        //     [bh-dev-assist]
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

export function loadYaml(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return parsePackYaml(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

/**
 * @param {string} blendHeartRoot
 * @returns {{ user: any, packsDoc: any, packs: Record<string, any>, commonPaths: string[], packCommonPaths: string[] }}
 */
export function loadPackConfig(blendHeartRoot) {
  const packsPath = path.join(blendHeartRoot, "registry/packs.yaml");
  if (!fs.existsSync(packsPath)) {
    throw new Error(`missing packs.yaml: ${packsPath}`);
  }
  const packsDoc = loadYaml(packsPath) || {};
  const sessionPath = resolvePackLoadYamlPath(blendHeartRoot).abs;
  const user = loadYaml(sessionPath) || {};
  const packs = {
    ...(packsDoc.packs && typeof packsDoc.packs === "object"
      ? packsDoc.packs
      : {}),
  };
  const commonPaths = Array.isArray(packsDoc.common_skills)
    ? packsDoc.common_skills.map(String)
    : [];
  const packCommonPaths = Array.isArray(packsDoc.pack_common_skills)
    ? packsDoc.pack_common_skills.map(String)
    : [];
  return { user, packsDoc, packs, commonPaths, packCommonPaths };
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
 * @param {string} blendHeartRoot
 */
export function resolveActivePackId(blendHeartRoot) {
  const { user, packs } = loadPackConfig(blendHeartRoot);
  if (user.active_pack && packs[user.active_pack]) {
    return { packId: String(user.active_pack), source: "pack-load.yaml" };
  }
  if (user.active_pack && !packs[user.active_pack]) {
    return { packId: String(user.active_pack), source: "pack-load.yaml+unknown" };
  }
  if (packs["bh-dev-assist"]) {
    return { packId: "bh-dev-assist", source: "default" };
  }
  const first = Object.keys(packs)[0];
  return { packId: first || "bh-dev-assist", source: "fallback" };
}

/** @param {string} blendHeartRoot */
export function readActivePack(blendHeartRoot) {
  return resolveActivePackId(blendHeartRoot).packId;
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

/**
 * @param {string} rel
 * @param {string[]} commonPaths
 * @param {string[]} [packCommonPaths]
 */
function pathRole(rel, commonPaths, packCommonPaths = []) {
  const norm = rel.replace(/\\/g, "/");
  if (
    norm === LOCAL_SKILLS_REL ||
    norm.startsWith(`${LOCAL_SKILLS_REL}/`) ||
    norm.includes(`/${LOCAL_SKILLS_REL}/`) ||
    norm.endsWith(`/${LOCAL_SKILLS_REL}`)
  ) {
    return "local";
  }
  for (const c of commonPaths) {
    const cn = c.replace(/\\/g, "/");
    if (norm === cn || norm.endsWith("/" + cn) || norm.includes("/skills/global")) {
      return "common";
    }
  }
  for (const c of packCommonPaths) {
    const cn = c.replace(/\\/g, "/");
    if (norm === cn || norm.endsWith("/" + cn) || norm.startsWith(cn + "/")) {
      return "pack_common";
    }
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

/** 开题阶段挂载标记：有标记才按 active_pack 挂 Pack 技能 */
export function packMountArmedPath(blendHeartRoot) {
  return path.join(blendHeartRoot, ".opencode/bh-pack-mount-armed");
}

export function isPackMountArmed(blendHeartRoot) {
  try {
    return fs.existsSync(packMountArmedPath(blendHeartRoot));
  } catch {
    return false;
  }
}

export function setPackMountArmed(blendHeartRoot, armed) {
  const p = packMountArmedPath(blendHeartRoot);
  try {
    if (armed) {
      fs.writeFileSync(p, `${new Date().toISOString()}\n`, "utf8");
    } else if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  } catch {
    // ignore
  }
}

function hasRoutedWelcomeSessions(blendHeartRoot) {
  try {
    const raw = fs.readFileSync(
      path.join(blendHeartRoot, ".opencode/bh-welcome-session.json"),
      "utf8",
    );
    const state = JSON.parse(raw);
    const sessions = state?.sessions;
    return Boolean(sessions && typeof sessions === "object" && Object.keys(sessions).length > 0);
  } catch {
    return false;
  }
}

/**
 * 是否应按盘上 active_pack 挂 Pack 技能。
 * 开题未选过 / 无已路由会话 → false（欢迎语与 Pack 无关，只挂 common）。
 */
export function shouldMountActivePack(blendHeartRoot) {
  if (hasRoutedWelcomeSessions(blendHeartRoot)) return true;
  return isPackMountArmed(blendHeartRoot);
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
    const abs = path.resolve(blendHeartRoot, norm);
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
    const abs = path.resolve(blendHeartRoot, rel);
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
  let loaded;
  try {
    loaded = loadPackConfig(blendHeartRoot);
  } catch (e) {
    return emptyMount("bh-dev-assist", "error", {
      error: String(e?.message || e),
      legacy_fallback: false,
    });
  }

  const { packId, source } = resolveActivePackId(blendHeartRoot);
  return resolveMountForPack(blendHeartRoot, packId, source);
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

function setYamlScalar(text, key, value) {
  const re = new RegExp(`^(\\s*${key}:\\s*).*$`, "m");
  if (re.test(text)) return text.replace(re, `$1${value}`);
  return `${text.trimEnd()}\n${key}: ${value}\n`;
}

/**
 * 写入当前 Pack 选择到 control/pack-load.yaml（有默认即可跑；开题路由会更新）。
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
export function writePackLoadActivePack(blendHeartRoot, packId) {
  const primaryPath = path.join(blendHeartRoot, PACK_LOAD_YAML_REL);
  const examplePath = path.join(blendHeartRoot, "control/pack-load.yaml.example");
  const legacyCandidates = [
    ...PACK_LOAD_LEGACY_RELS.map((rel) => path.join(blendHeartRoot, rel)),
    path.join(blendHeartRoot, "control/session.yaml.example"),
    path.join(blendHeartRoot, "control/user.yaml.example"),
  ];
  let text;
  if (fs.existsSync(primaryPath)) {
    text = fs.readFileSync(primaryPath, "utf8");
  } else {
    const hit = legacyCandidates.find((p) => fs.existsSync(p));
    if (hit) text = fs.readFileSync(hit, "utf8");
    else if (fs.existsSync(examplePath)) text = fs.readFileSync(examplePath, "utf8");
    else text = `active_pack: ${packId}\ndisabled_packs: []\n`;
  }
  text = setYamlScalar(text, "active_pack", packId);
  text = text.replace(/^\s*skills_extra:\s*.*\r?\n/gm, "");
  fs.writeFileSync(primaryPath, text, "utf8");
}

/** @deprecated 使用 writePackLoadActivePack */
export function writeSessionActivePack(blendHeartRoot, packId) {
  return writePackLoadActivePack(blendHeartRoot, packId);
}

/** @deprecated 使用 writePackLoadActivePack */
export function writeUserActivePack(blendHeartRoot, packId) {
  return writePackLoadActivePack(blendHeartRoot, packId);
}

/** Legacy CLI aliases → pack id */
export function normalizePackId(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "free" || s === "??" || s === "??") return "chat";
  if (s === "default" || s === "devorch" || s === "bh-dev-assist" || s === "日常开发" || s === "开发助手") return "bh-dev-assist";
  if (s === "bmad-try" || s === "bmadtry") return "bmad";
  if (s === "superpowers-try" || s === "sp") return "superpowers";
  return String(raw || "").trim();
}
