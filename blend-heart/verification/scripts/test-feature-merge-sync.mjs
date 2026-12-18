import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  applyPlan, reviewPlan,
  createPlan,
  finalizePlan,
  initBaseline,
  rollbackPlan,
  status,
} from "../../skills/global/bh-feature-merge/scripts/sync-merge.mjs";

function reviewedApply(options) {
  const { keep } = reviewPlan(options);
  if (keep.some(rel => !readText(options.plan, "merge-proposal.md").includes(rel))) {
    assert.throws(() => applyPlan(options), /保留公司版本/);
    fs.appendFileSync(path.join(options.plan, "merge-proposal.md"), keep.map(rel => "保留 " + rel).join("\n") + "\n");
  }
  return applyPlan({ ...options, review: reviewPlan(options).digest });
}

function verifiedFinalize(options) {
  const { applyId } = JSON.parse(readText(options.plan, "apply.json"));
  writeFiles(options.plan, { "verification.md": applyId + " fixture passed" });
  return finalizePlan(options);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-sync-merge-test-"));
const sha = (value) => createHash("sha256").update(value).digest("hex");

function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split("/"));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, typeof content === "string" ? content : Buffer.from(content));
  }
}

function readText(root, rel) {
  return fs.readFileSync(path.join(root, ...rel.split("/")), "utf8");
}

function planMap(plan) {
  return new Map(plan.files.map((entry) => [entry.rel, entry]));
}

function writeProposal(planDir) {
  fs.writeFileSync(
    path.join(planDir, "merge-proposal.md"),
    "# 合并提案\n\n- 差异已整理；用户确认后 apply。\n",
  );
}

function buildMainFixture() {
  const root = path.join(tmp, "main");
  const base = path.join(root, "external-old", "blend-heart");
  const incoming = path.join(root, "external-new", "blend-heart");
  const company = path.join(root, "company", "blend-heart");
  const store = path.join(root, "store");

  const sharedBase = [
    "export function companyPart() {",
    '  return "base-company";',
    "}",
    "",
    "export function externalPart() {",
    '  return "base-external";',
    "}",
    "",
  ].join("\n");
  const sharedCompany = sharedBase.replace("base-company", "company-optimized");
  const sharedIncoming = sharedBase.replace("base-external", "external-new");

  const conflictBase = ['export function conflictValue() {', '  return "base";', "}", ""].join("\n");
  const conflictCompany = conflictBase.replace("base", "company");
  const conflictIncoming = conflictBase.replace("base", "external");

  const removedBase = [
    "export function oldApi() {",
    "  return 1;",
    "}",
    "",
    "export function stableApi() {",
    "  return 2;",
    "}",
    "",
  ].join("\n");
  const removedIncoming = ["export function stableApi() {", "  return 2;", "}", ""].join("\n");

  const crlfBase = [
    "export function one() {",
    '  return "base-one";',
    "}",
    "",
    "export function two() {",
    '  return "base-two";',
    "}",
    "",
  ].join("\n");
  const crlfCompany = crlfBase.replace("base-one", "company-one").replace(/\n/g, "\r\n");
  const crlfIncoming = crlfBase.replace("base-two", "external-two");

  const packageBase = '{\n  "name": "bh",\n  "version": "1.0.0"\n}\n';
  const packageIncoming = '{\n  "name": "bh",\n  "version": "1.0.0",\n  "dependencies": {\n    "new-lib": "1.0.0"\n  }\n}\n';

  writeFiles(base, {
    ".opencode/keep.js": "export const keep = true;\n",
    "shared.js": sharedBase,
    "conflict.js": conflictBase,
    "removed-export.js": removedBase,
    'deleted.js': 'export const deletedValue = "base";\n',
    "package.json": packageBase,
    "company-deleted.js": 'export const keepMe = "base";\n',
    "binary-conflict.bin": Buffer.from([0, 1, 2]),
    "crlf.js": crlfBase,
    'optimized.js': 'export const opt = "base";\n',
    "unchanged.js": "export const same = true;\n",
    "AGENTS.md": "base rules\n",
    "node_modules/pkg/index.js": "base dep\n",
  });

  writeFiles(incoming, {
    ".opencode/keep.js": "export const keep = true;\n",
    "shared.js": sharedIncoming,
    "conflict.js": conflictIncoming,
    "removed-export.js": removedIncoming,
    "package.json": packageIncoming,
    "added.js": "export const added = true;\n",
    'both-added.js': 'export const collision = "external";\n',
    "company-deleted.js": 'export const keepMe = "external";\n',
    "binary-conflict.bin": Buffer.from([0, 1, 4]),
    "crlf.js": crlfIncoming,
    'optimized.js': 'export const opt = "base";\n',
    "unchanged.js": "export const same = true;\n",
    "AGENTS.md": "external rules\n",
    "node_modules/pkg/index.js": "external dep\n",
    "node_modules/new-lib/index.js": "export const newLib = true;\n",
  });

  writeFiles(company, {
    ".opencode/keep.js": "export const keep = true;\n",
    "shared.js": sharedCompany,
    "conflict.js": conflictCompany,
    "removed-export.js": removedBase,
    'deleted.js': 'export const deletedValue = "company";\n',
    "package.json": packageBase,
    'both-added.js': 'export const collision = "company";\n',
    "binary-conflict.bin": Buffer.from([0, 1, 3]),
    "crlf.js": crlfCompany,
    'optimized.js': 'export const opt = "company";\n',
    "unchanged.js": "export const same = true;\n",
    'company-only.js': 'export const only = "company";\n',
    "AGENTS.md": "company rules\n",
    "node_modules/pkg/index.js": "company dep\n",
  });

  return {
    root,
    base,
    incoming,
    company,
    store,
    baseWorkspace: path.join(root, "external-old"),
    incomingWorkspace: path.join(root, "external-new"),
    companyWorkspace: path.join(root, "company"),
    sharedCompany,
    sharedIncoming,
    conflictCompany,
    crlfCompany,
    crlfIncoming,
  };
}

function testMissingBaselineAndInit(fixture) {
  assert.throws(
    () =>
      createPlan({
        company: fixture.companyWorkspace,
        incoming: fixture.incomingWorkspace,
        mode: "full",
        store: path.join(tmp, "empty-store"),
      }),
    /没有基线/,
  );

  const first = initBaseline({ incoming: fixture.baseWorkspace, store: fixture.store });
  assert.ok(first.fileCount >= 11);
  assert.throws(() => initBaseline({ incoming: fixture.baseWorkspace, store: fixture.store }), /已有基线/);
  const info = status({ store: fixture.store });
  assert.equal(info.baseline.syncId, first.syncId);
}

function testPlanClassificationAndApply(fixture) {
  const planResult = createPlan({
    company: fixture.companyWorkspace,
    incoming: fixture.incomingWorkspace,
    mode: "full",
    store: fixture.store,
  });
  const { plan, planDir } = planResult;
  const files = planMap(plan);

  assert.equal(plan.mode, "full");
  assert.equal(plan.counts.added, 2);
  assert.equal(plan.counts.modified, 7);
  assert.equal(plan.counts.deleted, 1);
  assert.equal(plan.counts.unchanged, 3);
  assert.equal(plan.counts.staged, 5);
  assert.equal(plan.counts.conflicts, 4);
  assert.equal(plan.counts.deletionsNeedingConfirm, 1);
  assert.equal(plan.counts.removals, 1);
  assert.equal(plan.counts.sensitive, 1);
  assert.equal(plan.counts.semanticReview, 7);
  assert.deepEqual(plan.semanticReview, [
    "binary-conflict.bin",
    "both-added.js",
    "company-deleted.js",
    "conflict.js",
    "crlf.js",
    "deleted.js",
    "shared.js",
  ]);
  assert.equal(files.get("shared.js").companyChanged, true);
  assert.equal(files.get("added.js").companyChanged, false);
  assert.equal(files.get("removed-export.js").companyChanged, false);

  assert.equal(files.get("shared.js").action, "staged");
  assert.equal(files.get("shared.js").merge, "three-way-clean");
  assert.equal(files.get("added.js").action, "staged");
  assert.equal(files.get("both-added.js").action, "conflict");
  assert.equal(files.get("company-deleted.js").action, "conflict");
  assert.equal(files.get("company-deleted.js").conflictKind, "company-deleted");
  assert.equal(files.get("binary-conflict.bin").conflictKind, "binary");
  assert.equal(files.get("conflict.js").conflictKind, "content");
  assert.equal(files.get("deleted.js").action, "delete-pending");
  assert.equal(files.get("optimized.js"), undefined);
  assert.equal(files.get("unchanged.js"), undefined);
  assert.equal(files.get("company-only.js"), undefined);
  assert.equal(files.get("AGENTS.md"), undefined);
  assert.equal(files.has("node_modules/pkg/index.js"), false);

  assert.ok(plan.deletions.some((item) => item.rel === "deleted.js" && item.needsConfirm && item.companyChanged));
  assert.ok(plan.removals.some((item) => item.rel === "removed-export.js" && item.kind === "export" && item.name === "oldApi"));
  assert.ok(!plan.removals.some((item) => item.name === "stableApi"));
  assert.deepEqual(plan.sensitive, ["package.json"]);
  assert.equal(plan.dependencies.length, 1);
  assert.equal(plan.dependencies[0].packageJson, "package.json");
  assert.deepEqual(plan.dependencies[0].added, ["new-lib"]);
  assert.deepEqual(plan.dependencies[0].addedMissingOnCompany, ["new-lib"]);
  assert.deepEqual(plan.dependencies[0].addedPresentInIncoming, ["new-lib"]);
  const reviewDiff = fs.readFileSync(path.join(planDir, "changes.diff"), "utf8");
  assert.match(reviewDiff, /# 新增文件: added\.js, both-added\.js/);
  assert.match(reviewDiff, /# 删除文件: deleted\.js/);
  assert.match(reviewDiff, /--- a\/removed-export\.js/);
  assert.match(reviewDiff, /-export function oldApi\(\)/);
  const companyDiff = fs.readFileSync(path.join(planDir, "company.diff"), "utf8");
  assert.match(companyDiff, /本次改动文件中，公司相对基线也有改动的: .*shared\.js/);
  assert.match(companyDiff, /--- a\/shared\.js/);
  assert.match(companyDiff, /\+  return "company-optimized";/);
  assert.match(companyDiff, /--- a\/conflict\.js/);
  assert.ok(plan.baselineOps.set.includes("added.js"));
  assert.ok(plan.baselineOps.delete.includes("deleted.js"));

  const mergedShared = readText(planDir, "final/shared.js");
  assert.match(mergedShared, /company-optimized/);
  assert.match(mergedShared, /external-new/);
  assert.doesNotMatch(mergedShared, /<<<<<<<|=======|>>>>>>>/);
  const mergedCrlf = fs.readFileSync(path.join(planDir, "final", "crlf.js"), "utf8");
  assert.match(mergedCrlf, /company-one/);
  assert.match(mergedCrlf, /external-two/);
  assert.match(mergedCrlf, /\r\n/);
  assert.match(readText(planDir, "final/removed-export.js"), /stableApi/);
  assert.doesNotMatch(readText(planDir, "final/removed-export.js"), /oldApi/);
  assert.match(readText(planDir, "final/conflict.js"), /<<<<<<< 公司\(ours\)/);
  assert.ok(fs.existsSync(path.join(planDir, "conflicts", "conflict.js.ours")));
  assert.ok(fs.existsSync(path.join(planDir, "conflicts", "binary-conflict.bin.base")));

  // 没有合并提案不能 apply；有提案但用户未确认（--accept-plan）也不能 apply
  assert.throws(() => applyPlan({ plan: planDir, acceptPlan: true }), /merge-proposal\.md/);
  writeProposal(planDir);
  assert.throws(() => applyPlan({ plan: planDir }), /accept-plan/);

  // 用户确认提案后，有冲突仍不能直接 apply
  assert.throws(() => applyPlan({ plan: planDir, acceptPlan: true }), /冲突/);
  assert.throws(
    () =>
      applyPlan({
        plan: planDir,
        acceptPlan: true,
        acceptConflicts: true,
        acceptRemovals: true,
        acceptSensitive: true,
      }),
    /仍有冲突标记未解决/,
  );

  // 模型解决文本冲突：保留双方意图并写入 final/
  fs.writeFileSync(
    path.join(planDir, "final", "conflict.js"),
    ['export function conflictValue() {', '  return "company+external";', "}", ""].join("\n"),
  );
  assert.throws(
    () => applyPlan({ plan: planDir, acceptPlan: true, acceptConflicts: true, acceptSensitive: true }),
    /需要人工确认/,
  );
  assert.throws(
    () => applyPlan({ plan: planDir, acceptPlan: true, acceptConflicts: true, acceptRemovals: true }),
    /敏感文件需要人工确认/,
  );

  const apply = reviewedApply({
    plan: planDir,
    acceptPlan: true,
    acceptConflicts: true,
    acceptRemovals: true,
    acceptSensitive: true,
  });
  assert.ok(apply.actions.some((item) => item.rel === "added.js" && item.type === "create"));
  assert.ok(apply.actions.some((item) => item.rel === "shared.js" && item.type === "overwrite"));

  assert.match(readText(fixture.company, "shared.js"), /company-optimized/);
  assert.match(readText(fixture.company, "shared.js"), /external-new/);
  assert.match(readText(fixture.company, "conflict.js"), /company\+external/);
  assert.match(readText(fixture.company, "added.js"), /added = true/);
  assert.doesNotMatch(readText(fixture.company, "removed-export.js"), /oldApi/);
  assert.match(readText(fixture.company, "package.json"), /new-lib/);
  assert.match(readText(fixture.company, "crlf.js"), /company-one/);
  assert.match(readText(fixture.company, "crlf.js"), /external-two/);
  assert.match(fs.readFileSync(path.join(fixture.company, "crlf.js"), "utf8"), /\r\n/);
  assert.equal(readText(fixture.company, "deleted.js"), 'export const deletedValue = "company";\n');
  assert.equal(readText(fixture.company, "both-added.js"), 'export const collision = "company";\n');
  assert.equal(fs.existsSync(path.join(fixture.company, "company-deleted.js")), false);
  assert.deepEqual(fs.readFileSync(path.join(fixture.company, "binary-conflict.bin")), Buffer.from([0, 1, 3]));
  assert.equal(readText(fixture.company, "AGENTS.md"), "company rules\n");
  assert.equal(readText(fixture.company, "node_modules/pkg/index.js"), "company dep\n");
  assert.equal(readText(fixture.company, "company-only.js"), 'export const only = "company";\n');
  assert.equal(readText(fixture.company, "optimized.js"), 'export const opt = "company";\n');
  assert.ok(fs.existsSync(path.join(apply.backupDir, "files", "shared.js")));
  assert.ok(fs.existsSync(path.join(apply.backupDir, "files", "deleted.js")) === false);

  const applyRecord = JSON.parse(fs.readFileSync(path.join(planDir, "apply.json"), "utf8"));
  assert.equal(applyRecord.state, "applied");
  assert.equal(applyRecord.flags.acceptPlan, true);
  assert.equal(applyRecord.proposal.file, "merge-proposal.md");

  // 回滚必须完整恢复公司文件，包括新增文件
  rollbackPlan({ plan: planDir });
  assert.equal(readText(fixture.company, "shared.js"), fixture.sharedCompany);
  assert.equal(readText(fixture.company, "conflict.js"), fixture.conflictCompany);
  assert.equal(fs.existsSync(path.join(fixture.company, "added.js")), false);
  assert.equal(readText(fixture.company, "package.json"), '{\n  "name": "bh",\n  "version": "1.0.0"\n}\n');
  assert.match(readText(fixture.company, "removed-export.js"), /oldApi/);
  assert.equal(readText(fixture.company, "crlf.js"), fixture.crlfCompany);
  assert.equal(readText(fixture.company, "deleted.js"), 'export const deletedValue = "company";\n');
  assert.equal(JSON.parse(fs.readFileSync(path.join(planDir, "apply.json"), "utf8")).state, "rolled-back");

  // 第二次 apply：确认删除 deleted.js
  const deletionsFile = path.join(fixture.root, "approved-deletions.json");
  fs.writeFileSync(deletionsFile, JSON.stringify(["deleted.js"]));
  const { backupDir: secondBackupDir } = reviewedApply({
    plan: planDir,
    deletionsFile,
    acceptPlan: true,
    acceptConflicts: true,
    acceptRemovals: true,
    acceptSensitive: true,
  });
  assert.equal(fs.existsSync(path.join(fixture.company, "deleted.js")), false);
  assert.notEqual(secondBackupDir, apply.backupDir);
  assert.ok(fs.existsSync(path.join(secondBackupDir, "files", "deleted.js")));

  assert.throws(() => finalizePlan({ plan: planDir }), /--verified/);
  const finalized = verifiedFinalize({ plan: planDir, verified: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(fixture.store, "baseline.json"), "utf8"));
  assert.equal(manifest.syncId, finalized.syncId);
  assert.equal(manifest.fileCount, Object.keys(manifest.files).length);
  assert.equal(manifest.files["shared.js"].sha256, sha(Buffer.from(fixture.sharedIncoming, "utf8")));
  assert.equal(readText(fixture.store, "baseline/shared.js"), fixture.sharedIncoming);
  assert.ok(manifest.files["added.js"]);
  assert.ok(manifest.files["added.js"].sha256);
  assert.ok(manifest.files["both-added.js"]);
  assert.equal(manifest.files["company-only.js"], undefined);
  assert.equal(manifest.files["AGENTS.md"], undefined);
  assert.equal(manifest.files["node_modules/pkg/index.js"], undefined);
  assert.equal(manifest.files["deleted.js"], undefined);
  assert.ok(!fs.existsSync(path.join(fixture.store, "baseline", "deleted.js")));
  assert.match(readText(fixture.company, "shared.js"), /company-optimized/);
  assert.match(readText(fixture.company, "shared.js"), /external-new/);
  assert.throws(() => finalizePlan({ plan: planDir, verified: true }), /已经 finalize/);
  assert.throws(() => rollbackPlan({ plan: planDir }), /已经 finalize/);
}

function testPartialAndBaselineScope() {
  const root = path.join(tmp, "partial");
  const baseRoot = path.join(root, "external-old", "blend-heart");
  const companyRoot = path.join(root, "company", "blend-heart");
  const store = path.join(root, "store");
  const baseFiles = {
    ".opencode/keep.js": "export const keep = true;\n",
    "lib/a.js": "export const a = 1;\n",
    "lib/b.js": "export const b = 1;\n",
    "lib/c.js": "export const c = 1;\n",
  };
  writeFiles(baseRoot, baseFiles);
  writeFiles(companyRoot, baseFiles);
  initBaseline({ incoming: baseRoot, store });

  const incoming1 = path.join(root, "incoming1");
  writeFiles(incoming1, { "blend-heart/lib/a.js": "export const a = 2;\n" });
  const plan1 = createPlan({ company: companyRoot, incoming: incoming1, mode: "partial", store });
  assert.equal(plan1.plan.counts.modified, 1);
  assert.equal(plan1.plan.counts.deleted, 0);
  assert.deepEqual(plan1.plan.files.map((entry) => entry.rel), ["lib/a.js"]);
  assert.deepEqual(plan1.plan.baselineOps.set, ["lib/a.js"]);
  assert.deepEqual(plan1.plan.baselineOps.delete, []);
  writeProposal(plan1.planDir);
  reviewedApply({ plan: plan1.planDir, acceptPlan: true });
  verifiedFinalize({ plan: plan1.planDir, verified: true });
  assert.equal(readText(companyRoot, "lib/a.js"), "export const a = 2;\n");
  let manifest = JSON.parse(fs.readFileSync(path.join(store, "baseline.json"), "utf8"));
  assert.equal(manifest.files["lib/a.js"].sha256, sha(Buffer.from("export const a = 2;\n")));
  assert.ok(manifest.files["lib/b.js"]);
  assert.ok(manifest.files["lib/c.js"]);
  assert.equal(manifest.fileCount, 4);

  const incoming2 = path.join(root, "incoming2");
  writeFiles(incoming2, { "lib/a.js": "export const a = 2;\n" });
  const deletedList = path.join(root, "deleted-b.txt");
  fs.writeFileSync(deletedList, "lib/b.js\n");
  const plan2 = createPlan({
    company: companyRoot,
    incoming: incoming2,
    mode: "partial",
    store,
    deletedList,
  });
  const files2 = planMap(plan2.plan);
  assert.equal(files2.get("lib/b.js").action, "delete-pending");
  assert.equal(files2.has("lib/a.js"), false);
  assert.deepEqual(plan2.plan.baselineOps.set, ["lib/a.js"]);
  assert.deepEqual(plan2.plan.baselineOps.delete, ["lib/b.js"]);
  writeProposal(plan2.planDir);
  reviewedApply({ plan: plan2.planDir, acceptPlan: true });
  assert.ok(fs.existsSync(path.join(companyRoot, "lib/b.js")));
  verifiedFinalize({ plan: plan2.planDir, verified: true });
  manifest = JSON.parse(fs.readFileSync(path.join(store, "baseline.json"), "utf8"));
  assert.equal(manifest.files["lib/b.js"], undefined);
  assert.ok(fs.existsSync(path.join(companyRoot, "lib/b.js")));
  assert.ok(!fs.existsSync(path.join(store, "baseline", "lib", "b.js")));
}

function testIncludeScope() {
  const root = path.join(tmp, "scope");
  const baseRoot = path.join(root, "external-old", "blend-heart");
  const incomingRoot = path.join(root, "external-new", "blend-heart");
  const companyRoot = path.join(root, "company", "blend-heart");
  const store = path.join(root, "store");
  const baseFiles = {
    ".opencode/keep.js": "export const keep = true;\n",
    "lib/a.js": "export const a = 1;\n",
    "lib/b.js": "export const b = 1;\n",
    "lib/c.js": "export const c = 1;\n",
  };
  writeFiles(baseRoot, baseFiles);
  writeFiles(companyRoot, baseFiles);
  writeFiles(incomingRoot, {
    ".opencode/keep.js": "export const keep = true;\n",
    "lib/a.js": "export const a = 2;\n",
    "lib/b.js": "export const b = 2;\n",
  });
  initBaseline({ incoming: baseRoot, store });
  const plan = createPlan({
    company: companyRoot,
    incoming: incomingRoot,
    mode: "full",
    store,
    include: ["lib/a.js"],
  }).plan;
  assert.deepEqual(plan.files.map((entry) => entry.rel), ["lib/a.js"]);
  assert.deepEqual(plan.baselineOps.set, ["lib/a.js"]);
  assert.deepEqual(plan.baselineOps.delete, []);
  assert.equal(plan.counts.deleted, 0);
}

function testPortMode() {
  const root = path.join(tmp, "port");
  const baseRoot = path.join(root, "feature-base", "blend-heart");
  const headRoot = path.join(root, "feature-head", "blend-heart");
  const companyRoot = path.join(root, "company", "blend-heart");
  const store = path.join(root, "store");
  const baseFiles = {
    ".opencode/keep.js": "export const keep = true;\n",
    "lib/a.js": "export const a = 1;\n",
    "lib/b.js": "export const b = 1;\n",
  };
  writeFiles(baseRoot, baseFiles);
  writeFiles(companyRoot, baseFiles);
  writeFiles(headRoot, {
    ".opencode/keep.js": "export const keep = true;\n",
    "lib/a.js": "export const a = 2;\n",
    "lib/b.js": "export const b = 2;\n",
  });
  initBaseline({ incoming: baseRoot, store });
  const beforeSyncId = JSON.parse(fs.readFileSync(path.join(store, "baseline.json"), "utf8")).syncId;
  const result = createPlan({
    company: companyRoot,
    incoming: headRoot,
    mode: "full",
    store,
    base: baseRoot,
    port: true,
    include: ["lib/a.js"],
  });
  assert.equal(result.plan.port, true);
  assert.equal(result.plan.base.kind, "path");
  assert.deepEqual(result.plan.files.map((entry) => entry.rel), ["lib/a.js"]);
  writeProposal(result.planDir);
  reviewedApply({ plan: result.planDir, acceptPlan: true });
  assert.equal(readText(companyRoot, "lib/a.js"), "export const a = 2;\n");
  assert.equal(readText(companyRoot, "lib/b.js"), "export const b = 1;\n");
  assert.throws(() => finalizePlan({ plan: result.planDir, verified: true }), /--port|功能移植/);
  const afterSyncId = JSON.parse(fs.readFileSync(path.join(store, "baseline.json"), "utf8")).syncId;
  assert.equal(afterSyncId, beforeSyncId);
}

function testBaseOverride() {
  const fixture = buildMainFixture();
  const store = path.join(tmp, "base-override-store");
  const result = createPlan({
    company: fixture.companyWorkspace,
    incoming: fixture.incomingWorkspace,
    mode: "full",
    store,
    base: fixture.baseWorkspace,
  });
  assert.equal(result.plan.base.kind, "path");
  assert.equal(result.plan.counts.modified, 7);
  assert.equal(result.plan.counts.conflicts, 4);
}

function testSafety() {
  const root = path.join(tmp, "safety");
  const [base, company, incoming, store] = ["base", "company", "incoming", "store"].map(x => path.join(root, x));
  const old = { "registry/packs.yaml": "packs: []", "a.js": "export const a=1;\n" };
  writeFiles(base, old);
  writeFiles(company, { ...old, "a.js": old["a.js"] + "export const custom=2;\n" });
  writeFiles(incoming, { "a.js": "export const a=3;\n", "b.js": "new" });
  initBaseline({ incoming: base, store });
  const make = () => createPlan({ company, incoming, store, mode: "partial" }).planDir;
  const plan = make(), stale = make();
  writeProposal(plan);
  writeFiles(plan, { "final/a.js": "export const a=3;\n" });
  const options = { plan, acceptPlan: true, acceptConflicts: true };
  const review = reviewPlan(options);
  assert.ok(review.companyRemovals.some(x => x.name === "custom"));
  assert.throws(() => applyPlan({ ...options, review: review.digest }), /需要人工确认/);
  writeFiles(plan, { "final/a.js": "export const a=3;\nexport const custom=2;\n" });
  assert.throws(() => applyPlan({ ...options, review: review.digest }), /摘要/);
  writeFiles(store, { "merge.lock": "fixture" });
  assert.throws(() => reviewedApply(options), /已锁定/);
  fs.unlinkSync(path.join(store, "merge.lock"));
  reviewedApply(options);
  assert.throws(() => finalizePlan({ plan, verified: true }), /verification.md/);
  writeFiles(company, { "b.js": "colleague" });
  assert.throws(() => rollbackPlan({ plan }), /已变化/);
  assert.match(readText(company, "a.js"), /a=3/);
  assert.throws(() => verifiedFinalize({ plan, verified: true }), /已变化/);
  writeFiles(company, { "b.js": "new" });
  verifiedFinalize({ plan, verified: true });
  assert.throws(() => reviewPlan({ plan: stale }), /基线已变化/);
  console.log("通过：公司接口保护、摘要绑定、验证记录、热修保护、过期计划");
}

try {
  testSafety();
  const fixture = buildMainFixture();
  testMissingBaselineAndInit(fixture);
  testPlanClassificationAndApply(fixture);
  testPartialAndBaselineScope();
  testIncludeScope();
  testPortMode();
  testBaseOverride();
  console.log("全部通过（功能合并引擎：基线/全量/增量/冲突/删除/回滚/敏感/移除/验证门禁）");
} finally {
  if (path.dirname(path.resolve(tmp)) === path.resolve(os.tmpdir()) && path.basename(tmp).startsWith("bh-sync-merge-test-")) {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
