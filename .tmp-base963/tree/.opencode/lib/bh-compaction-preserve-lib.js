/**
 * bh-compaction-preserve-lib.js — 压缩保全配置解析（跨 Pack 共用）
 *
 * 合并：defaults ＜ control/compaction-preserve/compaction-preserve.yaml
 *              ＜ packs/<pack>/compaction-preserve.yaml
 *
 * 兼容旧路径（整份当作本机层，优先于主文件+Pack 合并结果）：
 *   control/compaction-preserve/<pack>/compaction-preserve.yaml
 *   control/compaction-preserve/<pack>.yaml
 *   control/compaction-pointer/<pack>/compaction-pointer.yaml
 *   control/compaction-pointer/<pack>.yaml
 * 以及旧文件名 packs/<id>/compaction-pointer.yaml、主策略 compaction-pointer.yaml
 *
 * Schema v1：
 *   compaction_preserve_version: 1   # 亦认 compaction_pointer_version
 *   read_in_order: string[]
 *   resume_hint: string
 */

import fs from "node:fs";
import path from "node:path";
import { loadYaml, readActivePack } from "./bh-pack-mount-lib.js";

export const COMPACTION_PRESERVE_VERSION = 1;
/** @deprecated */
export const COMPACTION_POINTER_VERSION = COMPACTION_PRESERVE_VERSION;

/** 本机主策略（推荐） */
export const CONTROL_COMPACTION_PRESERVE_REL =
  "control/compaction-preserve/compaction-preserve.yaml";

/** @deprecated 旧主策略路径 */
export const CONTROL_COMPACTION_POINTER_REL =
  "control/compaction-pointer/compaction-pointer.yaml";

/** @param {string} packId */
export function compactionPreservePackRel(packId) {
  return `packs/${packId}/compaction-preserve.yaml`;
}

/** @deprecated */
export function compactionPointerPackRel(packId) {
  return `packs/${packId}/compaction-pointer.yaml`;
}

/** @deprecated */
export function compactionPointerControlRel(packId) {
  void packId;
  return CONTROL_COMPACTION_PRESERVE_REL;
}

/** @param {string} packId */
export function compactionPreserveControlPackDirRel(packId) {
  return `control/compaction-preserve/${packId}/compaction-preserve.yaml`;
}

/** @param {string} packId */
export function compactionPreserveControlFlatRel(packId) {
  return `control/compaction-preserve/${packId}.yaml`;
}

/** @deprecated */
export function compactionPointerControlPackDirRel(packId) {
  return `control/compaction-pointer/${packId}/compaction-pointer.yaml`;
}

/** @deprecated */
export function compactionPointerControlLegacyRel(packId) {
  return `control/compaction-pointer/${packId}.yaml`;
}

/**
 * @param {string} root
 * @param {string} relOrAbs
 * @returns {string|null}
 */
export function resolvePathAgainstRoot(root, relOrAbs) {
  const s = String(relOrAbs || "").trim();
  if (!s) return null;
  return path.isAbsolute(s) ? path.normalize(s) : path.resolve(root, s);
}

/**
 * @param {any} doc
 * @param {string[]} errors
 */
function normalizeDoc(doc, errors) {
  if (!doc || typeof doc !== "object") {
    return { resume_hint: "", read_in_order: [] };
  }
  const verRaw =
    doc.compaction_preserve_version ??
    doc.compaction_pointer_version ??
    COMPACTION_PRESERVE_VERSION;
  const ver = Number(verRaw);
  if (ver !== COMPACTION_PRESERVE_VERSION) {
    errors.push(`unsupported compaction_preserve_version=${ver}`);
  }
  const resume_hint = doc.resume_hint != null ? String(doc.resume_hint) : "";
  const raw = Array.isArray(doc.read_in_order) ? doc.read_in_order : [];
  const read_in_order = [];
  for (const item of raw) {
    const s = String(item || "").trim();
    if (s) read_in_order.push(s);
  }
  return { resume_hint, read_in_order };
}

/**
 * @param {string} root
 * @param {string[]} entries
 * @param {string[]} errors
 */
function filterReadInOrder(root, entries, errors) {
  /** @type {string[]} */
  const out = [];
  for (const rel of entries) {
    const abs = resolvePathAgainstRoot(root, rel);
    if (!abs) continue;
    if (!fs.existsSync(abs)) {
      errors.push(`missing: ${rel}`);
      out.push(rel);
      continue;
    }
    try {
      if (fs.statSync(abs).isDirectory()) {
        errors.push(`not a file (dir skipped): ${rel}`);
        continue;
      }
    } catch {
      errors.push(`stat failed: ${rel}`);
      continue;
    }
    out.push(rel);
  }
  return out;
}

/** @param {string} root @param {string[]} rels */
function firstExistingRel(root, rels) {
  for (const rel of rels) {
    const abs = path.join(root, rel);
    if (fs.existsSync(abs)) return { rel, abs };
  }
  return null;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} [packId] 省略则用 active_pack
 */
export function resolveCompactionPreserve(blendHeartRoot, packId) {
  const errors = [];
  const root = path.resolve(blendHeartRoot);
  const id = String(packId || readActivePack(root) || "").trim();
  if (!id) {
    return {
      packId: "",
      source: "none",
      configRel: null,
      configAbs: null,
      resume_hint: "",
      read_in_order: [],
      errors: ["no active pack"],
      sources: { control: null, pack: null },
    };
  }

  const legacyFull = firstExistingRel(root, [
    compactionPreserveControlPackDirRel(id),
    compactionPreserveControlFlatRel(id),
    compactionPointerControlPackDirRel(id),
    compactionPointerControlLegacyRel(id),
  ]);
  if (legacyFull) {
    const doc = loadYaml(legacyFull.abs) || {};
    const norm = normalizeDoc(doc, errors);
    const read_in_order = filterReadInOrder(root, norm.read_in_order, errors);
    return {
      packId: id,
      source: "legacy-control",
      configRel: legacyFull.rel,
      configAbs: legacyFull.abs,
      resume_hint: norm.resume_hint,
      read_in_order,
      errors,
      sources: { control: legacyFull.rel, pack: null },
    };
  }

  const controlHit = firstExistingRel(root, [
    CONTROL_COMPACTION_PRESERVE_REL,
    CONTROL_COMPACTION_POINTER_REL,
  ]);
  /** @type {string|null} */
  let controlRel = null;
  /** @type {ReturnType<typeof normalizeDoc>} */
  let controlNorm = { resume_hint: "", read_in_order: [] };
  if (controlHit) {
    controlRel = controlHit.rel;
    controlNorm = normalizeDoc(loadYaml(controlHit.abs) || {}, errors);
  }

  const packHit = firstExistingRel(root, [
    compactionPreservePackRel(id),
    compactionPointerPackRel(id),
  ]);
  /** @type {string|null} */
  let packSourceRel = null;
  /** @type {ReturnType<typeof normalizeDoc>} */
  let merged = { ...controlNorm };
  if (packHit) {
    packSourceRel = packHit.rel;
    const packNorm = normalizeDoc(loadYaml(packHit.abs) || {}, errors);
    merged = {
      read_in_order: packNorm.read_in_order,
      resume_hint: packNorm.resume_hint || controlNorm.resume_hint,
    };
  }

  let source = "none";
  if (controlRel && packSourceRel) source = "merged";
  else if (packSourceRel) source = "pack";
  else if (controlRel) source = "control";

  const configRel = packSourceRel || controlRel;
  const configAbs = configRel ? path.join(root, configRel) : null;
  const read_in_order = filterReadInOrder(root, merged.read_in_order, errors);

  return {
    packId: id,
    source,
    configRel,
    configAbs,
    resume_hint: merged.resume_hint,
    read_in_order,
    errors,
    sources: { control: controlRel, pack: packSourceRel },
  };
}

/** @deprecated 使用 resolveCompactionPreserve */
export function resolveCompactionPointer(blendHeartRoot, packId) {
  return resolveCompactionPreserve(blendHeartRoot, packId);
}
