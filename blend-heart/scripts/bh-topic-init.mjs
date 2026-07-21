#!/usr/bin/env node
/**
 * 开题登记：创建 design-docs/<pack>/<topic>/task-topic.md
 *
 * Usage:
 *   node scripts/bh-topic-init.mjs --workflow bh-dev-assist --topic 商品规格查询接口 --system-ids mall-meta
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initTopic } from "../.opencode/lib/bh-topic-contract-lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function arg(name, def = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  return process.argv[i + 1] ?? def;
}
function flag(name) {
  return process.argv.includes(`--${name}`);
}

const workflow = arg("workflow");
const topic = arg("topic");
if (!workflow || !topic) {
  console.error(
    "用法: node scripts/bh-topic-init.mjs --workflow <pack> --topic <名> [--system-ids a,b] [--mode new] [--intensity full] [--sensitivity normal] [--summary ...] [--force]",
  );
  process.exit(1);
}

const sysRaw = arg("system-ids", "");
const system_ids = sysRaw
  ? sysRaw.split(",").map((s) => s.trim()).filter(Boolean)
  : [];

try {
  const out = initTopic(root, {
    workflow,
    topic,
    system_ids,
    mode: arg("mode", "new"),
    intensity: arg("intensity", "full"),
    sensitivity: arg("sensitivity", "normal"),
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
        workflow: out.meta.workflow,
        topic: out.meta.topic,
        seeded: out.seeded || [],
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error(String(e?.message || e));
  process.exit(1);
}
