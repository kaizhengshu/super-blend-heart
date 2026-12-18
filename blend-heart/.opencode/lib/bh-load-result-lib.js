/**
 * LoadResult — 装载器唯一出口（协议 P3 五字段 · v1 最小实现）
 * Spec: design-blend-heart/specs/2026-07-23-底座架构-需求讨论.md §5.9 P3
 *
 * 宿主与插件只应通过 resolveLoadResult → applyLoadResultToConfig 消费装载结果，
 * 不散装 resolveMount + applyMountToConfig（迁移期 mount 仍由本模块内部生成）。
 */

import fs from "node:fs";
import path from "node:path";
import {
  applyMountToConfig,
  listSkillNamesUnder,
  loadPackConfig,
  resolveGuideMount,
  resolveMount,
  resolveMountForPack,
  resolveSkillPath,
} from "./bh-pack-mount-lib.js";
import { resolvePlatformEffective } from "./bh-platform-lib.js";
import { scanContextPackStable } from "./bh-context-threat-lib.js";
import { resolveEffectiveDocIndex } from "./bh-doc-index-lib.js";

/** @typedef {'auto' | 'guide' | 'pack'} LoadResultMode */

/**
 * @param {string} blendHeartRoot
 * @param {LoadResultMode} mode
 * @param {string|null} [packId]
 * @param {Record<string, any>|null} [packDef]
 */
function buildContextPack(blendHeartRoot, mode, packId = null, packDef = null) {
  /** @type {{ id: string, path: string, tier: 'stable' }[]} */
  const stable = [
    {
      id: "agents-lens",
      path: "AGENTS.md",
      tier: "stable",
    },
  ];

  if (mode === "guide") {
    const threatScan = scanContextPackStable(blendHeartRoot, stable);
    return {
      stable,
      session: [],
      onDemand: [],
      indexSources: {
        public: null,
        pack: null,
        merge: "id-override",
      },
      threatScan,
    };
  }

  const effective = resolveEffectiveDocIndex(blendHeartRoot, {
    mode,
    packId,
    packDef,
  });
  const { entries, indexSources } = effective;

  // session 档保留空数组（兼容 LoadResult 形状）；发现目录一律走 onDemand 全表
  const session = [];

  const onDemand = Object.entries(entries).map(([id, e]) => ({
    id,
    summary: e?.summary ? String(e.summary) : "",
    path: e?.path ? String(e.path) : "",
    when: e?.when ? String(e.when) : "",
    kind: e?.kind ? String(e.kind) : "",
    tier: "onDemand",
  }));

  const threatScan = scanContextPackStable(blendHeartRoot, stable);

  return { stable, session, onDemand, indexSources, threatScan };
}

/**
 * @param {ReturnType<typeof resolveMount>} mount
 * @param {LoadResultMode} mode
 * @param {string} blendHeartRoot
 */
function buildCoreSlot(mount, mode, blendHeartRoot) {
  if (mode === "guide") {
    return {
      packId: null,
      module: null,
      entry: null,
      entry_type: null,
      agent: "bh-welcome",
      label: "开题引导",
      route_id: null,
    };
  }

  const packId = mount.active_pack;
  const moduleRel = `packs/${packId}`;
  const moduleAbs = path.join(blendHeartRoot, moduleRel);
  return {
    packId,
    module: fs.existsSync(moduleAbs) ? moduleRel : null,
    entry: mount.entry,
    entry_type: mount.entry_type,
    agent: mount.agent || (mount.entry_type === "agent" ? mount.entry : null),
    label: mount.label,
    route_id: mount.route_id,
  };
}

/**
 * @param {ReturnType<typeof resolveMount>} _mount
 * @param {any} _packDef
 * @param {string} _blendHeartRoot
 */
function buildTools(_mount, _packDef, _blendHeartRoot) {
  return {
    base: "opencode-host",
    note: "宿主基座 Tools（OpenCode read/edit/bash/MCP）；团队脚本经 tools/ 主动调用，不进装载 INDEX",
  };
}

/**
 * @param {ReturnType<typeof resolveMount>} mount
 */
function buildSkills(mount) {
  return {
    paths: mount.paths,
    paths_abs: mount.paths_abs,
    names: mount.skills,
    permission: mount.skill_permission,
    dropped: mount.dropped,
    missing_paths: mount.missing_paths,
  };
}

/**
 * @param {ReturnType<typeof resolveMount>} mount
 * @param {string} blendHeartRoot
 * @param {string[]} [extraSkillPaths]
 */
export function mergeSkillPaths(mount, blendHeartRoot, extraSkillPaths) {
  if (!extraSkillPaths?.length) return mount;
  const paths = [...mount.paths];
  const paths_abs = [...mount.paths_abs];
  const seen = new Set(paths.map((p) => p.replace(/\\/g, "/")));
  const skillNames = new Set(mount.skills);
  // Keep Pack allow/deny rules. Re-scanning all base directories here would
  // silently allow a Pack skill simply because a different skill was appended.
  const skill_permission = { ...mount.skill_permission };
  for (const rel of extraSkillPaths) {
    const norm = String(rel).replace(/\\/g, "/").replace(/\/+$/, "");
    if (!norm) continue;
    const abs = resolveSkillPath(blendHeartRoot, norm);
    if (!fs.existsSync(abs)) throw Error("追加技能目录不可用：" + norm);
    const names = listSkillNamesUnder(abs);
    if (!names.length) throw Error("追加技能目录没有有效技能：" + norm);
    const actual = fs.realpathSync(abs);
    for (const name of names) {
      for (const existing of paths_abs) {
        if (!fs.existsSync(existing)) continue;
        const previous = fs.realpathSync(existing);
        const relative = path.relative(previous, actual);
        const sameOrWithin = !relative || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative));
        if (!sameOrWithin && listSkillNamesUnder(existing).includes(name))
          throw Error("追加技能与已挂载技能同名，请先选定唯一来源：" + name);
      }
      skillNames.add(name);
      skill_permission[name] = "allow";
    }
    if (!seen.has(norm)) {
      seen.add(norm);
      paths.push(norm);
      paths_abs.push(abs);
    }
  }
  const skills = [...skillNames].sort();
  return {
    ...mount,
    paths,
    paths_abs,
    skills,
    skill_permission,
  };
}

/**
 * 装载器唯一出口：产出 LoadResult 五字段 + 内部 mount（供 apply 用）。
 *
 * @param {string} blendHeartRoot
 * @param {{ mode?: LoadResultMode, packIdOverride?: string, skillPathsOverride?: string[] }} [options]
 */
export function resolveLoadResult(blendHeartRoot, options = {}) {
  /** @type {LoadResultMode} */
  let mode = options.mode || "auto";
  if (mode === "auto") mode = "guide";

  let mount =
    mode === "guide"
      ? resolveGuideMount(blendHeartRoot)
      : options.packIdOverride
        ? resolveMountForPack(blendHeartRoot, options.packIdOverride, "batch-override")
        : resolveMount(blendHeartRoot);

  mount = mergeSkillPaths(mount, blendHeartRoot, options.skillPathsOverride);

  let disabledPacks = [];
  let packDef = null;
  try {
    const { user, packs } = loadPackConfig(blendHeartRoot);
    disabledPacks = Array.isArray(user.disabled_packs)
      ? user.disabled_packs.map(String)
      : [];
    if (mode === "pack" && mount.active_pack) {
      packDef = packs[mount.active_pack] || null;
    }
  } catch {
    // loadPackConfig errors surface on mount.error
  }

  const packId =
    mode === "guide" || mount.active_pack === "(guide)"
      ? null
      : mount.active_pack;

  const platform = resolvePlatformEffective(blendHeartRoot, packId);

  return {
    loadResultVersion: 1,
    at: new Date().toISOString(),
    selection: {
      packId,
      source: mount.source,
      mountMode: mode,
      disabledPacks,
    },
    tools: buildTools(mount, packDef, blendHeartRoot),
    skills: buildSkills(mount),
    contextPack: buildContextPack(blendHeartRoot, mode, packId, packDef),
    coreSlot: buildCoreSlot(mount, mode, blendHeartRoot),
    platform: {
      packId: platform.packId,
      effective: platform.effective,
      warnings: platform.warnings,
      sources: platform.sources,
    },
    errors: [
      ...(mount.error ? [String(mount.error)] : []),
      ...platform.errors,
    ],
    /** @internal 迁移期：apply 用；写 debug 时剥离 */
    _mount: mount,
  };
}

/**
 * @param {ReturnType<typeof resolveLoadResult>} loadResult
 */
export function toLoadResultPublic(loadResult) {
  const { _mount, ...rest } = loadResult;
  return {
    ...rest,
    mountSummary: _mount
      ? {
          active_pack: _mount.active_pack,
          paths: _mount.paths,
          skills: _mount.skills,
          error: _mount.error,
        }
      : null,
  };
}

/**
 * @param {Record<string, any>} config
 * @param {ReturnType<typeof resolveLoadResult>} loadResult
 */
export function applyLoadResultToConfig(config, loadResult) {
  const mount = loadResult._mount;
  if (!mount) {
    throw new Error("applyLoadResultToConfig: missing internal _mount");
  }
  applyMountToConfig(config, mount);
}
