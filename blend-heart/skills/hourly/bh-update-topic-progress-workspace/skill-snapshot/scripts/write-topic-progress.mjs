#!/usr/bin/env node
/**
 * 按模板整文件写入 topic-progress.md（省模型拼格式的 token）。
 *
 * Usage:
 *   node scripts/write-topic-progress.mjs --dir <题目录> \
 *     --summary "…" --next "…" [--needs-human false] \
 *     [--native-hint path]...   # 可重复，写入列表
 *
 * 退出码：0 成功 · 1 参数错 · 2 题目录无 task-topic.md
 */
import fs from "node:fs";
import path from "node:path";

function arg(name, def = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  return process.argv[i + 1] ?? def;
}

/** 收集全部 --native-hint 值（可重复） */
function argAll(name) {
  /** @type {string[]} */
  const out = [];
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] === `--${name}`) {
      const v = process.argv[i + 1];
      if (v != null && !v.startsWith("--")) out.push(String(v).trim());
    }
  }
  return out.filter(Boolean);
}

function flagTrue(name) {
  const v = arg(name);
  if (v == null) return false;
  return /^(1|true|yes)$/i.test(String(v));
}

const dir = arg("dir");
const summary = arg("summary");
const next = arg("next");
const nativeHints = argAll("native-hint");
const needsHuman = flagTrue("needs-human");

if (!dir || !summary || !next) {
  console.error("need --dir --summary --next");
  process.exit(1);
}

const topicDir = path.resolve(dir);
const contract = path.join(topicDir, "task-topic.md");
if (!fs.existsSync(contract)) {
  console.error(`no task-topic.md under ${topicDir}`);
  process.exit(2);
}

const now = new Date();
const pad = (n) => String(n).padStart(2, "0");
const updated = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

const lines = [
  "# topic-progress（底座桥接 · 非 Pack 真源）",
  "",
  `- updated: ${updated}`,
  `- summary: ${summary.trim()}`,
  `- next: ${next.trim()}`,
  `- needs_human: ${needsHuman ? "true" : "false"}`,
];
if (nativeHints.length > 0) {
  lines.push("- native_hint:");
  for (const h of nativeHints) lines.push(`  - ${h}`);
}
lines.push("");

const out = path.join(topicDir, "topic-progress.md");
fs.writeFileSync(out, lines.join("\n"), "utf8");
console.log(out);
