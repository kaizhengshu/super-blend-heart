#!/usr/bin/env node
/**
 * 存量 topic → task-topic.md（默认 dry-run）
 *
 *   node scripts/bh-topic-migrate.mjs
 *   node scripts/bh-topic-migrate.mjs --write
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrateLegacyTopics } from "../.opencode/lib/bh-topic-contract-lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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
