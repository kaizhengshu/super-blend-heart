/**
 * 控制台设置模块 — pack-load / packs / skills / platform / systems
 */
import fs from "node:fs";
import path from "node:path";
import {
  loadPackConfig,
  listDisabledPacks,
  resolveActivePackId,
  resolvePackLoadYamlPath,
  loadYaml,
  listSkillNamesUnder,
  LOCAL_SKILLS_REL,
} from "./bh-pack-mount-lib.js";
import { loadPlatformCatalog } from "./bh-platform-lib.js";
import { summarizeProjectMap, saveProjectMapSystems } from "./bh-route-lib.js";
import { listJobs } from "./bh-batch-jobs-lib.js";
import {
  getConfigPackDetailExtended,
  packCapSummary,
  readPackConfigFile,
  buildPackDocIndexView,
  buildPackCapOverrideView,
} from "./bh-console-pack-detail-lib.js";
import {
  listCapabilitiesFromCatalog,
} from "./bh-platform-cap-meta.js";
import {
  loadSkillMountConfig,
  saveUserSkillMountConfig,
} from "./bh-skill-mount-config-lib.js";

/**
 * @param {string} blendHeartRoot
 */
export function buildPackLoadConfig(blendHeartRoot) {
  const { user, packs } = loadPackConfig(blendHeartRoot);
  const active = resolveActivePackId(blendHeartRoot);
  return {
    activePack: active.packId,
    activeSource: active.source,
    disabledPacks: listDisabledPacks(user),
    availablePacks: Object.keys(packs).map((id) => ({
      id,
      label: packs[id]?.label ? String(packs[id].label) : id,
    })),
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {{ disabledPacks?: string[] }} patch
 */
export function patchPackLoadConfig(blendHeartRoot, patch) {
  const loc = resolvePackLoadYamlPath(blendHeartRoot);
  const user = loadYaml(loc.abs) || {};
  if (Array.isArray(patch.disabledPacks)) {
    user.disabled_packs = patch.disabledPacks.map(String);
  }
  if ("local_skills" in user) delete user.local_skills;
  fs.mkdirSync(path.dirname(loc.abs), { recursive: true });
  const lines = [
    "# Pack 装载选择（由控制台维护 disabled_packs）",
    "",
    "disabled_packs:",
  ];
  const disabled = listDisabledPacks(user);
  if (!disabled.length) lines.push("  []");
  else for (const d of disabled) lines.push(`  - ${d}`);
  fs.writeFileSync(loc.abs, lines.join("\n") + "\n", "utf8");
  return buildPackLoadConfig(blendHeartRoot);
}

/**
 * @param {string} blendHeartRoot
 */
export function listConfigPacks(blendHeartRoot) {
  const { packs } = loadPackConfig(blendHeartRoot);
  return Object.entries(packs).map(([id, def]) => ({
    id,
    label: def?.label ? String(def.label) : id,
    routeId: def?.route_id != null ? String(def.route_id) : null,
    agent: def?.agent ? String(def.agent) : null,
    entry: def?.entry ? String(def.entry) : null,
    entryType: def?.entry_type ? String(def.entry_type) : null,
    output: def?.output ? String(def.output) : null,
    capSummary: packCapSummary(blendHeartRoot, id),
    docIndexCount: buildPackDocIndexView(blendHeartRoot, id, "effective")?.counts?.effective ?? 0,
  }));
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
export function getConfigPackDetail(blendHeartRoot, packId) {
  return getConfigPackDetailExtended(blendHeartRoot, packId);
}

export {
  readPackConfigFile,
  buildPackDocIndexView,
  buildPackCapOverrideView,
  buildPackCapabilitiesView,
  readRepoRelativeFile,
  patchPackCapability,
} from "./bh-console-pack-detail-lib.js";

/**
 * @param {string} blendHeartRoot
 */
export function listSkillsCatalog(blendHeartRoot) {
  const skillsRoot = path.join(blendHeartRoot, "skills");
  const mountConfig = loadSkillMountConfig(blendHeartRoot);
  /** @type {{ id: string, name: string, bucket: string, path: string, displayPath?: string, absolutePath?: string, source?: string, mountGroup?: string, description: string }[]} */
  const rows = [];

  const buckets = ["global", "hourly", "pack", "shared", "local"];
  for (const bucket of buckets) {
    const dir =
      bucket === "local"
        ? path.join(blendHeartRoot, LOCAL_SKILLS_REL)
        : path.join(skillsRoot, bucket);
    if (!fs.existsSync(dir)) continue;
    const walk = (d, relPrefix) => {
      let entries;
      try {
        entries = fs.readdirSync(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const full = path.join(d, ent.name);
        const skillMd = path.join(full, "SKILL.md");
        if (fs.existsSync(skillMd)) {
          const rel = path.join(relPrefix, ent.name).replace(/\\/g, "/");
          let description = "";
          try {
            const head = fs.readFileSync(skillMd, "utf8").slice(0, 500);
            const m = head.match(/^description:\s*(.+)$/m);
            if (m) description = m[1].trim();
          } catch {
            /* ignore */
          }
          rows.push({
            id: rel.replace(/\//g, "-"),
            name: ent.name,
            bucket,
            path: `skills/${rel}`.replace(/\/+/g, "/"),
            displayPath: `skills/${rel}`.replace(/\/+/g, "/"),
            description,
          });
        } else {
          walk(full, path.join(relPrefix, ent.name));
        }
      }
    };
    walk(dir, bucket);
  }

  const seenExternal = new Set();
  for (const entry of mountConfig.entries) {
    if (entry.source !== "user") continue;
    if (!entry.valid || seenExternal.has(`${entry.group}:${entry.abs}`)) continue;
    seenExternal.add(`${entry.group}:${entry.abs}`);
    const walkExternal = (dir) => {
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const full = path.join(dir, ent.name);
        const skillMd = path.join(full, "SKILL.md");
        if (fs.existsSync(skillMd)) {
          let description = "";
          try {
            const head = fs.readFileSync(skillMd, "utf8").slice(0, 500);
            const m = head.match(/^description:\s*(.+)$/m);
            if (m) description = m[1].trim();
          } catch {
            /* ignore */
          }
          rows.push({
            id: `external-${entry.group}-${entry.abs.replace(/[\\/:]/g, "-")}-${path.relative(entry.abs, full).replace(/\\/g, "-")}`,
            name: ent.name,
            bucket: "external",
            path: entry.path,
            displayPath: entry.path,
            absolutePath: full,
            source: entry.source,
            mountGroup: entry.group,
            description,
          });
        } else {
          walkExternal(full);
        }
      }
    };
    if (fs.existsSync(path.join(entry.abs, "SKILL.md"))) {
      const name = path.basename(entry.abs);
      let description = "";
      try {
        const head = fs.readFileSync(path.join(entry.abs, "SKILL.md"), "utf8").slice(0, 500);
        const m = head.match(/^description:\s*(.+)$/m);
        if (m) description = m[1].trim();
      } catch {
        /* ignore */
      }
      rows.push({
        id: `external-${entry.group}-${entry.abs.replace(/[\\/:]/g, "-")}-${name}`,
        name,
        bucket: "external",
        path: entry.path,
        displayPath: entry.path,
        absolutePath: entry.abs,
        source: entry.source,
        mountGroup: entry.group,
        description,
      });
    } else {
      walkExternal(entry.abs);
    }
  }
  return rows.sort((a, b) => a.path.localeCompare(b.path));
}

/** @param {string} blendHeartRoot */
export function getSkillMountConfigView(blendHeartRoot) {
  return loadSkillMountConfig(blendHeartRoot);
}

/** @param {string} blendHeartRoot @param {object} patch */
export function patchSkillMountConfig(blendHeartRoot, patch) {
  return saveUserSkillMountConfig(blendHeartRoot, patch);
}

/**
 * @param {string} blendHeartRoot
 */
export function buildPlatformConfigView(blendHeartRoot) {
  const catalog = loadPlatformCatalog(blendHeartRoot);
  const readRel = (rel) => {
    const abs = path.join(blendHeartRoot, rel);
    if (!fs.existsSync(abs)) return { rel, content: "", missing: true };
    return { rel, content: fs.readFileSync(abs, "utf8"), missing: false };
  };

  const catalogFile = readRel("registry/system-capabilities.yaml");
  const catalogCaps = catalog.capabilities || {};
  const capabilities = listCapabilitiesFromCatalog(catalogCaps).map((cap) => {
    const paramFileContent = cap.paramFile ? readRel(cap.paramFile) : null;
    const implFileContent = cap.implFile ? readRel(cap.implFile) : null;
    return {
      ...cap,
      registrySummary: cap.summary,
      paramFileContent,
      implFileContent,
    };
  });

  return {
    catalog: {
      version: catalog.system_capabilities_version || 0,
      capabilities: catalogCaps,
      policy: catalog.policy || {},
    },
    catalogFile,
    capabilities,
  };
}

/**
 * @param {string} blendHeartRoot
 */
export function buildSystemsView(blendHeartRoot) {
  const map = summarizeProjectMap(blendHeartRoot);
  return {
    ok: map.ok,
    markdown: map.markdown,
    rows: map.rows,
  };
}

/**
 * 校验控制台提交的系统行（新增/修改共用）。
 * @param {{ id?: string, path?: string, guide?: string }} raw
 * @returns {{ ok: true, value: {id:string,path:string,guide:string} } | { ok: false, error: string }}
 */
function normalizeSystemsRow(raw) {
  const id = String(raw?.id ?? "").trim();
  const path = String(raw?.path ?? "").trim();
  const guide = String(raw?.guide ?? "").trim();
  if (!id) return { ok: false, error: "id_required" };
  if (!/^[a-z][a-z0-9-]*$/.test(id)) return { ok: false, error: "invalid_id" };
  if (!path) return { ok: false, error: "path_required" };
  return { ok: true, value: { id, path, guide: guide || "-" } };
}

/**
 * 新增系统行，写回用户目录 project_map.md。
 * @param {string} blendHeartRoot
 * @param {{ id?: string, path?: string, guide?: string }} input
 * @returns {{ ok: true, view: object } | { ok: false, error: string }}
 */
export function addSystemsRow(blendHeartRoot, input) {
  const norm = normalizeSystemsRow(input);
  if (!norm.ok) return norm;
  const rows = summarizeProjectMap(blendHeartRoot).rows.map((r) => ({ ...r }));
  if (rows.some((r) => r.id === norm.value.id)) {
    return { ok: false, error: "duplicate_id", id: norm.value.id };
  }
  rows.push(norm.value);
  const saved = saveProjectMapSystems(blendHeartRoot, rows);
  if (!saved.ok) return saved;
  return { ok: true, view: buildSystemsView(blendHeartRoot) };
}

/**
 * 修改系统行（支持改名：body.id 为改后 ID），写回用户目录 project_map.md。
 * @param {string} blendHeartRoot
 * @param {string} id
 * @param {{ id?: string, path?: string, guide?: string }} input
 * @returns {{ ok: true, view: object } | { ok: false, error: string }}
 */
export function updateSystemsRow(blendHeartRoot, id, input) {
  const rows = summarizeProjectMap(blendHeartRoot).rows.map((r) => ({ ...r }));
  const idx = rows.findIndex((r) => r.id === id);
  if (idx < 0) return { ok: false, error: "not_found", id };
  const norm = normalizeSystemsRow({
    id: input?.id != null && String(input.id).trim() ? input.id : rows[idx].id,
    path: input?.path != null && String(input.path).trim() ? input.path : rows[idx].path,
    guide: input?.guide != null ? input.guide : rows[idx].guide,
  });
  if (!norm.ok) return norm;
  if (rows.some((r, i) => i !== idx && r.id === norm.value.id)) {
    return { ok: false, error: "duplicate_id", id: norm.value.id };
  }
  rows[idx] = norm.value;
  const saved = saveProjectMapSystems(blendHeartRoot, rows);
  if (!saved.ok) return saved;
  return { ok: true, view: buildSystemsView(blendHeartRoot) };
}

/**
 * 删除系统行，写回用户目录 project_map.md。
 * @param {string} blendHeartRoot
 * @param {string} id
 * @returns {{ ok: true, view: object } | { ok: false, error: string }}
 */
export function deleteSystemsRow(blendHeartRoot, id) {
  const rows = summarizeProjectMap(blendHeartRoot).rows.map((r) => ({ ...r }));
  const next = rows.filter((r) => r.id !== id);
  if (next.length === rows.length) return { ok: false, error: "not_found", id };
  const saved = saveProjectMapSystems(blendHeartRoot, next);
  if (!saved.ok) return saved;
  return { ok: true, view: buildSystemsView(blendHeartRoot) };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} [topicId]
 */
export function findEnrollJobForTopic(blendHeartRoot, topicId) {
  return (
    listJobs(blendHeartRoot).find(
      (j) =>
        String(/** @type {any} */ (j).kind) === "workflow" &&
        /** @type {any} */ (j).continue === true &&
        String(/** @type {any} */ (j).topicId || "") === String(topicId || ""),
    ) || null
  );
}
