/**
 * compaction-preserve.js — 上下文压缩保全 + 压缩后恢复（防失忆）
 *
 * 职责：
 *   压缩前（experimental.session.compacting）：
 *     - 把 topic/stage/未勾待办等写成题目录 `compaction-checkpoint.json`
 *     - 把续跑指针推进 output.context，供压缩摘要保留
 *     - TUI toast「正在压缩…」
 *   压缩后（experimental.compaction.autocontinue 或 session.compacted）：
 *     - 按 checkpoint / agent_status 切回 bh-plan 或 bh-build
 *     - 向会话注入恢复提示（禁止编造压缩前对话，强制先读盘）
 *     - toast 成功 / 警告 / 失败
 *
 * 明确不做的事：
 *   不还原被压缩掉的完整聊天历史；只恢复「角色 + 盘上指针 + 强制读盘 prompt」。
 *
 * 冷却：
 *   同一 session 在 RECOVERY_COOLDOWN_MS 内只 restore 一次，避免 autocontinue
 *   与 session.compacted 双通道重复注入。
 *
 * 开关：`features.compaction_preserve`（默认开）；由 create-runtime 决定是否挂 hook。
 */

import fs from "node:fs";
import path from "node:path";

/** 压缩前注入 context 的标记行 */
export const COMPACTION_MARKER = "[bh-dev-runtime] compaction-preserve";
/** 压缩后恢复 prompt 的标记行 */
export const RECOVERY_MARKER = "[bh-dev-runtime] compaction-restore";
/** 同一会话两次 restore 的最短间隔 */
const RECOVERY_COOLDOWN_MS = 20_000;

/**
 * @param {{
 *   topicStage: {
 *     resolveTopic: (topic?: string) => { topic: string, dir: string } | null,
 *     readStatus: (dir: string) => Record<string, unknown> | null,
 *     planPath: (dir: string) => string,
 *     roleForStage: (stage?: string) => string,
 *     writeStatus?: (dir: string, patch: Record<string, unknown>) => unknown,
 *   },
 *   client?: any,
 *   switchPrimaryAgent?: (client: any, agent: string, opts?: object) => Promise<any>,
 *   serverUrl?: string|URL,
 *   root?: string,
 * }} deps
 */
export function createCompactionPreserve(deps) {
  const { topicStage, client, switchPrimaryAgent, serverUrl, root } = deps;

  /**
   * 压缩瞬间的内存快照：sessionID → { topic, dir, agent, stage }
   * 优先于「最新 topic」猜测，避免多题时找错目录。
   */
  /** @type {Map<string, { topic: string, dir: string, agent: string, stage: string }>} */
  const sessionCheckpoints = new Map();
  /** sessionID → 上次 restore 成功/尝试时间 */
  /** @type {Map<string, number>} */
  const lastRecoveryAt = new Map();

  /**
   * TUI 提示；无 client.tui（无头/CI）则静默。
   * @param {{ title?: string, message: string, variant?: string, duration?: number }} opts
   */
  async function toast(opts) {
    if (!client?.tui?.showToast) return;
    try {
      await client.tui.showToast({
        body: {
          title: opts.title || "blend-heart",
          message: opts.message,
          variant: opts.variant || "info",
          duration: opts.duration ?? 8000,
        },
      });
    } catch {
      // ignore — headless / no TUI
    }
  }

  /** 题目录下 checkpoint 文件路径 */
  function checkpointPathFor(dir) {
    return path.join(dir, "compaction-checkpoint.json");
  }

  function readCheckpointFile(dir) {
    const file = checkpointPathFor(dir);
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  }

  /**
   * 压缩前：采盘 → 写 checkpoint → 拼 context 字符串。
   * 无 topic 时仍返回一段提示 context，避免压缩后完全空白。
   *
   * @param {string} [sessionID]
   * @returns {{ context: string, checkpointPath?: string, checkpoint?: object } | null}
   */
  function captureAndBuild(sessionID) {
    const resolved = topicStage.resolveTopic();
    if (!resolved) {
      return {
        context: [
          COMPACTION_MARKER,
          "无 active bh-dev-assist topic。压缩后请先确认开题产物路径，再继续。",
        ].join("\n"),
      };
    }

    const status = topicStage.readStatus(resolved.dir) || {};
    const stage = String(status.stage || "align");
    const agent = topicStage.roleForStage(stage);
    const planFile = topicStage.planPath(resolved.dir);
    let openTodos = [];
    let planHead = "";
    if (fs.existsSync(planFile)) {
      const plan = fs.readFileSync(planFile, "utf8");
      openTodos = [...plan.matchAll(/^-\s*\[\s\]\s*(.+)$/gm)].map((m) =>
        m[1].trim(),
      );
      // 计划头截断：给压缩摘要一点上下文，但不塞整份 plan
      const lines = plan.split(/\r?\n/).slice(0, 40);
      planHead = lines.join("\n").slice(0, 1500);
    }

    const checkpoint = {
      captured_at: new Date().toISOString(),
      sessionID: sessionID || null,
      topic: resolved.topic,
      dir: resolved.dir,
      stage,
      active_system: status.active_system ?? null,
      next_agent: agent,
      verify_retry: status.verify_retry ?? 0,
      open_todos: openTodos.slice(0, 40),
    };

    const checkpointPath = checkpointPathFor(resolved.dir);
    try {
      fs.writeFileSync(
        checkpointPath,
        `${JSON.stringify(checkpoint, null, 2)}\n`,
        "utf8",
      );
    } catch {
      // 写盘失败仍注入 context，至少压缩摘要里能看到指针
    }

    if (sessionID) {
      sessionCheckpoints.set(String(sessionID), {
        topic: resolved.topic,
        dir: resolved.dir,
        agent,
        stage,
      });
    }

    // 同步 next_agent 到 agent_status，与 ensure_role 一致
    if (typeof topicStage.writeStatus === "function") {
      try {
        topicStage.writeStatus(resolved.dir, { next_agent: agent });
      } catch {
        // ignore
      }
    }

    const context = [
      COMPACTION_MARKER,
      "压缩时请保留下列续跑指针（勿复述整段聊天）：",
      "",
      `## BH Topic`,
      `- topic: \`${resolved.topic}\``,
      `- dir: \`${resolved.dir}\``,
      `- stage: \`${stage}\``,
      `- active_system: \`${checkpoint.active_system}\``,
      `- next_agent: \`${agent}\``,
      "",
      `## 未勾待办 (${openTodos.length})`,
      ...(openTodos.length
        ? openTodos.slice(0, 25).map((t, i) => `${i + 1}. ${t}`)
        : ["(无未勾待办，或 plan.md 缺失)"]),
      "",
      "## 计划头（截断）",
      planHead || "(无 plan.md)",
      "",
      "## 压缩后纪律",
      "- 真相在盘上：先 read `agent_status.json` / `plan.md` / `compaction-checkpoint.json`",
      "- 不要假装记得已删聊天；按 stage 继续（plan→bh-plan，execute→bh-build）",
      "- 可调 `bh_runtime_ensure_role`",
    ].join("\n");

    return { context, checkpointPath, checkpoint };
  }

  /**
   * 解析恢复用 checkpoint：内存 session 映射 → 盘上文件 → 最新 topic + status。
   * @param {string} sessionID
   */
  function resolveCheckpoint(sessionID) {
    const mem = sessionID ? sessionCheckpoints.get(String(sessionID)) : null;
    if (mem?.dir) {
      const file = readCheckpointFile(mem.dir);
      if (file) return { ...mem, ...file, dir: mem.dir, topic: mem.topic };
      return mem;
    }
    const resolved = topicStage.resolveTopic();
    if (!resolved) return null;
    const file = readCheckpointFile(resolved.dir);
    if (file) {
      return {
        topic: resolved.topic,
        dir: resolved.dir,
        stage: String(file.stage || "align"),
        agent: String(
          file.next_agent || topicStage.roleForStage(String(file.stage || "align")),
        ),
        ...file,
      };
    }
    // 无 checkpoint 文件：用当前 status 凑一份最小指针
    const status = topicStage.readStatus(resolved.dir) || {};
    const stage = String(status.stage || "align");
    return {
      topic: resolved.topic,
      dir: resolved.dir,
      stage,
      agent: topicStage.roleForStage(stage),
      active_system: status.active_system ?? null,
      open_todos: [],
    };
  }

  /**
   * 拼「防失忆」恢复用户消息：指针 + 立刻要做的读盘步骤。
   */
  function buildRecoveryPrompt(cp) {
    const todos = Array.isArray(cp.open_todos) ? cp.open_todos : [];
    return [
      RECOVERY_MARKER,
      "会话刚完成上下文压缩。你可能已失忆——**禁止编造压缩前对话**。",
      "",
      "## 从盘恢复的指针",
      `- topic: \`${cp.topic}\``,
      `- dir: \`${cp.dir}\``,
      `- stage: \`${cp.stage}\``,
      `- active_system: \`${cp.active_system ?? "null"}\``,
      `- 主 Agent 应为: \`${cp.agent || cp.next_agent || "bh-build"}\``,
      "",
      `## 未勾待办 (${todos.length})`,
      ...(todos.length
        ? todos.slice(0, 20).map((t, i) => `${i + 1}. ${t}`)
        : ["(无列表；请 read plan.md)"]),
      "",
      "## 立刻要做的",
      "1. `read` `agent_status.json` 与 `plan.md`（及 `compaction-checkpoint.json`）核对。",
      "2. 用人话复述：当前 stage、下一个系统/待办——再继续干活。",
      "3. 需要切角色时调 `bh_runtime_ensure_role`。",
    ].join("\n");
  }

  /**
   * 压缩后恢复：冷却检查 → 刷新盘上 todos/stage → 切 agent → prompt → toast。
   *
   * @param {string} sessionID
   * @param {string} [reason] 调用源标记（autocontinue / session.compacted）
   * @returns {Promise<{ ok: boolean, reason?: string, agent?: string }>}
   */
  async function restore(sessionID, reason = "autocontinue") {
    const sid = String(sessionID || "");
    if (!sid) return { ok: false, reason: "no-session" };

    const now = Date.now();
    const last = lastRecoveryAt.get(sid) || 0;
    if (now - last < RECOVERY_COOLDOWN_MS) {
      return { ok: false, reason: "cooldown" };
    }

    const cp = resolveCheckpoint(sid);
    if (!cp?.dir) {
      await toast({
        title: "压缩恢复跳过",
        message: "无 checkpoint / topic，请先开题",
        variant: "warning",
        duration: 8000,
      });
      return { ok: false, reason: "no-checkpoint" };
    }

    // 恢复当下再读一遍 plan/status，避免 checkpoint 过期
    const planFile = topicStage.planPath(cp.dir);
    if (fs.existsSync(planFile)) {
      try {
        const plan = fs.readFileSync(planFile, "utf8");
        cp.open_todos = [...plan.matchAll(/^-\s*\[\s\]\s*(.+)$/gm)].map((m) =>
          m[1].trim(),
        );
      } catch {
        // keep existing
      }
    }
    const status = topicStage.readStatus(cp.dir);
    if (status?.stage) cp.stage = String(status.stage);
    if (status?.active_system !== undefined) {
      cp.active_system = status.active_system;
    }
    cp.agent = topicStage.roleForStage(String(cp.stage || "align"));

    lastRecoveryAt.set(sid, now);

    if (client && typeof switchPrimaryAgent === "function" && cp.agent) {
      try {
        await switchPrimaryAgent(client, cp.agent, {
          sessionID: sid,
          serverUrl,
          blendHeartRoot: root,
        });
      } catch {
        // 切角色失败仍发恢复 prompt，至少模型能看到纪律
      }
    }

    if (!client?.session?.prompt) {
      await toast({
        title: "压缩恢复未完成",
        message: "无 session.prompt；请手动 read plan.md / checkpoint",
        variant: "warning",
        duration: 10000,
      });
      return { ok: false, reason: "no-client-prompt", agent: cp.agent };
    }

    const text = buildRecoveryPrompt(cp);
    try {
      await client.session.prompt({
        path: { id: sid },
        body: {
          parts: [{ type: "text", text }],
          agent: cp.agent || "bh-build",
        },
      });
      const todoN = Array.isArray(cp.open_todos) ? cp.open_todos.length : 0;
      await toast({
        title: "压缩已恢复",
        message: `${cp.topic || "topic"} · ${cp.agent} · stage=${cp.stage} · 待办 ${todoN}`,
        variant: "success",
        duration: 10000,
      });
      return { ok: true, agent: cp.agent, reason };
    } catch (e) {
      await toast({
        title: "压缩恢复失败",
        message: String(e?.message || e).slice(0, 120),
        variant: "error",
        duration: 12000,
      });
      return {
        ok: false,
        reason: String(e?.message || e).slice(0, 200),
        agent: cp.agent,
      };
    }
  }

  /**
   * Hook：压缩进行中。写入 output.context 并 toast。
   * @param {{ sessionID: string }} input
   * @param {{ context: string[], prompt?: string }} output
   */
  async function onCompacting(input, output) {
    const built = captureAndBuild(input?.sessionID);
    if (!built?.context) return;
    if (!Array.isArray(output.context)) output.context = [];
    output.context.push(built.context);
    const cp = built.checkpoint;
    const todoN = Array.isArray(cp?.open_todos) ? cp.open_todos.length : 0;
    await toast({
      title: "正在压缩上下文",
      message: cp?.topic
        ? `已保存指针 ${cp.topic} · stage=${cp.stage} · 待办 ${todoN}`
        : "已注入压缩续跑摘要",
      variant: "info",
      duration: 8000,
    });
  }

  /**
   * Hook：压缩后是否允许宿主合成 continue。
   * 我们强制 enabled=true（除非上游已显式 false），并额外跑 restore。
   *
   * @param {{ sessionID: string, agent?: string }} input
   * @param {{ enabled: boolean }} output
   */
  async function onAutocontinue(input, output) {
    // Allow host synthetic continue; we additionally inject recovery prompt.
    if (output && typeof output === "object" && output.enabled === false) {
      // respect prior disable
      return;
    }
    if (output && typeof output === "object") {
      output.enabled = true;
    }
    await restore(input?.sessionID, "compaction.autocontinue");
  }

  /**
   * 备份通道：部分宿主发 session.compacted / session.compact 而非 autocontinue。
   * session.deleted 时清内存，避免泄漏。
   */
  async function onEvent({ event }) {
    if (!event) return;
    if (event.type === "session.compacted" || event.type === "session.compact") {
      const sid = event.properties?.sessionID;
      if (sid) await restore(sid, event.type);
    }
    if (event.type === "session.deleted") {
      const sid = event.properties?.sessionID;
      if (sid) {
        sessionCheckpoints.delete(String(sid));
        lastRecoveryAt.delete(String(sid));
      }
    }
  }

  function dispose() {
    sessionCheckpoints.clear();
    lastRecoveryAt.clear();
  }

  return {
    captureAndBuild,
    resolveCheckpoint,
    buildRecoveryPrompt,
    restore,
    onCompacting,
    onAutocontinue,
    onEvent,
    dispose,
    RECOVERY_COOLDOWN_MS,
  };
}
