#!/usr/bin/env node
/**
 * bh-bmad runtime lib — environment-agnostic BMad bridge.
 *
 * Reimplements the upstream BMad Python scripts (resolve_config.py,
 * resolve_customization.py, memlog.py) in pure Node so users never need
 * Python/uv installed. Upstream scripts remain for compatibility; this
 * bridge is the canonical path for the blend-heart 底座.
 *
 * Merge semantics are ported 1:1 from the upstream resolver:
 *   - scalars: override wins
 *   - tables: deep merge
 *   - arrays of tables where every item carries the SAME identifier field
 *     (all `code` or all `id`): merge by key (replace in place, append new)
 *   - any other array: append (base first, then overrides)
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const MEMLOG = ".memlog.md";
const CONTEXT_FILE = "project-context.md";
const FILE_CAP = 128 * 1024; // per loaded context file
const GLOB_SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "vendor",
  "super_back",
  ".opencode",
  "target",
  "dist",
]);

function loadTomlModule() {
  try {
    return require("toml");
  } catch {
    // Fallback to the workspace-pinned copy under .opencode/node_modules.
    const pinned = path.resolve(__dirname, "../../.opencode/node_modules/toml");
    return require(pinned);
  }
}

const TOML = loadTomlModule();

// ---------------------------------------------------------------------------
// Path / helpers
// ---------------------------------------------------------------------------

export function toPosix(p) {
  return p.split(path.sep).join("/");
}

/**
 * Walk up from `start` until a directory containing `vendor/_bmad` or a plain
 * `_bmad` is found. `vendor/_bmad` wins because that is the 底座's canonical
 * entity location; the root junction `_bmad` remains a compatibility path.
 */
export function findProjectRoot(start = path.resolve(__dirname, "../..")) {
  let current = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(current, "vendor", "_bmad"))) return current;
    if (fs.existsSync(path.join(current, "_bmad"))) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/** Absolute path of the BMad entity dir (vendor/_bmad preferred, _bmad fallback). */
export function bmadDir(root) {
  const vendor = path.join(root, "vendor", "_bmad");
  return fs.existsSync(vendor) ? vendor : path.join(root, "_bmad");
}

export function readToml(filePath, { required = false } = {}) {
  if (!fs.existsSync(filePath)) {
    if (required) throw new Error(`required TOML file not found: ${filePath}`);
    return {};
  }
  const text = fs.readFileSync(filePath, "utf8");
  try {
    const parsed = TOML.parse(text);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    const level = required ? "error" : "warning";
    const msg = `${level}: failed to parse ${filePath}: ${err.message}`;
    if (required) throw new Error(msg);
    process.stderr.write(msg + "\n");
    return {};
  }
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

// ---------------------------------------------------------------------------
// Structural merge (upstream semantics)
// ---------------------------------------------------------------------------

function detectKeyedField(items) {
  if (!items.length || !items.every((i) => isPlainObject(i))) return null;
  for (const candidate of ["code", "id"]) {
    if (items.every((i) => i[candidate] !== undefined && i[candidate] !== null)) {
      return candidate;
    }
  }
  return null;
}

function mergeArraysByKey(base, override, keyName) {
  const result = [];
  const indexByKey = new Map();
  for (const item of base) {
    if (!isPlainObject(item)) continue;
    if (item[keyName] !== undefined && item[keyName] !== null) {
      indexByKey.set(item[keyName], result.length);
    }
    result.push({ ...item });
  }
  for (const item of override) {
    if (!isPlainObject(item)) {
      result.push(item);
      continue;
    }
    const key = item[keyName];
    if (key !== undefined && key !== null && indexByKey.has(key)) {
      result[indexByKey.get(key)] = { ...item };
    } else {
      if (key !== undefined && key !== null) indexByKey.set(key, result.length);
      result.push({ ...item });
    }
  }
  return result;
}

function mergeArrays(base, override) {
  const baseArr = Array.isArray(base) ? base : [];
  const overrideArr = Array.isArray(override) ? override : [];
  const keyed = detectKeyedField([...baseArr, ...overrideArr]);
  return keyed
    ? mergeArraysByKey(baseArr, overrideArr, keyed)
    : [...baseArr, ...overrideArr];
}

export function deepMerge(base, override) {
  if (isPlainObject(base) && isPlainObject(override)) {
    const result = { ...base };
    for (const [key, value] of Object.entries(override)) {
      result[key] = key in result ? deepMerge(result[key], value) : value;
    }
    return result;
  }
  if (Array.isArray(base) && Array.isArray(override)) {
    return mergeArrays(base, override);
  }
  return override;
}

export function extractKey(data, dottedKey) {
  let current = data;
  for (const part of dottedKey.split(".")) {
    if (isPlainObject(current) && part in current) current = current[part];
    else return undefined;
  }
  return current;
}

function replacePlaceholders(value, root) {
  if (typeof value === "string") {
    return value.split("{project-root}").join(toPosix(root));
  }
  if (Array.isArray(value)) return value.map((v) => replacePlaceholders(v, root));
  if (isPlainObject(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = replacePlaceholders(v, root);
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Config (four-layer) / customization (three-layer)
// ---------------------------------------------------------------------------

/**
 * Four-layer central config merge (lowest -> highest priority):
 *   _bmad/config.toml, _bmad/config.user.toml,
 *   _bmad/custom/config.toml, _bmad/custom/config.user.toml
 * Returns the raw merged object (placeholders NOT expanded).
 */
export function resolveConfig(root) {
  const dir = bmadDir(root);
  const baseTeam = readToml(path.join(dir, "config.toml"), { required: true });
  const baseUser = readToml(path.join(dir, "config.user.toml"));
  const customTeam = readToml(path.join(dir, "custom", "config.toml"));
  const customUser = readToml(path.join(dir, "custom", "config.user.toml"));
  let merged = deepMerge(baseTeam, baseUser);
  merged = deepMerge(merged, customTeam);
  merged = deepMerge(merged, customUser);
  return merged;
}

/**
 * Three-layer per-skill customization merge:
 *   {skill}/customize.toml (defaults) -> _bmad/custom/{name}.toml (team)
 *   -> _bmad/custom/{name}.user.toml (user, wins)
 */
export function resolveCustomization(root, skillDir) {
  const absSkill = path.resolve(skillDir);
  const skillName = path.basename(absSkill);
  const defaults = readToml(path.join(absSkill, "customize.toml"), { required: true });
  const customDir = path.join(bmadDir(root), "custom");
  const team = readToml(path.join(customDir, `${skillName}.toml`));
  const user = readToml(path.join(customDir, `${skillName}.user.toml`));
  let merged = deepMerge(defaults, team);
  merged = deepMerge(merged, user);
  return merged;
}

export function resolveOutputFolder(merged, root) {
  const raw = extractKey(merged, "core.output_folder");
  if (!raw || typeof raw !== "string") return path.join(root, "design-docs", "bmad-output");
  const expanded = raw.split("{project-root}").join(toPosix(root));
  return path.resolve(root, expanded);
}

/**
 * When a topic is bound, derive planning/implementation artifact roots under
 * the pack output (single artifact tree): <output>/<topic> and
 * <output>/<topic>/implementation-artifacts.
 */
export function resolveArtifacts(merged, root, topic) {
  const outputFolder = resolveOutputFolder(merged, root);
  if (!topic) {
    const planning = extractKey(merged, "modules.bmm.planning_artifacts");
    const implementation = extractKey(merged, "modules.bmm.implementation_artifacts");
    return {
      output_folder: toPosix(outputFolder),
      planning_artifacts: planning
        ? toPosix(path.resolve(root, String(planning).split("{project-root}").join(toPosix(root))))
        : toPosix(path.join(outputFolder, "planning-artifacts")),
      implementation_artifacts: implementation
        ? toPosix(path.resolve(root, String(implementation).split("{project-root}").join(toPosix(root))))
        : toPosix(path.join(outputFolder, "implementation-artifacts")),
    };
  }
  const topicDir = path.join(outputFolder, topic);
  return {
    output_folder: toPosix(outputFolder),
    planning_artifacts: toPosix(topicDir),
    implementation_artifacts: toPosix(path.join(topicDir, "implementation-artifacts")),
  };
}

/** Config JSON for CLI consumers: placeholders expanded, optional topic roots. */
export function configForCli(root, { keys = [], topic } = {}) {
  const merged = replacePlaceholders(resolveConfig(root), root);
  const artifacts = resolveArtifacts(merged, root, topic);
  if (!extractKey(merged, "modules.bmm")) merged.modules = merged.modules || {};
  merged.modules = merged.modules || {};
  merged.modules.bmm = merged.modules.bmm || {};
  merged.modules.bmm.planning_artifacts = artifacts.planning_artifacts;
  merged.modules.bmm.implementation_artifacts = artifacts.implementation_artifacts;
  merged.core = merged.core || {};
  merged.core.output_folder = artifacts.output_folder;
  merged._bridge = {
    project_root: toPosix(root),
    bmad_dir: toPosix(bmadDir(root)),
    runtime: "node-bh-bmad",
  };
  if (keys.length) {
    const out = {};
    for (const key of keys) {
      const value = extractKey(merged, key);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  return merged;
}

export function customForCli(root, skillDir, keys = []) {
  const merged = replacePlaceholders(resolveCustomization(root, skillDir), root);
  if (keys.length) {
    const out = {};
    for (const key of keys) {
      const value = extractKey(merged, key);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  return merged;
}

// ---------------------------------------------------------------------------
// memlog (upstream format, append-only)
// ---------------------------------------------------------------------------

function memlogNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function splitMemlog(text) {
  const lines = text.split(/\r?\n/);
  if (!lines.length || lines[0] !== "---") {
    throw new Error(".memlog.md has no frontmatter");
  }
  const end = lines.findIndex((l, i) => i > 0 && l === "---");
  if (end === -1) throw new Error(".memlog.md frontmatter is not terminated");
  const meta = {};
  for (const line of lines.slice(1, end)) {
    const idx = line.indexOf(":");
    if (idx !== -1) meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return { meta, body: lines.slice(end + 1).join("\n").replace(/^\n+/, "") };
}

function renderMemlog(meta, body) {
  const fm = Object.entries(meta)
    .map(([k, v]) => `${k}: ${String(v).split(/\r?\n/).join(" ")}`)
    .join("\n");
  return `---\n${fm}\n---\n\n${body.replace(/\s+$/, "")}\n`;
}

function writeAtomic(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, filePath);
}

function memlogTarget({ workspace, file }) {
  return file ? path.resolve(file) : path.join(path.resolve(workspace), MEMLOG);
}

function entryCount(body) {
  return body.split(/\r?\n/).filter((l) => l.startsWith("- ")).length;
}

function ack(memlogPath, body) {
  return { ok: true, memlog: toPosix(memlogPath), entries: entryCount(body) };
}

export function memlogInit({ workspace, file, fields = [] }) {
  const target = memlogTarget({ workspace, file });
  if (fs.existsSync(target)) {
    throw new Error(`${target} already exists; use append/set to update it`);
  }
  const meta = {};
  for (const pair of fields) {
    const idx = pair.indexOf("=");
    if (idx === -1) throw new Error(`--field expects key=value, got ${pair}`);
    meta[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  meta.updated = memlogNow();
  writeAtomic(target, renderMemlog(meta, ""));
  return ack(target, "");
}

export function memlogAppend({ workspace, file, text, type = "", by = "" }) {
  const target = memlogTarget({ workspace, file });
  const { meta, body } = splitMemlog(fs.readFileSync(target, "utf8"));
  const label = [type, by ? `by ${by}` : ""].filter(Boolean).join(" ");
  const tag = label ? `(${label}) ` : "";
  const entry = `- ${tag}${String(text).split(/\s+/).join(" ")}`;
  const nextBody = body.trim() ? `${body.replace(/\s+$/, "")}\n${entry}` : entry;
  meta.updated = memlogNow();
  writeAtomic(target, renderMemlog(meta, nextBody));
  return ack(target, nextBody);
}

export function memlogSet({ workspace, file, key, value }) {
  const target = memlogTarget({ workspace, file });
  const { meta, body } = splitMemlog(fs.readFileSync(target, "utf8"));
  meta[key] = value;
  meta.updated = memlogNow();
  writeAtomic(target, renderMemlog(meta, body));
  return ack(target, body);
}

// ---------------------------------------------------------------------------
// Glob expansion + persistent_facts resolution
// ---------------------------------------------------------------------------

function hasWildcard(segment) {
  return /[*?]/.test(segment);
}

function matchSegments(segments, pattern) {
  const seg = segments.slice();
  const pat = pattern.slice();
  let si = 0;
  let pi = 0;
  let star = -1;
  let mark = 0;
  while (si < seg.length) {
    if (pi < pat.length && (pat[pi] === "**" || matchSegment(seg[si], pat[pi]))) {
      if (pi < pat.length && pat[pi] === "**") {
        star = pi;
        mark = si;
        pi += 1;
        continue;
      }
      si += 1;
      pi += 1;
    } else if (star !== -1) {
      pi = star + 1;
      mark += 1;
      si = mark;
    } else {
      return false;
    }
  }
  while (pi < pat.length && pat[pi] === "**") pi += 1;
  return pi === pat.length;
}

function matchSegment(text, pat) {
  const re = new RegExp(
    `^${pat
      .split("")
      .map((c) => (c === "*" ? ".*" : c === "?" ? "." : c.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
      .join("")}$`
  );
  return re.test(text);
}

/**
 * Expand a `file:` glob rooted at the project root. `**` crosses directories.
 * Directories in GLOB_SKIP_DIRS are never walked (vendor/ and super_back/
 * must not leak upstream method docs or backups into project context).
 */
export function expandGlob(pattern, root, { skipDirs = GLOB_SKIP_DIRS } = {}) {
  const absPattern = path.resolve(root, pattern);
  const normalized = toPosix(absPattern);
  const segments = normalized.split("/");
  const firstWild = segments.findIndex(hasWildcard);
  const prefixSegs = firstWild === -1 ? segments.slice(0, -1) : segments.slice(0, firstWild);
  const prefix = prefixSegs.join("/") || toPosix(root);
  const patternSegs = segments.slice(prefixSegs.length);
  if (!fs.existsSync(prefix)) return [];

  const matches = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else {
        const rel = toPosix(path.relative(root, path.join(dir, entry.name)));
        if (matchSegments(rel.split("/"), patternSegs)) matches.push(rel);
      }
    }
  };
  walk(prefix);
  return matches.sort();
}

function readCapped(filePath) {
  const stat = fs.statSync(filePath);
  let content = fs.readFileSync(filePath, "utf8");
  if (content.length > FILE_CAP) {
    content = `${content.slice(0, FILE_CAP)}\n\n<!-- truncated at ${FILE_CAP} chars (total ${content.length}) -->`;
  }
  return { content, bytes: stat.size };
}

/**
 * Resolve a persistent_facts list (literal strings + `file:` globs).
 * Canonical <output>/project-context.md is listed first when matched;
 * vendor/super_back hits are excluded.
 */
export function resolvePersistentFacts(root, facts, { outputFolder } = {}) {
  const factsOut = [];
  const warnings = [];
  const seen = new Set();
  const canonical = path.join(
    outputFolder || resolveOutputFolder(resolveConfig(root), root),
    CONTEXT_FILE
  );

  for (const entry of facts || []) {
    if (typeof entry !== "string") continue;
    if (!entry.startsWith("file:")) {
      factsOut.push({ kind: "literal", text: entry });
      continue;
    }
    const pattern = entry.slice("file:".length).split("{project-root}").join(toPosix(root));
    const relPattern = pattern.startsWith(toPosix(root))
      ? toPosix(path.relative(root, pattern))
      : toPosix(pattern);
    let matched = expandGlob(relPattern, root);
    const canonicalRel = toPosix(path.relative(root, canonical));
    // The canonical project-context.md lives in the pack output, which is a
    // sibling of {project-root} (../design-docs/bmad-output). A root-relative
    // glob cannot reach it, so prefer it explicitly when it exists.
    if (fs.existsSync(canonical)) {
      matched = [canonicalRel, ...matched.filter((m) => m !== canonicalRel)];
    }
    for (const rel of matched) {
      if (seen.has(rel)) continue;
      seen.add(rel);
      const abs = path.join(root, rel.split("/").join(path.sep));
      try {
        const { content, bytes } = readCapped(abs);
        factsOut.push({ kind: "file", source: rel, bytes, content });
      } catch (err) {
        warnings.push(`failed to load ${rel}: ${err.message}`);
      }
    }
    if (!matched.length) {
      warnings.push(`no files matched: ${entry}`);
    }
  }
  return { facts: factsOut, warnings };
}

// ---------------------------------------------------------------------------
// project-context generation (per-user, driven by local project_map.md)
// ---------------------------------------------------------------------------

export function parseProjectMap(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 2) continue;
    const [system, relPath, guide] = cells;
    if (!system || system === "系统") continue;
    if (/^-+$/.test(system)) continue;
    if (!relPath) continue;
    rows.push({ system, relPath, guide: guide || "" });
  }
  return rows;
}

function readFirst(filePath, cap) {
  try {
    return fs.readFileSync(filePath, "utf8").slice(0, cap);
  } catch {
    return null;
  }
}

function extractBullets(text, cap = 60) {
  if (!text) return [];
  const out = [];
  let mode = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#{1,4}\s+\S/.test(line) || /^\*\*[^*]+\*\*/.test(line)) {
      mode = /must\s+not|禁止|勿|不(要|能|可|得)/i.test(line)
        ? "forbid"
        : /must|必须/i.test(line)
          ? "must"
          : "";
      continue;
    }
    if (!/^[-*]\s+\S/.test(line) || line.startsWith("```")) continue;
    const body = line.replace(/^[-*]\s+/, "");
    out.push(mode === "forbid" ? `禁止：${body}` : mode === "must" ? `必须：${body}` : body);
    if (out.length >= cap) break;
  }
  return out;
}

function scanRepoPatterns(repoAbs, srcRel) {
  const patterns = [];
  const src = srcRel ? path.join(repoAbs, srcRel) : repoAbs;
  const run = (args) => {
    const r = spawnSync("rg", args, { cwd: repoAbs, encoding: "utf8", maxBuffer: 1024 * 1024, windowsHide: true });
    return r.status === 0 ? r.stdout : "";
  };
  try {
    if (run(["-l", "toResponse(", "src"]).trim()) {
      patterns.push("控制器应答统一走 toResponse 结构（裸 Map，无包装层）");
    }
    if (run(["-n", "不查库|static final Map", "src"]).trim()) {
      patterns.push("存在不查库常量模拟服务惯例（static final Map，如 HotStockService 类）");
    }
    const routes = run(["-o", "@(Get|Post|Put|Delete|Patch)Mapping\\(\"[^\"]*\"\\)", "src/main/java"])
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((p) => p.replace(/\\/g, "/"))
      .sort()
      .slice(0, 12);
    if (routes.length) {
      patterns.push(`已发现端点映射：${routes.join("、")}`);
    }
  } catch {
    // rg unavailable — pattern scan is best-effort.
  }
  return patterns;
}

function detectStack(repoAbs) {
  const stack = [];
  const pom = readFirst(path.join(repoAbs, "pom.xml"), 64 * 1024);
  if (pom) {
    const java = pom.match(/<java\.version>(.*?)<\/java\.version>/);
    const boot = pom.match(/<artifactId>spring-boot-starter-parent<\/artifactId>\s*<version>(.*?)<\/version>/);
    const bootVer = boot ? boot[1] : pom.match(/<spring-boot\.version>(.*?)<\/spring-boot\.version>/)?.[1];
    stack.push("Java / Spring Boot（Maven）");
    if (java) stack.push(`Java ${java[1].trim()}`);
    if (bootVer) stack.push(`Spring Boot ${bootVer.trim()}`);
    return stack;
  }
  const pkg = readFirst(path.join(repoAbs, "package.json"), 32 * 1024);
  if (pkg) {
    try {
      const parsed = JSON.parse(pkg);
      stack.push(`Node.js${parsed.engines?.node ? ` ${parsed.engines.node}` : ""}`);
      if (parsed.name) stack.push(`package: ${parsed.name}`);
    } catch {
      stack.push("Node.js 项目（package.json 存在）");
    }
    return stack;
  }
  stack.push("未检测到 pom.xml / package.json（见 AGENTS.md）");
  return stack;
}

function collectRepoFacts(root, system, relPath) {
  const repoAbs = path.resolve(root, relPath);
  if (!fs.existsSync(repoAbs)) {
    return { system, relPath, present: false, reason: "path not found", rules: [], stack: [], fingerprint: relPath };
  }
  const agentsText = readFirst(path.join(repoAbs, "AGENTS.md"), 64 * 1024);
  const stack = detectStack(repoAbs);
  const patterns = scanRepoPatterns(repoAbs);
  const rules = [...extractBullets(agentsText, 30), ...patterns];
  const mtime = (p) => {
    try {
      return fs.statSync(p).mtimeMs;
    } catch {
      return 0;
    }
  };
  const fingerprint = JSON.stringify({
    system,
    relPath,
    agentsMtime: mtime(path.join(repoAbs, "AGENTS.md")),
    pomMtime: mtime(path.join(repoAbs, "pom.xml")),
    pkgMtime: mtime(path.join(repoAbs, "package.json")),
    rules,
    stack,
  });
  return { system, relPath, present: true, rules, stack, patterns, fingerprint };
}

function fingerprintText(payload) {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

function readFingerprint(existing) {
  const m = existing.match(/^fingerprint:\s*([0-9a-f]+)$/m);
  return m ? m[1] : null;
}

function renderProjectContext({ user_name, date, systems, baseRules, status, ruleCount, fingerprint, blockedReason }) {
  const lines = [];
  lines.push("---");
  lines.push("project_name: 'blend-heart'");
  lines.push(`user_name: '${user_name || "user"}'`);
  lines.push(`date: '${date}'`);
  lines.push("sections_completed: ['technology_stack', 'critical_rules']");
  lines.push(`status: '${status}'`);
  lines.push(`rule_count: ${ruleCount}`);
  lines.push(`optimized_for_llm: true`);
  lines.push(`fingerprint: ${fingerprint}`);
  if (blockedReason) lines.push(`blocked_reason: '${blockedReason}'`);
  lines.push("---");
  lines.push("");
  lines.push("# Project Context for AI Agents");
  lines.push("");
  lines.push("_本文件由 `tools/bh-bmad` 按本机 `config/project_map.md` 自动生成；修改后再次生成会被覆盖。_");
  lines.push("");
  lines.push("## Technology Stack & Versions");
  lines.push("");
  for (const s of systems) {
    if (!s.present) continue;
    lines.push(`- **${s.system}**（${s.relPath}）：${s.stack.join("；")}`);
  }
  lines.push("");
  lines.push("## Critical Implementation Rules");
  lines.push("");
  for (const s of systems) {
    if (!s.present) continue;
    lines.push(`### ${s.system}`);
    lines.push("");
    if (!s.rules.length) {
      lines.push("- （未发现 AGENTS.md 或可扫描约定）");
      lines.push("");
      continue;
    }
    for (const rule of s.rules) lines.push(`- ${rule}`);
    lines.push("");
  }
  lines.push("### 底座约定（blend-heart）");
  lines.push("");
  if (baseRules.length) {
    for (const rule of baseRules) lines.push(`- ${rule}`);
  } else {
    lines.push("- 详见工作区根 AGENTS.md。");
  }
  lines.push("");
  lines.push("## Usage Guidelines");
  lines.push("");
  lines.push("**For AI Agents:**");
  lines.push("");
  lines.push("- 实现前先读本文件；与题目产物（PRD/架构/Epic）冲突时以题目产物为准。");
  lines.push("- 路径一律用系统 ID + 相对路径，禁止写入本机绝对路径。");
  lines.push("- 不查库模拟遵循既有常量服务惯例；新增端点遵守路由注册顺序约束。");
  lines.push("");
  lines.push("**For Humans:**");
  lines.push("");
  lines.push("- 运行 `node tools/bh-bmad/index.mjs project-context --force` 重新生成。");
  lines.push("");
  if (status === "degraded") {
    lines.push("> 降级说明：本机缺失 `config/project_map.md`，仅含底座约定，业务仓上下文未加载。");
  }
  lines.push("");
  return lines.join("\n");
}

/**
 * Generate the canonical project-context.md from the local project_map.md.
 * Fingerprint-based: identical inputs do not rewrite the file (无感刷新).
 */
export function generateProjectContext({ root, force = false, output, dryRun = false, noScan = false } = {}) {
  const rootResolved = root || findProjectRoot() || process.cwd();
  let config = {};
  try {
    config = resolveConfig(rootResolved);
  } catch {
    // No _bmad entity (e.g. isolated temp root) — fall back to defaults.
  }
  const outputFolder = output
    ? path.resolve(output)
    : resolveOutputFolder(config, rootResolved);
  const outputFile = path.join(outputFolder, CONTEXT_FILE);
  const mapFile = path.join(rootResolved, "config", "project_map.md");
  const baseAgents = readFirst(path.join(rootResolved, "AGENTS.md"), 64 * 1024);
  const baseRules = extractBullets(baseAgents, 25);

  let systems = [];
  let blockedReason = "";
  let status = "complete";
  if (!fs.existsSync(mapFile)) {
    blockedReason = "no project_map.md";
    status = "degraded";
  } else {
    const mapText = fs.readFileSync(mapFile, "utf8");
    const rows = parseProjectMap(mapText);
    for (const row of rows) {
      const facts = collectRepoFacts(rootResolved, row.system, row.relPath);
      if (noScan) facts.rules = facts.rules.filter((r) => !facts.patterns?.includes(r));
      systems.push(facts);
    }
    if (!rows.length) {
      blockedReason = "project_map.md has no rows";
      status = "degraded";
    }
  }

  const fingerprint = fingerprintText({
    mapMtime: fs.existsSync(mapFile) ? fs.statSync(mapFile).mtimeMs : 0,
    mapSize: fs.existsSync(mapFile) ? fs.statSync(mapFile).size : 0,
    baseRules,
    systems: systems.map((s) => (s.present ? s.fingerprint : `${s.relPath}:missing`)),
  });
  const ruleCount = systems.reduce((n, s) => n + (s.present ? s.rules.length : 0), 0) + baseRules.length;
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const user_name = extractKey(config, "core.user_name") || extractKey(config, "bmm.user_name") || "";

  let action = "written";
  if (!force && fs.existsSync(outputFile)) {
    const existing = fs.readFileSync(outputFile, "utf8");
    if (readFingerprint(existing) === fingerprint) action = "unchanged";
  }
  if (dryRun) action = "dry-run";

  if (!dryRun && action !== "unchanged") {
    const content = renderProjectContext({
      user_name,
      date,
      systems,
      baseRules,
      status,
      ruleCount,
      fingerprint,
      blockedReason,
    });
    fs.mkdirSync(outputFolder, { recursive: true });
    writeAtomic(outputFile, content);
  }

  return {
    status: action,
    fingerprint,
    output_file: toPosix(outputFile),
    project_map: fs.existsSync(mapFile) ? toPosix(mapFile) : null,
    systems: systems.map((s) => ({ system: s.system, relPath: s.relPath, present: s.present, rules: s.rules.length })),
    blocked_reason: blockedReason || null,
    context_status: status,
  };
}

/**
 * Ensure the canonical project-context.md is fresh: if it is missing or its
 * embedded fingerprint differs from the current inputs, regenerate it.
 * Returns {status: 'written'|'unchanged', fingerprint, output_file}.
 */
export function ensureFreshProjectContext(root) {
  const dry = generateProjectContext({ root, dryRun: true });
  const absFile = dry.output_file.split("/").join(path.sep);
  let existing = null;
  try {
    existing = fs.existsSync(absFile) ? fs.readFileSync(absFile, "utf8") : null;
  } catch {
    existing = null;
  }
  if (existing && readFingerprint(existing) === dry.fingerprint) {
    return { status: "unchanged", fingerprint: dry.fingerprint, output_file: dry.output_file };
  }
  return generateProjectContext({ root });
}

// ---------------------------------------------------------------------------
// Self test
// ---------------------------------------------------------------------------

export function selfTest(root) {
  const checks = [];
  const check = (name, fn) => {
    try {
      fn();
      checks.push({ name, ok: true });
    } catch (err) {
      checks.push({ name, ok: false, error: err.message });
    }
  };

  check("merge: scalar override", () => {
    const out = deepMerge({ a: 1 }, { a: 2 });
    if (out.a !== 2) throw new Error(`expected 2, got ${out.a}`);
  });
  check("merge: table deep merge", () => {
    const out = deepMerge({ t: { x: 1, y: 1 } }, { t: { y: 2 } });
    if (out.t.x !== 1 || out.t.y !== 2) throw new Error("deep merge failed");
  });
  check("merge: code-keyed array replace + append", () => {
    const base = { arr: [{ code: "A", v: 1 }, { code: "B", v: 1 }] };
    const over = { arr: [{ code: "B", v: 2 }, { code: "C", v: 3 }] };
    const out = deepMerge(base, over);
    if (out.arr.length !== 3) throw new Error(`expected 3 items, got ${out.arr.length}`);
    if (out.arr[1].v !== 2 || out.arr[2].v !== 3) throw new Error("keyed replace failed");
  });
  check("merge: plain array appends", () => {
    const out = deepMerge({ l: [1] }, { l: [2] });
    if (out.l.join(",") !== "1,2") throw new Error(`expected append, got ${out.l}`);
  });
  check("config: four-layer merge", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-bmad-cfg-"));
    const dir = path.join(tmp, "vendor", "_bmad");
    fs.mkdirSync(path.join(dir, "custom"), { recursive: true });
    fs.writeFileSync(path.join(dir, "config.toml"), '[core]\nname = "base"\nlang = "en"\n');
    fs.writeFileSync(path.join(dir, "config.user.toml"), '[core]\nuser = "u"\n');
    fs.writeFileSync(path.join(dir, "custom", "config.toml"), '[core]\nlang = "zh"\n[modules.bmm]\nx = "y"\n');
    fs.writeFileSync(path.join(dir, "custom", "config.user.toml"), '[modules.bmm]\nx = "z"\n');
    const merged = resolveConfig(tmp);
    if (merged.core.name !== "base") throw new Error("base lost");
    if (merged.core.lang !== "zh") throw new Error(`custom team should win, got ${merged.core.lang}`);
    if (merged.core.user !== "u") throw new Error("user layer lost");
    if (merged.modules.bmm.x !== "z") throw new Error("custom user should win");
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  check("custom: three-layer merge", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-bmad-cst-"));
    const dir = path.join(tmp, "vendor", "_bmad");
    fs.mkdirSync(path.join(dir, "custom"), { recursive: true });
    const skill = path.join(tmp, "skills", "bmad-x");
    fs.mkdirSync(skill, { recursive: true });
    fs.writeFileSync(path.join(skill, "customize.toml"), '[workflow]\nfacts = ["a"]\n');
    fs.writeFileSync(path.join(dir, "custom", "bmad-x.toml"), '[workflow]\nfacts = ["b"]\n');
    const merged = resolveCustomization(tmp, skill);
    if (merged.workflow.facts.join(",") !== "a,b") throw new Error(`expected a,b got ${merged.workflow.facts}`);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  check("memlog: init/append/set round trip", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-bmad-ml-"));
    memlogInit({ workspace: tmp, fields: ["topic=t", "goal=g"] });
    memlogAppend({ workspace: tmp, text: "hello", type: "event" });
    memlogSet({ workspace: tmp, key: "status", value: "done" });
    const text = fs.readFileSync(path.join(tmp, MEMLOG), "utf8");
    if (!text.startsWith("---\n")) throw new Error("missing frontmatter");
    if (!text.includes("- (event) hello")) throw new Error("entry not appended");
    if (!/status: done/.test(text)) throw new Error("set failed");
    const parsed = splitMemlog(text);
    if (parsed.meta.topic !== "t" || parsed.meta.goal !== "g") throw new Error("frontmatter fields lost");
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  check("glob: canonical preferred, vendor excluded", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-bmad-glob-"));
    const mk = (p) => {
      fs.mkdirSync(path.dirname(path.join(tmp, p)), { recursive: true });
      fs.writeFileSync(path.join(tmp, p), `content ${p}`);
    };
    mk("vendor/BMAD-METHOD/docs/project-context.md");
    mk("design-docs/bmad-output/project-context.md");
    mk("other/project-context.md");
    const matches = expandGlob("**/project-context.md", tmp);
    if (matches.some((m) => m.startsWith("vendor/"))) throw new Error("vendor not excluded");
    const resolved = resolvePersistentFacts(tmp, ["file:{project-root}/**/project-context.md"], {
      outputFolder: path.join(tmp, "design-docs", "bmad-output"),
    });
    if (resolved.facts[0].source !== "design-docs/bmad-output/project-context.md") {
      throw new Error(`canonical not first: ${resolved.facts[0].source}`);
    }
    if (!resolved.facts.some((f) => f.source === "other/project-context.md")) {
      throw new Error("other match missing");
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const failed = checks.filter((c) => !c.ok);
  return { ok: failed.length === 0, checks, failed: failed.length };
}
