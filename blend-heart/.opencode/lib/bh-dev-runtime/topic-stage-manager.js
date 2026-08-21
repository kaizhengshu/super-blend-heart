/**
 * topic-stage-manager.js — Topic / Stage 真源（SSOT）
 *
 * 职责：
 *   读写题目录下的 `agent_status.json`、校验 `plan.md` 待办、按 stage 映射主 Agent，
 *   以及「开工」校验（ensureStartWork）。门禁里「当前题」默认取最新的 bh-dev-assist topic。
 *
 * 盘上约定（题目录，如 `design-docs/bh-dev-assist/<task_id>/`；人读题名在 task-topic.md）：
 *   - agent_status.json：stage / next_agent / active_system / …
 *   - plan.md：须含「## 待办」与 `- [ ]` / `- [x]` 勾选行，方可开工
 *   - 开工完整性：clarify 已确认 + spec.md + 每系统 specs/ + plans/
 *
 * Stage ↔ 角色：
 *   PLAN_STAGES  (align|plan|approved)     → bh-plan
 *   BUILD_STAGES (execute|verify|deliver|done) → bh-build
 *
 * 仅当 `readActivePack() === bh-dev-assist` 时，create-runtime 才启用重逻辑。
 */

import fs from "node:fs";
import path from "node:path";
import {
  listTopicsNewestFirst,
  findTopicDirectory,
  parseFrontmatterFile,
  CONTRACT_FILE,
} from "../bh-topic-contract-lib.js";
import { readActivePack } from "../bh-pack-mount-lib.js";

/** 本运行时绑定的 Pack id */
export const PACK_ID = "bh-dev-assist";

/**
 * 规划侧阶段：主 Agent 为 bh-plan（硬拦业务改写已撤，纪律靠提示词）。
 * `intent` 为旧 id，读盘兼容。
 */
export const PLAN_STAGES = new Set(["align", "intent", "plan", "approved"]);

/**
 * 执行侧阶段：主 Agent 为 bh-build；弱续跑只在 execute/verify 时 nudge。
 */
export const BUILD_STAGES = new Set([
  "execute",
  "verify",
  "deliver",
  "done",
]);

/**
 * 工人 Agent 名单：禁止再开 `task` 工具（防递归分包）。
 * 工人把短结论交回编排：research/design → bh-plan；execute → bh-build。
 */
const WORKER_AGENTS = new Set([
  "bh-worker-researcher",
  "bh-worker-analysis",
  "bh-worker-backend",
  "bh-worker-frontend",
  "bh-worker-gateway",
  "bh-worker-unittest",
  "bh-worker-validation",
]);

/**
 * 从 status / task-topic.md 解析涉及系统 ID 列表。
 * @param {string} topicDir
 * @param {Record<string, unknown>|null} [status]
 * @returns {string[]}
 */
export function resolveTopicSystems(topicDir, status = null) {
  const fromStatus = Array.isArray(status?.systems)
    ? status.systems.map(String).filter(Boolean)
    : [];
  if (fromStatus.length) return [...new Set(fromStatus)];

  const contractPath = path.join(topicDir, CONTRACT_FILE);
  if (fs.existsSync(contractPath)) {
    try {
      const parsed = parseFrontmatterFile(
        fs.readFileSync(contractPath, "utf8"),
      );
      const ids = Array.isArray(parsed?.meta?.system_ids)
        ? parsed.meta.system_ids.map(String).filter(Boolean)
        : [];
      if (ids.length) return [...new Set(ids)];
    } catch {
      // ignore
    }
  }
  return [];
}

/**
 * 开工前产物完整性：澄清已确认 + 总规格 + 每系统分规格/分计划。
 * @param {string} topicDir
 * @param {Record<string, unknown>|null} [status]
 * @returns {{ ok: boolean, missing: string[], systems: string[], errors: string[] }}
 */
export function assertTopicArtifacts(topicDir, status = null) {
  /** @type {string[]} */
  const missing = [];
  /** @type {string[]} */
  const errors = [];

  const st =
    status ||
    (() => {
      const f = path.join(topicDir, "agent_status.json");
      if (!fs.existsSync(f)) return null;
      try {
        return JSON.parse(fs.readFileSync(f, "utf8"));
      } catch {
        return null;
      }
    })();

  const requiredRoot = [CONTRACT_FILE, "clarify.md", "spec.md", "plan.md"];
  for (const name of requiredRoot) {
    if (!fs.existsSync(path.join(topicDir, name))) {
      missing.push(name);
    }
  }

  const clarifyPath = path.join(topicDir, "clarify.md");
  if (fs.existsSync(clarifyPath)) {
    const clarify = fs.readFileSync(clarifyPath, "utf8");
    // 「人确认」段落下须有已勾选的 - [x]
    const confirmed = /##\s*人确认[\s\S]*?-\s*\[[xX]\]/.test(clarify);
    if (!confirmed) {
      errors.push(
        "clarify.md「人确认」未勾选：须人在对话中点头后再勾，才能开工",
      );
    }
  }

  const systems = resolveTopicSystems(topicDir, st);
  if (!systems.length) {
    errors.push(
      "无法确定系统列表：请在 agent_status.systems 或 task-topic.md 的 system_ids 填写",
    );
  } else {
    for (const id of systems) {
      const specRel = `specs/${id}.md`;
      const planRel = `plans/${id}.md`;
      if (!fs.existsSync(path.join(topicDir, "specs", `${id}.md`))) {
        missing.push(specRel);
      }
      if (!fs.existsSync(path.join(topicDir, "plans", `${id}.md`))) {
        missing.push(planRel);
      }
    }
  }

  return {
    ok: missing.length === 0 && errors.length === 0,
    missing,
    systems,
    errors,
  };
}

/**
 * 创建 Topic/Stage 管理器（无定时器，无需特殊 dispose）。
 *
 * @param {string} blendHeartRoot blend-heart 根目录
 */
export function createTopicStageManager(blendHeartRoot) {
  /** 当前 user.active_pack 是否为本 Pack */
  function isPackActive() {
    return readActivePack(blendHeartRoot) === PACK_ID;
  }

  /**
   * 解析「当前题」目录。
   * - 传了 topicName：按题名 / task_id / 目录名查找（新式目录=task_id）
   * - 未传：在最新题列表里筛 pack_id=bh-dev-assist，取第一条
   *
   * @param {string} [topicName]
   * @returns {{ topic: string, dir: string } | null}
   */
  function resolveTopic(topicName) {
    if (topicName) {
      const found = findTopicDirectory(blendHeartRoot, topicName, PACK_ID);
      if (!found?.dir || !fs.existsSync(found.dir)) return null;
      return { topic: topicName, dir: found.dir };
    }
    const list = listTopicsNewestFirst(blendHeartRoot, { limit: 40 }).filter(
      (t) => t.pack_id === PACK_ID,
    );
    if (!list.length) return null;
    const top = list[0];
    return { topic: top.topic, dir: top.dir };
  }

  /** agent_status.json 绝对路径 */
  function statusPath(topicDir) {
    return path.join(topicDir, "agent_status.json");
  }

  /**
   * 读取状态；文件缺失或 JSON 坏则返回 null（调用方自行处理）。
   * @param {string} topicDir
   */
  function readStatus(topicDir) {
    const file = statusPath(topicDir);
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  }

  /**
   * 浅合并写回 agent_status.json；无文件时用默认骨架再 patch。
   * @param {string} topicDir
   * @param {Record<string, unknown>} patch
   */
  function writeStatus(topicDir, patch) {
    const file = statusPath(topicDir);
    const prev = readStatus(topicDir) || {
      pack_id: PACK_ID,
      topic: path.basename(topicDir),
      stage: "align",
      active_system: null,
      verify_retry: 0,
      next_agent: "bh-plan",
      notes: [],
    };
    const next = { ...prev, ...patch };
    fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    return next;
  }

  /** plan.md 路径 */
  function planPath(topicDir) {
    return path.join(topicDir, "plan.md");
  }

  /**
   * 开工前置：plan.md 须有「## 待办」标题，且至少一行 `- [ ]` / `- [x]`。
   * 注意：不用 `\b` 判断中文标题（CJK 后 word-boundary 行为不可靠）。
   * @param {string} topicDir
   */
  function planHasTodos(topicDir) {
    const file = planPath(topicDir);
    if (!fs.existsSync(file)) return false;
    const text = fs.readFileSync(file, "utf8");
    // Avoid \b after CJK — it does not behave as a word boundary.
    if (!/^##\s*待办(\s|$)/m.test(text)) return false;
    return /^-\s*\[[ xX]\]/m.test(text);
  }

  /**
   * stage → 主 Agent 名（plan 侧一律 bh-plan，含未知 stage 默认）。
   * @param {string} [stage]
   */
  function roleForStage(stage) {
    const s = String(stage || "align");
    if (BUILD_STAGES.has(s)) return "bh-build";
    return "bh-plan";
  }

  /**
   * 校验并进入 execute（写 stage + next_agent=bh-build）。
   * 失败返回 { ok:false, error }，成功返回 topic/dir/status/agent。
   *
   * @param {{ topic?: string, force?: boolean, skipArtifacts?: boolean }} [opts]
   *   force=true：跳过「须先 approved」
   *   skipArtifacts=true：跳过产物完整性（仅应急；默认仍校验）
   */
  function ensureStartWork(opts = {}) {
    const resolved = resolveTopic(opts.topic);
    if (!resolved) {
      return {
        ok: false,
        error: "无 bh-dev-assist topic；请先 bh-topic-init 开题",
      };
    }
    const status = readStatus(resolved.dir);
    if (!status) {
      return {
        ok: false,
        error: `缺少 agent_status.json：${resolved.dir}`,
        topic: resolved.topic,
        dir: resolved.dir,
      };
    }
    if (!planHasTodos(resolved.dir)) {
      return {
        ok: false,
        error: "plan.md 缺少「## 待办」或可勾选条目",
        topic: resolved.topic,
        dir: resolved.dir,
      };
    }

    if (!opts.skipArtifacts) {
      const artifacts = assertTopicArtifacts(resolved.dir, status);
      if (!artifacts.ok) {
        const lines = [
          "产物不完整，拒绝开工：",
          ...artifacts.errors.map((e) => `- ${e}`),
          ...artifacts.missing.map((m) => `- 缺少 ${m}`),
          artifacts.systems.length
            ? `涉及系统：${artifacts.systems.join(", ")}`
            : "",
          "请回规划补齐：澄清确认 → 每系统 specs/ + plans/，再批准后开工。",
        ].filter(Boolean);
        return {
          ok: false,
          error: lines.join("\n"),
          topic: resolved.topic,
          dir: resolved.dir,
          artifacts,
        };
      }
    }

    const stage = String(status.stage || "");
    // 允许：approved 首次开工，或已在 execute/verify/deliver 上重入
    if (
      !opts.force &&
      stage !== "approved" &&
      stage !== "execute" &&
      stage !== "verify" &&
      stage !== "deliver"
    ) {
      return {
        ok: false,
        error: `stage=${stage}，须先到 approved（人批准）再 /bh-dev-assist-start-work`,
        topic: resolved.topic,
        dir: resolved.dir,
        stage,
      };
    }
    const next = writeStatus(resolved.dir, {
      stage: "execute",
      next_agent: "bh-build",
    });
    return {
      ok: true,
      topic: resolved.topic,
      dir: resolved.dir,
      status: next,
      agent: "bh-build",
    };
  }

  /**
   * 是否规划产物路径（门禁白名单）。
   * 路径中含 design-docs 即视为可改；其余当业务文件拦截。
   * @param {string} filePath
   */
  function isDesignDocsPath(filePath) {
    const norm = String(filePath || "").replace(/\\/g, "/");
    return (
      norm.includes("/design-docs/") ||
      norm.includes("\\design-docs\\") ||
      /(^|\/)design-docs\//.test(norm)
    );
  }

  /**
   * 是否工人 Agent（禁止再开 task）。
   * @param {string} agentName
   */
  function isWorkerAgent(agentName) {
    return WORKER_AGENTS.has(String(agentName || ""));
  }

  return {
    isPackActive,
    resolveTopic,
    readStatus,
    writeStatus,
    planHasTodos,
    planPath,
    roleForStage,
    ensureStartWork,
    assertTopicArtifacts: (topicDir, st) =>
      assertTopicArtifacts(topicDir, st ?? readStatus(topicDir)),
    resolveTopicSystems: (topicDir, st) =>
      resolveTopicSystems(topicDir, st ?? readStatus(topicDir)),
    isDesignDocsPath,
    isWorkerAgent,
    WORKER_AGENTS,
  };
}
