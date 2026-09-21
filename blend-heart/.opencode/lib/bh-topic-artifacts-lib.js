/** One file index for the topic tree, misplaced artifacts and preview authorization. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { findTopicDirectory, loadPackOutputs } from "./bh-topic-contract-lib.js";
import { parseTopicProgress, resolveNativeHint, TOPIC_PROGRESS_FILE } from "./bh-topic-progress-lib.js";

const SEEDS = new Set(["task-topic.md", TOPIC_PROGRESS_FILE]);
const SKIP = new Set([".git", "node_modules", ".opencode", ".ssh", ".aws", "control"]);
const POSIX = value => value.replace(/\\/g, "/");
const key = value => process.platform === "win32" ? value.toLowerCase() : value;
const inside = (root, file) => { const rel = path.relative(root, file); return !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${path.sep}`); };

export function resolveTopicFileRoots(root, taskId) {
  const found = findTopicDirectory(root, taskId);
  if (!found) return { ok: false, code: "topic_not_found", taskId };
  const abs = path.resolve(found.dir), rel = POSIX(abs);
  return { ok: true, taskId, packId: found.pack_id,
    topicRoot: { abs, rel, label: "开题目录" },
    outputRoot: { abs, rel, label: "Pack 产出目录", sameAsTopic: true } };
}

function permitted(file, topic, checkedParents) {
  const parts = path.resolve(file).split(path.sep);
  if (parts.some(part => SKIP.has(part.toLowerCase()))) return false;
  if (/^(?:\.env(?:\.|$)|id_(?:rsa|ed25519)|(?:auth|credentials|secrets)\.(?:json|ya?ml))/.test(path.basename(file).toLowerCase())) return false;
  // Exact hints do not grant access to another topic or a symlink's target.
  const visited = [];
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    if (checkedParents.has(dir)) break;
    visited.push(dir);
    if (fs.existsSync(path.join(dir, "task-topic.md")) && !inside(dir, topic)) return false;
    try { if (fs.lstatSync(dir).isSymbolicLink()) return false; } catch { /* missing parents */ }
    if (path.dirname(dir) === dir) break;
  }
  for (const dir of visited) checkedParents.add(dir);
  try { if (fs.lstatSync(file).isSymbolicLink()) return false; } catch { /* missing hint stays visible */ }
  return true;
}

function scan(dir, topic, checkedParents, depth = 0) {
  if (depth > 8) return [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name)).flatMap(ent => {
    const abs = path.join(dir, ent.name);
    if (ent.isSymbolicLink() || !permitted(abs, topic, checkedParents)) return [];
    if (!ent.isDirectory() && ent.name.startsWith(".") && ent.name !== ".memlog.md") return [];
    const node = { label: ent.name, path: POSIX(path.relative(topic, abs)), isDir: ent.isDirectory() };
    if (ent.isDirectory()) return [{ ...node, children: scan(abs, topic, checkedParents, depth + 1) }];
    if (!ent.isFile()) return [];
    return [{ ...node, absolutePath: abs, ext: path.extname(abs).toLowerCase(), size: fs.statSync(abs).size, misplaced: false }];
  });
}

function files(nodes) { return nodes.flatMap(node => node.isDir ? files(node.children) : [node]); }

function makeTree(entries) {
  const tree = [];
  for (const entry of entries) {
    let nodes = tree, prefix = "";
    const parts = entry.path.split("/");
    for (const part of parts.slice(0, -1)) {
      prefix = prefix ? `${prefix}/${part}` : part;
      let dir = nodes.find(node => node.isDir && node.path === prefix);
      if (!dir) { dir = { label: part, path: prefix, isDir: true, children: [] }; nodes.push(dir); }
      nodes = dir.children;
    }
    nodes.push(entry);
  }
  return tree;
}

/** Rebuilt from the ledger for each request: removing a hint revokes external access. */
function artifactIndex(root, taskId) {
  const roots = resolveTopicFileRoots(root, taskId);
  if (!roots.ok) return roots;
  const topic = roots.topicRoot.abs;
  const packOutputAbs = loadPackOutputs(root)[roots.packId]?.outputAbs || path.dirname(topic);
  // Reuse ancestor checks only within this request; later requests revalidate changes.
  const checkedParents = new Set();
  const topicTree = scan(topic, topic, checkedParents);
  const byAbs = new Map(files(topicTree).filter(n => !SEEDS.has(n.label)).map(n => [key(n.absolutePath), n]));
  let hints = [];
  try { hints = parseTopicProgress(fs.readFileSync(path.join(topic, TOPIC_PROGRESS_FILE), "utf8")).native_hint; } catch { /* no ledger */ }
  const add = abs => {
    if (byAbs.has(key(abs)) || SEEDS.has(path.basename(abs)) || !permitted(abs, topic, checkedParents)) return;
    let stat;
    try { stat = fs.statSync(abs); if (!stat.isFile()) return; } catch (e) { if (e.code !== "ENOENT") return; }
    const misplaced = !inside(topic, abs);
    const id = createHash("sha256").update(key(abs)).digest("hex").slice(0, 24);
    byAbs.set(key(abs), { label: path.basename(abs), path: misplaced ? `@artifact/${id}/${path.basename(abs)}` : POSIX(path.relative(topic, abs)),
      absolutePath: abs, isDir: false, ext: path.extname(abs).toLowerCase(), size: stat?.size || 0, misplaced, missing: !stat });
  };
  for (const hint of hints) {
    const abs = path.resolve(resolveNativeHint(topic, hint, { blendHeartRoot: root, packOutputAbs }));
    if (!permitted(abs, topic, checkedParents)) continue;
    // Preserve legacy Pack-contained directory hints, never widen to an arbitrary external directory.
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
      if (inside(packOutputAbs, abs)) for (const item of files(scan(abs, topic, checkedParents))) add(item.absolutePath);
    } else add(abs);
  }
  const artifacts = [...byAbs.values()].sort((a, b) => a.path.localeCompare(b.path));
  const external = artifacts.filter(n => n.misplaced);
  const outputTree = makeTree(artifacts.filter(n => !n.misplaced));
  if (external.length) outputTree.push({ label: "题目录外产物", path: "@artifact", isDir: true, children: external });
  return { ...roots, topicTree, outputTree, artifacts, packOutputAbs,
    outputRoot: { ...roots.outputRoot, sameAsTopic: !external.length }, misplacedCount: external.length };
}

export function buildTopicFileTrees(root, taskId) {
  const { artifacts, packOutputAbs, ...result } = artifactIndex(root, taskId);
  return result;
}

export function resolveTopicFileAbs(root, taskId, fileRel, rootKind = "topic") {
  const index = artifactIndex(root, taskId);
  if (!index.ok) return index;
  const raw = POSIX(String(fileRel || "").trim());
  if (!raw || raw.split("/").includes("..")) return { ok: false, code: "invalid_path", path: fileRel };
  const all = [...files(index.topicTree), ...index.artifacts];
  let match;
  if (rootKind === "output") {
    match = index.artifacts.find(n => n.path === raw || key(POSIX(n.absolutePath)) === key(raw));
    if (!match && !path.isAbsolute(raw)) match = index.artifacts.find(n => inside(index.packOutputAbs, n.absolutePath) && POSIX(path.relative(index.packOutputAbs, n.absolutePath)) === raw);
  } else match = all.find(n => !n.misplaced && n.path === raw);
  // Existing links sometimes repeated the topic basename; only resolve to an indexed file.
  if (!match && !path.isAbsolute(raw)) {
    let rel = raw; const prefix = path.basename(index.topicRoot.abs) + "/";
    while (rel.startsWith(prefix)) { rel = rel.slice(prefix.length); match = all.find(n => !n.misplaced && n.path === rel); if (match) break; }
  }
  if (!match || match.missing || !fs.existsSync(match.absolutePath)) return { ok: false, code: "file_not_found", path: fileRel };
  return { ok: true, abs: match.absolutePath, normalized: match.path, root: rootKind, misplaced: Boolean(match.misplaced) };
}
