import { appendObservationAsync } from "./bh-token-observation-lib.js";
import fs from "node:fs";
import path from "node:path";

const queues = new Map();

function queueKey(observation) {
  return String(observation?.correlation?.idempotencyKey || observation?.eventId || "unknown");
}

function byteSize(value) {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function makeHealth(state) {
  return {
    status: state.circuitOpen ? "degraded" : state.lastError ? "warning" : "ok",
    queued: state.pending.size,
    queuedBytes: state.pendingBytes,
    written: state.written,
    duplicates: state.duplicates,
    dropped: state.dropped,
    errors: state.errors,
    consecutiveErrors: state.consecutiveErrors,
    circuitOpen: state.circuitOpen,
    lastError: state.lastError,
    lastEnqueuedAt: state.lastEnqueuedAt,
    lastFlushedAt: state.lastFlushedAt,
  };
}

function healthFile(root) {
  return path.join(root, ".bh-base", "token-meter", "health.json");
}

/**
 * Fail-open, bounded writer for token observations. `enqueue` is synchronous
 * only for an in-memory Map operation; all filesystem work happens in the
 * detached async flush worker.
 */
export function createObservationQueue(root, options = {}) {
  const state = {
    root,
    maxItems: Math.max(1, Number(options.maxItems || 1000)),
    maxBytes: Math.max(1024, Number(options.maxBytes || 5 * 1024 * 1024)),
    flushIntervalMs: Math.max(25, Number(options.flushIntervalMs || 250)),
    circuitThreshold: Math.max(1, Number(options.circuitThreshold || 3)),
    circuitCooldownMs: Math.max(1000, Number(options.circuitCooldownMs || 30000)),
    pending: new Map(),
    pendingBytes: 0,
    timer: null,
    healthTimer: null,
    running: null,
    closed: false,
    circuitOpen: false,
    circuitOpenedAt: 0,
    written: 0,
    duplicates: 0,
    dropped: 0,
    errors: 0,
    consecutiveErrors: 0,
    lastError: null,
    lastEnqueuedAt: null,
    lastFlushedAt: null,
  };

  const writeHealth = () => {
    const snapshot = makeHealth(state);
    void fs.promises.mkdir(path.dirname(healthFile(state.root)), { recursive: true })
      .then(() => fs.promises.writeFile(healthFile(state.root), JSON.stringify(snapshot, null, 2) + "\n", "utf8"))
      .catch(() => {});
  };

  const persistHealth = () => {
    if (state.healthTimer) return;
    state.healthTimer = setTimeout(() => {
      state.healthTimer = null;
      writeHealth();
    }, 500);
    state.healthTimer.unref?.();
  };

  const schedule = () => {
    if (state.timer || state.closed || state.pending.size === 0) return;
    state.timer = setTimeout(() => {
      state.timer = null;
      void flush();
    }, state.flushIntervalMs);
    state.timer.unref?.();
  };

  const enqueue = (observation) => {
    try {
      if (state.closed) return { accepted: false, dropped: true, reason: "queue_closed", health: makeHealth(state) };
      const key = queueKey(observation);
      const bytes = byteSize(observation);
      const previous = state.pending.get(key);
      if (previous) {
        state.pendingBytes -= previous.bytes;
        state.pending.set(key, { observation, bytes });
        state.pendingBytes += bytes;
        state.lastEnqueuedAt = new Date().toISOString();
        schedule();
        return { accepted: true, replaced: true, key, health: makeHealth(state) };
      }
      if (state.pending.size >= state.maxItems || state.pendingBytes + bytes > state.maxBytes) {
        state.dropped += 1;
        persistHealth();
        return { accepted: false, dropped: true, reason: "queue_limit", key, health: makeHealth(state) };
      }
      state.pending.set(key, { observation, bytes });
      state.pendingBytes += bytes;
      state.lastEnqueuedAt = new Date().toISOString();
      persistHealth();
      schedule();
      return { accepted: true, replaced: false, key, health: makeHealth(state) };
    } catch (error) {
      state.errors += 1;
      state.lastError = String(error?.message || error);
      return { accepted: false, dropped: true, reason: "enqueue_error", error: state.lastError, health: makeHealth(state) };
    }
  };

  async function flush() {
    if (state.running) return state.running;
    state.running = (async () => {
      if (state.circuitOpen) {
        if (Date.now() - state.circuitOpenedAt < state.circuitCooldownMs) return makeHealth(state);
        state.circuitOpen = false;
      }
      while (state.pending.size > 0 && !state.circuitOpen) {
        const [key, item] = state.pending.entries().next().value || [];
        if (!key) break;
        state.pending.delete(key);
        state.pendingBytes -= item.bytes;
        const result = await appendObservationAsync(state.root, item.observation);
        if (result.ok && result.duplicate) state.duplicates += 1;
        else if (result.ok) state.written += 1;
        else {
          state.errors += 1;
          state.consecutiveErrors += 1;
          state.lastError = result.error || "observation write failed";
          if (state.consecutiveErrors >= state.circuitThreshold) {
            state.circuitOpen = true;
            state.circuitOpenedAt = Date.now();
            break;
          }
        }
        if (result.ok) {
          state.consecutiveErrors = 0;
          state.lastError = null;
        }
      }
      state.lastFlushedAt = new Date().toISOString();
      persistHealth();
      return makeHealth(state);
    })().finally(() => {
      state.running = null;
      if (state.pending.size > 0 && !state.closed) schedule();
    });
    return state.running;
  }

  const close = async () => {
    state.closed = true;
    // Closing is an explicit best-effort drain request, even if the circuit
    // had been opened by transient writer failures.
    state.circuitOpen = false;
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    if (state.healthTimer) clearTimeout(state.healthTimer);
    state.healthTimer = null;
    await flush();
    writeHealth();
    return makeHealth(state);
  };

  return { enqueue, flush, close, health: () => makeHealth(state) };
}

export function getObservationQueue(root, options = {}) {
  const key = String(root);
  if (!queues.has(key)) queues.set(key, createObservationQueue(root, options));
  return queues.get(key);
}

export function readObservationHealth(root) {
  try {
    const file = healthFile(root);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export async function closeObservationQueues() {
  await Promise.all([...queues.values()].map((queue) => queue.close()));
  queues.clear();
}
