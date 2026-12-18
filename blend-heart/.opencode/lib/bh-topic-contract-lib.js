/**
 * Topic 契约 SSOT：task-topic.md 的 init / check / 列表（续跑开题用）。
 * 契约文件名：task-topic.md
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  loadPackConfig,
  parsePackYaml,
  resolveProjectMapPath,
} from "./bh-pack-mount-lib.js";
import { runPackArtifactSeed } from "./bh-artifact-seed-lib.js";
import { ensureTopicProgressSeed } from "./bh-topic-progress-lib.js";

export const CONTRACT_FILE = "task-topic.md";
export const CONTRACT_VERSION = 1;

const TOPIC_BAD = /[\/\\:*?"<>|]/;
const FORBIDDEN_META_KEYS = new Set(["workflow", "mode", "intensity", "sensitivity"]);

/**
 * @param {string} text
 * @returns {{ meta: Record<string, any>, body: string } | null}
 */
export function parseFrontmatterFile(text) {
  const m = String(text || "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  try {
    const meta = parsePackYaml(m[1]);
    if (!meta || typeof meta !== "object") return null;
    return { meta, body: m[2] || "" };
  } catch {
    return null;
  }
}

/**
 * @param {Record<string, any>} meta
 * @param {string} [body]
 */
export function formatTaskTopicMarkdown(meta, body = "") {
  const lines = ["---"];
  const order = ["task_id", "pack_id", "topic", "system_ids", "contract_version", "locked"];
  const seen = new Set();
  for (const key of order) {
    if (!(key in meta)) continue;
    seen.add(key);
    writeYamlKey(lines, key, meta[key]);
  }
  for (const [key, val] of Object.entries(meta)) {
    if (seen.has(key)) continue;
    writeYamlKey(lines, key, val);
  }
  lines.push("---", "");
  const title = String(meta.topic || "topic").trim();
  const rest = String(body || "").replace(/^\s*#\s+[^\n]*\n?/, "").trim();
  lines.push(`# ${title}`, "");
  if (rest) lines.push(rest, "");
  return lines.join("\n");
}

function writeYamlKey(lines, key, val) {
  if (Array.isArray(val)) {
    lines.push(`${key}:`);
    if (!val.length) lines.push("  []");
    else for (const item of val) lines.push(`  - ${yamlScalar(item)}`);
    return;
  }
  if (typeof val === "boolean") {
    lines.push(`${key}: ${val ? "true" : "false"}`);
    return;
  }
  if (val == null) {
    lines.push(`${key}: null`);
    return;
  }
  lines.push(`${key}: ${yamlScalar(val)}`);
}

function yamlScalar(v) {
  const s = String(v);
  if (/[:#\n\[\]{}]/.test(s) || s !== s.trim()) {
    return JSON.stringify(s);
  }
  return s;
}

/**
 * @param {string} blendHeartRoot
 * @returns {Record<string, { packId: string, outputRel: string, outputAbs: string }>}
 */
/** @type {Map<string, { config: ReturnType<typeof loadPackConfig>, map: Record<string, { packId: string, outputRel: string, outputAbs: string }> }>} */
const packOutputsCache = new Map();

export function loadPackOutputs(blendHeartRoot) {
  const config = loadPackConfig(blendHeartRoot);
  const hit = packOutputsCache.get(blendHeartRoot);
  if (hit && hit.config === config) return hit.map;
  const { packs } = config;
  /** @type {Record<string, { packId: string, outputRel: string, outputAbs: string }>} */
  const map = {};
  for (const [packId, def] of Object.entries(packs || {})) {
    if (!def || typeof def !== "object") continue;
    const outputRel = def.output != null ? String(def.output).replace(/\\/g, "/") : "";
    if (!outputRel) continue;
    map[packId] = {
      packId,
      outputRel,
      outputAbs: path.resolve(blendHeartRoot, outputRel),
    };
  }
  packOutputsCache.set(blendHeartRoot, { config, map });
  return map;
}

/** @type {Map<string, { mtimeMs: number, size: number, ids: Set<string> }>} */
const projectMapSystemIdsCache = new Map();

/** @param {string} blendHeartRoot */
export function loadProjectMapSystemIds(blendHeartRoot) {
  const { abs: p, exists } = resolveProjectMapPath(blendHeartRoot);
  if (!exists) return new Set();
  let stat;
  try {
    stat = fs.statSync(p);
  } catch {
    return new Set();
  }
  const hit = projectMapSystemIdsCache.get(p);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) {
    return new Set(hit.ids);
  }
  const text = fs.readFileSync(p, "utf8");
  const ids = new Set();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\|\s*([a-z][a-z0-9-]*)\s*\|/);
    if (!m) continue;
    if (m[1] === "系统ID" || m[1] === "系统") continue;
    ids.add(m[1]);
  }
  projectMapSystemIdsCache.set(p, { mtimeMs: stat.mtimeMs, size: stat.size, ids });
  return new Set(ids);
}

export function validateTopicName(topic) {
  const t = String(topic || "").trim();
  if (!t) return "topic 为空";
  if (TOPIC_BAD.test(t)) return `topic 含非法字符: ${t}`;
  if (t === "." || t === "..") return "topic 非法";
  return null;
}

/**
 * 题名 → 可作目录片段（保留中文；去非法字符；限长）。
 * @param {string} topic
 */
export function slugifyTopicForDir(topic) {
  let s = String(topic || "")
    .trim()
    .replace(TOPIC_BAD, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!s || s === "." || s === "..") s = "topic";
  const chars = [...s];
  if (chars.length > 48) {
    s = chars.slice(0, 48).join("").replace(/-+$/g, "");
  }
  return s || "topic";
}

/**
 * 一题一目录：目录名 = task_id =「题名片段-tYYYYMMDD-xxxx」（含题名，便于人找）。
 * @param {string} [topic] 缺省时退回旧式 t-YYYYMMDD-xxxx
 */
export function newTaskId(topic) {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const rand = crypto.randomBytes(2).toString("hex");
  const tail = `t${y}${m}${day}-${rand}`;
  const name = String(topic || "").trim();
  if (!name) return `t-${y}${m}${day}-${rand}`;
  return `${slugifyTopicForDir(name)}-${tail}`;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} absTopicDir
 */
export function inferPackIdFromPath(blendHeartRoot, absTopicDir, outputsArg) {
  const outputs = outputsArg || loadPackOutputs(blendHeartRoot);
  const norm = path.resolve(absTopicDir);
  for (const [packId, info] of Object.entries(outputs)) {
    const parent = path.resolve(info.outputAbs);
    if (path.dirname(norm) === parent || norm.startsWith(parent + path.sep)) {
      if (path.dirname(norm) === parent) return packId;
    }
  }
  for (const [packId, info] of Object.entries(outputs)) {
    const parent = path.resolve(info.outputAbs);
    if (norm.startsWith(parent + path.sep)) {
      const rel = path.relative(parent, norm);
      if (!rel.includes("..") && rel.split(path.sep).length === 1) return packId;
    }
  }
  return null;
}

/** @deprecated use inferPackIdFromPath */
export const inferWorkflowFromPath = inferPackIdFromPath;

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {string} dirName 目录名（新式 = task_id；旧式可能 = topic）
 */
export function resolveTopicDir(blendHeartRoot, packId, dirName) {
  const outputs = loadPackOutputs(blendHeartRoot);
  const info = outputs[packId];
  if (!info) return null;
  return path.join(info.outputAbs, dirName);
}

/**
 * 按题名 / task_id / 目录名查找题目录（新式目录=task_id；旧式目录=topic）。
 * @param {string} blendHeartRoot
 * @param {string} topicOrId
 * @param {string} [packId]
 * @returns {{ dir: string, pack_id: string } | null}
 */
export function findTopicDirectory(blendHeartRoot, topicOrId, packId = "") {
  const key = String(topicOrId || "").trim();
  if (!key) return null;
  const outputs = loadPackOutputs(blendHeartRoot);
  const packIds = packId
    ? [packId]
    : Object.keys(outputs);

  for (const pid of packIds) {
    const info = outputs[pid];
    if (!info) continue;
    const candidate = path.join(info.outputAbs, key);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      return { dir: candidate, pack_id: pid };
    }
  }

  /** @type {{ dir: string, pack_id: string, mtime_ms: number }[]} */
  const hits = [];
  for (const pid of packIds) {
    const info = outputs[pid];
    if (!info || !fs.existsSync(info.outputAbs)) continue;
    let entries;
    try {
      entries = fs.readdirSync(info.outputAbs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
      if (
        ["planning-artifacts", "implementation-artifacts", "specs", "plans"].includes(
          ent.name,
        )
      ) {
        continue;
      }
      const dir = path.join(info.outputAbs, ent.name);
      const contractPath = path.join(dir, CONTRACT_FILE);
      const legacyPath = path.join(dir, "index.md");
      let meta = null;
      if (fs.existsSync(contractPath)) {
        const parsed = parseFrontmatterFile(fs.readFileSync(contractPath, "utf8"));
        meta = parsed?.meta || null;
      } else if (fs.existsSync(legacyPath)) {
        const parsed = parseFrontmatterFile(fs.readFileSync(legacyPath, "utf8"));
        meta = parsed?.meta || null;
      }
      let mtime_ms = 0;
      try {
        mtime_ms = fs.statSync(dir).mtimeMs;
      } catch {
        /* ignore */
      }
      const legacyKey = `legacy-${pid}-${ent.name}`;
      const metaHit =
        meta != null &&
        (String(meta.topic || "") === key || String(meta.task_id || "") === key);
      if (metaHit || ent.name === key || legacyKey === key) {
        hits.push({ dir, pack_id: pid, mtime_ms });
      }
    }
  }
  hits.sort((a, b) => b.mtime_ms - a.mtime_ms);
  return hits[0] ? { dir: hits[0].dir, pack_id: hits[0].pack_id } : null;
}

/**
 * @param {string} blendHeartRoot
 * @param {{ includeChat?: boolean, limit?: number }} [opts]
 */
/**
 * 删除单个研发任务目录。
 * @param {string} blendHeartRoot
 * @param {string} topicOrId
 * @param {string} [packId]
 */
export function deleteTopic(blendHeartRoot, topicOrId, packId = "") {
  const found = findTopicDirectory(blendHeartRoot, topicOrId, packId);
  if (!found) return { ok: false, code: "not_found" };
  const outputs = loadPackOutputs(blendHeartRoot);
  const base = path.resolve(outputs[found.pack_id]?.outputAbs || "");
  const dir = path.resolve(found.dir);
  const contract = path.join(dir, CONTRACT_FILE);
  if (fs.existsSync(contract) && workflowOwner(parseFrontmatterFile(fs.readFileSync(contract, "utf8"))?.meta)) {
    return { ok: false, code: "workflow_owned" };
  }
  if (!base || !dir.startsWith(base + path.sep)) {
    return { ok: false, code: "out_of_scope" };
  }
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    return { ok: true, dir, pack_id: found.pack_id };
  } catch (err) {
    return { ok: false, code: "delete_failed", error: String(err?.message || err) };
  }
}

/**
 * 批量删除研发任务。
 * @param {string} blendHeartRoot
 * @param {string[]} topicOrIds
 */
export function deleteTopics(blendHeartRoot, topicOrIds) {
  const ids = (Array.isArray(topicOrIds) ? topicOrIds : [topicOrIds])
    .map((x) => String(x || "").trim())
    .filter(Boolean);
  const results = ids.map((id) => deleteTopic(blendHeartRoot, id));
  return {
    ok: results.every((r) => r.ok),
    removed: results.filter((r) => r.ok).length,
    results,
  };
}
// Persist ownership on the topic. Titles and the rolling run index cannot
// identify a flow after a rename, restart or run history cleanup.
export function workflowOwner(meta) {
  const missionId = meta?.workflow_id;
  const nodeId = meta?.workflow_node;
  if (typeof missionId === "string" && /^wf-[a-f0-9]{32}$/.test(missionId) &&
      typeof nodeId === "string" && /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(nodeId) &&
      !Object.hasOwn(Object.prototype, nodeId) && nodeId !== "prototype") {
    return { missionId, nodeId };
  }
  return null;
}

export function listTopicsNewestFirst(blendHeartRoot, opts = {}) {
  const includeChat = opts.includeChat !== false;
  const limit = opts.limit ?? 20;
  const outputs = loadPackOutputs(blendHeartRoot);
  // 一次请求内 packs / system_ids 不变化：预加载后逐题复用，避免每题重复读盘。
  const ctx = {
    outputs,
    packs: loadPackConfig(blendHeartRoot).packs,
    mapIds: loadProjectMapSystemIds(blendHeartRoot),
  };
  /** @type {any[]} */
  const items = [];

  for (const [packId, info] of Object.entries(outputs)) {
    if (!includeChat && packId === "chat") continue;
    if (!fs.existsSync(info.outputAbs)) continue;
    let entries;
    try {
      entries = fs.readdirSync(info.outputAbs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith(".")) continue;
      if (["planning-artifacts", "implementation-artifacts", "specs", "plans"].includes(ent.name)) {
        continue;
      }
      const dir = path.join(info.outputAbs, ent.name);
      const contractPath = path.join(dir, CONTRACT_FILE);
      const legacyPath = path.join(dir, "index.md");
      let meta = null;
      let parsedContract = null;
      let contractFile = null;
      let mtime_ms = 0;
      try {
        const st = fs.statSync(dir);
        mtime_ms = st.mtimeMs;
      } catch {
        continue;
      }
      if (fs.existsSync(contractPath)) {
        contractFile = contractPath;
        parsedContract = parseFrontmatterFile(fs.readFileSync(contractPath, "utf8"));
        meta = parsedContract?.meta || null;
        try {
          mtime_ms = Math.max(mtime_ms, fs.statSync(contractPath).mtimeMs);
        } catch {
          /* ignore */
        }
      } else if (fs.existsSync(legacyPath)) {
        contractFile = legacyPath;
        parsedContract = parseFrontmatterFile(fs.readFileSync(legacyPath, "utf8"));
        meta = parsedContract?.meta || null;
        try {
          mtime_ms = Math.max(mtime_ms, fs.statSync(legacyPath).mtimeMs);
        } catch {
          /* ignore */
        }
      } else {
        meta = { topic: ent.name, pack_id: packId, task_id: "" };
      }

      const topic = String(meta?.topic || ent.name);
      const pack_id = String(meta?.pack_id || packId);
      const task_id = String(meta?.task_id || "").trim() || `legacy-${packId}-${ent.name}`;
      const rel = path.relative(blendHeartRoot, dir).replace(/\\/g, "/");
      const check = checkTopic(blendHeartRoot, {
        topic: ent.name,
        pack_id: packId,
        expectActive: false,
        audit: false,
        allowMissingContract: false,
        soft: true,
        _ctx: ctx,
        _dir: dir,
        _parsed: parsedContract,
        _contractPath: contractFile,
      });
      // 「未开题」只应指契约文件缺失；其余校验失败由 contract_errors 承载，
      // 供 UI 区分展示，避免“契约存在但校验失败”被误报成“缺少 task-topic.md”。
      const contractMissing = contractFile == null;
      const progress = readTopicProgress(dir);
      const system_ids = Array.isArray(meta?.system_ids)
        ? meta.system_ids.map(String).filter(Boolean)
        : [];
      items.push({
        continue_id: "",
        ...(workflowOwner(meta) ? { workflow: workflowOwner(meta) } : {}),
        task_id,
        topic,
        pack_id,
        system_ids,
        dir,
        rel,
        mtime_ms,
        mtime_iso: new Date(mtime_ms).toISOString(),
        contract_ok: check.ok,
        contract_missing: contractMissing,
        contract_errors: Array.isArray(check.errors) ? check.errors : [],
        stage: progress.stage,
        open_todos: progress.open_todos,
        total_todos: progress.total_todos,
        progress_label: progress.progress_label,
      });
    }
  }

  items.sort((a, b) => b.mtime_ms - a.mtime_ms);
  const sliced = items.slice(0, limit);
  sliced.forEach((it, i) => {
    it.continue_id = `c${i + 1}`;
  });
  return sliced;
}

/**
 * @param {string} blendHeartRoot
 * @param {{
 *   topic: string,
 *   pack_id?: string,
 *   expectActive?: boolean,
 *   audit?: boolean,
 *   allowMissingContract?: boolean,
 *   soft?: boolean,
 *   skipChat?: boolean,
 * }} opts
 */
export function checkTopic(blendHeartRoot, opts) {
  /** @type {{ code: string, message: string }[]} */
  const errors = [];
  const topicName = String(opts.topic || "").trim();
  const nameErr = validateTopicName(topicName);
  if (nameErr) {
    return { ok: false, errors: [{ code: "T00", message: nameErr }], meta: null, dir: null };
  }

  const ctx = opts._ctx || null;
  let pack_id = opts.pack_id ? String(opts.pack_id) : "";
  let dir = opts._dir ? String(opts._dir) : null;
  if (!dir) {
    const found = findTopicDirectory(blendHeartRoot, topicName, pack_id);
    dir = found?.dir || null;
    if (found?.pack_id) pack_id = found.pack_id;
  }

  if (!dir || !fs.existsSync(dir)) {
    errors.push({ code: "T01", message: `topic 目录不存在: ${pack_id || "?"}/${topicName}` });
    return { ok: false, errors, meta: null, dir };
  }

  const inferred = inferPackIdFromPath(blendHeartRoot, dir, ctx?.outputs);
  if (inferred && pack_id && inferred !== pack_id) {
    errors.push({
      code: "T05",
      message: `路径所在 Pack=${inferred}，与声明 pack_id=${pack_id} 不一致`,
    });
  }
  if (!pack_id && inferred) pack_id = inferred;

  const contractPath = path.join(dir, CONTRACT_FILE);
  const legacyPath = path.join(dir, "index.md");
  let filePath = opts._contractPath || null;
  let parsed = opts._parsed || null;
  if (!parsed) {
    if (fs.existsSync(contractPath)) filePath = contractPath;
    else if (fs.existsSync(legacyPath)) {
      if (!opts.soft) {
        errors.push({
          code: "T02",
          message: `仍使用 legacy index.md，请改名为 ${CONTRACT_FILE}`,
        });
      }
      filePath = legacyPath;
    }

    if (!filePath) {
      if (opts.allowMissingContract) {
        return { ok: true, errors: [], meta: null, dir, missing_contract: true };
      }
      errors.push({ code: "T02", message: `缺少 ${CONTRACT_FILE}` });
      return { ok: false, errors, meta: null, dir };
    }

    parsed = parseFrontmatterFile(fs.readFileSync(filePath, "utf8"));
  }
  if (!parsed) {
    errors.push({ code: "T02", message: `${path.basename(filePath || contractPath)} frontmatter 无法解析` });
    return { ok: false, errors, meta: null, dir };
  }
  const meta = parsed.meta;
  const basename = path.basename(dir);
  const tid = String(meta.task_id || "").trim();
  const topicField = String(meta.topic || "").trim();
  // 新式：目录名 = task_id（含题名）；旧式：目录名 = topic
  const dirOk =
    (tid && basename === tid) || (topicField && basename === topicField);
  if (!dirOk) {
    errors.push({
      code: "T03",
      message: `目录名="${basename}" 应等于 task_id="${tid}"（或旧式等于 topic="${topicField}"）`,
    });
  }

  for (const key of FORBIDDEN_META_KEYS) {
    if (key in meta) {
      errors.push({ code: "T04", message: `禁止字段 ${key}（硬切）` });
    }
  }

  const packs = ctx?.packs || loadPackConfig(blendHeartRoot).packs;
  const pid = String(meta.pack_id || "");
  if (!pid) {
    errors.push({ code: "T04", message: "缺少 pack_id" });
  } else if (!packs[pid]) {
    errors.push({ code: "T04", message: `未知 pack_id: ${pid}` });
  } else if (inferred && pid !== inferred) {
    errors.push({
      code: "T05",
      message: `frontmatter.pack_id=${pid} 与路径 Pack=${inferred} 不一致`,
    });
  }

  const mapIds = ctx?.mapIds || loadProjectMapSystemIds(blendHeartRoot);
  const sys = Array.isArray(meta.system_ids) ? meta.system_ids.map(String) : [];
  if (sys.length) {
    for (const id of sys) {
      if (mapIds.size && !mapIds.has(id)) {
        errors.push({ code: "T08", message: `system_id 未在 project_map: ${id}` });
      }
    }
  }

  if (opts.audit) {
    try {
      fs.readdirSync(dir);
    } catch {
      /* ignore */
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    meta,
    dir,
    contractPath: filePath,
    pack_id: pid || inferred,
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {{
 *   pack_id: string,
 *   topic: string,
 *   system_ids?: string[],
 *   force?: boolean,
 *   summary?: string,
 *   workflow?: { missionId: string, nodeId: string },
 * }} opts
 */
export function initTopic(blendHeartRoot, opts) {
  const pack_id = String(opts.pack_id || "").trim();
  const topic = String(opts.topic || "").trim();
  const nameErr = validateTopicName(topic);
  if (nameErr) throw new Error(nameErr);

  const { packs } = loadPackConfig(blendHeartRoot);
  if (!packs[pack_id]) throw new Error(`未知 pack_id: ${pack_id}`);

  // 目录名 = task_id（含题名片段）；frontmatter.topic 仍为人读题名
  const task_id = newTaskId(topic);
  const dir = resolveTopicDir(blendHeartRoot, pack_id, task_id);
  if (!dir) throw new Error(`无法解析产物根: ${pack_id}`);

  const contractPath = path.join(dir, CONTRACT_FILE);
  if (fs.existsSync(contractPath) && !opts.force) {
    throw new Error(`已存在 ${contractPath}（需要覆盖请 --force）`);
  }

  fs.mkdirSync(dir, { recursive: true });

  const system_ids = Array.isArray(opts.system_ids)
    ? opts.system_ids.map(String).filter(Boolean)
    : [];

  /** @type {Record<string, any>} */
  const meta = {
    task_id,
    pack_id,
    topic,
    contract_version: CONTRACT_VERSION,
    locked: true,
  };
  if (system_ids.length) meta.system_ids = system_ids;
  if (opts.workflow) {
    meta.workflow_id = opts.workflow.missionId;
    meta.workflow_node = opts.workflow.nodeId;
  }

  const body = opts.summary ? String(opts.summary).trim() : "";
  fs.writeFileSync(contractPath, formatTaskTopicMarkdown(meta, body), "utf8");

  const { seeded, warnings } = runPackArtifactSeed(blendHeartRoot, pack_id, dir, meta, {
    system_ids,
  });

  let progressSeeded = false;
  try {
    const seed = ensureTopicProgressSeed(dir, { blendHeartRoot });
    progressSeeded = Boolean(seed.created);
  } catch {
    // 账本失败不阻断建题
  }

  return {
    dir,
    contractPath,
    rel: path.relative(blendHeartRoot, dir).replace(/\\/g, "/"),
    task_id,
    meta,
    seeded,
    warnings,
    progressSeeded,
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {{ write?: boolean }} [opts]
 */
export function migrateLegacyTopics(blendHeartRoot, opts = {}) {
  const write = opts.write === true;
  const outputs = loadPackOutputs(blendHeartRoot);
  /** @type {any[]} */
  const actions = [];

  for (const [packId, info] of Object.entries(outputs)) {
    if (!fs.existsSync(info.outputAbs)) continue;
    let entries;
    try {
      entries = fs.readdirSync(info.outputAbs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (["planning-artifacts", "implementation-artifacts", "specs", "plans"].includes(ent.name)) {
        continue;
      }
      const dir = path.join(info.outputAbs, ent.name);
      const dest = path.join(dir, CONTRACT_FILE);
      const legacy = path.join(dir, "index.md");
      if (fs.existsSync(dest)) {
        const parsed = parseFrontmatterFile(fs.readFileSync(dest, "utf8"));
        if (parsed?.meta && (parsed.meta.contract_version == null || !parsed.meta.task_id)) {
          actions.push({ kind: "enrich", dir, packId });
          if (write) {
            /** @type {Record<string, any>} */
            const meta = {
              task_id: parsed.meta.task_id || newTaskId(),
              pack_id: parsed.meta.pack_id || packId,
              topic: parsed.meta.topic || ent.name,
              contract_version: CONTRACT_VERSION,
              locked: parsed.meta.locked != null ? parsed.meta.locked : true,
            };
            if (Array.isArray(parsed.meta.system_ids) && parsed.meta.system_ids.length) {
              meta.system_ids = parsed.meta.system_ids.map(String);
            }
            fs.writeFileSync(dest, formatTaskTopicMarkdown(meta, parsed.body), "utf8");
          }
        }
        continue;
      }
      if (fs.existsSync(legacy)) {
        actions.push({ kind: "rename", from: legacy, to: dest, packId });
        if (write) {
          const parsed = parseFrontmatterFile(fs.readFileSync(legacy, "utf8"));
          /** @type {Record<string, any>} */
          const meta = {
            task_id: parsed?.meta?.task_id || newTaskId(),
            pack_id: parsed?.meta?.pack_id || packId,
            topic: parsed?.meta?.topic || ent.name,
            contract_version: CONTRACT_VERSION,
            locked: true,
          };
          if (Array.isArray(parsed?.meta?.system_ids) && parsed.meta.system_ids.length) {
            meta.system_ids = parsed.meta.system_ids.map(String);
          }
          fs.writeFileSync(dest, formatTaskTopicMarkdown(meta, parsed?.body || ""), "utf8");
          fs.unlinkSync(legacy);
        }
        continue;
      }
      const files = fs.readdirSync(dir).filter((n) => n !== "README.md");
      if (!files.length) continue;
      actions.push({ kind: "create", dir, packId, topic: ent.name });
      if (write) {
        initTopic(blendHeartRoot, {
          pack_id: packId,
          topic: ent.name,
          force: true,
          summary: "（migrate 自动补契约，请核对 system_ids）",
        });
      }
    }
  }

  return { write, actions };
}

/**
 * @param {string} text
 */
export function isContinueMenuChoice(text) {
  const raw = String(text || "").trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();
  return (
    lower === "c" ||
    lower === "c1" ||
    lower === "继续" ||
    lower === "续跑" ||
    raw === "继续已有任务" ||
    raw.startsWith("继续已有任务") ||
    lower === "continue"
  );
}

/**
 * @param {string} blendHeartRoot
 * @param {string} dir
 */
function topicItemFromDir(blendHeartRoot, dir) {
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return null;
  const pack_id = inferPackIdFromPath(blendHeartRoot, abs);
  if (!pack_id) return null;
  const topic = path.basename(abs);
  const contractPath = path.join(abs, CONTRACT_FILE);
  let task_id = `legacy-${pack_id}-${topic}`;
  let topicName = topic;
  /** @type {string[]} */
  let system_ids = [];
  if (fs.existsSync(contractPath)) {
    try {
      const parsed = parseFrontmatterFile(fs.readFileSync(contractPath, "utf8"));
      if (parsed?.meta?.task_id) task_id = String(parsed.meta.task_id);
      if (parsed?.meta?.topic) topicName = String(parsed.meta.topic);
      if (Array.isArray(parsed?.meta?.system_ids)) {
        system_ids = parsed.meta.system_ids.map(String);
      }
    } catch {
      /* ignore */
    }
  }
  const progress = readTopicProgress(abs);
  const rel = path.relative(blendHeartRoot, abs).replace(/\\/g, "/");
  return {
    continue_id: "",
    task_id,
    topic: topicName,
    pack_id,
    system_ids,
    dir: abs,
    rel,
    mtime_ms: 0,
    mtime_iso: "",
    contract_ok: fs.existsSync(contractPath),
    stage: progress.stage,
    open_todos: progress.open_todos,
    total_todos: progress.total_todos,
    progress_label: progress.progress_label,
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} text
 */
export function parseContinueChoice(blendHeartRoot, text) {
  const raw = String(text || "")
    .trim()
    .replace(/^["']|["']$/g, "");
  if (!raw) return null;

  const cnMatch = /^c(\d+)$/i.exec(raw);
  if (cnMatch) {
    const list = listTopicsNewestFirst(blendHeartRoot, { limit: 50 });
    const hit = list.find((x) => x.continue_id.toLowerCase() === raw.toLowerCase());
    if (hit) return hit;
  }

  if (isContinueMenuChoice(raw)) return null;

  const list = listTopicsNewestFirst(blendHeartRoot, { limit: 50 });
  const lower = raw.toLowerCase();

  if (raw.includes("/") || raw.includes("\\") || path.isAbsolute(raw)) {
    /** @type {string[]} */
    const tries = [];
    if (path.isAbsolute(raw)) tries.push(raw);
    tries.push(path.resolve(blendHeartRoot, raw));
    tries.push(path.resolve(raw));
    for (const t of tries) {
      let abs = t;
      try {
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          abs = path.dirname(abs);
        }
        if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) continue;
      } catch {
        continue;
      }
      const norm = path.resolve(abs);
      const hit = list.find((x) => path.resolve(x.dir) === norm);
      if (hit) return hit;
      const made = topicItemFromDir(blendHeartRoot, norm);
      if (made) return made;
    }
  }

  const byId = list.find(
    (x) => x.task_id === raw || x.task_id.toLowerCase() === lower,
  );
  if (byId) return byId;
  const byTopic = list.find((x) => x.topic === raw || x.topic.toLowerCase() === lower);
  if (byTopic) return byTopic;
  const byRel = list.find(
    (x) =>
      x.rel === raw.replace(/\\/g, "/") ||
      x.rel.toLowerCase() === lower.replace(/\\/g, "/"),
  );
  if (byRel) return byRel;

  // 按目录名直达（新式 dir=task_id）；默认跳过 chat，与 listTopics 一致
  const outputs = loadPackOutputs(blendHeartRoot);
  for (const [packId, info] of Object.entries(outputs)) {
    if (packId === "chat") continue;
    const candidate = path.join(info.outputAbs, raw);
    if (fs.existsSync(candidate)) {
      const hit = list.find((x) => path.resolve(x.dir) === path.resolve(candidate));
      if (hit) return hit;
      const made = topicItemFromDir(blendHeartRoot, candidate);
      if (made) return made;
      return {
        continue_id: "",
        task_id: `legacy-${packId}-${raw}`,
        topic: raw,
        pack_id: packId,
        dir: candidate,
        rel: path.relative(blendHeartRoot, candidate).replace(/\\/g, "/"),
        mtime_ms: 0,
        mtime_iso: "",
        contract_ok: fs.existsSync(path.join(candidate, CONTRACT_FILE)),
        ...readTopicProgress(candidate),
      };
    }
  }
  return null;
}

/**
 * 宽容解析「任意一格答案」里的续跑目标（弹窗串题 / 手输 / 选项 label 通吃）。
 * - c 序号优先直解（勿被 isContinueMenuChoice 的 c1 截胡）
 * - 菜单键本身（继续 / c / 续跑…）不是目标 → null
 * - 原样 task_id / 题名 / 路径 → parseContinueChoice
 * - 弹窗续跑项 label（续跑 {task_id} · {topic} · …）→ 按 · 切段逐段试
 * @param {string} blendHeartRoot
 * @param {string} cell
 */
export function parseContinueCell(blendHeartRoot, cell) {
  const raw = String(cell || "")
    .trim()
    .replace(/^["']|["']$/g, "");
  if (!raw) return null;

  if (/^c\d+$/i.test(raw)) {
    const bySeq = parseContinueChoice(blendHeartRoot, raw);
    if (bySeq) return bySeq;
  }
  if (isContinueMenuChoice(raw)) return null;

  const direct = parseContinueChoice(blendHeartRoot, raw);
  if (direct) return direct;

  const parts = raw
    .split(/\s*[·•|]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    const p = part.replace(/^续跑\s*[:：]?\s*/, "").trim();
    if (!p || p === raw || isContinueMenuChoice(p)) continue;
    const hit = parseContinueChoice(blendHeartRoot, p);
    if (hit) return hit;
  }
  return null;
}

/**
 * @param {string} blendHeartRoot
 */
export function buildContinueAskMessage(blendHeartRoot) {
  const list = listTopicsNewestFirst(blendHeartRoot, { limit: 5 });
  const lines = [
    "# 继续已有任务",
    "",
    "请发给我 **任务 ID**（`task_id`）或 **题目录路径**。",
    "",
    "示例：",
    "- 任务 ID：`t-20260721-85c5`",
    "- 题名：`real-brand-filter`",
    "- 路径：`../design-docs/superpowers/real-brand-filter`",
    "",
  ];
  if (list.length) {
    lines.push("最近几题（可复制 ID / 题名 / 路径）：");
    for (const it of list) {
      lines.push(
        `- \`${it.topic}\` · \`${it.task_id}\` · \`${it.rel}\` · ${formatTodoProgress(it)}`,
      );
    }
    lines.push("");
  } else {
    lines.push("（列表暂空；若你知道路径，仍可直接粘贴。）", "");
  }
  lines.push("回 `0` / `1` / `2` / `3` 可取消续跑、改新开 Pack。");
  return lines.join("\n");
}

/**
 * @param {string} topicDir
 */
export function readTopicProgress(topicDir) {
  let stage = "?";
  const statusFile = path.join(topicDir, "agent_status.json");
  if (fs.existsSync(statusFile)) {
    try {
      const status = JSON.parse(fs.readFileSync(statusFile, "utf8"));
      if (status?.stage) stage = String(status.stage);
    } catch {
      /* ignore */
    }
  }

  let open_todos = 0;
  let total_todos = 0;
  const planFile = path.join(topicDir, "plan.md");
  if (fs.existsSync(planFile)) {
    try {
      const plan = fs.readFileSync(planFile, "utf8");
      const open = plan.match(/^-\s*\[\s\]/gm);
      const done = plan.match(/^-\s*\[[xX]\]/gm);
      open_todos = open ? open.length : 0;
      total_todos = open_todos + (done ? done.length : 0);
    } catch {
      /* ignore */
    }
  }

  const todoPart =
    total_todos > 0
      ? `待办 ${total_todos - open_todos}/${total_todos}`
      : "无待办";
  const progress_label = `stage=${stage} · ${todoPart}`;
  return { stage, open_todos, total_todos, progress_label };
}

/**
 * 仅显示待办进度（不含 stage；底座无 stage 逻辑）。
 * @param {{
 *   open_todos?: number,
 *   total_todos?: number,
 * }} it
 */
export function formatTodoProgress(it) {
  const total = Number(it?.total_todos ?? 0);
  const open = Number(it?.open_todos ?? 0);
  if (!Number.isFinite(total) || total <= 0) return "无待办";
  return `待办 ${Math.max(0, total - open)}/${total}`;
}

/**
 * @param {{
 *   topic: string,
 *   pack_id: string,
 *   contract_ok?: boolean,
 *   progress_label?: string,
 *   stage?: string,
 *   open_todos?: number,
 *   total_todos?: number,
 *   system_ids?: string[],
 * }} it
 */
export function formatContinueOptionDescription(it) {
  const warn = it.contract_ok === false ? "⚠" : "";
  const pack = it.pack_id || "?";
  const systems = Array.isArray(it.system_ids)
    ? it.system_ids.slice(0, 3).join("+")
    : "";
  const progress = formatTodoProgress(it);
  const parts = [`${warn}${pack}`, it.topic];
  if (systems) parts.push(systems);
  if (progress) parts.push(progress);
  return parts.join(" · ").slice(0, 120);
}

export function buildContinuePromptSection(blendHeartRoot) {
  const list = listTopicsNewestFirst(blendHeartRoot, { limit: 1 });
  if (!list.length) {
    return [
      "## 继续已有任务",
      "",
      "（还没有可续跑的 topic。新开请直接选下面的 Pack。）",
      "",
    ].join("\n");
  }
  const it = list[0];
  return [
    "## 继续已有任务",
    "",
    `最近一题：回 **\`${it.continue_id}\`**（${formatContinueOptionDescription(it)}）。不要让人手输长任务 ID。`,
    "",
  ].join("\n");
}
