/**
 * registry/ 路径体检：packs.yaml · packs 体 · doc-index path
 */

import fs from "node:fs";
import path from "node:path";
import { loadPackConfig, resolveSkillPath } from "./bh-pack-mount-lib.js";
import { loadDocIndexFile, resolvePublicDocIndexRel } from "./bh-doc-index-lib.js";

/**
 * @param {string} blendHeartRoot
 * @returns {{ errors: string[], warns: string[] }}
 */
export function validateRegistryPaths(blendHeartRoot) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const warns = [];

  const exists = (rel) => fs.existsSync(resolveSkillPath(blendHeartRoot, rel));

  let packsDoc;
  try {
    packsDoc = loadPackConfig(blendHeartRoot);
  } catch (e) {
    errors.push(`packs load failed: ${e?.message || e}`);
    return { errors, warns };
  }

  const { packs, commonPaths, packCommonPaths } = packsDoc;
  const skillPaths = Array.isArray(commonPaths) ? commonPaths.map(String) : [];
  for (const p of skillPaths) {
    if (!exists(p)) {
      errors.push(`packs.yaml common_skills missing path ${p}`);
    }
  }
  for (const p of Array.isArray(packCommonPaths) ? packCommonPaths.map(String) : []) {
    if (!exists(p)) {
      errors.push(`packs.yaml pack_common_skills missing path ${p}`);
    }
  }

  for (const [id, def] of Object.entries(packs || {})) {
    const body = `packs/${id}`;
    if (!exists(body)) {
      errors.push(`packs.yaml pack ${id}: missing body ${body}`);
    }
    const packSkills = Array.isArray(def?.skills) ? def.skills.map(String) : [];
    for (const p of packSkills) {
      if (!exists(p)) {
        errors.push(`packs.yaml pack ${id} skills missing path ${p}`);
      }
    }

    const packIndexRel = `packs/${id}/doc-index.yaml`;
    if (!exists(packIndexRel)) continue;
    const loaded = loadDocIndexFile(blendHeartRoot, packIndexRel);
    const entries = loaded?.doc?.entries;
    if (!entries || typeof entries !== "object") continue;
    for (const [eid, ent] of Object.entries(entries)) {
      if (!ent?.path) continue;
      if (!exists(String(ent.path))) {
        errors.push(`doc-index ${id}/${eid}: missing path ${ent.path}`);
      }
    }
  }

  const publicRel = resolvePublicDocIndexRel(blendHeartRoot);
  const publicIndex = loadDocIndexFile(blendHeartRoot, publicRel);
  const publicEntries = publicIndex?.doc?.entries;
  if (publicEntries && typeof publicEntries === "object") {
    for (const [eid, ent] of Object.entries(publicEntries)) {
      if (!ent?.path) continue;
      if (!exists(String(ent.path))) {
        errors.push(`doc-index public/${eid}: missing path ${ent.path}`);
      }
    }
  }

  return { errors, warns };
}

/** @deprecated 使用 validateRegistryPaths */
export function validateCapabilitiesIndex(blendHeartRoot) {
  return validateRegistryPaths(blendHeartRoot);
}
