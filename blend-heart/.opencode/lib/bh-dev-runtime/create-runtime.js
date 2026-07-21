/**
 * create-runtime.js — bh-dev-runtime 装配入口
 *
 * 职责：
 *   把「配置 → managers → tools → hooks」装成一套可挂到 OpenCode 插件的运行时。
 *   插件入口 `plugins/bh-dev-runtime.js` 只负责拿到 client/root，真正逻辑都在本文件。
 *
 * 启用条件：
 *   - `config/bh-dev-assist.yaml` 里 `runtime.enabled` 不为 false
 *   - 且当前 `user.active_pack === bh-dev-assist`
 *   其它 Pack 仍会加载本插件，但返回空 tools/hooks（no-op），避免误伤。
 *
 * 能力切片（与设计文档对应）：
 *   ① plan/build 门禁 + ensure_role / start_work / stop
 *   ② 弱续跑（session.idle 轻 nudge，默认关）
 *   ③ Background 子会话 + 纯 sleep 空等拦截（默认关）
 *   + 邻近 AGENTS.md 注入、压缩保全/恢复（features 开关）
 *
 * 对外返回：
 *   { cfg, managers, tools, hooks, dispose, runtimeEnabled, …开关位 }
 */

import fs from "node:fs";
import { tool } from "@opencode-ai/plugin";
import { loadBhDevAssistConfig, isFeatureEnabled } from "../bh-dev-assist-config.mjs";
import { switchPrimaryAgent } from "../bh-route-lib.js";
import { createTopicStageManager, PLAN_STAGES } from "./topic-stage-manager.js";
import {
  createContinuationManager,
  NUDGE_MARKER,
} from "./continuation-manager.js";
import {
  createBackgroundManager,
  isPureSleepBash,
} from "./background-manager.js";
import {
  createAgentsProximityInjector,
  extractToolFilePath,
} from "./agents-proximity.js";
import { createCompactionPreserve } from "./compaction-preserve.js";

/**
 * 装配完整运行时。
 *
 * @param {{
 *   root: string,           // blend-heart 仓库根（含 config/、.opencode/）
 *   client?: any,           // OpenCode SDK client；无则切 agent / 续跑 / 后台不可用
 *   serverUrl?: string|URL, // 切 agent 时可选，走 HTTP 回退
 * }} input
 * @returns {{
 *   cfg: object,
 *   managers: object,
 *   tools: Record<string, any>,
 *   hooks: Record<string, Function>,
 *   dispose: () => void,
 *   runtimeEnabled: boolean,
 *   continuationEnabled?: boolean,
 *   backgroundEnabled?: boolean,
 *   proximityAgents?: boolean,
 *   compactionPreserveEnabled?: boolean,
 * }}
 */
export function createRuntime(input) {
  const { root, client, serverUrl } = input;

  // —— 1. 配置 + 各 manager（即使 runtime 关也会创建，便于 dispose / 测试）——
  const cfg = loadBhDevAssistConfig(root);
  const continuation = createContinuationManager(root);
  const background = createBackgroundManager({ client, root });
  // 邻近 AGENTS：gates.proximity_agents !== false 即开（默认开）
  const proximityAgents = cfg.runtime?.gates?.proximity_agents !== false;
  const topicStage = createTopicStageManager(root);
  const agentsProximity = createAgentsProximityInjector({
    blendHeartRoot: root,
    enabled: proximityAgents,
  });
  const compactionPreserve = createCompactionPreserve({
    topicStage,
    client,
    switchPrimaryAgent,
    serverUrl,
    root,
  });
  const managers = {
    topicStage,
    continuation,
    background,
    agentsProximity,
    compactionPreserve,
  };

  // 总开关：yaml + 当前 Pack 必须是 bh-dev-assist
  const runtimeEnabled =
    cfg.runtime?.enabled !== false && managers.topicStage.isPackActive();

  const gates = cfg.runtime?.gates || {};
  // align/plan/approved 阶段禁止改业务文件（只允许 design-docs）
  const intentBlock = gates.intent_block_edits !== false;
  // start_work 是否要求 stage 已到 approved（可用 force 跳过）
  const requireApproval = gates.require_approval !== false;
  // 弱续跑 / Background 默认关，需显式 enabled: true
  const continuationEnabled = cfg.runtime?.continuation?.enabled === true;
  const backgroundEnabled = cfg.runtime?.background?.enabled === true;
  // 压缩保全走 features.compaction_preserve（默认开）
  const compactionPreserveEnabled = isFeatureEnabled(cfg, "compaction_preserve");

  /** @type {Record<string, any>} 注册给 OpenCode 的 tool 表 */
  const tools = {};
  /** @type {Record<string, any>} 注册给 OpenCode 的 hook 表 */
  const hooks = {};

  /** 释放定时器 / 内存账本（插件卸载或测试 teardown） */
  function disposeAll() {
    continuation.dispose();
    background.dispose();
    agentsProximity.dispose();
    compactionPreserve.dispose();
  }

  // Pack 未激活或 runtime 关闭：不注册任何 tool/hook，避免其它 Pack 被门禁误伤
  if (!runtimeEnabled) {
    return {
      cfg,
      managers,
      tools,
      hooks,
      dispose: disposeAll,
      runtimeEnabled: false,
      continuationEnabled: false,
      backgroundEnabled: false,
    };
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
          output: "无 active topic。请先 node scripts/bh-topic-init.mjs …",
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
   * 与命令 `/bh-start-work` 同语义；成功时清掉该会话的 stop 旗标。
   */
  tools.bh_runtime_start_work = tool({
    description:
      "计划已批准后开工：校验澄清确认、spec/plan（含每系统 specs/plans）、plan 待办，写 stage=execute、切 bh-build（对照 /bh-start-work）。",
    args: {
      topic: tool.schema.string().optional().describe("题名；默认最新 topic"),
      force: tool.schema
        .boolean()
        .optional()
        .describe("仅跳过 approved 阶段检查；产物完整性仍校验（慎用）"),
    },
    async execute(args, ctx) {
      // 门禁：未 force 时，stage 须已在 approved 或执行链上
      if (requireApproval && !args.force) {
        const resolved = managers.topicStage.resolveTopic(args.topic);
        const stage = resolved
          ? managers.topicStage.readStatus(resolved.dir)?.stage
          : null;
        if (
          stage &&
          !["approved", "execute", "verify", "deliver"].includes(String(stage))
        ) {
          return {
            title: "bh_runtime_start_work",
            output: `拒绝：stage=${stage}。请人批准后把 stage 写成 approved，或打 /bh-start-work。`,
          };
        }
      }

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
   * 立刻钉死本会话弱续跑（不改 stage）。
   * 人说「继续」或再调 start_work 才会 clear 旗标。
   */
  tools.bh_runtime_stop = tool({
    description:
      "立刻停止本会话弱续跑 / 自动推进（对照 /bh-stop）。不改 stage；人再说继续或 /bh-start-work 再清旗标。",
    args: {},
    async execute(_args, ctx) {
      const sid = ctx.sessionID;
      if (!sid) {
        return {
          title: "bh_runtime_stop",
          output: "无 sessionID，无法钉死停止旗标；请仍口头停手。",
        };
      }
      continuation.stop(sid);
      return {
        title: "stopped",
        output: [
          "好，先停手，不再自动续跑。",
          `session=\`${sid}\` 已设 stop 旗标。`,
          "再说「继续」或 `/bh-start-work` / `bh_runtime_start_work` 后才会恢复弱续跑。",
        ].join("\n"),
        metadata: { sessionID: sid, stopped: true },
      };
    },
  });

  // ========== Tools：Background（仅 background.enabled 时注册）==========

  if (backgroundEnabled) {
    /** 开子会话跑长任务；完成后 parent-wake 注入父会话 */
    tools.bh_runtime_bg_launch = tool({
      description:
        "启动后台子会话（Background）。完成后会唤醒父会话；有活跃后台时禁止纯 sleep 空等。",
      args: {
        prompt: tool.schema.string().describe("交给子会话的任务说明"),
        agent: tool.schema
          .string()
          .optional()
          .describe("子会话 agent，默认 bh-build"),
        title: tool.schema.string().optional().describe("子会话标题"),
      },
      async execute(args, ctx) {
        const result = await background.launch({
          parentSessionID: ctx.sessionID,
          prompt: args.prompt,
          agent: args.agent,
          title: args.title,
        });
        if (!result.ok) {
          return {
            title: "bg_launch_failed",
            output: `启动失败：${result.error}`,
            metadata: result,
          };
        }
        return {
          title: `bg:${result.taskId}`,
          output: [
            `已启动后台 task=\`${result.taskId}\` child=\`${result.childSessionID}\``,
            "完成后会注入父会话提醒。勿用 sleep 空等；用 `bh_runtime_bg_status` 查看。",
          ].join("\n"),
          metadata: result,
        };
      },
    });

    /** 查内存账本（进程内；重启即空） */
    tools.bh_runtime_bg_status = tool({
      description: "列出本运行时后台任务账本（id/status/摘要）。",
      args: {
        task_id: tool.schema.string().optional().describe("可选：单个 task id"),
      },
      async execute(args) {
        if (args.task_id) {
          const t = background.get(args.task_id);
          if (!t) {
            return {
              title: "bg_status",
              output: `未知 task：${args.task_id}`,
            };
          }
          return {
            title: `bg:${t.id}`,
            output: JSON.stringify(t, null, 2),
            metadata: t,
          };
        }
        const all = background.list();
        return {
          title: "bg_status",
          output: all.length
            ? JSON.stringify(all, null, 2)
            : "（无后台任务）",
          metadata: { count: all.length },
        };
      },
    });

    /** 取消任务并尝试唤醒父会话 */
    tools.bh_runtime_bg_cancel = tool({
      description: "取消后台任务并尝试唤醒父会话。",
      args: {
        task_id: tool.schema.string().describe("task id"),
      },
      async execute(args) {
        const result = await background.cancel(args.task_id);
        return {
          title: "bg_cancel",
          output: result.ok
            ? `已取消 ${args.task_id}`
            : `失败：${result.error}`,
          metadata: result,
        };
      },
    });
  }

  // ========== Hooks：tool.execute.before（门禁）==========

  /**
   * 工具执行前拦截：
   *   1) 工人 Agent 禁止再开 task（防递归分包）
   *   2) 有后台/待唤醒时禁止纯 sleep 空等
   *   3) PLAN_STAGES 下禁止改非 design-docs 业务文件
   */
  hooks["tool.execute.before"] = async (input, output) => {
    const toolName = String(input?.tool || input?.name || "").toLowerCase();
    const agent = String(
      input?.agent || input?.message?.agent || output?.agent || "",
    );
    const args = input?.args || input?.parameters || {};

    // 工人只回短结论给编排，不得再 spawn task
    if (
      (toolName === "task" || toolName.endsWith(":task")) &&
      managers.topicStage.isWorkerAgent(agent)
    ) {
      throw new Error(
        `[bh-dev-runtime] 工人 \`${agent}\` 禁止再开 task。回短结论给 bh-build。`,
      );
    }

    // Background 活跃时拦截「纯 sleep N」式空等
    if (
      backgroundEnabled &&
      background.shouldBlockSleep() &&
      (toolName === "bash" || toolName === "shell" || toolName.includes("bash"))
    ) {
      const cmd = String(args.command || args.cmd || args.script || "");
      if (isPureSleepBash(cmd)) {
        throw new Error(
          `[bh-dev-runtime] 有后台任务或待唤醒时禁止纯 sleep 空等。用 bh_runtime_bg_status 等待 parent-wake。`,
        );
      }
    }

    if (!intentBlock) return;

    // 只盯编辑类工具
    const editTools = new Set([
      "edit",
      "write",
      "apply_patch",
      "applypatch",
      "multiedit",
    ]);
    if (
      !editTools.has(toolName) &&
      !toolName.includes("edit") &&
      toolName !== "write"
    ) {
      return;
    }

    const resolved = managers.topicStage.resolveTopic();
    if (!resolved) return;
    const status = managers.topicStage.readStatus(resolved.dir);
    const stage = String(status?.stage || "align");
    // 仅 align/plan/approved 阶段拦业务改写
    if (!PLAN_STAGES.has(stage)) return;

    const candidates = [
      args.filePath,
      args.path,
      args.file,
      args.filepath,
      ...(Array.isArray(args.files) ? args.files : []),
    ]
      .filter(Boolean)
      .map(String);

    for (const p of candidates) {
      if (!managers.topicStage.isDesignDocsPath(p)) {
        throw new Error(
          `[bh-dev-runtime] stage=${stage}：禁止改业务文件 \`${p}\`。先对齐意图/写 plan，或 /bh-start-work 后再改。`,
        );
      }
    }
  };

  // ========== Hooks：event（压缩 / 后台 idle / 弱续跑）==========

  hooks.event = async ({ event }) => {
    if (!event) return;

    // 压缩后的 session.compacted 等走保全模块
    if (compactionPreserveEnabled) {
      await compactionPreserve.onEvent({ event });
    }

    // 会话删除：清邻近 AGENTS 注入缓存
    if (event.type === "session.deleted") {
      const sid = event.properties?.sessionID;
      if (sid) agentsProximity.clearSession(sid);
    }

    // 子会话 idle → 视为后台任务完成候选
    if (backgroundEnabled && event.type === "session.idle") {
      const sid = event.properties?.sessionID;
      if (sid) background.onChildIdle(sid);
    }

    // —— 弱续跑：idle 防抖后若仍有未勾待办则 prompt 一记 ——
    if (!continuationEnabled) return;
    if (event.type !== "session.idle") return;
    const sessionID = event.properties?.sessionID;
    if (!sessionID || !client) return;
    if (continuation.isStopped(sessionID)) return;

    continuation.onIdleDebounced(sessionID, async () => {
      if (continuation.isStopped(sessionID)) return;
      const resolved = managers.topicStage.resolveTopic();
      if (!resolved) return;
      const status = managers.topicStage.readStatus(resolved.dir);
      const stage = status?.stage || "";
      let planText = "";
      try {
        const planFile = managers.topicStage.planPath(resolved.dir);
        if (fs.existsSync(planFile)) {
          planText = fs.readFileSync(planFile, "utf8");
        }
      } catch {
        return;
      }
      if (!continuation.shouldNudge({ stage, planText })) return;

      const openTodos = (planText.match(/^-\s*\[\s\]/gm) || []).length;
      const body = {
        parts: [
          {
            type: "text",
            text: [
              NUDGE_MARKER,
              `topic=\`${resolved.topic}\` stage=\`${stage}\` 仍有 ${openTodos} 条未勾待办。`,
              "请继续按 plan.md 推进；完成后勾选。人要停用 `/bh-stop` 或 `bh_runtime_stop`。",
            ].join("\n"),
          },
        ],
        agent: "bh-build",
      };

      try {
        await client.session.prompt({
          path: { id: sessionID },
          body,
        });
      } catch {
        // 会话已关 / 权限问题：静默忽略，下次 idle 再试
      }
    });
  };

  // ========== Hooks：tool.execute.after（邻近 AGENTS）==========

  if (proximityAgents) {
    /**
     * 读/写文件后，若路径附近有 AGENTS.md，则追加一小段到 tool output（每会话每文件只一次）。
     * 跳过 blend-heart 根 AGENTS.md（宿主上下文已有）。
     */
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
      const result = agentsProximity.processFilePath(sessionID, filePath);
      if (!result.injected || !result.snippet) return;
      // 尽量挂到 output.output / content，供模型下一轮看到
      if (output && typeof output === "object") {
        if (typeof output.output === "string") {
          output.output = `${output.output}${result.snippet}`;
        } else if (typeof output.content === "string") {
          output.content = `${output.content}${result.snippet}`;
        } else if (output.output == null) {
          output.output = result.snippet.trim();
        }
      }
    };
  }

  // ========== Hooks：压缩实验面 ==========

  if (compactionPreserveEnabled) {
    // 压缩前：写 checkpoint + 推 context + toast
    hooks["experimental.session.compacting"] = compactionPreserve.onCompacting;
    // 压缩后自动续：切角色 + 注入防失忆恢复提示
    hooks["experimental.compaction.autocontinue"] =
      compactionPreserve.onAutocontinue;
  }

  return {
    cfg,
    managers,
    tools,
    hooks,
    dispose: disposeAll,
    runtimeEnabled: true,
    continuationEnabled,
    backgroundEnabled,
    proximityAgents,
    compactionPreserveEnabled,
  };
}
