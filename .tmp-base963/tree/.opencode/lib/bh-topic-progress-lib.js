/**
 * 题进度账本 topic-progress.md（底座桥接，非 Pack 真源）
 * - 无 needs_human
 * - 写钩子白名单：题目录 / Pack output 文档；拒绝 control、业务仓、其它题目录
 */

import fs from "node:fs";
import path from "node:path";
import { resolveProjectMapPath } from "./bh-pack-mount-lib.js";

/** @returns {Array<{id:string,path:string}>} */
function listProjectMapSystems(blendHeartRoot) {
  const { abs, exists } = resolveProjectMapPath(blendHeartRoot);
  if (!exists) return [];
  /** @type {Array<{id:string,path:string}>} */
  const rows = [];
  try {
    for (const raw of fs.readFileSync(abs, "utf8").split(/\r?\n/)) {
      const m = raw.match(/^\|\s*([a-z][a-z0-9-]*)\s*\|\s*([^|]*)\|/);
      if (!m) continue;
      if (m[1] === "系统" || m[1] === "系统ID") continue;
      rows.push({ id: m[1], path: String(m[2] || "").trim() || "-" });
    }
  } catch {
    return [];
  }
  return rows;
}

export const TOPIC_PROGRESS_FILE = "topic-progress.md";
export const SEED_SUMMARY = "已开题，待推进";
export const SEED_NEXT = "续跑先读本题目录与本账本";

const DOC_EXTS = new Set([
  ".md",
  ".markdown",
  ".yaml",
  ".yml",
  ".json",
  ".txt",
]);

const DENY_SEGMENTS = [
  "node_modules",
  ".git",
  ".opencode",
  "control",
  "batch/runs",
];

/**
 * @param {string} blendHeartRoot
 * @param {string} absOrRel
 * @returns {string} posix rel from blend-heart root when possible
 */
export function toBlendRel(blendHeartRoot, absOrRel) {
  const root = path.resolve(blendHeartRoot);
  let abs;
  if (path.isAbsolute(absOrRel)) {
    abs = path.resolve(absOrRel);
  } else {
    const fromRoot = path.resolve(root, absOrRel);
    const fromParent = path.resolve(root, "..", absOrRel);
    // 常见误写 design-docs/...（相对仓库根）；Pack output 在 blend-heart 旁
    if (
      !fs.existsSync(fromRoot) &&
      fs.existsSync(fromParent) &&
      !String(absOrRel).replace(/\\/g, "/").startsWith("../")
    ) {
      abs = fromParent;
    } else {
      abs = fromRoot;
    }
  }
  const rel = path.relative(root, abs);
  // 根之外（如 Pack output 在 ../design-docs）：改用绝对路径。
  // 否则执行 Agent 以 blend-heart 为会话根读 `..` 相对路径会越界被文件工具拒绝。
  // 根内 / 简单文件名：保持相对（如 "spec.md" 这种题目内相对名）。
  if (!rel || path.isAbsolute(rel) || rel === ".." || rel.startsWith(`..${path.sep}`)) {
    return abs.replace(/\\/g, "/");
  }
  return rel.replace(/\\/g, "/");
}

/**
 * @param {string} text
 * @returns {{ updated: string, summary: string, next: string, native_hint: string[] }}
 */
export function parseTopicProgress(text) {
  const raw = String(text || "").replace(/\r\n/g, "\n");
  const pick = (key) => {
    const m = raw.match(new RegExp(`^-\\s*${key}\\s*:\\s*(.*)$`, "m"));
    return m ? String(m[1] || "").trim() : "";
  };
  /** @type {string[]} */
  const hints = [];
  const lines = raw.split("\n");
  let nh = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^-\s*native_hint:\s*/.test(lines[i])) {
      nh = i;
      break;
    }
  }
  if (nh >= 0) {
    const inline = lines[nh].replace(/^-\s*native_hint:\s*/, "").trim();
    if (inline) hints.push(inline);
    for (let i = nh + 1; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s+-\s+\S/.test(line)) {
        hints.push(line.replace(/^\s+-\s+/, "").trim());
        continue;
      }
      if (/^-\s+\w/.test(line) || /^#/.test(line)) break;
      if (line.trim() === "") continue;
      break;
    }
  }
  return {
    updated: pick("updated"),
    summary: pick("summary"),
    next: pick("next"),
    native_hint: hints.filter(Boolean),
  };
}

function formatUpdated(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * @param {string} topicDir
 * @param {{ summary?: string, next?: string, native_hint?: string[], mergeHints?: boolean, blendHeartRoot?: string }} opts
 */
export function writeTopicProgress(topicDir, opts = {}) {
  const dir = path.resolve(topicDir);
  const contract = path.join(dir, "task-topic.md");
  if (!fs.existsSync(contract)) {
    throw new Error(`no task-topic.md under ${dir}`);
  }
  const file = path.join(dir, TOPIC_PROGRESS_FILE);
  let prev = {
    updated: "",
    summary: SEED_SUMMARY,
    next: SEED_NEXT,
    native_hint: /** @type {string[]} */ ([]),
  };
  if (fs.existsSync(file)) {
    try {
      prev = { ...prev, ...parseTopicProgress(fs.readFileSync(file, "utf8")) };
    } catch {
      // keep defaults
    }
  }

  const summary =
    opts.summary != null && String(opts.summary).trim()
      ? String(opts.summary).trim()
      : prev.summary || SEED_SUMMARY;
  const next =
    opts.next != null && String(opts.next).trim()
      ? String(opts.next).trim()
      : prev.next || SEED_NEXT;

  /** @type {string[]} */
  let hints = Array.isArray(opts.native_hint)
    ? opts.native_hint.map(String).filter(Boolean)
    : [...prev.native_hint];
  if (opts.blendHeartRoot) {
    hints = hints.map((h) => toBlendRel(opts.blendHeartRoot, h));
  }
  if (opts.mergeHints && Array.isArray(opts.native_hint)) {
    const merged = [
      ...hints,
      ...prev.native_hint.map((h) =>
        opts.blendHeartRoot ? toBlendRel(opts.blendHeartRoot, h) : String(h),
      ),
    ];
    const seen = new Set();
    hints = merged.filter(Boolean).filter((h) => {
      const k = String(h).replace(/\\/g, "/").toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  } else if (opts.blendHeartRoot) {
    // still dedupe after normalize
    const seen = new Set();
    hints = hints.filter(Boolean).filter((h) => {
      const k = String(h).replace(/\\/g, "/").toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  // cap
  hints = hints.slice(0, 24);

  const lines = [
    "# topic-progress（底座桥接 · 非 Pack 真源）",
    "",
    `- updated: ${formatUpdated()}`,
    `- summary: ${summary}`,
    `- next: ${next}`,
  ];
  if (hints.length) {
    lines.push("- native_hint:");
    for (const h of hints) lines.push(`  - ${h}`);
  }
  lines.push("");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, lines.join("\n"), "utf8");
  return file;
}

/**
 * @param {string} topicDir
 * @param {{ blendHeartRoot?: string }} [opts]
 */
export function ensureTopicProgressSeed(topicDir, opts = {}) {
  const file = path.join(path.resolve(topicDir), TOPIC_PROGRESS_FILE);
  if (fs.existsSync(file)) return { created: false, file };
  const out = writeTopicProgress(topicDir, {
    summary: SEED_SUMMARY,
    next: SEED_NEXT,
    native_hint: [],
    blendHeartRoot: opts.blendHeartRoot,
  });
  return { created: true, file: out };
}

/**
 * 其它题目录名（output 下含 task_id 形态或含 task-topic 的目录）
 * @param {string} outputAbs
 * @param {string} currentTopicAbs
 */
function otherTopicDirs(outputAbs, currentTopicAbs) {
  /** @type {string[]} */
  const out = [];
  const cur = path.resolve(currentTopicAbs);
  if (!fs.existsSync(outputAbs)) return out;
  let ents;
  try {
    ents = fs.readdirSync(outputAbs, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of ents) {
    if (!ent.isDirectory()) continue;
    const dir = path.join(outputAbs, ent.name);
    if (path.resolve(dir) === cur) continue;
    if (
      fs.existsSync(path.join(dir, "task-topic.md")) ||
      /t\d{8}-/i.test(ent.name)
    ) {
      out.push(path.resolve(dir));
    }
  }
  return out;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} topicRelOrAbs
 * @param {string|null} packOutputAbs Pack output 根（绝对路径）；无则只认题目录
 * @param {string} filePath
 * @returns {{ ok: boolean, reason: string, rel?: string }}
 */
export function classifyWriteForHint(
  blendHeartRoot,
  topicRelOrAbs,
  packOutputAbs,
  filePath,
) {
  const root = path.resolve(blendHeartRoot);
  const topicAbs = path.isAbsolute(topicRelOrAbs)
    ? path.resolve(topicRelOrAbs)
    : path.resolve(root, topicRelOrAbs);
  const abs = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(root, filePath);
  const base = path.basename(abs);
  if (base === TOPIC_PROGRESS_FILE) {
    return { ok: false, reason: "ledger-self" };
  }

  const posix = `/${abs.replace(/\\/g, "/").toLowerCase()}/`;
  for (const seg of DENY_SEGMENTS) {
    if (posix.includes(`/${seg}/`)) {
      return { ok: false, reason: `deny:${seg}` };
    }
  }
  if (/\/runs\//i.test(posix) || /\\runs\\/i.test(posix)) {
    return { ok: false, reason: "deny:runs" };
  }
  if (/\.(lock|log|tmp|temp)$/i.test(base)) {
    return { ok: false, reason: "deny:temp" };
  }

  for (const row of listProjectMapSystems(root)) {
    if (!row.path || row.path === "-") continue;
    const sysAbs = path.isAbsolute(row.path)
      ? path.resolve(row.path)
      : path.resolve(root, row.path);
    const relToSys = path.relative(sysAbs, abs);
    if (relToSys && !relToSys.startsWith("..") && !path.isAbsolute(relToSys)) {
      return { ok: false, reason: "business-code" };
    }
    if (path.resolve(abs) === sysAbs) {
      return { ok: false, reason: "business-code" };
    }
  }

  const underTopic = (() => {
    const rel = path.relative(topicAbs, abs);
    return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
  })();
  if (underTopic) {
    return { ok: true, reason: "topic-dir", rel: toBlendRel(root, abs) };
  }

  if (!packOutputAbs) return { ok: false, reason: "no-pack-output" };
  const outAbs = path.resolve(packOutputAbs);
  const relOut = path.relative(outAbs, abs);
  if (!relOut || relOut.startsWith("..") || path.isAbsolute(relOut)) {
    return { ok: false, reason: "outside-allowlist" };
  }

  for (const other of otherTopicDirs(outAbs, topicAbs)) {
    const r = path.relative(other, abs);
    if (r && !r.startsWith("..") && !path.isAbsolute(r)) {
      return { ok: false, reason: "other-topic" };
    }
  }

  const ext = path.extname(abs).toLowerCase();
  if (!DOC_EXTS.has(ext)) {
    return { ok: false, reason: "non-doc-ext" };
  }
  return { ok: true, reason: "pack-output-doc", rel: toBlendRel(root, abs) };
}

/**
 * @param {string} topicDir
 * @param {string[]} newHints
 * @param {{ blendHeartRoot?: string, touchUpdatedOnly?: boolean }} [opts]
 */
export function mergeHintsIntoProgress(topicDir, newHints, opts = {}) {
  const file = path.join(path.resolve(topicDir), TOPIC_PROGRESS_FILE);
  if (!fs.existsSync(file) && opts.blendHeartRoot) {
    ensureTopicProgressSeed(topicDir, { blendHeartRoot: opts.blendHeartRoot });
  }
  if (!fs.existsSync(file)) return null;
  const prev = parseTopicProgress(fs.readFileSync(file, "utf8"));
  if (opts.touchUpdatedOnly && (!newHints || !newHints.length)) {
    return writeTopicProgress(topicDir, {
      summary: prev.summary,
      next: prev.next,
      native_hint: prev.native_hint,
      blendHeartRoot: opts.blendHeartRoot,
    });
  }
  return writeTopicProgress(topicDir, {
    summary: prev.summary,
    next: prev.next,
    native_hint: newHints || [],
    mergeHints: true,
    blendHeartRoot: opts.blendHeartRoot,
  });
}
