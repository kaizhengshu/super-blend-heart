#!/usr/bin/env node
/**
 * 维护者侧：把当前 blend-heart 打包为离线发布包（zip + 目录）。
 * 用法:
 *   node tools/bh-base-update/make-release.mjs [--out <目录>] [--version <x.y.z>] [--force]
 * 版本默认解析自 README.md 前 5 行内的 vX.Y.Z；BH_BASE_ROOT 环境变量可覆盖底座根（测试用）。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { walkFiles, sha256OfFile, resolveSafe, matchExcludes } from "./lib/util.mjs";
import { writeZip } from "./lib/zip.mjs";
import { parsePackYaml } from "../../.opencode/lib/bh-pack-mount-lib.js";
import { formatJobsYaml } from "../../.opencode/lib/bh-batch-jobs-lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_ROOT = path.resolve(process.env.BH_BASE_ROOT || path.resolve(__dirname, "../.."));
const DEFAULT_OUT = path.resolve(BASE_ROOT, "../bh-releases");
const ALWAYS_EXCLUDES = [".git/", "node_modules/", "$null/", ".bh-base/"];

const BOOTSTRAP_BAT = `@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
rem ============================================================
rem  blend-heart 底座发布包引导脚本（三种用法）
rem   1) 老项目更新：双击运行，自动检测 D:\\super-blend-heart\\blend-heart
rem   2) 无项目新建：双击运行，D 盘无底座时自动从零创建（含 Node 运行时）
rem   3) 已有控制台「离线升级」的机器：直接用页面即可，无需本脚本
rem  高级：update-base.bat <目标目录> [--fresh|--trust-base|--dry-run|--no-restart]
rem ============================================================

echo ============================================================
echo  blend-heart 底座升级 / 安装脚本
echo ============================================================

if not exist "%~dp0bh-release.json" (
  echo [ERROR] 当前目录缺少 bh-release.json。
  echo         请先「右键 → 全部解压缩」完整解压本 zip，再进入解压后的文件夹运行本脚本。
  echo         不要直接在 zip 压缩包内双击运行。
  pause
  exit /b 1
)

set "TARGET=%~1"
if "%TARGET%"=="" set "TARGET=D:\\super-blend-heart\\blend-heart"

set "IS_NEW="
if exist "%TARGET%\\registry\\packs.yaml" if exist "%TARGET%\\AGENTS.md" goto :have_base
set "IS_NEW=1"
echo [检测] %TARGET% 不存在或不是底座，将「从零新建」。
goto :checked

:have_base
echo [检测] 发现已有底座 %TARGET%，执行「增量升级」（保留本地工具与配置）。

:checked
if not exist "%~dp0tools\\bh-base-update\\apply-update.mjs" (
  echo [ERROR] 解压不完整：缺少 tools\\bh-base-update\\apply-update.mjs。
  echo         请用资源管理器右键「全部解压缩」完整解压本 zip 后再运行。
  pause
  exit /b 1
)

set "NODE=%~dp0runtime\\node\\node.exe"
if not exist "%NODE%" set "NODE=%TARGET%\\..\\.tools\\node\\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" --version >nul 2>nul
if not errorlevel 1 goto :node_done

rem 找不到 Node：尝试从包内 node.zip 解压（tar，Windows 10+ 自带；不依赖 PowerShell）
if not exist "%~dp0runtime\\node.zip" goto :node_fail
echo [准备] 解压包内 Node 运行时...
if exist "%~dp0runtime\\node" rmdir /s /q "%~dp0runtime\\node"
tar -xf "%~dp0runtime\\node.zip" -C "%~dp0runtime" >nul 2>nul
if exist "%~dp0runtime\\node\\node.exe" goto :node_ready
if not exist "%~dp0runtime\\node\\node.exe" goto :node_fail

:node_ready
set "NODE=%~dp0runtime\\node\\node.exe"
goto :node_done

:node_fail
echo [ERROR] 找不到 Node.js。
echo         若本包为精简升级包且目标机器无 Node：请改用 bh-base-<版本>-full.zip（全量包），
echo         或在目标机器安装 Node.js 后重试。
pause
exit /b 1

:node_done

if defined IS_NEW goto :fresh
"%NODE%" "%~dp0tools\\bh-base-update\\apply-update.mjs" --package "%~dp0." --target "%TARGET%" --allow-restart %1 %2 %3 %4 %5
set "EC=%ERRORLEVEL%"
goto :done

:fresh
echo [步骤 1/3] 从零创建底座 %TARGET% ...
if not exist "%TARGET%" mkdir "%TARGET%"
"%NODE%" "%~dp0tools\\bh-base-update\\apply-update.mjs" --package "%~dp0." --target "%TARGET%" --fresh --no-restart %1 %2 %3 %4 %5
set "EC=%ERRORLEVEL%"
if not "%EC%"=="0" (
  echo [ERROR] 新建失败（退出码 %EC%）
  pause
  exit /b %EC%
)
echo [步骤 2/3] 安装 Node 运行时 + 构建前端 ...
if exist "%~dp0runtime\\node\\node.exe" (
  if not exist "%TARGET%\\..\\.tools\\node\\node.exe" (
    if not exist "%TARGET%\\..\\.tools\\node" mkdir "%TARGET%\\..\\.tools\\node"
    xcopy /E /I /Y "%~dp0runtime\\node" "%TARGET%\\..\\.tools\\node" >nul
  )
)
if exist "%TARGET%\\bh-web\\node_modules\\vite\\bin\\vite.js" (
  echo [构建] 构建前端 bh-web/dist（约 1 分钟）...
  pushd "%TARGET%\\bh-web"
  "%NODE%" node_modules\\vite\\bin\\vite.js build
  popd
) else (
  echo [提示] bh-web\\node_modules 缺失，已跳过前端构建。
  echo         请从其他机器拷贝 bh-web\\node_modules 后，在底座目录运行 bh-build-web.bat。
)
if not exist "%TARGET%\\config\\project_map.md" if exist "%TARGET%\\config\\project_map.example.md" (
  copy /Y "%TARGET%\\config\\project_map.example.md" "%TARGET%\\config\\project_map.md" >nul
)
echo [步骤 3/3] 全新底座已就绪：%TARGET%
set "EC=0"

:done
echo.
echo 退出码 %EC%（0=完成 2=有冲突需人工 3=已最新 4=合并完成但重建/重启失败 1=错误）
pause
exit /b %EC%
`;
const BOOTSTRAP_BAT_CRLF = BOOTSTRAP_BAT.replace(/\n/g, "\r\n");

function parseArgs(argv) {
  const out = {
    out: null,
    version: null,
    force: false,
    full: false,
    workspace: false,
    includeTemplateJobs: false,
    autoBump: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") out.out = argv[++i];
    else if (a === "--version") out.version = argv[++i];
    else if (a === "--force") out.force = true;
    else if (a === "--full") out.full = true;
    else if (a === "--workspace") out.workspace = true;
    else if (a === "--include-template-jobs") out.includeTemplateJobs = true;
    else if (a === "--auto-bump") out.autoBump = true;
    else if (a === "--help" || a === "-h") out.help = true;
  }
  return out;
}

function printHelp() {
  console.log(
    [
      "用法: node tools/bh-base-update/make-release.mjs [--out <目录>] [--version <x.y.z>] [--force] [--full] [--workspace] [--auto-bump]",
      "  版本默认解析自 README.md 前 5 行内的 vX.Y.Z；可用 --version 覆盖。",
      "  输出默认 ../bh-releases/bh-base-<版本>.zip（--full 时 bh-base-<版本>-full.zip）。",
      "  --full 额外捆绑 Node 运行时与前端构建产物，产出 bh-base-<版本>-full.zip（供无项目从零新建）。",
      "  --workspace 只产出 super-blend-heart-<版本>-clean.zip（纯净工作区：blend-heart + project_map + 空 mallgoods 项目）。",
      "  --include-template-jobs 把带 sourceTemplateId 的用户任务以可选清单写入升级包（默认不带）。",
      "  --auto-bump 若当前版本已有发布包，自动把 README 版本号 patch+1 再打包（防止同事端收不到同版本修订）。",
      "  环境变量 BH_BASE_ROOT 可指定底座根（测试用）。",
    ].join("\n")
  );
}

function readVersion(root) {
  const readme = path.join(root, "README.md");
  if (!fs.existsSync(readme)) throw new Error(`缺少 README.md（版本号真源）: ${readme}`);
  const head = fs.readFileSync(readme, "utf8").split(/\r?\n/).slice(0, 5).join("\n");
  const m = head.match(/v(\d+\.\d+\.\d+)/);
  if (!m) throw new Error(`无法从 README.md 前 5 行解析版本号（需含 vX.Y.Z）`);
  return m[1];
}

function bumpVersionString(v) {
  const [maj, min, pat] = String(v).split(".").map(Number);
  return `${maj}.${min}.${pat + 1}`;
}

function bumpVersionInReadme(root, version) {
  const readme = path.join(root, "README.md");
  const text = fs.readFileSync(readme, "utf8");
  const next = bumpVersionString(version);
  const updated = text.replace(`v${version}`, `v${next}`);
  if (updated === text) throw new Error(`README.md 未找到 v${version}，无法自动升级版本号`);
  fs.writeFileSync(readme, updated, "utf8");
  const notesOld = path.join(root, "docs", "releases", `v${version}.md`);
  const notesNew = path.join(root, "docs", "releases", `v${next}.md`);
  if (fs.existsSync(notesOld) && !fs.existsSync(notesNew)) {
    fs.copyFileSync(notesOld, notesNew);
  }
  return next;
}

function buildNotes(version) {
  return [
    `blend-heart 底座发布包 v${version}`,
    "=".repeat(20 + version.length),
    "",
    `本包包含 blend-heart v${version} 的全量底座内容（已剔除本机私有配置、产物、日志、缓存）。`,
    "",
    "包类型：",
    "- bh-base-<版本>.zip：精简包（约 23MB，无运行时），已有底座升级、或机器有 Node 时的从零新建（前端现场构建）；",
    "- bh-base-<版本>-full.zip：全量包（约 58MB，含 Node 运行时），完全空白机器从零新建用。",
    "",
    "使用方法（先完整解压本 zip，双击 update-base.bat 即可）：",
    "1) 老项目更新：自动检测 D:\\super-blend-heart\\blend-heart 并增量升级",
    "   （只更新底座文件，同事本地工具/配置不会被覆盖）；",
    "   也可 update-base.bat <目标目录> 指定其他位置。",
    "2) 无项目新建：双击后自动在 D 盘创建完整底座",
    "   （含 Node 运行时与前端构建产物，装完即可启动控制台）。",
    "3) 已有控制台「离线升级」页面的机器：直接用页面上传升级包，无需本脚本。",
    "",
    "说明：",
    "- 只合并底座清单内文件；你自己添加的工具/配置不会被覆盖。",
    "- 你改过的底座文件会自动三方合并；合不了的会保留双方并生成报告",
    "  （.bh-base/report-<版本>.md）供人工处理。",
    "- node_modules 不需要你手动更新：常规 node_modules（含 bh-web 前端依赖）不随包分发、升级时保留本机；",
    "  仅 .opencode/node_modules（插件/技能通道最小运行时）随包自动更新。",
    "- 涉及前端/控制台变更时会自动重建前端；升级后会尝试自动重启控制台（8787）。",
    "",
    "退出码：0=完成 2=有冲突需人工 3=已最新 4=合并完成但重建/重启失败 1=错误",
  ].join("\n");
}

function workspaceProjectMap() {
  return [
    "# 子系统映射表（纯净工作区自带模板）",
    "",
    "| 系统 | 路径 | 探索指南 |",
    "|------|------|----------|",
    "| mallgoods | ../test-blend-heart/mallgoods | - |",
    "",
    "说明：路径相对 blend-heart/ 或绝对路径均可；按需增删子系统行。",
    "",
  ].join("\n");
}

function readTemplateJobs(root, version) {
  const file = path.join(root, "control", "batch", "jobs.yaml");
  if (!fs.existsSync(file)) return [];
  try {
    const doc = parsePackYaml(fs.readFileSync(file, "utf8"));
    const jobs = Array.isArray(doc?.jobs) ? doc.jobs : [];
    return jobs
      .filter((job) => job && String(job.sourceTemplateId || "").trim())
      .map((job) => {
        const normalized = { ...job, id: String(job.id || "").trim() };
        const contentHash = requireHash(JSON.stringify(normalized));
        return {
          id: normalized.id,
          templateId: String(normalized.sourceTemplateId),
          version: String(version),
          contentHash,
          job: normalized,
        };
      })
      .filter((entry) => entry.id);
  } catch {
    return [];
  }
}

/** 随离线升级包分发并覆盖的系统运维类任务：type=system-maintenance，或显式底座维护范围。 */
function isDistributableMaintenanceJob(job) {
  if (!job || typeof job !== "object") return false;
  if (String(job.type || "") === "system-maintenance") return true;
  if (String(job.sourceTemplateId || "") === "bh-pull-base-notifications") return true;
  return String(job.scope || "") === "base" || String(job.managedBy || "") === "base" || String(job.visibility || "") === "maintenance";
}

function readMaintenanceJobs(root, version) {
  const file = path.join(root, "control", "batch", "jobs.yaml");
  if (!fs.existsSync(file)) return [];
  try {
    const doc = parsePackYaml(fs.readFileSync(file, "utf8"));
    const jobs = Array.isArray(doc?.jobs) ? doc.jobs : [];
    return jobs.filter(isDistributableMaintenanceJob).map((job) => {
      const normalized = { ...job, id: String(job.id || "").trim() };
      return { id: normalized.id, version: String(version), contentHash: requireHash(JSON.stringify(normalized)), job: normalized };
    }).filter((entry) => entry.id);
  } catch {
    return [];
  }
}

function requireHash(value) {
  return sha256OfFileBuffer(Buffer.from(String(value), "utf8"));
}

function sha256OfFileBuffer(buffer) {
  // Keep release generation self-contained without adding another dependency.
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

const MALLGOODS_SKELETON = [
  [
    "README.md",
    "# mallgoods\n\n商品微服务（仅结构骨架，供纯净工作区体检使用）。\n",
  ],
  [
    "AGENTS.md",
    "# mallgoods\n\n商品系统：业务仓根 AGENTS.md 写角色 / 技术栈 / 调用约定。\n",
  ],
  [
    "pom.xml",
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<project xmlns="http://maven.apache.org/POM/4.0.0"',
      '         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
      '         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">',
      "  <modelVersion>4.0.0</modelVersion>",
      "  <groupId>com.mallgoods</groupId>",
      "  <artifactId>mallgoods</artifactId>",
      "  <version>0.1.0-SNAPSHOT</version>",
      "  <packaging>jar</packaging>",
      "  <name>mallgoods</name>",
      "  <properties>",
      "    <java.version>17</java.version>",
      "  </properties>",
      "</project>",
      "",
    ].join("\n"),
  ],
  ["src/main/java/com/mallgoods/controller/.gitkeep", ""],
  ["src/main/java/com/mallgoods/service/.gitkeep", ""],
  ["src/main/java/com/mallgoods/entity/.gitkeep", ""],
  ["src/main/java/com/mallgoods/dto/.gitkeep", ""],
  ["src/main/java/com/mallgoods/mapper/.gitkeep", ""],
  ["src/main/java/com/mallgoods/client/.gitkeep", ""],
  ["src/main/java/com/mallgoods/config/.gitkeep", ""],
  ["src/main/resources/.gitkeep", ""],
  ["src/test/java/com/mallgoods/controller/.gitkeep", ""],
  ["src/test/java/com/mallgoods/service/.gitkeep", ""],
];

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return 0;
  }
  if (!fs.existsSync(path.join(BASE_ROOT, "registry", "packs.yaml"))) {
    console.error(`[ERROR] ${BASE_ROOT} 不是 blend-heart 底座（缺少 registry/packs.yaml）。可用环境变量 BH_BASE_ROOT 指定。`);
    return 1;
  }
  let version = args.version || readVersion(BASE_ROOT);
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    console.error(`[ERROR] 版本号格式不正确: ${version}`);
    return 1;
  }
  const outDir = path.resolve(args.out || DEFAULT_OUT);
  if (args.autoBump && !args.workspace) {
    const kindFile = args.workspace
      ? `super-blend-heart-${version}-clean.zip`
      : args.full
        ? `bh-base-${version}-full.zip`
        : `bh-base-${version}.zip`;
    if (fs.existsSync(path.join(outDir, kindFile))) {
      const bumped = bumpVersionInReadme(BASE_ROOT, version);
      console.log(`版本已自动升级: v${version} → v${bumped}（README 已更新）`);
      version = bumped;
    }
  }

  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "release-excludes.json"), "utf8"));
  const patterns = [...ALWAYS_EXCLUDES, ...(cfg.excludes || [])];

  const manifest = {};
  const fileEntries = [];
  let excludedCount = 0;
  const all = walkFiles(BASE_ROOT, { skipDirNames: new Set(["node_modules", ".git"]) });
  for (const rel of all) {
    if (matchExcludes(rel, patterns)) {
      excludedCount++;
      continue;
    }
    const abs = resolveSafe(BASE_ROOT, rel);
    const stat = fs.statSync(abs);
    if (!stat.isFile()) continue;
    let data = fs.readFileSync(abs);
    // 可选模板任务只通过 template_jobs 清单传递，不能随基础 jobs.yaml 被静默安装。
    if (rel === "control/batch/jobs.yaml") {
      try {
        const doc = parsePackYaml(data.toString("utf8"));
        if (Array.isArray(doc?.jobs)) {
          const jobs = doc.jobs.filter((job) => isDistributableMaintenanceJob(job) || !String(job?.sourceTemplateId || "").trim());
          data = Buffer.from(formatJobsYaml({ ...doc, jobs }), "utf8");
        }
      } catch { /* 保留原文件，避免升级包生成因旧格式中断 */ }
    }
    manifest[rel] = { sha256: crypto.createHash("sha256").update(data).digest("hex"), size: data.length };
    fileEntries.push({ name: `tree/${rel}`, data });
  }

  // P8：内置技能通道/插件最小运行时依赖（.opencode/node_modules），任何环境机器开箱即跑。
  const runtimeDepsDir = path.join(BASE_ROOT, ".opencode", "node_modules");
  if (fs.existsSync(runtimeDepsDir)) {
    for (const rel of walkFiles(runtimeDepsDir, { skipDirNames: new Set([".bin"]) })) {
      const abs = path.join(runtimeDepsDir, rel);
      const stat = fs.statSync(abs);
      if (!stat.isFile()) continue;
      const treeRel = `.opencode/node_modules/${rel}`;
      manifest[treeRel] = { sha256: sha256OfFile(abs), size: stat.size };
      fileEntries.push({ name: `tree/${treeRel}`, data: fs.readFileSync(abs) });
    }
  }

  if (args.workspace) {
    const wsEntries = [
      { name: "super-blend-heart/blend-heart/config/project_map.md", data: workspaceProjectMap() },
      ...fileEntries.map((f) => ({
        name: `super-blend-heart/blend-heart/${f.name.slice("tree/".length)}`,
        data: f.data,
      })),
      ...MALLGOODS_SKELETON.map(([rel, content]) => ({
        name: `super-blend-heart/test-blend-heart/mallgoods/${rel}`,
        data: content,
      })),
    ];
    const wsBuf = writeZip(wsEntries);
    const wsOutDir = outDir;
    fs.mkdirSync(wsOutDir, { recursive: true });
    const wsPath = path.join(wsOutDir, `super-blend-heart-${version}-clean.zip`);
    if (fs.existsSync(wsPath) && !args.force) {
      console.error(`[ERROR] 输出已存在: ${wsPath}（用 --force 覆盖，或 --out 指定其他目录）`);
      return 1;
    }
    fs.writeFileSync(wsPath, wsBuf);
    console.log(`版本: ${version}`);
    console.log(`纯净工作区: ${wsPath} (${(wsBuf.length / 1024 / 1024).toFixed(1)} MB)`);
    return 0;
  }

  let releaseNotes = "";
  try {
    const notesPath = path.join(BASE_ROOT, "docs", "releases", `v${version}.md`);
    if (fs.existsSync(notesPath)) releaseNotes = fs.readFileSync(notesPath, "utf8");
  } catch {
    /* 无更新说明时降级为空 */
  }
  // 上一版本清单（供旧底座机器识别“旧底座原样文件”，按上一版清单自动更新）
  let previousManifest = null;
  const prevManifestPath = path.join(outDir, "previous-manifest.json");
  if (fs.existsSync(prevManifestPath)) {
    try {
      previousManifest = JSON.parse(fs.readFileSync(prevManifestPath, "utf8"));
    } catch {
      /* 损坏则忽略 */
    }
  }
  const templateJobs = args.includeTemplateJobs ? readTemplateJobs(BASE_ROOT, version) : [];
  const maintenanceJobs = readMaintenanceJobs(BASE_ROOT, version);
  const release = {
    base_version: version,
    created_at: new Date().toISOString(),
    files: manifest,
    template_jobs_included: args.includeTemplateJobs,
    template_jobs: templateJobs,
    maintenance_jobs: maintenanceJobs,
    ...(releaseNotes ? { releaseNotes } : {}),
    ...(previousManifest ? { previous_manifest: previousManifest } : {}),
  };
  const releaseJson = JSON.stringify(release, null, 2);
  const notes = buildNotes(version);
  const notesText = releaseNotes
    ? `${notes}\n\n===== 本版更新内容 =====\n\n${releaseNotes.trim()}\n`
    : notes;
  const TOOL_FILES = [
    "tools/bh-base-update/apply-update.mjs",
    "tools/bh-base-update/lib/util.mjs",
    "tools/bh-base-update/lib/zip.mjs",
    "tools/bh-base-update/lib/merge3.mjs",
    "tools/bh-base-update/lib/conflicts-lib.mjs",
    "tools/bh-base-update/lib/deletions-lib.mjs",
    "tools/bh-base-update/keep-local.json",
    "tools/bh-base-update/README.md",
  ];
  const bootstrapEntries = TOOL_FILES.map((rel) => ({
    name: rel,
    data: fs.readFileSync(path.join(__dirname, rel.replace("tools/bh-base-update/", ""))),
  }));
  // apply-update 顶层依赖 .opencode/lib 的两个无依赖模块（平台模板合并用）：
  // 包根需自包含，否则从「发布包根引导」（旧底座没有工具）时模块加载即失败。
  const OC_BOOTSTRAP = [".opencode/lib/bh-pack-mount-lib.js", ".opencode/lib/bh-batch-templates-lib.js"];
  const ocBootstrapEntries = [];
  for (const rel of OC_BOOTSTRAP) {
    const src = path.join(BASE_ROOT, rel);
    if (fs.existsSync(src)) ocBootstrapEntries.push({ name: rel, data: fs.readFileSync(src) });
  }
  // 运行时：Node 运行时仅 --full 带（供完全空白机器从零新建）；dist 不进包（从零新建现场构建）
  const runtimeEntries = [];
  const nodeZipSrc = path.resolve(BASE_ROOT, "../.tools/node.zip");
  if (args.full && fs.existsSync(nodeZipSrc)) {
    runtimeEntries.push({ name: "runtime/node.zip", data: fs.readFileSync(nodeZipSrc), store: true });
  }
  const entries = [
    { name: "bh-release.json", data: releaseJson },
    { name: "update-base.bat", data: BOOTSTRAP_BAT_CRLF },
    { name: "更新说明.txt", data: notesText },
    ...bootstrapEntries,
    ...ocBootstrapEntries,
    ...runtimeEntries,
    ...fileEntries,
  ];
  const zipBuf = writeZip(entries);
  const zipPath = path.join(
    outDir,
    args.full ? `bh-base-${version}-full.zip` : `bh-base-${version}.zip`
  );
  if (fs.existsSync(zipPath)) {
    if (!args.force) {
      console.error(`[ERROR] 输出已存在: ${zipPath}（用 --force 覆盖，或 --out 指定其他目录）`);
      return 1;
    }
    fs.rmSync(zipPath, { force: true });
  }
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(zipPath, zipBuf);
  fs.writeFileSync(prevManifestPath, JSON.stringify(manifest, null, 2));

  console.log(`版本: ${version}`);
  console.log(`文件数: ${Object.keys(manifest).length}（剔除 ${excludedCount}）`);
  const nodeZipSize = fs.existsSync(nodeZipSrc) ? `${(fs.statSync(nodeZipSrc).size / 1024 / 1024).toFixed(1)} MB` : "?";
  console.log(`包类型: ${args.full ? `全量（含 node.zip ${nodeZipSize}）` : "精简（无运行时，dist 现场构建）"}`);
  console.log(`zip: ${zipPath} (${(zipBuf.length / 1024 / 1024).toFixed(1)} MB)`);
  return 0;
}

try {
  process.exitCode = main();
} catch (e) {
  console.error(`[ERROR] ${e.message}`);
  process.exitCode = 1;
}
