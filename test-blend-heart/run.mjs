#!/usr/bin/env node
/**
 * test-blend-heart 入口
 *
 *   node run.mjs                      # 默认：底座维护轨里「已可跑」子集（base-smoke）
 *   node run.mjs --track base         # 底座维护（少跑）
 *   node run.mjs --track delivery     # 跨系统交付（常跑；多草稿）
 *   node run.mjs --case sc-map-wire
 *   node run.mjs --track base --include-stub
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TBH_ROOT = process.env.TBH_ROOT || __dirname;
const BH_ROOT = process.env.BH_ROOT || path.resolve(TBH_ROOT, "../blend-heart");

const args = process.argv.slice(2);
const flag = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : null;
};
const has = (n) => args.includes(n);
const track = flag("--track") || flag("--layer"); // --layer 兼容旧用法
const onlyCase = flag("--case") || flag("--scenario");
const includeStub = has("--include-stub");

/** 默认可跑：底座维护中不带 stub 的接线检查（= 原 L0） */
const BASE_SMOKE = ["sc-env-up", "sc-map-wire", "sc-pdp-chain"];

function findCaseFile(id) {
  for (const sub of ["base", "delivery"]) {
    const p = path.join(TBH_ROOT, "cases", sub, `${id}.yaml`);
    if (fs.existsSync(p)) return p;
  }
  const flat = path.join(TBH_ROOT, "cases", `${id}.yaml`);
  return fs.existsSync(flat) ? flat : null;
}

function parseCase(file) {
  const text = fs.readFileSync(file, "utf8");
  const id = (text.match(/^id:\s*(\S+)/m) || [])[1];
  const trackName = (text.match(/^track:\s*(\S+)/m) || [])[1];
  const status = (text.match(/^status:\s*(\S+)/m) || [])[1];
  const afterChecks = text.split(/^checks:\s*$/m)[1] || "";
  const checks = [...afterChecks.matchAll(/^\s+-\s+(\S+)/gm)].map((m) => m[1]);
  return { id, track: trackName, status, checks };
}

function trackCaseIds(name) {
  if (name === "L0" || name === "base-smoke" || !name) return BASE_SMOKE;
  // L1/L2/L3 旧名映射
  const map = { L1: "base", L2: "delivery", L3: "base" };
  const trackFile = map[name] || name;
  if (trackFile === "base-smoke") return BASE_SMOKE;
  const f = path.join(TBH_ROOT, "tracks", `${trackFile}.yaml`);
  if (!fs.existsSync(f)) throw new Error(`找不到轨: tracks/${trackFile}.yaml`);
  const text = fs.readFileSync(f, "utf8");
  const block = text.split(/^cases:\s*$/m)[1] || "";
  return [...block.matchAll(/^\s+-\s+(\S+)/gm)].map((m) => m[1]);
}

const ids = onlyCase ? [onlyCase] : trackCaseIds(track);
const CHECK_DIR = path.join(TBH_ROOT, "checks");
const STUB = path.join(CHECK_DIR, "_stub.mjs");

const report = {
  started_at: new Date().toISOString(),
  bh_root: BH_ROOT,
  tbh_root: TBH_ROOT,
  track: track || (onlyCase ? "case" : "base-smoke"),
  results: [],
};

let failed = 0;
let skipped = 0;

console.log(`test-blend-heart`);
console.log(`  被测底座: ${BH_ROOT}`);
console.log(`  本仓:     ${TBH_ROOT}`);
console.log(`  轨道:     ${report.track}`);
console.log(`  用例:     ${ids.join(", ")}`);

for (const sid of ids) {
  const file = findCaseFile(sid);
  if (!file) {
    console.log(`\n[${sid}] 失败：找不到用例（应在 cases/base 或 cases/delivery）`);
    failed++;
    report.results.push({ id: sid, status: "missing" });
    continue;
  }
  const sc = parseCase(file);
  if (sc.status === "stub" && !includeStub) {
    console.log(`\n[${sid}] 跳过草稿（${sc.track || "?"} · 加 --include-stub 可占位跑）`);
    skipped++;
    report.results.push({ id: sid, status: "skipped_stub", track: sc.track });
    continue;
  }

  console.log(`\n[${sid}] track=${sc.track || "?"}`);
  const failedChecks = [];
  for (const name of sc.checks || []) {
    let script = path.join(CHECK_DIR, `${name}.mjs`);
    if (!fs.existsSync(script)) {
      if (sc.status === "stub") script = STUB;
      else {
        console.log(`  失败  缺少检查: ${name}`);
        failedChecks.push(name);
        continue;
      }
    }
    const r = spawnSync(process.execPath, [script], {
      cwd: TBH_ROOT,
      encoding: "utf8",
      env: { ...process.env, BH_ROOT, TBH_ROOT },
    });
    const out = ((r.stdout || "") + (r.stderr || "")).trim();
    if (r.status === 0) {
      console.log(`  通过  ${name}`);
      if (out) console.log(out.replace(/^/gm, "        "));
    } else {
      console.log(`  失败  ${name}`);
      if (out) console.log(out.replace(/^/gm, "        "));
      failedChecks.push(name);
    }
  }
  if (failedChecks.length) {
    failed++;
    report.results.push({ id: sid, status: "fail", failed_checks: failedChecks });
  } else {
    report.results.push({ id: sid, status: "pass", track: sc.track });
  }
}

report.finished_at = new Date().toISOString();
report.summary = { failed, skipped, total: ids.length };
const reportPath = path.join(TBH_ROOT, "reports/last-run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
console.log(`\n报告: ${reportPath}`);
console.log(failed ? `结果: 失败 ${failed} · 跳过 ${skipped}` : `结果: 全部通过 · 跳过草稿 ${skipped}`);
process.exit(failed ? 1 : 0);
