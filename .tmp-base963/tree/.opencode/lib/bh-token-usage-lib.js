/**
 * Token usage normalization. This module does not know provider pricing.
 * It only normalizes host/provider usage into additive token components.
 */

function finiteNonNegative(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/**
 * @param {unknown} input
 * @param {{ source?: string, confidence?: number, estimatorVersion?: string|null }} [meta]
 */
export function normalizeUsage(input, meta = {}) {
  const root = input && typeof input === "object" ? /** @type {any} */ (input) : {};
  const tokens = root.tokens && typeof root.tokens === "object" ? root.tokens : root;
  const cache = tokens.cache && typeof tokens.cache === "object" ? tokens.cache : {};
  const inputTokens = finiteNonNegative(tokens.input ?? tokens.inputTokens);
  const outputTokens = finiteNonNegative(tokens.output ?? tokens.outputTokens);
  const reasoningTokens = finiteNonNegative(tokens.reasoning ?? tokens.reasoningTokens);
  const cacheReadTokens = finiteNonNegative(
    cache.read ?? tokens.cacheReadInputTokens ?? root.cacheReadInputTokens,
  );
  const cacheWriteTokens = finiteNonNegative(
    cache.write ?? tokens.cacheWriteInputTokens ?? root.cacheWriteInputTokens,
  );
  const explicitTotal = finiteNonNegative(tokens.total ?? tokens.totalTokens ?? root.totalTokens);
  const totalTokens = inputTokens + outputTokens + reasoningTokens + cacheReadTokens + cacheWriteTokens;
  const source = String(meta.source || (tokens.input !== undefined || tokens.tokens ? "provider" : "unknown"));
  const confidence = Math.max(0, Math.min(1, Number(meta.confidence ?? (source === "provider" ? 1 : 0))));
  return {
    inputTokens,
    outputTokens,
    reasoningTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens,
    explicitTotal,
    source,
    confidence,
    estimatorVersion: meta.estimatorVersion ?? null,
  };
}

export function usageIsKnown(usage) {
  return usage && usage.source !== "unknown" && usage.totalTokens > 0;
}

