/**
 * continuation-manager.js — 弱续跑（Weak continuation）
 *
 * 职责：
 *   在 `session.idle` 时做轻量「 nudge 」：若 stage 仍是执行侧且 plan.md 还有未勾待办，
 *   则向该会话再 prompt 一小段提醒（不跑强目标环）。由 create-runtime 的 event hook 调用。
 *
 * 停止语义：
 *   - `stop(sessionID)`：钉死旗标，取消该会话防抖定时器；`/bh-stop` / `bh_runtime_stop` 调用
 *   - `clear(sessionID)`：清旗标与计数；`bh_runtime_start_work` 成功后调用，允许再次 nudge
 *
 * 默认关：`runtime.continuation.enabled: false`。
 *
 * 限流（防刷屏）：
 *   - IDLE_DEBOUNCE_MS：连续 idle 合并为一次
 *   - NUDGE_COOLDOWN_MS：两次 nudge 最短间隔
 *   - MAX_NUDGES_PER_SESSION：单会话上限，超限静默
 *
 * 状态全在内存 Map；进程重启后旗标丢失（与 Background 账本同理）。
 */

/** idle 事件防抖：短时间内多次 idle 只调度一次回调 */
const IDLE_DEBOUNCE_MS = 500;
/** 两次成功 nudge 之间的最短间隔 */
const NUDGE_COOLDOWN_MS = 45_000;
/** 单会话最多自动 nudge 次数（防无限续跑） */
const MAX_NUDGES_PER_SESSION = 20;

/**
 * @param {string} [_root] 预留：将来若要落盘持久化 stop 旗标可用；当前未用
 */
export function createContinuationManager(_root) {
  /** sessionID → 已停止（不再调度 nudge） */
  /** @type {Map<string, true>} */
  const stopped = new Map();
  /** 最近一次收到 idle 的时间（调试/扩展用） */
  /** @type {Map<string, number>} */
  const lastIdleAt = new Map();
  /** 最近一次实际发出 nudge 的时间（冷却用） */
  /** @type {Map<string, number>} */
  const lastNudgeAt = new Map();
  /** 本会话已 nudge 次数 */
  /** @type {Map<string, number>} */
  const nudgeCount = new Map();
  /** 进行中的防抖 timer */
  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  const debounceTimers = new Map();

  /**
   * 是否已 stop。无 sessionID 视为 stopped，避免误 nudge。
   */
  function isStopped(sessionID) {
    if (!sessionID) return true;
    return stopped.has(String(sessionID));
  }

  /**
   * 钉死停止：设旗标并清掉未触发的 debounce。
   * @returns {boolean} 是否成功写入（无 id 则 false）
   */
  function stop(sessionID) {
    if (!sessionID) return false;
    stopped.set(String(sessionID), true);
    const t = debounceTimers.get(String(sessionID));
    if (t) {
      clearTimeout(t);
      debounceTimers.delete(String(sessionID));
    }
    return true;
  }

  /**
   * 清旗标 + 冷却计数 + debounce（开工 / 人明确「继续」后用）。
   */
  function clear(sessionID) {
    if (!sessionID) return;
    const id = String(sessionID);
    stopped.delete(id);
    lastIdleAt.delete(id);
    lastNudgeAt.delete(id);
    nudgeCount.delete(id);
    const t = debounceTimers.get(id);
    if (t) {
      clearTimeout(t);
      debounceTimers.delete(id);
    }
  }

  /**
   * 是否值得 nudge：仅 execute/verify，且 plan 文本里仍有未勾 `- [ ]`。
   * （不读盘，由调用方传入 planText，便于单测。）
   *
   * @param {{ stage?: string, planText?: string }} input
   */
  function shouldNudge(input) {
    const stage = String(input?.stage || "");
    if (stage !== "execute" && stage !== "verify") return false;
    const plan = String(input?.planText || "");
    return /^-\s*\[\s\]/m.test(plan);
  }

  /**
   * 收到 session.idle 后防抖调度 fn。
   * 到期时再检查：stopped / 冷却 / 次数上限；fn 成功 resolve 后才记一次 nudge。
   *
   * @param {string} sessionID
   * @param {() => void | Promise<void>} fn 通常是 client.session.prompt(…弱续跑文案)
   */
  function onIdleDebounced(sessionID, fn) {
    const id = String(sessionID || "");
    if (!id || isStopped(id)) return;

    lastIdleAt.set(id, Date.now());

    const prev = debounceTimers.get(id);
    if (prev) clearTimeout(prev);

    debounceTimers.set(
      id,
      setTimeout(() => {
        debounceTimers.delete(id);
        if (isStopped(id)) return;
        const firedAt = Date.now();
        // 冷却未满：本轮跳过（下次 idle 再来）
        if (firedAt - (lastNudgeAt.get(id) || 0) < NUDGE_COOLDOWN_MS) return;
        const count = nudgeCount.get(id) || 0;
        if (count >= MAX_NUDGES_PER_SESSION) return;
        void Promise.resolve(fn()).then(() => {
          lastNudgeAt.set(id, Date.now());
          nudgeCount.set(id, count + 1);
        });
      }, IDLE_DEBOUNCE_MS),
    );
  }

  /**
   * 测试辅助：不真正 prompt，只推进冷却/计数，模拟「已 nudge」。
   */
  function markNudged(sessionID) {
    const id = String(sessionID || "");
    if (!id) return;
    lastNudgeAt.set(id, Date.now());
    nudgeCount.set(id, (nudgeCount.get(id) || 0) + 1);
  }

  /** 清全部 timer 与 Map（插件 dispose） */
  function dispose() {
    for (const t of debounceTimers.values()) clearTimeout(t);
    debounceTimers.clear();
    stopped.clear();
    lastIdleAt.clear();
    lastNudgeAt.clear();
    nudgeCount.clear();
  }

  return {
    isStopped,
    stop,
    clear,
    shouldNudge,
    onIdleDebounced,
    markNudged,
    dispose,
    IDLE_DEBOUNCE_MS,
    NUDGE_COOLDOWN_MS,
    MAX_NUDGES_PER_SESSION,
  };
}

/**
 * 注入到弱续跑 prompt 文案首行的标记，便于日志/人眼识别、测试断言。
 */
export const NUDGE_MARKER = "[bh-dev-runtime] 弱续跑";
