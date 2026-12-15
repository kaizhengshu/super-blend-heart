import { createObservation } from "../../.opencode/lib/bh-token-observation-lib.js";
import { getObservationQueue } from "../../.opencode/lib/bh-token-observation-queue.js";

function infoOf(message) {
  if (!message || typeof message !== "object") return {};
  const m = /** @type {any} */ (message);
  return m.info && typeof m.info === "object" ? m.info : m;
}

function isAssistant(info) {
  return String(info?.role || "").toLowerCase() === "assistant";
}

/**
 * Convert one OpenCode AssistantMessage into a BH observation.
 * Pricing remains OpenCode/provider-owned; cost is retained as host metadata.
 */
export function normalizeOpenCodeAssistantMessage(message, meta = {}) {
  const info = infoOf(message);
  if (!isAssistant(info)) return null;
  const messageId = String(info.id || meta.messageId || "unknown");
  const sessionId = info.sessionID ?? meta.sessionId ?? null;
  const error = info.error;
  const status = error ? "failed" : "success";
  return createObservation({
    eventId: `opencode_${messageId.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
    eventType: error ? "model.failed" : "model.completed",
    occurredAt: meta.occurredAt || new Date(Number(info.time?.completed || info.time?.created || Date.now())).toISOString(),
    base: { id: "blend-heart", version: meta.baseVersion ?? null },
    hostType: "opencode",
    hostVersion: meta.opencodeVersion ?? null,
    apiSurface: meta.apiSurface ?? "session.message",
    scope: {
      packId: meta.packId ?? null,
      topicId: meta.topicId ?? null,
      taskId: meta.taskId ?? null,
      jobId: meta.jobId ?? null,
      sessionId,
      runId: meta.runId ?? null,
      observationId: `obs_${messageId.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
      phaseId: meta.phaseId ?? null,
      phaseLabel: meta.phaseLabel ?? null,
      nodeId: meta.nodeId ?? meta.node_id ?? null,
      nodeLabel: meta.nodeLabel ?? meta.node_label ?? null,
    },
    model: {
      provider: info.providerID ?? null,
      modelId: info.modelID ?? null,
      agentId: info.agent ?? meta.agentId ?? null,
      hostType: "opencode",
      hostVersion: meta.opencodeVersion ?? null,
      apiSurface: meta.apiSurface ?? "session.message",
      requestId: info.id ?? meta.messageId ?? null,
    },
    usage: { tokens: info.tokens || {} },
    usageSource: "host",
    // OpenCode returns a host-total. It cannot tell us which prompt fragment
    // came from the base versus the Pack, so never manufacture that split.
    attribution: { mode: "scope-only", source: "opencode-host-total" },
    basePromptReference: meta.basePromptReference || meta.attribution?.basePromptReference || null,
    result: {
      status,
      latencyMs: Number(info.time?.completed && info.time?.created ? info.time.completed - info.time.created : 0),
      retry: Boolean(meta.retry),
      duplicate: false,
      wasteReason: error ? "provider_error" : null,
    },
    correlation: {
      logicalCallId: info.parentID ?? info.id ?? meta.messageId ?? null,
      requestId: info.id ?? meta.messageId ?? null,
      attempt: Number(meta.attempt || 1),
      idempotencyKey: `opencode:${sessionId || ""}:${messageId}`,
    },
  });
}

export function reconcileSessionMessages(messages, meta = {}) {
  const list = Array.isArray(messages) ? messages : [];
  const latest = new Map();
  list.forEach((message, index) => {
    const info = infoOf(message);
    const sessionId = String(info.sessionID || meta.sessionId || "");
    const messageId = String(info.id || meta.messageId || `index-${index}`);
    const normalized = normalizeOpenCodeAssistantMessage(message, meta);
    if (normalized) latest.set(`${sessionId}:${messageId}`, normalized);
  });
  return [...latest.values()];
}

export function persistOpenCodeObservations(root, messages, meta = {}) {
  const observations = reconcileSessionMessages(messages, meta);
  const queue = getObservationQueue(root, meta.queueOptions || {});
  const results = observations.map((observation) => queue.enqueue(observation));
  return {
    observations,
    queued: results.filter((r) => r.accepted).length,
    replaced: results.filter((r) => r.accepted && r.replaced).length,
    dropped: results.filter((r) => r.dropped).length,
    written: queue.health().written,
    duplicates: queue.health().duplicates,
    errors: results.filter((r) => r.reason === "enqueue_error").length + Number(queue.health().errors || 0),
    health: queue.health(),
  };
}
