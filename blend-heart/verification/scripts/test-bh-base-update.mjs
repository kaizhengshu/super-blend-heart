/**
 * bh-base-update 单元 + 场景验收
 * Run: node verification/scripts/test-bh-base-update.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  merge3,
  mergeFile,
  mergeFileWithEnvGate,
  envGateOnlyDiff,
  CONFLICT_BEGIN,
  CONFLICT_MID,
  CONFLICT_END,
} from "../../tools/bh-base-update/lib/merge3.mjs";
import { writeZip, readZip, extractEntry, extractZipToDir } from "../../tools/bh-base-update/lib/zip.mjs";
import { matchExcludes, isSafeRel, sha256OfBuffer } from "../../tools/bh-base-update/lib/util.mjs";
import {
  listConflicts,
  getConflict,
  resolveConflict,
  resolveAllConflicts,
  loadConflictsIndex,
  saveConflictsIndex,
  buildSideDiff,
} from "../../tools/bh-base-update/lib/conflicts-lib.mjs";
import {
  listPendingDeletions,
  loadPendingDeletions,
  resolvePendingDeletion,
  resolveAllPendingDeletions,
  readTextFileSafe,
} from "../../tools/bh-base-update/lib/deletions-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOL_DIR = path.resolve(__dirname, "../../tools/bh-base-update");
const MAKE_RELEASE = path.join(TOOL_DIR, "make-release.mjs");
const APPLY_UPDATE = path.join(TOOL_DIR, "apply-update.mjs");
const NODE = process.execPath;

let passed = 0;
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
  passed++;
}
function assertExit(r, code, msg) {
  assert(r.status === code, `${msg}（期望退出码 ${code}，实际 ${r.status}）\n${r.stdout}\n${r.stderr}`);
}
function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "bh-base-test-"));
}
function write(root, rel, content) {
  const abs = path.join(root, ...rel.split("/"));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
function read(root, rel) {
  return fs.readFileSync(path.join(root, ...rel.split("/")), "utf8");
}

function makeFakeBase(root, version, files = {}) {
  fs.mkdirSync(path.join(root, "registry"), { recursive: true });
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  write(root, "README.md", `# blend-heart v${version}\n`);
  write(root, "AGENTS.md", "# AGENTS\n");
  write(root, "registry/packs.yaml", "packs: []\n");
  // apply-update 顶层依赖 .opencode/lib 的两个模块（平台模板合并用）：真实底座根必有，假底座需同构
  const ocLib = path.join(root, ".opencode/lib");
  fs.mkdirSync(ocLib, { recursive: true });
  for (const mod of ["bh-pack-mount-lib.js", "bh-batch-templates-lib.js", "bh-user-config-lib.js", "bh-skill-mount-config-lib.js"]) {
    fs.copyFileSync(path.join(__dirname, "../../.opencode/lib", mod), path.join(ocLib, mod));
  }
  fs.cpSync(path.join(__dirname, '../../.opencode/node_modules/yaml'), path.join(root, '.opencode/node_modules/yaml'), {recursive:true});
  for (const [rel, content] of Object.entries(files)) write(root, rel, content);
}

function makeRelease(baseRoot, outDir, extra = []) {
  return spawnSync(NODE, [MAKE_RELEASE, "--out", outDir, ...extra], {
    encoding: "utf8",
    env: { ...process.env, BH_BASE_ROOT: baseRoot },
  });
}

function apply(target, pkg, flags = []) {
  return spawnSync(NODE, [APPLY_UPDATE, "--package", pkg, "--target", target, ...flags], { encoding: "utf8" });
}

const V1 = {
  "fileA.txt": "line1\nline2\nline3\n",
  "delMe.txt": "x\n",
  "sub/keep.txt": "k\n",
};
const V2 = {
  "fileA.txt": "line1\nline2-changed\nline3\nline4-new\n",
  "fileNew.txt": "hello\n",
  "sub/keep.txt": "k\n",
};

// ── 1. merge3 单元 ──────────────────────────────────────────────
{
  const r1 = merge3(["a", "b", "c"], ["a", "b", "c"], ["a", "b", "c"]);
  assert(r1.conflicts.length === 0 && r1.merged.join("\n") === "a\nb\nc", "无变更合并");

  const r2 = merge3(["a", "b", "c"], ["a", "X", "c"], ["a", "b", "c"]);
  assert(r2.conflicts.length === 0 && r2.merged.join("|") === "a|X|c", "仅本地改");

  const r3 = merge3(["a", "b", "c"], ["a", "b", "c"], ["a", "Y", "c"]);
  assert(r3.conflicts.length === 0 && r3.merged.join("|") === "a|Y|c", "仅上游改");

  const r4 = merge3(["a", "b", "c", "d"], ["a", "X", "c", "d"], ["a", "b", "c", "Y"]);
  assert(
    r4.conflicts.length === 0 && r4.merged.join("|") === "a|X|c|Y",
    "不同区域双改应干净合并"
  );

  const r5 = merge3(["a", "b"], ["a", "X"], ["a", "Y"]);
  assert(r5.conflicts.length === 1, "同行双改应冲突");
  assert(r5.conflicts[0].ours.join("|") === "X", "冲突块含新版行");
  assert(r5.conflicts[0].theirs.join("|") === "Y", "冲突块含本地行");
  assert(
    r5.merged.includes(CONFLICT_BEGIN) &&
      r5.merged.includes(CONFLICT_MID) &&
      r5.merged.includes(CONFLICT_END) &&
      r5.merged.includes("X") &&
      r5.merged.includes("Y"),
    "冲突标记应包含双方内容"
  );

  const r6 = merge3(["a", "b"], ["a", "X"], ["a", "X"]);
  assert(r6.conflicts.length === 0 && r6.merged.join("|") === "a|X", "双方相同改应去重");

  const r7 = merge3(["a", "b", "c"], ["a", "X", "c"], ["a", "b", "Y"]);
  assert(r7.conflicts.length === 0 && r7.merged.join("|") === "a|X|Y", "相邻但不重叠应干净合并");

  const r8 = merge3([], ["a"], []);
  assert(r8.conflicts.length === 0 && r8.merged.join("|") === "a", "空 base 插入");

  const b = Buffer.from("a\r\nb\r\nc\r\nd\r\n");
  const m = mergeFile(b, Buffer.from("a\r\nX\r\nc\r\nd\r\n"), Buffer.from("a\r\nb\r\nc\r\nY\r\n"));
  assert(!m.binary && m.conflicts.length === 0, "CRLF 干净合并");
  assert(m.merged.includes("\r\n") && m.merged.includes("X") && m.merged.includes("Y"), "CRLF 保留且内容正确");

  const bin = mergeFile(Buffer.from([0, 1, 2]), Buffer.from("a\n"), Buffer.from("b\n"));
  assert(bin.binary === true, "二进制检测");

  const noEol = mergeFile(Buffer.from("a\nb"), Buffer.from("a\nX"), Buffer.from("a\nb"));
  assert(!noEol.binary && noEol.conflicts.length === 0 && noEol.merged === "a\nX", "无结尾换行");

  // env-gate 门禁块：仅门禁变化 → 免合并免冲突；门禁外真实变更正常合并且保留本地门禁
  const gateV1 = "<!-- [bh-env-gate] begin -->\n可用：mvn\n缺失：MySQL\n<!-- [bh-env-gate] end -->";
  const gateV2 = "<!-- [bh-env-gate] begin -->\n可用：mvn、JAVA_HOME\n缺失：Docker\n<!-- [bh-env-gate] end -->";
  const gateLocal = "<!-- [bh-env-gate] begin -->\n可用：mvn\n缺失：MySQL、Redis\n<!-- [bh-env-gate] end -->";
  assert(envGateOnlyDiff("纪律\n" + gateV1 + "\n", "纪律\n" + gateLocal + "\n"), "仅门禁差异判等");
  assert(!envGateOnlyDiff("纪律A\n" + gateV1 + "\n", "纪律B\n" + gateLocal + "\n"), "门禁外差异判不等");
  assert(!envGateOnlyDiff("纪律\n" + gateV1 + "\n", "纪律\n"), "无门禁不判等");

  const egOnly = mergeFileWithEnvGate(
    Buffer.from("纪律\n" + gateV1 + "\n"),
    Buffer.from("纪律\n" + gateV2 + "\n"),
    Buffer.from("纪律\n" + gateLocal + "\n")
  );
  assert(egOnly.envGateOnly === true && egOnly.conflicts.length === 0, "仅门禁变化 → envGateOnly 免合并");

  const egReal = mergeFileWithEnvGate(
    Buffer.from("纪律1\n" + gateV1 + "\n纪律2\n"),
    Buffer.from("纪律1-新版\n" + gateV2 + "\n纪律2\n"),
    Buffer.from("纪律1\n" + gateLocal + "\n纪律2\n")
  );
  assert(!egReal.envGateOnly && egReal.conflicts.length === 0, "门禁外真实变更干净合并");
  assert(egReal.merged.includes("纪律1-新版"), "新版真实内容生效");
  assert(egReal.merged.includes("缺失：MySQL、Redis"), "本地门禁保留");
  assert(!egReal.merged.includes("缺失：Docker"), "上游门禁不混入合并结果");

  const egConf = mergeFileWithEnvGate(
    Buffer.from("纪律1\n" + gateV1 + "\n纪律2\n"),
    Buffer.from("纪律1-新版\n" + gateV2 + "\n纪律2\n"),
    Buffer.from("纪律1-本地\n" + gateLocal + "\n纪律2\n")
  );
  assert(egConf.conflicts.length === 1, "门禁外同行冲突仍产生冲突");
  assert(!egConf.merged.includes("缺失：Docker") && egConf.merged.includes("缺失：MySQL、Redis"), "冲突正文不含门禁噪声");

  // buildSideDiff 整文件左右 diff
  const sd1 = buildSideDiff("a\nb\nc\n", "a\nB\nc\n");
  assert(sd1.length === 4 && sd1[1].t === "mod" && sd1[1].o[0] === "b" && sd1[1].th[0] === "B", "diff 识别修改");
  const sd2 = buildSideDiff("a\nc\n", "a\nb\nc\n");
  assert(sd2.some((r) => r.t === "ins" && r.th[0] === "b"), "diff 识别插入");
  const sd3 = buildSideDiff("a\nb\nc\n", "a\nc\n");
  assert(sd3.some((r) => r.t === "del" && r.o[0] === "b"), "diff 识别删除");
  const sd4 = buildSideDiff("a\nb\n", "a\nb\n");
  assert(sd4.length === 3 && sd4.every((r) => r.t === "ctx"), "相同内容全为上下文");
}

// ── 2. zip 读写回环 ─────────────────────────────────────────────
{
  const buf = writeZip([
    { name: "tree/a.txt", data: "hello 世界" },
    { name: "tree/子目录/b.bin", data: Buffer.from([0, 1, 2, 255]) },
    { name: "tree/空文件", data: "" },
  ]);
  const entries = readZip(buf);
  assert(entries.length === 3, "zip 条目数");
  assert(entries.some((e) => e.name === "tree/子目录/b.bin"), "UTF-8 中文文件名");
  const a = entries.find((e) => e.name === "tree/a.txt");
  assert(extractEntry(buf, a).toString("utf8") === "hello 世界", "zip 解压内容");
  const dir = path.join(tmpRoot(), "zip-out");
  extractZipToDir(buf, dir);
  assert(read(dir, "tree/子目录/b.bin").length === 4, "zip 解压到目录");
  assert(read(dir, "tree/空文件") === "", "zip 空文件");

  const storeBuf = writeZip([{ name: "store.bin", data: Buffer.alloc(1024, 7), store: true }]);
  const se = readZip(storeBuf).find((e) => e.name === "store.bin");
  assert(se.method === 0 && extractEntry(storeBuf, se).length === 1024, "store 模式（不压缩）回环");
}

// ── 3. 排除规则 ─────────────────────────────────────────────────
{
  const pats = ["config/project_map.md", "config/local-env.yaml", ".bh-base/", ".pack-migrate-backup-*/", ".opencode/bh-session-load.json", "node_modules/", "**/*.zip", ".env", ".env.*", "!.env.example"];
  assert(matchExcludes("config/project_map.md", pats), "排除 project_map");
  assert(matchExcludes(".bh-base/state.json", pats), "排除 .bh-base 目录");
  assert(matchExcludes(".pack-migrate-backup-1789491927946/registry/packs.yaml", pats), "排除 Pack 迁移备份目录");
  assert(matchExcludes(".opencode/bh-session-load.json", pats), "排除会话级 Pack 绑定");
  assert(matchExcludes("node_modules/vite/x.js", pats), "排除 node_modules");
  assert(matchExcludes("vendor/a.zip", pats), "排除 zip");
  assert(matchExcludes("a.zip", pats), "排除根目录 zip");
  assert(matchExcludes("control/batch/nested/debug.log", ["**/*.log"]), "globstar 排除多层日志");
  assert(matchExcludes("debug.log", ["**/*.log"]), "globstar 匹配零层目录");
  assert(!matchExcludes("control/batch/nested/config.json", ["**/*.log"]), "globstar 不扩大文件类型");
  assert(matchExcludes(".env", pats), "排除 .env");
  assert(!matchExcludes(".env.example", pats), "保留 .env.example");
  assert(!matchExcludes("registry/packs.yaml", pats), "正常文件不排除");
  assert(!isSafeRel("../evil"), "拒绝 .. 路径");
  assert(!isSafeRel("C:/evil"), "拒绝盘符路径");
}

// ── 4. make-release 打包 ────────────────────────────────────────
{
  const root = tmpRoot();
  makeFakeBase(root, "1.2.3", {
    "tools/foo/bar.js": "export const x = 1;\n",
    "config/project_map.md": "secret\n",
    "config/local-env.yaml": "secret\n",
    "skills/local/user/note.md": "local\n",
    "node_modules/x.js": "dep\n",
    "vendor/_bmad/config.user.toml": "local\n",
    "sub/a.log": "log\n",
    "control/batch/console-api.pid": "12345\n",
    "control/batch/console-restart.log": "restart log\n",
    ".opencode/bh-session-load.json": "{}\n",
    ".pack-migrate-backup-123/registry/packs.yaml": "local backup\n",
    ".env": "KEY=secret\n",
    ".env.example": "KEY=\n",
    "bh-web/dist/bundle.js": "built\n",
    "docs/releases/v1.2.3.md": "## v1.2.3 更新内容\n- 新增离线升级\n",
  });
  const out = path.join(tmpRoot(), "out");
  const r = makeRelease(root, out);
  assertExit(r, 0, "make-release 成功");
  const zipPath = path.join(out, "bh-base-1.2.3.zip");
  assert(fs.existsSync(zipPath), "zip 产出");
  const zipBuf = fs.readFileSync(zipPath);
  const entries = readZip(zipBuf);
  const names = entries.map((e) => e.name);
  assert(names.includes("bh-release.json"), "zip 含 release json");
  assert(names.includes("tree/tools/foo/bar.js"), "zip 含正常文件");
  assert(names.includes("tree/.env.example"), "zip 保留 .env.example");
  assert(names.includes("update-base.bat"), "zip 含引导脚本");
  assert(names.includes("tools/bh-base-update/apply-update.mjs"), "zip 根含升级工具");
  assert(names.includes("tools/bh-base-update/lib/merge3.mjs"), "zip 根含工具依赖");
  assert(names.includes("tools/bh-base-update/keep-local.json"), "zip 根含白名单配置");
  assert(!names.includes("tree/config/project_map.md"), "剔除 project_map");
  assert(!names.includes("tree/config/local-env.yaml"), "剔除 local-env");
  assert(!names.includes("tree/skills/local/user/note.md"), "剔除 skills/local");
  assert(!names.includes("tree/node_modules/x.js"), "剔除 node_modules");
  assert(!names.includes("tree/vendor/_bmad/config.user.toml"), "剔除 vendor 用户配置");
  assert(!names.includes("tree/sub/a.log"), "剔除日志");
  assert(!names.includes("tree/control/batch/console-restart.log"), "剔除深层运行时日志");
  assert(!names.includes("tree/control/batch/console-api.pid"), "剔除控制台运行时 PID");
  assert(!names.includes("tree/.opencode/bh-session-load.json"), "剔除会话级 Pack 绑定");
  assert(!names.includes("tree/.pack-migrate-backup-123/registry/packs.yaml"), "剔除 Pack 迁移备份目录");
  assert(!names.includes("tree/.env"), "剔除 .env");
  assert(!names.includes("tree/bh-web/dist/bundle.js"), "剔除前端构建产物");
  const relEntry = entries.find((e) => e.name === "bh-release.json");
  const release = JSON.parse(extractEntry(zipBuf, relEntry).toString("utf8"));
  assert(release.base_version === "1.2.3", "版本解析");
  assert(
    release.files["tools/foo/bar.js"].sha256 === sha256OfBuffer(Buffer.from("export const x = 1;\n")),
    "清单 hash 正确"
  );
  assert(release.releaseNotes && release.releaseNotes.includes("v1.2.3 更新内容"), "发布说明进包");
  const again = makeRelease(root, out, ["--force"]);
  assertExit(again, 0, "--force 可重复打包");

  // 纯净工作区包不携带用户 project_map；用户配置已迁至用户目录。
  const wsOut = path.join(tmpRoot(), "wsout");
  const wsR = spawnSync(NODE, [MAKE_RELEASE, "--out", wsOut, "--workspace"], {
    encoding: "utf8",
    env: { ...process.env, BH_BASE_ROOT: root },
  });
  assertExit(wsR, 0, "workspace 打包成功");
  const wsZipBuf = fs.readFileSync(path.join(wsOut, "super-blend-heart-1.2.3-clean.zip"));
  const wsNames = readZip(wsZipBuf).map((e) => e.name);
  assert(wsNames.includes("super-blend-heart/blend-heart/AGENTS.md"), "ws 含底座");
  assert(!wsNames.includes("super-blend-heart/blend-heart/config/project_map.md"), "ws 剔除本机 project_map");
  assert(wsNames.includes("super-blend-heart/test-blend-heart/mallgoods/pom.xml"), "ws 含 mallgoods 骨架");
  assert(
    wsNames.includes("super-blend-heart/test-blend-heart/mallgoods/src/main/java/com/mallgoods/controller/.gitkeep"),
    "ws 含骨架目录"
  );
  assert(!wsNames.includes("super-blend-heart/blend-heart/config/local-env.yaml"), "ws 不含本机私有");

  // 4b. --auto-bump：当前版本已有包时自动 patch+1
  {
    const rootB = tmpRoot();
    makeFakeBase(rootB, "1.2.3", { "tools/foo/bar.js": "x\n" });
    const outB = path.join(tmpRoot(), "outb");
    // 纯净工作区包不 bump 版本号（即使带 --auto-bump 且包已存在）
    assertExit(makeRelease(rootB, outB, ["--workspace"]), 0, "workspace1");
    assertExit(makeRelease(rootB, outB, ["--workspace", "--auto-bump", "--force"]), 0, "workspace2 不 bump");
    assert(fs.readFileSync(path.join(rootB, "README.md"), "utf8").includes("v1.2.3"), "纯净包即使 --auto-bump 也不升版本");
    assert(fs.existsSync(path.join(outB, "super-blend-heart-1.2.3-clean.zip")), "纯净包生成");
    assertExit(makeRelease(rootB, outB), 0, "auto-bump release1");
    assert(fs.readFileSync(path.join(rootB, "README.md"), "utf8").includes("v1.2.3"), "首包不 bump");
    assertExit(makeRelease(rootB, outB, ["--auto-bump"]), 0, "auto-bump release2");
    assert(fs.readFileSync(path.join(rootB, "README.md"), "utf8").includes("v1.2.4"), "同版本已有包时自动 bump");
    assert(fs.existsSync(path.join(outB, "bh-base-1.2.4.zip")), "bump 后生成新版本 zip");
    assertExit(makeRelease(rootB, outB, ["--auto-bump"]), 0, "auto-bump release3");
    assert(fs.readFileSync(path.join(rootB, "README.md"), "utf8").includes("v1.2.5"), "再次 bump");
  }
}

// ── 5. apply-update 场景 ────────────────────────────────────────
{
  const root = tmpRoot();
  const base1 = path.join(root, "base1");
  const base2 = path.join(root, "base2");
  makeFakeBase(base1, "1.0.0", V1);
  makeFakeBase(base2, "2.0.0", V2);
  // 真实底座自带升级工具：把工具拷进假底座，使 tree/ 包含工具（与真实发布包一致）
  const toolSrc = path.join(__dirname, "../../tools/bh-base-update");
  fs.cpSync(toolSrc, path.join(base1, "tools/bh-base-update"), { recursive: true });
  fs.cpSync(toolSrc, path.join(base2, "tools/bh-base-update"), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "../../update-base.bat"), path.join(base1, "update-base.bat"));
  fs.copyFileSync(path.join(__dirname, "../../update-base.bat"), path.join(base2, "update-base.bat"));
  const rel = path.join(root, "rel");
  assertExit(makeRelease(base1, rel), 0, "release1");
  assertExit(makeRelease(base2, rel), 0, "release2");
  const pkg1 = path.join(rel, "bh-base-1.0.0.zip");
  const pkg2zip = path.join(rel, "bh-base-2.0.0.zip");
  assert(fs.existsSync(path.join(rel, "previous-manifest.json")), "previous-manifest.json 落盘");
  {
    const rel2Buf = fs.readFileSync(pkg2zip);
    const rel2Entry = readZip(rel2Buf).find((e) => e.name === "bh-release.json");
    const rel2Json = JSON.parse(extractEntry(rel2Buf, rel2Entry).toString("utf8"));
    assert(
      rel2Json.previous_manifest?.["fileA.txt"]?.sha256 === sha256OfBuffer(Buffer.from(V1["fileA.txt"])),
      "v2 包内嵌上一版本清单"
    );
  }

  // 5.1 全新安装
  const t1 = path.join(root, "t1");
  const r1 = apply(t1, pkg1, ["--fresh"]);
  assertExit(r1, 0, "fresh 安装");
  assert(read(t1, "fileA.txt") === V1["fileA.txt"], "fresh 内容");
  const st1 = JSON.parse(read(t1, ".bh-base/state.json"));
  assert(st1.version === "1.0.0", "fresh 状态版本");

  // 5.2 同事加文件 + 改底座文件 → 升 v2 自动三方合并
  write(t1, "localTool.js", "console.log('我的工具');\n");
  write(t1, "fileA.txt", "line1\nline2\nline3-local\n");
  const r2 = apply(t1, pkg2zip);
  assertExit(r2, 0, "v2 升级");
  const fa = read(t1, "fileA.txt");
  assert(fa.includes("line2-changed") && fa.includes("line3-local") && fa.includes("line4-new"), "三方合并含两边内容");
  assert(!fa.includes("<<<<<<<"), "无冲突标记");
  assert(read(t1, "fileNew.txt") === "hello\n", "新增文件");
  assert(fs.existsSync(path.join(t1, "delMe.txt")), "上游删除不自动删（进待确认删除）");
  assert(read(t1, "localTool.js").includes("我的工具"), "同事本地文件保留");
  const pend2 = loadPendingDeletions(t1);
  assert(pend2.files.some((f) => f.rel === "delMe.txt"), "delMe.txt 登记到待确认删除");
  const st2 = JSON.parse(read(t1, ".bh-base/state.json"));
  assert(st2.version === "2.0.0", "状态升级");
  assert(fs.existsSync(path.join(t1, ".bh-base/report-2.0.0.md")), "报告生成");
  assert(fs.existsSync(path.join(t1, ".bh-base/conflicts/fileA.txt.local")), "自动合并前原版已备份");
  assert(
    fs.readdirSync(path.join(path.dirname(t1), ".bh-backups")).some((f) => /^backup-2\.0\.0-.*\.zip$/.test(f)),
    "升级前整体备份已生成（上级目录 .bh-backups）"
  );
  assert(
    read(t1, ".bh-base/conflicts/fileA.txt.local").includes("line3-local"),
    "合并备份内容为同事合并前版本"
  );
  const lu = JSON.parse(read(t1, ".bh-base/last-update.json"));
  assert(lu.version === "2.0.0", "last-update 版本");
  assert(lu.changes.some((c) => c.action === "自动合并" && c.rel === "fileA.txt"), "清单含自动合并");
  assert(lu.changes.some((c) => c.action === "新增" && c.rel === "fileNew.txt"), "清单含新增");
  assert(lu.changes.some((c) => c.action === "待确认删除" && c.rel === "delMe.txt"), "清单含待确认删除");
  assert(lu.pendingDeletions.some((p) => p.rel === "delMe.txt"), "last-update 含待确认删除明细");
  assert(typeof lu.releaseNotes === "string", "清单含发布说明字段");

  // 5.3 已最新
  assertExit(apply(t1, pkg2zip), 3, "已最新返回 3");

  // 5.4 冲突：双方改同一行
  const base3 = path.join(root, "base3");
  makeFakeBase(base3, "3.0.0", {
    "fileA.txt": "line1\nline2-v3\nline3\nline4-new\n",
    "fileNew.txt": "hello\n",
    "sub/keep.txt": "k\n",
  });
  const rel3 = path.join(root, "rel3");
  assertExit(makeRelease(base3, rel3), 0, "release3");
  write(t1, "fileA.txt", "line1\nline2-local-edit\nline3-local\nline4-new\n");
  const r4 = apply(t1, path.join(rel3, "bh-base-3.0.0.zip"));
  assertExit(r4, 2, "冲突返回 2");
  const fa3 = read(t1, "fileA.txt");
  assert(fa3.includes(CONFLICT_BEGIN) && fa3.includes(CONFLICT_END), "冲突标记写入");
  assert(fs.existsSync(path.join(t1, ".bh-base/conflicts/fileA.txt.local")), "原版备份");
  const report3 = read(t1, ".bh-base/report-3.0.0.md");
  assert(report3.includes("fileA.txt"), "报告含冲突路径");
  const idxPath = path.join(t1, ".bh-base/conflicts/index.json");
  assert(fs.existsSync(idxPath), "冲突索引生成");
  const idx = JSON.parse(read(t1, ".bh-base/conflicts/index.json"));
  assert(idx.files.length === 1 && idx.files[0].rel === "fileA.txt", "冲突索引记录路径");
  assert(idx.files[0].kind === "text" && idx.files[0].regions.length === 1, "文本冲突块记录");
  assert(idx.files[0].regions[0].oursLines.includes("line2-v3"), "冲突块新版行");
  assert(idx.files[0].regions[0].theirsLines.includes("line2-local-edit"), "冲突块本地行");
  assert(
    idx.files[0].regions[0].oursStart === 1 &&
      idx.files[0].regions[0].oursEnd === 2 &&
      idx.files[0].regions[0].theirsStart === 1 &&
      idx.files[0].regions[0].theirsEnd === 3,
    "冲突块记录每侧各自改动区间"
  );

  // 5.4b 影子副本缺失：仍须保留升级包侧文件，供用户对比、选择或手动合并
  const tMissingShadow = path.join(root, "t-missing-shadow");
  assertExit(apply(tMissingShadow, pkg1, ["--fresh"]), 0, "缺影子场景 fresh");
  fs.rmSync(path.join(tMissingShadow, ".bh-base/shadow"), { recursive: true, force: true });
  write(tMissingShadow, "fileA.txt", "line1\nline2-local-without-shadow\nline3\n");
  const missingShadowRun = apply(tMissingShadow, pkg2zip);
  assertExit(missingShadowRun, 2, "影子缺失且双方修改应进入手工冲突");
  const missingShadowDetail = getConflict(tMissingShadow, "fileA.txt");
  assert(missingShadowDetail.oursAvailable === true, "影子缺失冲突仍可采用升级包版本");
  assert(missingShadowDetail.localContent.includes("line2-local-without-shadow"), "手工冲突详情返回本地内容");
  assert(missingShadowDetail.oursContent.includes("line2-changed"), "手工冲突详情返回升级包内容");
  assert(read(tMissingShadow, "fileA.txt").includes("line2-local-without-shadow"), "进入冲突时本地文件保持不变");

  // 5.5 上游未变 + 本地修改 → 保留
  const t2 = path.join(root, "t2");
  assertExit(apply(t2, pkg1, ["--fresh"]), 0, "t2 fresh");
  write(t2, "sub/keep.txt", "local-k\n");
  assertExit(apply(t2, pkg2zip), 0, "t2 升 v2");
  assert(read(t2, "sub/keep.txt") === "local-k\n", "上游未变本地修改保留");

  // 5.5b env-gate 门禁块：仅门禁变化 → 保留本地、无冲突；首次升级同样保留本地门禁
  {
    const gateV1 = "<!-- [bh-env-gate] begin -->\n可用：mvn\n缺失：MySQL\n<!-- [bh-env-gate] end -->";
    const gateV2 = "<!-- [bh-env-gate] begin -->\n可用：mvn、JAVA_HOME\n缺失：Docker\n<!-- [bh-env-gate] end -->";
    const gateLocal = "<!-- [bh-env-gate] begin -->\n可用：mvn\n缺失：MySQL、Redis\n<!-- [bh-env-gate] end -->";
    const e1 = path.join(root, "eg1");
    const e2 = path.join(root, "eg2");
    makeFakeBase(e1, "1.0.0", { "registry/system-nudge.md": "纪律A\n" + gateV1 + "\n纪律B\n" });
    makeFakeBase(e2, "2.0.0", { "registry/system-nudge.md": "纪律A\n" + gateV2 + "\n纪律B\n" });
    const re1 = path.join(root, "rele1");
    const re2 = path.join(root, "rele2");
    assertExit(makeRelease(e1, re1), 0, "envgate release1");
    assertExit(makeRelease(e2, re2), 0, "envgate release2");
    const te = path.join(root, "te");
    assertExit(apply(te, path.join(re1, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "envgate fresh");
    write(te, "registry/system-nudge.md", "纪律A\n" + gateLocal + "\n纪律B\n");
    const re = apply(te, path.join(re2, "bh-base-2.0.0.zip"));
    assertExit(re, 0, "仅门禁变化升级成功（无冲突）");
    const nudge = read(te, "registry/system-nudge.md");
    assert(nudge.includes("缺失：MySQL、Redis"), "本地门禁保留");
    assert(!nudge.includes("缺失：Docker"), "上游门禁不覆盖");
    assert(nudge.includes("纪律A") && nudge.includes("纪律B"), "纪律内容未受影响");
    assert(!fs.existsSync(path.join(te, ".bh-base/conflicts/index.json")), "仅门禁变化不产生冲突索引");
    const luE = JSON.parse(read(te, ".bh-base/last-update.json"));
    assert(
      luE.changes.some((c) => c.action === "保留本地" && c.rel === "registry/system-nudge.md"),
      "清单记录保留本地门禁"
    );

    // 首次升级（无状态）：本地与新版本仅门禁不同 → 保留本地
    const te2 = path.join(root, "te2");
    makeFakeBase(te2, "1.0.0", { "registry/system-nudge.md": "纪律A\n" + gateLocal + "\n纪律B\n" });
    const re2a = apply(te2, path.join(re2, "bh-base-2.0.0.zip"));
    assertExit(re2a, 0, "首升仅门禁变化成功");
    assert(read(te2, "registry/system-nudge.md").includes("缺失：MySQL、Redis"), "首升保留本地门禁");
  }

  // 5.6 dry-run 零写入
  const t3 = path.join(root, "t3");
  const dr = apply(t3, pkg1, ["--fresh", "--dry-run"]);
  assertExit(dr, 0, "dry-run 成功");
  assert(!fs.existsSync(path.join(t3, "fileA.txt")), "dry-run 不写文件");
  assert(!fs.existsSync(path.join(t3, ".bh-base/state.json")), "dry-run 不写状态");

  // 5.6c .opencode/node_modules 折叠汇总 + 缺 bh-web 依赖时 buildNote 落盘
  {
    const n1 = path.join(root, "nm1");
    const n2 = path.join(root, "nm2");
    makeFakeBase(n1, "1.0.0", {
      ".opencode/node_modules/yaml/index.js": "v1\n",
      "bh-web/src/a.txt": "x\n",
    });
    makeFakeBase(n2, "2.0.0", {
      ".opencode/node_modules/yaml/index.js": "v2\n",
      "bh-web/src/a.txt": "y\n",
    });
    const rn1 = path.join(root, "relnm1");
    const rn2 = path.join(root, "relnm2");
    assertExit(makeRelease(n1, rn1), 0, "nm release1");
    assertExit(makeRelease(n2, rn2), 0, "nm release2");
    const tn = path.join(root, "tn");
    assertExit(apply(tn, path.join(rn1, "bh-base-1.0.0.zip"), ["--fresh", "--no-restart"]), 0, "nm fresh");
    const rn = apply(tn, path.join(rn2, "bh-base-2.0.0.zip"));
    assertExit(rn, 4, "缺 bh-web/node_modules 重建失败退出码 4");
    const luN = JSON.parse(read(tn, ".bh-base/last-update.json"));
    assert(luN.buildNote && luN.buildNote.includes("bh-web/node_modules 缺失"), "buildNote 落盘");
    assert(luN.restartNote && luN.restartNote.includes("跳过控制台重启"), "restartNote 落盘");
    const nmRows = luN.changes.filter((c) => c.rel.startsWith(".opencode/node_modules/"));
    assert(nmRows.length === 1 && nmRows[0].rel.includes("插件运行时"), "依赖折叠为一行汇总");
    assert(!luN.changes.some((c) => c.rel === ".opencode/node_modules/yaml/index.js"), "不逐文件列出依赖");
    assert(read(tn, ".opencode/node_modules/yaml/index.js") === "v2\n", "依赖文件已更新");
    assert(luN.stats.apply >= 1, "依赖计入覆盖统计");
  }

  // 5.6d 本机已有自己安装的插件依赖 → 保留本地、不产生冲突
  {
    const a1 = path.join(root, "nd1");
    const a2 = path.join(root, "nd2");
    makeFakeBase(a1, "1.0.0", { ".opencode/node_modules/yaml/index.js": "v1\n" });
    makeFakeBase(a2, "2.0.0", { ".opencode/node_modules/yaml/index.js": "v2\n" });
    const ra1 = path.join(root, "relnd1");
    const ra2 = path.join(root, "relnd2");
    assertExit(makeRelease(a1, ra1), 0, "nd release1");
    assertExit(makeRelease(a2, ra2), 0, "nd release2");
    const tnd = path.join(root, "tnd");
    assertExit(apply(tnd, path.join(ra1, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "nd fresh");
    write(tnd, ".opencode/node_modules/yaml/index.js", "同事自己安装的版本\n");
    const rnd = apply(tnd, path.join(ra2, "bh-base-2.0.0.zip"));
    assertExit(rnd, 0, "本机依赖不同不产生冲突");
    assert(read(tnd, ".opencode/node_modules/yaml/index.js") === "同事自己安装的版本\n", "本机依赖保留");
    const luND = JSON.parse(read(tnd, ".bh-base/last-update.json"));
    assert(luND.conflicts.length === 0, "无冲突记录");
    assert(
      luND.changes.some((c) => c.rel.includes("插件运行时") && c.action === "保留本地"),
      "依赖汇总为保留本地"
    );
  }

  // 5.6e 上游不再分发某依赖文件：本机改过 → 保留本地不冲突；本机未改 → 删除
  {
    const m1 = path.join(root, "ndel1");
    const m2 = path.join(root, "ndel2");
    makeFakeBase(m1, "1.0.0", { ".opencode/node_modules/yaml/index.js": "v1\n" });
    makeFakeBase(m2, "2.0.0", {});
    const rm1 = path.join(root, "relndel1");
    const rm2 = path.join(root, "relndel2");
    assertExit(makeRelease(m1, rm1), 0, "ndel release1");
    assertExit(makeRelease(m2, rm2), 0, "ndel release2");

    const tndel = path.join(root, "tndel");
    assertExit(apply(tndel, path.join(rm1, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "ndel fresh");
    write(tndel, ".opencode/node_modules/yaml/index.js", "本地改过\n");
    const rndel = apply(tndel, path.join(rm2, "bh-base-2.0.0.zip"));
    assertExit(rndel, 0, "上游删除依赖但本地改过 → 不冲突");
    assert(read(tndel, ".opencode/node_modules/yaml/index.js") === "本地改过\n", "本地依赖保留");
    assert(!fs.existsSync(path.join(tndel, ".bh-base/conflicts/index.json")), "无冲突索引");

    const tndel2 = path.join(root, "tndel2");
    assertExit(apply(tndel2, path.join(rm1, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "ndel2 fresh");
    const rndel2 = apply(tndel2, path.join(rm2, "bh-base-2.0.0.zip"));
    assertExit(rndel2, 0, "上游删除依赖且本地未改 → 静默保留");
    assert(
      fs.existsSync(path.join(tndel2, ".opencode/node_modules/yaml/index.js")),
      "上游停止分发的未改依赖静默保留（不打扰用户）"
    );
    assert(
      listPendingDeletions(tndel2).files.every((f) => f.rel !== ".opencode/node_modules/yaml/index.js"),
      "依赖不进入待确认删除"
    );
  }

  // 5.6f 本机文件白名单：白名单路径永不删除/覆盖/冲突
  {
    const k1 = path.join(root, "kl1");
    const k2 = path.join(root, "kl2");
    makeFakeBase(k1, "1.0.0", { "rebuild-bh-web.bat": "@echo off\r\nrem 底座自带版本\n" });
    makeFakeBase(k2, "2.0.0", {});
    const rk1 = path.join(root, "relkl1");
    const rk2 = path.join(root, "relkl2");
    assertExit(makeRelease(k1, rk1), 0, "keep-local release1");
    assertExit(makeRelease(k2, rk2), 0, "keep-local release2");

    // 上游删除白名单路径 + 本机改过 → 保留本地、不冲突
    const tk = path.join(root, "tk");
    assertExit(apply(tk, path.join(rk1, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "keep-local fresh");
    write(tk, "rebuild-bh-web.bat", "@echo off\r\nrem 同事自己的构建脚本\n");
    const rk = apply(tk, path.join(rk2, "bh-base-2.0.0.zip"));
    assertExit(rk, 0, "白名单路径删除时保留本地（无冲突）");
    assert(read(tk, "rebuild-bh-web.bat").includes("同事自己的构建脚本"), "白名单本机脚本保留");
    const luK = JSON.parse(read(tk, ".bh-base/last-update.json"));
    assert(luK.conflicts.length === 0, "白名单不产生冲突");
    assert(
      luK.changes.some((c) => c.rel === "rebuild-bh-web.bat" && c.action === "保留本地"),
      "白名单保留记录在清单"
    );

    // 上游删除白名单路径 + 本机未改 → 同样保留、不删除
    const tk2 = path.join(root, "tk2");
    assertExit(apply(tk2, path.join(rk1, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "keep-local fresh2");
    const rk2a = apply(tk2, path.join(rk2, "bh-base-2.0.0.zip"));
    assertExit(rk2a, 0, "白名单路径即使未改也不删除");
    assert(fs.existsSync(path.join(tk2, "rebuild-bh-web.bat")), "白名单文件未被删除");

    // 上游新增白名单路径 + 本机已有自己的版本 → 保留本地、不覆盖
    const k3 = path.join(root, "kl3a");
    const k4 = path.join(root, "kl3b");
    makeFakeBase(k3, "1.0.0", {});
    makeFakeBase(k4, "2.0.0", { "rebuild-bh-web.bat": "@echo off\r\nrem 底座新自带版本\n" });
    const rk3 = path.join(root, "relkl3");
    assertExit(makeRelease(k3, rk3), 0, "keep-local release3");
    assertExit(makeRelease(k4, rk3), 0, "keep-local release4");
    const tk3 = path.join(root, "tk3");
    assertExit(apply(tk3, path.join(rk3, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "keep-local fresh3");
    write(tk3, "rebuild-bh-web.bat", "@echo off\r\nrem 同事的版本\n");
    const rk3a = apply(tk3, path.join(rk3, "bh-base-2.0.0.zip"));
    assertExit(rk3a, 0, "上游新增白名单路径不产生冲突");
    assert(read(tk3, "rebuild-bh-web.bat").includes("同事的版本"), "白名单本机版本不被覆盖");
  }

  // 5.6g 运行时/状态文件：上游不再分发时永不删除、不判冲突
  {
    const q1 = path.join(root, "dyn1");
    const q2 = path.join(root, "dyn2");
    makeFakeBase(q1, "1.0.0", { "control/batch/console-restart.log": "[old]\n" });
    makeFakeBase(q2, "2.0.0", {});
    const rq1 = path.join(root, "reldyn1");
    const rq2 = path.join(root, "reldyn2");
    assertExit(makeRelease(q1, rq1), 0, "dyn release1");
    assertExit(makeRelease(q2, rq2), 0, "dyn release2");
    const tq = path.join(root, "tdyn");
    assertExit(apply(tq, path.join(rq1, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "dyn fresh");
    write(tq, "control/batch/console-restart.log", "[local 追加内容]\n");
    const rq = apply(tq, path.join(rq2, "bh-base-2.0.0.zip"));
    assertExit(rq, 0, "运行时文件移除不产生冲突");
    assert(read(tq, "control/batch/console-restart.log").includes("local"), "运行时文件保留");
    assert(!fs.existsSync(path.join(tq, ".bh-base/conflicts/index.json")), "无冲突索引");
  }

  // 5.6b --skip-restart（控制台 API 模式：重建但延迟重启）可用
  const tSkip = path.join(root, "tskip");
  assertExit(apply(tSkip, pkg1, ["--fresh", "--skip-restart"]), 0, "--skip-restart 可用");

  // 5.7 首次升级统一逻辑（旧底座、无状态）
  const t4 = path.join(root, "t4");
  makeFakeBase(t4, "1.0.0", V1);
  write(t4, "fileA.txt", "line1\nline2\nline3-旧底座本地改\n");
  const r5 = apply(t4, pkg2zip);
  assertExit(r5, 0, "首次升级自动完成（无需人工确认）");
  assert(read(t4, "fileA.txt").includes("line2-changed"), "首升自动采用新版");
  assert(
    fs.readdirSync(path.join(path.dirname(t4), ".bh-backups")).some((f) => /^backup-2\.0\.0-.*\.zip$/.test(f)),
    "首升前整体备份已生成"
  );
  assert(!fs.existsSync(path.join(t4, ".bh-base/conflicts/fileA.txt.local")), "首升不再逐文件 .local 备份");
  assert(read(t4, "fileNew.txt") === "hello\n", "首升新增文件");
  assert(fs.existsSync(path.join(t4, "delMe.txt")), "首升无状态不执行删除（整体备份兜底）");
  assert(read(t4, "README.md").includes("v2.0.0"), "旧底座原样文件按上一版清单自动更新");
  const st4 = JSON.parse(read(t4, ".bh-base/state.json"));
  assert(st4.version === "2.0.0", "首升后状态已建");
  assert(read(t4, ".bh-base/report-2.0.0.md").includes("升级前备份"), "首升报告含备份说明");

  // 5.8 二进制冲突
  const b1 = path.join(root, "bin1");
  const b2 = path.join(root, "bin2");
  makeFakeBase(b1, "1.0.0", { "bin.dat": Buffer.from([0, 1, 2]) });
  makeFakeBase(b2, "2.0.0", { "bin.dat": Buffer.from([3, 4]) });
  const rb1 = path.join(root, "relb1");
  const rb2 = path.join(root, "relb2");
  assertExit(makeRelease(b1, rb1), 0, "bin release1");
  assertExit(makeRelease(b2, rb2), 0, "bin release2");
  const tb = path.join(root, "tb");
  assertExit(apply(tb, path.join(rb1, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "bin fresh");
  fs.writeFileSync(path.join(tb, "bin.dat"), Buffer.from([9]));
  const rb = apply(tb, path.join(rb2, "bh-base-2.0.0.zip"));
  assertExit(rb, 2, "二进制冲突返回 2");
  assert(fs.readFileSync(path.join(tb, "bin.dat")).equals(Buffer.from([9])), "二进制本地保留");
  assert(
    fs.readFileSync(path.join(tb, ".bh-base/conflicts/bin.dat.new")).equals(Buffer.from([3, 4])),
    "二进制新版备份"
  );

  // 5.9 上游删除但本地修改 → 保留原位 + 报告
  const d1 = path.join(root, "d1");
  const d2 = path.join(root, "d2");
  makeFakeBase(d1, "1.0.0", { "oldDel.txt": "x\n" });
  makeFakeBase(d2, "2.0.0", {});
  const rd1 = path.join(root, "reld1");
  const rd2 = path.join(root, "reld2");
  assertExit(makeRelease(d1, rd1), 0, "del release1");
  assertExit(makeRelease(d2, rd2), 0, "del release2");
  const td = path.join(root, "td");
  assertExit(apply(td, path.join(rd1, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "del fresh");
  fs.writeFileSync(path.join(td, "oldDel.txt"), "y\n");
  const rd = apply(td, path.join(rd2, "bh-base-2.0.0.zip"));
  assertExit(rd, 0, "已修改的上游删除文件进待确认（不冲突）");
  assert(read(td, "oldDel.txt") === "y\n", "本地修改的删除文件保留原位");
  const pendD = loadPendingDeletions(td);
  const pendRec = pendD.files.find((f) => f.rel === "oldDel.txt");
  assert(!!pendRec && pendRec.modified === true, "待确认删除记录带已修改标记");
  assert(!fs.existsSync(path.join(td, ".bh-base/conflicts/index.json")), "已修改删除不再产生冲突清单");

  // 5.9b 待确认删除全流程
  {
    const b1 = path.join(root, "pend1");
    const b2 = path.join(root, "pend2");
    const b3 = path.join(root, "pend3");
    makeFakeBase(b1, "1.0.0", { "userPack/x.md": "x\n", "userPack/y.md": "y\n" });
    makeFakeBase(b2, "2.0.0", {});
    makeFakeBase(b3, "3.0.0", { "userPack/x.md": "x\n" });
    const rb = path.join(root, "relpend");
    assertExit(makeRelease(b1, rb), 0, "pend release1");
    assertExit(makeRelease(b2, rb), 0, "pend release2");
    assertExit(makeRelease(b3, rb), 0, "pend release3");

    // 5.9b1 默认不删除 + --delete-pending 独立模式（备份后删除并清空）
    const tPA = path.join(root, "tPendA");
    assertExit(apply(tPA, path.join(rb, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "tPA fresh");
    assertExit(apply(tPA, path.join(rb, "bh-base-2.0.0.zip")), 0, "tPA 升 v2（删除待确认）");
    assert(fs.existsSync(path.join(tPA, "userPack/x.md")), "默认不删除 x");
    assert(fs.existsSync(path.join(tPA, "userPack/y.md")), "默认不删除 y");
    assert(listPendingDeletions(tPA).files.length === 2, "2 项待确认删除");
    const dpRun = spawnSync(NODE, [APPLY_UPDATE, "--delete-pending", "--target", tPA], { encoding: "utf8" });
    assertExit(dpRun, 0, "--delete-pending 独立模式完成");
    assert(!fs.existsSync(path.join(tPA, "userPack/x.md")), "待确认删除已执行 x");
    assert(!fs.existsSync(path.join(tPA, "userPack/y.md")), "待确认删除已执行 y");
    assert(
      fs.existsSync(path.join(tPA, ".bh-base/conflicts/userPack/x.md.deleted")),
      "删除前已备份 .deleted"
    );
    assert(listPendingDeletions(tPA).files.length === 0, "待确认删除已清空");

    // 5.9b2 保留记住：写入 user-keeps，后续升级不再提示且文件保留（新包重新包含也不覆盖）
    const tPB = path.join(root, "tPendB");
    assertExit(apply(tPB, path.join(rb, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "tPB fresh");
    assertExit(apply(tPB, path.join(rb, "bh-base-2.0.0.zip")), 0, "tPB 升 v2");
    resolvePendingDeletion(tPB, "userPack/x.md", "keep");
    const keeps = JSON.parse(read(tPB, ".bh-base/user-keeps.json"));
    assert(keeps.files.includes("userPack/x.md"), "保留写入 user-keeps");
    assertExit(apply(tPB, path.join(rb, "bh-base-3.0.0.zip")), 0, "tPB 升 v3");
    assert(fs.existsSync(path.join(tPB, "userPack/x.md")), "保留文件仍在");
    assert(read(tPB, "userPack/x.md") === "x\n", "保留文件内容未被覆盖");
    const pendB = listPendingDeletions(tPB).files;
    assert(!pendB.some((f) => f.rel === "userPack/x.md"), "保留文件不再提示");
    assert(pendB.some((f) => f.rel === "userPack/y.md"), "y 仍待确认");

    // 5.9b3 新包重新包含 → 自动移出待确认
    const tPC = path.join(root, "tPendC");
    assertExit(apply(tPC, path.join(rb, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "tPC fresh");
    assertExit(apply(tPC, path.join(rb, "bh-base-2.0.0.zip")), 0, "tPC 升 v2");
    assert(listPendingDeletions(tPC).files.length === 2, "tPC 有 2 项待确认");
    assertExit(apply(tPC, path.join(rb, "bh-base-3.0.0.zip")), 0, "tPC 升 v3");
    const pendC = listPendingDeletions(tPC).files;
    assert(!pendC.some((f) => f.rel === "userPack/x.md"), "重新包含后自动移出 pending");
    assert(pendC.length === 1 && pendC[0].rel === "userPack/y.md", "仅剩 y 待确认");

    // 5.9b4 trust-base 仍直接删除、不产生待确认
    const tPD = path.join(root, "tPendD");
    assertExit(apply(tPD, path.join(rb, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "tPD fresh");
    assertExit(apply(tPD, path.join(rb, "bh-base-2.0.0.zip"), ["--trust-base"]), 0, "tPD trust-base 升级");
    assert(!fs.existsSync(path.join(tPD, "userPack/x.md")), "trust-base 直接删除");
    assert(listPendingDeletions(tPD).files.length === 0, "trust-base 不产生待确认");

    // 5.9b5 --delete-pending 与升级包一起用时执行删除
    const tPE = path.join(root, "tPendE");
    assertExit(apply(tPE, path.join(rb, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "tPE fresh");
    assertExit(apply(tPE, path.join(rb, "bh-base-2.0.0.zip"), ["--delete-pending"]), 0, "tPE 升级+删除");
    assert(!fs.existsSync(path.join(tPE, "userPack/x.md")), "升级同时执行待确认删除");

    // 5.9b6 文件内容读取安全校验
    const tPS = path.join(root, "tPendS");
    assertExit(apply(tPS, path.join(rb, "bh-base-1.0.0.zip"), ["--fresh"]), 0, "tPS fresh");
    assert(readTextFileSafe(tPS, "userPack/x.md") === "x\n", "readTextFileSafe 正常读取");
    let threw = false;
    try {
      readTextFileSafe(tPS, "../evil");
    } catch {
      threw = true;
    }
    assert(threw, "readTextFileSafe 拒绝 .. 路径");
    threw = false;
    try {
      readTextFileSafe(tPS, "C:/evil");
    } catch {
      threw = true;
    }
    assert(threw, "readTextFileSafe 拒绝盘符路径");
  }

  // 5.10 路径穿越拒绝
  const evil = path.join(root, "evil");
  const evilTree = path.join(evil, "tree");
  write(evil, "bh-release.json", JSON.stringify({ base_version: "9.9.9", files: { "../evil.txt": { sha256: "x", size: 1 } } }));
  write(evilTree, "evil.txt", "evil");
  const te = path.join(root, "te");
  makeFakeBase(te, "1.0.0", { "a.txt": "a\n" });
  const re = apply(te, evil);
  assertExit(re, 1, "路径穿越返回 1");
  assert(!fs.existsSync(path.join(root, "evil.txt")), "路径穿越未写出目标");

  // 5.11 非底座目标拒绝
  const bad = path.join(root, "bad");
  fs.mkdirSync(bad);
  assertExit(apply(bad, pkg1), 1, "非底座目标返回 1");

  // 5.12 冲突解决库（IDEA 式合并后端）
  {
    const list = listConflicts(t1);
    assert(list.files.length === 1 && list.files[0].rel === "fileA.txt", "listConflicts");
    const det = getConflict(t1, "fileA.txt");
    assert(
      det.kind === "text" &&
        det.base.includes("line2-changed") &&
        det.ours.includes("line2-v3") &&
        det.theirs.includes("line2-local-edit"),
      "getConflict 三方正文"
    );
    assert(Array.isArray(det.diff) && det.diff.length > 0, "真实冲突记录返回整文件 diff");
    assert(det.diff.some((r) => r.t === "mod"), "真实冲突 diff 含修改块");

    resolveConflict(t1, "fileA.txt", { mode: "theirs" });
    const theirsFull = read(t1, "fileA.txt");
    assert(theirsFull === "line1\nline2-local-edit\nline3-local\nline4-new\n", "解决=保留本地（等于本地全文，不丢行）");
    assert(listConflicts(t1).files.length === 0, "解决后列表清空");

    const idx2 = loadConflictsIndex(t1);
    idx2.files[0].status = "unresolved";
    saveConflictsIndex(t1, idx2);
    resolveConflict(t1, "fileA.txt", { mode: "both" });
    const both = read(t1, "fileA.txt");
    assert(both.includes("line2-v3") && both.includes("line2-local-edit"), "both 模式含两侧");

    const idx3 = loadConflictsIndex(t1);
    idx3.files[0].status = "unresolved";
    saveConflictsIndex(t1, idx3);
    resolveConflict(t1, "fileA.txt", { mode: "mixed", choices: ["ours"] });
    const mixed = read(t1, "fileA.txt");
    assert(mixed.includes("line2-v3") && !mixed.includes("line2-local-edit"), "mixed 模式按选择");
    assert(mixed.includes("line3\n") && !mixed.includes("line3-local"), "mixed 选新版不丢本地未改行");

    const idx4 = loadConflictsIndex(t1);
    idx4.files[0].status = "unresolved";
    saveConflictsIndex(t1, idx4);
    resolveConflict(t1, "fileA.txt", { mode: "custom", content: "line1\n手工合并结果\n" });
    assert(read(t1, "fileA.txt") === "line1\n手工合并结果\n", "custom 模式整文件内容");

    let threw = false;
    try {
      resolveConflict(t1, "../evil.txt", { mode: "theirs" });
    } catch {
      threw = true;
    }
    assert(threw, "解决接口拒绝不安全路径");

    // 二进制手工冲突：采用新版
    const bl = listConflicts(tb);
    assert(bl.files.length === 1 && bl.files[0].kind === "manual", "二进制冲突列为手工");
    const detBin = getConflict(tb, "bin.dat");
    assert(detBin.oursAvailable === true && typeof detBin.oursContent === "string" && detBin.oursContent.length > 0, "手工冲突返回新版内容预览");
    resolveConflict(tb, "bin.dat", { mode: "ours" });
    assert(fs.readFileSync(path.join(tb, "bin.dat")).equals(Buffer.from([3, 4])), "手工冲突采用新版");
  }

  // 5.12b 一键批量解决（resolveAllConflicts）
  {
    const tAll = path.join(root, "tall");
    assertExit(apply(tAll, pkg1, ["--fresh"]), 0, "tall fresh");
    const conflictsDir = path.join(tAll, ".bh-base/conflicts");
    fs.mkdirSync(conflictsDir, { recursive: true });
    const idx = {
      updated_at: new Date().toISOString(),
      base_version: "1.0.0",
      files: [
        {
          rel: "fileA.txt",
          kind: "text",
          status: "unresolved",
          base: V1["fileA.txt"],
          ours: "line1\nline2-X\nline3\n",
          theirs: "line1\nline2-Y\nline3\n",
          regions: [{ baseStart: 1, baseEnd: 2, oursLines: ["line2-X"], theirsLines: ["line2-Y"] }],
        },
        {
          rel: "sub/keep.txt",
          kind: "manual",
          status: "unresolved",
          message: "上游已删除该文件，但本地有修改",
          hasUpstreamNew: false,
        },
      ],
    };
    fs.writeFileSync(path.join(conflictsDir, "index.json"), JSON.stringify(idx, null, 2));

    const detAll = getConflict(tAll, "fileA.txt");
    assert(Array.isArray(detAll.diff) && detAll.diff.length === 4, "冲突详情返回整文件 diff");
    assert(detAll.diff[1].t === "mod" && detAll.diff[1].o[0] === "line2-X" && detAll.diff[1].th[0] === "line2-Y", "diff 块内容正确");

    const rAll = resolveAllConflicts(tAll, "ours");
    assert(rAll.resolved.length === 1 && rAll.resolved[0] === "fileA.txt", "批量 ours 解决文本冲突");
    assert(rAll.failed.length === 1 && rAll.failed[0].rel === "sub/keep.txt", "无新版可用的手工冲突收集失败");
    assert(
      read(tAll, "fileA.txt").includes("line2-X") && !read(tAll, "fileA.txt").includes("line2-Y"),
      "批量 ours 生效"
    );
    let left = listConflicts(tAll);
    assert(left.files.length === 1 && left.files[0].rel === "sub/keep.txt", "失败项仍为未解决");

    const rAll2 = resolveAllConflicts(tAll, "theirs");
    assert(rAll2.resolved.length === 1 && rAll2.resolved[0] === "sub/keep.txt", "批量 theirs 解决手工冲突");
    assert(rAll2.failed.length === 0, "批量 theirs 无失败");
    assert(listConflicts(tAll).files.length === 0, "批量后清空");

    let threw = false;
    try {
      resolveAllConflicts(tAll, "both");
    } catch {
      threw = true;
    }
    assert(threw, "批量接口拒绝未知模式");
  }

  // 5.13 首次升级引导（zip 根带工具；旧底座没有离线升级功能）
  {
    const bootDir = path.join(root, "boot");
    fs.mkdirSync(bootDir, { recursive: true });
    extractZipToDir(fs.readFileSync(pkg2zip), bootDir);
    assert(fs.existsSync(path.join(bootDir, "tools/bh-base-update/apply-update.mjs")), "zip 根含升级工具");

    const tBoot = path.join(root, "tboot");
    assertExit(apply(tBoot, pkg1, ["--fresh", "--no-restart"]), 0, "boot fresh");
    fs.rmSync(path.join(tBoot, "tools/bh-base-update"), { recursive: true, force: true });
    fs.rmSync(path.join(tBoot, "update-base.bat"), { force: true });
    fs.rmSync(path.join(tBoot, ".bh-base"), { recursive: true, force: true });
    write(tBoot, "fileA.txt", "line1\nline2\nline3-boot-local\n");

    const bootRun = spawnSync(
      NODE,
      [
        path.join(bootDir, "tools/bh-base-update/apply-update.mjs"),
        "--package",
        bootDir,
        "--target",
        tBoot,
        "--allow-restart",
        "--no-restart",
      ],
      { encoding: "utf8" }
    );
    assertExit(bootRun, 0, "首升自动完成（无需人工确认）");
    assert(fs.existsSync(path.join(tBoot, "tools/bh-base-update/apply-update.mjs")), "工具已装入底座");
    assert(fs.existsSync(path.join(tBoot, "update-base.bat")), "update-base.bat 已装入");
    assert(read(tBoot, "fileNew.txt") === "hello\n", "首升新增文件");
    assert(read(tBoot, "fileA.txt").includes("line2-changed"), "首升自动采用新版");
    assert(
      fs
        .readdirSync(path.join(path.dirname(tBoot), ".bh-backups"))
        .some((f) => /^backup-.*\.zip$/.test(f)),
      "首升前整体备份已生成（上级目录 .bh-backups）"
    );
    const stBoot = JSON.parse(read(tBoot, ".bh-base/state.json"));
    assert(stBoot.version === "2.0.0", "首升状态 v2");
  }
}

console.log(`bh-base-update 验收通过：${passed} 项断言`);
