/**
 * Pack mount resolver ??SSOT for skills.paths + permission.skill.
 * Spec: ../design-blend-heart/specs/2026-07-17-clean-base-hardcut-design.md
 *
 * Hard cut: user.yaml ??packs.yaml only (no active_profile / legacy).
 */

import fs from "node:fs";
import path from "node:path";

/**
 * Indent-aware YAML subset for packs.yaml / user.yaml (no deps).
 * @param {string} text
 * @returns {any}
 */
export function parsePackYaml(text) {
  const lines = String(text || "").split(/\r?\n/);
  /** @type {{ indent: number, value: any, type: 'map'|'list' }[]} */
  const stack = [{ indent: -1, value: {}, type: "map" }];

  const parseScalar = (raw) => {
    const s = String(raw).trim();
    if (!s || s === "null" || s === "~") return null;
    if (s === "{}") return {};
    if (s === "[]") return [];
    if (s === "true") return true;
    if (s === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    if (
      (s.startsWith('"') && s.endsWith('"')) ||
      (s.startsWith("'") && s.endsWith("'"))
    ) {
      return s.slice(1, -1);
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
      const item = parseScalar(trimmed.slice(2));
      if (parent.type !== "list") continue;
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
    const rest = trimmed.slice(colon + 1).trim();

    if (rest === "") {
      let nextIndent = null;
      let nextTrim = null;
      for (let j = i + 1; j < lines.length; j++) {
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
 * @returns {{ user: any, packsDoc: any, packs: Record<string, any>, commonPaths: string[] }}
 */
export function loadPackConfig(blendHeartRoot) {
  const packsPath = path.join(blendHeartRoot, "config/packs.yaml");
  if (!fs.existsSync(packsPath)) {
    throw new Error(`missing packs.yaml: ${packsPath}`);
  }
  const packsDoc = loadYaml(packsPath) || {};
  const user = loadYaml(path.join(blendHeartRoot, "config/user.yaml")) || {};
  const packs = {
    ...(packsDoc.packs && typeof packsDoc.packs === "object"
      ? packsDoc.packs
      : {}),
  };
  const experimental =
    user.experimental_packs && typeof user.experimental_packs === "object"
      ? user.experimental_packs
      : {};
  for (const [id, def] of Object.entries(experimental)) {
    if (!packs[id]) packs[id] = { status: "experimental", ...def };
  }
  const commonPaths = Array.isArray(packsDoc.common_skills)
    ? packsDoc.common_skills.map(String)
    : [];
  return { user, packsDoc, packs, commonPaths };
}

/**
 * @param {string} blendHeartRoot
 */
export function resolveActivePackId(blendHeartRoot) {
  const { user, packs } = loadPackConfig(blendHeartRoot);
  if (user.active_pack && packs[user.active_pack]) {
    return { packId: String(user.active_pack), source: "user.yaml" };
  }
  if (user.active_pack && !packs[user.active_pack]) {
    return { packId: String(user.active_pack), source: "user.yaml+unknown" };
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

function pathRole(rel, commonPaths) {
  const norm = rel.replace(/\\/g, "/");
  for (const c of commonPaths) {
    const cn = c.replace(/\\/g, "/");
    if (norm === cn || norm.endsWith("/" + cn) || norm.includes("/skills/common")) {
      return "common";
    }
  }
  return "flow";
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
    label: null,
    route_id: null,
    include_common: true,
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
 * 开题专用挂载：只 common，技能全 deny。与盘上 active_pack 无关。
 * @param {string} blendHeartRoot
 */
export function resolveGuideMount(blendHeartRoot) {
  let commonPaths = [".opencode/skills/common"];
  try {
    const loaded = loadPackConfig(blendHeartRoot);
    if (Array.isArray(loaded.commonPaths) && loaded.commonPaths.length) {
      commonPaths = loaded.commonPaths.map(String);
    }
  } catch {
    // keep default
  }

  const existing = [];
  for (const rel of commonPaths) {
    const abs = path.resolve(blendHeartRoot, rel);
    if (!fs.existsSync(abs)) continue;
    existing.push({ rel: rel.replace(/\\/g, "/"), abs });
  }

  return {
    active_pack: "(guide)",
    source: "welcome-guide",
    paths: existing.map((e) => e.rel),
    paths_abs: existing.map((e) => e.abs),
    skill_permission: { "*": "deny" },
    skills: [],
    dropped: [],
    missing_paths: [],
    entry: null,
    entry_type: null,
    label: null,
    route_id: null,
    include_common: true,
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

  const { user, packs, commonPaths } = loaded;
  const { packId, source } = resolveActivePackId(blendHeartRoot);
  const enabled = Array.isArray(user.enabled_packs)
    ? user.enabled_packs.map(String)
    : [];
  const pack = packs[packId];

  if (!pack) {
    return emptyMount(packId, source, { error: "unknown_pack" });
  }

  if (enabled.length > 0 && !enabled.includes(packId)) {
    return emptyMount(packId, source + "+disabled", {
      entry: pack.entry ? String(pack.entry) : null,
      entry_type: pack.entry_type ? String(pack.entry_type) : null,
      label: pack.label ? String(pack.label) : null,
      route_id: pack.route_id != null ? String(pack.route_id) : null,
      error: "pack_disabled",
    });
  }

  const includeCommon = pack.include_common !== false;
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
      role: pathRole(rel, commonPaths),
    });
  }

  /** @type {Map<string, { abs: string, role: string }>} */
  const nameOwner = new Map();
  /** @type {{ name: string, from: string, kept: string }[]} */
  const dropped = [];
  const orderedForScan = [
    ...existing.filter((e) => e.role === "common"),
    ...existing.filter((e) => e.role !== "common"),
  ];
  for (const entry of orderedForScan) {
    for (const name of listSkillNamesUnder(entry.abs)) {
      const prev = nameOwner.get(name);
      if (!prev) {
        nameOwner.set(name, { abs: entry.abs, role: entry.role });
        continue;
      }
      if (prev.role === "common" && entry.role === "flow") {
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
    label: pack.label ? String(pack.label) : null,
    route_id: pack.route_id != null ? String(pack.route_id) : null,
    include_common: includeCommon,
    legacy_fallback: false,
    error: null,
  };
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

export function writeMountDebug(blendHeartRoot, mount, source) {
  const out = {
    at: new Date().toISOString(),
    source,
    active_pack: mount.active_pack,
    resolve_source: mount.source,
    entry: mount.entry,
    entry_type: mount.entry_type,
    paths: mount.paths,
    skills: mount.skills,
    dropped: mount.dropped,
    missing_paths: mount.missing_paths,
    include_common: mount.include_common,
    legacy_fallback: mount.legacy_fallback,
    error: mount.error,
  };
  const file = path.join(blendHeartRoot, ".opencode/bh-pack-skills-debug.json");
  try {
    fs.writeFileSync(file, JSON.stringify(out, null, 2), "utf8");
  } catch {
    // ignore
  }
  return { file, out };
}

function setYamlScalar(text, key, value) {
  const re = new RegExp(`^(\\s*${key}:\\s*).*$`, "m");
  if (re.test(text)) return text.replace(re, `$1${value}`);
  return `${text.trimEnd()}\n${key}: ${value}\n`;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
export function writeUserActivePack(blendHeartRoot, packId) {
  const userPath = path.join(blendHeartRoot, "config/user.yaml");
  const examplePath = path.join(blendHeartRoot, "config/user.yaml.example");
  let text;
  if (fs.existsSync(userPath)) {
    text = fs.readFileSync(userPath, "utf8");
  } else if (fs.existsSync(examplePath)) {
    text = fs.readFileSync(examplePath, "utf8");
  } else {
    text = `active_pack: ${packId}\nenabled_packs:\n  - ${packId}\nexperimental_packs: {}\n`;
  }
  text = setYamlScalar(text, "active_pack", packId);
  // ????????????user.yaml ??
  text = text.replace(/^\s*skills_extra:\s*.*\r?\n/gm, "");
  fs.writeFileSync(userPath, text, "utf8");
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
