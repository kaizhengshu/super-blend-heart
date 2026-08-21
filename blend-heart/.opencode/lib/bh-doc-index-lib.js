/**
 * doc-index — 文档发现表：公共 ⊕ Pack 合并（同 id Pack 覆盖）
 * Spec: design-blend-heart/specs/2026-07-27-doc-index-pack叠加-设计.md
 */

import fs from "node:fs";
import path from "node:path";
import { loadYaml } from "./bh-pack-mount-lib.js";

export const DOC_INDEX_MARKER = "[bh-doc-index]";
/** 公共 INDEX（登记册） */
export const PUBLIC_DOC_INDEX_REL = "registry/doc-index.yaml";

/**
 * 解析公共 doc-index 相对路径（仅 registry/）。
 * @param {string} blendHeartRoot
 */
export function resolvePublicDocIndexRel(blendHeartRoot) {
  void blendHeartRoot;
  return PUBLIC_DOC_INDEX_REL;
}

/**
 * @param {string|null|undefined} packId
 * @param {Record<string, any>|null|undefined} packDef
 */
export function resolvePackDocIndexRel(packId, packDef) {
  if (!packId || packId === "(guide)") return null;
  if (packDef?.doc_index) return String(packDef.doc_index).replace(/\\/g, "/");
  return `packs/${packId}/doc-index.yaml`;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} rel
 */
export function loadDocIndexFile(blendHeartRoot, rel) {
  if (!rel) return null;
  const abs = path.join(blendHeartRoot, rel);
  if (!fs.existsSync(abs)) return null;
  const doc = loadYaml(abs);
  if (!doc || typeof doc !== "object") return null;
  return { rel: rel.replace(/\\/g, "/"), doc };
}

/**
 * @param {Record<string, any>} publicDoc
 * @param {Record<string, any>|null} packDoc
 */
export function mergeDocIndexDocs(publicDoc, packDoc) {
  /** @type {Record<string, any>} */
  const entries = {};
  const pubEntries =
    publicDoc?.entries && typeof publicDoc.entries === "object"
      ? publicDoc.entries
      : {};
  for (const [id, e] of Object.entries(pubEntries)) {
    entries[id] = { ...e };
  }

  /** @type {string[]} */
  const excluded = [];
  if (packDoc) {
    const excl = Array.isArray(packDoc.exclude_ids)
      ? packDoc.exclude_ids.map(String)
      : [];
    for (const id of excl) {
      if (id in entries) {
        delete entries[id];
        excluded.push(id);
      }
    }
    const packEntries =
      packDoc.entries && typeof packDoc.entries === "object"
        ? packDoc.entries
        : {};
    for (const [id, e] of Object.entries(packEntries)) {
      entries[id] = { ...(e && typeof e === "object" ? e : {}) };
    }
  }

  return { entries, excluded };
}

/**
 * @param {string} blendHeartRoot
 * @param {{ mode: string, packId?: string|null, packDef?: Record<string, any>|null }} opts
 */
export function resolveEffectiveDocIndex(blendHeartRoot, opts) {
  const { mode, packId = null, packDef = null } = opts;
  const publicRel = resolvePublicDocIndexRel(blendHeartRoot);
  const publicLoaded = loadDocIndexFile(blendHeartRoot, publicRel);
  const publicDoc = publicLoaded?.doc || {};

  if (mode !== "pack" || !packId) {
    const merged = mergeDocIndexDocs(publicDoc, null);
    return {
      ...merged,
      indexSources: {
        public: publicLoaded?.rel || publicRel,
        pack: null,
        merge: "id-override",
      },
    };
  }

  const packRel = resolvePackDocIndexRel(packId, packDef);
  const packLoaded = packRel
    ? loadDocIndexFile(blendHeartRoot, packRel)
    : null;
  const merged = mergeDocIndexDocs(publicDoc, packLoaded?.doc || null);
  return {
    ...merged,
    indexSources: {
      public: publicLoaded?.rel || publicRel,
      pack: packLoaded?.rel || null,
      merge: "id-override",
    },
  };
}

/**
 * 注入用目录摘要：有效 INDEX 全表（id+summary+when+path）。
 * @param {{ onDemand?: any[], indexSources?: any }} contextPack
 */
export function formatDocIndexCatalogText(contextPack) {
  const onDemand = Array.isArray(contextPack?.onDemand)
    ? contextPack.onDemand
    : [];
  if (!onDemand.length) return "";

  const src = contextPack?.indexSources || {};
  const lines = [
    DOC_INDEX_MARKER,
    "## 文档发现（doc-index）",
    "约定/地图按需加载目录。命中 when 再 read path；禁止预读全文。",
    src.pack
      ? `来源：公共 ${src.public} ⊕ Pack ${src.pack}`
      : `来源：公共 ${src.public || PUBLIC_DOC_INDEX_REL}`,
    "",
  ];
  for (const o of onDemand) {
    const when = o.when ? ` — when: ${o.when}` : "";
    const p = o.path ? ` → ${o.path}` : "";
    lines.push(
      `- **${o.id}**: ${o.summary || "(无摘要)"}${when}${p}`,
    );
  }
  return lines.join("\n");
}
