/**
 * Pack ??????? + ???????? CLI ??
 * Hardcut: routes from packs.yaml; write user.active_pack only.
 */
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
import {
  loadPackConfig,
  normalizePackId,
  readActivePack,
  resolveMount,
  setPackMountArmed,
  writeUserActivePack,
  isPackDisabled,
  resolveProjectMapPath,
} from "./bh-pack-mount-lib.js";
import {
  checkTopic,
  listTopicsNewestFirst,
  parseContinueChoice,
  parseContinueCell,
  isContinueMenuChoice,
  buildContinueAskMessage,
  CONTRACT_FILE,
} from "./bh-topic-contract-lib.js";

export { readActivePack, parseContinueChoice, parseContinueCell, isContinueMenuChoice, buildContinueAskMessage };

/**
 * @typedef {{
 *   id: string,
 *   packId: string,
 *   label: string,
 *   entry: string,
 *   entry_type: string,
 *   agent?: string,
 *   aliases: string[],
 * }} Route
 */

/**
 * @param {string} blendHeartRoot
 * @returns {Record<string, Route>}
 */
export function buildRoutesFromPacks(blendHeartRoot) {
  const { packs } = loadPackConfig(blendHeartRoot);
  /** @type {Record<string, Route>} */
  const routes = {};
  for (const [packId, def] of Object.entries(packs || {})) {
    if (!def || typeof def !== "object") continue;
    const id = String(def.route_id ?? packId);
    const entry = String(def.entry || "");
    const entry_type = String(def.entry_type || "skill");
    const agent =
      def.agent != null && String(def.agent).trim()
        ? String(def.agent).trim()
        : entry_type === "agent"
          ? entry
          : undefined;
    const aliases = [
      packId,
      id,
      entry,
      entry.toLowerCase(),
      agent,
      ...(agent ? [agent.toLowerCase()] : []),
      ...extraAliases(packId),
    ].filter(Boolean);
    routes[packId] = {
      id,
      packId,
      label: String(def.label || packId),
      entry,
      entry_type,
      agent,
      aliases: [...new Set(aliases.map(String))],
    };
  }
  return routes;
}

/**
 * 开题可选 Pack：packs.yaml 减去 user.disabled_packs（空 = 全列）。
 * @param {string} blendHeartRoot
 * @returns {Route[]}
 */
export function listOpenRouteChoices(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  const { user } = loadPackConfig(root);
  return Object.values(buildRoutesFromPacks(root))
    .filter((r) => !isPackDisabled(user, r.packId))
    .sort((a, b) =>
      String(a.id).localeCompare(String(b.id), undefined, { numeric: true }),
    );
}

/**
 * 读用户配置 `project_map.md` 表行，供开题口播（不编造系统）。
 * 开场固定格式：三列表（系统/路径/探索指南）；角色与技术栈在各仓根 AGENTS.md。
 * @param {string} [blendHeartRoot]
 * @returns {{ ok: boolean, markdown: string, rows: Array<{id:string,path:string,guide:string}> }}
 */
const projectMapSummaryCache = new Map(); // root -> { mtimeMs, value }

export function summarizeProjectMap(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  const { abs: file, exists } = resolveProjectMapPath(root);
  if (!exists) {
    projectMapSummaryCache.delete(root);
    return {
      ok: false,
      rows: [],
      markdown:
        "（未找到用户配置 `project_map.md`。可在控制台登记系统，首次保存会自动创建。）",
    };
  }
  let mtimeMs = 0;
  try {
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch {
    // stat 失败按原路径处理（readFileSync 抛错），不缓存
  }
  const hit = projectMapSummaryCache.get(root);
  if (hit && hit.mtimeMs === mtimeMs) {
    return {
      ok: hit.value.ok,
      rows: hit.value.rows.map((r) => ({ ...r })),
      markdown: hit.value.markdown,
    };
  }
  const text = fs.readFileSync(file, "utf8");
  /** @type {Array<{id:string,path:string,guide:string}>} */
  const rows = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\r$/, "");
    const m = line.match(
      /^\|\s*([a-z][a-z0-9-]*)\s*\|\s*([^|]*)\|\s*([^|]*)\|/,
    );
    if (!m) continue;
    const id = m[1];
    if (id === "系统" || id === "系统ID") continue;
    rows.push({
      id,
      path: String(m[2] || "").trim() || "-",
      guide: String(m[3] || "").trim() || "-",
    });
  }
  let value;
  if (!rows.length) {
    value = {
      ok: false,
      rows: [],
      markdown:
        "（`project_map.md` 里还没有系统行。登记后再开题，或先选聊聊小改。）",
    };
  } else {
    const lines = [
      "| 系统 | 路径 | 探索指南 |",
      "|------|------|----------|",
      ...rows.map((r) => `| ${r.id} | ${r.path} | ${r.guide} |`),
    ];
    value = { ok: true, rows, markdown: lines.join("\n") };
  }
  projectMapSummaryCache.set(root, { mtimeMs, value });
  return {
    ok: value.ok,
    rows: value.rows.map((r) => ({ ...r })),
    markdown: value.markdown,
  };
}

/**
 * 全量重写用户配置 `project_map.md` 的表行，保留表头前的说明与表后内容。
 * 供控制台「系统仓库」页手动新增/修改/删除（本机私有文件，勿提交）。
 * @param {string} blendHeartRoot
 * @param {Array<{id:string,path:string,guide:string}>} rows
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function saveProjectMapSystems(blendHeartRoot, rows) {
  const root = blendHeartRoot || process.cwd();
  const location = resolveProjectMapPath(root);
  const file = location.userAbs || location.abs;
  const lines = location.exists ? fs.readFileSync(location.abs, "utf8").split(/\r?\n/) : [];
  const HEADER = "| 系统 | 路径 | 探索指南 |";
  const SEP = "| ------ | ------ | -------- |";
  let headerIdx = -1;
  let sepIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const cell = String(lines[i].split("|")[1] || "").trim();
    if (cell === "系统" || cell === "系统ID") {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx >= 0) {
    for (let j = headerIdx + 1; j < lines.length; j++) {
      if (/^\s*\|[\s\-:|]+\|/.test(lines[j])) {
        sepIdx = j;
        break;
      }
      if (!lines[j].trimStart().startsWith("|")) break;
    }
  }
  let afterIdx = lines.length;
  if (headerIdx >= 0) {
    let k = sepIdx >= 0 ? sepIdx + 1 : headerIdx + 1;
    while (k < lines.length && lines[k].trimStart().startsWith("|")) k++;
    afterIdx = k;
  }
  const before = headerIdx >= 0 ? lines.slice(0, headerIdx) : lines;
  const after = headerIdx >= 0 ? lines.slice(afterIdx) : [];
  const tableHead =
    headerIdx >= 0
      ? [lines[headerIdx], sepIdx >= 0 ? lines[sepIdx] : SEP]
      : [HEADER, SEP];
  const tableRows = rows.map((r) => `| ${r.id} | ${r.path || "-"} | ${r.guide || "-"} |`);
  const output =
    [...before, ...tableHead, ...tableRows, ...after]
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trimEnd() + "\n";
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, output, "utf8");
  } catch (e) {
    return { ok: false, error: `write_failed: ${e.message}` };
  }
  projectMapSummaryCache.delete(root);
  return { ok: true };
}

function extraAliases(packId) {
  if (packId === "chat") {
    return ["0", "free", "随便聊聊", "小改", "bh-chat"];
  }
  if (packId === "superpowers") {
    return ["3", "superpowers-try", "sp"];
  }
  return [];
}

/**
 * 短 alias（含纯数字）只允许全等，避免 `c1`.includes(`1`) 误匹配。
 * 长文（开题注入 / 多段说明）禁止 alias 子串匹配，否则 boot 正文里的
 * `chat` / `小改` 会误路由到闲聊 Pack（实机已复现）。
 */
function aliasMatches(normalized, alias) {
  if (!alias) return false;
  if (normalized === alias) return true;
  if (/^\d+$/.test(alias) || alias.length <= 2) return false;
  // 人选通常是一行 label / 短名；超过阈值只接受「以 alias 开头」的明确选择
  if (normalized.length > 96) {
    return (
      normalized.startsWith(`${alias} —`) ||
      normalized.startsWith(`${alias} -`) ||
      normalized.startsWith(`${alias}—`) ||
      normalized.startsWith(`${alias}-`) ||
      normalized.startsWith(`${alias}\n`)
    );
  }
  // 短输入：允许整句包含 alias，但要求像独立词/标签（避免「你好」类误伤）
  if (normalized.length <= 48) {
    return (
      normalized === alias ||
      normalized.startsWith(`${alias} —`) ||
      normalized.startsWith(`${alias} -`) ||
      normalized.startsWith(`${alias}—`) ||
      normalized.startsWith(`${alias}-`) ||
      normalized.startsWith(`${alias} `) ||
      normalized.endsWith(` ${alias}`) ||
      normalized.includes(` ${alias} `)
    );
  }
  return false;
}

/** @deprecated use buildRoutesFromPacks(root); kept for CLI list without root via lazy env */
export const ROUTES = {};

export function listRoutes(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  return Object.values(buildRoutesFromPacks(root)).map((r) => ({
    choose: r.id,
    pack: r.packId,
    label: r.label,
    entry: r.entry,
    entry_type: r.entry_type,
    agent: r.agent ?? null,
  }));
}

/**
 * @param {string} text
 * @param {string} [blendHeartRoot]
 * @returns {Route | null}
 */
export function parseRouteChoice(text, blendHeartRoot) {
  if (!text || typeof text !== "string") return null;
  const root = blendHeartRoot || process.cwd();
  const routes = buildRoutesFromPacks(root);
  const raw = text.trim();
  if (!raw) return null;

  const line =
    raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith("#")) ?? raw;
  const normalized = line
    .replace(/^(?:\u9009\u62e9|\u8def\u7531)[:\uFF1A\s]*/i, "")
    .replace(/^\u9009\s*/i, "")
    .trim()
    .toLowerCase();

  const asPack = normalizePackId(normalized);
  if (routes[asPack]) return routes[asPack];

  const num = normalized.match(/^(\d+)(?:[\s.?].*)?$/);
  if (num) {
    const hit = Object.values(routes).find((r) => r.id === num[1]);
    if (hit) return hit;
  }

  // question 选项常用完整 label（或「短名 — …」）作为提交值
  for (const route of Object.values(routes)) {
    const lab = String(route.label || "").toLowerCase();
    if (lab && (normalized === lab || normalized.startsWith(lab))) return route;
    const short = shortFlowName(route.label).toLowerCase();
    if (
      short &&
      short.length >= 2 &&
      (normalized === short ||
        normalized.startsWith(`${short} —`) ||
        normalized.startsWith(`${short} -`) ||
        normalized.startsWith(`${short}—`) ||
        normalized.startsWith(`${short}-`))
    ) {
      return route;
    }
  }

  for (const route of Object.values(routes)) {
    for (const a of route.aliases) {
      if (aliasMatches(normalized, a.toLowerCase())) return route;
    }
  }
  return null;
}

/** @deprecated use readActivePack */
export function readActiveProfile(blendHeartRoot) {
  return readActivePack(blendHeartRoot);
}

export function resolveBlendHeartRoot(directory) {
  if (fs.existsSync(path.join(directory, "registry/packs.yaml"))) return directory;
  const parent = path.dirname(directory);
  if (fs.existsSync(path.join(parent, "registry/packs.yaml"))) return parent;
  return directory;
}

/** Production host plugins (mount + welcome + shared session runtime). */
export const HOST_PLUGINS = [
  "./plugins/bh-pack-skills.js",
  "./plugins/bh-session-welcome.js",
  "./plugins/bh-dev-runtime.js",
];

/**
 * @param {string} blendHeartRoot
 * @param {string} packOrAlias
 */
export function applyPackRoute(blendHeartRoot, packOrAlias) {
  const routes = buildRoutesFromPacks(blendHeartRoot);
  const normalized = normalizePackId(packOrAlias);
  const route =
    routes[normalized] ||
    routes[packOrAlias] ||
    parseRouteChoice(String(packOrAlias), blendHeartRoot) ||
    Object.values(routes).find(
      (r) => r.packId === packOrAlias || r.id === String(packOrAlias),
    );

  if (!route) {
    throw new Error(
      `?? Pack: ${packOrAlias}?? ${Object.keys(routes).join(", ")}`,
    );
  }

  const prev = readActivePack(blendHeartRoot);
  // 只写日选 + armed；skills 由 bh-pack-skills 在 reload 的 config 钩注入。
  // 禁止每次改写 .opencode/opencode.json（会触发编辑器/OpenCode 自动打开该文件）。
  writeUserActivePack(blendHeartRoot, route.packId);
  setPackMountArmed(blendHeartRoot, true);

  const mount = resolveMount(blendHeartRoot);
  /** 会话入口 Agent；packs.yaml agent，缺省 build */
  const sessionAgent = route.agent || "build";

  return {
    previous_pack: prev,
    active_pack: mount.active_pack,
    packId: route.packId,
    label: route.label,
    entry: route.entry,
    entry_type: route.entry_type,
    agent: sessionAgent,
    default_agent: "bh-welcome",
    opencode_plugin: [...HOST_PLUGINS],
    skills_paths: mount.paths_abs ?? [],
    note: `已写入 active_pack=${mount.active_pack}；skills 由插件在 reload 后挂载（不改 opencode.json）`,
  };
}

export function buildRoutePrompt(blendHeartRoot) {
  // 兼容旧调用；运行时注入以 buildSpokenBootInstruction 为准。
  return buildSpokenBootInstruction(blendHeartRoot);
}

/**
 * Pack label 短名：取破折号前一段（弹窗 / 选后口播用）。
 * 兼容 `—` / `–` / `-`（模型常把 yaml 里的 — 写成 ASCII -）。
 * @param {string} [label]
 */
export function shortFlowName(label) {
  const s = String(label || "").trim();
  if (!s) return "当前流程";
  const head = s.split(/\s*[—–-]\s*/, 2)[0]?.trim();
  if (head) return head;
  return s.length > 24 ? `${s.slice(0, 24)}…` : s;
}

/** 第二阶段：对人请说明需求（不提链接；流程：定位 → 下一步 → 怎么开口） */
export const PHASE2_ASK =
  "请陈述开发需求：要解决什么、拟改哪些业务系统；亦可直接提交相关文件。陈述完毕后继续。";

/**
 * 解析选 Pack 后口播文件路径（相对 packs/<id>/）。
 * 真源：registry/packs.yaml → pack.welcome_after ?? defaults.welcome_after
 * - false / null / "" → 关闭（返回 null）
 * - 字符串 → 相对 packs/<id>/ 的文件；禁止 .. 逃逸
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @returns {string|null} 绝对路径，或 null（关闭/无配置）
 */
export function resolvePackWelcomeAfterPath(blendHeartRoot, packId) {
  const id = String(packId || "").trim();
  if (!id) return null;
  let packsDoc = {};
  let packDef = null;
  try {
    const cfg = loadPackConfig(blendHeartRoot);
    packsDoc = cfg.packsDoc || {};
    packDef = cfg.packs?.[id] || null;
  } catch {
    return null;
  }
  if (!packDef) return null;

  const defaults =
    packsDoc.defaults && typeof packsDoc.defaults === "object"
      ? packsDoc.defaults
      : {};
  const raw =
    packDef.welcome_after !== undefined
      ? packDef.welcome_after
      : defaults.welcome_after;

  if (raw === false || raw == null) return null;
  const rel = String(raw).trim().replace(/\\/g, "/");
  if (!rel || rel === "false") return null;
  if (path.isAbsolute(rel) || rel.split("/").includes("..")) return null;

  const packRoot = path.resolve(blendHeartRoot, "packs", id);
  const abs = path.resolve(packRoot, rel);
  if (!abs.startsWith(packRoot + path.sep) && abs !== packRoot) return null;
  return abs;
}

/**
 * 读 Pack 选后口播正文；路径来自 registry 配置。不存在或空 → null。
 * 可选占位：{{pack_id}} · {{label}} · {{short}}
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {{ label?: string, short?: string }} [ctx]
 * @returns {string|null}
 */
export function loadPackWelcomeAfter(blendHeartRoot, packId, ctx = {}) {
  const id = String(packId || "").trim();
  if (!id) return null;
  const abs = resolvePackWelcomeAfterPath(blendHeartRoot, id);
  if (!abs || !fs.existsSync(abs)) return null;
  let text = "";
  try {
    text = fs.readFileSync(abs, "utf8");
  } catch {
    return null;
  }
  text = String(text || "").trim();
  if (!text) return null;
  const label = String(ctx.label || id);
  const short = String(ctx.short || shortFlowName(label));
  return text
    .replaceAll("{{pack_id}}", id)
    .replaceAll("{{label}}", label)
    .replaceAll("{{short}}", short);
}

/**
 * 解析 Pack 使用说明文件路径（相对 packs/<id>/）。
 * 真源：registry/packs.yaml → pack.usage_note
 * - false / null / "" → 关闭（返回 null）
 * - 字符串 → 相对 packs/<id>/ 的文件；禁止 .. 逃逸
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @returns {string|null} 绝对路径，或 null（关闭/无配置）
 */
export function resolvePackUsageNotePath(blendHeartRoot, packId) {
  const id = String(packId || "").trim();
  if (!id) return null;
  let packDef = null;
  try {
    const cfg = loadPackConfig(blendHeartRoot);
    packDef = cfg.packs?.[id] || null;
  } catch {
    return null;
  }
  if (!packDef) return null;
  const raw = packDef.usage_note;
  if (raw === false || raw == null) return null;
  const rel = String(raw).trim().replace(/\\/g, "/");
  if (!rel || rel === "false") return null;
  if (path.isAbsolute(rel) || rel.split("/").includes("..")) return null;
  const packRoot = path.resolve(blendHeartRoot, "packs", id);
  return path.resolve(packRoot, rel);
}

/**
 * 读 Pack 使用说明正文；路径来自 registry 配置。不存在或空 → null。
 * 可选占位：{{pack_id}} · {{label}} · {{short}}
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {{ label?: string, short?: string }} [ctx]
 * @returns {string|null}
 */
export function loadPackUsageNote(blendHeartRoot, packId, ctx = {}) {
  const id = String(packId || "").trim();
  if (!id) return null;
  const abs = resolvePackUsageNotePath(blendHeartRoot, id);
  if (!abs || !fs.existsSync(abs)) return null;
  let text = "";
  try {
    text = fs.readFileSync(abs, "utf8");
  } catch {
    return null;
  }
  text = String(text || "").trim();
  if (!text) return null;
  const label = String(ctx.label || id);
  const short = String(ctx.short || shortFlowName(label));
  return text
    .replaceAll("{{pack_id}}", id)
    .replaceAll("{{label}}", label)
    .replaceAll("{{short}}", short);
}

/**
 * 把 usage.md 拆成两部分：
 *   deps     —— 第 1 部分「软件依赖说明」
 *   tutorial —— 第 2 部分「简单使用教程」（欢迎词后展示）
 * 约定：按 Markdown 标题分段；文件可有 H1 标题，随后至少两个小节标题。
 * @param {string} text
 * @returns {{ deps: string, tutorial: string }}
 */
export function splitUsageNote(text) {
  const lines = String(text || "").split(/\r?\n/);
  const headings = [];
  lines.forEach((raw, i) => {
    // 只认二级标题（## ）为分节边界；H1 是文件标题，H3/H4 归属所在小节。
    if (/^##\s+\S/.test(raw.trim())) headings.push(i);
  });
  // headings = [「1. 软件依赖说明」, 「2. 简单使用教程」]
  if (headings.length < 2) return { deps: "", tutorial: String(text || "").trim() };
  const deps = lines.slice(headings[0] + 1, headings[1]).join("\n").trim();
  const tutorial = lines.slice(headings[1] + 1).join("\n").trim();
  return { deps, tutorial };
}

/**
 * OpenCode `question` 选项规格：界面只展示 label（description 留空，避免第二行 c/0/1/2/3）。
 * 解析靠 label / 用户自填的 0–3/c（parseRouteChoice）。
 * @param {string} [blendHeartRoot]
 */
export function buildRouteQuestionSpec(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  /** @type {Array<{label:string,description:string}>} */
  const options = [];

  const continues = listTopicsNewestFirst(root, { limit: 1 });
  options.push({
    label: continues.length
      ? "继续已有任务 — 下一屏选最近任务或手输 ID"
      : "继续已有任务 — 下一屏手输任务 ID（暂无近期任务）",
    description: "",
  });

  for (const r of listOpenRouteChoices(root)) {
    options.push({
      label: String(r.label || r.packId).slice(0, 240),
      description: "",
    });
  }

  return {
    header: "开发方式",
    question: "请选择本次要用的开发方式（只能点选 1-5 项；若出现 Type your own answer，请勿选择）。",
    multiple: false,
    // 关闭 custom：自由输入只留给「任务名」，避免 Type your own 跨题串内容
    custom: false,
    options,
  };
}

const BH_OPTIONS_PLACEHOLDER = "<!-- BH_OPTIONS -->";
const DEFAULT_WELCOME_BOOT_REL = "registry/welcome-boot.md";

/**
 * 自动开题用户气泡固定扳机（精确匹配 → 宿主改写成 phase-1 payload）。
 * 短、稳定、可 TUI append；勿改措辞除非同步改插件匹配。
 */
export const WELCOME_BOOT_TRIGGER =
  "——融核。开发作业序列启动。请提交模式决议。";

/** 第一阶段默认口播（welcome-boot 缺段时 fallback） */
export const DEFAULT_PHASE1_SPOKEN = [
  "——融核 · 基座待命——",
  "",
  "      ∧   ∧",
  "     ╱ ╲ ╱ ╲",
  "    │   ◉   │",
  "     ╲_____╱",
  "",
  "你好，我是融核智能助手。",
  "",
  "接下来请选择：续跑已有任务，或新开一种开发方式。",
].join("\n");

/**
 * @param {string} blendHeartRoot
 * @returns {string|null} absolute path or null if disabled/missing
 */
export function resolveWelcomeBootPath(blendHeartRoot) {
  const root = path.resolve(blendHeartRoot || process.cwd());
  let raw = DEFAULT_WELCOME_BOOT_REL;
  try {
    const { packsDoc } = loadPackConfig(root);
    if (
      packsDoc &&
      Object.prototype.hasOwnProperty.call(packsDoc, "welcome_boot")
    ) {
      raw = packsDoc.welcome_boot;
    }
  } catch {
    /* keep default */
  }
  if (raw === false || raw == null) return null;
  const rel = String(raw).trim().replace(/\\/g, "/");
  if (!rel || rel === "false") return null;
  if (path.isAbsolute(rel) || rel.split("/").includes("..")) return null;
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(root + path.sep) && abs !== root) return null;
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  return abs;
}

function formatRouteOptionLines(q) {
  return (q.options || [])
    .map((o) => `  - label=\`${o.label}\` description=${o.description}`)
    .join("\n");
}

/**
 * 从 welcome-boot.md 解析「对用户输出」段（到下一个 ## 为止）。
 * @param {string} md
 * @returns {string}
 */
export function extractSpokenExactFromBootMd(md) {
  const text = String(md || "");
  const m = text.match(
    /##\s*对用户输出[^\n]*\n([\s\S]*?)(?=\n##\s|\n*$)/,
  );
  if (!m) return "";
  /** @type {string[]} */
  const body = [];
  let blankPending = false;
  for (const raw of m[1].split(/\r?\n/)) {
    const l = raw.trimEnd();
    const t = l.trim();
    if (t.startsWith("（") || t.startsWith("(") || t.startsWith("<!--")) {
      continue;
    }
    if (!t) {
      // 保留段落空行（最多连续一行），避免口播挤成一坨
      if (body.length && !blankPending) blankPending = true;
      continue;
    }
    if (blankPending) {
      body.push("");
      blankPending = false;
    }
    body.push(l);
  }
  return body.join("\n").trim();
}

/**
 * 宿主读 packs.yaml + welcome-boot，组装冷启动介绍 payload。
 * 正式开题由 /bh-start-topic 触发，不在此强制 question。
 *
 * @param {string} [blendHeartRoot]
 * @returns {{
 *   spokenExact: string,
 *   questionSpec: ReturnType<typeof buildRouteQuestionSpec>,
 *   userPrompt: string,
 *   bootPath: string|null,
 * }}
 */
export function buildPhase1BootPayload(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  const questionSpec = buildRouteQuestionSpec(root);
  const bootPath = resolveWelcomeBootPath(root);

  let spokenExact = DEFAULT_PHASE1_SPOKEN;
  if (bootPath) {
    try {
      const md = fs.readFileSync(bootPath, "utf8");
      const extracted = extractSpokenExactFromBootMd(md);
      if (extracted && extracted.includes("融核")) spokenExact = extracted;
    } catch {
      /* keep default */
    }
  }

  // /bh-start-topic 后：口播已由宿主贴出；送模仅防复述
  const userPrompt = [
    "【基座导引 · 低延迟】宿主已展示开场口播。禁止长思考。禁止复述口播。",
    "本回合对用户 0 字。停。",
  ].join("\n");

  return { spokenExact, questionSpec, userPrompt, bootPath };
}

/**
 * 启动口播送模文案（= phase-1 userPrompt）。兼容旧调用名。
 * @param {string} [blendHeartRoot]
 */
export function buildSpokenBootInstruction(blendHeartRoot) {
  return buildPhase1BootPayload(blendHeartRoot).userPrompt;
}


export function applyContinueTopic(blendHeartRoot, continueText) {
  const hit = parseContinueChoice(blendHeartRoot, continueText);
  if (!hit) return null;
  return applyContinueHit(blendHeartRoot, hit);
}

/**
 * 已命中 topic item 的续跑 commit（免二次解析；弹窗直选/容错解析用）。
 * @param {string} blendHeartRoot
 * @param {object} hit listTopicsNewestFirst/parseContinueChoice/parseContinueCell 的命中项
 */
export function applyContinueHit(blendHeartRoot, hit) {
  if (!hit || typeof hit !== "object") return null;

  const prev = readActivePack(blendHeartRoot);
  const routeResult = applyPackRoute(blendHeartRoot, hit.pack_id);
  const check = checkTopic(blendHeartRoot, {
    topic: path.basename(hit.dir),
    pack_id: hit.pack_id,
    expectActive: true,
    audit: false,
    soft: true,
  });

  const contractRel = path
    .join(hit.rel, CONTRACT_FILE)
    .replace(/\\/g, "/");

  return {
    kind: "continue",
    previous_pack: prev,
    active_pack: routeResult.active_pack,
    packId: hit.pack_id,
    label: routeResult.label,
    agent: routeResult.agent,
    topic: hit.topic,
    task_id: hit.task_id,
    continue_id: hit.continue_id,
    dir: hit.dir,
    rel: hit.rel,
    system_ids: Array.isArray(hit.system_ids) ? hit.system_ids : [],
    contract: contractRel,
    check_ok: check.ok,
    check_errors: check.errors,
    entry: routeResult.entry,
    entry_type: routeResult.entry_type,
    note: routeResult.note,
  };
}

export function buildContinueAppliedMessage(result, blendHeartRoot) {
  const pack = result.active_pack || result.packId;
  const agent = result.agent || "build";
  const root = blendHeartRoot || result.blendHeartRoot || process.cwd();
  const mapSummary = summarizeProjectMap(root);
  const label = result.label || pack;
  const short = shortFlowName(label);
  const prev = result.previous_pack ? `（此前 ${result.previous_pack}）` : "";
  const lines = [
    "——融核系统。",
    "",
    "续跑决议：已锁定。",
    "",
    `模式：${short}（${label}）${prev}`,
    `入口 Agent：${agent}`,
    `active_pack：${pack}`,
    "",
    "本题档案",
    "",
    `题名：${result.topic || ""}`,
    `task_id：${result.task_id || ""}`,
  ];
  if (result.rel) lines.push(`路径：${result.rel}`);
  if (result.contract) lines.push(`契约：${result.contract}`);
  const sys = Array.isArray(result.system_ids) ? result.system_ids : [];
  lines.push(sys.length ? `系统：${sys.join("、")}` : "系统：暂不指定");
  lines.push("", "本机已登记业务系统", "");
  if (mapSummary.rows?.length) {
    for (const r of mapSummary.rows) {
      const guide = r.guide && r.guide !== "-" ? `  ${r.guide}` : "";
      lines.push(`${r.id}  ${r.path}${guide}`);
    }
  } else if (mapSummary.markdown) {
    lines.push(mapSummary.markdown);
  } else {
    lines.push("（暂无登记）");
  }
  lines.push("", "请确认本趟目标，或补充修正说明后继续。");
  const packAfter = loadPackWelcomeAfter(root, pack, { label, short });
  if (packAfter) {
    lines.push("", "补充说明", "", String(packAfter).replace(/\*\*/g, ""));
  }
  // Pack 使用说明（依赖 + 简单使用教程）：与开题口播一致，欢迎词后引用第二部分
  const usageNote = loadPackUsageNote(root, pack, { label, short });
  if (usageNote) {
    const { tutorial } = splitUsageNote(usageNote);
    if (tutorial) lines.push("", "简单使用教程", "", tutorial);
  }
  if (!result.check_ok && result.check_errors?.length) {
    lines.push("", "⚠ 契约检查未完全通过：");
    for (const e of result.check_errors) {
      lines.push(`- [${e.code}] ${e.message}`);
    }
  }
  lines.push("", "就绪。随后切入本 Pack 入口并装载技能树。");
  return lines.join("\n");
}


/**
 * 选 Pack 后第二阶段口播：短名 + 系统表 + 收需求/文件。
 * @param {object} result
 * @param {string} [blendHeartRoot]
 */
export function buildRouteAppliedMessage(result, blendHeartRoot) {
  const pack = result.active_pack || result.packId;
  const agent = result.agent || "build";
  const label = result.label || pack;
  const short = shortFlowName(label);
  const root = blendHeartRoot || result.blendHeartRoot || process.cwd();
  const mapSummary = summarizeProjectMap(root);
  const lines = [
    "# 开题选择已应用",
    "",
    `用户已选好 Pack：**${label}**（\`active_pack=${pack}\` · 短名「${short}」）。`,
    `- **入口**：\`${result.entry}\` (${result.entry_type || "?"})`,
    `- **主 Agent**：\`${agent}\``,
  ];
  if (result.reload) {
    lines.push(
      `- **reload**：\`${result.reload.method || "?"}\` · ok=${result.reload.ok}`,
    );
  }
  lines.push(
    "",
    "## 对人必说（简体中文 · 按序照抄结构）",
    "",
    `开发作业模式「${short}」已决议锁定。序列继续。`,
    "",
    "本机已登记的业务系统如下：",
    "",
    mapSummary.markdown,
    "",
    PHASE2_ASK,
    "",
    "若先前已陈述需求：复述要点，等候确认或修正后继续。",
    "确认后进入该开发模式后续步骤。勿提链接。",
  );

  // Pack 自定义钩子：路径见 registry/packs.yaml defaults/pack.welcome_after
  const packAfter = loadPackWelcomeAfter(root, pack, { label, short });
  if (packAfter) {
    lines.push(
      "",
      "## Pack 补充（对人照说；路径见 registry/packs.yaml → welcome_after）",
      "",
      packAfter,
    );
  }

  // Pack 使用说明（依赖/底座已自动/需用户自行安装/使用方式）
  // 来源：registry/packs.yaml → usage_note（相对 packs/<id>/；纯展示，不校验）
  const usageNote = loadPackUsageNote(root, pack, { label, short });
  if (usageNote) {
    const { tutorial } = splitUsageNote(usageNote);
    if (tutorial) {
      lines.push("", "## 简单使用教程", "", tutorial);
    }
  }

  lines.push(
    "",
    "## 工具侧（勿对用户念）",
    `- **不要**再调 bh_choose_route / bh_switch_agent（除非左下角不是 \`${agent}\`）。`,
    `- 若左下角不是 \`${agent}\`：再调 bh_switch_agent，agent="${agent}"。`,
  );
  if (result.entry_type === "skill") {
    lines.push(
      `- Pack 入口 skill：\`${result.entry}\`（需要时用 skill 工具加载）。`,
    );
  }
  if (result.note) {
    lines.push("", result.note);
  }
  return lines.join("\n");
}


/**
 * ?? OpenCode ????instance ???skills / config / plugins?
 * ?? experimental/hotreload???????? POST /instance/dispose
 *
 * @param {any} client
 * @param {{ serverUrl?: string|URL, directory?: string }} [opts]
 * @returns {Promise<{ ok: boolean, method: string|null, error: string|null }>}
 */
export async function reloadOpencodeInstance(client, opts = {}) {
  const clientBase = resolveClientBaseUrl(client);
  const explicitBase =
    opts.serverUrl != null ? String(opts.serverUrl).replace(/\/$/, "") : "";
  const directory = opts.directory || "";
  if (clientBase && explicitBase && clientBase !== explicitBase) {
    persistServerBase(directory, clientBase);
  }
  const persistedBase = readPersistedServerBase(directory);
  const base =
    process.env.BH_OPENCODE_SERVER_URL ||
    clientBase ||
    explicitBase ||
    process.env.OPENCODE_SERVER_URL ||
    persistedBase ||
    "";

  const tryFetch = async (pathname) => {
    if (!base) return null;
    const url = new URL(pathname, base.endsWith("/") ? base : `${base}/`);
    if (directory) url.searchParams.set("directory", directory);
    const res = await fetch(url, { method: "POST" });
    const ct = String(res.headers?.get?.("content-type") || "").toLowerCase();
    if (!res.ok || ct.includes("text/html")) {
      throw new Error(`${pathname} HTTP ${res.status} ${ct || "no-json"}`);
    }
    return pathname;
  };

  // 1.18 的 /config/reload 与 /experimental/hotreload 是 SPA 兜底（无效），
  // /instance/dispose 才是真正能失效配置缓存并触发重解析的端点，故放最前。
  for (const pathname of [
    "/instance/dispose",
    "/experimental/hotreload",
    "/config/reload",
  ]) {
    try {
      const method = await tryFetch(pathname);
      if (method) return { ok: true, method, error: null };
    } catch {
      // try next
    }
  }

  try {
    if (typeof client?.instance?.dispose === "function") {
      const result = await client.instance.dispose(
        directory ? { query: { directory } } : undefined,
      );
      if (result?.error || result?.response?.ok === false) throw new Error('instance dispose failed');
      return { ok: true, method: "client.instance.dispose", error: null };
    }
  } catch {
    // fall through
  }

  try {
    const method = await tryFetch("/instance/dispose");
    if (method) return { ok: true, method, error: null };
  } catch (e) {
    return {
      ok: false,
      method: null,
      error: String(e?.message || e),
    };
  }

  return {
    ok: false,
    method: null,
    error: "serverUrl / instance.dispose ???",
  };
}

/**
 * ????? Agent??? build/plan + .opencode/agents ? mode?subagent ????
 * @param {string} blendHeartRoot
 */
export function listSwitchableAgents(blendHeartRoot) {
  const names = new Set(["build", "plan"]);
  const dir = path.join(blendHeartRoot, ".opencode/agents");
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith(".md")) continue;
      const id = name.replace(/\.md$/, "");
      const text = fs.readFileSync(path.join(dir, name), "utf8");
      const mode = text.match(/^mode:\s*(\S+)/m)?.[1];
      if (mode === "subagent") continue;
      if (text.match(/^hidden:\s*true/m)) continue;
      names.add(id);
    }
  } catch {
    // ignore
  }
  return [...names].sort();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function unwrapData(res) {
  if (res == null) return null;
  if (typeof res === "object" && "data" in res) return res.data;
  return res;
}

function messageInfo(entry) {
  if (!entry || typeof entry !== "object") return null;
  return entry.info && typeof entry.info === "object" ? entry.info : entry;
}

function messageText(entry) {
  const parts = entry?.parts ?? entry?.info?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => p && (p.type === "text" || typeof p.text === "string"))
    .map((p) => String(p.text || ""))
    .join("\n");
}

/**
 * ???????????????agent??????????????
 * OpenCode Zen/Web ??????????????? agent?restore ??????
 */
async function guessPromptBarAgent(client, sessionID) {
  if (!sessionID || typeof client.session?.messages !== "function") return null;
  try {
    const res = await client.session.messages({
      path: { id: sessionID },
    });
    if (res && typeof res === "object" && res.error) return null;
    const data = unwrapData(res);
    const list = Array.isArray(data) ? data : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const info = messageInfo(list[i]);
      if (!info || info.role !== "user" || !info.agent) continue;
      const text = messageText(list[i]);
      if (text.includes("[blend-heart] ??Agent")) continue;
      return String(info.agent);
    }
  } catch {
    // ignore
  }
  return null;
}

/** Tab ??????????primary agent ????????????*/
async function listCycleAgents(client, blendHeartRoot) {
  try {
    if (typeof client.app?.agents === "function") {
      const res = await client.app.agents();
      if (!(res && typeof res === "object" && res.error)) {
        const list = unwrapData(res);
        if (Array.isArray(list) && list.length) {
          const names = list
            .filter(
              (a) =>
                a &&
                a.mode !== "subagent" &&
                a.hidden !== true &&
                typeof a.name === "string",
            )
            .map((a) => a.name);
          if (names.length) return names;
        }
      }
    }
  } catch {
    // ignore
  }
  return blendHeartRoot ? listSwitchableAgents(blendHeartRoot) : ["build", "plan"];
}

async function executeTuiCommand(client, command) {
  /**
   * OpenCode ?????anomalyco/opencode @dev??
   *
   * 1) ??????TUI??
   *    POST /tui/publish
   *      { type: "tui.command.execute", properties: { command: "agent.cycle" } }
   *    packages/tui/src/app.tsx: event.on("tui.command.execute") keymap.dispatchCommand
   *    agent.cycle run: local.agent.move(1)   // Tab ??
   *    agent.cycle.reverse: local.agent.move(-1)
   *
   * 2) ???? POST /tui/execute-command alias ??????
   *    { command: "agent_cycle" } ?? "agent.cycle"
   *    "agent.cycle" ??undefined????
   *    ?handlers/tui.ts commandAliases.agent_cycle
   *
   * 3) /tui/set-agent / tui.agent.set?PR #17040 ????schema ???
   *
   * 4) OpenCode Zen?packages/app???? tui.command.execute
   *    ??????keybind?agent.cycle = mod+. local.agent.move(1)
   *    ?use-composer-commands.tsx????? publish ??Zen ???
   */
  const legacy = command.replace(/\./g, "_"); // agent.cycle agent_cycle
  const attempts = [
    () =>
      client.tui?.publish?.({
        body: {
          type: "tui.command.execute",
          properties: { command },
        },
      }),
    () =>
      client.tui?.publish?.({
        type: "tui.command.execute",
        properties: { command },
      }),
    () => client.tui?.executeCommand?.({ body: { command: legacy } }),
    () => client.tui?.executeCommand?.({ command: legacy }),
  ];
  let lastErr = null;
  for (const run of attempts) {
    try {
      const res = await run();
      if (res && typeof res === "object" && res.error) {
        lastErr = JSON.stringify(res.error);
        continue;
      }
      return { ok: true, error: null };
    } catch (e) {
      lastErr = String(e?.message || e);
    }
  }
  return { ok: false, error: lastErr };
}

/** @type {boolean | null} */
let powershellAvailableCache = null;

/**
 * 公司策略可能禁用 PowerShell：一次性探测并缓存，避免每次切 Agent 都
 * 尝试 spawn powershell.exe（EPERM / 策略告警），不可用时按键兜底直接跳过。
 */
async function isPowerShellAvailable() {
  if (powershellAvailableCache !== null) return powershellAvailableCache;
  try {
    await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", "$PSVersionTable.PSVersion.Major"],
      { windowsHide: true, timeout: 3000 },
    );
    powershellAvailableCache = true;
  } catch {
    powershellAvailableCache = false;
  }
  return powershellAvailableCache;
}

/**
 * Zen TUI ??????user32 keybd_event ?? mod+.?Ctrl+. agent.cycle
 * ???packages/app/.../use-composer-commands.tsx keybind: "mod+."
 *
 * ??????????permission ??????????????????
 * ?? permission.replied / session.idle?????????????
 */
async function simulateZenAgentCycleKeys(steps, reverse = false) {
  if (process.platform !== "win32" || steps <= 0) {
    return { ok: false, error: "skip keys" };
  }
  if (!(await isPowerShellAvailable())) {
    return { ok: false, error: "powershell unavailable (policy: skip keys)" };
  }
  const n = Math.floor(steps);
  const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class BhWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  public const uint KEYUP = 0x0002;
  public const byte VK_CONTROL = 0x11;
  public const byte VK_SHIFT = 0x10;
  public const byte VK_OEM_PERIOD = 0xBE; // .
}
"@
$proc = Get-Process | Where-Object {
  $_.MainWindowHandle -ne 0 -and (
    $_.ProcessName -match 'opencode|OpenCode' -or
    $_.MainWindowTitle -match 'OpenCode|opencode'
  )
} | Select-Object -First 1
if ($proc) {
  [void][BhWin]::ShowWindow($proc.MainWindowHandle, 9)
  [void][BhWin]::SetForegroundWindow($proc.MainWindowHandle)
  Start-Sleep -Milliseconds 150
}
for ($i = 0; $i -lt ${n}; $i++) {
  [BhWin]::keybd_event([BhWin]::VK_CONTROL, 0, 0, [UIntPtr]::Zero)
  if (${reverse ? "$true" : "$false"}) {
    [BhWin]::keybd_event([BhWin]::VK_SHIFT, 0, 0, [UIntPtr]::Zero)
  }
  [BhWin]::keybd_event([BhWin]::VK_OEM_PERIOD, 0, 0, [UIntPtr]::Zero)
  [BhWin]::keybd_event([BhWin]::VK_OEM_PERIOD, 0, [BhWin]::KEYUP, [UIntPtr]::Zero)
  if (${reverse ? "$true" : "$false"}) {
    [BhWin]::keybd_event([BhWin]::VK_SHIFT, 0, [BhWin]::KEYUP, [UIntPtr]::Zero)
  }
  [BhWin]::keybd_event([BhWin]::VK_CONTROL, 0, [BhWin]::KEYUP, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 70
}
`.trim();
  try {
    await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", ps],
      { windowsHide: true, timeout: 12000 },
    );
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}

function resolveUiMode() {
  const env = String(process.env.BH_AGENT_UI || "").toLowerCase();
  if (env === "api" || env === "keys" || env === "both") return env;
  // Windows Zen：只靠延后 Ctrl+. 时常左下角不同步；默认 both（API cycle + 按键兜底）
  return process.platform === "win32" ? "both" : "api";
}

/** @type {Map<string, { fromAgent: string, agent: string, ordered: string[], done: boolean }>} */
const pendingPromptBarSync = new Map();

/**
 * ???? permission ?? / session idle ????????????????
 * @param {{ sessionID: string, fromAgent: string, agent: string, ordered: string[] }} entry
 */
export function queuePromptBarSync(entry) {
  if (!entry?.sessionID || !entry.fromAgent || !entry.agent) return;
  const prev = pendingPromptBarSync.get(entry.sessionID);
  // 目标变了就覆盖；已完成的旧同步不能挡住新的切 Agent
  if (prev && !prev.done && prev.agent === entry.agent) return;
  pendingPromptBarSync.set(entry.sessionID, {
    fromAgent: entry.fromAgent,
    agent: entry.agent,
    ordered: Array.isArray(entry.ordered) ? entry.ordered : [],
    done: false,
  });
}

/**
 * ??????????????permission.replied / session.idle ????
 */
export async function flushPromptBarSync(client, sessionID, reason = "") {
  const p = pendingPromptBarSync.get(sessionID);
  if (!p || p.done) return { ok: false, skipped: true, reason };
  if (p.fromAgent === p.agent) {
    p.done = true;
    return { ok: true, skipped: true, reason: "already-target" };
  }
  p.done = true;
  const result = await cyclePromptBarAgent(
    client,
    p.fromAgent,
    p.agent,
    p.ordered,
  );
  if (!result.ok) {
    // ???? idle/permission ???
    p.done = false;
  }
  return {
    ok: result.ok,
    skipped: false,
    reason,
    method: result.method,
    error: result.error,
    steps: result.steps,
  };
}

/**
 * ???????? fromAgent ?? target????cycle?
 * @param {any} client
 * @param {string} fromAgent
 * @param {string} target
 * @param {string[]} ordered
 * @param {{ deferKeys?: boolean }} [opts] deferKeys=true keys ??????
 */
async function cyclePromptBarAgent(client, fromAgent, target, ordered, opts = {}) {
  if (!fromAgent || !target || fromAgent === target) {
    return { ok: fromAgent === target, steps: 0, error: null, method: null };
  }
  const fromIdx = ordered.indexOf(fromAgent);
  const toIdx = ordered.indexOf(target);
  if (fromIdx < 0 || toIdx < 0) {
    return {
      ok: false,
      steps: 0,
      error: `cycle ??${fromIdx < 0 ? fromAgent : target}{ordered.join(",")})`,
      method: null,
    };
  }
  const forward = (toIdx - fromIdx + ordered.length) % ordered.length;
  const backward = (fromIdx - toIdx + ordered.length) % ordered.length;
  const reverse = backward < forward;
  const n = reverse ? backward : forward;
  const cycleCommand = reverse ? "agent.cycle.reverse" : "agent.cycle";
  const mode = resolveUiMode();
  const notes = [];

  if (mode === "api" || mode === "both") {
    for (let i = 0; i < n; i++) {
      const r = await executeTuiCommand(client, cycleCommand);
      if (!r.ok) {
        return {
          ok: false,
          steps: i,
          error: r.error || "tui agent.cycle failed",
          method: `tui.publish ${cycleCommand}`,
        };
      }
      await sleep(40);
    }
    notes.push(`api:${cycleCommand}?${n}`);
  }

  if (mode === "keys" || mode === "both") {
    if (opts.deferKeys) {
      notes.push(`keys:deferred?${n}`);
    } else {
      const r = await simulateZenAgentCycleKeys(n, reverse);
      if (!r.ok && mode === "keys") {
        return {
          ok: false,
          steps: 0,
          error: r.error || "keybd_event failed",
          method: reverse ? "keybd_event Ctrl+Shift+." : "keybd_event Ctrl+.",
        };
      }
      if (r.ok) {
        notes.push(`keys:${reverse ? "Ctrl+Shift+." : "Ctrl+."}?${n}`);
      }
    }
  }

  return {
    ok: true,
    steps: n,
    error: null,
    method: notes.join("+") || null,
  };
}

/**
 * ??Agent????????????????
 *
 * UI ???? cyclePromptBarAgent ????
 * - ?? TUI?tui.publish agent.cycle Tab
 * - OpenCode Zen?? set-agent?Windows SendKeys ?? Ctrl+.
 * - /tui/set-agent ??
 *
 * ?????V2 /api/session/:id/agent + session.prompt(noReply)
 * ??bh-session-welcome pin message.agent????????? Build
 *
 * @param {any} client
 * @param {string} agentName
 * @param {{ sessionID?: string, serverUrl?: string|URL, blendHeartRoot?: string, fromAgent?: string, allowCycle?: boolean }} [opts]
 *        allowCycle 默认 true；开题强制 bh-welcome 时应 false——禁止 Tab/Ctrl+. 瞎循环（猜错 fromAgent 会落到随机 Pack Agent）
 * @returns {Promise<{ ok: boolean, uiSynced: boolean, method: string|null, error: string|null, steps: string[] }>}
 */
/**
 * 从 SDK client 兜底解析 server base URL（插件 reload 后 serverUrl 可能为空）。
 * V1 client 内部是 hey-api client（_client.getConfig().baseUrl）。
 */
/** 持久化“真实 server base URL”，跨 reload 保留（reload 后 client baseUrl 会退化到 4096）。 */
function persistServerBase(root, url) {
  try {
    if (root && url) {
      fs.writeFileSync(path.join(root, ".opencode", "bh-server-base.txt"), String(url));
    }
  } catch {
    // ignore
  }
}

function readPersistedServerBase(root) {
  try {
    if (!root) return "";
    return fs.readFileSync(path.join(root, ".opencode", "bh-server-base.txt"), "utf8").trim();
  } catch {
    return "";
  }
}

function resolveClientBaseUrl(client) {
  try {
    const inner = client?._client;
    if (typeof inner?.getConfig === "function") {
      const cfg = inner.getConfig();
      const b = cfg && typeof cfg.baseUrl === "string" ? cfg.baseUrl : "";
      if (b) return String(b).replace(/\/$/, "");
    }
  } catch {
    // ignore
  }
  // SDK v2 createOpencodeClient：raw client 挂在 client.client
  try {
    const raw = client?.client;
    if (typeof raw?.getConfig === "function") {
      const cfg = raw.getConfig();
      const b = cfg && typeof cfg.baseUrl === "string" ? cfg.baseUrl : "";
      if (b) return String(b).replace(/\/$/, "");
    }
  } catch {
    // ignore
  }
  try {
    if (typeof client?.getConfig === "function") {
      const cfg = client.getConfig();
      const b = cfg && typeof cfg.baseUrl === "string" ? cfg.baseUrl : "";
      if (b) return String(b).replace(/\/$/, "");
    }
  } catch {
    // ignore
  }
  const direct = client?._baseUrl || client?.baseUrl || "";
  return direct ? String(direct).replace(/\/$/, "") : "";
}

export async function switchPrimaryAgent(client, agentName, opts = {}) {
  if (!agentName || !client) {
    return {
      ok: false,
      uiSynced: false,
      method: null,
      error: "missing client/agent",
      steps: [],
    };
  }

  const steps = [];
  const errors = [];
  let uiSynced = false;
  let sessionBound = false;
  let method = null;

  const clientBase = resolveClientBaseUrl(client);
  const explicitBase =
    opts.serverUrl != null ? String(opts.serverUrl).replace(/\/$/, "") : "";
  if (clientBase && explicitBase && clientBase !== explicitBase) {
    persistServerBase(opts.blendHeartRoot, clientBase);
  }
  const persistedBase = readPersistedServerBase(opts.blendHeartRoot);
  const base =
    process.env.BH_OPENCODE_SERVER_URL || clientBase || explicitBase || process.env.OPENCODE_SERVER_URL || persistedBase || "";

  try {
    if (opts.blendHeartRoot) {
      let rawCfg = "";
      let innerCfg = "";
      let clientCfg = "";
      try {
        if (typeof client?.client?.getConfig === "function")
          clientCfg = String(client.client.getConfig()?.baseUrl || "");
      } catch {}
      try {
        if (typeof client?._client?.getConfig === "function")
          innerCfg = String(client._client.getConfig()?.baseUrl || "");
      } catch {}
      try {
        if (typeof client?.getConfig === "function")
          rawCfg = String(client.getConfig()?.baseUrl || "");
      } catch {}
      const sessionProto =
        client?.session?.constructor?.name || "no-session";
      const hasSwitchAgent =
        typeof client?.session?.switchAgent === "function" ? "yes" : "no";
      let fullCfg = "";
      try {
        if (typeof client?._client?.getConfig === "function")
          fullCfg = JSON.stringify(client._client.getConfig());
      } catch {}
      const envUrl = process.env.OPENCODE_SERVER_URL || "";
      fs.appendFileSync(
        path.join(opts.blendHeartRoot, ".opencode", "bh-switch-debug.log"),
        `${new Date().toISOString()} switch=${agentName} clientBase=${clientBase || ""} explicitBase=${explicitBase || ""} base=${base || ""} sid=${opts.sessionID || ""} _baseUrl=${client?._baseUrl || ""} baseUrl=${client?.baseUrl || ""} clientCfg=${clientCfg} innerCfg=${innerCfg} rawCfg=${rawCfg} session=${sessionProto} hasSwitchAgent=${hasSwitchAgent} envUrl=${envUrl} fullCfg=${fullCfg}\n`,
      );
    }
  } catch {
    // ignore
  }

  // 0) 直接设 Agent（优先于 Tab/Ctrl+. 循环 —— 循环依赖 fromAgent，猜错会切到其他 Pack 的错误位）
  if (base) {
    try {
      const res = await fetch(`${base}/tui/set-agent`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: agentName }),
      });
      const text = await res.text().catch(() => "");
      const ct = String(
        res.headers?.get?.("content-type") ||
          res.headers?.["content-type"] ||
          "",
      ).toLowerCase();
      const isJson =
        ct.includes("application/json") ||
        (text.trim().startsWith("{") && text.trim().endsWith("}"));
      if (res.ok && isJson) {
        uiSynced = true;
        method = "POST /tui/set-agent";
        steps.push(`ui: ${method} ${res.status}`);
      } else {
        errors.push(
          `/tui/set-agent ${res.status} ${ct || "no-json"} ${text.slice(0, 120)}`,
        );
        steps.push(`ui: /tui/set-agent failed ${res.status} (not-json)`);
      }
    } catch (e) {
      errors.push(`/tui/set-agent: ${String(e?.message || e)}`);
      steps.push("ui: /tui/set-agent threw");
    }
  }

  if (!uiSynced && typeof client.tui?.setAgent === "function") {
    for (const [label, payload] of [
      ["tui.setAgent.name", { name: agentName }],
      ["tui.setAgent.body", { body: { name: agentName } }],
    ]) {
      try {
        const res = await client.tui.setAgent(payload);
        if (res && typeof res === "object" && res.error) {
          errors.push(`${label}: ${JSON.stringify(res.error)}`);
          continue;
        }
        uiSynced = true;
        method = label;
        steps.push(`ui: ${label} ok`);
        break;
      } catch (e) {
        errors.push(`${label}: ${String(e?.message || e)}`);
      }
    }
  }

  // 1) 会话绑定（优先 SDK V2，确保后续 provider 回合用目标 Agent）
  if (
    opts.sessionID &&
    typeof client.session?.switchAgent === "function"
  ) {
    try {
      const res = await client.session.switchAgent({
        sessionID: opts.sessionID,
        agent: agentName,
      });
      if (res && typeof res === "object" && res.error) {
        errors.push(`client.session.switchAgent: ${JSON.stringify(res.error)}`);
        steps.push("session: SDK switchAgent failed");
      } else {
        sessionBound = true;
        if (!method) method = "client.session.switchAgent";
        steps.push("session: SDK switchAgent ok");
      }
    } catch (e) {
      errors.push(`client.session.switchAgent: ${String(e?.message || e)}`);
      steps.push("session: SDK switchAgent threw");
    }
  }

  if (!sessionBound && opts.sessionID && base) {
    try {
      const res = await fetch(
        `${base}/api/session/${encodeURIComponent(opts.sessionID)}/agent`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ agent: agentName }),
        },
      );
      const text = await res.text().catch(() => "");
      if (res.ok || res.status === 204) {
        sessionBound = true;
        if (!method) method = "POST /api/session/.../agent";
        steps.push(`session: V2 switchAgent ${res.status}`);
      } else {
        errors.push(`V2 switchAgent ${res.status} ${text.slice(0, 160)}`);
        steps.push(`session: V2 switchAgent failed ${res.status}`);
      }
    } catch (e) {
      errors.push(`V2 switchAgent: ${String(e?.message || e)}`);
      steps.push("session: V2 switchAgent threw");
    }
  }

  // 2) 仅当直接设 Agent 失败时，才回退 Tab/Ctrl+. 循环
  //    allowCycle===false：开题用，宁可左下角暂时不对，也绝不瞎 cycle 到随机 Agent
  if (!uiSynced && opts.allowCycle === false) {
    steps.push("ui: skip cycle（allowCycle=false，仅 set-agent / session bind）");
  } else if (!uiSynced) {
    const ordered = await listCycleAgents(client, opts.blendHeartRoot);
    const fromAgent =
      opts.fromAgent || (await guessPromptBarAgent(client, opts.sessionID));
    steps.push(
      `ui: fallback cycle guess bar=${fromAgent || "?"} → ${agentName} order=${ordered.join(",")}`,
    );

    if (!fromAgent) {
      errors.push("无法猜测当前 Agent，跳过 agent.cycle");
      steps.push("ui: skip cycle（无 fromAgent）");
    } else if (fromAgent === agentName) {
      uiSynced = true;
      method = method || "already-on-target";
      steps.push(`ui: already ${agentName}`);
    } else {
      const mode = resolveUiMode();
      const deferKeys = mode === "keys" || mode === "both";
      const cycled = await cyclePromptBarAgent(
        client,
        fromAgent,
        agentName,
        ordered,
        { deferKeys },
      );
      // both：API cycle 已成功时不再排队按键兜底，避免 flushPromptBarSync 二次 cycle 导致跳错 Agent
      const apiSynced = cycled.ok && mode === "both";
      if (deferKeys && opts.sessionID && !apiSynced) {
        queuePromptBarSync({
          sessionID: opts.sessionID,
          fromAgent,
          agent: agentName,
          ordered,
        });
        steps.push(
          `ui: keys queued，permission.replied / session.idle 后再同步`,
        );
      }
      if (cycled.ok) {
        if (mode === "keys") {
          method = cycled.method || "keys:deferred";
        } else {
          uiSynced = true;
          method = cycled.method || `agent.cycle×${cycled.steps}`;
        }
        steps.push(`ui: ${method} (${fromAgent}→${agentName})`);
      } else {
        errors.push(cycled.error || "agent.cycle failed");
        steps.push(`ui: agent.cycle failed after ${cycled.steps}`);
      }
    }
  }

  const ok = uiSynced || sessionBound;
  if (!ok) {
    return {
      ok: false,
      uiSynced: false,
      method: null,
      error:
        errors.join(" | ") ||
        "无法切换主 Agent（set-agent / cycle 均失败）",
      steps,
    };
  }

  return {
    ok: true,
    uiSynced,
    method,
    error: uiSynced
      ? null
      : "会话已绑定 Agent，但 UI 左下角可能未同步（可再 Tab 或重试 bh_switch_agent）",
    steps,
  };
}
