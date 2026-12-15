#!/usr/bin/env node
/**
 * bh-topic-init — 开题登记（冷路径 CLI）
 *
 * 在 Pack 产物根下创建题目录与契约文件：
 *   ../design-docs/<pack>/<topic>/task-topic.md
 * （可选：按 Pack artifact-seed.yaml seed 初始产物骨架，见 lib 返回的 seeded）
 *
 * 逻辑真源：`.opencode/lib/bh-topic-contract-lib.js` → `initTopic`
 * 本文件只解析 argv、调 lib、打印 JSON / exit code。
 *
 * Usage:
 *   node tools/topic/bh-topic-init.mjs --pack bh-dev-assist --topic merchant-crud --system-ids mall-admin,mallgoods
 *   node tools/topic/bh-topic-init.mjs --pack bh-dev-assist --topic merchant-crud --force
 *
 * 退出码：0 成功 · 1 参数错或 lib 抛错
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initTopic } from "../../.opencode/lib/bh-topic-contract-lib.js";

/** blend-heart 仓根（tools/topic → ../..） */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** 读 `--name value`；缺省返回 def */
function arg(name, def = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  return process.argv[i + 1] ?? def;
}

/** 读布尔开关 `--name` */
function flag(name) {
  return process.argv.includes(`--${name}`);
}

const pack_id = arg("pack");
const topic = arg("topic");
if (!pack_id || !topic) {
  console.error(
    "用法: node tools/topic/bh-topic-init.mjs --pack <pack_id> --topic <名> [--system-ids a,b] [--summary ...] [--force]",
  );
  process.exit(1);
}

const sysRaw = arg("system-ids", "");
const system_ids = sysRaw
  ? sysRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : [];

try {
  const out = initTopic(root, {
    pack_id,
    topic,
    system_ids,
    summary: arg("summary", ""),
    force: flag("force"),
  });
  console.log(
    JSON.stringify(
      {
        ok: true,
        rel: out.rel,
        contract: path.relative(root, out.contractPath).replace(/\\/g, "/"),
        task_id: out.meta.task_id,
        pack_id: out.meta.pack_id,
        topic: out.meta.topic,
        seeded: out.seeded || [],
        warnings: out.warnings || [],
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error(String(e?.message || e));
  process.exit(1);
}
