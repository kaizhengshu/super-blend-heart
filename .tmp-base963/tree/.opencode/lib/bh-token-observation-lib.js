import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { normalizeUsage } from "./bh-token-usage-lib.js";

const DAY_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function safeJson(value) {
  return JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? Number(v) : v));
}

function dayKey(date = new Date()) {
  const parts = DAY_FORMATTER.formatToParts(date);
  const pick = (type) => parts.find((p) => p.type === type)?.value || "00";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

function meterRoot(root) {
  return path.join(root, ".bh-base", "token-meter");
}

function eventsPath(root, day = dayKey()) {
  return path.join(meterRoot(root), "events", `${day}.jsonl`);
}

function indexPath(root, day = dayKey()) {
  return path.join(meterRoot(root), "indexes", `${day}.jsonl`);
}

function ensureParent(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
}

function hashText(value) {
  return crypto.createHash("sha256").update(String(value || ""), "utf8").digest("hex");
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

const ATTRIBUTION_OWNERS = ["base", "pack", "task", "unknown"];

function positiveNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function normalizeAttributionBreakdown(raw, total, fallbackOwner = "unknown") {
  const out = Object.fromEntries(ATTRIBUTION_OWNERS.map((key) => [key, 0]));
  const source = raw && typeof raw === "object" ? raw : {};
  let assigned = 0;
  for (const key of ATTRIBUTION_OWNERS) {
    const value = Math.min(positiveNumber(source[key]), Math.max(0, total - assigned));
    out[key] = value;
    assigned += value;
  }
  if (assigned === 0 && total > 0) {
    out[ATTRIBUTION_OWNERS.includes(fallbackOwner) ? fallbackOwner : "unknown"] = total;
  } else if (assigned < total) {
    out.unknown += total - assigned;
  }
  return out;
}

function normalizeAttribution(input, usage) {
  const raw = input && typeof input === "object" ? input : {};
  const inputTotal = positiveNumber(usage.inputTokens) + positiveNumber(usage.cacheReadTokens) + positiveNumber(usage.cacheWriteTokens);
  const outputTotal = positiveNumber(usage.outputTokens) + positiveNumber(usage.reasoningTokens);
  const fallbackOwner = String(raw.owner || "unknown");
  const explicitSegments = Boolean(raw.input || raw.output || raw.inputByOwner || raw.outputByOwner || raw.modules || raw.inputRatios || raw.outputRatios);
  const mode = String(raw.mode || (raw.source === "opencode-host-total" ? "scope-only" : explicitSegments ? "owner" : "fallback"));
  if (mode === "scope-only" && !explicitSegments) {
    return {
      mode,
      owner: "unknown",
      module: "actual.scope",
      source: String(raw.source || "host-total"),
      input: { base: 0, pack: 0, task: 0, unknown: inputTotal },
      output: { base: 0, pack: 0, task: 0, unknown: outputTotal },
      modules: { "actual.scope": inputTotal + outputTotal },
    };
  }
  const ratioBreakdown = (ratios, total) => ratios && typeof ratios === "object"
    ? Object.fromEntries(ATTRIBUTION_OWNERS.map((owner) => [owner, total * positiveNumber(ratios[owner])]))
    : null;
  const inputByOwner = normalizeAttributionBreakdown(raw.input || raw.inputByOwner || ratioBreakdown(raw.inputRatios, inputTotal), inputTotal, fallbackOwner);
  const outputByOwner = normalizeAttributionBreakdown(raw.output || raw.outputByOwner || ratioBreakdown(raw.outputRatios, outputTotal), outputTotal, fallbackOwner === "unknown" ? "task" : fallbackOwner);
  const modules = {};
  const moduleInput = raw.modules && typeof raw.modules === "object" ? raw.modules : {};
  for (const [key, value] of Object.entries(moduleInput)) {
    const n = positiveNumber(value);
    if (n > 0) modules[String(key)] = n;
  }
  if (!Object.keys(modules).length) {
    for (const [owner, value] of Object.entries(inputByOwner)) if (value > 0) modules[`input.${owner}`] = value;
    for (const [owner, value] of Object.entries(outputByOwner)) if (value > 0) modules[`output.${owner}`] = value;
  }
  return {
    mode,
    owner: ATTRIBUTION_OWNERS.includes(fallbackOwner) ? fallbackOwner : "unknown",
    module: String(raw.module || "unknown"),
    source: String(raw.source || (raw.input || raw.output || raw.modules ? "segment-ledger" : "fallback")),
    input: inputByOwner,
    output: outputByOwner,
    modules,
  };
}

function normalizeReference(raw) {
  if (!raw || typeof raw !== "object") return null;
  const inputTokens = positiveNumber(raw.inputTokens ?? raw.input);
  const outputTokens = positiveNumber(raw.outputTokens ?? raw.output);
  const totalTokens = positiveNumber(raw.totalTokens ?? raw.total) || inputTokens + outputTokens;
  if (totalTokens <= 0) return null;
  return {
    inputTokens,
    outputTokens,
    totalTokens,
    source: String(raw.source || "prompt-assembly"),
    confidence: Math.max(0, Math.min(1, Number(raw.confidence ?? 0))),
    estimatorVersion: raw.estimatorVersion ?? null,
  };
}

function idempotencyKey(observation) {
  const c = observation.correlation || {};
  if (c.idempotencyKey) return String(c.idempotencyKey);
  if (!c.requestId && !c.logicalCallId) return `${observation.eventType}|event:${observation.eventId || randomId("key")}`;
  return String(
      [observation.eventType, c.requestId || "", c.logicalCallId || "", c.attempt || 1].join("|"),
  );
}

/** @param {Record<string, any>} input */
export function createObservation(input = {}) {
  const now = new Date().toISOString();
  const usageInput = input.usage || {};
  const usage = normalizeUsage(usageInput, {
    source: input.usageSource || usageInput.source,
    confidence: input.usageConfidence ?? usageInput.confidence,
    estimatorVersion: input.estimatorVersion ?? usageInput.estimatorVersion,
  });
  const scope = input.scope && typeof input.scope === "object" ? input.scope : {};
  const model = input.model && typeof input.model === "object" ? input.model : {};
  const correlation = input.correlation && typeof input.correlation === "object" ? input.correlation : {};
  return {
    schemaVersion: 1,
    eventId: String(input.eventId || randomId("evt")),
    eventType: String(input.eventType || "model.completed"),
    occurredAt: String(input.occurredAt || now),
    base: {
      id: String(input.base?.id || "blend-heart"),
      version: input.base?.version ?? null,
    },
    scope: {
      packId: scope.packId ?? null,
      packVersion: scope.packVersion ?? null,
      topicId: scope.topicId ?? null,
      taskId: scope.taskId ?? null,
      jobId: scope.jobId ?? null,
      sessionId: scope.sessionId ?? null,
      runId: scope.runId ?? null,
      observationId: String(scope.observationId || randomId("obs")),
      phaseId: scope.phaseId ?? null,
      phaseLabel: scope.phaseLabel ?? null,
      nodeId: scope.nodeId ?? scope.node_id ?? null,
      nodeLabel: scope.nodeLabel ?? scope.node_label ?? null,
    },
    model: {
      provider: model.provider ?? null,
      modelId: model.modelId ?? null,
      agentId: model.agentId ?? null,
      hostType: model.hostType ?? input.hostType ?? null,
      hostVersion: model.hostVersion ?? input.hostVersion ?? null,
      apiSurface: model.apiSurface ?? input.apiSurface ?? null,
      requestId: model.requestId ?? null,
    },
    usage,
    basePromptReference: normalizeReference(input.basePromptReference),
    attribution: normalizeAttribution(input.attribution, usage),
    classification: {
      userRequest: Number(input.classification?.userRequest || 0),
      packSystem: Number(input.classification?.packSystem || 0),
      context: Number(input.classification?.context || 0),
      toolOutput: Number(input.classification?.toolOutput || 0),
      memory: Number(input.classification?.memory || 0),
      unknown: Number(input.classification?.unknown || 0),
    },
    result: {
      status: String(input.result?.status || "unknown"),
      latencyMs: Number(input.result?.latencyMs || 0),
      retry: Boolean(input.result?.retry),
      duplicate: Boolean(input.result?.duplicate),
      wasteReason: input.result?.wasteReason ?? null,
    },
    correlation: {
      logicalCallId: correlation.logicalCallId ?? null,
      parentEventId: correlation.parentEventId ?? null,
      requestId: correlation.requestId ?? model.requestId ?? null,
      attempt: Number(correlation.attempt || 1),
      idempotencyKey: idempotencyKey({ eventId: input.eventId || null, eventType: input.eventType || "model.completed", correlation: { ...correlation, requestId: correlation.requestId ?? model.requestId } }),
    },
    privacy: {
      contentHash: input.contentHash ?? null,
      contentLength: Number(input.contentLength || 0),
    },
  };
}

/**
 * @param {string} root
 * @param {Record<string, any>} observation
 */
export function appendObservation(root, observation) {
  try {
    if (readBudget(root).enabled === false) return { ok: true, duplicate: false, skipped: true, reason: "token_meter_disabled" };
    const day = dayKey(new Date(observation.occurredAt));
    const eventFile = eventsPath(root, day);
    const idxFile = indexPath(root, day);
    ensureParent(eventFile);
    ensureParent(idxFile);
    const key = idempotencyKey(observation);
    const existing = fs.existsSync(idxFile)
      ? fs.readFileSync(idxFile, "utf8").split(/\r?\n/).some((line) => line === key)
      : false;
    if (existing) return { ok: true, duplicate: true, path: eventFile, key };
    fs.appendFileSync(eventFile, safeJson(observation) + "\n", "utf8");
    fs.appendFileSync(idxFile, key + "\n", "utf8");
    return { ok: true, duplicate: false, path: eventFile, key };
  } catch (error) {
    return { ok: false, duplicate: false, error: String(error?.message || error) };
  }
}

/**
 * Async counterpart used by the monitoring sidecar. The legacy synchronous
 * writer remains available for compatibility and tests, but task execution
 * must enqueue observations instead of waiting for this function.
 */
export async function appendObservationAsync(root, observation) {
  try {
    if (readBudget(root).enabled === false) return { ok: true, duplicate: false, skipped: true, reason: "token_meter_disabled" };
    const day = dayKey(new Date(observation.occurredAt));
    const eventFile = eventsPath(root, day);
    const idxFile = indexPath(root, day);
    await fs.promises.mkdir(path.dirname(eventFile), { recursive: true });
    await fs.promises.mkdir(path.dirname(idxFile), { recursive: true });
    const key = idempotencyKey(observation);
    let existing = "";
    try { existing = await fs.promises.readFile(idxFile, "utf8"); } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    if (existing.split(/\r?\n/).some((line) => line === key)) return { ok: true, duplicate: true, path: eventFile, key };
    await fs.promises.appendFile(eventFile, safeJson(observation) + "\n", "utf8");
    await fs.promises.appendFile(idxFile, key + "\n", "utf8");
    return { ok: true, duplicate: false, path: eventFile, key };
  } catch (error) {
    return { ok: false, duplicate: false, error: String(error?.message || error) };
  }
}

export function readObservations(root, { day = dayKey(), limit = 10000 } = {}) {
  const file = eventsPath(root, day);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-Math.max(1, Number(limit) || 10000))
    .flatMap((line) => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
}

export function observationStats(observations) {
  const list = Array.isArray(observations) ? observations : [];
  return list.reduce((out, item) => {
    const usage = item?.usage || {};
    const total = Number(usage.totalTokens || 0);
    out.totalTokens += total;
    if (usage.source === "provider" || usage.source === "host") out.measuredTokens += total;
    else if (usage.source === "unknown") out.unknownTokens += total;
    else out.estimatedTokens += total;
    out.events += 1;
    out.basePromptReferenceTokens += positiveNumber(item?.basePromptReference?.totalTokens);
    const source = usage.source || "unknown";
    out.bySource[source] = (out.bySource[source] || 0) + total;
    out.byPack[item?.scope?.packId || "unknown"] = (out.byPack[item?.scope?.packId || "unknown"] || 0) + total;
    out.byModel[item?.model?.modelId || "unknown"] = (out.byModel[item?.model?.modelId || "unknown"] || 0) + total;
    const attr = item?.attribution || {};
    const explicitOwnerAttribution = !["provider", "host"].includes(source) || attr.mode === "owner";
    if (explicitOwnerAttribution) {
      for (const owner of ATTRIBUTION_OWNERS) {
        out.byOwner[owner] += positiveNumber(attr.input?.[owner]) + positiveNumber(attr.output?.[owner]);
      }
      for (const [module, value] of Object.entries(attr.modules || {})) {
        out.byModule[module] = (out.byModule[module] || 0) + positiveNumber(value);
      }
    } else {
      out.byOwner.unknown += total;
      out.unattributedTokens += total;
      out.byModule["actual.scope"] = (out.byModule["actual.scope"] || 0) + total;
    }
    const packId = item?.scope?.packId || "unknown";
    if (!out.byPackAttribution[packId]) out.byPackAttribution[packId] = Object.fromEntries(ATTRIBUTION_OWNERS.map((key) => [key, 0]));
    if (explicitOwnerAttribution) {
      for (const owner of ATTRIBUTION_OWNERS) {
        out.byPackAttribution[packId][owner] += positiveNumber(attr.input?.[owner]) + positiveNumber(attr.output?.[owner]);
      }
    } else {
      out.byPackAttribution[packId].unknown += total;
    }
    const taskId = item?.scope?.taskId || item?.scope?.topicId || "unknown";
    out.byTask[taskId] = (out.byTask[taskId] || 0) + total;
    const nodeId = item?.scope?.nodeId || item?.scope?.node_id || "unknown";
    if (!out.byNode[nodeId]) out.byNode[nodeId] = { id: nodeId, label: item?.scope?.nodeLabel || item?.scope?.node_label || nodeId, total: 0, events: 0 };
    out.byNode[nodeId].total += total;
    out.byNode[nodeId].events += 1;
    if (item?.result?.retry) out.retryTokens += total;
    if (item?.result?.wasteReason) out.wasteTokens += total;
    return out;
  }, {
    events: 0,
    totalTokens: 0,
    measuredTokens: 0,
    estimatedTokens: 0,
    unknownTokens: 0,
    basePromptReferenceTokens: 0,
    unattributedTokens: 0,
    retryTokens: 0,
    wasteTokens: 0,
    byPack: {},
    byModel: {},
    byOwner: Object.fromEntries(ATTRIBUTION_OWNERS.map((key) => [key, 0])),
    byModule: {},
    byPackAttribution: {},
    byTask: {},
    byNode: {},
    bySource: {},
  });
}

export function readBudget(root) {
  const file = path.join(root, "control", "token-meter", "budget.yaml");
  const fallback = {
    enabled: true,
    windows: [
      { id: "team-daytime", scope: "team", timezone: "Asia/Shanghai", start: "09:00", end: "18:00", tokenSoftLimit: 32000000, tokenHardLimit: 40000000, reservationLimit: 44000000, afterWindow: "allow" },
      { id: "off-peak-unlimited", scope: "team", timezone: "Asia/Shanghai", start: "18:00", end: "09:00", tokenSoftLimit: null, tokenHardLimit: null },
    ],
    thresholds: [50, 70, 80, 90, 100],
    policy: { interactiveSoftLimit: "notify", interactiveHardLimit: "notify", batchHardLimit: "notify", enforcement: "notify_only", reservationExpiryMinutes: 30, unknownUsage: "allow_with_estimate" },
    version: 1,
  };
  if (!fs.existsSync(file)) return fallback;
  try {
    const raw = fs.readFileSync(file, "utf8").trim();
    if (raw.startsWith("{")) {
      const parsed = JSON.parse(raw);
      // 新口径使用 provider_quota + alerts；保留旧 windows 结构只为兼容历史配置和迁移。
      if (parsed.provider_quota || parsed.providerQuota || parsed.alerts) {
        return {
          enabled: parsed.enabled !== false,
          provider_quota: parsed.provider_quota || parsed.providerQuota || {},
          alerts: parsed.alerts || {},
          policy: parsed.policy || fallback.policy,
          version: Number(parsed.version || fallback.version),
          windows: Array.isArray(parsed.windows) ? parsed.windows : [],
          thresholds: Array.isArray(parsed.thresholds) ? parsed.thresholds : fallback.thresholds,
        };
      }
      return { ...fallback, ...parsed };
    }
  } catch { /* fail-open to defaults */ }
  return fallback;
}

function minutesInZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return h * 60 + m;
}

function parseMinutes(value) {
  const [h, m] = String(value || "00:00").split(":").map(Number);
  return Math.max(0, Math.min(1439, (h || 0) * 60 + (m || 0)));
}

function inWindow(nowMinutes, start, end) {
  if (start === end) return true;
  return start < end ? nowMinutes >= start && nowMinutes < end : nowMinutes >= start || nowMinutes < end;
}

export function activeBudgetWindow(budget, now = new Date()) {
  const windows = Array.isArray(budget?.windows) ? budget.windows : [];
  for (const win of windows) {
    const tz = String(win.timezone || "Asia/Shanghai");
    const nowMinutes = minutesInZone(now, tz);
    if (inWindow(nowMinutes, parseMinutes(win.start), parseMinutes(win.end))) return { ...win, nowMinutes, timezone: tz };
  }
  return null;
}

export function evaluateBudget(snapshot, budget, now = new Date()) {
  const win = activeBudgetWindow(budget, now);
  const consumed = Number(snapshot?.consumedTokens || 0);
  const inFlight = Number(snapshot?.inFlightTokens || 0);
  const reserved = Number(snapshot?.reservedTokens || 0);
  const effectiveUsage = consumed + inFlight + reserved;
  const hard = win?.tokenHardLimit == null ? null : Number(win.tokenHardLimit);
  const soft = win?.tokenSoftLimit == null ? null : Number(win.tokenSoftLimit);
  const ratio = hard && hard > 0 ? effectiveUsage / hard : 0;
  let level = "unlimited";
  if (hard != null && effectiveUsage >= hard) level = "hard";
  else if (soft != null && effectiveUsage >= soft) level = "soft";
  return {
    windowId: win?.id || null,
    window: win,
    consumedTokens: consumed,
    inFlightTokens: inFlight,
    reservedTokens: reserved,
    effectiveUsage,
    hardLimit: hard,
    softLimit: soft,
    ratio,
    level,
    // 预算线只负责提醒，不阻断任务；真实 provider 配额仍由 provider 自己处理。
    allowed: true,
    action: level === "hard" ? "notify_hard" : level === "soft" ? "notify_soft" : "none",
    enforcement: "notify_only",
  };
}

export { dayKey };
