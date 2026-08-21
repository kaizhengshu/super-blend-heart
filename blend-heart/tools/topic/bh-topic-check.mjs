#!/usr/bin/env node
/**
 * bh-topic-check — 校验 topic 契约（冷路径 CLI）
 *
 * 检查 `task-topic.md` 是否合法（字段、路径、可选 active / audit）。
 * 不改盘；只报告。
 *
 * 逻辑真源：`.opencode/lib/bh-topic-contract-lib.js`
 *   → `checkTopic` · `listTopicsNewestFirst`（未直接用）· `loadPackOutputs`
 *
 * Usage:
 *   node tools/topic/bh-topic-check.mjs --topic merchant-crud [--pack bh-dev-assist]
 *   node tools/topic/bh-topic-check.mjs --topic merchant-crud --expect-active --audit --json
 *   node tools/topic/bh-topic-check.mjs --all [--expect-active] [--audit] [--json]
 *
 * 退出码：0 通过 · 1 参数错 · 2 契约未过
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import {
  checkTopic,
  loadPackOutputs,
} from "../../.opencode/lib/bh-topic-contract-lib.js";

/** blend-heart 仓根 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function arg(name, def = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  return process.argv[i + 1] ?? def;
}

function flag(name) {
  return process.argv.includes(`--${name}`);
}

const wantJson = flag("json");
const expectActive = flag("expect-active");
const audit = flag("audit");
const all = flag("all");
const topic = arg("topic");
const pack_id = arg("pack");

/** 人读一行结果；`--json` 时静默（由调用方统一打 JSON） */
function printResult(label, r) {
  if (wantJson) return;
  if (r.ok) {
    console.log(`OK  ${label}`);
    return;
  }
  console.log(`FAIL ${label}`);
  for (const e of r.errors) console.log(`  [${e.code}] ${e.message}`);
}

if (all) {
  const outputs = loadPackOutputs(root);
  let failed = 0;
  /** @type {any[]} */
  const results = [];
  for (const [packId, info] of Object.entries(outputs)) {
    if (packId === "chat") continue;
    if (!fs.existsSync(info.outputAbs)) continue;
    for (const ent of fs.readdirSync(info.outputAbs, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      if (["planning-artifacts", "implementation-artifacts", "specs", "plans"].includes(ent.name)) {
        continue;
      }
      const r = checkTopic(root, {
        topic: ent.name,
        pack_id: packId,
        expectActive,
        audit,
      });
      results.push({ topic: ent.name, pack_id: packId, ...r, errors: r.errors });
      printResult(`${packId}/${ent.name}`, r);
      if (!r.ok) failed++;
    }
  }
  if (wantJson) {
    console.log(JSON.stringify({ ok: failed === 0, failed, results }, null, 2));
  } else {
    console.log(failed ? `\n失败 ${failed} 个 topic` : "\n全部通过");
  }
  process.exit(failed ? 2 : 0);
}

if (!topic) {
  console.error(
    "用法: node tools/topic/bh-topic-check.mjs --topic <名> [--pack <pack_id>] [--expect-active] [--audit] [--json]\n  或: node tools/topic/bh-topic-check.mjs --all ...",
  );
  process.exit(1);
}

const r = checkTopic(root, {
  topic,
  pack_id: pack_id || undefined,
  expectActive,
  audit,
});
if (wantJson) {
  console.log(JSON.stringify(r, null, 2));
} else {
  printResult(`${r.pack_id || "?"}/${topic}`, r);
}
process.exit(r.ok ? 0 : 2);
