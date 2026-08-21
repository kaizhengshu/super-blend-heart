/**
 * continuation-manager.js — 弱催办引擎（ready / auto / stop / reset）
 *
 * 触发：session.idle（由 create-runtime 接线）
 * 防循环：stop · idle 防抖 · 冷却 · 次数顶 · ready（busy→true；催完→false）
 *
 * 策略与文案见 bh-continuation-lib.js；本文件不读 Pack 名、不读 plan.md。
 */

/**
 * @param {{
 *   idleDebounceMs?: number,
 *   cooldownMs?: number,
 *   maxNudges?: number,
 * }} [opts]
 */
export function createContinuationManager(opts = {}) {
  const IDLE_DEBOUNCE_MS =
    opts.idleDebounceMs != null
      ? Math.max(0, Number(opts.idleDebounceMs))
      : 500;
  const NUDGE_COOLDOWN_MS =
    opts.cooldownMs != null ? Math.max(0, Number(opts.cooldownMs)) : 45_000;
  const MAX_NUDGES_PER_SESSION =
    opts.maxNudges != null ? Math.max(0, Number(opts.maxNudges)) : 10;

  /** @type {Map<string, true>} */
  const stopped = new Map();
  /** 催完后 false；busy 后 true。初始 false → 冷 idle 不催 */
  /** @type {Map<string, boolean>} */
  const ready = new Map();
  /** @type {Map<string, number>} */
  const lastIdleAt = new Map();
  /** @type {Map<string, number>} */
  const lastNudgeAt = new Map();
  /** @type {Map<string, number>} */
  const nudgeCount = new Map();
  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  const debounceTimers = new Map();

  function isStopped(sessionID) {
    if (!sessionID) return true;
    return stopped.has(String(sessionID));
  }

  function isReady(sessionID) {
    if (!sessionID) return false;
    return ready.get(String(sessionID)) === true;
  }

  /** busy → ready=true（允许下一次 idle 催） */
  function markBusy(sessionID) {
    if (!sessionID) return;
    ready.set(String(sessionID), true);
  }

  function stop(sessionID) {
    if (!sessionID) return false;
    const id = String(sessionID);
    stopped.set(id, true);
    const t = debounceTimers.get(id);
    if (t) {
      clearTimeout(t);
      debounceTimers.delete(id);
    }
    return true;
  }

  /**
   * reset：仅解除 stop（真人发言后）。保留次数/冷却，防刷屏。
   */
  function reset(sessionID) {
    if (!sessionID) return;
    stopped.delete(String(sessionID));
  }

  /**
   * 全清：开工 / 显式继续（清 stop + 计数 + ready）。
   */
  function clear(sessionID) {
    if (!sessionID) return;
    const id = String(sessionID);
    stopped.delete(id);
    ready.delete(id);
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
   * idle 防抖后调用 fn。
   * fn 返回 true 表示已成功发出 auto 催办 → 记次数、冷却、ready=false。
   *
   * @param {string} sessionID
   * @param {() => boolean | Promise<boolean>} fn
   */
  function onIdleDebounced(sessionID, fn) {
    const id = String(sessionID || "");
    if (!id || isStopped(id)) return;
    if (!isReady(id)) return;

    lastIdleAt.set(id, Date.now());

    const prev = debounceTimers.get(id);
    if (prev) clearTimeout(prev);

    debounceTimers.set(
      id,
      setTimeout(() => {
        debounceTimers.delete(id);
        if (isStopped(id) || !isReady(id)) return;
        const firedAt = Date.now();
        if (firedAt - (lastNudgeAt.get(id) || 0) < NUDGE_COOLDOWN_MS) return;
        const count = nudgeCount.get(id) || 0;
        if (count >= MAX_NUDGES_PER_SESSION) return;
        void Promise.resolve(fn()).then((sent) => {
          if (!sent) return;
          lastNudgeAt.set(id, Date.now());
          nudgeCount.set(id, count + 1);
          ready.set(id, false);
        });
      }, IDLE_DEBOUNCE_MS),
    );
  }

  /** 测试辅助 */
  function markNudged(sessionID) {
    const id = String(sessionID || "");
    if (!id) return;
    lastNudgeAt.set(id, Date.now());
    nudgeCount.set(id, (nudgeCount.get(id) || 0) + 1);
    ready.set(id, false);
  }

  function dispose() {
    for (const t of debounceTimers.values()) clearTimeout(t);
    debounceTimers.clear();
    stopped.clear();
    ready.clear();
    lastIdleAt.clear();
    lastNudgeAt.clear();
    nudgeCount.clear();
  }

  return {
    isStopped,
    isReady,
    markBusy,
    stop,
    reset,
    clear,
    onIdleDebounced,
    markNudged,
    dispose,
    IDLE_DEBOUNCE_MS,
    NUDGE_COOLDOWN_MS,
    MAX_NUDGES_PER_SESSION,
  };
}

/** @deprecated 用 bh-continuation-lib 的 NUDGE_MARKER */
export { NUDGE_MARKER } from "./bh-continuation-lib.js";
