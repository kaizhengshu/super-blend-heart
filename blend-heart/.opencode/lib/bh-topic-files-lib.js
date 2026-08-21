/**
 * 研发任务目录树 — 开题目录 · Pack 产出 · 文件预览
 */
import fs from "node:fs";
import path from "node:path";
import { findTopicDirectory, loadPackOutputs } from "./bh-topic-contract-lib.js";

const SKIP_DIRS = new Set([".git", "node_modules", ".opencode"]);
const TEXT_EXT = new Set([
  ".md",
  ".txt",
  ".json",
  ".yaml",
  ".yml",
  ".js",
  ".mjs",
  ".ts",
  ".tsx",
  ".vue",
  ".css",
  ".html",
  ".xml",
  ".csv",
  ".log",
]);
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TREE_DEPTH = 8;

/**
 * @param {string} abs
 * @param {string} root
 */
function relSafe(abs, root) {
  const rel = path.relative(root, abs).replace(/\\/g, "/");
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel || ".";
}

/**
 * @param {string} blendHeartRoot
 * @param {string} taskId
 */
export function resolveTopicFileRoots(blendHeartRoot, taskId) {
  const found = findTopicDirectory(blendHeartRoot, taskId);
  if (!found) return { ok: false, code: "topic_not_found", taskId };

  const topicAbs = path.resolve(found.dir);
  const outputs = loadPackOutputs(blendHeartRoot);
  const packInfo = outputs[found.pack_id];
  const packOutputAbs = packInfo?.outputAbs ? path.resolve(packInfo.outputAbs) : topicAbs;

  /** Pack 产出：默认同题目录；题目录不在 pack output 下时回退为题目录 */
  let outputAbs = topicAbs;
  if (topicAbs.startsWith(packOutputAbs + path.sep) || topicAbs === packOutputAbs) {
    outputAbs = topicAbs;
  } else {
    const alt = path.join(packOutputAbs, path.basename(topicAbs));
    outputAbs = fs.existsSync(alt) ? alt : topicAbs;
  }

  const blendRoot = path.resolve(blendHeartRoot);
  const toRel = (abs) => {
    const rel = path.relative(blendRoot, abs).replace(/\\/g, "/");
    return rel.startsWith("..") ? abs.replace(/\\/g, "/") : rel;
  };

  return {
    ok: true,
    taskId,
    packId: found.pack_id,
    topicRoot: { abs: topicAbs, rel: toRel(topicAbs), label: "开题目录" },
    outputRoot: {
      abs: outputAbs,
      rel: toRel(outputAbs),
      label: "Pack 产出目录",
      sameAsTopic: path.resolve(outputAbs) === path.resolve(topicAbs),
    },
  };
}

/**
 * @param {string} dirAbs
 * @param {string} rootAbs
 * @param {number} depth
 */
function scanDir(dirAbs, rootAbs, depth = 0) {
  if (depth > MAX_TREE_DEPTH) return [];
  /** @type {any[]} */
  const nodes = [];
  let entries;
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return nodes;
  }

  entries.sort((a, b) => {
    const ad = a.isDirectory() ? 0 : 1;
    const bd = b.isDirectory() ? 0 : 1;
    if (ad !== bd) return ad - bd;
    return a.name.localeCompare(b.name);
  });

  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue;
    if (ent.isDirectory() && SKIP_DIRS.has(ent.name)) continue;
    const abs = path.join(dirAbs, ent.name);
    const rel = relSafe(abs, rootAbs);
    if (!rel) continue;

    if (ent.isDirectory()) {
      nodes.push({
        label: ent.name,
        path: rel,
        isDir: true,
        children: scanDir(abs, rootAbs, depth + 1),
      });
    } else {
      let size = 0;
      try {
        size = fs.statSync(abs).size;
      } catch {
        /* ignore */
      }
      nodes.push({
        label: ent.name,
        path: rel,
        isDir: false,
        ext: path.extname(ent.name).toLowerCase(),
        size,
      });
    }
  }
  return nodes;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} taskId
 */
export function buildTopicFileTrees(blendHeartRoot, taskId) {
  const roots = resolveTopicFileRoots(blendHeartRoot, taskId);
  if (!roots.ok) return roots;

  return {
    ...roots,
    topicTree: scanDir(roots.topicRoot.abs, roots.topicRoot.abs),
    outputTree: roots.outputRoot.sameAsTopic
      ? null
      : scanDir(roots.outputRoot.abs, roots.outputRoot.abs),
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} taskId
 * @param {string} fileRel
 * @param {"topic"|"output"} [rootKind]
 */
export function readTopicFile(blendHeartRoot, taskId, fileRel, rootKind = "topic") {
  const roots = resolveTopicFileRoots(blendHeartRoot, taskId);
  if (!roots.ok) return roots;

  const rootAbs = rootKind === "output" ? roots.outputRoot.abs : roots.topicRoot.abs;
  const normalized = String(fileRel || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  if (!normalized || normalized.includes("..")) {
    return { ok: false, code: "invalid_path", path: fileRel };
  }

  const abs = path.resolve(rootAbs, normalized);
  if (!abs.startsWith(path.resolve(rootAbs) + path.sep) && abs !== path.resolve(rootAbs)) {
    return { ok: false, code: "path_escape", path: fileRel };
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return { ok: false, code: "file_not_found", path: fileRel };
  }

  const stat = fs.statSync(abs);
  if (stat.size > MAX_FILE_BYTES) {
    return {
      ok: false,
      code: "file_too_large",
      path: fileRel,
      size: stat.size,
      maxBytes: MAX_FILE_BYTES,
    };
  }

  const ext = path.extname(abs).toLowerCase();
  const binary = !TEXT_EXT.has(ext);
  const content = binary ? null : fs.readFileSync(abs, "utf8");
  return {
    ok: true,
    path: normalized,
    root: rootKind,
    ext,
    binary,
    content,
    size: stat.size,
    markdown: ext === ".md",
  };
}
