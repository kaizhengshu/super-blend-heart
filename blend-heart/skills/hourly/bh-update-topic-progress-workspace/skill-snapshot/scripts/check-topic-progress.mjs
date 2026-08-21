#!/usr/bin/env node
/**
 * 校验题目录 topic-progress.md 是否符合模板键（省模型逐条验收）。
 *
 * Usage:
 *   node scripts/check-topic-progress.mjs --dir <题目录>
 *
 * 退出码：0 通过 · 1 参数错 · 2 未通过 · 3 文件不存在（不算契约失败时可忽略）
 */
import fs from "node:fs";
import path from "node:path";

function arg(name, def = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  return process.argv[i + 1] ?? def;
}

const dir = arg("dir");
if (!dir) {
  console.error("need --dir");
  process.exit(1);
}

const topicDir = path.resolve(dir);
const file = path.join(topicDir, "topic-progress.md");
if (!fs.existsSync(file)) {
  console.error(`missing ${file}`);
  process.exit(3);
}

const text = fs.readFileSync(file, "utf8");
const errors = [];
if (!/^# topic-progress/m.test(text)) {
  errors.push("missing title `# topic-progress…`");
}
for (const key of ["updated", "summary", "next", "needs_human"]) {
  if (!new RegExp(`^-\\s*${key}\\s*:`, "m").test(text)) {
    errors.push(`missing field ${key}`);
  }
}

/**
 * native_hint：可省略。
 * - 推荐列表：`- native_hint:` + 缩进 `- path`
 * - 兼容旧单行：`- native_hint: path`
 */
const lines = text.split(/\r?\n/);
let nhIdx = -1;
for (let i = 0; i < lines.length; i++) {
  if (/^-\s*native_hint:\s*/.test(lines[i])) {
    nhIdx = i;
    break;
  }
}
if (nhIdx >= 0) {
  const inline = lines[nhIdx].replace(/^-\s*native_hint:\s*/, "").trim();
  /** @type {string[]} */
  const items = [];
  for (let i = nhIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s+-\s+\S/.test(line)) {
      items.push(line.replace(/^\s+-\s+/, "").trim());
      continue;
    }
    if (/^-\s+\w/.test(line) || /^#/.test(line)) break;
    if (line.trim() === "") continue;
    break;
  }
  if (!inline && items.length === 0) {
    errors.push("native_hint present but empty (use list items or omit)");
  }
}

const summary = text.match(/^-\s*summary:\s*(.+)$/m);
if (summary && summary[1].trim().length > 240) {
  errors.push("summary too long (>240 chars)");
}

if (errors.length) {
  console.log("FAIL");
  for (const e of errors) console.log(`  ${e}`);
  process.exit(2);
}
console.log("OK");
