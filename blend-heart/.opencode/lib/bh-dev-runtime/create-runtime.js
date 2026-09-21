/**
 * create-runtime.js — bh-dev-runtime 装配入口
 *
 * 一级：插件常驻（opencode.json 不管）。
 * 二级共用（任意 Pack，配置驱动）：
 *   registry/system-capabilities + packs/<id>/system-capabilities.yaml
 *     → proximity / compaction / weak_continuation
 * Pack 独有（仅 active_pack=bh-dev-assist）：
 *   topic tools；门禁/开工纪律由提示词约束（无 YAML 硬开关）
 * 共用能力引擎在 lib/ 顶层：bh-agents-proximity · bh-compaction-preserve-runtime ·
 *   bh-continuation-manager · bh-user-notify
 */

import { tool } from "@opencode-ai/plugin";
import { resolvePlatformEffective } from "../bh-platform-lib.js";
import { resolveSessionPack } from "../bh-pack-mount-lib.js";
import { switchPrimaryAgent } from "../bh-route-lib.js";
import {
  loadContinuationPolicy,
  isAutoNudgeText,
  isIncomplete,
  partsText,
  NUDGE_MARKER,
} from "../bh-continuation-lib.js";
import { createTopicStageManager } from "./topic-stage-manager.js";
import { createContinuationManager } from "../bh-continuation-manager.js";
import {
  createAgentsProximityInjector,
  extractToolFilePath,
} from "../bh-agents-proximity.js";
import { createCompactionPreserve } from "../bh-compaction-preserve-runtime.js";
import { notifyUserVisible } from "../bh-user-notify.js";
import { RUN_DISCIPLINE_BLOCK } from "../../../tools/bh-batch-runner/opencode-completion-lib.mjs";
import fs from "node:fs";
import path from "node:path";

/** @param {any} statusProp */
function isBusyStatus(statusProp) {
  if (statusProp == null) return false;
  if (typeof statusProp === "string") {
    return statusProp.toLowerCase() === "busy";
  }
  if (typeof statusProp === "object") {
    const t = String(statusProp.type || statusProp.status || "").toLowerCase();
    return t === "busy";
  }
  return false;
}

/**
 * 装配完整运行时。
 *
 * @param {{
 *   root: string,           // blend-heart 仓库根（含 config/、.opencode/）
 *   client?: any,           // OpenCode SDK client；无则切 agent / 续跑 / 后台不可用
 *   serverUrl?: string|URL, // 切 agent 时可选，走 HTTP 回退
 * }} input
 * @returns {{
 *   managers: object,
 *   tools: Record<string, any>,
 *   hooks: Record<string, Function>,
 *   dispose: () => void,
 *   runtimeEnabled: boolean,
 *   continuationEnabled?: boolean,
 *   proximityAgents?: boolean,
 *   compactionPreserveEnabled?: boolean,
 * }}
 */
export function createRuntime(input) {
  const { root, client, serverUrl } = input;

  /** 任务执行规范真源（维护页编辑；代码注入系统提示词） */
  const BATCH_EXECUTION_STANDARDS_REL = "control/batch/execution-standards.md";

  /** @returns {string} */
  function batchExecutionStandardsText() {
    try {
      return fs.readFileSync(path.join(root, BATCH_EXECUTION_STANDARDS_REL), "utf8");
    } catch {
      return "";
    }
  }

  // 按会话解析 Pack 与能力（替换旧全局 active_pack）
  const sessionPack = (sessionID) => resolveSessionPack(root, sessionID);
  const sessionPlatform = (sessionID) =>
    resolvePlatformEffective(root, sessionPack(sessionID) || "");
  const capFor = (sessionID, name) =>
    sessionPlatform(sessionID).effective?.[name] === true;
  // 控制层时序全局（Pack 只覆盖 nudge 文案/agent，不覆盖时序）
  const baseContinuationPolicy = loadContinuationPolicy(root, "");
  const sessionNudge = (sessionID) =>
    loadContinuationPolicy(root, sessionPack(sessionID) || "").nudge;

  const continuation = createContinuationManager({
    idleDebounceMs: baseContinuationPolicy.idle_debounce_ms,
    cooldownMs: baseContinuationPolicy.cooldown_ms,
    maxNudges: baseContinuationPolicy.max_nudges_per_session,
  });
  const topicStage = createTopicStageManager(root);
  const agentsProximity = createAgentsProximityInjector({
    blendHeartRoot: root,
    enabled: true,
  });
  const compactionPreserve = createCompactionPreserve({
    blendHeartRoot: root,
    client,
  });
  const managers = {
    topicStage,
    continuation,
    agentsProximity,
    compactionPreserve,
  };

  /** Pack 独有门禁：bh_runtime_* 仅 bh-dev-assist 会话可用（按会话判定） */
  const isAssistSession = (sessionID) => sessionPack(sessionID) === "bh-dev-assist";

  /** @type {Record<string, any>} */
  const tools = {};
  /** @type {Record<string, any>} */
  const hooks = {};

  function disposeAll() {
    continuation.dispose();
    agentsProximity.dispose();
    compactionPreserve.dispose();
  }

  function registerContinuationStopTool() {
    tools.bh_continuation_stop = tool({
      description:
        "立刻停止本会话弱催办（钉死 stop）。不改业务阶段；真人再发言（若开启 clear_on_user_message）或开工后才恢复。",
      args: {},
      async execute(_args, ctx) {
        const sid = ctx.sessionID;
        if (!sid) {
          return {
            title: "bh_continuation_stop",
            output: "无 sessionID，无法钉死停止旗标。",
          };
        }
        continuation.stop(sid);
        return {
          title: "stopped",
          output: [
            "好，先停催，不再自动弱催办。",
            `session=\`${sid}\` 已设 stop。`,
            baseContinuationPolicy.clear_on_user_message
              ? "真人再打字后会解除 stop（自动催办消息不算）。"
              : "需显式开工/clear 后才会恢复弱催办。",
          ].join("\n"),
          metadata: { sessionID: sid, stopped: true },
        };
      },
    });
    // 兼容旧名（assist 文档仍可能写 bh_runtime_stop）
    tools.bh_runtime_stop = tools.bh_continuation_stop;
  }

  /**
   * @param {{ event: any }} input
   */
  async function handleSharedEvent({ event }) {
    if (!event) return;
    const sid = event.properties?.sessionID;

    if (sid && capFor(sid, "compaction_preserve")) {
      await compactionPreserve.onEvent({ event });
    }

    if (event.type === "session.deleted") {
      if (sid) {
        agentsProximity.clearSession(sid);
        continuation.clear(sid);
      }
      return;
    }

    // ready：听 busy（仅武装；催办仍只走 session.idle）
    if (event.type === "session.status" || event.type === "session.updated") {
      const status =
        event.properties?.status ?? event.properties?.info?.status;
      if (sid && isBusyStatus(status)) {
        continuation.markBusy(sid);
      }
      return;
    }

    if (event.type !== "session.idle") return;
    if (!sid || !client) return;
    if (!capFor(sid, "weak_continuation")) return;
    if (continuation.isStopped(sid)) return;

    const nudge = sessionNudge(sid);
    continuation.onIdleDebounced(sid, async () => {
      if (continuation.isStopped(sid)) return false;
      if (!(await isIncomplete(client, sid, baseContinuationPolicy.incomplete))) {
        return false;
      }

      const parts = [
        {
          type: "text",
          text: String(nudge.message || NUDGE_MARKER),
        },
      ];
      /** @type {any} */
      const body = { parts };
      if (nudge.agent) {
        body.agent = nudge.agent;
      }

      try {
        await client.session.prompt({
          path: { id: sid },
          body,
        });
        return true;
      } catch {
        return false;
      }
    });
  }

  /**
   * 真人消息可 reset stop；并武装 ready（无 session.status 时的回退）。
   * auto 催办忽略。
   */
  async function handleChatMessage(input, output) {
    const sessionID = input?.sessionID;
    if (!sessionID) return;
    if (!capFor(sessionID, "weak_continuation")) return;
    const text =
      partsText(output?.parts) ||
      partsText(input?.parts) ||
      String(output?.message?.content || input?.message?.content || "");
    if (!text || isAutoNudgeText(text)) return;
    if (output?.message?.synthetic === true || input?.synthetic === true) {
      return;
    }
    // 真人开口 ≈ 即将 busy：武装 ready（status 事件缺失时仍可催）
    continuation.markBusy(sessionID);
    if (
      baseContinuationPolicy.clear_on_user_message &&
      continuation.isStopped(sessionID)
    ) {
      continuation.reset(sessionID);
    }
  }

  function mountSharedPlatformHooks() {
    hooks["tool.execute.after"] = async (input, output) => {
      const toolName = String(input?.tool || input?.name || "").toLowerCase();
      const track = new Set([
        "read",
        "edit",
        "write",
        "apply_patch",
        "applypatch",
        "multiedit",
      ]);
      if (
        !track.has(toolName) &&
        !toolName.includes("read") &&
        !toolName.includes("edit") &&
        toolName !== "write"
      ) {
        return;
      }
      const filePath = extractToolFilePath(input, output);
      if (!filePath) return;
      const sessionID =
        input?.sessionID || input?.session?.id || output?.sessionID || "";
      if (sessionID && !capFor(sessionID, "proximity_agents")) return;
      const result = agentsProximity.processFilePath(sessionID, filePath);
      if (!result.injected || !result.snippet) return;
      if (output && typeof output === "object") {
        if (typeof output.output === "string") {
          output.output = `${output.output}${result.snippet}`;
        } else if (typeof output.content === "string") {
          output.content = `${output.content}${result.snippet}`;
        } else if (output.output == null) {
          output.output = result.snippet.trim();
        }
      }
      const pathLabel = result.displayPath || result.agentsPath || "";
      await notifyUserVisible(client, {
        title: "已加载邻近 AGENTS.md",
        message: pathLabel,
        variant: "info",
        duration: 5000,
        sessionID: sessionID || undefined,
        chatNotice: true,
      });
    };

    hooks["experimental.session.compacting"] = async (input, output) => {
      if (!capFor(input?.sessionID, "compaction_preserve")) return;
      return compactionPreserve.onCompacting(input, output);
    };
    hooks["experimental.compaction.autocontinue"] = async (input, output) => {
      if (!capFor(input?.sessionID, "compaction_preserve")) return;
      return compactionPreserve.onAutocontinue(input, output);
    };

    // 任务执行规范：代码注入系统提示词。
    // 主通道：runner 经官方 POST /session/:id/message 的 system 字段追加到系统提示词末尾（每条消息都带）。
    // 兜底通道：会话消息含【无人值守约束】标记时向最新 user 文本追加规则（不新建消息对象，避免被运行时丢弃；
    // system.transform 在 1.18.19 已知静默丢弃 mutations）。检测到官方 system 通道已注入则跳过，避免双份。
    hooks["experimental.chat.messages.transform"] = async (input, output) => {
      try {
        const messages = Array.isArray(output?.messages) ? output.messages : [];
        if (!messages.length) return;
        const marker = "【无人值守约束】";
        const hasMarker = messages.some((m) =>
          (Array.isArray(m?.parts) ? m.parts : []).some(
            (p) => p?.type === "text" && String(p.text || "").includes(marker),
          ),
        );
        if (!hasMarker) return;
        const rules = [batchExecutionStandardsText().trim(), RUN_DISCIPLINE_BLOCK]
          .filter(Boolean)
          .join("\n\n");
        if (!rules) return;
        const injectedMark = "【bh-batch-execution-standards-injected】";
        // 直接向最新一条 user 文本消息追加规则（不新建消息对象，避免被运行时丢弃）
        for (let i = messages.length - 1; i >= 0; i--) {
          const m = messages[i];
          if (m?.info?.role !== "user") continue;
          // 官方 system 通道已生效（runner 发消息时带 system）→ 跳过文本兜底
          if (String(m.info?.system || "").includes(marker)) return;
          const parts = Array.isArray(m.parts) ? m.parts : [];
          for (let j = parts.length - 1; j >= 0; j--) {
            const p = parts[j];
            if (p?.type === "text") {
              if (String(p.text || "").includes(injectedMark)) return;
              p.text = `${String(p.text || "")}\n\n${injectedMark} 任务执行规范与运行纪律（系统级，不得违反）：\n${rules}`;
              return;
            }
          }
        }
      } catch {
        /* 注入失败不影响模型调用 */
      }
    };

    registerContinuationStopTool();

    hooks.event = handleSharedEvent;
    hooks["chat.message"] = handleChatMessage;
  }

  // ========== Tools：角色 / 开工 / 停手 ==========

  /**
   * 按 agent_status.stage 把主 Agent 切到 bh-plan 或 bh-build。
   * 开题后、人改 stage 后、压缩恢复后都可调用。
   */
  tools.bh_runtime_ensure_role = tool({
    description:
      "按当前 topic 的 agent_status.stage 切换到 bh-plan（规划）或 bh-build（执行）。开题后、阶段变化后调用。",
    args: {
      topic: tool.schema
        .string()
        .optional()
        .describe("题名；默认最新 bh-dev-assist topic"),
    },
    async execute(args, ctx) {
      const resolved = managers.topicStage.resolveTopic(args.topic);
      if (!resolved) {
        return {
          title: "bh_runtime_ensure_role",
          output: "无 active topic。请先 node tools/topic/bh-topic-init.mjs …",
        };
      }
      const status = managers.topicStage.readStatus(resolved.dir);
      const stage = status?.stage || "align";
      const agent = managers.topicStage.roleForStage(stage);
      // 同步 next_agent 到盘，压缩保全等可读
      managers.topicStage.writeStatus(resolved.dir, { next_agent: agent });

      let switchResult = { ok: false, method: null };
      if (client) {
        switchResult = await switchPrimaryAgent(client, agent, {
          sessionID: ctx.sessionID,
          serverUrl,
          blendHeartRoot: root,
        });
      }

      return {
        title: `role:${agent}`,
        output: [
          `topic=\`${resolved.topic}\` stage=\`${stage}\` → agent=\`${agent}\``,
          switchResult.ok
            ? `已切换（method=${switchResult.method}）`
            : "未能自动切换；请手动 Tab 到对应 Agent，或再调 bh_switch_agent。",
        ].join("\n"),
        metadata: {
          topic: resolved.topic,
          stage,
          agent,
          switched: switchResult.ok,
        },
      };
    },
  });

  /**
   * 人批准计划后开工：校验产物完整性 + plan.md 待办 → stage=execute → 切 bh-build。
   * 与命令 `/bh-dev-assist-start-work` 同语义；成功时清掉该会话的 stop 旗标。
   */
  tools.bh_runtime_start_work = tool({
    description:
      "日常开发 Pack：计划已批准后开工；校验澄清确认、spec/plan（含每系统 specs/plans）、plan 待办，写 stage=execute、切 bh-build（对照 /bh-dev-assist-start-work）。",
    args: {
      topic: tool.schema.string().optional().describe("题名；默认最新 topic"),
      force: tool.schema
        .boolean()
        .optional()
        .describe("仅跳过 approved 阶段检查；产物完整性仍校验（慎用）"),
    },
    async execute(args, ctx) {
      const result = managers.topicStage.ensureStartWork({
        topic: args.topic,
        force: Boolean(args.force),
      });
      if (!result.ok) {
        return {
          title: "bh_runtime_start_work",
          output: `拒绝：${result.error}`,
          metadata: result,
        };
      }

      // 开工即允许弱续跑再次生效
      if (ctx.sessionID) continuation.clear(ctx.sessionID);

      let switchResult = { ok: false, method: null };
      if (client) {
        switchResult = await switchPrimaryAgent(client, "bh-build", {
          sessionID: ctx.sessionID,
          serverUrl,
          blendHeartRoot: root,
        });
      }

      return {
        title: "start-work:bh-build",
        output: [
          `已开工：topic=\`${result.topic}\` stage=execute → \`bh-build\``,
          switchResult.ok
            ? `已切换（method=${switchResult.method}）`
            : "请手动切到 bh-build 或调用 bh_switch_agent。",
          "按 plan.md 待办一工一系统推进。",
        ].join("\n"),
        metadata: { ...result, switched: switchResult.ok },
      };
    },
  });

  /**
   * 立刻钉死本会话弱催办（不改 stage）。
   * 注册见 mountSharedPlatformHooks → bh_continuation_stop（及兼容别名）。
   */

  // ========== Hooks：tool.execute.before（门禁）==========

  /**
   * 工具执行前拦截：工人 Agent 禁止再开 task（防递归分包）。
   * 规划阶段改业务文件：由提示词约束，此处不硬拦。
   */
  hooks["tool.execute.before"] = async (input, output) => {
    const toolName = String(input?.tool || input?.name || "").toLowerCase();
    const agent = String(
      input?.agent || input?.message?.agent || output?.agent || "",
    );
    const sessionID = input?.sessionID;

    // Pack 门禁：bh_runtime_* 只在 bh-dev-assist 会话可用
    if (
      (toolName === "bh_runtime_ensure_role" ||
        toolName === "bh_runtime_start_work" ||
        toolName === "bh_runtime_stop") &&
      !isAssistSession(sessionID)
    ) {
      throw new Error(
        `[bh-dev-runtime] ${toolName} 仅 bh-dev-assist 会话可用（当前 Pack 非 bh-dev-assist）。`,
      );
    }

    // 工人只回短结论给编排，不得再 spawn task
    if (
      (toolName === "task" || toolName.endsWith(":task")) &&
      managers.topicStage.isWorkerAgent(agent)
    ) {
      throw new Error(
        `[bh-dev-runtime] 工人 \`${agent}\` 禁止再开 task。回短结论给 bh-build。`,
      );
    }
  };

  // ========== Hooks：event / chat.message / 二级共用 ==========
  // 弱催办 + 邻近 AGENTS + 压缩保全 均在 mountSharedPlatformHooks
  mountSharedPlatformHooks();

  const baselinePlatform = resolvePlatformEffective(root, "");
  return {
    managers,
    tools,
    hooks,
    dispose: disposeAll,
    // 工具始终注册；bh_runtime_* 按会话门禁（tool.execute.before）
    runtimeEnabled: true,
    continuationEnabled: baselinePlatform.effective.weak_continuation === true,
    weakContinuationCap: baselinePlatform.effective.weak_continuation === true,
    proximityAgents: baselinePlatform.effective.proximity_agents === true,
    compactionPreserveEnabled:
      baselinePlatform.effective.compaction_preserve === true,
    platform: baselinePlatform,
    continuationPolicy: baseContinuationPolicy,
  };
}
