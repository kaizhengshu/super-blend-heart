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
} from "./bh-pack-mount-lib.js";
import {
  checkTopic,
  listTopicsNewestFirst,
  parseContinueChoice,
  isContinueMenuChoice,
  buildContinueAskMessage,
  CONTRACT_FILE,
} from "./bh-topic-contract-lib.js";

export { readActivePack, parseContinueChoice, isContinueMenuChoice, buildContinueAskMessage };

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
 * 开题可选 Pack：packs.yaml ∩ user.enabled_packs（enabled 空则全列）。
 * @param {string} blendHeartRoot
 * @returns {Route[]}
 */
export function listOpenRouteChoices(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  const { user } = loadPackConfig(root);
  const enabled = Array.isArray(user?.enabled_packs)
    ? user.enabled_packs.map(String)
    : [];
  return Object.values(buildRoutesFromPacks(root))
    .filter((r) => enabled.length === 0 || enabled.includes(r.packId))
    .sort((a, b) =>
      String(a.id).localeCompare(String(b.id), undefined, { numeric: true }),
    );
}

/**
 * 读本机 `config/project_map.md` 表行，供开题口播（不编造系统）。
 * 开场固定格式：完整五列表（系统/路径/角色/技术栈/探索指南）。
 * @param {string} [blendHeartRoot]
 * @returns {{ ok: boolean, markdown: string, rows: Array<{id:string,path:string,role:string,stack:string,guide:string}> }}
 */
export function summarizeProjectMap(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  const file = path.join(root, "config/project_map.md");
  if (!fs.existsSync(file)) {
    return {
      ok: false,
      rows: [],
      markdown:
        "（未找到 `config/project_map.md`。可按 `docs/howto/登记-业务系统.md` 从 example 复制后填写。）",
    };
  }
  const text = fs.readFileSync(file, "utf8");
  /** @type {Array<{id:string,path:string,role:string,stack:string,guide:string}>} */
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(
      /^\|\s*([a-z][a-z0-9-]*)\s*\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|/,
    );
    if (!m) continue;
    const id = m[1];
    if (id === "系统" || id === "系统ID") continue;
    rows.push({
      id,
      path: String(m[2] || "").trim() || "-",
      role: String(m[3] || "").trim() || "-",
      stack: String(m[4] || "").trim() || "-",
      guide: String(m[5] || "").trim() || "-",
    });
  }
  if (!rows.length) {
    return {
      ok: false,
      rows: [],
      markdown:
        "（`project_map.md` 里还没有系统行。登记后再开题，或先选聊聊小改。）",
    };
  }
  const lines = [
    "| 系统 | 路径 | 角色 | 技术栈 | 探索指南 |",
    "|------|------|------|--------|----------|",
    ...rows.map(
      (r) => `| ${r.id} | ${r.path} | ${r.role} | ${r.stack} | ${r.guide} |`,
    ),
  ];
  return { ok: true, rows, markdown: lines.join("\n") };
}

function extraAliases(packId) {
  if (packId === "chat") {
    return ["0", "free", "随便聊聊", "小改", "bh-chat"];
  }
  if (packId === "bh-dev-assist") {
    return ["1", "default", "devorch", "日常开发", "开发助手"];
  }
  if (packId === "bmad") {
    return ["2", "bmad-try", "bmadtry"];
  }
  if (packId === "superpowers") {
    return ["3", "superpowers-try", "sp"];
  }
  return [];
}

/** 短 alias（含纯数字）只允许全等，避免 `c1`.includes(`1`) 误匹配 */
function aliasMatches(normalized, alias) {
  if (!alias) return false;
  if (normalized === alias) return true;
  if (/^\d+$/.test(alias) || alias.length <= 2) return false;
  return normalized.includes(alias);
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
  if (fs.existsSync(path.join(directory, "config/packs.yaml"))) return directory;
  const parent = path.dirname(directory);
  if (fs.existsSync(path.join(parent, "config/packs.yaml"))) return parent;
  return directory;
}

/** Production host plugins (mount + welcome + bh-dev-assist runtime). */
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
 * OpenCode `question` 选项规格：供界面列出 label + description。
 * @param {string} [blendHeartRoot]
 */
export function buildRouteQuestionSpec(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  /** @type {Array<{label:string,description:string}>} */
  const options = [];

  const continues = listTopicsNewestFirst(root, { limit: 1 });
  options.push({
    label: "c",
    description: continues.length
      ? "继续已有任务 — 选后再发任务 ID 或题目录路径"
      : "继续已有任务 — 选后再发任务 ID 或路径（当前列表可能为空）",
  });

  for (const r of listOpenRouteChoices(root)) {
    options.push({
      label: String(r.id),
      description: String(r.label || r.packId).slice(0, 120),
    });
  }

  return {
    header: "这趟怎么干",
    question: "请选择这趟怎么干：",
    multiple: false,
    custom: true,
    options,
  };
}

/**
 * 用户可见开场正文真源：`registry/welcome-boot.md`。
 * @param {string} [blendHeartRoot]
 * @returns {string}
 */
export function loadWelcomeBootMarkdown(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  const file = path.join(root, "registry/welcome-boot.md");
  try {
    const text = fs.readFileSync(file, "utf8").trim();
    if (text) return text;
  } catch {
    // fall through
  }
  return [
    "# 融核智能助手",
    "",
    "你好，我是 **融核智能助手**（blend-heart 开题引导）。",
    "",
    "请发送 `/bh-start-topic`，或回复 `c` / `0` / `1` / `2` / `3` 选择这趟怎么干。",
  ].join("\n");
}

/**
 * Zen 上应立刻可见的开场白（助手气泡优先照抄这段）。
 * @param {string} [blendHeartRoot]
 */
export function buildWelcomeVisibleText(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  const boot = loadWelcomeBootMarkdown(root);
  const mapSummary = summarizeProjectMap(root);
  return [
    boot,
    "",
    "系统表就这些：",
    "",
    mapSummary.markdown,
  ].join("\n");
}

/**
 * 启动口播：固定开场格式（问好 → 系统表就这些 → 一次 question）。
 * @param {string} [blendHeartRoot]
 */
export function buildSpokenBootInstruction(blendHeartRoot) {
  const root = blendHeartRoot || process.cwd();
  const visible = buildWelcomeVisibleText(root);
  const q = buildRouteQuestionSpec(root);
  const optionLines = q.options
    .map((o) => `  - label=\`${o.label}\` description=${o.description}`)
    .join("\n");
  return [
    "【开题 · 固定格式 · 执行后停 · 勿扮 bh-chat】",
    "开场必须严格按下面对用户说的固定格式输出（可微调标点，勿加多余段落/箭头提示）。",
    "正文须包含「融核智能助手」与「/bh-start-topic」（来自 registry/welcome-boot.md）。",
    "选定前勿调 bh_choose_route / bh_switch_agent；只调一次 question。",
    "禁止长推理：先原样输出对用户正文，再调 question，然后停。",
    "",
    "## 对用户输出（照抄结构）",
    "",
    visible,
    "",
    "（表后立刻调用 question，不要再写长说明。）",
    "",
    "## question 参数",
    `header: ${q.header}`,
    `question: ${q.question}`,
    "multiple: false",
    "custom: true",
    "options:",
    optionLines,
    "",
    "## 人选后（不对开场改格式）",
    "回 c → 请发任务 ID/路径再 bh_choose_route；回 0–3 → 立刻 bh_choose_route。",
    "选完后反馈选了什么 + 要/确认需求，再按 Pack 往下。",
    "勿输出「开始」；勿评论切 Agent。",
  ].join("\n");
}


export function applyContinueTopic(blendHeartRoot, continueText) {
  const hit = parseContinueChoice(blendHeartRoot, continueText);
  if (!hit) return null;

  const prev = readActivePack(blendHeartRoot);
  const routeResult = applyPackRoute(blendHeartRoot, hit.workflow);
  const check = checkTopic(blendHeartRoot, {
    topic: path.basename(hit.dir),
    workflow: hit.workflow,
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
    packId: hit.workflow,
    agent: routeResult.agent,
    topic: hit.topic,
    task_id: hit.task_id,
    continue_id: hit.continue_id,
    dir: hit.dir,
    rel: hit.rel,
    contract: contractRel,
    check_ok: check.ok,
    check_errors: check.errors,
    entry: routeResult.entry,
    entry_type: routeResult.entry_type,
    note: routeResult.note,
  };
}

export function buildContinueAppliedMessage(result) {
  const pack = result.active_pack || result.packId;
  const agent = result.agent || "build";
  const lines = [
    "# 续跑已接上",
    "",
    `你已接上任务：**${result.topic}**（\`${result.task_id}\`）。`,
    `- **Pack**：\`${pack}\`（此前 \`${result.previous_pack || "?"}\`）`,
    `- **主 Agent**：\`${agent}\``,
    `- **契约**：\`${result.contract}\``,
    "",
    "## 对人必说（简体中文）",
    "1. 反馈：已接上哪题、走哪条 Pack。",
    "2. 先看进度（read 契约 / agent_status），用一两句说明当前到哪。",
    "3. 请人确认：这趟还要完成什么；若题里已有目标，复述后请回「对/确认」或修正。",
    "4. 确认后按该 Pack **自动往下推进**，不要让人猜下一步。",
    "",
    "## 工具侧（勿对用户念）",
    `- 勿再调 bh_choose_route；左下角不是 \`${agent}\` 时再 bh_switch_agent。`,
    `- 需要时 read \`${result.contract}\`。`,
  ];
  if (!result.check_ok && result.check_errors?.length) {
    lines.push("", "检查提示：");
    for (const e of result.check_errors) {
      lines.push(`- [${e.code}] ${e.message}`);
    }
  }
  return lines.join("\n");
}


export function buildRouteAppliedMessage(result) {
  const pack = result.active_pack || result.packId;
  const agent = result.agent || "build";
  const label = result.label || pack;
  const lines = [
    "# 开题选择已应用",
    "",
    `用户已选好 Pack：**${label}**（\`active_pack=${pack}\`）。`,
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
    "## 对人必说（简体中文 · 按序）",
    `1. **反馈选择**：你已选好「${label}」，接下来走 \`${agent}\`。`,
    "2. **对齐需求**（二选一）：",
    "   - 本会话尚无实质需求 → 请人用几句话说：要做什么、改哪个系统、做到什么算完成；并说明说完就往下带。",
    "   - 选 Pack 前已说过需求 → 复述要点，请回「对/确认」或直接改；确认后往下带。",
    "3. **确认后自动推进**：按该 Pack 开场（访谈/澄清/计划等），不要干等、不要空问「还有吗」。",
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
  const base =
    opts.serverUrl != null
      ? String(opts.serverUrl).replace(/\/$/, "")
      : client?._baseUrl ||
        client?.baseUrl ||
        process.env.OPENCODE_SERVER_URL ||
        "";
  const directory = opts.directory || "";

  const tryFetch = async (pathname) => {
    if (!base) return null;
    const url = new URL(pathname, base.endsWith("/") ? base : `${base}/`);
    if (directory) url.searchParams.set("directory", directory);
    const res = await fetch(url, { method: "POST" });
    if (!res.ok) throw new Error(`${pathname} HTTP ${res.status}`);
    return pathname;
  };

  for (const pathname of [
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
      await client.instance.dispose(
        directory ? { query: { directory } } : undefined,
      );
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
  return process.platform === "win32" ? "keys" : "api";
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
  const n = (toIdx - fromIdx + ordered.length) % ordered.length;
  const mode = resolveUiMode();
  const notes = [];

  if (mode === "api" || mode === "both") {
    for (let i = 0; i < n; i++) {
      const r = await executeTuiCommand(client, "agent.cycle");
      if (!r.ok) {
        return {
          ok: false,
          steps: i,
          error: r.error || "tui agent.cycle failed",
          method: "tui.publish agent.cycle",
        };
      }
      await sleep(40);
    }
    notes.push(`api:agent.cycle?${n}`);
  }

  if (mode === "keys" || mode === "both") {
    if (opts.deferKeys) {
      notes.push(`keys:deferred?${n}`);
    } else {
      const r = await simulateZenAgentCycleKeys(n, false);
      if (!r.ok && mode === "keys") {
        return {
          ok: false,
          steps: 0,
          error: r.error || "keybd_event failed",
          method: "keybd_event Ctrl+.",
        };
      }
      if (r.ok) notes.push(`keys:Ctrl+.?${n}`);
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
 * @param {{ sessionID?: string, serverUrl?: string|URL, blendHeartRoot?: string, fromAgent?: string }} [opts]
 * @returns {Promise<{ ok: boolean, uiSynced: boolean, method: string|null, error: string|null, steps: string[] }>}
 */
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

  const base =
    opts.serverUrl != null
      ? String(opts.serverUrl).replace(/\/$/, "")
      : client._baseUrl ||
        client.baseUrl ||
        process.env.OPENCODE_SERVER_URL ||
        "";

  // 0) 直接设 Agent（优先于 Tab/Ctrl+. 循环 —— 循环依赖 fromAgent，猜错会切到 BMAD 等错误位）
  if (base) {
    try {
      const res = await fetch(`${base}/tui/set-agent`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: agentName }),
      });
      const text = await res.text().catch(() => "");
      if (res.ok) {
        uiSynced = true;
        method = "POST /tui/set-agent";
        steps.push(`ui: ${method} ${res.status}`);
      } else {
        errors.push(`/tui/set-agent ${res.status} ${text.slice(0, 160)}`);
        steps.push(`ui: /tui/set-agent failed ${res.status}`);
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

  // 1) 会话绑定（不依赖 UI 循环）
  if (opts.sessionID && base) {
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

  // noReply 会往会话塞 synthetic 消息、抢输入区焦点 —— 仅在尚未绑定时作兜底
  // （启动自动「开始」前若先 noReply，Zen 上 appendPrompt 常会失败）
  if (
    !sessionBound &&
    opts.sessionID &&
    typeof client.session?.prompt === "function"
  ) {
    try {
      const res = await client.session.prompt({
        path: { id: opts.sessionID },
        body: {
          agent: agentName,
          noReply: true,
          parts: [
            {
              type: "text",
              text: `[blend-heart] 主 Agent → ${agentName}`,
              synthetic: true,
            },
          ],
        },
      });
      if (res && typeof res === "object" && res.error) {
        errors.push(`session.prompt(noReply): ${JSON.stringify(res.error)}`);
        steps.push("session: noReply failed");
      } else {
        sessionBound = true;
        if (!method) method = "session.prompt(noReply+agent)";
        steps.push("session: noReply+agent ok");
      }
    } catch (e) {
      errors.push(`session.prompt(noReply): ${String(e?.message || e)}`);
      steps.push("session: noReply threw");
    }
  } else if (!opts.sessionID) {
    steps.push("session: 无 sessionID，跳过 noReply");
  } else if (sessionBound) {
    steps.push("session: 已绑定，跳过 noReply（避免抢 TUI 焦点）");
  }

  // 2) 仅当直接设 Agent 失败时，才回退 Tab/Ctrl+. 循环
  if (!uiSynced) {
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
      if (deferKeys && opts.sessionID) {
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
