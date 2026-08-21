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
import { summarizeProjectMap } from "./bh-route-lib.js";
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
    `active_pack: ${user.active_pack || resolveActivePackId(blendHeartRoot).packId}`,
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
  /** @type {{ id: string, name: string, bucket: string, path: string, description: string }[]} */
  const rows = [];
  if (!fs.existsSync(skillsRoot)) return rows;

  const buckets = ["pack", "shared", "local"];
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
            description,
          });
        } else {
          walk(full, path.join(relPrefix, ent.name));
        }
      }
    };
    walk(dir, bucket);
  }
  return rows.sort((a, b) => a.path.localeCompare(b.path));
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
