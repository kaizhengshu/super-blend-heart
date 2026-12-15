#!/usr/bin/env node
/**
 * bh-topic-migrate — 存量题目录补契约（冷路径 CLI · 运维一次性）
 *
 * 扫描各 Pack 产物根下已有题目录，缺 `task-topic.md` 的列入 actions。
 * 补写最小契约（pack_id / topic / task_id 等）；不回填 workflow/mode/intensity。
 * 默认 dry-run（只打印将做什么）；加 `--write` 才落盘。
 *
 * 逻辑真源：`.opencode/lib/bh-topic-contract-lib.js` → `migrateLegacyTopics`
 *
 * 注意：这是「旧目录 → 新契约」迁移，不是换宿主平台。
 *
 * Usage:
 *   node tools/topic/bh-topic-migrate.mjs
 *   node tools/topic/bh-topic-migrate.mjs --write
 *
 * 退出码：0（始终；结果看 JSON 的 actions）
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrateLegacyTopics } from "../../.opencode/lib/bh-topic-contract-lib.js";

/** blend-heart 仓根 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const write = process.argv.includes("--write");
const { actions } = migrateLegacyTopics(root, { write });

console.log(
  JSON.stringify(
    {
      ok: true,
      write,
      count: actions.length,
      actions,
      tip: write ? "已写入" : "dry-run；加 --write 落盘",
    },
    null,
    2,
  ),
);
