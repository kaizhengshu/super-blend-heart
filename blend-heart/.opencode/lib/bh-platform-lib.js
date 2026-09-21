/**
 * =============================================================================
 * bh-platform-lib.js — 平台能力「二级开关」解析（仅跨 Pack 共用项）
 * =============================================================================
 *
 * 不是独立可执行脚本；被 import 后调用。
 *
 * 调用入口：
 *   1) create-runtime.js → resolvePlatformEffective → 挂 proximity / compaction / weak_continuation
 *   2) resolveLoadResult → LoadResult.platform
 *   3) node tools/bh-platform-effective.mjs [packId]
 *   4) bh-doctor → validatePlatformConfig
 *
 * 合并优先级（后者覆盖前者）：
 *   清单 default < packs/<id>/system-capabilities.yaml 同 id 的布尔值
 *
 * 本文件禁止写死 Pack id。
 * Pack 独有流程（门禁等）由提示词约束，不进本清单。
 * =============================================================================
 */

import fs from "node:fs";
import path from "node:path";
import { loadYaml, loadPackConfig } from "./bh-pack-mount-lib.js";

export const PLATFORM_CATALOG_REL = "registry/system-capabilities.yaml";
/** 兼容旧清单文件名 */
export const PLATFORM_CATALOG_LEGACY_REL = "registry/platform-capabilities.yaml";
/** Pack 侧：加载哪些系统基础能力 */
export const PACK_SYSTEM_CAPABILITIES_REL = (packId) =>
  `packs/${packId}/system-capabilities.yaml`;
/** 兼容旧名 */
export const PACK_PLATFORM_LEGACY_REL = (packId) =>
  `packs/${packId}/platform.yaml`;

/** @param {string} blendHeartRoot */
export function loadPlatformCatalog(blendHeartRoot) {
  let file = path.join(blendHeartRoot, PLATFORM_CATALOG_REL);
  if (!fs.existsSync(file)) {
    const legacy = path.join(blendHeartRoot, PLATFORM_CATALOG_LEGACY_REL);
    if (fs.existsSync(legacy)) file = legacy;
  }
  if (!fs.existsSync(file)) {
    return {
      system_capabilities_version: 0,
      platform_capabilities_version: 0,
      capabilities: {},
      policy: {},
      _missing: true,
      _path: path.join(blendHeartRoot, PLATFORM_CATALOG_REL),
    };
  }
  const doc = loadYaml(file) || {};
  const ver =
    doc.system_capabilities_version ??
    doc.platform_capabilities_version ??
    0;
  return {
    ...doc,
    system_capabilities_version: ver,
    platform_capabilities_version: ver,
    capabilities:
      doc.capabilities && typeof doc.capabilities === "object"
        ? doc.capabilities
        : {},
    policy: doc.policy && typeof doc.policy === "object" ? doc.policy : {},
    _missing: false,
    _path: file,
  };
}

/** @param {string} blendHeartRoot @param {string} packId */
export function loadPackPlatform(blendHeartRoot, packId) {
  if (!packId || packId === "(guide)") {
    return { capabilities: {}, _missing: true, _path: null };
  }
  const rel = PACK_SYSTEM_CAPABILITIES_REL(packId);
  const legacyRel = PACK_PLATFORM_LEGACY_REL(packId);
  let file = path.join(blendHeartRoot, rel);
  let usedRel = rel;
  if (!fs.existsSync(file)) {
    const legacy = path.join(blendHeartRoot, legacyRel);
    if (fs.existsSync(legacy)) {
      file = legacy;
      usedRel = legacyRel;
    }
  }
  if (!fs.existsSync(file)) {
    return {
      capabilities: {},
      _missing: true,
      _path: path.join(blendHeartRoot, rel),
      _rel: rel,
    };
  }
  const doc = loadYaml(file) || {};
  return {
    ...doc,
    capabilities:
      doc.capabilities && typeof doc.capabilities === "object"
        ? doc.capabilities
        : {},
    _missing: false,
    _path: file,
    _rel: usedRel,
  };
}

export function normalizePlatformPolicy(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  const missing = String(p.missing_pack_file || "use_defaults");
  const unknown = String(p.unknown_pack_key || "fail");
  return {
    missing_pack_file: ["use_defaults", "fail"].includes(missing)
      ? missing
      : "use_defaults",
    unknown_pack_key: ["fail", "warn", "ignore"].includes(unknown)
      ? unknown
      : "fail",
  };
}

function reportUnknownKeys(capabilitiesMap, known, source, mode) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warnings = [];
  if (mode === "ignore") return { errors, warnings };
  for (const id of Object.keys(capabilitiesMap || {})) {
    if (known.has(id)) continue;
    const msg = `unknown platform capability "${id}" in ${source}`;
    if (mode === "fail") errors.push(msg);
    else warnings.push(msg);
  }
  return { errors, warnings };
}

/**
 * ★ 算出某 Pack 平台共用能力最终开关
 * @param {string} blendHeartRoot
 * @param {string|null|undefined} packId
 */
export function resolvePlatformEffective(blendHeartRoot, packId) {
  const catalog = loadPlatformCatalog(blendHeartRoot);
  const policy = normalizePlatformPolicy(catalog.policy);
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const errors = [];
  /** @type {Record<string, boolean>} */
  const effective = {};

  if (catalog._missing) {
    errors.push(`missing ${PLATFORM_CATALOG_REL}`);
    return {
      packId: packId || null,
      effective,
      warnings,
      errors,
      catalog,
      policy,
      sources: {},
    };
  }

  const known = new Set(Object.keys(catalog.capabilities));
  const packFile = loadPackPlatform(blendHeartRoot, packId || "");

  if (packId && packId !== "(guide)" && packFile._missing) {
    const msg = `missing packs/${packId}/system-capabilities.yaml`;
    if (policy.missing_pack_file === "fail") {
      errors.push(`${msg} (policy.missing_pack_file=fail)`);
    } else {
      warnings.push(`${msg} — using catalog defaults`);
    }
  }

  {
    const u = reportUnknownKeys(
      packFile.capabilities,
      known,
      packFile._rel || "pack",
      policy.unknown_pack_key,
    );
    errors.push(...u.errors);
    warnings.push(...u.warnings);
  }

  for (const [id, meta] of Object.entries(catalog.capabilities)) {
    if (!meta || typeof meta !== "object") continue;
    // 1) 清单 default：无 Pack 文件或缺该 key 时的底线
    let on = meta.default === true;
    // 2) Pack 显式 true/false 覆盖 default
    if (typeof packFile.capabilities[id] === "boolean" && meta.pack_override !== false) {
      on = packFile.capabilities[id];
    } else if (typeof packFile.capabilities[id] === "boolean" && meta.pack_override === false) {
      warnings.push(
        `pack capability ${id} is platform-owned and cannot be overridden; using default=${on}`,
      );
    } else if (!packFile._missing && meta.pack_override !== false) {
      warnings.push(
        `packs/${packId}/system-capabilities.yaml missing key ${id} — using default=${on}`,
      );
    }
    effective[id] = on;
  }

  return {
    packId: packId || null,
    effective,
    warnings,
    errors,
    catalog,
    policy,
    sources: {
      packFile: packFile._missing ? null : packFile._rel,
    },
  };
}

/** @param {string} blendHeartRoot */
export function validatePlatformConfig(blendHeartRoot) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warns = [];

  const catalog = loadPlatformCatalog(blendHeartRoot);
  if (catalog._missing) {
    errors.push(`missing ${PLATFORM_CATALOG_REL}`);
    return { errors, warns };
  }
  if (!Object.keys(catalog.capabilities).length) {
    errors.push("system-capabilities.yaml has empty capabilities");
  }

  let packs = {};
  try {
    ({ packs } = loadPackConfig(blendHeartRoot));
  } catch (e) {
    errors.push(`packs load failed: ${e?.message || e}`);
    return { errors, warns };
  }

  for (const id of Object.keys(packs)) {
    const resolved = resolvePlatformEffective(blendHeartRoot, id);
    for (const e of resolved.errors) errors.push(`${id}: ${e}`);
    for (const w of resolved.warnings) {
      if (w.includes("missing packs/") || w.includes("missing key")) {
        warns.push(w);
      }
    }
  }

  return { errors, warns };
}
