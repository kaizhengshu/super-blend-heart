/**
 * 研发任务目录树 — 开题目录 · Pack 产出 · 文件预览
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { findTopicDirectory, loadPackOutputs } from "./bh-topic-contract-lib.js";
import { parseTopicProgress, TOPIC_PROGRESS_FILE } from "./bh-topic-progress-lib.js";

const SKIP_DIRS = new Set([".git", "node_modules", ".opencode"]);
const SEED_NAMES = new Set(["task-topic.md", "topic-progress.md"]);
const TEXT_EXT = new Set([
  ".md",
  ".markdown",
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

function normalizeTopicFileRel(fileRel, rootKind, roots) {
  const normalized = String(fileRel || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== ".");
  const parts = [];
  for (const seg of normalized) {
    if (seg === "..") {
      if (parts.length) parts.pop();
      continue;
    }
    parts.push(seg);
  }
  while (parts.length > 1 && parts[0] === parts[1]) parts.shift();
  if (rootKind === "output" && roots?.outputRoot?.sameAsTopic) {
    const topicBase = path.basename(String(roots?.topicRoot?.abs || ""));
    if (topicBase && parts.length > 1 && parts[0] === topicBase && parts[1] === topicBase) parts.shift();
  }
  return parts.join("/");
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

  // 兼容异常题：native_hint 可能记录 Pack 根下、题目录之外的文件。
  // 仅在确有这样的 hint 时切换根目录，正常题仍保持题目录语义。
  if (outputAbs === topicAbs && packOutputAbs !== topicAbs) {
    const hasExternalHint = topicProgressHints(topicAbs).some((hint) => {
      const raw = String(hint || "").trim();
      if (!raw) return false;
      if (path.isAbsolute(raw)) {
        const candidate = path.resolve(raw);
        return candidate.startsWith(packOutputAbs + path.sep) && !candidate.startsWith(topicAbs + path.sep);
      }
      const inTopic = path.resolve(topicAbs, raw);
      if (fs.existsSync(inTopic)) return false;
      const inPack = path.resolve(packOutputAbs, raw);
      return fs.existsSync(inPack) && !inPack.startsWith(topicAbs + path.sep);
    });
    if (hasExternalHint) outputAbs = packOutputAbs;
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
    if (ent.name.startsWith(".") && ent.name !== ".memlog.md") continue;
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

/** @param {string} topicAbs */
function topicProgressHints(topicAbs) {
  const file = path.join(topicAbs, TOPIC_PROGRESS_FILE);
  if (!fs.existsSync(file)) return [];
  try {
    return parseTopicProgress(fs.readFileSync(file, "utf8")).native_hint || [];
  } catch {
    return [];
  }
}

/** 题目录内非 seed 文件的相对路径（posix，相对题目录） */
function collectTopicArtifactRels(tree, acc = []) {
  for (const n of tree || []) {
    if (n.isDir) collectTopicArtifactRels(n.children, acc);
    else if (!SEED_NAMES.has(n.label)) acc.push(n.path);
  }
  return acc;
}

function walkRelFiles(nodes, cb) {
  for (const n of nodes || []) {
    if (n.isDir) walkRelFiles(n.children, cb);
    else if (n.path) cb(n.path);
  }
}

/** rels（posix 文件路径，按 / 分层）→ 目录树 */
function buildTreeFromRels(rels) {
  const root = [];
  for (const rel of rels) {
    const parts = rel.split("/");
    let current = root;
    let acc = "";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      acc = acc ? `${acc}/${part}` : part;
      const last = i === parts.length - 1;
      if (last) {
        current.push({ label: part, path: acc, isDir: false });
      } else {
        let dir = current.find((n) => n.isDir && n.label === part);
        if (!dir) {
          dir = { label: part, path: acc, isDir: true, children: [] };
          current.push(dir);
        }
        current = dir.children;
      }
    }
  }
  return root;
}

/**
 * Pack 产出文档：topic-progress.native_hint 指向的、位于 pack output 根下
 * 但题目录之外的规格 / 计划 / 文档（如 superpowers 的 specs/、plans/ 兄弟目录）。
 * 题目录自身的非 seed 产物也并入同一视图（前缀为题目录名），避免切换后丢失。
 * @param {string} blendHeartRoot
 * @param {{ packId?: string, topicRoot: { abs: string } }} roots
 * @returns {{ packOut: string|null, rels: string[] }}
 */
function collectPackOutputRels(blendHeartRoot, roots) {
  const outputs = loadPackOutputs(blendHeartRoot);
  const info = outputs[roots.packId];
  // 正常情况下 outputRoot 就是题目录；但 native_hint 可能记录了
  // 同一 Pack 产出根下、题目录之外的 specs/plans 等文件。此时必须
  // 回到 packs.yaml 的真实 output 根扫描，否则这些路径会被当成越界丢弃。
  const configuredPackOut = info?.outputAbs ? path.resolve(info.outputAbs) : null;
  const packOut = roots?.outputRoot?.abs ? path.resolve(roots.outputRoot.abs) : configuredPackOut;
  if (!packOut) return { packOut: null, rels: [] };

  const topicAbs = path.resolve(roots.topicRoot.abs);
  const topicBase = path.basename(topicAbs);
  const sameAsTopic = path.resolve(packOut || "") === topicAbs;
  const stripTopicBase = (rel) => {
    if (!sameAsTopic) return rel;
    if (!rel.startsWith(`${topicBase}/`)) return rel;
    return rel.slice(topicBase.length + 1);
  };
  const seen = new Set();
  const rels = [];
  const pushRel = (rel) => {
    const key = rel.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    rels.push(rel);
  };
  const pushHint = (hint) => {
    let abs = String(hint || "").trim();
    if (!abs) return;
    if (!path.isAbsolute(abs)) {
      const fromTopic = path.resolve(topicAbs, abs);
      const fromPack = path.resolve(packOut, abs);
      abs = fs.existsSync(fromTopic) ? fromTopic : fs.existsSync(fromPack) ? fromPack : path.resolve(blendHeartRoot, abs);
    }
    abs = path.resolve(abs);
    if (!fs.existsSync(abs)) return;
    const stat = fs.statSync(abs);
    if (path.basename(abs).startsWith(".") && path.basename(abs) !== ".memlog.md") return;
    if (stat.isDirectory()) {
      walkRelFiles(scanDir(abs, packOut), (r) => {
        const normalizedRel = stripTopicBase(r);
        if (normalizedRel) pushRel(normalizedRel);
      });
    } else if (stat.isFile()) {
      if (SEED_NAMES.has(path.basename(abs))) return;
      const rel = path.relative(packOut, abs).replace(/\\/g, "/");
      if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return;
      const normalizedRel = stripTopicBase(rel);
      if (!normalizedRel) return;
      pushRel(normalizedRel);
    }
  };

  for (const h of topicProgressHints(topicAbs)) pushHint(h);

  // 当 pack output 与开题目录是同一目录时，不应再加一层题目目录前缀；
  // 避免出现 topicId/topicId/xxx.md 这类双重路径展示和点击 404。
  const relForTopicOutputs = (rel) => path.relative(packOut, path.resolve(topicAbs, rel)).replace(/\\/g, "/");

  const topicOutputRels = collectTopicArtifactRels(scanDir(topicAbs, topicAbs)).map(relForTopicOutputs);
  for (const r of topicOutputRels) pushRel(r);

  return { packOut, rels: rels.sort() };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} taskId
 */
export function buildTopicFileTrees(blendHeartRoot, taskId) {
  const roots = resolveTopicFileRoots(blendHeartRoot, taskId);
  if (!roots.ok) return roots;

  const topicTree = scanDir(roots.topicRoot.abs, roots.topicRoot.abs);
  const { packOut, rels } = collectPackOutputRels(blendHeartRoot, roots);
  const outputTree = packOut && rels.length ? buildTreeFromRels(rels) : [];

  // 存在题目录之外的 Pack 产出（如 pack output 根的 specs/ plans/ 兄弟目录）时，
  // 产出根切换为 pack output 根，并如实标注"与开题目录不同路径"。
  const topicAbs = path.resolve(roots.topicRoot.abs);
  const hasExternal = Boolean(
    !roots.outputRoot.sameAsTopic &&
      packOut &&
      rels.some((rel) => {
        const abs = path.resolve(packOut, rel);
        return abs !== topicAbs && !abs.startsWith(topicAbs + path.sep);
      }),
  );

  const result = {
    ...roots,
    topicTree,
    outputTree: outputTree.length ? outputTree : null,
  };
  if (hasExternal) {
    const blendRoot = path.resolve(blendHeartRoot);
    const toRel = (abs) => {
      const rel = path.relative(blendRoot, abs).replace(/\\/g, "/");
      return rel.startsWith("..") ? abs.replace(/\\/g, "/") : rel;
    };
    result.outputRoot = {
      abs: packOut,
      rel: toRel(packOut),
      label: "Pack 产出目录",
      sameAsTopic: false,
    };
  }
  return result;
}

/**
 * 校验文件相对路径并解析为题目录/产出目录下的绝对路径（与 readTopicFile 同口径）。
 * @param {string} blendHeartRoot
 * @param {string} taskId
 * @param {string} fileRel
 * @param {"topic"|"output"} [rootKind]
 */
function resolveTopicFileAbs(blendHeartRoot, taskId, fileRel, rootKind = "topic") {
  const roots = resolveTopicFileRoots(blendHeartRoot, taskId);
  if (!roots.ok) return roots;

  const rootAbs = rootKind === "output" ? roots.outputRoot.abs : roots.topicRoot.abs;
  const normalized = normalizeTopicFileRel(fileRel, rootKind, roots);
  if (!normalized || normalized.includes("..")) {
    return { ok: false, code: "invalid_path", path: fileRel };
  }

  const abs = path.resolve(rootAbs, normalized);
  if (!abs.startsWith(path.resolve(rootAbs) + path.sep) && abs !== path.resolve(rootAbs)) {
    return { ok: false, code: "path_escape", path: fileRel };
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    if (rootKind === "output" && roots.outputRoot.sameAsTopic) {
      const topicBase = path.basename(String(roots?.topicRoot?.abs || ""));
      const noPrefix = normalized.startsWith(`${topicBase}/`) ? normalized.slice(topicBase.length + 1) : "";
      if (noPrefix) {
        const fallback = path.resolve(rootAbs, noPrefix);
        if (fs.existsSync(fallback) && fs.statSync(fallback).isFile()) {
          return { ok: true, abs: fallback, normalized: noPrefix, root: rootKind };
        }
      }
    }
    return { ok: false, code: "file_not_found", path: fileRel };
  }
  return { ok: true, abs, normalized, root: rootKind };
}

function formatModifiedAt(stat) {
  const mtimeMs = Number(stat?.mtimeMs || 0);
  return {
    modifiedAt: String(mtimeMs),
    modifiedAtIso: Number.isFinite(mtimeMs) ? new Date(mtimeMs).toISOString() : "",
    mtime: mtimeMs,
  };
}

function matchModifiedAt(stat, expectedModifiedAt) {
  if (expectedModifiedAt === undefined || expectedModifiedAt === null) return true;
  const rawExpected = String(expectedModifiedAt).trim();
  if (!rawExpected) return true;
  const st = formatModifiedAt(stat);
  return st.modifiedAt === rawExpected || st.modifiedAtIso === rawExpected;
}

/**
 * 在操作系统文件管理器中打开文件所在目录（Windows/macOS 定位选中该文件）。
 * @param {string} abs
 * @param {(info: { event: string, code?: number|null, message?: string }) => void} [onEvent]
 */
function revealInFolder(abs, onEvent) {
  const dir = path.dirname(abs);
  const opts = { detached: true, stdio: "ignore", windowsHide: true };
  /** @type {[string, string[]]} */
  let command;
  if (process.platform === "win32") {
    // cmd start 走 ShellExecute 语义，从后台/隐藏进程拉起 explorer 更可靠
    command = ["cmd.exe", ["/c", "start", "", "explorer.exe", "/select," + abs]];
  } else if (process.platform === "darwin") {
    command = ["open", ["-R", abs]];
  } else {
    command = ["xdg-open", [dir]];
  }
  const child = spawn(command[0], command[1], opts);
  child.on("error", (e) => onEvent?.({ event: "error", message: String(e?.message || e?.code || "spawn_error") }));
  child.on("spawn", () => onEvent?.({ event: "spawn" }));
  child.on("exit", (code) => onEvent?.({ event: "exit", code }));
  child.unref();
}

/**
 * 打开文件所在文件夹（文件管理器中定位到该文件），供详情页「打开文件夹」使用。
 * @param {string} blendHeartRoot
 * @param {string} taskId
 * @param {string} fileRel
 * @param {"topic"|"output"} [rootKind]
 * @param {(info: { event: string, code?: number|null, message?: string }) => void} [onEvent]
 */
export function openTopicFileFolder(blendHeartRoot, taskId, fileRel, rootKind = "topic", onEvent) {
  const resolved = resolveTopicFileAbs(blendHeartRoot, taskId, fileRel, rootKind);
  if (!resolved.ok) return resolved;

  revealInFolder(resolved.abs, onEvent);
  return {
    ok: true,
    path: resolved.normalized,
    root: resolved.root,
    abs: resolved.abs,
    opened: true,
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} taskId
 * @param {string} fileRel
 * @param {"topic"|"output"} [rootKind]
 */
export function readTopicFile(blendHeartRoot, taskId, fileRel, rootKind = "topic") {
  const resolved = resolveTopicFileAbs(blendHeartRoot, taskId, fileRel, rootKind);
  if (!resolved.ok) return resolved;
  const { abs, normalized } = resolved;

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
  const isMarkdown = ext === ".md" || ext === ".markdown";
  return {
    ok: true,
    path: normalized,
    root: rootKind,
    ext,
    binary,
    ...formatModifiedAt(stat),
    content,
    size: stat.size,
    isMarkdown,
    markdown: isMarkdown, // 兼容旧字段
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} taskId
 * @param {string} fileRel
 * @param {"topic"|"output"} [rootKind]
 * @param {string} fileContent
 * @param {string|number|null} [expectedModifiedAt]
 */
export function writeTopicFile(
  blendHeartRoot,
  taskId,
  fileRel,
  fileContent,
  rootKind = "topic",
  expectedModifiedAt = null,
) {
  const resolved = resolveTopicFileAbs(blendHeartRoot, taskId, fileRel, rootKind);
  if (!resolved.ok) return resolved;

  const { abs, normalized } = resolved;
  const stat = fs.statSync(abs);
  if (!matchModifiedAt(stat, expectedModifiedAt)) {
    return { ok: false, code: "file_conflict", path: fileRel, expectedModifiedAt, currentModifiedAt: formatModifiedAt(stat).modifiedAt };
  }
  const payload = String(fileContent == null ? "" : fileContent);
  fs.writeFileSync(abs, payload, "utf8");
  const next = fs.statSync(abs);
  return {
    ok: true,
    path: normalized,
    root: rootKind,
    bytes: Buffer.byteLength(payload, "utf8"),
    ...formatModifiedAt(next),
  };
}
