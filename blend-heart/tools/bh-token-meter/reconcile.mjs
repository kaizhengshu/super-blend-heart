import { fetchSessionMessages, resolveOpencodeBase } from "../bh-batch-runner/opencode.mjs";
import { persistOpenCodeObservations } from "./opencode-adapter.mjs";

export async function reconcileRunSession(root, runContext = {}) {
  if (!runContext.sessionId) return { skipped: true, reason: "missing sessionId" };
  const timeoutMs = Math.max(250, Number(runContext.monitorTimeoutMs || 5000));
  let timeout;
  try {
    const work = (async () => {
      const base = await resolveOpencodeBase(root);
      const messages = await fetchSessionMessages(base, String(runContext.sessionId));
      return persistOpenCodeObservations(root, messages, runContext);
    })();
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error(`token_meter_reconcile_timeout_${timeoutMs}ms`)), timeoutMs);
      timeout.unref?.();
    });
    return await Promise.race([work, deadline]);
  } catch (error) {
    return { skipped: false, errors: [{ ok: false, error: String(error?.message || error) }] };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
