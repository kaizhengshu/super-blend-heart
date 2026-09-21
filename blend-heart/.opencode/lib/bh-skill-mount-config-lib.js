/**
 * Skill 挂载配置：仓库默认值 + 用户目录追加值。
 *
 * 仓库默认值位于 registry/skill-mounts.yaml；用户只需要在
 * %USERPROFILE%\\.config\\blend-heart\\skill-mounts.yaml 追加路径。
 * 相对路径相对 blend-heart 根目录解析，绝对路径（盘符、UNC、POSIX）原样支持。
 */
import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { resolveUserConfigPath } from "./bh-user-config-lib.js";

export const SKILL_MOUNT_CONFIG_REL = "registry/skill-mounts.yaml";
export const USER_SKILL_MOUNT_FILE = "skill-mounts.yaml";
export const SKILL_MOUNT_GROUPS = ["common_skills", "pack_common_skills"];

function asPaths(value) {
  return Array.isArray(value)
    ? value.map((item) => String(item ?? "").trim()).filter(Boolean)
    : [];
}

function uniquePaths(values) {
  const seen = new Set();
  const result = [];
  for (const value of asPaths(values)) {
    const key = value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

function resolvePath(blendHeartRoot, raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  return path.isAbsolute(value) ? path.normalize(value) : path.resolve(blendHeartRoot, value);
}

function readYaml(filePath) {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = parseYaml(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function listSkillNamesUnder(dir) {
  const names = [];
  if (!dir || !fs.existsSync(dir)) return names;
  if (fs.existsSync(path.join(dir, "SKILL.md"))) return [path.basename(dir)];
  const walk = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const full = path.join(current, entry.name);
      if (fs.existsSync(path.join(full, "SKILL.md"))) names.push(entry.name);
      else walk(full);
    }
  };
  walk(dir);
  return [...new Set(names)].sort();
}

function pathEntry(blendHeartRoot, group, raw, source, protectedPath = false) {
  const abs = resolvePath(blendHeartRoot, raw);
  let exists = false;
  let isDirectory = false;
  try {
    const stat = fs.statSync(abs);
    exists = true;
    isDirectory = stat.isDirectory();
  } catch {
    /* status is reported below */
  }
  const skillNames = isDirectory ? listSkillNamesUnder(abs) : [];
  const valid = isDirectory && skillNames.length > 0;
  return {
    group,
    path: String(raw),
    abs,
    source,
    protected: protectedPath,
    exists,
    isDirectory,
    skillCount: skillNames.length,
    skillNames,
    valid,
    error: !exists ? "missing" : !isDirectory ? "not_directory" : !skillNames.length ? "no_skill" : null,
  };
}

function repoDefaults(blendHeartRoot) {
  const registryPath = path.join(blendHeartRoot, SKILL_MOUNT_CONFIG_REL);
  const registry = readYaml(registryPath);
  const legacy = readYaml(path.join(blendHeartRoot, "registry/packs.yaml"));
  const source = fs.existsSync(registryPath) ? registry : legacy;
  return {
    common_skills: uniquePaths(source.common_skills),
    pack_common_skills: uniquePaths(source.pack_common_skills),
    source: fs.existsSync(registryPath) ? "registry" : "packs.yaml",
    file: fs.existsSync(registryPath) ? registryPath : path.join(blendHeartRoot, "registry/packs.yaml"),
  };
}

function readUserConfig() {
  const userFile = resolveUserConfigPath(USER_SKILL_MOUNT_FILE);
  return { file: userFile, doc: readYaml(userFile), exists: fs.existsSync(userFile) };
}

/**
 * 读取仓库默认 + 用户追加的有效配置视图。
 * @param {string} blendHeartRoot
 */
export function loadSkillMountConfig(blendHeartRoot) {
  const defaults = repoDefaults(blendHeartRoot);
  const user = readUserConfig();
  const groups = {};
  const entries = [];
  const warnings = [];
  for (const group of SKILL_MOUNT_GROUPS) {
    const builtins = defaults[group];
    const additions = uniquePaths(user.doc[group]);
    groups[group] = {
      defaults: builtins,
      user: additions,
      effective: uniquePaths([...builtins, ...additions]),
    };
    for (const item of builtins) entries.push(pathEntry(blendHeartRoot, group, item, "builtin", true));
    for (const item of additions) {
      const entry = pathEntry(blendHeartRoot, group, item, "user", false);
      entries.push(entry);
      if (!entry.valid) warnings.push(`${group}: ${item} (${entry.error})`);
    }
  }
  return {
    version: 1,
    defaults: Object.fromEntries(SKILL_MOUNT_GROUPS.map((group) => [group, groups[group].defaults])),
    user: Object.fromEntries(SKILL_MOUNT_GROUPS.map((group) => [group, groups[group].user])),
    effective: Object.fromEntries(SKILL_MOUNT_GROUPS.map((group) => [group, groups[group].effective])),
    groups,
    entries,
    warnings,
    repoSource: defaults.source,
    repoFile: defaults.file,
    userFile: user.file,
    userExists: user.exists,
  };
}

export function getSkillMountConfigSignature(blendHeartRoot) {
  const files = [
    path.join(blendHeartRoot, SKILL_MOUNT_CONFIG_REL),
    path.join(blendHeartRoot, "registry/packs.yaml"),
    resolveUserConfigPath(USER_SKILL_MOUNT_FILE),
  ];
  return files
    .map((file) => {
      try {
        const stat = fs.statSync(file);
        return `${file}:${stat.mtimeMs}:${stat.size}`;
      } catch {
        return `${file}:missing`;
      }
    })
    .join("|");
}

function yamlScalar(value) {
  return JSON.stringify(String(value));
}

function normalizePatch(patch) {
  const result = {};
  for (const group of SKILL_MOUNT_GROUPS) {
    const camel = group === "common_skills" ? "commonSkills" : "packCommonSkills";
    result[group] = uniquePaths(patch?.[group] ?? patch?.[camel]);
  }
  return result;
}

/**
 * 保存用户追加配置。仓库默认值永远不会被页面覆盖。
 * @returns {{ok:true, view: object} | {ok:false, errors: {group:string,index:number,path:string,error:string}[]}}
 */
export function saveUserSkillMountConfig(blendHeartRoot, patch) {
  const normalized = normalizePatch(patch);
  const errors = [];
  for (const group of SKILL_MOUNT_GROUPS) {
    normalized[group].forEach((raw, index) => {
      const entry = pathEntry(blendHeartRoot, group, raw, "user", false);
      if (!entry.valid) errors.push({ group, index, path: raw, error: entry.error });
    });
  }
  if (errors.length) return { ok: false, errors };

  const userFile = resolveUserConfigPath(USER_SKILL_MOUNT_FILE);
  const lines = [
    "# 用户追加 Skill 挂载。仓库默认值仍由 registry/skill-mounts.yaml 提供。",
    "# 相对路径相对 blend-heart 根目录；也支持盘符、UNC、POSIX 绝对路径。",
    "version: 1",
    "",
  ];
  for (const group of SKILL_MOUNT_GROUPS) {
    lines.push(`${group}:`);
    if (!normalized[group].length) lines.push("  []");
    else for (const item of normalized[group]) lines.push(`  - ${yamlScalar(item)}`);
    lines.push("");
  }
  fs.mkdirSync(path.dirname(userFile), { recursive: true });
  const tempFile = `${userFile}.tmp-${process.pid}`;
  fs.writeFileSync(tempFile, lines.join("\n"), "utf8");
  fs.renameSync(tempFile, userFile);
  return { ok: true, view: loadSkillMountConfig(blendHeartRoot) };
}
