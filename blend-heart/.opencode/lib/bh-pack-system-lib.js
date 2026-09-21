/**
 * Pack 流程 → input.system 扩展
 * - doc-index 目录摘要（[bh-doc-index]）
 * - 全局 system_nudge（[bh-system-nudge]）— 全 Pack 共用
 * - 可选 Pack 叠加 pack_system_nudge（[bh-pack-system]）
 */

import fs from "node:fs";
import path from "node:path";
import { loadPackConfig } from "./bh-pack-mount-lib.js";
import {
  DOC_INDEX_MARKER,
  formatDocIndexCatalogText,
} from "./bh-doc-index-lib.js";
import { resolveEffectiveLoadResult } from "./bh-batch-runtime-load-lib.js";

export { DOC_INDEX_MARKER };
export const GLOBAL_SYSTEM_NUDGE_MARKER = "[bh-system-nudge]";
export const PACK_SYSTEM_NUDGE_MARKER = "[bh-pack-system]";

/** @deprecated 用 GLOBAL_SYSTEM_NUDGE_MARKER；保留别名防旧引用 */
export const SYSTEM_NUDGE_MARKER = GLOBAL_SYSTEM_NUDGE_MARKER;

function loadPacksDoc(blendHeartRoot) {
  try {
    return loadPackConfig(blendHeartRoot);
  } catch {
    return null;
  }
}

/**
 * 解析相对 blend-heart 根的文件路径（禁止绝对路径与 ..）。
 * @param {string} blendHeartRoot
 * @param {unknown} raw
 * @returns {string|null}
 */
function resolveRootRelFile(blendHeartRoot, raw) {
  if (raw === false || raw == null) return null;
  const rel = String(raw).trim().replace(/\\/g, "/");
  if (!rel || rel === "false") return null;
  if (path.isAbsolute(rel) || rel.split("/").includes("..")) return null;
  const root = path.resolve(blendHeartRoot);
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(root + path.sep) && abs !== root) return null;
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  return abs;
}

/**
 * 全 Pack 共用系统提示。
 * 真源：registry/packs.yaml 顶层 `system_nudge`（相对 blend-heart/）
 * @param {string} blendHeartRoot
 * @returns {string|null}
 */
export function resolveGlobalSystemNudgePath(blendHeartRoot) {
  const cfg = loadPacksDoc(blendHeartRoot);
  if (!cfg) return null;
  const packsDoc = cfg.packsDoc || {};
  return resolveRootRelFile(blendHeartRoot, packsDoc.system_nudge);
}

/**
 * Pack 叠加系统提示（相对 packs/<id>/）。
 * 真源：pack.pack_system_nudge ?? defaults.pack_system_nudge
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @returns {string|null}
 */
export function resolvePackSystemNudgePath(blendHeartRoot, packId) {
  const id = String(packId || "").trim();
  if (!id) return null;
  const cfg = loadPacksDoc(blendHeartRoot);
  if (!cfg) return null;
  const packsDoc = cfg.packsDoc || {};
  const packDef = cfg.packs?.[id] || null;
  if (!packDef) return null;

  const defaults =
    packsDoc.defaults && typeof packsDoc.defaults === "object"
      ? packsDoc.defaults
      : {};
  const raw =
    packDef.pack_system_nudge !== undefined
      ? packDef.pack_system_nudge
      : defaults.pack_system_nudge;

  if (raw === false || raw == null) return null;
  const rel = String(raw).trim().replace(/\\/g, "/");
  if (!rel || rel === "false") return null;
  if (path.isAbsolute(rel) || rel.split("/").includes("..")) return null;

  const packRoot = path.resolve(blendHeartRoot, "packs", id);
  const abs = path.resolve(packRoot, rel);
  if (!abs.startsWith(packRoot + path.sep) && abs !== packRoot) return null;
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  return abs;
}

function readNudgeBody(abs) {
  if (!abs) return null;
  try {
    const body = fs.readFileSync(abs, "utf8").trim();
    return body || null;
  } catch {
    return null;
  }
}

/**
 * @param {string} blendHeartRoot
 * @returns {string|null}
 */
export function readGlobalSystemNudgeBlock(blendHeartRoot) {
  const body = readNudgeBody(resolveGlobalSystemNudgePath(blendHeartRoot));
  if (!body) return null;
  return [
    GLOBAL_SYSTEM_NUDGE_MARKER,
    "## 全局系统提示（system_nudge）",
    "全 Pack 共用纪律；短约束。细节仍按 doc-index when 再 read。",
    "",
    body,
  ].join("\n");
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @returns {string|null}
 */
export function readPackSystemNudgeBlock(blendHeartRoot, packId) {
  const body = readNudgeBody(resolvePackSystemNudgePath(blendHeartRoot, packId));
  if (!body) return null;
  return [
    PACK_SYSTEM_NUDGE_MARKER,
    "## Pack 系统提示（pack_system_nudge）",
    "本 Pack 叠加纪律；短约束。全局块见上文 system_nudge。",
    "",
    body,
  ].join("\n");
}

/**
 * 组装 Pack 模式应写入 input.system 的增量块（已存在 marker 的段落跳过）。
 * 顺序：doc-index → 全局 nudge → Pack nudge。
 * @param {string} blendHeartRoot
 * @param {string} existingSystem
 * @param {ReturnType<typeof resolveLoadResult>} [loadResult]
 * @returns {string}
 */
export function mergePackSystemPrompt(blendHeartRoot, existingSystem, loadResult) {
  const lr = loadResult || resolveEffectiveLoadResult(blendHeartRoot);
  if (lr.selection?.mountMode !== "pack" || !lr.selection?.packId) {
    return existingSystem == null ? "" : String(existingSystem);
  }

  let sys = existingSystem == null ? "" : String(existingSystem);
  const chunks = [];

  if (!sys.includes(DOC_INDEX_MARKER)) {
    const catalog = formatDocIndexCatalogText(lr.contextPack);
    if (catalog) chunks.push(catalog);
  }
  if (!sys.includes(GLOBAL_SYSTEM_NUDGE_MARKER)) {
    const global = readGlobalSystemNudgeBlock(blendHeartRoot);
    if (global) chunks.push(global);
  }
  if (!sys.includes(PACK_SYSTEM_NUDGE_MARKER)) {
    const pack = readPackSystemNudgeBlock(blendHeartRoot, lr.selection.packId);
    if (pack) chunks.push(pack);
  }
  if (!chunks.length) return sys;
  return sys.trim() ? `${sys.trim()}\n\n${chunks.join("\n\n")}` : chunks.join("\n\n");
}

/**
 * chat.params：把 Pack system 块并入 input.system（就地改）。
 * @param {string} blendHeartRoot
 * @param {{ system?: string }} input
 */
export function applyPackSystemToChatParams(blendHeartRoot, input, loadResult) {
  if (!input || typeof input !== "object") return;
  input.system = mergePackSystemPrompt(blendHeartRoot, input.system, loadResult);
}
