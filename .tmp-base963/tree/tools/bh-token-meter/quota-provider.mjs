import fs from "node:fs";
import path from "node:path";

const UNAVAILABLE = {
  providerId: "company-llm-usage-api",
  windowId: null,
  totalTokens: null,
  usedTokens: null,
  remainingTokens: null,
  windowStart: null,
  windowEnd: null,
  resetAt: null,
  observedAt: null,
  status: "unavailable",
  message: "尚未接入公司调用量接口",
  source: "provider_snapshot",
};

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function normalizeProviderQuota(payload = {}) {
  const raw = payload && typeof payload === "object" ? payload : {};
  const totalTokens = numberOrNull(raw.totalTokens ?? raw.total_tokens ?? raw.total);
  const usedTokens = numberOrNull(raw.usedTokens ?? raw.used_tokens ?? raw.used);
  const explicitRemaining = numberOrNull(raw.remainingTokens ?? raw.remaining_tokens ?? raw.remaining);
  const remainingTokens = explicitRemaining ?? (totalTokens !== null && usedTokens !== null ? Math.max(0, totalTokens - usedTokens) : null);
  const status = String(raw.status || (totalTokens !== null && usedTokens !== null ? "ok" : "unavailable"));
  const denominator = totalTokens && totalTokens > 0 ? totalTokens : null;
  return {
    providerId: String(raw.providerId ?? raw.provider_id ?? "company-llm-usage-api"),
    windowId: raw.windowId ?? raw.window_id ?? null,
    totalTokens,
    usedTokens,
    remainingTokens,
    remainingPercent: denominator && remainingTokens !== null ? remainingTokens / denominator * 100 : null,
    windowStart: raw.windowStart ?? raw.window_start ?? null,
    windowEnd: raw.windowEnd ?? raw.window_end ?? null,
    resetAt: raw.resetAt ?? raw.reset_at ?? null,
    observedAt: raw.observedAt ?? raw.observed_at ?? null,
    status,
    message: raw.message ?? (status === "unavailable" ? UNAVAILABLE.message : null),
    source: String(raw.source || "provider_snapshot"),
  };
}

function snapshotFile(root, config = {}) {
  const configured = config.snapshot_file || config.snapshotFile;
  if (configured && typeof configured === "string" && !path.isAbsolute(configured)) return path.join(root, configured);
  return path.join(root, ".bh-base", "token-meter", "provider-quota.json");
}

/**
 * Read a provider-owned quota snapshot. This deliberately does not call the
 * network: a future company adapter can write the same normalized payload or
 * be injected here without changing the observation ledger or UI contract.
 */
export function readProviderQuota(root, config = {}) {
  const file = snapshotFile(root, config);
  if (!fs.existsSync(file)) return { ...UNAVAILABLE };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return normalizeProviderQuota({ ...parsed, source: parsed?.source || "provider_snapshot" });
  } catch (error) {
    return { ...UNAVAILABLE, message: `额度快照不可读：${String(error?.message || error)}` };
  }
}

export function writeProviderQuotaSnapshot(root, payload, config = {}) {
  const file = snapshotFile(root, config);
  const normalized = normalizeProviderQuota({ ...payload, observedAt: payload?.observedAt || new Date().toISOString() });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temp, JSON.stringify(normalized, null, 2) + "\n", "utf8");
  fs.renameSync(temp, file);
  return normalized;
}

export { UNAVAILABLE as unavailableProviderQuota };
