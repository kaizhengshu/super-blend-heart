#!/usr/bin/env node
/**
 * 外网 blend-heart → 公司 blend-heart 的合并引擎。
 *
 * 设计要点：
 * - 基线保存“上一次已同步的外网版本”，不是公司当前代码；
 * - 每个文件按 基线 / 公司(ours) / 本次外网(theirs) 做三方比较；
 * - 公司本地新增/改动在三方合并中保留，冲突要人工处理；
 * - 外网删除文件、删除导出/路由都要人工确认，默认不删；
 * - apply 之前备份，apply 后可 rollback；测试通过后才 finalize 更新基线。
 *
 * 仅使用 Node 内置模块；三方合并使用随技能携带的 node-diff3（MIT，见 lib/LICENSE-node-diff3.md）。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { TextDecoder } from "node:util";
import { fileURLToPath } from "node:url";
import { verifyPackage } from "./verify-package.mjs";
import { diff3Merge, diffIndices } from "./lib/diff3.mjs";

// 打包与合入共享同一套路径过滤、排序、哈希和差异算法。
export { buildFileMap, computeDigest, makeFilters, isPathInScope, renderExternalDiff,
  extractRemovedMarkers, assertCrossCaseCollisions, resolveBaseRoot, assertNoCaseCollisions };

const SCHEMA = 1;
const PLAN_FILE = "plan.json";
const APPLY_FILE = "apply.json";
const FINALIZED_FILE = "finalized.json";

/** 运行态 / 构建产物 / 依赖 / 环境适配：不参与同步，也不进基线。 */
export const DEFAULT_EXCLUDE = [
  ".git/**",
  "**/.git/**",
  "node_modules/**",
  "**/node_modules/**",
  ".bh-base/**",
  ".bh-backups/**",
  "bh-releases/**",
  "bh-web/dist/**",
  "**/*.pid",
  "**/*.log",
  "**/.DS_Store",
  "**/Thumbs.db",
  "**/.env",
  "**/.env.*",
  "**/secrets/**",
  "**/.npm-cache/**",
  ".opencode/.bh-host-config/**",
  ".opencode/bh-*.json",
  ".opencode/bh-pack-mount-armed",
  "skills/local/user/**",
  "skills/local/generated/**",
  "skills/local/test-skill/**",
  "control/batch/runs/**",
  "control/batch/deliveries/**",
  "control/batch/trigger-queue/**",
  "control/batch/jobs.yaml",
  "control/batch/templates.yaml",
  "control/batch/*.pre-split.bak*",
  "control/batch/platform-*.pid",
  "control/batch/platform-*.err",
  "control/batch/platform-*.out",
  "control/batch/platform-sim-version.json",
  "control/batch/platform-archive-last.json",
  "control/batch/platform-daily-push-latest.json",
  "control/batch/tmp_out.txt",
  "control/missions/**",
  "control/superagent/**",
  "control/observability/**",
  "control/notifications/messages.json",
  "control/notifications/source-state.json",
  "control/agents/**",
  "control/token-meter/**",
  "control/8099-platform-service/**",
  "archives/**",
  "bh-agent/dialogues/**",
  "bh-agent/reports/**",
  "verification/reports/console-ui/**",
  "verification/reports/opencode-e2e/**",
  "verification/reports/supervisor-e2e/**",
  "AGENTS.md",
  "docs/agent-guidance/**",
  ".cursor/**",
  ".vscode/**",
  "vendor/**",
  "config/skill-mounts.yaml",
  "config/project_map.md",
  "config/local-env.yaml",
  "bh-web/public/bh-control-config.json",
  "_bmad",
  "_bmad/**",
  "vendor/_bmad/config.user.toml",
  "vendor/_bmad/custom/config.user.toml",
  "vendor/**/*.zip",
  "docs/superpowers/**",
  ".agents/**",
  "_bmad-output/**",
  ".pack-migrate-backup-*/**",
  "tmp-bh-build-web-log.txt",
  "tmp-run-test.bat",
];

/** 依赖/锁文件变更需要人工确认公司内网能否落地。 */
export const DEFAULT_SENSITIVE = [
  "**/package.json",
  "**/package-lock.json",
  "**/pnpm-lock.yaml",
  "**/pnpm-workspace.yaml",
  "**/yarn.lock",
  "**/npm-shrinkwrap.json",
];

const utf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function nowIso() {
  return new Date().toISOString();
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function stamp() {
  const d = new Date();
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

function newId(prefix) {
  return `${prefix}-${stamp()}-${randomBytes(2).toString("hex")}`;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function existsDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function writeJson(file, value) {
  ensureDir(path.dirname(file));
  const tmp = file + newId(".tmp");
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, file);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function samePath(a, b) {
  const x = path.resolve(a);
  const y = path.resolve(b);
  return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y;
}

function isSubPath(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function normalizePatterns(list) {
  const input = Array.isArray(list) ? list : list == null ? [] : [list];
  return input
    .filter((item) => typeof item === "string" && item.trim())
    .map((item) => item.trim().replace(/\\/g, "/").replace(/^\.\//, ""));
}

function globToRegex(glob) {
  const pattern = normalizePatterns([glob])[0] || "";
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 2;
        } else {
          out += ".*";
          i += 1;
        }
      } else {
        out += "[^/]*";
      }
    } else if (ch === "?") {
      out += "[^/]";
    } else {
      out += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${out}$`);
}

function compilePatterns(list) {
  return normalizePatterns(list).map((pat) => ({
    pat,
    re: globToRegex(pat),
    literal: !/[*?]/.test(pat),
  }));
}

function matchesCompiled(rel, compiled) {
  for (const item of compiled) {
    if (item.re.test(rel)) return true;
    if (item.literal && (rel === item.pat || rel.startsWith(`${item.pat}/`))) return true;
  }
  return false;
}

function isExcludedPath(rel, filters) {
  return matchesCompiled(rel, filters.ex) || matchesCompiled(`${rel}/`, filters.ex);
}

function isPathInScope(rel, filters) {
  if (isExcludedPath(rel, filters)) return false;
  if (filters.inc.length && !matchesCompiled(rel, filters.inc)) return false;
  return true;
}

function makeFilters({ exclude, include }) {
  return {
    exclude: normalizePatterns(exclude),
    include: normalizePatterns(include),
    ex: compilePatterns(exclude),
    inc: compilePatterns(include),
  };
}

function walkFiles(root, filters) {
  const out = [];
  const visit = (dir, relDir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      throw new Error(`无法读取目录 ${dir}: ${error.message}`);
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (matchesCompiled(rel, filters.ex) || matchesCompiled(`${rel}/`, filters.ex)) continue;
        visit(abs, rel);
      } else if (entry.isFile()) {
        if (isExcludedPath(rel, filters)) continue;
        if (filters.inc.length && !matchesCompiled(rel, filters.inc)) continue;
        out.push({ rel, abs });
      }
    }
  };
  visit(root, "");
  return out;
}

function assertNoCaseCollisions(map, label) {
  const seen = new Map();
  for (const rel of map.keys()) {
    const key = rel.toLowerCase();
    if (seen.has(key) && seen.get(key) !== rel) {
      throw new Error(`${label}中存在仅大小写不同的路径：${seen.get(key)} 与 ${rel}`);
    }
    seen.set(key, rel);
  }
}

function assertCrossCaseCollisions(baseMap, incomingMap) {
  const baseLower = new Map([...baseMap.keys()].map((rel) => [rel.toLowerCase(), rel]));
  for (const rel of incomingMap.keys()) {
    const other = baseLower.get(rel.toLowerCase());
    if (other && other !== rel) {
      throw new Error(`基线 ${other} 与外网 ${rel} 仅大小写不同（Windows 下是同一文件），请人工处理后再合并`);
    }
  }
}

function buildFileMap(root, filters) {
  const map = new Map();
  for (const file of walkFiles(root, filters)) {
    const buffer = fs.readFileSync(file.abs);
    map.set(file.rel, {
      rel: file.rel,
      abs: file.abs,
      bytes: buffer.length,
      sha256: sha256Buffer(buffer),
    });
  }
  assertNoCaseCollisions(map, `目录 ${root}`);
  return map;
}

function computeDigest(fileMap) {
  const hash = createHash("sha256");
  for (const rel of [...fileMap.keys()].sort()) {
    hash.update(rel);
    hash.update("\0");
    hash.update(fileMap.get(rel).sha256);
    hash.update("\n");
  }
  return hash.digest("hex");
}

function resolveStoreDir(store) {
  if (store) return path.resolve(store);
  const direct = String(process.env.BH_MERGE_SYNC_HOME || "").trim();
  if (direct) return path.resolve(direct);
  const configHome = String(process.env.BH_CONFIG_HOME || "").trim();
  const base = configHome ? path.resolve(configHome) : path.join(os.homedir(), ".config", "blend-heart");
  return path.join(base, "merge-sync");
}

function loadConfig(storeDir) {
  const file = path.join(storeDir, "config.json");
  if (!fs.existsSync(file)) return { extraExclude: [], sensitive: [] };
  let raw;
  try {
    raw = readJson(file);
  } catch (error) {
    throw new Error(`读取 ${file} 失败: ${error.message}`);
  }
  const rawExclude = Array.isArray(raw.extraExclude) ? raw.extraExclude : Array.isArray(raw.exclude) ? raw.exclude : [];
  const rawSensitive = Array.isArray(raw.sensitive) ? raw.sensitive : Array.isArray(raw.extraSensitive) ? raw.extraSensitive : [];
  return {
    extraExclude: normalizePatterns(rawExclude),
    sensitive: normalizePatterns(rawSensitive),
  };
}

function isBaseRoot(dir) {
  return (
    existsDir(path.join(dir, ".opencode")) ||
    fs.existsSync(path.join(dir, "registry", "packs.yaml"))
  );
}

function resolveBaseRoot(input, { allowNonBase = false } = {}) {
  const abs = path.resolve(String(input || ""));
  if (!existsDir(abs)) throw new Error(`目录不存在: ${abs}`);
  if (isBaseRoot(abs)) return abs;
  const child = path.join(abs, "blend-heart");
  if (existsDir(child) && isBaseRoot(child)) return child;
  if (allowNonBase) return abs;
  throw new Error(`无法识别 blend-heart 根: ${abs}（需要 .opencode/ 或 registry/packs.yaml，或包含 blend-heart/ 子目录）`);
}

function normalizeRel(raw) {
  let rel = String(raw || "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!rel || rel.endsWith("/")) throw new Error(`非法相对路径: ${JSON.stringify(raw)}`);
  if (rel.startsWith("/") || /^[A-Za-z]:/.test(rel) || rel.split("/").includes("..")) {
    throw new Error(`非法相对路径: ${JSON.stringify(raw)}`);
  }
  return rel;
}

function parseListFile(file) {
  const abs = path.resolve(String(file || ""));
  const text = fs.readFileSync(abs, "utf8").trim();
  let items;
  if (!text) items = [];
  else if (text.startsWith("[")) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error(`${abs} 不是合法 JSON 数组: ${error.message}`);
    }
    if (!Array.isArray(parsed)) throw new Error(`${abs} 必须是 JSON 字符串数组`);
    items = parsed;
  } else {
    items = text.split(/\r?\n/);
  }
  const out = [];
  for (const item of items) {
    const line = String(item ?? "").trim();
    if (!line || (!text.startsWith("[") && line.startsWith("#"))) continue;
    out.push(normalizeRel(line));
  }
  return [...new Set(out)];
}

function readBaselineManifest(storeDir) {
  const file = path.join(storeDir, "baseline.json");
  if (!fs.existsSync(file)) return null;
  let manifest;
  try {
    manifest = readJson(file);
  } catch (error) {
    throw new Error(`基线清单 ${file} 损坏: ${error.message}`);
  }
  if (!manifest || typeof manifest !== "object" || !manifest.files || typeof manifest.files !== "object") {
    throw new Error(`基线清单 ${file} 缺少 files`);
  }
  return manifest;
}

function loadStoreBase(storeDir, manifest, filters) {
  const files = new Map();
  for (const [rel, meta] of Object.entries(manifest.files)) {
    if (!isPathInScope(rel, filters)) continue;
    if (!meta || typeof meta.sha256 !== "string") throw new Error(`基线清单缺少 ${rel} 的 sha256`);
    files.set(rel, {
      rel,
      abs: path.join(storeDir, "baseline", ...rel.split("/")),
      bytes: meta.bytes,
      sha256: meta.sha256,
    });
  }
  assertNoCaseCollisions(files, "基线");
  return {
    kind: "store",
    root: storeDir,
    syncId: manifest.syncId,
    savedAt: manifest.savedAt,
    sourceRoot: manifest.sourceRoot,
    files,
  };
}

function readBaseFile(baseSource, rel) {
  const entry = baseSource.files.get(rel);
  if (!entry) throw new Error(`基线里没有 ${rel}`);
  let buffer;
  try {
    buffer = fs.readFileSync(entry.abs);
  } catch (error) {
    throw new Error(`读取基线文件失败 ${rel}: ${error.message}`);
  }
  if (sha256Buffer(buffer) !== entry.sha256) {
    throw new Error(`基线文件校验失败: ${rel}（基线被修改过？）`);
  }
  return buffer;
}

function decodeText(buffer) {
  if (buffer.includes(0)) return null;
  try {
    return utf8Decoder.decode(buffer);
  } catch {
    return null;
  }
}

function textInfo(buffer) {
  let body = decodeText(buffer);
  if (body == null) return null;
  let bom = false;
  if (body.charCodeAt(0) === 0xfeff) {
    bom = true;
    body = body.slice(1);
  }
  let crlf = 0;
  let lf = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "\n") {
      if (i > 0 && body[i - 1] === "\r") crlf++;
      else lf++;
    }
  }
  return {
    body,
    lines: body.split(/\r?\n/),
    bom,
    eol: crlf > lf ? "\r\n" : "\n",
  };
}

function equivalentBuffers(a, b) {
  if (a.equals(b)) return true;
  const ta = textInfo(a);
  const tb = textInfo(b);
  if (!ta || !tb) return false;
  if (ta.lines.length !== tb.lines.length) return false;
  for (let i = 0; i < ta.lines.length; i++) {
    if (ta.lines[i] !== tb.lines[i]) return false;
  }
  return true;
}

const CONFLICT_LABELS = {
  ours: "公司(ours)",
  base: "基线(base)",
  theirs: "外网(theirs)",
};

function mergeText(baseBuffer, oursBuffer, theirsBuffer) {
  const base = textInfo(baseBuffer);
  const ours = textInfo(oursBuffer);
  const theirs = textInfo(theirsBuffer);
  if (!base || !ours || !theirs) return null;
  const blocks = diff3Merge(ours.lines, base.lines, theirs.lines, { excludeFalseConflicts: true });
  const lines = [];
  let conflicts = 0;
  for (const block of blocks) {
    if (block.ok) {
      lines.push(...block.ok);
      continue;
    }
    conflicts++;
    lines.push(`<<<<<<< ${CONFLICT_LABELS.ours}`, ...block.conflict.a);
    lines.push(`||||||| ${CONFLICT_LABELS.base}`, ...block.conflict.o);
    lines.push("=======", ...block.conflict.b);
    lines.push(`>>>>>>> ${CONFLICT_LABELS.theirs}`);
  }
  let text = lines.join(ours.eol);
  if (ours.bom) text = "\uFEFF" + text;
  return { text, conflicts };
}

function hasConflictMarkers(buffer) {
  const info = textInfo(buffer);
  if (!info) return false;
  return info.lines.some((line) => /^(<<<<<<<|=======|>>>>>>>|\|\|\|\|\|\|\|)/.test(line));
}

function extractMarkers(rel, textInfoValue) {
  const markers = new Map();
  const add = (kind, name) => {
    if (!name) return;
    markers.set(`${kind}:${name}`, { kind, name });
  };
  const isCode = /\.(?:[cm]?js|jsx|tsx?|vue)$/i.test(rel);
  if (!isCode || !textInfoValue) return markers;
  const text = textInfoValue.body;
  const patterns = [
    [/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g, "export"],
    [/\b(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g, "export"],
    [/\bpath\s*:\s*["'`](\/[^"'`\s]*)["'`]/g, "route"],
    [/["'`](\/api\/[^"'`\s]+)["'`]/g, "api"],
  ];
  for (const [regex, kind] of patterns) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(text))) add(kind, match[1]);
  }
  const exportList = /\bexport\s*\{([\s\S]*?)\}/g;
  exportList.lastIndex = 0;
  let listMatch;
  while ((listMatch = exportList.exec(text))) {
    for (const item of listMatch[1].split(",")) {
      const cleaned = item.replace(/\/\/.*$/gm, "").trim();
      if (!cleaned) continue;
      const parts = cleaned.split(/\s+as\s+/);
      const name = parts[parts.length - 1].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) add("export", name);
    }
  }
  return markers;
}

function renderExternalDiff(rel, baseBuffer, incomingBuffer) {
  const base = textInfo(baseBuffer);
  const incoming = textInfo(incomingBuffer);
  if (!base || !incoming) return null;
  const chunks = diffIndices(base.lines, incoming.lines);
  if (!chunks.length) return null;
  const lines = [`--- a/${rel}`, `+++ b/${rel}`];
  for (const chunk of chunks) {
    const [baseStart, baseLen] = chunk.buffer1;
    const [incomingStart, incomingLen] = chunk.buffer2;
    lines.push(`@@ -${baseStart + 1},${baseLen} +${incomingStart + 1},${incomingLen} @@`);
    for (const line of chunk.buffer1Content) lines.push(`-${line}`);
    for (const line of chunk.buffer2Content) lines.push(`+${line}`);
  }
  lines.push("");
  return lines.join("\n");
}

function collectDependencyFindings(planFiles, baseSource, incoming, companyRoot, incomingRoot) {
  const sections = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
  const depsOf = (pkg) => {
    const map = new Map();
    if (!pkg || typeof pkg !== "object") return map;
    for (const section of sections) {
      const value = pkg[section];
      if (!value || typeof value !== "object") continue;
      for (const [name, version] of Object.entries(value)) map.set(name, String(version));
    }
    return map;
  };
  const packageExists = (dirs, name) => {
    const parts = name.split("/");
    return dirs.some((dir) => {
      try {
        return fs.existsSync(path.join(dir, ...parts));
      } catch {
        return false;
      }
    });
  };
  const findings = [];
  for (const entry of planFiles) {
    if (!/(^|\/)package\.json$/.test(entry.rel)) continue;
    if (!["staged", "conflict"].includes(entry.action)) continue;
    const incomingEntry = incoming.get(entry.rel);
    if (!incomingEntry) continue;
    let basePkg = null;
    let incomingPkg = null;
    try {
      if (baseSource.files.has(entry.rel)) basePkg = JSON.parse(readBaseFile(baseSource, entry.rel).toString("utf8"));
    } catch {
      basePkg = null;
    }
    try {
      incomingPkg = JSON.parse(fs.readFileSync(incomingEntry.abs, "utf8"));
    } catch {
      continue;
    }
    const baseDeps = depsOf(basePkg);
    const incomingDeps = depsOf(incomingPkg);
    const added = [...incomingDeps.keys()].filter((name) => !baseDeps.has(name)).sort();
    const removed = [...baseDeps.keys()].filter((name) => !incomingDeps.has(name)).sort();
    if (!added.length && !removed.length) continue;
    const dirRel = path.posix.dirname(entry.rel) === "." ? "" : path.posix.dirname(entry.rel);
    const companyDirs = [
      ...new Set([
        path.join(companyRoot, dirRel, "node_modules"),
        path.join(companyRoot, "node_modules"),
        path.join(companyRoot, "..", "node_modules"),
      ]),
    ];
    const incomingDirs = [
      ...new Set([
        path.join(incomingRoot, dirRel, "node_modules"),
        path.join(incomingRoot, "node_modules"),
        path.join(incomingRoot, "..", "node_modules"),
      ]),
    ];
    findings.push({
      packageJson: entry.rel,
      action: entry.action,
      added,
      removed,
      addedMissingOnCompany: added.filter((name) => !packageExists(companyDirs, name)),
      addedPresentInIncoming: added.filter((name) => packageExists(incomingDirs, name)),
    });
  }
  return findings;
}

function extractRemovedMarkers(rel, baseBuffer, incomingBuffer) {
  const base = textInfo(baseBuffer);
  const incoming = textInfo(incomingBuffer);
  if (!base || !incoming) return [];
  const baseMarkers = extractMarkers(rel, base);
  const incomingMarkers = extractMarkers(rel, incoming);
  const removed = [];
  for (const [key, marker] of baseMarkers) {
    if (!incomingMarkers.has(key)) removed.push({ rel, kind: marker.kind, name: marker.name });
  }
  return removed;
}

function inspectPath(abs) {
  let stat;
  try {
    stat = fs.lstatSync(abs);
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return { exists: false, isFile: false, abs, buffer: null };
    }
    throw error;
  }
  if (stat.isSymbolicLink()) {
    try {
      stat = fs.statSync(abs);
    } catch {
      return { exists: true, isFile: false, abs, buffer: null };
    }
  }
  if (!stat.isFile()) return { exists: true, isFile: false, abs, buffer: null, mode: stat.mode & 0o777 };
  const buffer = fs.readFileSync(abs);
  return {
    exists: true,
    isFile: true,
    abs,
    buffer,
    bytes: buffer.length,
    sha256: sha256Buffer(buffer),
    mode: stat.mode & 0o777,
  };
}

function companyPath(companyRoot, rel) {
  let dest = companyRoot;
  if (normalizeRel(rel) !== rel) throw new Error("非法路径 " + rel);
  for (const part of rel.split("/")) {
    if (!part || /:|[. ]$/.test(part)) throw new Error("非法路径 " + rel);
    dest = path.join(dest, part);
    const stat = fs.lstatSync(dest, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink > 1)) throw new Error("目标含链接 " + rel);
  }
  return dest;
}

function writePlanFile(planDir, rel, buffer) {
  const target = path.join(planDir, ...rel.split("/"));
  ensureDir(path.dirname(target));
  fs.writeFileSync(target, buffer);
}

function listRelFiles(root) {
  const out = [];
  const visit = (dir, relDir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      throw new Error("无法读取 final " + err.message);
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error("final 不允许链接 " + rel);
      if (entry.isDirectory()) visit(abs, rel);
      else if (entry.isFile()) out.push(rel);
    }
  };
  if (!existsDir(root) || fs.lstatSync(root).isSymbolicLink()) throw new Error("缺少普通 final 目录");
  visit(root, "");
  return out;
}

function planIncomingRoot(incoming, mode) {
  if (mode !== "partial") return resolveBaseRoot(incoming);
  const abs = path.resolve(String(incoming || ""));
  if (!existsDir(abs)) throw new Error(`目录不存在: ${abs}`);
  if (isBaseRoot(abs)) return abs;
  const child = path.join(abs, "blend-heart");
  if (existsDir(child)) return child;
  return abs;
}

function writeBaselineManifest(storeDir, manifest) {
  writeJson(path.join(storeDir, "baseline.json"), manifest);
}

function copyFileEnsureDir(src, dest) {
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
}

function withStoreLock(storeDir, run) {
  ensureDir(storeDir);
  const lock = path.join(storeDir, "merge.lock");
  try {
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: nowIso() }), { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw new Error("合并库已锁定，检查是否有未完成操作 " + lock);
  }
  try {
    return run();
  } finally {
    fs.unlinkSync(lock);
  }
}

export function initBaseline(options) {
  return withStoreLock(resolveStoreDir(options.store), () => initialize(options));
}

function initialize({ incoming, store, force = false }) {
  const storeDir = resolveStoreDir(store);
  const incomingRoot = fs.realpathSync(resolveBaseRoot(incoming));
  if (samePath(incomingRoot, storeDir) || isSubPath(storeDir, incomingRoot) || isSubPath(incomingRoot, storeDir)) {
    throw new Error("合并库必须与外网快照独立");
  }
  const config = loadConfig(storeDir);
  const filters = makeFilters({ exclude: [...DEFAULT_EXCLUDE, ...config.extraExclude], include: [] });
  const manifestPath = path.join(storeDir, "baseline.json");
  if (fs.existsSync(manifestPath) && !force) {
    throw new Error("已有基线；如确需替换基线，请加 --force（旧基线会被替换，请先确认当前没有待合并差异）");
  }
  const fileMap = buildFileMap(incomingRoot, filters);
  const version = newId("base");
  const baselineDir = path.join(storeDir, "baseline");
  const backupDir = path.join(storeDir, `.baseline-backup-${version}`);
  const backupManifest = path.join(storeDir, `.baseline-manifest-backup-${version}.json`);
  const hadBaseline = fs.existsSync(baselineDir);
  const hadManifest = fs.existsSync(manifestPath);
  if (hadBaseline) fs.renameSync(baselineDir, backupDir);
  if (hadManifest) fs.renameSync(manifestPath, backupManifest);
  try {
    ensureDir(baselineDir);
    for (const [rel, entry] of fileMap) {
      copyFileEnsureDir(entry.abs, path.join(baselineDir, ...rel.split("/")));
    }
    const files = {};
    for (const [rel, entry] of fileMap) files[rel] = { sha256: entry.sha256, bytes: entry.bytes };
    const manifest = {
      schema: SCHEMA,
      syncId: newId("sync"),
      createdAt: nowIso(),
      savedAt: nowIso(),
      sourceRoot: incomingRoot,
      fileCount: fileMap.size,
      files,
    };
    writeBaselineManifest(storeDir, manifest);
    if (hadBaseline) fs.rmSync(backupDir, { recursive: true, force: true });
    if (hadManifest) fs.rmSync(backupManifest, { force: true });
    return { storeDir, syncId: manifest.syncId, savedAt: manifest.savedAt, sourceRoot: incomingRoot, fileCount: manifest.fileCount };
  } catch (error) {
    try {
      fs.rmSync(baselineDir, { recursive: true, force: true });
      if (hadBaseline && fs.existsSync(backupDir)) fs.renameSync(backupDir, baselineDir);
      if (fs.existsSync(manifestPath)) fs.rmSync(manifestPath, { force: true });
      if (hadManifest && fs.existsSync(backupManifest)) fs.renameSync(backupManifest, manifestPath);
    } catch {
      // 恢复失败时保留 backup，交给人工处理
    }
    throw error;
  }
}

export function planPackage(dir, company, store) {
  const result = verifyPackage(dir);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  const manifest = readJson(path.join(dir, "MANIFEST.json"));
  const meta = manifest.sync;
  if (!manifest.package || meta?.format !== "bh-sync-v1" || !["full", "partial"].includes(meta.mode)
      || !/^[a-f0-9]{64}$/.test(meta.baseDigest) || !/^[a-f0-9]{64}$/.test(meta.payloadDigest)) {
    throw new Error("仅有起点的同步包可直接规划。首次快照需人工确认后建基线，普通安装包按合并说明处理");
  }
  for (const rel of ["合并说明.md", "deleted.json"]) {
    if (!manifest.files.some(e => e.rel === rel)) throw new Error("未登记 " + rel);
  }
  return createPlan({ company, store, incoming: path.join(dir, "blend-heart"), mode: meta.mode,
    expectedNext: meta.nextDigest, packageId: manifest.package, expectedBase: meta.baseDigest, expectedPayload: meta.payloadDigest,
    deletedList: meta.mode === "partial" ? path.join(dir, "deleted.json") : undefined });
}

export function createPlan(options) {
  const mode = options.mode;
  const port = Boolean(options.port);
  if (mode !== "full" && mode !== "partial") throw new Error("--mode 必须是 full 或 partial");
  if (!options.company) throw new Error("缺少 --company（公司 blend-heart 根或包含 blend-heart/ 的工作区）");
  if (!options.incoming) throw new Error("缺少 --incoming（外网整份目录或本次拷贝的文件树）");
  if (options.base && mode !== "full") throw new Error("--base 只用于首次建立完整基线的 full 模式；partial 必须先有基线");
  if (port) {
    if (!options.base) throw new Error("--port 需要 --base <功能开始前的完整外网快照目录>");
    if (mode !== "full") throw new Error("--port 只支持 --mode full（功能开始前/完成后两份完整快照）");
  }
  const companyRoot = fs.realpathSync(resolveBaseRoot(options.company));
  const incomingRoot = fs.realpathSync(planIncomingRoot(options.incoming, mode));
  if (samePath(companyRoot, incomingRoot)) throw new Error("外网输入不能是公司目录本身；请先解压/拷贝到独立目录");
  if (isSubPath(incomingRoot, companyRoot) || isSubPath(companyRoot, incomingRoot)) {
    throw new Error("外网目录和公司目录不能互相包含；请把外网拷贝放到独立目录后再合并");
  }
  const storeDir = resolveStoreDir(options.store);
  for (const root of [companyRoot, incomingRoot]) {
    if (samePath(root, storeDir) || isSubPath(storeDir, root) || isSubPath(root, storeDir)) {
      throw new Error("合并库必须与公司目录和外网目录独立");
    }
  }
  const config = loadConfig(storeDir);
  const exclude = normalizePatterns([...DEFAULT_EXCLUDE, ...config.extraExclude, ...(options.exclude || [])]);
  const include = normalizePatterns(options.include || []);
  if (options.base && include.length && !port) {
    throw new Error("首次用 --base 时要全量合并以建立完整基线，不能同时 --include；如只想合部分功能，请先 baseline init 旧外网快照再按 partial/--include 合并");
  }
  const filters = makeFilters({ exclude, include });
  const sensitivePatterns = normalizePatterns([...DEFAULT_SENSITIVE, ...config.sensitive]);
  const sensitiveCompiled = compilePatterns(sensitivePatterns);

  let deletedList = [];
  if (options.deletedList) {
    if (mode !== "partial") throw new Error("full 模式会自动检测删除；--deleted-list 只用于 partial 模式");
    deletedList = parseListFile(options.deletedList);
  }

  const baselineManifest = readBaselineManifest(storeDir);
  let baseSource;
  if (options.base) {
    if (baselineManifest && !port) {
      throw new Error("已有基线，不再接受 --base；如要更换基线，请先用 baseline init --force 明确重建；如只是移植单个功能，请加 --port");
    }
    const baseRoot = resolveBaseRoot(options.base);
    if (samePath(baseRoot, companyRoot)) throw new Error("--base 不能指向公司目录");
    const baseMap = buildFileMap(baseRoot, filters);
    baseSource = { kind: "path", root: baseRoot, files: baseMap };
  } else {
    if (!baselineManifest) {
      throw new Error("没有基线：先把“上一次已同步到公司的外网版本”整份目录放到公司机并 baseline init；旧基线已丢失时，可以先用当前外网整份建立新起点，或用 --base <功能前快照> + --port 做单功能移植（详见 SKILL）");
    }
    baseSource = loadStoreBase(storeDir, baselineManifest, filters);
  }

  if (options.expectedBase && computeDigest(baseSource.files) !== options.expectedBase) {
    throw new Error("合并包前置快照与内网基线不一致，请核对批次、暂缓项和排除配置，禁止强制重建基线");
  }
  const incoming = buildFileMap(incomingRoot, filters);
  if (options.expectedPayload && computeDigest(incoming) !== options.expectedPayload) {
    throw new Error("实际合入文件与出包范围不一致，请检查排除配置或重新传输");
  }
  assertCrossCaseCollisions(baseSource.files, incoming);

  const deletedSet = new Set();
  for (const rel of deletedList) {
    if (!isPathInScope(rel, filters)) throw new Error(`--deleted-list 里的路径被排除或不在 include 范围: ${rel}`);
    if (incoming.has(rel)) throw new Error(`--deleted-list 里的文件仍出现在本次外网拷贝里: ${rel}`);
    if (!baseSource.files.has(rel)) throw new Error(`--deleted-list 里的文件不在基线里: ${rel}`);
    deletedSet.add(rel);
  }

  if (options.packageId) {
    const projected = mode === "full" ? incoming : new Map([...baseSource.files, ...incoming]);
    for (const rel of deletedSet) projected.delete(rel);
    if (computeDigest(projected) !== options.expectedNext) throw new Error("合并包目标快照不一致");
  }

  let scopeRels;
  if (mode === "full") {
    scopeRels = [...new Set([...baseSource.files.keys(), ...incoming.keys()])];
  } else {
    scopeRels = [...new Set([...incoming.keys(), ...deletedSet])];
  }
  scopeRels.sort();

  const planId = newId("sync");
  const planDir = path.join(storeDir, "plans", planId);
  ensureDir(path.join(planDir, "final"));
  ensureDir(path.join(planDir, "conflicts"));

  const planFiles = [];
  const conflicts = [];
  const deletions = [];
  const removals = [];
  let unchanged = 0;

  const inputRel = (rel, suffix) => `conflicts/${rel}.${suffix}`;
  const stageConflictInput = (rel, suffix, buffer) => {
    if (!buffer) return null;
    const relPath = inputRel(rel, suffix);
    writePlanFile(planDir, relPath, buffer);
    return relPath;
  };
  const addConflict = (rel, kind, message, { baseBuf, oursBuf, theirsBuf, stagedFinal }) => {
    const inputs = {};
    const base = stageConflictInput(rel, "base", baseBuf);
    const ours = stageConflictInput(rel, "ours", oursBuf);
    const theirs = stageConflictInput(rel, "theirs", theirsBuf);
    if (base) inputs.base = base;
    if (ours) inputs.ours = ours;
    if (theirs) inputs.theirs = theirs;
    const entry = { rel, kind, message, finalStaged: Boolean(stagedFinal), inputs };
    conflicts.push(entry);
    return entry;
  };

  for (const rel of scopeRels) {
    const baseEntry = baseSource.files.get(rel);
    const incEntry = incoming.get(rel);
    let change;
    if (baseEntry && incEntry) {
      if (baseEntry.sha256 === incEntry.sha256) {
        change = "unchanged";
      } else {
        const baseBuf = readBaseFile(baseSource, rel);
        const incBuf = fs.readFileSync(incEntry.abs);
        change = equivalentBuffers(baseBuf, incBuf) ? "unchanged" : "modified";
      }
    } else if (baseEntry) {
      change = "deleted";
    } else if (incEntry) {
      change = "added";
    } else {
      continue;
    }
    if (change === "unchanged") {
      unchanged++;
      continue;
    }

    const comp = inspectPath(companyPath(companyRoot, rel));
    if (comp.exists && !comp.isFile) {
      throw new Error(`公司侧路径不是普通文件，无法安全处理: ${rel}`);
    }
    const compSha = comp.exists ? comp.sha256 : null;
    const baseSha = baseEntry ? baseEntry.sha256 : null;
    const incSha = incEntry ? incEntry.sha256 : null;
    const incomingMode = incEntry ? fs.statSync(incEntry.abs).mode & 0o777 : null;
    const baseEntryObj = {
      rel,
      change,
      action: "",
      companyExisted: comp.exists,
      companySha256: compSha,
      baseSha256: baseSha,
      incomingSha256: incSha,
      incomingMode,
    };

    if (change === "deleted") {
      const baseBuf = readBaseFile(baseSource, rel);
      const companyChanged = comp.exists ? !equivalentBuffers(comp.buffer, baseBuf) : false;
      deletions.push({
        rel,
        needsConfirm: comp.exists,
        companyExisted: comp.exists,
        companySha256: compSha,
        companyChanged,
        baseSha256: baseSha,
      });
      baseEntryObj.action = comp.exists ? "delete-pending" : "delete-noop";
      baseEntryObj.reason = comp.exists
        ? companyChanged
          ? "外网删除，但公司侧也有改动，需人工确认"
          : "外网删除，需人工确认"
        : "外网删除，公司侧已不存在该文件";
      planFiles.push(baseEntryObj);
      continue;
    }

    if (change === "added") {
      if (!comp.exists) {
        writePlanFile(planDir, `final/${rel}`, fs.readFileSync(incEntry.abs));
        baseEntryObj.action = "staged";
        baseEntryObj.merge = "new";
        planFiles.push(baseEntryObj);
        continue;
      }
      const incBuf = fs.readFileSync(incEntry.abs);
      if (equivalentBuffers(comp.buffer, incBuf)) {
        baseEntryObj.action = "noop";
        baseEntryObj.reason = "外网新增，但公司已有相同内容";
        planFiles.push(baseEntryObj);
        continue;
      }
      // 双方都新增了同一路径但内容不同
      baseEntryObj.action = "conflict";
      baseEntryObj.merge = "conflict";
      baseEntryObj.conflictKind = "both-added";
      addConflict(rel, "both-added", "外网新增文件，但公司已有同名且内容不同的文件（双方新增冲突）", {
        baseBuf: null,
        oursBuf: comp.buffer,
        theirsBuf: incBuf,
        stagedFinal: false,
      });
      planFiles.push(baseEntryObj);
      continue;
    }

    // modified
    const baseBuf = readBaseFile(baseSource, rel);
    const incBuf = fs.readFileSync(incEntry.abs);
    const baseText = textInfo(baseBuf);
    const incText = textInfo(incBuf);
    for (const removal of extractRemovedMarkers(rel, baseBuf, incBuf)) removals.push(removal);

    if (!comp.exists) {
      baseEntryObj.action = "conflict";
      baseEntryObj.merge = "conflict";
      baseEntryObj.conflictKind = "company-deleted";
      addConflict(rel, "company-deleted", "公司侧删除了该文件，但外网有修改；需确认是否重新加入", {
        baseBuf,
        oursBuf: null,
        theirsBuf: incBuf,
        stagedFinal: false,
      });
      planFiles.push(baseEntryObj);
      continue;
    }

    if (equivalentBuffers(comp.buffer, baseBuf)) {
      // 公司没改过 → 直接采用外网内容
      writePlanFile(planDir, `final/${rel}`, incBuf);
      baseEntryObj.action = "staged";
      baseEntryObj.merge = "theirs";
      planFiles.push(baseEntryObj);
      continue;
    }

    const compText = textInfo(comp.buffer);
    if (!baseText || !incText || !compText) {
      baseEntryObj.action = "conflict";
      baseEntryObj.merge = "conflict";
      baseEntryObj.conflictKind = "binary";
      addConflict(rel, "binary", "二进制文件或非 UTF-8 文件在公司和外网都被修改；需人工选择或替换", {
        baseBuf,
        oursBuf: comp.buffer,
        theirsBuf: incBuf,
        stagedFinal: false,
      });
      planFiles.push(baseEntryObj);
      continue;
    }

    const merged = mergeText(baseBuf, comp.buffer, incBuf);
    if (!merged) {
      baseEntryObj.action = "conflict";
      baseEntryObj.merge = "conflict";
      baseEntryObj.conflictKind = "binary";
      addConflict(rel, "binary", "文件无法按文本合并；需人工处理", {
        baseBuf,
        oursBuf: comp.buffer,
        theirsBuf: incBuf,
        stagedFinal: false,
      });
      planFiles.push(baseEntryObj);
      continue;
    }
    if (merged.conflicts > 0) {
      writePlanFile(planDir, `final/${rel}`, Buffer.from(merged.text, "utf8"));
      baseEntryObj.action = "conflict";
      baseEntryObj.merge = "conflict";
      baseEntryObj.conflictKind = "content";
      addConflict(rel, "content", `公司和外网都改了同一处（${merged.conflicts} 个冲突块）；已写冲突标记到 final/${rel}`, {
        baseBuf,
        oursBuf: comp.buffer,
        theirsBuf: incBuf,
        stagedFinal: true,
      });
      planFiles.push(baseEntryObj);
      continue;
    }
    const mergedBuffer = Buffer.from(merged.text, "utf8");
    if (equivalentBuffers(comp.buffer, mergedBuffer)) {
      baseEntryObj.action = "noop";
      baseEntryObj.reason = "三方合并后与公司现有内容一致";
      planFiles.push(baseEntryObj);
      continue;
    }
    writePlanFile(planDir, `final/${rel}`, mergedBuffer);
    baseEntryObj.action = "staged";
    baseEntryObj.merge = "three-way-clean";
    planFiles.push(baseEntryObj);
  }

  const sensitive = planFiles
    .filter((entry) => matchesCompiled(entry.rel, sensitiveCompiled))
    .map((entry) => entry.rel);
  const removalMap = new Map(removals.map((item) => [`${item.rel}\0${item.kind}\0${item.name}`, item]));
  const removalsUnique = [...removalMap.values()].sort((a, b) => {
    if (a.rel !== b.rel) return a.rel < b.rel ? -1 : 1;
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  conflicts.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  deletions.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  planFiles.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  // 标注公司侧是否也改过：两边都改过的文件不能只看机械合并结果，要由模型做语义合并/复核。
  for (const entry of planFiles) {
    if (!entry.companyExisted) {
      entry.companyChanged = entry.baseSha256 != null;
    } else if (entry.baseSha256 == null) {
      entry.companyChanged = true;
    } else {
      const baseBuf = readBaseFile(baseSource, entry.rel);
      const current = inspectPath(companyPath(companyRoot, entry.rel));
      entry.companyChanged = current.exists && current.isFile ? !equivalentBuffers(current.buffer, baseBuf) : true;
    }
  }
  const semanticReview = planFiles
    .filter((entry) => {
      if (entry.action === "noop" || entry.action === "delete-noop") return false;
      return entry.companyChanged || entry.action === "conflict" || entry.change === "deleted";
    })
    .map((entry) => entry.rel);

  const diffParts = [];
  for (const entry of planFiles) {
    if (entry.change !== "modified") continue;
    const baseBuf = readBaseFile(baseSource, entry.rel);
    const incBuf = fs.readFileSync(incoming.get(entry.rel).abs);
    const part = renderExternalDiff(entry.rel, baseBuf, incBuf);
    if (part) diffParts.push(part);
  }
  const addedRels = planFiles.filter((entry) => entry.change === "added").map((entry) => entry.rel);
  const deletedRels = planFiles.filter((entry) => entry.change === "deleted").map((entry) => entry.rel);
  const changesDiff = [
    "# BH 外网变更摘要（仅供审阅，不是可直接 apply 的补丁）",
    `# 新增文件: ${addedRels.join(", ") || "(无)"}`,
    `# 删除文件: ${deletedRels.join(", ") || "(无)"}`,
    "# 修改文件（base=上次外网基线 → incoming=本次外网）:",
    "",
    ...diffParts,
  ].join("\n");
  fs.writeFileSync(path.join(planDir, "changes.diff"), changesDiff, "utf8");

  const companyChangedRels = [...new Set(planFiles.filter((entry) => entry.companyChanged).map((entry) => entry.rel))].sort();
  const companyDiffParts = [];
  for (const entry of planFiles) {
    if (!entry.companyExisted || !entry.baseSha256 || !entry.companyChanged) continue;
    const baseBuf = readBaseFile(baseSource, entry.rel);
    const current = inspectPath(companyPath(companyRoot, entry.rel));
    if (!current.exists || !current.isFile) continue;
    const part = renderExternalDiff(entry.rel, baseBuf, current.buffer);
    if (part) companyDiffParts.push(part);
  }
  const companyDiffText = [
    "# BH 公司侧变更摘要（base=上次外网基线 → 公司当前；供模型做语义合并，不直接 apply）",
    `# 本次改动文件中，公司相对基线也有改动的: ${companyChangedRels.join(", ") || "(无)"}`,
    "",
    ...companyDiffParts,
  ].join("\n");
  fs.writeFileSync(path.join(planDir, "company.diff"), companyDiffText, "utf8");

  const dependencies = collectDependencyFindings(planFiles, baseSource, incoming, companyRoot, incomingRoot);

  const baselineSet = [...incoming.keys()].sort();
  const baselineDelete = (mode === "full" ? [...baseSource.files.keys()].filter((rel) => !incoming.has(rel)) : [...deletedSet]).sort();
  const incomingDigest = computeDigest(incoming);

  const counts = {
    added: planFiles.filter((entry) => entry.change === "added").length,
    modified: planFiles.filter((entry) => entry.change === "modified").length,
    deleted: planFiles.filter((entry) => entry.change === "deleted").length,
    unchanged,
    staged: planFiles.filter((entry) => entry.action === "staged").length,
    conflicts: conflicts.length,
    deletionsNeedingConfirm: deletions.filter((item) => item.needsConfirm).length,
    removals: removalsUnique.length,
    sensitive: sensitive.length,
  };

  const plan = {
    schema: SCHEMA,
    id: planId,
    createdAt: nowIso(),
    mode,
    port,
    storeDir,
    companyRoot,
    incomingRoot,
    incomingArg: path.resolve(String(options.incoming)),
    packageId: options.packageId,
    base: baseSource.kind === "store"
      ? { kind: "store", syncId: baseSource.syncId, savedAt: baseSource.savedAt, sourceRoot: baseSource.sourceRoot }
      : { kind: "path", root: baseSource.root },
    filters: { exclude, include, deletedList },
    incomingDigest,
    changesDiff: "changes.diff",
    companyDiff: "company.diff",
    semanticReview,
    counts: { ...counts, semanticReview: semanticReview.length },
    files: planFiles,
    conflicts,
    deletions,
    removals: removalsUnique,
    sensitive,
    dependencies,
    baselineOps: { set: baselineSet, delete: baselineDelete },
    notes: [
      mode === "partial"
        ? "partial 模式只检查本次提供的文件；未提供的文件不视为删除，删除需用 --deleted-list 显式声明。"
        : "full 模式以基线为参照识别新增/修改/删除；删除项需人工确认后才 apply。",
      "final/ 里的文本合并结果只是机械初稿；semanticReview 列出的文件必须由模型结合 company.diff 和公司特有代码做语义合并/复核，不能直接当作最终结果。",
      "apply 前必须写 merge-proposal.md 合并提案并让用户确认，之后加 --accept-plan；删除/接口移除/敏感文件另有门禁；删除项默认不删。",
      ...(port
        ? [
            "这是功能移植计划（--port）：base=该功能开始前的完整外网快照，incoming=该功能完成后的完整外网快照；apply 后不要 finalize 主基线，主基线需用 baseline init 单独建立/更新。",
          ]
        : []),
    ],
  };

  writeJson(path.join(planDir, PLAN_FILE), plan);
  return { planDir, plan };
}

function readPlan(planDir) {
  const dir = path.resolve(planDir);
  const file = path.join(dir, PLAN_FILE);
  if (!fs.existsSync(file)) throw new Error(`不是合并计划目录（缺少 ${PLAN_FILE}）: ${dir}`);
  const plan = readJson(file);
  if (!plan || plan.schema !== SCHEMA) throw new Error(`不支持的合并计划版本: ${file}`);
  return { dir, plan };
}

function inspectApply(planDir) {
  const file = path.join(planDir, APPLY_FILE);
  if (!fs.existsSync(file)) return null;
  return readJson(file);
}

function checkBaseline(plan) {
  if (!plan.port && (readBaselineManifest(plan.storeDir)?.syncId ?? null) !== (plan.base.syncId ?? null)) {
    throw new Error("主基线已变化，请重新 plan");
  }
}

function currentHash(root, rel) {
  const info = inspectPath(companyPath(root, rel));
  if (info.exists && !info.isFile) throw new Error("目标不是普通文件 " + rel);
  return info.sha256 ?? null;
}

function restoreFromRecord(record) {
  // 整批预检，避免恢复一半才发现后续编辑或备份损坏。
  const pending = record.actions.filter(action => {
    const actual = currentHash(record.companyRoot, action.rel);
    if (actual === action.before) return false;
    if (actual !== action.after) throw new Error("合并后文件已变化，禁止覆盖，请人工恢复 " + action.rel);
    if (action.type !== "create" && currentHash(path.join(record.backupDir, "files"), action.rel) !== action.before) {
      throw new Error("备份校验失败 " + action.rel);
    }
    return true;
  });
  for (const action of pending) {
    const dest = companyPath(record.companyRoot, action.rel);
    if (action.type === "create") {
      fs.rmSync(dest, { force: true });
      continue;
    }
    const backup = path.join(record.backupDir, "files", ...action.rel.split("/"));
    if (!fs.existsSync(backup)) {
      throw new Error(`备份缺失，无法恢复 ${action.rel}: ${backup}`);
    }
    copyFileEnsureDir(backup, dest);
    if (action.mode != null) {
      try {
        fs.chmodSync(dest, action.mode);
      } catch {
        // Windows 上 chmod 基本无效，忽略
      }
    }
  }
}

export function reviewPlan(options) {
  return prepareApply(options, true);
}

export function applyPlan(options) {
  return withStoreLock(readPlan(options.plan).plan.storeDir, () => prepareApply(options, false));
}

function prepareApply(options, reviewing) {
  const { dir: planDir, plan } = readPlan(options.plan);
  const storeDir = path.resolve(plan.storeDir);
  checkBaseline(plan);
  const existingApply = inspectApply(planDir);
  if (existingApply && existingApply.state !== "rolled-back") {
    throw new Error(`该计划已 apply（state=${existingApply.state}）；如需重新应用请先 rollback`);
  }

  const actionable = (plan.files || []).some((entry) =>
    ["staged", "conflict", "delete-pending"].includes(entry.action),
  );
  let proposalBuffer = null;
  if (actionable) {
    const proposalPath = path.join(planDir, "merge-proposal.md");
    if (fs.existsSync(proposalPath)) proposalBuffer = fs.readFileSync(proposalPath);
    if (!proposalBuffer || !proposalBuffer.toString("utf8").trim()) {
      throw new Error("请先把差异整理成合并提案 merge-proposal.md 并让用户确认；确认后再 apply");
    }
    if (!reviewing && !options.acceptPlan) {
      throw new Error("用户确认合并提案后，加 --accept-plan 再 apply");
    }
  }

  const finalRels = listRelFiles(path.join(planDir, "final"));
  const planFiles = new Map(plan.files.map((entry) => [entry.rel, entry]));
  for (const rel of finalRels) {
    const entry = planFiles.get(rel);
    if (!entry || !["staged", "conflict"].includes(entry.action)) {
      throw new Error(`final/ 里出现计划外的文件: ${rel}`);
    }
  }

  let approvedDeletions = [...(options.deletes || []), ...(options.deletionsFile ? parseListFile(options.deletionsFile) : [])];
  approvedDeletions = [...new Set(approvedDeletions.map(normalizeRel))];
  const deletionMap = new Map((plan.deletions || []).map((item) => [item.rel, item]));
  for (const rel of approvedDeletions) {
    if (!deletionMap.has(rel)) throw new Error(`批准的删除项不在计划中: ${rel}`);
    if (finalRels.includes(rel)) throw new Error(`同一路径不能同时覆盖和删除: ${rel}`);
  }

  if ((plan.conflicts || []).length > 0 && !reviewing && !options.acceptConflicts) {
    throw new Error("计划中有冲突；请按 conflicts/ 输入与用户确认并解决后，加 --accept-conflicts 再 apply");
  }
  const finalHashes = new Map();
  const companyRemovals = [];
  const diff = [];
  for (const rel of finalRels) {
    const buffer = fs.readFileSync(path.join(planDir, "final", ...rel.split("/")));
    finalHashes.set(rel, sha256Buffer(buffer));
    const old = inspectPath(companyPath(plan.companyRoot, rel)).buffer;
    if (old) companyRemovals.push(...extractRemovedMarkers(rel, old, buffer));
    if (reviewing) diff.push(renderExternalDiff(rel, old ?? Buffer.alloc(0), buffer)
      ?? "# 二进制或仅格式变化 " + rel + " SHA256 " + finalHashes.get(rel));
    if (hasConflictMarkers(buffer)) throw new Error(`仍有冲突标记未解决: final/${rel}`);
  }

  const touched = new Set([...finalRels, ...approvedDeletions]);
  const sensitiveHit = (plan.sensitive || []).filter((rel) => touched.has(rel));
  if (sensitiveHit.length && !reviewing && !options.acceptSensitive) {
    throw new Error(`敏感文件需要人工确认（依赖/锁文件等）：${sensitiveHit.join(", ")}；确认后加 --accept-sensitive`);
  }
  const removalHit = [...plan.removals, ...companyRemovals].filter((item) => touched.has(item.rel));
  if (removalHit.length && !reviewing && !options.acceptRemovals) {
    throw new Error(`本次会移除外网的导出/路由/接口，需要人工确认：${removalHit.map((item) => `${item.rel}(${item.kind}:${item.name})`).join(", ")}；与用户确认后加 --accept-removals`);
  }

  const verifyCompany = (rel, expectedSha, sourceLabel) => {
    const info = inspectPath(companyPath(plan.companyRoot, rel));
    if (info.exists && !info.isFile) throw new Error(`公司侧路径不是普通文件: ${rel}`);
    const actual = info.exists ? info.sha256 : null;
    if (actual !== (expectedSha ?? null)) {
      throw new Error(`${sourceLabel} 对应的公司文件在规划后被改动过: ${rel}（请重新 plan，避免覆盖）`);
    }
    return info;
  };

  for (const rel of finalRels) {
    const entry = planFiles.get(rel);
    verifyCompany(rel, entry.companySha256 ?? null, `final/${rel}`);
  }
  for (const rel of approvedDeletions) {
    const deletion = deletionMap.get(rel);
    verifyCompany(rel, deletion.companySha256 ?? null, `删除项 ${rel}`);
  }

  const actions = [];
  const skippedFinal = [];
  const skippedDeletions = [];
  for (const rel of finalRels) {
    const info = inspectPath(companyPath(plan.companyRoot, rel));
    const entry = planFiles.get(rel);
    if (info.exists) {
      actions.push({ rel, type: "overwrite", backupRel: rel, mode: info.mode & 0o777 });
    } else {
      actions.push({ rel, type: "create", backupRel: null, mode: entry.incomingMode ?? null });
    }
  }
  for (const rel of approvedDeletions) {
    const info = inspectPath(companyPath(plan.companyRoot, rel));
    if (!info.exists) {
      skippedDeletions.push(rel);
      continue;
    }
    actions.push({ rel, type: "delete", backupRel: rel, mode: info.mode & 0o777 });
  }
  const stagedReady = new Set(finalRels);
  for (const entry of plan.files) {
    if (entry.action === "staged" && !stagedReady.has(entry.rel)) skippedFinal.push(entry.rel);
  }

  for (const action of actions) {
    action.before = planFiles.get(action.rel).companySha256;
    action.after = finalHashes.get(action.rel) ?? null;
  }
  const keep = plan.files.filter(e => ["staged", "conflict", "delete-pending"].includes(e.action)
    && !touched.has(e.rel)).map(e => e.rel);
  const proposalSha = proposalBuffer && sha256Buffer(proposalBuffer);
  const digest = sha256Buffer(JSON.stringify({ plan, proposalSha, actions }));
  if (reviewing) {
    fs.writeFileSync(path.join(planDir, "effective.diff"), [...diff,
      ...approvedDeletions.map(rel => "# DELETE " + rel), ...keep.map(rel => "# KEEP " + rel)].join("\n"));
    const review = { digest, keep, approvedDeletions, companyRemovals, sensitiveHit, removalHit, actions };
    writeJson(path.join(planDir, "review.json"), review);
    return review;
  }
  const undocumented = keep.filter(rel => !proposalBuffer?.toString("utf8").includes(rel));
  if (undocumented.length) throw new Error("提案必须逐项说明保留公司版本的路径 " + undocumented.join(", "));
  if (options.review !== digest) throw new Error("请先 review 并确认摘要；提案、最终稿或删除范围变化后需重新确认 --review");
  if (computeDigest(buildFileMap(plan.incomingRoot, makeFilters(plan.filters))) !== plan.incomingDigest) {
    throw new Error("外网输入已变化，请重新 plan");
  }
  for (const entry of plan.files) {
    if (!touched.has(entry.rel)) verifyCompany(entry.rel, entry.companySha256, "保留项");
  }
  const applyId = newId(plan.id);
  const backupDir = path.join(storeDir, "backups", applyId);
  ensureDir(path.join(backupDir, "files"));
  for (const action of actions) {
    if (!action.backupRel) continue;
    const src = companyPath(plan.companyRoot, action.rel);
    const dest = path.join(backupDir, "files", ...action.backupRel.split("/"));
    copyFileEnsureDir(src, dest);
    if (sha256Buffer(fs.readFileSync(dest)) !== action.before) throw new Error("备份校验失败 " + action.rel);
  }

  const record = {
    schema: SCHEMA,
    planId: plan.id,
    applyId,
    state: "applying",
    digest, keep,
    companyRoot: plan.companyRoot,
    backupDir,
    startedAt: nowIso(),
    actions,
    skippedFinal,
    skippedDeletions,
    proposal: proposalBuffer
      ? { file: "merge-proposal.md", sha256: sha256Buffer(proposalBuffer), bytes: proposalBuffer.length }
      : null,
    flags: {
      acceptPlan: Boolean(options.acceptPlan),
      acceptConflicts: Boolean(options.acceptConflicts),
      acceptRemovals: Boolean(options.acceptRemovals),
      acceptSensitive: Boolean(options.acceptSensitive),
    },
  };
  const applyFile = path.join(planDir, APPLY_FILE);
  writeJson(applyFile, record);

  try {
    for (const action of actions) {
      const dest = companyPath(plan.companyRoot, action.rel);
      if (currentHash(plan.companyRoot, action.rel) !== action.before) throw new Error("写入前公司文件变化 " + action.rel);
      if (action.type === "delete") {
        fs.rmSync(dest, { force: true });
        continue;
      }
      const src = path.join(planDir, "final", ...action.rel.split("/"));
      const data = fs.readFileSync(src);
      if (sha256Buffer(data) !== action.after) throw new Error("最终稿变化 " + action.rel);
      ensureDir(path.dirname(dest));
      const tmp = dest + "." + applyId;
      fs.writeFileSync(tmp, data, { flag: "wx" });
      fs.renameSync(tmp, dest);
      if (action.mode != null) {
        try {
          fs.chmodSync(dest, action.mode);
        } catch {
          // 忽略 Windows 权限
        }
      }
    }
  } catch (error) {
    let rollbackError = null;
    try {
      restoreFromRecord(record);
    } catch (restoreError) {
      rollbackError = restoreError;
    }
    record.state = rollbackError ? "recovery-required" : "rolled-back";
    record.failedAt = nowIso();
    record.error = error.message;
    if (rollbackError) record.rollbackError = rollbackError.message;
    try {
      writeJson(applyFile, record);
    } catch {
      // 连 apply.json 都写不了时，错误照常抛出
    }
    throw new Error(
      `apply 失败: ${error.message}${rollbackError ? `；自动回滚也失败: ${rollbackError.message}` : "；已自动回滚"}`,
    );
  }

  record.state = "applied";
  record.appliedAt = nowIso();
  writeJson(applyFile, record);
  return {
    planDir,
    applyId,
    backupDir,
    actions: actions.map((action) => ({ rel: action.rel, type: action.type })),
    skippedFinal,
    skippedDeletions,
  };
}

export function rollbackPlan(options) {
  return withStoreLock(readPlan(options.plan).plan.storeDir, () => rollbackLocked(options));
}

function rollbackLocked(options) {
  const { dir: planDir, plan } = readPlan(options.plan);
  if (fs.existsSync(path.join(planDir, FINALIZED_FILE))) {
    throw new Error("该计划已经 finalize，基线已前移；不能再 rollback 回退代码（请重新 plan 或人工处理）");
  }
  const record = inspectApply(planDir);
  if (!record) throw new Error("该计划还没有 apply，无需 rollback");
  if (record.state === "rolled-back") return { planDir, alreadyRolledBack: true };
  checkBaseline(plan);
  restoreFromRecord(record);
  record.state = "rolled-back";
  record.rolledBackAt = nowIso();
  writeJson(path.join(planDir, APPLY_FILE), record);
  return { planDir, rolledBack: true, actions: record.actions.length };
}

export function finalizePlan(options) {
  return withStoreLock(readPlan(options.plan).plan.storeDir, () => finalizeLocked(options));
}

function finalizeLocked(options) {
  if (!options.verified) throw new Error("finalize 需要 --verified：确认合并后的验证已通过");
  const { dir: planDir, plan } = readPlan(options.plan);
  if (plan.port) {
    throw new Error("这是功能移植计划（--port），不会更新基线；主基线请用 baseline init 单独建立/更新");
  }
  if (fs.existsSync(path.join(planDir, FINALIZED_FILE))) {
    throw new Error("该计划已经 finalize 过，不能重复更新基线");
  }
  const apply = inspectApply(planDir);
  if (apply?.state === "applied" && !apply.digest) throw new Error("旧计划请使用原版工具收尾");
  if (!apply || apply.state !== "applied") {
    throw new Error("必须先成功 apply（apply.json 状态为 applied），才能 finalize 基线");
  }
  const storeDir = path.resolve(plan.storeDir);
  checkBaseline(plan);
  for (const action of apply.actions) {
    if (currentHash(plan.companyRoot, action.rel) !== action.after) throw new Error("合并后文件已变化 " + action.rel);
  }
  const proposalSha = apply.proposal ? sha256Buffer(fs.readFileSync(path.join(planDir, "merge-proposal.md"))) : null;
  if (sha256Buffer(JSON.stringify({ plan, proposalSha, actions: apply.actions })) !== apply.digest) {
    throw new Error("计划、提案或动作记录在 apply 后变化，停止更新基线");
  }
  const written = new Set(apply.actions.map(action => action.rel));
  for (const entry of plan.files) {
    if (!written.has(entry.rel) && currentHash(plan.companyRoot, entry.rel) !== entry.companySha256) {
      throw new Error("保留项已变化 " + entry.rel);
    }
  }
  const evidence = path.join(planDir, "verification.md");
  if (!fs.existsSync(evidence) || !fs.readFileSync(evidence, "utf8").includes(apply.applyId)) {
    throw new Error("请在 verification.md 记录本次 applyId 和验证结果 " + apply.applyId);
  }
  const filters = makeFilters({ exclude: plan.filters.exclude, include: plan.filters.include });
  const incoming = buildFileMap(plan.incomingRoot, filters);
  if (computeDigest(incoming) !== plan.incomingDigest) {
    throw new Error("外网输入在规划之后发生了变化；请重新 plan，避免基线记下未合并的内容");
  }

  const manifest = readBaselineManifest(storeDir) || {
    schema: SCHEMA,
    syncId: null,
    createdAt: nowIso(),
    files: {},
  };
  const baselineDir = path.join(storeDir, "baseline");
  ensureDir(baselineDir);
  const setOps = plan.baselineOps?.set || [];
  const deleteOps = plan.baselineOps?.delete || [];
  for (const rel of setOps) {
    const entry = incoming.get(rel);
    if (!entry) throw new Error(`基线更新缺少外网文件: ${rel}`);
    const dest = path.join(baselineDir, ...rel.split("/"));
    const prev = manifest.files[rel];
    if (!prev || prev.sha256 !== entry.sha256 || !fs.existsSync(dest)) {
      copyFileEnsureDir(entry.abs, dest);
    }
    manifest.files[rel] = { sha256: entry.sha256, bytes: entry.bytes };
  }
  for (const rel of deleteOps) {
    const dest = path.join(baselineDir, ...rel.split("/"));
    fs.rmSync(dest, { force: true });
    delete manifest.files[rel];
  }
  const syncId = newId("sync");
  manifest.schema = SCHEMA;
  manifest.syncId = syncId;
  manifest.savedAt = nowIso();
  manifest.sourceRoot = plan.incomingRoot;
  manifest.fileCount = Object.keys(manifest.files).length;
  manifest.lastPlanId = plan.id;
  manifest.mode = plan.mode;
  writeBaselineManifest(storeDir, manifest);
  const finalized = { planId: plan.id, syncId, finalizedAt: nowIso(), verified: true, evidenceSha256: sha256Buffer(fs.readFileSync(evidence)) };
  writeJson(path.join(planDir, FINALIZED_FILE), finalized);
  const historyFile = path.join(storeDir, "history.jsonl");
  fs.appendFileSync(
    historyFile,
    `${JSON.stringify({
      at: finalized.finalizedAt,
      planId: plan.id,
      syncId,
      mode: plan.mode,
      appliedActions: apply.actions?.length || 0,
      skippedFinal: apply.skippedFinal || [],
      skippedDeletions: apply.skippedDeletions || [],
      counts: plan.counts,
      flags: apply.flags,
    })}\n`,
    "utf8",
  );
  return { planDir, planId: plan.id, syncId, finalizedAt: finalized.finalizedAt, fileCount: manifest.fileCount };
}

export function status({ store } = {}) {
  const storeDir = resolveStoreDir(store);
  const manifest = readBaselineManifest(storeDir);
  const plansDir = path.join(storeDir, "plans");
  let plans = [];
  if (existsDir(plansDir)) {
    plans = fs
      .readdirSync(plansDir)
      .map((name) => {
        const dir = path.join(plansDir, name);
        if (!existsDir(dir)) return null;
        let plan = null;
        try {
          plan = readJson(path.join(dir, PLAN_FILE));
        } catch {
          return null;
        }
        let apply = null;
        try {
          apply = readJson(path.join(dir, APPLY_FILE));
        } catch {
          // 未 apply
        }
        let finalized = false;
        try {
          finalized = fs.existsSync(path.join(dir, FINALIZED_FILE));
        } catch {
          finalized = false;
        }
        return {
          id: name,
          createdAt: plan.createdAt,
          mode: plan.mode,
          counts: plan.counts,
          applyState: apply ? apply.state : "not-applied",
          finalized,
        };
      })
      .filter(Boolean)
      .sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
      .slice(0, 10);
  }
  return {
    storeDir,
    baseline: manifest
      ? {
          syncId: manifest.syncId,
          savedAt: manifest.savedAt,
          sourceRoot: manifest.sourceRoot,
          fileCount: manifest.fileCount ?? Object.keys(manifest.files).length,
          lastPlanId: manifest.lastPlanId || null,
        }
      : null,
    plans,
  };
}

function formatBaseline(info) {
  if (!info) return "未建立基线";
  return `syncId=${info.syncId} 文件数=${info.fileCount} 保存于=${info.savedAt} 来源=${info.sourceRoot || "(未知)"}`;
}

function formatPlanSummary(plan, planDir) {
  const c = plan.counts;
  const baselineText = plan.base.kind === "store"
    ? `store syncId=${plan.base.syncId} 保存于=${plan.base.savedAt}`
    : `path ${plan.base.root}（本次指定）`;
  const lines = [
    `合并计划: ${planDir}`,
    `模式: ${plan.mode}；公司: ${plan.companyRoot}；外网: ${plan.incomingRoot}`,
    `基线: ${baselineText}`,
    ...(plan.port ? ["这是功能移植计划（--port）：apply 后不更新主基线，不能 finalize。"] : []),
    `变更: 新增 ${c.added} / 修改 ${c.modified} / 删除 ${c.deleted} / 无变化 ${c.unchanged}`,
    `已暂存 ${c.staged}；冲突 ${c.conflicts}；待确认删除 ${c.deletionsNeedingConfirm}；导出/路由移除 ${c.removals}；敏感文件 ${c.sensitive}；需模型语义复核 ${c.semanticReview}`,
    "注意: final/ 里的文本合并只是机械初稿；semanticReview 里的文件必须由模型结合 company.diff 做语义合并/复核。",
  ];
  if (plan.conflicts.length) {
    lines.push("冲突:");
    for (const item of plan.conflicts) lines.push(`- ${item.rel} (${item.kind})${item.finalStaged ? " → final 中已写冲突标记" : " → 无自动结果"}`);
  }
  const pendingDeletes = plan.deletions.filter((item) => item.needsConfirm);
  if (pendingDeletes.length) {
    lines.push("删除待确认（默认不删）:");
    for (const item of pendingDeletes) lines.push(`- ${item.rel}${item.companyChanged ? "（公司侧也有改动）" : ""}`);
  }
  if (plan.removals.length) {
    lines.push("导出/路由/接口移除（需确认）:");
    for (const item of plan.removals) lines.push(`- ${item.rel}: ${item.kind} ${item.name}`);
  }
  if (plan.sensitive.length) {
    lines.push(`敏感文件: ${plan.sensitive.join(", ")}`);
  }
  if ((plan.dependencies || []).length) {
    lines.push("依赖变化（公司是内网，必须确认可落地）:");
    for (const item of plan.dependencies) {
      lines.push(
        `- ${item.packageJson}: 新增 [${item.added.join(", ") || "-"}] 移除 [${item.removed.join(", ") || "-"}]；公司缺失 [${item.addedMissingOnCompany.join(", ") || "-"}]；外网自带 node_modules [${item.addedPresentInIncoming.join(", ") || "-"}]`,
      );
    }
  }
  lines.push(`审阅 ${plan.changesDiff}: 外网相对基线的文本 diff；审阅 ${plan.companyDiff || "company.diff"}: 公司相对基线的文本 diff。`);
  lines.push("下一步: 读 plan.json、changes.diff、company.diff、conflicts/；模型对 semanticReview 的文件做语义合并并写入 final/；写 merge-proposal.md 给用户确认；确认后 apply --accept-plan（删除/移除/敏感再按需加对应开关）。");
  return lines.join("\n");
}

function printHelp() {
  console.log(`BH 外网 → 公司 合并引擎

用法:
  node sync-merge.mjs plan --package <解压目录> --company <公司副本> [--store <目录>]
  node sync-merge.mjs plan --company <公司blend-heart根> --incoming <外网目录> --mode full|partial
       [--store <目录>] [--base <旧外网/功能前快照目录>] [--port] [--include <glob>]...
       [--exclude <glob>]... [--deleted-list <文件>]
  node sync-merge.mjs review --plan <计划目录> [--delete <相对路径>]... [--deletions-file <文件>]
  node sync-merge.mjs apply --plan <计划目录> --review <确认的摘要> [--delete <相对路径>]... [--deletions-file <文件>]
       --accept-plan [--accept-conflicts] [--accept-removals] [--accept-sensitive]
  node sync-merge.mjs rollback --plan <计划目录>
  node sync-merge.mjs finalize --plan <计划目录> --verified
  node sync-merge.mjs baseline init --incoming <外网整份快照> [--store <目录>] [--force]
  node sync-merge.mjs status [--store <目录>]

说明:
- 基线默认在 ~/.config/blend-heart/merge-sync（可用 BH_CONFIG_HOME 或 --store 改）。
- 首次使用必须先 baseline init（上一次已同步的外网快照）；没有基线时不可猜。
- full=外网整份目录；partial=只拷了本次文件（缺文件不当作删除，删除用 --deleted-list 声明）。
- --port=单功能移植：--base 是功能开始前的完整快照，incoming 是完成后的完整快照；可有 --include；该计划 apply 后不能 finalize（不改主基线）。
- 删除文件默认不删；--deletions-file/--delete 里列出的才删。
- apply 前必须写 merge-proposal.md 并让用户确认，之后加 --accept-plan；final/ 的机械结果需模型语义复核（见 semanticReview）。
- 冲突、移除导出/路由、敏感文件在 apply 前需要对应 --accept-* 开关；final 中残留冲突标记会被拒绝。
- finalize 需要 apply 已成功且加 --verified，才把外网状态写入基线。
`);
}

function parseArgs(argv) {
  const command = argv[0];
  const rest = argv.slice(1);
  const opts = {};
  const multi = { include: [], exclude: [], delete: [] };
  const booleans = new Set(["force", "verified", "port", "accept-plan", "accept-conflicts", "accept-removals", "accept-sensitive", "help"]);
  const takesValue = new Set([
    "company",
    "incoming",
    "mode",
    "store",
    "base",
    "deleted-list",
    "plan",
    "package",
    "review",
    "deletions-file",
    "include",
    "exclude",
    "delete",
  ]);
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    let name = arg.slice(2);
    let inlineValue = null;
    const eq = name.indexOf("=");
    if (eq >= 0) {
      inlineValue = name.slice(eq + 1);
      name = name.slice(0, eq);
    }
    if (booleans.has(name)) {
      if (inlineValue != null) throw new Error(`--${name} 不接受值`);
      opts[name] = true;
      continue;
    }
    if (!takesValue.has(name)) throw new Error(`未知参数: --${name}`);
    const value = inlineValue ?? rest[++i];
    if (value == null) throw new Error(`--${name} 缺少值`);
    if (name === "include" || name === "exclude" || name === "delete") {
      multi[name].push(value);
    } else {
      opts[name] = value;
    }
  }
  return { command, positional, opts, multi };
}

function cliMain(argv) {
  if (!argv.length || argv[0] === "help" || argv[0] === "--help" || argv.includes("--help")) {
    printHelp();
    return 0;
  }
  const { command, positional, opts, multi } = parseArgs(argv);
  if (command === "plan") {
    if (opts.package) {
      if (opts.incoming || opts.mode || opts.base || opts.port || opts["deleted-list"] || multi.include.length || multi.exclude.length) {
        throw new Error("--package 自动确定输入、模式与删除候选，不可混用范围参数");
      }
      const result = planPackage(opts.package, opts.company, opts.store);
      console.log(formatPlanSummary(result.plan, result.planDir));
      return 0;
    }
    const result = createPlan({
      company: opts.company,
      incoming: opts.incoming,
      mode: opts.mode,
      store: opts.store,
      base: opts.base,
      port: Boolean(opts.port),
      include: multi.include,
      exclude: multi.exclude,
      deletedList: opts["deleted-list"],
    });
    console.log(formatPlanSummary(result.plan, result.planDir));
    return 0;
  }
  if (command === "review" || command === "apply") {
    if (!opts.plan) throw new Error("缺少 --plan");
    const result = (command === "review" ? reviewPlan : applyPlan)({
      review: opts.review,
      plan: opts.plan,
      deletes: multi.delete,
      deletionsFile: opts["deletions-file"],
      acceptPlan: Boolean(opts["accept-plan"]),
      acceptConflicts: Boolean(opts["accept-conflicts"]),
      acceptRemovals: Boolean(opts["accept-removals"]),
      acceptSensitive: Boolean(opts["accept-sensitive"]),
    });
    if (command === "review") {
      console.log(JSON.stringify({ ...result, actions: result.actions.length }, null, 2));
      return 0;
    }
    console.log("applyId: " + result.applyId);
    console.log(`已应用计划: ${result.planDir}`);
    console.log(`备份: ${result.backupDir}`);
    console.log(`动作 ${result.actions.length} 个: ${result.actions.map((a) => `${a.type} ${a.rel}`).join("; ") || "(无)"}`);
    if (result.skippedFinal.length) console.log(`未写入的已暂存文件: ${result.skippedFinal.join(", ")}`);
    if (result.skippedDeletions.length) console.log(`公司侧已不存在、跳过的删除: ${result.skippedDeletions.join(", ")}`);
    console.log("下一步: 运行测试；通过后 finalize --plan 加 --verified；失败则 rollback。");
    return 0;
  }
  if (command === "rollback") {
    if (!opts.plan) throw new Error("缺少 --plan");
    const result = rollbackPlan({ plan: opts.plan });
    console.log(result.alreadyRolledBack ? "该计划已回滚过" : `已回滚: ${result.planDir}（${result.actions} 个动作）`);
    return 0;
  }
  if (command === "finalize") {
    if (!opts.plan) throw new Error("缺少 --plan");
    const result = finalizePlan({ plan: opts.plan, verified: Boolean(opts.verified) });
    console.log(`已更新基线: ${result.syncId}（计划 ${result.planId}，共 ${result.fileCount} 个文件）`);
    return 0;
  }
  if (command === "baseline") {
    if (positional[0] !== "init") throw new Error("用法: baseline init --incoming <外网整份快照> [--store <目录>] [--force]");
    if (!opts.incoming) throw new Error("缺少 --incoming");
    const result = initBaseline({ incoming: opts.incoming, store: opts.store, force: Boolean(opts.force) });
    console.log(`基线已建立: ${result.syncId}，来源 ${result.sourceRoot}，共 ${result.fileCount} 个文件；存放 ${result.storeDir}`);
    return 0;
  }
  if (command === "status") {
    const info = status({ store: opts.store });
    console.log(`库: ${info.storeDir}`);
    console.log(`基线: ${formatBaseline(info.baseline)}`);
    for (const plan of info.plans) {
      console.log(`- ${plan.id}: ${plan.mode}，apply=${plan.applyState}，finalized=${plan.finalized}`);
    }
    return 0;
  }
  throw new Error(`未知命令: ${command}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = cliMain(process.argv.slice(2));
  } catch (error) {
    console.error(`错误: ${error.message}`);
    process.exitCode = 1;
  }
}
