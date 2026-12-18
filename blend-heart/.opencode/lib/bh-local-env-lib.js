/**
 * 本机工具链环境 — 用户目录 local-env.yaml 真源 + 只读探测 + 环境门禁生成。
 *
 * 三个消费者共用同一份 snapshot（按 config mtime 缓存）：
 *   - 交互会话 system-nudge（agent 版，经 applyEnvNudgeToSystemNudge 落盘）
 *   - 批跑任务 prompt（agent 版，经 resolveAgentEnvGate）
 *   - 融融监看 prompt（supervisor 版，经 resolveSupervisorEnvGate）
 */
import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { resolveUserConfig } from "./bh-user-config-lib.js";

export const LOCAL_ENV_REL = "config/local-env.yaml";
export const LOCAL_ENV_USER_FILE = "local-env.yaml";
export const LOCAL_ENV_EXAMPLE_REL = "config/local-env.yaml.example";
export const ENV_GATE_BEGIN = "<!-- [bh-env-gate] begin -->";
export const ENV_GATE_END = "<!-- [bh-env-gate] end -->";

const TOOL_LABELS = {
  mvn: "mvn",
  java_home: "JAVA_HOME",
  mysql: "本地数据库连接",
};

const DEFAULT_TOOLS = {
  mvn: { enabled: false, path: "" },
  java_home: { enabled: false, path: "" },
  // 这是用户声明的本机连接能力，不保存或探测任何业务数据库连接参数。
  mysql: { enabled: false },
};

// 本机身份：日报推送等需要标识「哪个用户/哪台机器」的场景使用。
const DEFAULT_IDENTITY = { userId: "" };

function normalizeUserId(value) {
  return String(value ?? "").trim();
}

function localEnvLocation(root) {
  const location = resolveUserConfig({
    root,
    fileName: LOCAL_ENV_USER_FILE,
    legacyRel: LOCAL_ENV_REL,
  });
  const defaultAbs = path.join(root, LOCAL_ENV_EXAMPLE_REL);
  return {
    ...location,
    abs: location.exists
      ? location.abs
      : fs.existsSync(defaultAbs)
        ? defaultAbs
        : location.userAbs,
    defaultAbs,
  };
}

function localEnvAbs(root) {
  return localEnvLocation(root).abs;
}

/**
 * 是否配置过本机工具环境：任一工具开关为 enabled 即算「已配置」。
 * 全关（或从未保存过配置）视为「没配」，调用方据此不注入环境门禁块，
 * 避免把未启用的工具一律报成「缺失」而阻塞任务。
 * @param {{ tools?: Record<string, { enabled?: boolean }> }} [config]
 */
export function isLocalEnvConfigured(config) {
  const tools = config?.tools || {};
  return Object.keys(DEFAULT_TOOLS).some((key) => Boolean(tools[key]?.enabled));
}

export function localEnvConfigExists(root) {
  const location = localEnvLocation(root);
  return location.exists || fs.existsSync(location.defaultAbs);
}

export function loadLocalEnvConfig(root) {
  const abs = localEnvAbs(root);
  const empty = { env_version: 1, tools: structuredClone(DEFAULT_TOOLS), identity: structuredClone(DEFAULT_IDENTITY) };
  if (!fs.existsSync(abs)) return empty;
  try {
    const doc = parseYaml(fs.readFileSync(abs, "utf8")) || {};
    const tools = structuredClone(DEFAULT_TOOLS);
    for (const key of Object.keys(tools)) {
      const t = doc?.tools?.[key];
      if (t && typeof t === "object") {
        // 旧版的 host/port/账号字段一律不带入运行时视图。
        tools[key] = key === "mysql"
          ? { enabled: Boolean(t.enabled) }
          : { ...tools[key], ...t };
      }
    }
    const identity = { userId: normalizeUserId(doc?.identity?.userId) };
    return { env_version: Number(doc.env_version || 1), tools, identity };
  } catch {
    return empty;
  }
}

export function saveLocalEnvConfig(root, config) {
  const abs = localEnvLocation(root).userAbs;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tools = {};
  for (const key of Object.keys(DEFAULT_TOOLS)) {
    tools[key] = key === "mysql"
      ? { enabled: Boolean(config?.tools?.mysql?.enabled) }
      : { ...DEFAULT_TOOLS[key], ...(config?.tools?.[key] || {}) };
  }
  const identity = { userId: normalizeUserId(config?.identity?.userId) };
  const doc = { env_version: Number(config?.env_version || 1), tools, identity };
  fs.writeFileSync(abs, stringifyYaml(doc), "utf8");
  return doc;
}

/** 本机用户编号；未配置时返回空字符串，由调用方决定回退策略。 */
export function getLocalUserId(root) {
  return normalizeUserId(loadLocalEnvConfig(root).identity?.userId);
}

function fileExists(p) {
  return Boolean(p) && fs.existsSync(String(p));
}

function mvnExists(p) {
  if (fileExists(p)) return true;
  if (!String(p || "").trim()) {
    for (const dir of (process.env.PATH || "").split(path.delimiter)) {
      if (fileExists(path.join(dir, "mvn.cmd")) || fileExists(path.join(dir, "mvn"))) {
        return true;
      }
    }
  }
  return false;
}

function javaHomeExists(p) {
  if (!fileExists(p)) return false;
  return fileExists(path.join(String(p), "bin", "java.exe"));
}

/**
 * 检查控制台正在编辑的单个工具路径，不读取或写入配置文件。
 * @param {string} key
 * @param {string} rawPath
 */
export function checkLocalEnvPath(key, rawPath) {
  const raw = String(rawPath || "").trim();
  if (!raw) return { ok: false, reason: "未填写路径" };
  const normalizedPath = path.normalize(raw);
  if (key === "mvn") {
    return mvnExists(normalizedPath)
      ? { ok: true, reason: `路径存在：${normalizedPath}`, normalizedPath }
      : { ok: false, reason: `路径不存在：${normalizedPath}`, normalizedPath };
  }
  if (key === "java_home") {
    return javaHomeExists(normalizedPath)
      ? { ok: true, reason: "目录与 bin/java.exe 均存在", normalizedPath }
      : { ok: false, reason: fs.existsSync(normalizedPath) ? `未找到 ${path.join(normalizedPath, "bin", "java.exe")}` : `目录不存在：${normalizedPath}`, normalizedPath };
  }
  return { ok: false, reason: "不支持的工具类型" };
}

export async function probeLocalEnv(root, config) {
  const cfg = config || loadLocalEnvConfig(root);
  const t = cfg.tools || DEFAULT_TOOLS;
  const available = [];
  const missing = [];
  const details = {};

  const mvn = t.mvn || {};
  let mvnOk = false;
  let mvnReason = "";
  if (!mvn.enabled) mvnReason = "未启用，未参与探测";
  else if (mvnExists(mvn.path)) {
    mvnOk = true;
    mvnReason = String(mvn.path || "").trim() ? `路径存在：${mvn.path}` : "PATH 中已找到 mvn";
  } else {
    mvnReason = String(mvn.path || "").trim()
      ? `路径不存在：${mvn.path}`
      : "未填写路径，PATH 中未找到 mvn/mvn.cmd";
  }
  if (mvnOk) available.push("mvn");
  else missing.push("mvn");
  details.mvn = { ok: mvnOk, reason: mvnReason };

  const javaHome = t.java_home || {};
  let javaOk = false;
  let javaReason = "";
  if (!javaHome.enabled) javaReason = "未启用，未参与探测";
  else if (javaHomeExists(javaHome.path)) {
    javaOk = true;
    javaReason = "目录与 bin/java.exe 均存在";
  } else {
    const raw = String(javaHome.path || "").trim();
    javaReason = !raw
      ? "未填写 JAVA_HOME 路径"
      : fs.existsSync(raw)
        ? `未找到 ${path.join(raw, "bin", "java.exe")}`
        : `目录不存在：${raw}`;
  }
  if (javaOk) available.push("java_home");
  else missing.push("java_home");
  details.java_home = { ok: javaOk, reason: javaReason, path: String(javaHome.path || "").trim() };

  const mysqlOk = Boolean(t.mysql?.enabled);
  const mysqlReason = mysqlOk
    ? "已声明支持本地连接数据库"
    : "未声明支持本地连接数据库";
  if (mysqlOk) available.push("mysql");
  else missing.push("mysql");
  details.mysql = { ok: mysqlOk, reason: mysqlReason };

  return { available, missing, details, configured: isLocalEnvConfigured(cfg) };
}

export function buildEnvGate(snapshot, role) {
  // 没配置（所有工具开关都未开启）时不生成门禁块，避免把未启用工具当缺失拦任务。
  if (snapshot && snapshot.configured === false) return "";
  const available = (snapshot.available || []).map((k) => TOOL_LABELS[k] || k);
  const missing = (snapshot.missing || []).map((k) => TOOL_LABELS[k] || k);
  const availText = available.length ? available.join("、") : "（无）";
  const missingText = missing.length ? missing.join("、") : "（无）";
  const lines = [ENV_GATE_BEGIN];
  if (role === "supervisor") {
    lines.push("【本机工具环境约束】");
    lines.push(`可用：${availText}`);
    lines.push(`缺失：${missingText}${missing.length ? "（环境硬约束，非执行 Agent 失职）" : ""}`);
    if (missing.length) {
      lines.push("- 执行 Agent 跳过依赖缺失工具的步骤是正确行为，不要要求其执行或重试。");
      lines.push("- 若 completed=false 且 blocked_reason 指向缺失工具，按环境阻塞判 needs_user 或验收，不要反复催办。");
      lines.push("- 作业设置了 forceComplete（必须完成、不转待用户）时：completed=false 且 blocked_reason 指向缺失工具 → 直接判 verified 验收放行（可做部分完成即按完成收口），不要转 needs_user 也不要反复 confirm。");
    }
  } else {
    lines.push("【本机工具环境】");
    lines.push(`可用：${availText}`);
    lines.push(`缺失：${missingText}`);
    if (snapshot.details?.mvn?.ok && snapshot.details.mvn.reason?.startsWith("路径存在：")) {
      lines.push(`- mvn 路径：${String(snapshot.details.mvn.reason).slice("路径存在：".length)}`);
    }
    if (snapshot.details?.java_home?.ok) {
      const configuredJavaHome = String(snapshot.details.java_home.path || "").trim();
      if (configuredJavaHome) lines.push(`- JAVA_HOME：${configuredJavaHome}`);
    }
    if (snapshot.details?.mvn?.ok || snapshot.details?.java_home?.ok) {
      lines.push("- 执行 Maven/Java 步骤时优先使用上述配置；不要修改系统级环境变量。");
    }
    if (missing.length) {
      lines.push("- 禁止一切与缺失工具相关的动作与工具调用；依赖缺失工具的步骤跳过并记 blocked_reason。");
    }
  }
  lines.push(ENV_GATE_END);
  return lines.join("\n");
}

/** 缺失工具的用户可读标签，供收口判据匹配 */
export function envMissingToolLabels(snapshot) {
  return (snapshot?.missing || []).map((k) => TOOL_LABELS[k] || k);
}

let snapshotCache = { key: "", snapshot: null };

export async function getEnvSnapshot(root) {
  const abs = localEnvAbs(root);
  let mtime = -1;
  try {
    mtime = fs.statSync(abs).mtimeMs;
  } catch {
    /* missing file */
  }
  const cacheKey = `${root}|${mtime}`;
  if (snapshotCache.snapshot && snapshotCache.key === cacheKey) return snapshotCache.snapshot;
  const snapshot = await probeLocalEnv(root, loadLocalEnvConfig(root));
  snapshotCache = { key: cacheKey, snapshot };
  return snapshot;
}

export async function resolveAgentEnvGate(root) {
  return buildEnvGate(await getEnvSnapshot(root), "agent");
}

export async function resolveSupervisorEnvGate(root) {
  return buildEnvGate(await getEnvSnapshot(root), "supervisor");
}

export function applyEnvNudgeToSystemNudge(root, block) {
  const abs = path.join(root, "registry/system-nudge.md");
  if (!fs.existsSync(abs)) return { ok: false, reason: "missing_system_nudge" };
  const body = fs.readFileSync(abs, "utf8");
  const begin = body.indexOf(ENV_GATE_BEGIN);
  const end = body.indexOf(ENV_GATE_END);
  const hasGate = begin >= 0 && end >= 0 && end > begin;
  const gate = String(block ?? "").trim();
  // 空门禁（未配置本机环境）→ 移除旧门禁块，而不是写入空块。
  if (!gate) {
    if (!hasGate) return { ok: true, created: false, removed: false };
    const before = body.slice(0, begin).replace(/[ \t\r\n]*$/, "");
    const after = body.slice(end + ENV_GATE_END.length).replace(/^[ \t\r\n]*/, "");
    const next = [before, after].filter(Boolean).join("\n\n");
    fs.writeFileSync(abs, next ? `${next}\n` : "", "utf8");
    return { ok: true, created: false, removed: true };
  }
  let next;
  let created = false;
  if (hasGate) {
    next = body.slice(0, begin) + gate + body.slice(end + ENV_GATE_END.length);
  } else {
    created = true;
    next = body.replace(/\s*$/, "") + "\n\n" + gate + "\n";
  }
  fs.writeFileSync(abs, next, "utf8");
  return { ok: true, created };
}
