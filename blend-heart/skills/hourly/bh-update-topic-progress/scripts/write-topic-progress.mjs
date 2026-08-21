#!/usr/bin/env node
/**
 * 按模板整文件写入 topic-progress.md（省模型拼格式的 token）。
 *
 * Usage:
 *   node scripts/write-topic-progress.mjs --dir <题目录> \
 *     --summary "…" --next "…" \
 *     [--native-hint path]...   # 可重复；与已有 hint 合并
 *
 * 退出码：0 成功 · 1 参数错 · 2 题目录无 task-topic.md
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeTopicProgress } from "../../../../.opencode/lib/bh-topic-progress-lib.js";

function arg(name, def = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  return process.argv[i + 1] ?? def;
}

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

const dir = arg("dir");
const summary = arg("summary");
const next = arg("next");
const nativeHints = argAll("native-hint");

if (!dir || !summary || !next) {
  console.error("need --dir --summary --next");
  process.exit(1);
}

const topicDir = path.resolve(dir);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const blendRoot = path.resolve(__dirname, "../../../..");

try {
  const out = writeTopicProgress(topicDir, {
    summary,
    next,
    native_hint: nativeHints,
    mergeHints: true,
    blendHeartRoot: blendRoot,
  });
  console.log(out);
} catch (e) {
  console.error(String(e?.message || e));
  process.exit(2);
}
