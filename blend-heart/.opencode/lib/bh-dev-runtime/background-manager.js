/**
 * background-manager.js — 最小 Background 子会话管理（slice ③）
 *
 * 职责：
 *   launch → 轮询/听 idle → finalize → parent-wake。
 *   不实现 Team / tmux；只做进程内账本 + 软并发上限。
 *
 * 流程简述：
 *   1. launch：session.create(parentID) + prompt 子会话
 *   2. ensurePoll：定时 tick，或靠 onChildIdle(session.idle) 提前收尾
 *   3. finalizeTask：拉子会话最后助手消息作 summary，加入 pendingWake
 *   4. wakeParent：向父会话 prompt 一段「后台完成」提醒；成功则清 pendingWake
 *
 * Sleep 门禁：
 *   有 running/pending 任务，或仍有 pendingWake 时，`shouldBlockSleep()` 为 true；
 *   create-runtime 在 bash 工具前拦截「纯 sleep N」命令（见 isPureSleepBash）。
 *
 * 账本在内存；OpenCode 进程重启后任务表清空（父会话里历史 wake 文案仍在聊天里）。
 */

import crypto from "node:crypto";

/** 父会话唤醒文案前缀，便于识别与测试 */
export const BG_WAKE_MARKER = "[bh-dev-runtime] 后台任务";
/** 默认轮询间隔（ms） */
export const POLL_MS_DEFAULT = 3000;
/** 同时 pending+running 的软上限 */
export const MAX_ACTIVE_DEFAULT = 4;

/**
 * 是否「纯等待」型 bash：整条命令只是 sleep/timeout N。
 * 带其它子命令的不算（例如 `sleep 1 && make`），避免误杀。
 *
 * @param {string} cmd
 */
export function isPureSleepBash(cmd) {
  const s = String(cmd || "").trim();
  // pure sleep N / sleep N; / sleep N && true — still "waiting"
  return /^(?:sleep|timeout)\s+\d+(?:\.\d+)?s?\s*$/i.test(s);
}

/** OpenCode client 返回值可能包一层 `{ data }`，统一解包 */
function unwrapData(res) {
  if (res == null) return null;
  if (typeof res === "object" && "data" in res) return res.data;
  return res;
}

/** 从 message 条目抽出纯文本 parts */
function messageText(entry) {
  const parts = entry?.parts ?? entry?.info?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => p && (p.type === "text" || typeof p.text === "string"))
    .map((p) => String(p.text || ""))
    .join("\n");
}

/**
 * @param {{
 *   client?: any,       // 无 client 则 launch 直接失败
 *   root?: string,      // 预留
 *   pollMs?: number,
 *   maxActive?: number,
 * }} opts
 */
export function createBackgroundManager(opts = {}) {
  const client = opts.client;
  const pollMs = opts.pollMs ?? POLL_MS_DEFAULT;
  const maxActive = opts.maxActive ?? MAX_ACTIVE_DEFAULT;

  /** taskId → 任务记录 */
  /** @type {Map<string, any>} */
  const tasks = new Map();
  /** @type {ReturnType<typeof setInterval> | null} */
  let pollTimer = null;
  /**
   * 已 finalize 但尚未成功 wake 父会话的 taskId。
   * 仍在此集合时也要拦 sleep，避免「任务完了但父会话还没接到」。
   */
  /** @type {Set<string>} */
  const pendingWake = new Set();

  /** 浅拷贝列表，避免外部改内部 Map */
  function list() {
    return [...tasks.values()].map((t) => ({ ...t }));
  }

  function get(taskId) {
    return tasks.get(String(taskId)) || null;
  }

  /** 是否仍有未结束任务 */
  function hasActive() {
    for (const t of tasks.values()) {
      if (t.status === "pending" || t.status === "running") return true;
    }
    return false;
  }

  function hasPendingParentWake() {
    return pendingWake.size > 0;
  }

  /** create-runtime sleep 门禁用 */
  function shouldBlockSleep() {
    return hasActive() || hasPendingParentWake();
  }

  /** 有活任务或待唤醒时启动轮询；timer.unref 避免拖住进程退出 */
  function ensurePoll() {
    if (pollTimer || !client) return;
    pollTimer = setInterval(() => {
      void tick();
    }, pollMs);
    if (typeof pollTimer.unref === "function") pollTimer.unref();
  }

  /** 全闲则停轮询，省资源 */
  function stopPollIfIdle() {
    if (hasActive() || hasPendingParentWake()) return;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  /**
   * 启动后台子会话。
   * @param {{
   *   parentSessionID: string,
   *   prompt: string,
   *   agent?: string,
   *   title?: string,
   * }} input
   * @returns {Promise<{ ok: boolean, error?: string, taskId?: string, childSessionID?: string, task?: object }>}
   */
  async function launch(input) {
    const parentSessionID = String(input.parentSessionID || "");
    const prompt = String(input.prompt || "").trim();
    if (!parentSessionID) {
      return { ok: false, error: "missing parentSessionID" };
    }
    if (!prompt) {
      return { ok: false, error: "missing prompt" };
    }
    if (!client?.session?.create) {
      return { ok: false, error: "OpenCode client.session.create unavailable" };
    }

    const activeCount = [...tasks.values()].filter(
      (t) => t.status === "pending" || t.status === "running",
    ).length;
    if (activeCount >= maxActive) {
      return {
        ok: false,
        error: `后台并发已满（max=${maxActive}）；等完成或提高配额`,
      };
    }

    const taskId = `bg_${crypto.randomBytes(4).toString("hex")}`;
    const agent = String(input.agent || "bh-build").trim() || "bh-build";
    const title = input.title || `bh-bg ${taskId}`;

    /** @type {any} */
    const task = {
      id: taskId,
      parentSessionID,
      childSessionID: null,
      agent,
      prompt,
      title,
      status: "pending",
      error: null,
      summary: null,
      createdAt: Date.now(),
      completedAt: null,
      woken: false,
    };
    tasks.set(taskId, task);

    try {
      const res = await client.session.create({
        body: {
          parentID: parentSessionID,
          title,
          agent,
        },
      });
      if (res && typeof res === "object" && res.error) {
        task.status = "error";
        task.error = JSON.stringify(res.error).slice(0, 400);
        task.completedAt = Date.now();
        pendingWake.add(taskId);
        ensurePoll();
        return { ok: false, error: task.error, taskId, task: { ...task } };
      }
      const data = unwrapData(res);
      const childId = data?.id || data?.sessionID || data?.session?.id;
      if (!childId) {
        task.status = "error";
        task.error = "session.create returned no id";
        task.completedAt = Date.now();
        pendingWake.add(taskId);
        ensurePoll();
        return { ok: false, error: task.error, taskId, task: { ...task } };
      }

      task.childSessionID = String(childId);
      task.status = "running";

      // 给子会话首条用户消息：标明后台任务 id + 人的 prompt
      await client.session.prompt({
        path: { id: task.childSessionID },
        body: {
          parts: [
            {
              type: "text",
              text: [
                `[bh-dev-runtime background task ${taskId}]`,
                "你是后台子会话。完成任务后给**短结论**即可，不要空等。",
                "",
                prompt,
              ].join("\n"),
            },
          ],
          agent,
        },
      });

      ensurePoll();
      return { ok: true, taskId, childSessionID: task.childSessionID, task: { ...task } };
    } catch (e) {
      task.status = "error";
      task.error = String(e?.message || e).slice(0, 400);
      task.completedAt = Date.now();
      pendingWake.add(taskId);
      ensurePoll();
      return { ok: false, error: task.error, taskId, task: { ...task } };
    }
  }

  /**
   * 宿主 event：某会话 idle。若匹配我们的 childSessionID，则当完成候选 finalize。
   * @param {string} childSessionID
   */
  function onChildIdle(childSessionID) {
    const id = String(childSessionID || "");
    for (const t of tasks.values()) {
      if (t.childSessionID === id && t.status === "running") {
        void finalizeTask(t.id, "completed");
      }
    }
  }

  /**
   * 收尾：写 status、抽 summary、进 pendingWake 并尝试 wakeParent。
   * 已是终态则幂等跳过。
   */
  async function finalizeTask(taskId, status, error = null) {
    const t = tasks.get(String(taskId));
    if (!t) return;
    if (t.status === "completed" || t.status === "error" || t.status === "cancelled") {
      return;
    }
    t.status = status;
    t.error = error;
    t.completedAt = Date.now();

    // 尽量取子会话最后一条助手消息作摘要
    if (t.childSessionID && client?.session?.messages) {
      try {
        const res = await client.session.messages({
          path: { id: t.childSessionID },
        });
        const list = unwrapData(res);
        const arr = Array.isArray(list) ? list : [];
        const lastAssistant = [...arr].reverse().find((m) => {
          const info = m?.info && typeof m.info === "object" ? m.info : m;
          return info?.role === "assistant";
        });
        const text = messageText(lastAssistant).trim();
        t.summary = text ? text.slice(0, 1200) : "(无助手文本)";
      } catch {
        t.summary = t.summary || "(无法读取子会话消息)";
      }
    }

    pendingWake.add(t.id);
    await wakeParent(t.id);
  }

  /**
   * 向父会话注入完成提醒。失败则保留 pendingWake，由 tick 重试。
   */
  async function wakeParent(taskId) {
    const t = tasks.get(String(taskId));
    if (!t || t.woken) return;
    if (!client?.session?.prompt) {
      // keep pendingWake so sleep still blocked until dispose/clear
      return;
    }

    const lines = [
      `${BG_WAKE_MARKER} ${t.status}`,
      `task=\`${t.id}\` child=\`${t.childSessionID || "?"}\` agent=\`${t.agent}\``,
      t.error ? `error: ${t.error}` : null,
      t.summary ? `摘要:\n${t.summary}` : "摘要: (空)",
      "请用 `bh_runtime_bg_status` 查看账本，继续主编排；勿 sleep 空等。",
    ].filter(Boolean);

    try {
      await client.session.prompt({
        path: { id: t.parentSessionID },
        body: {
          parts: [{ type: "text", text: lines.join("\n") }],
          agent: "bh-build",
        },
      });
      t.woken = true;
      pendingWake.delete(t.id);
    } catch {
      // leave pendingWake; poll will retry
    }
    stopPollIfIdle();
  }

  /**
   * 轮询一轮：用 session.status 探测子会话是否 idle；并重试未 woken 的 wake。
   * status API 形态因宿主版本而异，探测失败则静默忽略，仍靠 onChildIdle。
   */
  async function tick() {
    for (const t of tasks.values()) {
      if (t.status === "running" && t.childSessionID && client?.session?.status) {
        try {
          const res = await client.session.status({});
          const data = unwrapData(res);
          // status shapes vary; if we can see idle for our child, finalize
          if (data && typeof data === "object") {
            const entry = data[t.childSessionID] || data.sessions?.[t.childSessionID];
            const st = entry?.type || entry?.status || entry;
            if (st === "idle" || st === "completed" || st === "inactive") {
              await finalizeTask(t.id, "completed");
            }
          }
        } catch {
          // ignore poll errors
        }
      }
      if (pendingWake.has(t.id) && !t.woken) {
        await wakeParent(t.id);
      }
    }
    stopPollIfIdle();
  }

  /**
   * 取消未完成任务并尝试唤醒父会话。
   * @param {string} taskId
   * @param {string} [reason]
   */
  async function cancel(taskId, reason = "cancelled") {
    const t = tasks.get(String(taskId));
    if (!t) return { ok: false, error: "unknown task" };
    if (t.status === "completed" || t.status === "error") {
      return { ok: true, task: { ...t } };
    }
    t.status = "cancelled";
    t.error = reason;
    t.completedAt = Date.now();
    t.summary = t.summary || "(已取消)";
    pendingWake.add(t.id);
    await wakeParent(t.id);
    return { ok: true, task: { ...t } };
  }

  function dispose() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    pendingWake.clear();
    tasks.clear();
  }

  return {
    launch,
    list,
    get,
    hasActive,
    hasPendingParentWake,
    shouldBlockSleep,
    onChildIdle,
    cancel,
    dispose,
    isPureSleepBash,
    /** 测试用：直接碰内部 Map / finalize */
    _tasks: tasks,
    _finalizeTask: finalizeTask,
  };
}
