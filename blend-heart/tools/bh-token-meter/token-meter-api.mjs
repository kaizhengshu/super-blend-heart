import fs from "node:fs";
import path from "node:path";
import {
  dayKey,
  evaluateBudget,
  observationStats,
  readBudget,
  readObservations,
} from "../../.opencode/lib/bh-token-observation-lib.js";
import { readObservationHealth } from "../../.opencode/lib/bh-token-observation-queue.js";
import { readProviderQuota } from "./quota-provider.mjs";

function budgetFile(root) {
  return path.join(root, "control", "token-meter", "budget.yaml");
}

function auditFile(root) {
  return path.join(root, ".bh-base", "token-meter", "budget-audit.jsonl");
}

function normalizeWindow(win, index) {
  const x = win && typeof win === "object" ? win : {};
  const n = (v) => (v == null || v === "" ? null : Number(v));
  return {
    id: String(x.id || `window-${index + 1}`),
    scope: String(x.scope || "team"),
    timezone: String(x.timezone || "Asia/Shanghai"),
    start: String(x.start || "00:00"),
    end: String(x.end || "00:00"),
    tokenSoftLimit: n(x.tokenSoftLimit ?? x.token_soft_limit),
    tokenHardLimit: n(x.tokenHardLimit ?? x.token_hard_limit),
    reservationLimit: n(x.reservationLimit ?? x.reservation_limit),
    afterWindow: String(x.afterWindow || "allow"),
  };
}

function windowSegments(start, end) {
  const toMinutes = (value) => {
    const [h, m] = String(value).split(":").map(Number);
    return h * 60 + m;
  };
  const a = toMinutes(start);
  const b = toMinutes(end);
  if (a === b) return [[0, 1440]];
  return a < b ? [[a, b]] : [[a, 1440], [0, b]];
}

function windowsOverlap(a, b) {
  if (String(a.timezone || "Asia/Shanghai") !== String(b.timezone || "Asia/Shanghai")) return false;
  return windowSegments(a.start, a.end).some(([as, ae]) => windowSegments(b.start, b.end).some(([bs, be]) => as < be && bs < ae));
}

export function validateBudget(input) {
  const body = input && typeof input === "object" ? input : {};
  const providerQuota = body.provider_quota || body.providerQuota;
  if (providerQuota || body.alerts) {
    const errors = [];
    if (providerQuota && typeof providerQuota !== "object") errors.push({ field: "provider_quota", message: "公司额度适配配置必须是对象" });
    if (providerQuota?.refresh_minutes != null && (!Number.isFinite(Number(providerQuota.refresh_minutes)) || Number(providerQuota.refresh_minutes) < 1)) errors.push({ field: "provider_quota.refresh_minutes", message: "刷新间隔必须是正数" });
    if (providerQuota?.timeout_ms != null && (!Number.isFinite(Number(providerQuota.timeout_ms)) || Number(providerQuota.timeout_ms) < 100)) errors.push({ field: "provider_quota.timeout_ms", message: "超时必须不小于 100ms" });
    const alerts = body.alerts && typeof body.alerts === "object" ? body.alerts : {};
    for (const key of ["remaining_percent", "local_estimated_ratio", "local_retry_waste_ratio"]) {
      if (alerts[key] != null && (!Array.isArray(alerts[key]) || alerts[key].some((value) => !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100))) errors.push({ field: `alerts.${key}`, message: "提醒阈值必须是 0 到 100 的数字数组" });
    }
    if (body.policy?.enforcement != null && body.policy.enforcement !== "notify_only") errors.push({ field: "policy.enforcement", message: "当前策略只允许 notify_only（仅提示）" });
    return {
      ok: errors.length === 0,
      errors,
      budget: {
        enabled: body.enabled !== false,
        provider_quota: { adapter: "company-llm-usage-api", refresh_minutes: 5, timeout_ms: 3000, on_unavailable: "show_unknown", ...(providerQuota || {}) },
        alerts: { remaining_percent: [30, 15, 5], local_estimated_ratio: [30, 50], local_retry_waste_ratio: [10, 20], ...alerts },
        policy: { enforcement: "notify_only", unknown_usage: "allow_with_estimate", ...(body.policy || {}) },
        version: Number(body.version || 1),
      },
    };
  }
  const windows = Array.isArray(body.windows) ? body.windows.map(normalizeWindow) : [];
  const errors = [];
  if (!windows.length) errors.push({ field: "windows", message: "至少需要一个预算窗口" });
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  for (const [i, win] of windows.entries()) {
    if (!timeRe.test(win.start) || !timeRe.test(win.end)) errors.push({ field: `windows.${i}.time`, message: "时间必须是 HH:mm" });
    if (win.tokenSoftLimit != null && (!Number.isFinite(win.tokenSoftLimit) || win.tokenSoftLimit < 0)) errors.push({ field: `windows.${i}.tokenSoftLimit`, message: "soft limit 必须为非负数或 null" });
    if (win.tokenHardLimit != null && (!Number.isFinite(win.tokenHardLimit) || win.tokenHardLimit < 0)) errors.push({ field: `windows.${i}.tokenHardLimit`, message: "hard limit 必须为非负数或 null" });
    if (win.tokenSoftLimit != null && win.tokenHardLimit != null && win.tokenSoftLimit > win.tokenHardLimit) errors.push({ field: `windows.${i}.tokenSoftLimit`, message: "soft limit 不能大于 hard limit" });
  }
  for (let i = 0; i < windows.length; i += 1) {
    for (let j = i + 1; j < windows.length; j += 1) {
      if (windowsOverlap(windows[i], windows[j])) errors.push({ field: `windows.${j}`, message: `与窗口 ${windows[i].id} 在同一时区存在时间重叠` });
    }
  }
  const policy = body.policy && typeof body.policy === "object" ? body.policy : {};
  for (const key of ["interactiveSoftLimit", "interactiveHardLimit", "batchHardLimit"]) {
    if (policy[key] != null && policy[key] !== "notify") errors.push({ field: `policy.${key}`, message: "当前策略只允许 notify（仅提示）" });
  }
  if (policy.enforcement != null && policy.enforcement !== "notify_only") errors.push({ field: "policy.enforcement", message: "当前策略只允许 notify_only（仅提示）" });
  const thresholds = Array.isArray(body.thresholds) ? body.thresholds.map(Number) : [50, 70, 80, 90, 100];
  if (thresholds.some((x) => !Number.isFinite(x) || x <= 0 || x > 100)) errors.push({ field: "thresholds", message: "阈值必须在 0 到 100 之间" });
  return {
    ok: errors.length === 0,
    errors,
    budget: {
      enabled: body.enabled !== false,
      windows,
      thresholds: [...new Set(thresholds)].sort((a, b) => a - b),
      policy: { interactiveSoftLimit: "notify", interactiveHardLimit: "notify", batchHardLimit: "notify", enforcement: "notify_only", ...(body.policy || {}) },
      version: Number(body.version || 1),
    },
  };
}

export function saveBudget(root, input, changedBy = "console") {
  const checked = validateBudget(input);
  if (!checked.ok) return checked;
  const file = budgetFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const next = { ...checked.budget, version: Number(checked.budget.version || 1) + 1 };
  const temp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temp, JSON.stringify(next, null, 2) + "\n", "utf8");
  fs.renameSync(temp, file);
  const audit = auditFile(root);
  fs.mkdirSync(path.dirname(audit), { recursive: true });
  fs.appendFileSync(audit, JSON.stringify({ at: new Date().toISOString(), changedBy, version: next.version }) + "\n", "utf8");
  return { ok: true, budget: next, effectiveAt: new Date().toISOString() };
}

export function tokenMeterOverview(root, now = new Date()) {
  const observations = readObservations(root, { day: dayKey(now), limit: 50000 });
  const stats = observationStats(observations);
  const budget = readBudget(root);
  const legacyDecision = budget.windows?.length
    ? evaluateBudget({ consumedTokens: stats.totalTokens, inFlightTokens: 0, reservedTokens: 0 }, budget, now)
    : { windowId: null, window: null, consumedTokens: stats.totalTokens, inFlightTokens: 0, reservedTokens: 0, effectiveUsage: stats.totalTokens, hardLimit: null, softLimit: null, ratio: 0, level: "not_configured", allowed: true, action: "none", enforcement: "notify_only", source: "legacy_local" };
  const providerQuota = readProviderQuota(root, budget.provider_quota || budget.providerQuota || {});
  const localAlerts = localAlertSnapshot(stats, budget);
  const parseMinutes = (value) => { const [h, m] = String(value || "00:00").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
  const activeWindow = legacyDecision.window;
  let forecastTokens = stats.totalTokens;
  let forecastRatePerHour = 0;
  let forecastMinutesRemaining = 0;
  if (activeWindow?.tokenHardLimit != null && activeWindow?.nowMinutes != null) {
    const start = parseMinutes(activeWindow.start);
    const end = parseMinutes(activeWindow.end);
    const duration = start === end ? 1440 : start < end ? end - start : 1440 - start + end;
    const elapsed = start === end ? activeWindow.nowMinutes : (activeWindow.nowMinutes - start + 1440) % 1440;
    forecastMinutesRemaining = Math.max(0, duration - elapsed);
    const relevant = observations.filter((row) => {
      const parts = new Intl.DateTimeFormat("en-GB", { timeZone: activeWindow.timezone || "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(row.occurredAt));
      const minute = Number(parts.find((p) => p.type === "hour")?.value || 0) * 60 + Number(parts.find((p) => p.type === "minute")?.value || 0);
      return start === end || (start < end ? minute >= start && minute <= activeWindow.nowMinutes : minute >= start || minute <= activeWindow.nowMinutes);
    });
    const windowTokens = observationStats(relevant).totalTokens;
    forecastRatePerHour = elapsed > 0 ? windowTokens / (elapsed / 60) : 0;
    forecastTokens = Math.round(windowTokens + forecastRatePerHour * (forecastMinutesRemaining / 60));
  }
  const nextEffectiveAt = activeWindow?.end || null;
  const errors = observations.filter((x) => x?.result?.status === "failed").length;
  const retries = observations.filter((x) => x?.result?.retry).length;
  return {
    day: dayKey(now),
    stats,
    budget: legacyDecision,
    providerQuota,
    blendHeart: {
      totalTokens: stats.totalTokens,
      measuredTokens: stats.measuredTokens,
      estimatedTokens: stats.estimatedTokens,
      unknownTokens: stats.unknownTokens,
      retryTokens: stats.retryTokens,
      wasteTokens: stats.wasteTokens,
      basePromptReferenceTokens: stats.basePromptReferenceTokens,
      unattributedTokens: stats.unattributedTokens,
      events: stats.events,
      bySource: stats.bySource,
      localAlerts,
      byOwner: stats.byOwner,
      byPack: stats.byPack,
      byTask: stats.byTask,
      byNode: stats.byNode,
    },
    forecast: { tokens: forecastTokens, ratePerHour: Math.round(forecastRatePerHour), minutesRemaining: forecastMinutesRemaining, nextEffectiveAt, source: "blend_heart_local" },
    health: {
      ledger: { status: "ok", events: stats.events, estimatedRatio: stats.totalTokens ? stats.estimatedTokens / stats.totalTokens : 0 },
      provider: { status: errors ? "degraded" : "ok", failedEvents: errors },
      retry: { status: retries > 0 ? "watch" : "ok", retries },
      context: { status: "unknown", reason: "context probe not yet attached" },
      compaction: { status: "unknown", reason: "compaction probe not yet attached" },
      budget: { status: localAlerts.level === "warning" ? "warning" : "ok", source: "blend_heart_local" },
      monitor: readObservationHealth(root) || { status: "unknown", mode: "fail_open", reason: "尚未收到旁路 writer 健康快照" },
    },
  };
}

function localAlertSnapshot(stats, budget) {
  const config = budget?.alerts && typeof budget.alerts === "object" ? budget.alerts : {};
  const estimateRatio = stats.totalTokens ? stats.estimatedTokens / stats.totalTokens : 0;
  const retryWasteRatio = stats.totalTokens ? stats.wasteTokens / stats.totalTokens : 0;
  const estimatedThreshold = Number(config.local_estimated_ratio?.[1] ?? config.localEstimatedRatio?.[1] ?? 0.5) / (Number(config.local_estimated_ratio?.[1] ?? config.localEstimatedRatio?.[1] ?? 50) > 1 ? 100 : 1);
  const retryThreshold = Number(config.local_retry_waste_ratio?.[1] ?? config.localRetryWasteRatio?.[1] ?? 0.2) / (Number(config.local_retry_waste_ratio?.[1] ?? config.localRetryWasteRatio?.[1] ?? 20) > 1 ? 100 : 1);
  const messages = [];
  if (estimatedThreshold > 0 && estimateRatio >= estimatedThreshold) messages.push("估算 Token 占比偏高");
  if (retryThreshold > 0 && retryWasteRatio >= retryThreshold) messages.push("重试/浪费 Token 占比偏高");
  return { level: messages.length ? "warning" : "ok", estimateRatio, retryWasteRatio, messages, enforcement: "notify_only" };
}

export function tokenMeterEvents(root, query = {}) {
  const rows = readObservations(root, { day: query.day || dayKey(), limit: Number(query.limit || 500) });
  return rows.reverse();
}

function addAttribution(target, observation) {
  const attr = observation?.attribution || {};
  const source = String(observation?.usage?.source || "unknown");
  const total = Number(observation?.usage?.totalTokens || 0);
  if (["provider", "host"].includes(source) && attr.mode !== "owner") {
    target.unknown = (target.unknown || 0) + total;
    return;
  }
  for (const owner of ["base", "pack", "task", "unknown"]) {
    target[owner] = (target[owner] || 0) + Number(attr.input?.[owner] || 0) + Number(attr.output?.[owner] || 0);
  }
}

function recordIds(row) {
  const rawTask = String(row?.scope?.taskId || "");
  return { taskId: row?.scope?.topicId || (rawTask.startsWith("job-") ? null : row?.scope?.taskId) || "unknown", jobId: row?.scope?.jobId || (rawTask.startsWith("job-") ? rawTask : null) || "unknown" };
}

export function tokenMeterBreakdown(root, query = {}) {
  const rows = readObservations(root, { day: query.day || dayKey(), limit: Number(query.limit || 50000) }).filter((row) => {
    const { taskId, jobId } = recordIds(row);
    const packId = row?.scope?.packId || "unknown";
    const modelId = row?.model?.modelId || "unknown";
    if (query.taskId && taskId !== String(query.taskId)) return false;
    if (query.jobId && jobId !== String(query.jobId)) return false;
    if (query.packId && packId !== String(query.packId)) return false;
    if (query.modelId && modelId !== String(query.modelId)) return false;
    const nodeId = row?.scope?.nodeId || row?.scope?.node_id || "unknown";
    if (query.nodeId && nodeId !== String(query.nodeId)) return false;
    return true;
  });
  const byOwner = { base: 0, pack: 0, task: 0, unknown: 0 };
  const byModule = {};
  const byPack = {};
  const byTask = {};
  const byJob = {};
  const byNode = {};
  let basePromptReferenceTokens = 0;
  let actualTokens = 0;
  let unattributedTokens = 0;
  for (const row of rows) {
    const own = { base: 0, pack: 0, task: 0, unknown: 0 };
    addAttribution(own, row);
    for (const key of Object.keys(byOwner)) byOwner[key] += own[key];
    const rowTotal = Number(row?.usage?.totalTokens || 0);
    actualTokens += rowTotal;
    basePromptReferenceTokens += Number(row?.basePromptReference?.totalTokens || 0);
    const hostTotalOnly = ["provider", "host"].includes(String(row?.usage?.source || "unknown")) && row?.attribution?.mode !== "owner";
    if (hostTotalOnly) {
      unattributedTokens += rowTotal;
      byModule["actual.scope"] = (byModule["actual.scope"] || 0) + rowTotal;
    } else {
      for (const [module, value] of Object.entries(row?.attribution?.modules || {})) byModule[module] = (byModule[module] || 0) + Number(value || 0);
    }
    const packId = row?.scope?.packId || "unknown";
    if (!byPack[packId]) byPack[packId] = { total: 0, basePromptReference: 0, base: 0, pack: 0, task: 0, unknown: 0 };
    byPack[packId].total += rowTotal;
    byPack[packId].basePromptReference += Number(row?.basePromptReference?.totalTokens || 0);
    for (const key of ["base", "pack", "task", "unknown"]) byPack[packId][key] += own[key];
    const { taskId, jobId } = recordIds(row);
    if (!byTask[taskId]) byTask[taskId] = { total: 0, basePromptReference: 0, base: 0, pack: 0, task: 0, unknown: 0, events: 0, measured: 0, estimated: 0, byModule: {}, byModel: {}, byNode: {} };
    byTask[taskId].total += rowTotal;
    byTask[taskId].basePromptReference += Number(row?.basePromptReference?.totalTokens || 0);
    byTask[taskId].events += 1;
    for (const key of ["base", "pack", "task", "unknown"]) byTask[taskId][key] += own[key];
    if (row?.usage?.source === "host" || row?.usage?.source === "provider") byTask[taskId].measured += rowTotal;
    else if (row?.usage?.source === "unknown") byTask[taskId].estimated += rowTotal;
    else byTask[taskId].estimated += rowTotal;
    if (hostTotalOnly) byTask[taskId].byModule["actual.scope"] = (byTask[taskId].byModule["actual.scope"] || 0) + rowTotal;
    else for (const [module, value] of Object.entries(row?.attribution?.modules || {})) byTask[taskId].byModule[module] = (byTask[taskId].byModule[module] || 0) + Number(value || 0);
    const modelId = row?.model?.modelId || "unknown";
    byTask[taskId].byModel[modelId] = (byTask[taskId].byModel[modelId] || 0) + rowTotal;
    const nodeId = row?.scope?.nodeId || row?.scope?.node_id || "unknown";
    const nodeLabel = row?.scope?.nodeLabel || row?.scope?.node_label || nodeId;
    if (!byNode[nodeId]) byNode[nodeId] = { id: nodeId, label: nodeLabel, total: 0, basePromptReference: 0, base: 0, pack: 0, task: 0, unknown: 0, events: 0 };
    byNode[nodeId].total += rowTotal;
    byNode[nodeId].basePromptReference += Number(row?.basePromptReference?.totalTokens || 0);
    byNode[nodeId].events += 1;
    for (const key of ["base", "pack", "task", "unknown"]) byNode[nodeId][key] += own[key];
    byTask[taskId].byNode[nodeId] = (byTask[taskId].byNode[nodeId] || 0) + rowTotal;
    if (!byJob[jobId]) byJob[jobId] = { id: jobId, total: 0, basePromptReference: 0, events: 0, byTask: {} };
    byJob[jobId].total += rowTotal;
    byJob[jobId].basePromptReference += Number(row?.basePromptReference?.totalTokens || 0);
    byJob[jobId].events += 1;
    byJob[jobId].byTask[taskId] = (byJob[jobId].byTask[taskId] || 0) + rowTotal;
  }
  const total = actualTokens;
  return {
    day: query.day || dayKey(),
    total,
    actualTokens,
    basePromptReferenceTokens,
    unattributedTokens,
    byOwner,
    byModule,
    byPack,
    byTask,
    byJob,
    byNode,
    baseShare: total ? byOwner.base / total : 0,
    packShare: total ? byOwner.pack / total : 0,
    taskShare: total ? byOwner.task / total : 0,
  };
}

export function tokenMeterTimeseries(root, query = {}) {
  const rows = readObservations(root, { day: query.day || dayKey(), limit: Number(query.limit || 50000) }).filter((row) => {
    const { taskId, jobId } = recordIds(row);
    const packId = row?.scope?.packId || "unknown";
    const modelId = row?.model?.modelId || "unknown";
    const nodeId = row?.scope?.nodeId || row?.scope?.node_id || "unknown";
    return (!query.taskId || taskId === String(query.taskId))
      && (!query.jobId || jobId === String(query.jobId))
      && (!query.packId || packId === String(query.packId))
      && (!query.modelId || modelId === String(query.modelId))
      && (!query.nodeId || nodeId === String(query.nodeId));
  });
  const buckets = new Map();
  for (const row of rows) {
    const date = new Date(row.occurredAt);
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
    const hour = parts.find((part) => part.type === "hour")?.value || "00";
    const key = `${hour}:00`;
    if (!buckets.has(key)) buckets.set(key, { bucket: key, total: 0, basePromptReference: 0, base: 0, pack: 0, task: 0, unknown: 0, events: 0 });
    const item = buckets.get(key);
    item.total += Number(row?.usage?.totalTokens || 0);
    item.basePromptReference += Number(row?.basePromptReference?.totalTokens || 0);
    item.events += 1;
    addAttribution(item, row);
  }
  return { day: query.day || dayKey(), points: [...buckets.values()].sort((a, b) => a.bucket.localeCompare(b.bucket)) };
}

export function tokenMeterTasks(root, query = {}) {
  const breakdown = tokenMeterBreakdown(root, query);
  return {
    day: breakdown.day,
    tasks: Object.entries(breakdown.byTask || {})
      .map(([taskId, value]) => ({ taskId, ...value }))
      .sort((a, b) => b.total - a.total),
    jobs: Object.values(breakdown.byJob || {}).sort((a, b) => b.total - a.total),
  };
}

export function tokenMeterAlerts(root, now = new Date()) {
  const overview = tokenMeterOverview(root, now);
  const decision = overview.budget;
  const local = overview.blendHeart?.localAlerts || {};
  const provider = overview.providerQuota || {};
  const providerActive = provider.status === "ok" && provider.remainingPercent !== null && provider.remainingPercent <= 30;
  const active = decision.action !== "none" || local.level === "warning" || providerActive;
  const messages = [];
  if (providerActive) messages.push(`公司额度剩余 ${provider.remainingPercent.toFixed(1)}%`);
  if (local.messages?.length) messages.push(...local.messages);
  if (decision.action !== "none") messages.push(decision.level === "hard" ? "旧版本地提醒线已触发" : "旧版本地提醒线接近");
  return {
    day: overview.day,
    active,
    level: providerActive ? "provider_warning" : local.level === "warning" ? "local_warning" : decision.level,
    action: active ? "notify" : "none",
    enforcement: "notify_only",
    dedupeKey: `${overview.day}:${provider.windowId || "none"}:${provider.status}:${local.level}:${decision.level}`,
    message: messages.join("；") || (provider.status === "unavailable" ? "公司额度接口尚未接入；blend-heart 本地观测仍在记录" : "当前用量正常"),
    messages,
    providerQuota: provider,
    local: local,
  };
}

export function cleanupTokenMeter(root, { beforeDay } = {}) {
  if (!beforeDay) return { ok: false, removed: 0, message: "需要 beforeDay（YYYY-MM-DD）" };
  const dir = path.join(root, ".bh-base", "token-meter");
  let removed = 0;
  for (const subdir of ["events", "indexes"]) {
    const target = path.join(dir, subdir);
    if (!fs.existsSync(target)) continue;
    for (const file of fs.readdirSync(target)) {
      if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(file) && file.slice(0, 10) < beforeDay) {
        fs.unlinkSync(path.join(target, file));
        removed += 1;
      }
    }
  }
  return { ok: true, removed, beforeDay };
}

export function tokenMeterBudgetAudit(root) {
  const file = auditFile(root);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-100).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  }).reverse();
}
