#!/usr/bin/env node
/**
 * 同事端：导入发布包（zip 或目录）→ 三方合并覆盖 → 重建前端 → 重启控制台。
 * 用法（底座内）:
 *   update-base.bat --package <zip或发布目录> [--target <底座目录>] [--fresh|--trust-base|--dry-run|--no-restart|--delete-pending]
 * 首次/新机器（发布包根）:
 *   update-base.bat <目标底座目录> [--fresh|--trust-base|--dry-run|--no-restart|--delete-pending]
 * 独立模式（不带包）:
 *   node tools/bh-base-update/apply-update.mjs --delete-pending [--target <底座目录>]
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync, spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { extractZipToDir, writeZip } from "./lib/zip.mjs";
import { mergeFileWithEnvGate, envGateOnlyDiff } from "./lib/merge3.mjs";
import { parsePackYaml } from "../../.opencode/lib/bh-pack-mount-lib.js";
import { formatCustomTemplatesYaml, PLATFORM_TEMPLATES_REL } from "../../.opencode/lib/bh-batch-templates-lib.js";
import {
  atomicWrite,
  decodeText,
  isSafeRel,
  resolveSafe,
  sha256OfBuffer,
  walkFiles,
  matchExcludes,
  globMatch,
} from "./lib/util.mjs";
import { stateDirOf } from "./lib/conflicts-lib.mjs";
import {
  loadUserKeeps,
  loadPendingDeletions,
  savePendingDeletions,
  addPendingDeletion,
  removePendingDeletion,
  deletePendingFile,
} from "./lib/deletions-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_TARGET = path.resolve(__dirname, "../..");
const PORT = 8787;

/** 本机动态/状态文件：升级时一律跳过，不覆盖同事机器本地现状（见 P7）。 */
const DYNAMIC_SKIP_RELS = new Set([
  "control/batch/opencode-link.json",
  "control/batch/runner.yaml",
  "control/batch/runtime-load.json",
  "control/batch/scheduler-state.json",
  "control/batch/console-api.pid",
  "control/batch/console-restart.log",
  ".opencode/bh-server-base.txt",
  ".opencode/bh-pack-mount-armed",
  ".opencode/bh-welcome-session.json",
  ".opencode/bh-agent-restore-intent.json",
  ".opencode/bh-cold-start-probe.json",
]);
const DYNAMIC_SKIP_PREFIXES = [
  "control/agents/personal/",
  "control/batch/runs/",
  "control/batch/deliveries/",
  "bh-agent/reports/",
  "bh-agent/dialogues/",
];
const RUNTIME_DEPS_PREFIX = ".opencode/node_modules/";

/** 本机文件白名单兜底：即使 keep-local.json 缺失，以下路径也永不删除/覆盖。 */
const DEFAULT_KEEP_LOCAL = ["rebuild-bh-web.bat", "control/agents/personal/**"];
const EMPTY_TEMPLATES_DOC = "version: 1\n\ntemplates: []\n";

/** 读取升级白名单：优先取发布包根内新版配置（同事端可能尚未升级到最新策略），其次取本脚本目录。 */
function loadKeepLocal(pkgDir) {
  const candidates = [];
  if (pkgDir) candidates.push(path.join(pkgDir, "tools", "bh-base-update", "keep-local.json"));
  candidates.push(path.join(__dirname, "keep-local.json"));
  for (const p of candidates) {
    try {
      const cfg = JSON.parse(fs.readFileSync(p, "utf8"));
      if (Array.isArray(cfg.files)) return cfg.files.map(String);
    } catch {
      /* 该候选不可用，尝试下一个 */
    }
  }
  return DEFAULT_KEEP_LOCAL;
}

function parseArgs(argv) {
  const out = {
    package: null,
    target: null,
    fresh: false,
    trustBase: false,
    dryRun: false,
    noRestart: false,
    skipRestart: false,
    allowRestart: false,
    includeTemplateJobs: false,
    deletePending: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--package" || a === "--dir") out.package = argv[++i];
    else if (a === "--target") out.target = argv[++i];
    else if (a === "--fresh") out.fresh = true;
    else if (a === "--trust-base") out.trustBase = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--no-restart") out.noRestart = true;
    else if (a === "--skip-restart") out.skipRestart = true;
    else if (a === "--allow-restart") out.allowRestart = true;
    else if (a === "--include-template-jobs") out.includeTemplateJobs = true;
    else if (a === "--delete-pending") out.deletePending = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else if (out.package === null) out.package = a;
  }
  return out;
}

function printHelp() {
  console.log(
    [
      "用法: update-base.bat --package <zip或发布目录> [--target <底座目录>] [选项]",
      "  或（发布包根引导）: update-base.bat <目标底座目录> [选项]",
      "选项:",
      "  --fresh        全新安装（目标目录须为空）",
      "  --trust-base   强制覆盖（谨慎使用）",
      "  --dry-run      只预览不写盘",
      "  --no-restart   不自动重建前端/重启控制台",
      "  --delete-pending 备份并执行全部「待确认删除」（默认只登记不删除，需在控制台确认或加本参数）",
      "  --include-template-jobs 安装升级包中可选的用户模板任务清单（底座维护任务始终自动合并）",
      "退出码: 0=完成 2=有冲突需人工 3=已最新 4=合并完成但重建/重启失败 1=错误",
    ].join("\n")
  );
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
}

function loadPackage(pkgPath) {
  const abs = path.resolve(String(pkgPath));
  if (!fs.existsSync(abs)) throw new Error(`发布包不存在: ${abs}`);
  const stat = fs.statSync(abs);
  let pkgDir = null;
  let cleanup = null;
  if (stat.isFile()) {
    const buf = fs.readFileSync(abs);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-update-"));
    try {
      extractZipToDir(buf, tmp);
    } catch (e) {
      fs.rmSync(tmp, { recursive: true, force: true });
      throw e;
    }
    pkgDir = tmp;
    cleanup = () => {
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    };
  } else if (stat.isDirectory()) {
    pkgDir = abs;
  } else {
    throw new Error(`发布包路径不是文件或目录: ${abs}`);
  }
  const releaseFile = path.join(pkgDir, "bh-release.json");
  const treeDir = path.join(pkgDir, "tree");
  if (!fs.existsSync(releaseFile)) {
    cleanup?.();
    throw new Error(`发布包缺少 bh-release.json（目录：${pkgDir}）`);
  }
  if (!fs.statSync(treeDir).isDirectory()) {
    cleanup?.();
    throw new Error(`发布包缺少 tree/ 目录（目录：${pkgDir}）`);
  }
  const release = JSON.parse(fs.readFileSync(releaseFile, "utf8"));
  if (!release.base_version || !release.files || typeof release.files !== "object") {
    cleanup?.();
    throw new Error("bh-release.json 格式错误：缺少 base_version 或 files");
  }
  return { release, treeDir, pkgDir, cleanup };
}

function readTree(treeDir, rel, meta) {
  const abs = resolveSafe(treeDir, rel);
  const buf = fs.readFileSync(abs);
  if (meta?.sha256 && sha256OfBuffer(buf) !== meta.sha256) {
    throw new Error(`发布包内容校验失败: ${rel}（hash 与清单不符，包可能损坏）`);
  }
  return buf;
}

/** 本地与新版底座文件是否仅 [bh-env-gate] 本机门禁块内容不同（无 shadow 路径下保留本地门禁）。 */
function gateOnlyLocalDiff(localAbs, treeDir, rel, newMeta) {
  try {
    const localText = decodeText(fs.readFileSync(localAbs));
    const newText = decodeText(readTree(treeDir, rel, newMeta));
    if (localText === null || newText === null) return false;
    return envGateOnlyDiff(newText, localText);
  } catch {
    return false;
  }
}

/** 平台模板 YAML 的离散合并（按 id 并保留本地与上游两侧） */
function parseTemplateDoc(buf) {
  const text = decodeText(buf);
  if (text === null) return null;
  let doc = null;
  try {
    doc = parsePackYaml(text);
  } catch {
    return null;
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return null;
  return {
    version: Number.isFinite(Number(doc.version)) ? Number(doc.version) : 1,
    templates: Array.isArray(doc.templates) ? doc.templates : [],
  };
}

function stableArrayMerge(a, b) {
  const aList = Array.isArray(a) ? a : [];
  const bList = Array.isArray(b) ? b : [];
  const out = [];
  const seen = new Set();
  const keyOf = (v) => {
    if (v === null || typeof v !== "object") return `s:${String(v)}`;
    if (Array.isArray(v)) return `a:${JSON.stringify(v)}`;
    return `o:${JSON.stringify(v)}`;
  };
  for (const v of [...aList, ...bList]) {
    const k = keyOf(v);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

function sameValue(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function mergeTemplateObject(base, theirs, ours) {
  const out = {};
  const keys = new Set([
    ...Object.keys(base || {}),
    ...Object.keys(theirs || {}),
    ...Object.keys(ours || {}),
  ]);
  for (const key of keys) {
    if (key === "id") continue;
    out[key] = mergeTemplateField(base?.[key], theirs?.[key], ours?.[key]);
  }
  return out;
}

function mergeTemplateField(base, theirs, ours) {
  // ours: 上游新版, theirs: 同事本地
  if (sameValue(theirs, ours)) return theirs;
  if (sameValue(base, theirs)) return ours;
  if (sameValue(base, ours)) return theirs;

  if (Array.isArray(base) || Array.isArray(theirs) || Array.isArray(ours)) {
    return stableArrayMerge(theirs, ours);
  }
  if (base && typeof base === "object" && !Array.isArray(base)) {
    if (theirs && typeof theirs === "object" && !Array.isArray(theirs)) {
      if (ours && typeof ours === "object" && !Array.isArray(ours)) {
        return mergeTemplateObject(base, theirs, ours);
      }
      return theirs;
    }
    if (ours && typeof ours === "object" && !Array.isArray(ours)) {
      return ours;
    }
  }

  // 无 base（首次升级，或该字段/模板只在上游新增）：平台模板是底座分发真源，
  // 取新版。否则本地旧的 kind（如 prompt）会压过上游 script 变更，
  // 合并出 kind=prompt + scriptPath 的矛盾模板，导致脚本任务实际丢失 scriptPath。
  if (base === undefined) return ours;
  return theirs;
}

function templateIdOf(v) {
  return typeof v?.id === "string" ? v.id.trim() : "";
}

/** 系统运维类模板（type=system-maintenance）：底座为权威，按 ID 强制覆盖。 */
function isSystemMaintenanceTemplate(v) {
  return String(v?.type || "") === "system-maintenance";
}

function normalizeTemplate(v) {
  const id = templateIdOf(v);
  if (!id) return null;
  return { ...v, id };
}

/** 合并后按 kind 收敛字段，避免 prompt/script 字段并存（脚本任务只认 scriptPath）。 */
function coerceTemplateShape(tpl) {
  const out = { ...tpl };
  delete out.exec;
  if (out.kind === "script") {
    delete out.prompt;
    delete out.agentId;
    delete out.skillPaths;
    delete out.sessionMode;
    delete out.sessionId;
    delete out.supervisor;
    delete out.packId;
  } else if (out.kind === "prompt") {
    delete out.scriptPath;
    delete out.packId;
  } else if (out.kind === "workflow") {
    delete out.scriptPath;
    delete out.agentId;
    delete out.skillPaths;
  }
  return out;
}

function mergePlatformTemplates(baseBuf, upstreamBuf, localBuf) {
  const baseDoc = parseTemplateDoc(baseBuf);
  const upstreamDoc = parseTemplateDoc(upstreamBuf);
  const localDoc = parseTemplateDoc(localBuf);
  if (!baseDoc || !upstreamDoc || !localDoc) return null;

  const localById = new Map();
  for (const t of localDoc.templates) {
    const id = templateIdOf(t);
    if (!id) continue;
    localById.set(id, t);
  }

  const merged = [];
  const seen = new Set();

  for (const t of upstreamDoc.templates) {
    const id = templateIdOf(t);
    if (!id) continue;
    const localTemplate = localById.get(id);
    if (localTemplate) {
      // 系统运维类模板：底座为权威，按 ID 强制覆盖，不走三方合并。
      if (isSystemMaintenanceTemplate(t) || isSystemMaintenanceTemplate(localTemplate)) {
        seen.add(id);
        merged.push(coerceTemplateShape({ ...t, id }));
        continue;
      }
      const baseTemplate = baseDoc.templates.find((x) => templateIdOf(x) === id);
      const mergedTemplate = mergeTemplateObject(
        normalizeTemplate(baseTemplate) || {},
        normalizeTemplate(localTemplate),
        normalizeTemplate(t),
      );
      seen.add(id);
      merged.push(coerceTemplateShape({ ...mergedTemplate, id }));
      continue;
    }
    merged.push(coerceTemplateShape({ ...t, id }));
  }

  for (const t of localDoc.templates) {
    const id = templateIdOf(t);
    if (!id || seen.has(id)) continue;
    merged.push(normalizeTemplate(t));
    seen.add(id);
  }

  return formatCustomTemplatesYaml({ version: upstreamDoc.version ?? 1, templates: merged });
}

function mergePlatformTemplatesFirstTime(upstreamBuf, localBuf) {
  return mergePlatformTemplates(Buffer.from(EMPTY_TEMPLATES_DOC, "utf8"), upstreamBuf, localBuf);
}

function isPlatformTemplatesRel(rel) {
  return rel === PLATFORM_TEMPLATES_REL;
}

/** 升级前把当前底座整体打包备份到上级目录（不含底座本身，避免大文件进底座）。返回 { zipPath, count, size }。 */
function createBackupZip(target, newVersion) {
  const backupDir = path.resolve(target, "../.bh-backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const ts = new Date().toISOString().replace(/[-:TZ]/g, "").slice(0, 14);
  const EXCLUDES = [
    ".bh-base/",
    "node_modules/",
    ".git/",
    "$null/",
    "control/batch/console-api.pid",
    "control/batch/console-restart.log",
    "**/*.log",
    "**/.DS_Store",
    "**/Thumbs.db",
    ".env",
    ".env.*",
    "!.env.example",
  ];
  const entries = [];
  for (const rel of walkFiles(target, { skipDirNames: new Set(["node_modules", ".git", "$null", ".bh-base"]) })) {
    if (matchExcludes(rel, EXCLUDES)) continue;
    const abs = resolveSafe(target, rel);
    if (!fs.statSync(abs).isFile()) continue;
    entries.push({ name: rel, data: fs.readFileSync(abs) });
  }
  const zipBuf = writeZip(entries);
  const name = `backup-${newVersion}-${ts}.zip`;
  const zipPath = path.join(backupDir, name);
  fs.writeFileSync(zipPath, zipBuf);
  // 只保留最近 3 份备份
  const backups = fs.readdirSync(backupDir).filter((f) => /^backup-.*\.zip$/.test(f)).sort();
  while (backups.length > 3) fs.rmSync(path.join(backupDir, backups.shift()), { force: true });
  return { zipPath, count: entries.length, size: zipBuf.length };
}

function findPidOnPort(port) {
  const r = spawnSync("netstat", ["-ano"], { encoding: "utf8" });
  if (r.status !== 0) return null;
  for (const line of r.stdout.split(/\r?\n/)) {
    if (!line.includes(`:${port}`) || !line.includes("LISTENING")) continue;
    const parts = line.trim().split(/\s+/);
    const pid = parts[parts.length - 1];
    if (/^\d+$/.test(pid)) return pid;
  }
  return null;
}

function rebuildFrontend(target) {
  const bhWeb = path.join(target, "bh-web");
  const vite = path.join(bhWeb, "node_modules", "vite", "bin", "vite.js");
  if (!fs.existsSync(vite)) {
    return { ok: false, error: "bh-web/node_modules 缺失，无法自动重建前端（请先安装依赖后手动重建）" };
  }
  console.log("[build] 重建前端 bh-web/dist ...");
  const r = spawnSync(process.execPath, ["node_modules/vite/bin/vite.js", "build"], {
    cwd: bhWeb,
    encoding: "utf8",
  });
  return r.status === 0 ? { ok: true } : { ok: false, error: "vite build 失败（见上方输出），请手动重建" };
}

async function restartConsole(target, port) {
  const pid = findPidOnPort(port);
  if (!pid) {
    return `控制台未在运行（${port} 无监听），已跳过重启；如需启动请运行 start-bh-web.bat。`;
  }
  const kill = spawnSync("taskkill", ["/F", "/PID", pid], { encoding: "utf8" });
  if (kill.status !== 0) {
    return `无法停止控制台进程 ${pid}（可能需管理员权限），请手动重启后刷新浏览器。`;
  }
  console.log(`[restart] 已停止旧控制台进程 ${pid}，重新拉起 ...`);
  await sleep(1500);
  const child = spawn(
    process.execPath,
    ["tools/bh-console-api/index.mjs", "--port", String(port)],
    {
      cwd: target,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, BH_BATCH_STUB: "0" },
    }
  );
  child.unref();
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
      if (res.ok) return `控制台已重启（端口 ${port}），请刷新浏览器（Ctrl+F5）。`;
    } catch {
      /* not ready yet */
    }
    await sleep(1000);
  }
  return `控制台进程已拉起，但 30 秒内健康检查未通过，请查看控制台日志（control/batch/console-api.log）。`;
}

/**
 * 安装发布包中显式选择带入的模板任务。
 * 任务不是普通底座文件：只在用户勾选 --include-template-jobs 时处理；同 ID 已存在时永远跳过，避免覆盖本地修改。
 */
async function installTemplateJobs(target, release) {
  const entries = Array.isArray(release?.template_jobs) ? release.template_jobs : [];
  const result = { included: true, available: entries.length, added: 0, skipped: 0, failed: 0, errors: [] };
  if (!entries.length) return result;
  try {
    const jobsPath = path.join(target, ".opencode", "lib", "bh-batch-jobs-lib.js");
    if (!fs.existsSync(jobsPath)) throw new Error("目标底座缺少任务写入模块");
    const jobsLib = await import(`${pathToFileURL(jobsPath).href}?templateJobs=${Date.now()}`);
    for (const entry of entries) {
      const job = entry?.job && typeof entry.job === "object" ? { ...entry.job } : null;
      const id = String(entry?.id || job?.id || "").trim();
      if (!job || !id) { result.failed++; result.errors.push("模板任务缺少稳定 ID"); continue; }
      job.id = id;
      if (jobsLib.getJob(target, id)) { result.skipped++; continue; }
      const written = jobsLib.upsertJob(target, job);
      if (written?.ok) result.added++;
      else { result.failed++; result.errors.push(`${id}: ${written?.errors?.map((e) => e.message || e.code).join(", ") || "写入失败"}`); }
    }
  } catch (error) {
    result.failed = entries.length;
    result.errors.push(error?.message || String(error));
  }
  return result;
}

/** 自动合并发布包中的系统运维类/底座维护任务；系统运维类按任务强制覆盖，其余走三方合并；普通用户任务不参与。 */
async function mergeMaintenanceJobs(target, release, previousSnapshot, trustBase = false, dryRun = false) {
  const entries = Array.isArray(release?.maintenance_jobs) ? release.maintenance_jobs : [];
  const result = { available: entries.length, added: 0, overwritten: 0, updated: 0, kept: 0, conflicts: 0, errors: [], snapshot: { ...(previousSnapshot || {}) } };
  if (!entries.length) return result;
  const jobsPath = path.join(target, ".opencode", "lib", "bh-batch-jobs-lib.js");
  if (!fs.existsSync(jobsPath)) { result.errors.push("目标底座缺少任务写入模块"); return result; }
  try {
    const jobsLib = await import(`${pathToFileURL(jobsPath).href}?maintenanceJobs=${Date.now()}`);
    for (const entry of entries) {
      const incoming = entry?.job && typeof entry.job === "object" ? { ...entry.job } : null;
      const id = String(entry?.id || incoming?.id || "").trim();
      if (!incoming || !id) { result.errors.push("底座维护任务缺少稳定 ID"); continue; }
      incoming.id = id;
      result.snapshot[id] = incoming;
      const current = jobsLib.getJob(target, id);
      if (!current) { if (dryRun || jobsLib.upsertJob(target, incoming)?.ok) result.added++; else result.errors.push(`${id}: 新增失败`); continue; }
      // 系统运维类：底座为权威，按任务整体强制覆盖（保留本机审计字段）。
      if (String(incoming.type || "") === "system-maintenance") {
        const merged = { ...incoming, id };
        if (merged.disableAudit === undefined && current.disableAudit !== undefined) merged.disableAudit = current.disableAudit;
        if (sameValue(merged, current)) { result.kept++; continue; }
        if (dryRun || jobsLib.upsertJob(target, merged)?.ok) result.overwritten++; else result.errors.push(`${id}: 覆盖失败`);
        continue;
      }
      const previous = previousSnapshot?.[id];
      if (!previous) {
        // 无基线（首次升级 / 该维护任务首次纳入底座）：以新版为准，
        // 避免旧版 prompt 任务压过新版 script 变更导致 scriptPath 丢失；
        // 本地独有的字段仍保留（incoming 只覆盖它带来的键）。
        const merged = { ...current, ...incoming, id };
        if (sameValue(merged, current)) { result.kept++; continue; }
        if (dryRun || jobsLib.upsertJob(target, merged)?.ok) result.updated++; else result.errors.push(`${id}: 更新失败`);
        continue;
      }
      const merged = { ...current };
      let changed = false; let conflict = false;
      const keys = new Set([...Object.keys(previous), ...Object.keys(incoming), ...Object.keys(current)]);
      for (const key of keys) {
        if (key === "disableAudit") continue;
        const localChanged = !sameValue(current[key], previous[key]);
        const upstreamChanged = !sameValue(incoming[key], previous[key]);
        if (upstreamChanged && !localChanged) { merged[key] = incoming[key]; changed = true; }
        else if (upstreamChanged && localChanged && !sameValue(current[key], incoming[key])) conflict = true;
      }
      if (conflict && !trustBase) { result.conflicts++; result.kept++; continue; }
      if (trustBase && conflict) Object.assign(merged, incoming);
      if (changed || (trustBase && conflict)) { if (dryRun || jobsLib.upsertJob(target, merged)?.ok) result.updated++; else result.errors.push(`${id}: 更新失败`); }
      else result.kept++;
    }
  } catch (error) { result.errors.push(error?.message || String(error)); }
  return result;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return 0;
  }
  if (!args.package && !args.deletePending) {
    console.error("[ERROR] 请用 --package 指定发布包（zip 或发布目录）。");
    printHelp();
    return 1;
  }

  const target = path.resolve(args.target || DEFAULT_TARGET);
  if (!fs.existsSync(target)) {
    if (!args.fresh) {
      console.error(`[ERROR] 目标目录不存在: ${target}（全新安装请加 --fresh）`);
      return 1;
    }
    fs.mkdirSync(target, { recursive: true });
  }
  if (!fs.statSync(target).isDirectory()) {
    console.error(`[ERROR] 目标不是目录: ${target}`);
    return 1;
  }
  if (args.fresh) {
    if (fs.readdirSync(target).length > 0) {
      console.error("[ERROR] --fresh 要求目标目录为空；已有内容请用默认升级或 --trust-base");
      return 1;
    }
  } else if (
    !fs.existsSync(path.join(target, "registry", "packs.yaml")) ||
    !fs.existsSync(path.join(target, "AGENTS.md"))
  ) {
    console.error(`[ERROR] 目标不是 blend-heart 底座（缺少 registry/packs.yaml 或 AGENTS.md）: ${target}`);
    return 1;
  }

  // 独立模式：--delete-pending 不带包 → 只执行本机「待确认删除」（备份后删除并清空列表）
  if (args.deletePending && !args.package) {
    const pending = loadPendingDeletions(target);
    const files = pending.files.filter((f) => f.status !== "resolved");
    if (args.dryRun) {
      console.log(`[dry-run] 待确认删除 ${files.length} 项（未执行）：`);
      for (const f of files) console.log(`  ${f.rel}${f.modified ? "（本地已修改）" : ""}`);
      return 0;
    }
    let deleted = 0;
    let failed = 0;
    for (const f of files) {
      try {
        const r = deletePendingFile(target, f.rel);
        console.log(`已删除（备份 ${r.backup || "?"}） ${f.rel}`);
        deleted++;
      } catch (e) {
        console.error(`删除失败 ${f.rel}: ${e.message}`);
        failed++;
      }
    }
    console.log(`待确认删除处理完成：删除 ${deleted}，失败 ${failed}`);
    return failed > 0 ? 1 : 0;
  }

  const { release, treeDir, pkgDir, cleanup } = loadPackage(args.package);
  const newVersion = release.base_version;
  if (!/^\d+\.\d+\.\d+$/.test(newVersion)) {
    cleanup?.();
    console.error(`[ERROR] 发布包版本号格式不正确: ${newVersion}`);
    return 1;
  }
  const newManifest = release.files;
  const keepLocalPatterns = loadKeepLocal(pkgDir);
  const userKeeps = loadUserKeeps(target);
  const isKeepLocal = (rel) => keepLocalPatterns.some((p) => globMatch(rel, p)) || userKeeps.files.includes(rel);

  const stateDir = stateDirOf(target);
  const stateFile = path.join(stateDir, "state.json");
  const shadowDir = path.join(stateDir, "shadow");
  const conflictsDir = path.join(stateDir, "conflicts");
  const lockFile = path.join(stateDir, "update.lock");

  if (!args.dryRun) {
    if (fs.existsSync(lockFile)) {
      const age = Date.now() - fs.statSync(lockFile).mtimeMs;
      if (age < 30 * 60 * 1000) {
        cleanup?.();
        console.error("[ERROR] 另一个更新正在进行（update.lock 未过期）。若确无其他更新，请删除该文件后重试。");
        return 1;
      }
    }
    fs.mkdirSync(stateDir, { recursive: true });
    atomicWrite(lockFile, Buffer.from(JSON.stringify({ pid: process.pid, ts: Date.now() })));
  }

  try {
    let state = null;
    if (fs.existsSync(stateFile)) state = JSON.parse(fs.readFileSync(stateFile, "utf8"));

    // 即使底座版本相同，用户仍可能首次勾选“带入模板任务”；此时允许只处理可选任务清单。
    if (state && state.version === newVersion &&
      !((args.includeTemplateJobs && Array.isArray(release.template_jobs) && release.template_jobs.length) ||
        (Array.isArray(release.maintenance_jobs) && release.maintenance_jobs.length))) {
      console.log(`已是最新版本 v${newVersion}，无需更新。`);
      return 3;
    }
    if (state && compareVersions(newVersion, state.version) < 0) {
      console.error(`[ERROR] 发布包版本 v${newVersion} 低于当前已安装 v${state.version}，已拒绝（防降级）。`);
      return 1;
    }

    // 升级前整体备份（首升/非首升一致，备份兜底，无需人工确认）
    let backupInfo = null;
    if (!args.dryRun && !args.fresh) {
      try {
        backupInfo = createBackupZip(target, newVersion);
        console.log(`已备份当前底座：${path.relative(target, backupInfo.zipPath)}（${backupInfo.count} 个文件）`);
      } catch (e) {
        console.error(`[ERROR] 升级前备份失败，已中止升级：${e.message}`);
        return 1;
      }
    }

    const oldManifest = state?.manifest || {};
    const shadowOk = !!state && fs.existsSync(shadowDir);
    const firstTime = !state && !args.fresh && !args.trustBase;
    const plan = [];
    const conflicts = [];
    const keptLocal = [];
    const touched = [];
    const conflictRecords = [];
    const isRuntimeDep = (rel) => rel.startsWith(RUNTIME_DEPS_PREFIX);
    const pendingMap = new Map((loadPendingDeletions(target).files || []).map((f) => [f.rel, f]));

    const sortedRels = Object.keys(newManifest).sort();
    for (const rel of sortedRels) {
      if (!isSafeRel(rel)) throw new Error(`清单含不安全路径: ${rel}`);
      if (DYNAMIC_SKIP_RELS.has(rel) || DYNAMIC_SKIP_PREFIXES.some((p) => rel.startsWith(p))) continue;
      const newMeta = newManifest[rel];
      const localAbs = resolveSafe(target, rel);
      const localExists = fs.existsSync(localAbs);
      let localIsDir = false;
      if (localExists) localIsDir = fs.statSync(localAbs).isDirectory();
      const localHash =
        localExists && !localIsDir ? sha256OfBuffer(fs.readFileSync(localAbs)) : null;
      const oldMeta = oldManifest[rel];
      const oldHash = oldMeta?.sha256 || null;
      const upstreamChanged = oldHash !== null && oldHash !== newMeta.sha256;

      // 插件/技能通道运行时依赖（.opencode/node_modules）：本机优先、绝不产生冲突。
      // 缺失 → 补齐；与新版一致 → 跳过；与上一版底座一致 → 跟随更新；
      // 本机有自己安装/修改的依赖 → 保留本地（不视为冲突）。
      if (!args.fresh && !args.trustBase && isRuntimeDep(rel)) {
        if (!localExists) {
          plan.push({ kind: "add", rel });
        } else if (localIsDir) {
          conflicts.push({ rel, reason: "本地该路径为目录，新版文件已放到 conflicts/ 目录" });
          plan.push({ kind: "conflictCopyNew", rel });
        } else if (localHash === newMeta.sha256) {
          /* 本机已是最新，跳过 */
        } else if (oldHash !== null && localHash === oldHash) {
          plan.push({ kind: "apply", rel });
        } else {
          plan.push({ kind: "keep", rel, note: "本机依赖与底座不同，保留本地（不视为冲突）" });
          keptLocal.push(rel);
        }
        continue;
      }

      // 本机文件白名单：底座不带、同事自行添加的路径，永不删除/覆盖/冲突；本机缺失且底座提供时才补齐。
      if (isKeepLocal(rel)) {
        if (!localExists) {
          plan.push({ kind: "add", rel });
        } else if (localIsDir) {
          plan.push({ kind: "keep", rel, note: "白名单路径保留本地" });
          keptLocal.push(rel);
        } else if (localHash === newMeta.sha256) {
          /* 内容相同，跳过 */
        } else {
          plan.push({ kind: "keep", rel, note: "白名单本机文件，保留本地（不删除、不覆盖）" });
          keptLocal.push(rel);
        }
        continue;
      }

      if (args.fresh || args.trustBase) {
        if (localIsDir) {
          conflicts.push({ rel, reason: "本地该路径为目录，新版文件已放到 conflicts/ 目录" });
          plan.push({ kind: "conflictCopyNew", rel });
        } else {
          plan.push({ kind: localExists ? "apply" : "add", rel });
        }
        continue;
      }
      if (firstTime) {
        // 统一逻辑：整体备份已就绪 → 缺失新增 / 未改跳过 / 已改覆盖（无需人工确认）
        if (!localExists) {
          plan.push({ kind: "add", rel });
        } else if (localIsDir) {
          conflicts.push({ rel, reason: "本地该路径为目录，新版文件已放到 conflicts/ 目录" });
          plan.push({ kind: "conflictCopyNew", rel });
        } else if (localHash === newMeta.sha256) {
          /* 内容相同，跳过 */
        } else if (gateOnlyLocalDiff(localAbs, treeDir, rel, newMeta)) {
          plan.push({ kind: "keep", rel, note: "仅 [bh-env-gate] 本机工具环境门禁变化，保留本地" });
          keptLocal.push(rel);
        } else if (isPlatformTemplatesRel(rel)) {
          const upstreamBuf = readTree(treeDir, rel, newMeta);
          const merged = mergePlatformTemplatesFirstTime(upstreamBuf, fs.readFileSync(localAbs));
          if (merged !== null) {
            plan.push({ kind: "merge", rel, content: merged });
          } else {
            plan.push({ kind: "apply", rel });
          }
        } else {
          plan.push({ kind: "apply", rel });
        }
        continue;
      }

      if (!oldMeta) {
        if (!localExists) {
          plan.push({ kind: "add", rel });
        } else if (localIsDir) {
          conflicts.push({ rel, reason: "本地该路径为目录，新版文件已放到 conflicts/ 目录" });
          plan.push({ kind: "conflictCopyNew", rel });
        } else if (localHash === newMeta.sha256) {
          /* 内容相同，跳过 */
        } else if (gateOnlyLocalDiff(localAbs, treeDir, rel, newMeta)) {
          plan.push({ kind: "keep", rel, note: "仅 [bh-env-gate] 本机工具环境门禁变化，保留本地" });
          keptLocal.push(rel);
        } else if (isPlatformTemplatesRel(rel)) {
          const upstreamBuf = readTree(treeDir, rel, newMeta);
          const merged = mergePlatformTemplatesFirstTime(upstreamBuf, fs.readFileSync(localAbs));
          if (merged !== null) {
            plan.push({ kind: "merge", rel, content: merged });
          } else {
            conflicts.push({ rel, reason: "上游新增文件，但本地已有同名文件且内容不同：两边都保留" });
            plan.push({ kind: "conflictCopyNew", rel });
          }
        } else {
          conflicts.push({ rel, reason: "上游新增文件，但本地已有同名文件且内容不同：两边都保留" });
          plan.push({ kind: "conflictCopyNew", rel });
        }
        continue;
      }

      if (!upstreamChanged) {
        if (!localExists) {
          plan.push({ kind: "add", rel });
        } else if (localIsDir) {
          conflicts.push({ rel, reason: "本地该路径为目录（上游文件未变）" });
        } else if (localHash === newMeta.sha256) {
          /* 内容相同，跳过 */
        } else {
          plan.push({ kind: "keep", rel });
          keptLocal.push(rel);
        }
        continue;
      }

      // 上游已变更
      if (!localExists) {
        plan.push({ kind: "add", rel });
      } else if (localIsDir) {
        conflicts.push({ rel, reason: "本地该路径为目录，新版文件已放到 conflicts/ 目录" });
        plan.push({ kind: "conflictCopyNew", rel });
      } else if (localHash === oldHash) {
        plan.push({ kind: "apply", rel });
      } else if (localHash === newMeta.sha256) {
        /* 已是新版内容 */
        } else {
          const baseAbs = resolveSafe(shadowDir, rel);
          const baseUsable =
            shadowOk && fs.existsSync(baseAbs) && sha256OfBuffer(fs.readFileSync(baseAbs)) === oldHash;
          if (!baseUsable) {
            if (isPlatformTemplatesRel(rel)) {
              const merged = mergePlatformTemplatesFirstTime(readTree(treeDir, rel, newMeta), fs.readFileSync(localAbs));
              if (merged !== null) {
                plan.push({ kind: "merge", rel, content: merged });
              } else {
                conflicts.push({ rel, reason: "上游与本地都改了该文件，但影子副本缺失/不一致，无法自动合并：本地版本已保留" });
                // 没有可信 base 时不能三方合并，但仍要把升级包侧保存下来，
                // 否则控制台既无法展示新版，也无法让用户明确选择采用新版。
                plan.push({ kind: "conflictCopyNew", rel });
                conflictRecords.push({
                  rel,
                  kind: "manual",
                  status: "unresolved",
                  message: "上游与本地都改了该文件，但影子副本缺失/不一致，无法自动合并：本地版本已保留",
                  hasUpstreamNew: true,
                });
              }
            } else {
              conflicts.push({ rel, reason: "上游与本地都改了该文件，但影子副本缺失/不一致，无法自动合并：本地版本已保留" });
              // 没有可信 base 时不能三方合并，但仍要把升级包侧保存下来，
              // 否则控制台既无法展示新版，也无法让用户明确选择采用新版。
              plan.push({ kind: "conflictCopyNew", rel });
              conflictRecords.push({
                rel,
                kind: "manual",
                status: "unresolved",
                message: "上游与本地都改了该文件，但影子副本缺失/不一致，无法自动合并：本地版本已保留",
                hasUpstreamNew: true,
              });
            }
        } else {
          const baseBuf = fs.readFileSync(baseAbs);
          const oursBuf = readTree(treeDir, rel, newMeta);
          const theirsBuf = fs.readFileSync(localAbs);
          if (isPlatformTemplatesRel(rel)) {
            const merged = mergePlatformTemplates(baseBuf, oursBuf, theirsBuf);
            if (merged !== null) {
              plan.push({ kind: "merge", rel, content: merged });
            } else {
              const m = mergeFileWithEnvGate(baseBuf, oursBuf, theirsBuf);
              if (m.envGateOnly) {
                plan.push({ kind: "keep", rel, note: "仅 [bh-env-gate] 本机工具环境门禁变化，保留本地" });
                keptLocal.push(rel);
              } else if (m.binary) {
                conflicts.push({ rel, reason: "二进制文件双方都修改：本地保留，新版底座内容见 conflicts/<rel>.new" });
                plan.push({ kind: "conflictBinary", rel });
              } else if (m.conflicts.length > 0) {
                conflicts.push({
                  rel,
                  reason: `三方合并有冲突（${m.conflicts.length} 处）：已写合并标记文件，你的原版见 conflicts/<rel>.local`,
                });
                plan.push({ kind: "conflictText", rel, content: m.merged });
                conflictRecords.push({
                  rel,
                  kind: "text",
                  status: "unresolved",
                  message: `三方合并有冲突（${m.conflicts.length} 处）`,
                  base: decodeText(baseBuf),
                  ours: decodeText(oursBuf),
                  theirs: decodeText(theirsBuf),
                  regions: m.conflicts.map((c) => ({
                    baseStart: c.aStart,
                    baseEnd: c.aEnd,
                    oursStart: c.oursStart,
                    oursEnd: c.oursEnd,
                    theirsStart: c.theirsStart,
                    theirsEnd: c.theirsEnd,
                    oursLines: c.ours || [],
                    theirsLines: c.theirs || [],
                  })),
                });
              } else {
                plan.push({ kind: "merge", rel, content: m.merged });
              }
            }
          } else {
            const m = mergeFileWithEnvGate(baseBuf, oursBuf, theirsBuf);
            if (m.envGateOnly) {
              plan.push({ kind: "keep", rel, note: "仅 [bh-env-gate] 本机工具环境门禁变化，保留本地" });
              keptLocal.push(rel);
            } else if (m.binary) {
              conflicts.push({ rel, reason: "二进制文件双方都修改：本地保留，新版底座内容见 conflicts/<rel>.new" });
              plan.push({ kind: "conflictBinary", rel });
            } else if (m.conflicts.length > 0) {
              conflicts.push({
                rel,
                reason: `三方合并有冲突（${m.conflicts.length} 处）：已写合并标记文件，你的原版见 conflicts/<rel>.local`,
              });
              plan.push({ kind: "conflictText", rel, content: m.merged });
              conflictRecords.push({
                rel,
                kind: "text",
                status: "unresolved",
                message: `三方合并有冲突（${m.conflicts.length} 处）`,
                base: decodeText(baseBuf),
                ours: decodeText(oursBuf),
                theirs: decodeText(theirsBuf),
                regions: m.conflicts.map((c) => ({
                  baseStart: c.aStart,
                  baseEnd: c.aEnd,
                  oursStart: c.oursStart,
                  oursEnd: c.oursEnd,
                  theirsStart: c.theirsStart,
                  theirsEnd: c.theirsEnd,
                  oursLines: c.ours || [],
                  theirsLines: c.theirs || [],
                })),
              });
            } else {
              plan.push({ kind: "merge", rel, content: m.merged });
            }
          }
        }
      }
    }

    // 上游删除（仅状态升级可识别旧底座文件；首次升级不删除，避免误删同事本地文件）。
    // 默认不自动删除：登记为「待确认删除」，由用户在控制台确认（保留/删除）；
    // --trust-base 强制直接删除。
    const deletionSource = state ? oldManifest : null;
    if (deletionSource) {
      for (const rel of Object.keys(deletionSource)) {
        if (rel in newManifest || !isSafeRel(rel)) continue;
        // 运行时/状态文件（DYNAMIC_SKIP）：上游不再分发时也永不删除、不判冲突，留给本机自管
        if (DYNAMIC_SKIP_RELS.has(rel) || DYNAMIC_SKIP_PREFIXES.some((p) => rel.startsWith(p))) continue;
        const localAbs = resolveSafe(target, rel);
        if (!fs.existsSync(localAbs) || fs.statSync(localAbs).isDirectory()) continue;
        const localHash = sha256OfBuffer(fs.readFileSync(localAbs));
        if (isKeepLocal(rel)) {
          plan.push({ kind: "keep", rel, note: "本机保留文件，保留本地（不删除）" });
          keptLocal.push(rel);
          pendingMap.delete(rel);
        } else if (args.trustBase) {
          plan.push({ kind: "del", rel });
          pendingMap.delete(rel);
        } else if (isRuntimeDep(rel)) {
          // 插件运行时依赖：本机自管，上游停止分发也静默保留，不打扰用户
          plan.push({ kind: "keep", rel, note: "本机依赖保留（上游不再分发该文件）" });
          keptLocal.push(rel);
          pendingMap.delete(rel);
        } else if (localHash === deletionSource[rel].sha256) {
          pendingMap.set(rel, {
            rel,
            status: "pending",
            modified: false,
            sinceVersion: newVersion,
            reason: "升级包未包含该文件（可能由其他用户打包缺失），未自动删除，需用户确认",
          });
          plan.push({ kind: "pendingDel", rel, modified: false });
        } else {
          pendingMap.set(rel, {
            rel,
            status: "pending",
            modified: true,
            sinceVersion: newVersion,
            reason: "升级包未包含该文件且本地已修改，未自动删除，需用户确认",
          });
          plan.push({ kind: "pendingDel", rel, modified: true });
        }
      }
    }
    // 合并历史待确认：新包已重新包含 / 已在本机保留清单 / 文件已不存在 → 移出
    for (const [rel, f] of [...pendingMap]) {
      if (rel in newManifest || userKeeps.files.includes(rel)) {
        pendingMap.delete(rel);
        continue;
      }
      const abs = resolveSafe(target, rel);
      if (!fs.existsSync(abs)) pendingMap.delete(rel);
    }
    if (!args.dryRun) {
      savePendingDeletions(target, { files: [...pendingMap.values()], base_version: newVersion });
    }
    // 历史待确认也纳入本次升级清单展示（本次已登记的跳过）
    for (const f of pendingMap.values()) {
      if (!plan.some((op) => op.rel === f.rel)) plan.push({ kind: "pendingDel", rel: f.rel, modified: !!f.modified });
    }

    // 二进制 / 同名新文件 类冲突（规划期已写入 conflicts，此处补手工记录）
    for (const op of plan) {
      if (op.kind === "conflictBinary") {
        conflictRecords.push({
          rel: op.rel,
          kind: "manual",
          status: "unresolved",
          message: "二进制文件双方都修改：本地保留，新版底座内容见 conflicts/<rel>.new",
          hasUpstreamNew: true,
        });
      } else if (op.kind === "conflictCopyNew") {
        conflictRecords.push({
          rel: op.rel,
          kind: "manual",
          status: "unresolved",
          message: "本地已有同名内容且与新版不同：两边都保留，新版底座内容见 conflicts/<rel>.new",
          hasUpstreamNew: true,
        });
      }
    }

    if (args.dryRun) {
      console.log(`[dry-run] 发布包 v${newVersion} → 目标 ${target}`);
      console.log(`[dry-run] 计划操作 ${plan.length} 项，冲突/人工 ${conflicts.length} 项：`);
      for (const op of plan) console.log(`  ${op.kind.padEnd(14)} ${op.rel}`);
      for (const c of conflicts) console.log(`  ! ${c.rel} — ${c.reason}`);
      return 0;
    }

    const stats = { apply: 0, add: 0, del: 0, keep: 0, merge: 0, conflict: 0, pendingDel: 0 };
    const reportRows = [];
    const changeItems = [];
    const nodeModules = { apply: 0, add: 0, del: 0, keep: 0, merge: 0, conflict: 0 };
    for (const op of plan) {
      const rel = op.rel;
      const localAbs = resolveSafe(target, rel);
      switch (op.kind) {
        case "apply":
        case "add": {
          atomicWrite(localAbs, readTree(treeDir, rel, newManifest[rel]));
          stats[op.kind]++;
          touched.push(rel);
          if (isRuntimeDep(rel)) {
            nodeModules[op.kind]++;
            break;
          }
          reportRows.push(`${op.kind === "add" ? "新增" : "覆盖"} ${rel}`);
          changeItems.push({ action: op.kind === "add" ? "新增" : "覆盖", rel });
          break;
        }
        case "merge": {
          const bak = path.join(conflictsDir, ...rel.split("/")) + ".local";
          fs.mkdirSync(path.dirname(bak), { recursive: true });
          fs.copyFileSync(localAbs, bak);
          atomicWrite(localAbs, Buffer.from(op.content, "utf8"));
          stats.merge++;
          touched.push(rel);
          if (isRuntimeDep(rel)) {
            nodeModules.merge++;
            break;
          }
          reportRows.push(`自动合并 ${rel} → 合并前原版备份 ${path.relative(target, bak)}`);
          changeItems.push({ action: "自动合并", rel, note: "合并前原版已备份到 conflicts/" });
          break;
        }
        case "conflictText": {
          const bak = path.join(conflictsDir, ...rel.split("/")) + ".local";
          fs.mkdirSync(path.dirname(bak), { recursive: true });
          fs.copyFileSync(localAbs, bak);
          atomicWrite(localAbs, Buffer.from(op.content, "utf8"));
          stats.conflict++;
          touched.push(rel);
          if (isRuntimeDep(rel)) {
            nodeModules.conflict++;
            break;
          }
          reportRows.push(`冲突(已写合并标记) ${rel} → 原版备份 ${path.relative(target, bak)}`);
          changeItems.push({ action: "冲突", rel, note: "已写合并标记，原版已备份到 conflicts/" });
          break;
        }
        case "conflictBinary":
        case "conflictCopyNew": {
          const neu = path.join(conflictsDir, ...rel.split("/")) + ".new";
          fs.mkdirSync(path.dirname(neu), { recursive: true });
          fs.writeFileSync(neu, readTree(treeDir, rel, newManifest[rel]));
          stats.conflict++;
          if (isRuntimeDep(rel)) {
            nodeModules.conflict++;
            break;
          }
          reportRows.push(`冲突 ${rel} → 新版底座内容 ${path.relative(target, neu)}`);
          changeItems.push({ action: "冲突", rel, note: "本地保留，新版底座内容已备份到 conflicts/" });
          break;
        }
        case "keep": {
          stats.keep++;
          if (isRuntimeDep(rel)) {
            nodeModules.keep++;
            break;
          }
          reportRows.push(`保留本地 ${rel}${op.note ? `（${op.note}）` : ""}`);
          changeItems.push({
            action: "保留本地",
            rel,
            note: op.note || "上游未变，保留本地修改",
          });
          break;
        }
        case "del": {
          fs.rmSync(localAbs, { force: true });
          stats.del++;
          touched.push(rel);
          if (isRuntimeDep(rel)) {
            nodeModules.del++;
            break;
          }
          reportRows.push(`删除 ${rel}`);
          changeItems.push({ action: "删除", rel });
          break;
        }
        case "pendingDel": {
          stats.pendingDel++;
          reportRows.push(
            `待确认删除 ${rel}${op.modified ? "（本地已修改）" : ""}（未执行；请在控制台确认，或使用 --delete-pending）`
          );
          changeItems.push({
            action: "待确认删除",
            rel,
            note: "升级包未包含该文件，未自动删除，需用户确认（保留或删除）",
          });
          break;
        }
      }
    }
    // 插件/技能通道运行时依赖（.opencode/node_modules）折叠为一行汇总，避免升级清单被几百个依赖文件刷屏
    const nmTotal = Object.values(nodeModules).reduce((a, b) => a + b, 0);
    if (nmTotal > 0) {
      const parts = [
        ["add", "新增"],
        ["apply", "覆盖"],
        ["merge", "自动合并"],
        ["del", "删除"],
        ["keep", "保留本地"],
        ["conflict", "冲突"],
      ]
        .filter(([k]) => nodeModules[k] > 0)
        .map(([k, label]) => `${label} ${nodeModules[k]}`);
      const action =
        nodeModules.apply + nodeModules.add > 0
          ? "覆盖"
          : nodeModules.merge > 0
            ? "自动合并"
            : nodeModules.keep > 0
              ? "保留本地"
              : nodeModules.del > 0
                ? "删除"
                : "冲突";
      reportRows.push(`.opencode/node_modules/ ${parts.join("，")}（插件/技能通道运行时依赖，共 ${nmTotal} 个文件）`);
      changeItems.push({
        action,
        rel: ".opencode/node_modules/（插件运行时）",
        note: `${nmTotal} 个依赖文件已自动处理（缺失补齐 / 跟随更新 / 本机不同保留本地），无需手动操作`,
      });
    }

    let templateJobs = {
      included: false,
      available: Array.isArray(release.template_jobs) ? release.template_jobs.length : 0,
      added: 0,
      skipped: 0,
      failed: 0,
      errors: [],
    };
    if (args.includeTemplateJobs) {
      templateJobs = await installTemplateJobs(target, release);
      if (templateJobs.added > 0) {
        touched.push("control/batch/jobs.yaml");
        reportRows.push(`带入模板任务 ${templateJobs.added} 个（同 ID 已存在跳过 ${templateJobs.skipped} 个）`);
        changeItems.push({ action: "带入模板任务", rel: "control/batch/jobs.yaml", note: `新增 ${templateJobs.added} 个，跳过 ${templateJobs.skipped} 个` });
      } else if (templateJobs.available > 0) {
        reportRows.push(`模板任务未新增（可选清单 ${templateJobs.available} 个，跳过 ${templateJobs.skipped} 个）`);
      }
    if (templateJobs.failed > 0) {
        reportRows.push(`模板任务写入失败 ${templateJobs.failed} 个：${templateJobs.errors.join("；")}`);
      }
    }

    const maintenanceJobs = await mergeMaintenanceJobs(target, release, state?.maintenance_jobs || {}, args.trustBase, args.dryRun);
    if (maintenanceJobs.added || maintenanceJobs.overwritten || maintenanceJobs.updated || maintenanceJobs.conflicts) {
      touched.push("control/batch/jobs.yaml");
      reportRows.push(`系统运维/底座维护任务：新增 ${maintenanceJobs.added} ｜ 强制覆盖 ${maintenanceJobs.overwritten} ｜ 更新 ${maintenanceJobs.updated} ｜ 保留本地 ${maintenanceJobs.kept} ｜ 冲突 ${maintenanceJobs.conflicts}`);
      changeItems.push({ action: "系统运维/底座维护任务合并", rel: "control/batch/jobs.yaml", note: `新增 ${maintenanceJobs.added}，强制覆盖 ${maintenanceJobs.overwritten}，更新 ${maintenanceJobs.updated}，冲突 ${maintenanceJobs.conflicts}` });
    }

    // --delete-pending：本次升级完成后，备份并执行全部待确认删除
    if (args.deletePending) {
      const pend = loadPendingDeletions(target);
      for (const f of pend.files.filter((x) => x.status !== "resolved")) {
        try {
          const r = deletePendingFile(target, f.rel);
          console.log(`[delete-pending] 已删除（备份 ${r.backup || "?"}） ${f.rel}`);
        } catch (e) {
          console.error(`[delete-pending] 删除失败 ${f.rel}: ${e.message}`);
        }
      }
    }

    // 更新影子副本与状态
    fs.rmSync(shadowDir, { recursive: true, force: true });
    for (const rel of Object.keys(newManifest)) {
      const abs = resolveSafe(shadowDir, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.copyFileSync(resolveSafe(treeDir, rel), abs);
    }
    atomicWrite(
      stateFile,
      Buffer.from(JSON.stringify({ version: newVersion, manifest: newManifest, shadow_version: newVersion, maintenance_jobs: maintenanceJobs.snapshot || {} }, null, 2))
    );

    if (conflictRecords.length > 0) {
      atomicWrite(
        path.join(conflictsDir, "index.json"),
        Buffer.from(
          JSON.stringify({ updated_at: new Date().toISOString(), base_version: newVersion, files: conflictRecords }, null, 2),
          "utf8"
        )
      );
    }

    // 重建前端 / 重启控制台
    const bhWebTouched = touched.some((r) => r.startsWith("bh-web/"));
    const bhWebConflict = conflicts.some((c) => c.rel.startsWith("bh-web/"));
    const apiTouched = touched.some((r) => r.startsWith("tools/bh-console-api/"));
    const targetIsOwnBase = path.resolve(target) === DEFAULT_TARGET;
    let buildNote = "";
    let restartNote = "";
    let buildFail = null;
    if (!args.noRestart && (bhWebTouched || apiTouched)) {
      if (bhWebTouched && bhWebConflict) {
        buildNote = "bh-web 存在未解决冲突，已跳过自动重建，请先人工处理冲突后手动重建。";
      } else if (bhWebTouched) {
        const b = rebuildFrontend(target);
        if (!b.ok) {
          buildFail = b.error;
          buildNote = b.error;
        } else {
          buildNote = "前端已重建（bh-web/dist）。";
        }
      }
      if (!buildFail || apiTouched) {
        if (args.skipRestart) {
          restartNote = "已跳过自动重启（--skip-restart）；控制台进程将在外部触发重启后加载新代码。";
        } else {
          restartNote = targetIsOwnBase || args.allowRestart
            ? await restartConsole(target, PORT)
            : "目标目录不是当前底座（--target 显式指定），已跳过自动重启；如控制台正在运行请手动重启。";
        }
      } else {
        restartNote = "因前端重建失败，已跳过控制台重启。";
      }
    }

    // 报告
    const reportPath = path.join(stateDir, `report-${newVersion}.md`);
    const lines = [];
    lines.push(`# blend-heart 底座更新报告 — v${newVersion}`);
    lines.push("");
    lines.push(`- 更新前版本：${state ? `v${state.version}` : "未知（首次升级/全新安装）"}`);
    lines.push(
      `- 覆盖 ${stats.apply} ｜ 新增 ${stats.add} ｜ 自动合并 ${stats.merge} ｜ 待确认删除 ${stats.pendingDel} ｜ 删除 ${stats.del} ｜ 保留本地 ${stats.keep} ｜ 冲突/人工 ${stats.conflict}`
    );
    if (templateJobs.included) lines.push(`- 模板任务：可选清单 ${templateJobs.available} 个 ｜ 新增 ${templateJobs.added} ｜ 跳过 ${templateJobs.skipped} ｜ 失败 ${templateJobs.failed}`);
    lines.push("");
    if (backupInfo) {
      lines.push("## 升级前备份");
      lines.push("");
      lines.push(`- 当前底座已整体备份：${path.relative(target, backupInfo.zipPath)}（${backupInfo.count} 个文件）`);
      lines.push("");
    }
    if (conflicts.length > 0) {
      lines.push("## 冲突 / 需人工处理");
      lines.push("");
      for (const c of conflicts) lines.push(`- ${c.rel} — ${c.reason}`);
      lines.push("");
    }
    if (keptLocal.length > 0) {
      lines.push("## 本地修改保留（上游未变）");
      lines.push("");
      for (const rel of keptLocal) lines.push(`- ${rel}`);
      lines.push("");
    }
    lines.push("## 变更明细");
    lines.push("");
    for (const row of reportRows) lines.push(`- ${row}`);
    lines.push("");
    if (buildNote) lines.push(`## 前端/控制台\n\n${buildNote}\n`);
    if (restartNote) lines.push(`## 控制台\n\n${restartNote}\n`);
    lines.push(
      "## 后续\n\n- 处理冲突：打开带 `<<<<<<< 本地` 标记的文件，人工合并后删除标记。\n- 处理完成后再跑一次 `node tools/bh-doctor/index.mjs` 体检。"
    );
    atomicWrite(reportPath, Buffer.from(lines.join("\n"), "utf8"));

    // 机器可读的最近升级结果（页面「升级清单 / 更新内容」数据源）
    atomicWrite(
      path.join(stateDir, "last-update.json"),
      Buffer.from(
        JSON.stringify(
          {
            version: newVersion,
            previousVersion: state?.version || null,
            updatedAt: new Date().toISOString(),
            stats,
            templateJobs,
            maintenanceJobs,
            changes: changeItems,
            conflicts: conflicts.map((c) => ({ rel: c.rel, reason: c.reason })),
            backupPath: backupInfo ? path.relative(target, backupInfo.zipPath) : null,
            releaseNotes: release.releaseNotes || "",
            reportPath: path.relative(target, reportPath),
            buildNote: buildNote || "",
            restartNote: restartNote || "",
            pendingDeletions: [...pendingMap.values()].map((f) => ({
              rel: f.rel,
              modified: !!f.modified,
              sinceVersion: f.sinceVersion || "",
            })),
          },
          null,
          2
        ),
        "utf8"
      )
    );

    console.log(`更新完成：${state ? `v${state.version} → ` : ""}v${newVersion}`);
    console.log(
      `覆盖 ${stats.apply} ｜ 新增 ${stats.add} ｜ 自动合并 ${stats.merge} ｜ 待确认删除 ${stats.pendingDel} ｜ 删除 ${stats.del} ｜ 保留本地 ${stats.keep} ｜ 冲突/人工 ${stats.conflict}`
    );
    if (buildNote) console.log(buildNote);
    if (restartNote) console.log(restartNote);
    if (conflicts.length > 0) {
      console.log(`请查看报告：${path.relative(target, reportPath)}`);
      return 2;
    }
    return buildFail ? 4 : 0;
  } finally {
    cleanup?.();
    if (!args.dryRun) fs.rmSync(lockFile, { force: true });
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    console.error(`[ERROR] ${e.stack || e.message}`);
    process.exitCode = 1;
  }
);
