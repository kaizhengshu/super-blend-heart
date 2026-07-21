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
  readActivePack,
} from "./bh-pack-mount-lib.js";

export const CONTRACT_FILE = "task-topic.md";
export const CONTRACT_VERSION = 1;

const TOPIC_BAD = /[\/\\:*?"<>|]/;
const MODES = new Set(["new", "modify"]);
const INTENSITIES = new Set(["express", "full"]);
const SENSITIVITIES = new Set(["normal", "gated"]);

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
  const order = [
    "task_id",
    "workflow",
    "topic",
    "system_ids",
    "mode",
    "intensity",
    "sensitivity",
    "contract_version",
    "locked",
  ];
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
export function loadPackOutputs(blendHeartRoot) {
  const { packs } = loadPackConfig(blendHeartRoot);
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
  return map;
}

/** @param {string} blendHeartRoot */
export function loadProjectMapSystemIds(blendHeartRoot) {
  const p = path.join(blendHeartRoot, "config/project_map.md");
  if (!fs.existsSync(p)) return new Set();
  const text = fs.readFileSync(p, "utf8");
  const ids = new Set();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\|\s*([a-z][a-z0-9-]*)\s*\|/);
    if (!m) continue;
    if (m[1] === "系统ID" || m[1] === "系统") continue;
    ids.add(m[1]);
  }
  return ids;
}

export function validateTopicName(topic) {
  const t = String(topic || "").trim();
  if (!t) return "topic 为空";
  if (TOPIC_BAD.test(t)) return `topic 含非法字符: ${t}`;
  if (t === "." || t === "..") return "topic 非法";
  return null;
}

export function newTaskId() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const rand = crypto.randomBytes(2).toString("hex");
  return `t-${y}${m}${day}-${rand}`;
}

/**
 * @param {string} blendHeartRoot
 * @param {string} absTopicDir
 */
export function inferWorkflowFromPath(blendHeartRoot, absTopicDir) {
  const outputs = loadPackOutputs(blendHeartRoot);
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

/**
 * @param {string} blendHeartRoot
 * @param {string} workflow
 * @param {string} topic
 */
export function resolveTopicDir(blendHeartRoot, workflow, topic) {
  const outputs = loadPackOutputs(blendHeartRoot);
  const info = outputs[workflow];
  if (!info) return null;
  return path.join(info.outputAbs, topic);
}

/**
 * @param {string} blendHeartRoot
 * @param {{ includeChat?: boolean, limit?: number }} [opts]
 * @returns {Array<{
 *   continue_id: string,
 *   task_id: string,
 *   topic: string,
 *   workflow: string,
 *   dir: string,
 *   rel: string,
 *   mtime_ms: number,
 *   mtime_iso: string,
 *   contract_ok: boolean,
 *   stage: string,
 *   open_todos: number,
 *   total_todos: number,
 *   progress_label: string,
 * }>}
 */
export function listTopicsNewestFirst(blendHeartRoot, opts = {}) {
  const includeChat = opts.includeChat === true;
  const limit = opts.limit ?? 20;
  const outputs = loadPackOutputs(blendHeartRoot);
  /** @type {typeof listTopicsNewestFirst extends Function ? any[] : any[]} */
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
      // skip well-known non-topic dirs under pack roots
      if (["planning-artifacts", "implementation-artifacts", "specs", "plans"].includes(ent.name)) {
        continue;
      }
      const dir = path.join(info.outputAbs, ent.name);
      const contractPath = path.join(dir, CONTRACT_FILE);
      const legacyPath = path.join(dir, "index.md");
      let meta = null;
      let mtime_ms = 0;
      try {
        const st = fs.statSync(dir);
        mtime_ms = st.mtimeMs;
      } catch {
        continue;
      }
      if (fs.existsSync(contractPath)) {
        const parsed = parseFrontmatterFile(fs.readFileSync(contractPath, "utf8"));
        meta = parsed?.meta || null;
        try {
          mtime_ms = Math.max(mtime_ms, fs.statSync(contractPath).mtimeMs);
        } catch {
          /* ignore */
        }
      } else if (fs.existsSync(legacyPath)) {
        const parsed = parseFrontmatterFile(fs.readFileSync(legacyPath, "utf8"));
        meta = parsed?.meta || null;
        try {
          mtime_ms = Math.max(mtime_ms, fs.statSync(legacyPath).mtimeMs);
        } catch {
          /* ignore */
        }
      } else {
        // bare topic dir without contract — still list for migrate/续跑提示
        meta = { topic: ent.name, workflow: packId, task_id: "" };
      }

      const topic = String(meta?.topic || ent.name);
      const workflow = String(meta?.workflow || packId);
      const task_id = String(meta?.task_id || "").trim() || `legacy-${packId}-${ent.name}`;
      const rel = path.relative(blendHeartRoot, dir).replace(/\\/g, "/");
      const check = checkTopic(blendHeartRoot, {
        topic: ent.name,
        workflow: packId,
        expectActive: false,
        audit: false,
        allowMissingContract: false,
        soft: true,
      });
      const progress = readTopicProgress(dir);
      items.push({
        continue_id: "",
        task_id,
        topic,
        workflow,
        dir,
        rel,
        mtime_ms,
        mtime_iso: new Date(mtime_ms).toISOString(),
        contract_ok: check.ok,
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
 *   workflow?: string,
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

  let workflow = opts.workflow ? String(opts.workflow) : "";
  let dir = null;
  if (workflow) {
    dir = resolveTopicDir(blendHeartRoot, workflow, topicName);
  } else {
    // search all packs
    const outputs = loadPackOutputs(blendHeartRoot);
    for (const [packId, info] of Object.entries(outputs)) {
      const candidate = path.join(info.outputAbs, topicName);
      if (fs.existsSync(candidate)) {
        workflow = packId;
        dir = candidate;
        break;
      }
    }
  }

  if (!dir || !fs.existsSync(dir)) {
    errors.push({ code: "T01", message: `topic 目录不存在: ${workflow || "?"}/${topicName}` });
    return { ok: false, errors, meta: null, dir };
  }

  if (opts.skipChat && workflow === "chat") {
    return { ok: true, errors: [], meta: null, dir, skipped: true };
  }

  const inferred = inferWorkflowFromPath(blendHeartRoot, dir);
  if (inferred && workflow && inferred !== workflow) {
    errors.push({
      code: "T05",
      message: `路径所在 Pack=${inferred}，与声明 workflow=${workflow} 不一致`,
    });
  }
  if (!workflow && inferred) workflow = inferred;

  const contractPath = path.join(dir, CONTRACT_FILE);
  const legacyPath = path.join(dir, "index.md");
  let filePath = null;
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

  const parsed = parseFrontmatterFile(fs.readFileSync(filePath, "utf8"));
  if (!parsed) {
    errors.push({ code: "T02", message: `${path.basename(filePath)} frontmatter 无法解析` });
    return { ok: false, errors, meta: null, dir };
  }
  const meta = parsed.meta;
  const basename = path.basename(dir);

  if (String(meta.topic || "") !== basename) {
    errors.push({
      code: "T03",
      message: `topic="${meta.topic}" 与目录名="${basename}" 不一致`,
    });
  }

  const { packs } = loadPackConfig(blendHeartRoot);
  const wf = String(meta.workflow || "");
  if (!wf || !packs[wf]) {
    errors.push({ code: "T04", message: `未知 workflow: ${wf || "(空)"}` });
  } else if (inferred && wf !== inferred) {
    errors.push({
      code: "T05",
      message: `frontmatter.workflow=${wf} 与路径 Pack=${inferred} 不一致`,
    });
  }

  if (opts.expectActive) {
    const active = readActivePack(blendHeartRoot);
    if (wf && active !== wf) {
      errors.push({
        code: "T06",
        message: `active_pack=${active} 与 task workflow=${wf} 不符；请先切换 Pack`,
      });
    }
  }

  const mode = String(meta.mode || "");
  const intensity = String(meta.intensity || "");
  const sensitivity = String(meta.sensitivity || "");
  if (mode && !MODES.has(mode)) {
    errors.push({ code: "T07", message: `非法 mode: ${mode}` });
  }
  if (intensity && !INTENSITIES.has(intensity)) {
    errors.push({ code: "T07", message: `非法 intensity: ${intensity}` });
  }
  if (sensitivity && !SENSITIVITIES.has(sensitivity)) {
    errors.push({ code: "T07", message: `非法 sensitivity: ${sensitivity}` });
  }

  const mapIds = loadProjectMapSystemIds(blendHeartRoot);
  const sys = Array.isArray(meta.system_ids) ? meta.system_ids.map(String) : [];
  if (sys.length && mapIds.size) {
    for (const id of sys) {
      if (!mapIds.has(id)) {
        errors.push({ code: "T08", message: `system_id 未在 project_map: ${id}` });
      }
    }
  }

  if (meta.locked === true || meta.locked === "true") {
    // T09: locked topic must keep workflow matching pack root (already T05)
  }

  if (opts.audit) {
    // T10: all files under topic dir (already true by construction); warn if empty besides contract
    try {
      const files = fs.readdirSync(dir);
      if (files.length <= 1) {
        // ok for early stage
      }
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
    workflow: wf || inferred,
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {{
 *   workflow: string,
 *   topic: string,
 *   system_ids?: string[],
 *   mode?: string,
 *   intensity?: string,
 *   sensitivity?: string,
 *   force?: boolean,
 *   summary?: string,
 * }} opts
 */
export function initTopic(blendHeartRoot, opts) {
  const workflow = String(opts.workflow || "").trim();
  const topic = String(opts.topic || "").trim();
  const nameErr = validateTopicName(topic);
  if (nameErr) throw new Error(nameErr);

  const { packs } = loadPackConfig(blendHeartRoot);
  if (!packs[workflow]) throw new Error(`未知 workflow: ${workflow}`);

  const dir = resolveTopicDir(blendHeartRoot, workflow, topic);
  if (!dir) throw new Error(`无法解析产物根: ${workflow}`);

  const contractPath = path.join(dir, CONTRACT_FILE);
  if (fs.existsSync(contractPath) && !opts.force) {
    throw new Error(`已存在 ${contractPath}（需要覆盖请 --force）`);
  }

  fs.mkdirSync(dir, { recursive: true });

  const meta = {
    task_id: newTaskId(),
    workflow,
    topic,
    system_ids: Array.isArray(opts.system_ids) ? opts.system_ids.map(String) : [],
    mode: opts.mode || "new",
    intensity: opts.intensity || "full",
    sensitivity: opts.sensitivity || "normal",
    contract_version: CONTRACT_VERSION,
    locked: true,
  };

  const body = opts.summary ? String(opts.summary).trim() : "";
  fs.writeFileSync(contractPath, formatTaskTopicMarkdown(meta, body), "utf8");

  const seeded = seedBhDevAssistSkeleton(blendHeartRoot, dir, meta);

  return {
    dir,
    contractPath,
    rel: path.relative(blendHeartRoot, dir).replace(/\\/g, "/"),
    meta,
    seeded,
  };
}

/**
 * 日常开发助手开题时自动落总分计划骨架，避免空手写。
 * @param {string} blendHeartRoot
 * @param {string} topicDir
 * @param {Record<string, any>} meta
 */
function seedBhDevAssistSkeleton(blendHeartRoot, topicDir, meta) {
  if (String(meta.workflow) !== "bh-dev-assist") return [];
  const tplRoot = path.join(blendHeartRoot, "modules", "bh-dev-assist", "_template");
  /** @type {string[]} */
  const created = [];
  const topic = String(meta.topic || "");
  const systems = Array.isArray(meta.system_ids) ? meta.system_ids.map(String) : [];

  const planPath = path.join(topicDir, "plan.md");
  if (!fs.existsSync(planPath)) {
    let plan = "";
    const tpl = path.join(tplRoot, "plan.md");
    if (fs.existsSync(tpl)) {
      plan = fs.readFileSync(tpl, "utf8").replaceAll("{{topic}}", topic);
    } else {
      plan = `# 总计划 · ${topic}\n\n## 目标\n\n- \n`;
    }
    if (systems.length) {
      const rows = systems
        .map(
          (s) =>
            `| ${s} |  | [specs/${s}.md](./specs/${s}.md) | [plans/${s}.md](./plans/${s}.md) |`,
        )
        .join("\n");
      plan = plan.replace(
        /\| 系统 ID \| 一句话 \| 分规格 \| 分计划 \|[\s\S]*?(?=\n## )/,
        `| 系统 ID | 一句话 | 分规格 | 分计划 |\n|---------|--------|--------|--------|\n${rows}\n\n`,
      );
    }
    fs.writeFileSync(planPath, plan, "utf8");
    created.push("plan.md");
  }

  const plansDir = path.join(topicDir, "plans");
  fs.mkdirSync(plansDir, { recursive: true });
  const sysTplPath = path.join(tplRoot, "plans-system.md");
  const sysTpl = fs.existsSync(sysTplPath)
    ? fs.readFileSync(sysTplPath, "utf8")
    : "# 分系统计划 · {{system_id}}\n";
  for (const sys of systems) {
    const p = path.join(plansDir, `${sys}.md`);
    if (fs.existsSync(p)) continue;
    fs.writeFileSync(p, sysTpl.replaceAll("{{system_id}}", sys), "utf8");
    created.push(`plans/${sys}.md`);
  }

  const clarifyPath = path.join(topicDir, "clarify.md");
  if (!fs.existsSync(clarifyPath)) {
    const clarifyTpl = path.join(tplRoot, "clarify.md");
    const clarify = fs.existsSync(clarifyTpl)
      ? fs.readFileSync(clarifyTpl, "utf8").replaceAll("{{topic}}", topic)
      : `# 需求澄清 · ${topic}\n`;
    fs.writeFileSync(clarifyPath, clarify, "utf8");
    created.push("clarify.md");
  }

  const specPath = path.join(topicDir, "spec.md");
  if (!fs.existsSync(specPath)) {
    const specTpl = path.join(tplRoot, "spec.md");
    let spec = fs.existsSync(specTpl)
      ? fs.readFileSync(specTpl, "utf8").replaceAll("{{topic}}", topic)
      : `# 总规格（SDD）· ${topic}\n`;
    if (systems.length) {
      const rows = systems
        .map((s) => `| ${s} | [specs/${s}.md](./specs/${s}.md) |`)
        .join("\n");
      spec = spec.replace(
        /\| 系统 ID \| 规格 \|[\s\S]*?(?=\n## )/,
        `| 系统 ID | 规格 |\n|---------|------|\n${rows}\n\n`,
      );
    }
    fs.writeFileSync(specPath, spec, "utf8");
    created.push("spec.md");
  }

  const specsDir = path.join(topicDir, "specs");
  fs.mkdirSync(specsDir, { recursive: true });
  const specsSysTplPath = path.join(tplRoot, "specs-system.md");
  const specsSysTpl = fs.existsSync(specsSysTplPath)
    ? fs.readFileSync(specsSysTplPath, "utf8")
    : "# 分系统规格 · {{system_id}}\n";
  for (const sys of systems) {
    const p = path.join(specsDir, `${sys}.md`);
    if (fs.existsSync(p)) continue;
    fs.writeFileSync(p, specsSysTpl.replaceAll("{{system_id}}", sys), "utf8");
    created.push(`specs/${sys}.md`);
  }

  const statusPath = path.join(topicDir, "agent_status.json");
  if (!fs.existsSync(statusPath)) {
    const statusTpl = path.join(tplRoot, "agent_status.json");
    let status;
    if (fs.existsSync(statusTpl)) {
      status = JSON.parse(fs.readFileSync(statusTpl, "utf8"));
    } else {
      status = {};
    }
    status.workflow = "bh-dev-assist";
    status.topic = topic;
    status.task_id = meta.task_id;
    status.mode = meta.mode || "new";
    status.stage = "align";
    status.active_system = systems[0] || null;
    status.systems = systems;
    if (status.rollback && !status.verify_retry) {
      status.verify_retry = 0;
      delete status.rollback;
    }
    fs.writeFileSync(statusPath, JSON.stringify(status, null, 2) + "\n", "utf8");
    created.push("agent_status.json");
  }

  return created;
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
            const meta = {
              task_id: parsed.meta.task_id || newTaskId(),
              workflow: parsed.meta.workflow || packId,
              topic: parsed.meta.topic || ent.name,
              system_ids: parsed.meta.system_ids || [],
              mode: parsed.meta.mode || "new",
              intensity: parsed.meta.intensity || "full",
              sensitivity: parsed.meta.sensitivity || "normal",
              contract_version: CONTRACT_VERSION,
              locked: parsed.meta.locked != null ? parsed.meta.locked : true,
            };
            fs.writeFileSync(dest, formatTaskTopicMarkdown(meta, parsed.body), "utf8");
          }
        }
        continue;
      }
      if (fs.existsSync(legacy)) {
        actions.push({ kind: "rename", from: legacy, to: dest, packId });
        if (write) {
          const parsed = parseFrontmatterFile(fs.readFileSync(legacy, "utf8"));
          const meta = {
            task_id: parsed?.meta?.task_id || newTaskId(),
            workflow: parsed?.meta?.workflow || packId,
            topic: parsed?.meta?.topic || ent.name,
            system_ids: parsed?.meta?.system_ids || [],
            mode: parsed?.meta?.mode || "new",
            intensity: parsed?.meta?.intensity || "full",
            sensitivity: parsed?.meta?.sensitivity || "normal",
            contract_version: CONTRACT_VERSION,
            locked: true,
          };
          fs.writeFileSync(dest, formatTaskTopicMarkdown(meta, parsed?.body || ""), "utf8");
          fs.unlinkSync(legacy);
        }
        continue;
      }
      // bare dir with content
      const files = fs.readdirSync(dir).filter((n) => n !== "README.md");
      if (!files.length) continue;
      actions.push({ kind: "create", dir, packId, topic: ent.name });
      if (write) {
        initTopic(blendHeartRoot, {
          workflow: packId,
          topic: ent.name,
          system_ids: [],
          force: true,
          summary: "（migrate 自动补契约，请核对 system_ids）",
        });
      }
    }
  }

  return { write, actions };
}

/**
 * 开题菜单上的「继续已有任务」（还不是具体题目标）。
 * 人选此项后应再发 task_id 或路径。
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
    lower === "continue"
  );
}

/**
 * 从目录拼续跑条目（路径命中但不在最近列表时）。
 * @param {string} blendHeartRoot
 * @param {string} dir
 */
function topicItemFromDir(blendHeartRoot, dir) {
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return null;
  const workflow = inferWorkflowFromPath(blendHeartRoot, abs);
  if (!workflow) return null;
  const topic = path.basename(abs);
  const contractPath = path.join(abs, CONTRACT_FILE);
  let task_id = `legacy-${workflow}-${topic}`;
  let topicName = topic;
  if (fs.existsSync(contractPath)) {
    try {
      const parsed = parseFrontmatterFile(fs.readFileSync(contractPath, "utf8"));
      if (parsed?.meta?.task_id) task_id = String(parsed.meta.task_id);
      if (parsed?.meta?.topic) topicName = String(parsed.meta.topic);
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
    workflow,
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
 * Resolve continue target: task_id / topic 名 / 相对或绝对路径（不要用菜单词 c/继续）。
 * @param {string} blendHeartRoot
 * @param {string} text
 */
export function parseContinueChoice(blendHeartRoot, text) {
  const raw = String(text || "")
    .trim()
    .replace(/^["']|["']$/g, "");
  if (!raw) return null;
  if (isContinueMenuChoice(raw)) return null;

  const list = listTopicsNewestFirst(blendHeartRoot, { limit: 50 });
  const lower = raw.toLowerCase();

  // 路径：绝对 / 相对 blend-heart / 指向 task-topic.md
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

  // 仅 topic 名：在各 Pack output 下试探目录
  const outputs = loadPackOutputs(blendHeartRoot);
  for (const [packId, info] of Object.entries(outputs)) {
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
        workflow: packId,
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
 * 选「继续」之后，请人发 task_id / 路径的口播文案。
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
    "- 路径：`../design-docs/bh-dev-assist/real-brand-filter`",
    "",
  ];
  if (list.length) {
    lines.push("最近几题（可复制 ID / 题名 / 路径）：");
    for (const it of list) {
      lines.push(
        `- \`${it.topic}\` · \`${it.task_id}\` · \`${it.rel}\` · ${it.progress_label || ""}`,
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
 * 读题目录进度：agent_status.stage + plan.md 勾选统计（开题导航 / question 用）。
 * @param {string} topicDir
 * @returns {{
 *   stage: string,
 *   open_todos: number,
 *   total_todos: number,
 *   progress_label: string,
 * }}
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
 * question / 续跑选项的短描述（≤120 字，给 OpenCode question UI）。
 * @param {{
 *   topic: string,
 *   workflow: string,
 *   contract_ok?: boolean,
 *   progress_label?: string,
 *   stage?: string,
 *   open_todos?: number,
 *   total_todos?: number,
 * }} it
 */
export function formatContinueOptionDescription(it) {
  const warn = it.contract_ok === false ? "⚠" : "";
  const wf = it.workflow || "?";
  const systems = Array.isArray(it.system_ids)
    ? it.system_ids.slice(0, 3).join("+")
    : "";
  const progress =
    it.progress_label ||
    (it.stage
      ? `stage=${it.stage} · 待办缺${it.open_todos ?? "?"}`
      : "");
  // 给人看的短句：Pack + 题 + 进度（防串 Pack）
  const parts = [`${warn}${wf}`, it.topic];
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
