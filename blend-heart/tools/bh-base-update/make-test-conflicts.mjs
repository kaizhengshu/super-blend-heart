#!/usr/bin/env node
/**
 * 制造 / 清理「冲突处理」页测试数据（不依赖真实升级冲突）。
 *
 * 用法:
 *   node tools/bh-base-update/make-test-conflicts.mjs            # 生成 2 个测试冲突
 *   node tools/bh-base-update/make-test-conflicts.mjs --clean    # 清理测试冲突
 *
 * 测试文件放在底座根 _bh-test/（已加入 release-excludes.json，不会进升级包）。
 * 生成后打开控制台「帮助 → 冲突处理」即可测试：
 *   - _bh-test/sample-conflict.md   文本冲突（3 处冲突块，含整块替换） → 三栏/整文件对比/逐块与整文件选择
 *   - _bh-test/sample-conflict.yaml 文本冲突（2 处冲突块，YAML 样式） → 批量解决时与上面文件一起出现
 *   - _bh-test/manual-conflict.md   手工冲突（二进制场景） → 保留本地 / 采用新版底座（含内容预览）/ 标记已解决
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stateDirOf, loadConflictsIndex, saveConflictsIndex } from "./lib/conflicts-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.env.BH_BASE_ROOT || path.resolve(__dirname, "../.."));

const TEST_DIR = "_bh-test";
const TEXT_REL = `${TEST_DIR}/sample-conflict.md`;
const MANUAL_REL = `${TEST_DIR}/manual-conflict.md`;

const BASE_TEXT = [
  "# 示例文档（冲突测试 1）",
  "## 简介",
  "line-01: 说明文字",
  "line-02: 开关A = on",
  "line-03: 开关B = off",
  "line-04: 重试次数 = 3",
  "## 配置",
  "line-05: 日志级别 = info",
  "line-06: 超时 = 30s",
  "## 结尾",
  "line-07: 文档结束",
  "",
].join("\n");

const OURS_TEXT = BASE_TEXT.replace("line-01: 说明文字", "line-01: 新版说明文字")
  .replace("line-02: 开关A = on", "line-02: 开关A = on（新版）")
  .replace("line-03: 开关B = off", "line-03: 开关B = on")
  .replace("line-04: 重试次数 = 3", "line-04: 重试次数 = 5")
  .replace("line-07: 文档结束", "line-07: 文档结束（新版补一句）");

const THEIRS_TEXT = BASE_TEXT.replace("line-01: 说明文字", "line-01: 本地说明文字")
  .replace("line-02: 开关A = on", "line-02: 开关A = off（本地）")
  .replace("line-03: 开关B = off", "line-03: 开关B = off")
  .replace("line-04: 重试次数 = 3", "line-04: 重试次数 = 3")
  .replace("line-07: 文档结束", "line-07: 文档结束（本地补一句）");

const MARKED_TEXT = [
  "# 示例文档（冲突测试 1）",
  "## 简介",
  "<<<<<<< 本地",
  "line-01: 本地说明文字",
  "=======",
  "line-01: 新版说明文字",
  ">>>>>>> 底座新版",
  "<<<<<<< 本地",
  "line-02: 开关A = off（本地）",
  "=======",
  "line-02: 开关A = on（新版）",
  "line-03: 开关B = on",
  "line-04: 重试次数 = 5",
  ">>>>>>> 底座新版",
  "## 配置",
  "line-05: 日志级别 = info",
  "line-06: 超时 = 30s",
  "## 结尾",
  "<<<<<<< 本地",
  "line-07: 文档结束（本地补一句）",
  "=======",
  "line-07: 文档结束（新版补一句）",
  ">>>>>>> 底座新版",
  "",
].join("\n");

// splitLines(BASE_TEXT) 下标：line-01=2、line-02~04=3..6、line-07=10；
// 新版改了 line-02~04（base 3..6），本地只改 line-02（base 3..4）——测试两侧行数不一致的冲突
const REGIONS = [
  {
    baseStart: 2,
    baseEnd: 3,
    oursStart: 2,
    oursEnd: 3,
    theirsStart: 2,
    theirsEnd: 3,
    oursLines: ["line-01: 新版说明文字"],
    theirsLines: ["line-01: 本地说明文字"],
  },
  {
    baseStart: 3,
    baseEnd: 6,
    oursStart: 3,
    oursEnd: 6,
    theirsStart: 3,
    theirsEnd: 4,
    oursLines: ["line-02: 开关A = on（新版）", "line-03: 开关B = on", "line-04: 重试次数 = 5"],
    theirsLines: ["line-02: 开关A = off（本地）"],
  },
  {
    baseStart: 10,
    baseEnd: 11,
    oursStart: 10,
    oursEnd: 11,
    theirsStart: 10,
    theirsEnd: 11,
    oursLines: ["line-07: 文档结束（新版补一句）"],
    theirsLines: ["line-07: 文档结束（本地补一句）"],
  },
];

const BASE_YAML = [
  "# 冲突测试 2（YAML）",
  "service:",
  "  name: demo",
  "  port: 8080",
  "  debug: false",
  "logging:",
  "  level: info",
  "  format: json",
  "",
].join("\n");

const OURS_YAML = BASE_YAML.replace("  port: 8080", "  port: 9090")
  .replace("  level: info", "  level: debug")
  .replace("  format: json", "  format: text\n  file: app.log");

const THEIRS_YAML = BASE_YAML.replace("  port: 8080", "  port: 8081").replace("  level: info", "  level: warn");

const MARKED_YAML = [
  "# 冲突测试 2（YAML）",
  "service:",
  "  name: demo",
  "<<<<<<< 本地",
  "  port: 8081",
  "=======",
  "  port: 9090",
  ">>>>>>> 底座新版",
  "  debug: false",
  "logging:",
  "<<<<<<< 本地",
  "  level: warn",
  "=======",
  "  level: debug",
  "  format: text",
  "  file: app.log",
  ">>>>>>> 底座新版",
  "",
].join("\n");

// splitLines(BASE_YAML) 下标：port=3、logging level/format=6..8；
// 新版改了 level+format 并新增 file（base 6..8），本地只改 level（base 6..7）
const REGIONS_YAML = [
  {
    baseStart: 3,
    baseEnd: 4,
    oursStart: 3,
    oursEnd: 4,
    theirsStart: 3,
    theirsEnd: 4,
    oursLines: ["  port: 9090"],
    theirsLines: ["  port: 8081"],
  },
  {
    baseStart: 6,
    baseEnd: 8,
    oursStart: 6,
    oursEnd: 8,
    theirsStart: 6,
    theirsEnd: 7,
    oursLines: ["  level: debug", "  format: text", "  file: app.log"],
    theirsLines: ["  level: warn"],
  },
];

const MANUAL_LOCAL = "# 手工冲突测试文件\n本机保留的版本内容（二进制/无法按行合并场景）。\n";
const MANUAL_NEW = "# 手工冲突测试文件\n底座新版内容（采用新版后会替换本机文件）。\n";
const YAML_REL = `${TEST_DIR}/sample-conflict.yaml`;

function main() {
  const clean = process.argv.includes("--clean");
  const stateDir = stateDirOf(ROOT);
  const conflictsDir = path.join(stateDir, "conflicts");
  const idx = loadConflictsIndex(ROOT);
  const files = (idx.files || []).filter((f) => !f.rel.startsWith(`${TEST_DIR}/`));

  if (clean) {
    fs.rmSync(path.join(ROOT, TEST_DIR), { recursive: true, force: true });
    fs.rmSync(path.join(conflictsDir, TEST_DIR), { recursive: true, force: true });
    if (files.length === 0) {
      fs.rmSync(path.join(conflictsDir, "index.json"), { force: true });
    } else {
      saveConflictsIndex(ROOT, { ...idx, files });
    }
    console.log("[clean] 已清理测试冲突（_bh-test/ 与冲突记录已移除）");
    return 0;
  }

  fs.mkdirSync(path.join(ROOT, TEST_DIR), { recursive: true });
  fs.mkdirSync(conflictsDir, { recursive: true });
  fs.writeFileSync(path.join(ROOT, TEXT_REL), MARKED_TEXT, "utf8");
  fs.writeFileSync(path.join(ROOT, YAML_REL), MARKED_YAML, "utf8");
  fs.writeFileSync(path.join(ROOT, MANUAL_REL), MANUAL_LOCAL, "utf8");
  const neu = path.join(conflictsDir, ...MANUAL_REL.split("/")) + ".new";
  fs.mkdirSync(path.dirname(neu), { recursive: true });
  fs.writeFileSync(neu, MANUAL_NEW, "utf8");

  files.push(
    {
      rel: TEXT_REL,
      kind: "text",
      status: "unresolved",
      message: "测试冲突（文本，3 处冲突块，含整块替换）",
      base: BASE_TEXT,
      ours: OURS_TEXT,
      theirs: THEIRS_TEXT,
      regions: REGIONS,
    },
    {
      rel: YAML_REL,
      kind: "text",
      status: "unresolved",
      message: "测试冲突（文本，2 处冲突块，YAML 样式）",
      base: BASE_YAML,
      ours: OURS_YAML,
      theirs: THEIRS_YAML,
      regions: REGIONS_YAML,
    },
    {
      rel: MANUAL_REL,
      kind: "manual",
      status: "unresolved",
      message: "测试冲突（手工/二进制场景，新版内容已备份）",
      hasUpstreamNew: true,
    }
  );
  saveConflictsIndex(ROOT, { ...idx, updated_at: new Date().toISOString(), base_version: "test", files });
  console.log("[ok] 已生成 3 个测试冲突：");
  console.log(`  ${TEXT_REL}（文本，3 处冲突块，含整块替换）`);
  console.log(`  ${YAML_REL}（文本，2 处冲突块，YAML 样式）`);
  console.log(`  ${MANUAL_REL}（手工 → 采用新版底座带内容预览）`);
  console.log("可测：三栏逐块选择 / 整个文件用本地或新版 / 整文件左右 diff / 一键批量解决 / 手工内容预览确认");
  console.log("打开控制台「冲突处理」页即可测试；测试完运行 node tools/bh-base-update/make-test-conflicts.mjs --clean 清理。");
  return 0;
}

try {
  process.exitCode = main();
} catch (e) {
  console.error(`[ERROR] ${e.message}`);
  process.exitCode = 1;
}
