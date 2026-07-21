#!/usr/bin/env node
/**
 * 校验 topic 契约（task-topic.md）
 *
 *   node scripts/bh-topic-check.mjs --topic 商品规格查询接口 [--workflow bh-dev-assist] [--expect-active] [--audit]
 *   node scripts/bh-topic-check.mjs --all [--expect-active] [--audit] [--json]
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkTopic,
  listTopicsNewestFirst,
  loadPackOutputs,
} from "../.opencode/lib/bh-topic-contract-lib.js";
import fs from "node:fs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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
const workflow = arg("workflow");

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
        workflow: packId,
        expectActive,
        audit,
      });
      results.push({ topic: ent.name, workflow: packId, ...r, errors: r.errors });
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
    "用法: node scripts/bh-topic-check.mjs --topic <名> [--workflow <pack>] [--expect-active] [--audit] [--json]\n  或: node scripts/bh-topic-check.mjs --all ...",
  );
  process.exit(1);
}

const r = checkTopic(root, {
  topic,
  workflow: workflow || undefined,
  expectActive,
  audit,
});
if (wantJson) {
  console.log(JSON.stringify(r, null, 2));
} else {
  printResult(`${r.workflow || "?"}/${topic}`, r);
}
process.exit(r.ok ? 0 : 2);
