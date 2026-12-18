import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pack } from "../../skills/global/bh-feature-merge/scripts/pack.mjs";
import { initBaseline, planPackage, reviewPlan, applyPlan, finalizePlan } from "../../skills/global/bh-feature-merge/scripts/sync-merge.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh pack "));
const source = path.join(root, "blend-heart"), company = path.join(root, "company");
const store = path.join(root, "store"), brief = path.join(root, "brief.json");
function write(rel, text) {
  const file = path.join(source, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
function unzip(result) {
  const dir = result.zip + "-read";
  execFileSync(process.platform === "win32" ? "py" : "python3", ["-m", "zipfile", "-e", result.zip, dir]);
  return dir;
}
try {
  write("registry/packs.yaml", "packs: []");
  write("a.js", "export const old=1;\n");
  write("gone.js", "old");
  write("package.json", '{"dependencies":{"demo":"1"}}');
  for (const rel of ["config/project_map.md", "control/batch/jobs.yaml", ".env", "foo/key.pem", "node_modules/x/a.js", "vendor/file", "AGENTS.md"]) write(rel, "private");
  execFileSync("git", ["init", "-q"], { cwd: source });
  fs.writeFileSync(brief, JSON.stringify({ purpose: "验收", steps: "先适配接口", preserve: "保留定制", tests: "测试旧调用", results: "夹具" }));
  const params = { source, brief, mode: "full", name: "start" };
  const start = pack(params), first = unzip(start);
  assert.equal(start.counts.groupB, 4);
  assert.throws(() => planPackage(first, company, store), /起点/);
  fs.cpSync(path.join(first, "blend-heart"), company, { recursive: true });
  initBaseline({ incoming: first, store });
  write("a.js", "export const latest=2;\n");
  write("功能/新.js", "export const ok=true;");
  write("package.json", '{"dependencies":{"demo":"2"}}');
  fs.unlinkSync(path.join(source, "gone.js"));
  const options = { ...params, mode: "partial", name: "batch-2", include: ["a.js", "功能", "package.json"] };
  assert.throws(() => pack(options), /必须指定/);
  const second = pack({ ...options, base: start.snapshot });
  const dir = unzip(second);
  const guide = fs.readFileSync(path.join(dir, "合并说明.md"), "utf8");
  for (const token of ["功能/新.js", "demo 1 → 2", "移除 export old", "patches/", "保留定制"]) assert.ok(guide.includes(token), token);
  assert.equal(fs.existsSync(path.join(dir, "blend-heart/gone.js")), false);
  assert.equal(fs.existsSync(path.join(second.snapshot, "gone.js")), true);
  const { planDir: plan, plan: data } = planPackage(dir, company, store);
  assert.equal(data.files.length, 3);
  assert.deepEqual(data.deletions, []);
  const third = pack({ ...params, name: "batch-3", mode: "partial", base: second.snapshot });
  const last = unzip(third);
  assert.throws(() => planPackage(last, company, store), /前置快照/);
  fs.writeFileSync(path.join(plan, "merge-proposal.md"), "fixture");
  const review = reviewPlan({ plan });
  const result = applyPlan({ plan, acceptSensitive: true, acceptPlan: true, acceptRemovals: true, review: review.digest });
  fs.writeFileSync(path.join(plan, "verification.md"), result.applyId + " fixture");
  finalizePlan({ plan, verified: true });
  assert.deepEqual(planPackage(last, company, store).plan.deletions.map(d => d.rel), ["gone.js"]);
  const full = unzip(pack({ ...params, name: "full-again", base: second.snapshot }));
  assert.deepEqual(planPackage(full, company, store).plan.deletions.map(d => d.rel), ["gone.js"]);
  fs.appendFileSync(path.join(full, "合并说明.md"), "changed");
  assert.throws(() => planPackage(full, company, store), /sha256/);
  fs.appendFileSync(path.join(start.snapshot, "a.js"), "drift");
  assert.throws(() => pack({ ...options, base: start.snapshot }), /内容已变化/);
  console.log("通过：全量起点、增量、中文 ZIP、依赖变更、暂缓、跳批阻断、纯删除、全量再合入、说明书校验");
} finally {
  if (path.dirname(root) === path.resolve(os.tmpdir()) && path.basename(root).startsWith("bh pack ")) fs.rmSync(root, { recursive: true, force: true });
}

