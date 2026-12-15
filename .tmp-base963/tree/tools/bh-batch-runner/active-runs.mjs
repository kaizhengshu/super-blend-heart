/**
 * bh-batch-runner 活跃跑次注册 — cancel / kill
 */
/** @type {Map<string, { kill?: () => void, abort?: AbortController }>} */
const active = new Map();

/**
 * @param {string} runId
 * @param {{ kill?: () => void, abort?: AbortController }} handle
 */
export function registerActiveRun(runId, handle) {
  active.set(runId, handle);
}

/**
 * @param {string} runId
 */
export function unregisterActiveRun(runId) {
  active.delete(runId);
}

/**
 * @param {string} runId
 */
export function cancelActiveRun(runId) {
  const handle = active.get(runId);
  if (!handle) return false;
  try {
    handle.kill?.();
    handle.abort?.abort();
  } catch {
    /* ignore */
  }
  active.delete(runId);
  return true;
}

/**
 * @param {string} runId
 */
export function isActiveRun(runId) {
  return active.has(runId);
}
