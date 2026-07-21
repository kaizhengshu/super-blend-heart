#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const tbh = process.env.TBH_ROOT;
const bh = process.env.BH_ROOT;
if (!tbh || !bh) {
  console.error("TBH_ROOT and BH_ROOT required");
  process.exit(1);
}

function collectMd(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) collectMd(p, acc);
    else if (/impact/i.test(name) && name.endsWith(".md")) acc.push(p);
  }
  return acc;
}

const candidates = [];
if (process.env.CROSS_IMPACT_FILE) candidates.push(process.env.CROSS_IMPACT_FILE);
candidates.push(path.join(tbh, "fixtures/case-outputs/sc-cross-impact-pdp/impact.md"));
const fromDocs = collectMd(path.join(bh, "../design-docs/dev-orch"));
fromDocs.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
candidates.push(...fromDocs);

const file = candidates.find((p) => fs.existsSync(p));
if (!file) {
  console.error("未找到影响分析产物。请写 fixtures/case-outputs/sc-cross-impact-pdp/impact.md");
  process.exit(1);
}

const text = fs.readFileSync(file, "utf8");
const need = ["mall-inventory", "mall-detail-query", "e-pdp-query-inv"];
const missing = need.filter((x) => !text.includes(x));
if (missing.length) {
  console.error(`产物缺少: ${missing.join(", ")} · file=${file}`);
  process.exit(1);
}

console.log(`跨仓影响产物通过: ${file}`);
