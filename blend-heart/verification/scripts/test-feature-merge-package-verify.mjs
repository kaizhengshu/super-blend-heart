import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyPackage } from "../../skills/global/bh-feature-merge/scripts/verify-package.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-feature-merge-package-"));
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function writeFixturePackage(dir) {
  const files = [
    { rel: "blend-heart/.opencode/lib/a-lib.js", status: "新增", group: "A", content: Buffer.from("export const a = 1;\n") },
    { rel: "blend-heart/bh-web/src/views/Page.vue", status: "修改", group: "B", content: Buffer.from("<template><div /></template>\n") },
    { rel: "design-blend-heart/specs/2026-01-01-feature.md", status: "新增", group: "A", content: Buffer.from("# feature\n") },
    { rel: "patches/本次改动-相对HEAD.diff", status: "辅助", group: "-", content: Buffer.from("diff --git a/x b/x\n") },
  ];
  const entries = files.map((file) => {
    const abs = path.join(dir, ...file.rel.split("/"));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, file.content);
    return {
      rel: file.rel,
      status: file.status,
      group: file.group,
      note: "fixture",
      bytes: file.content.length,
      sha256: sha256(file.content),
    };
  });
  const manifest = {
    package: "fixture-20260101",
    target: "blend-heart/",
    generatedAt: "2026-01-01 00:00:00 (UTC+8)",
    counts: {
      groupA: entries.filter((entry) => entry.group === "A").length,
      groupB: entries.filter((entry) => entry.group === "B").length,
      total: entries.length,
    },
    files: entries,
  };
  fs.writeFileSync(path.join(dir, "MANIFEST.json"), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(dir, "合并说明.md"), "# fixture\n");
  return manifest;
}

function freshPackage(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  const manifest = writeFixturePackage(dir);
  return { dir, manifest };
}

try {
  const ok = freshPackage("ok");
  const okResult = verifyPackage(ok.dir);
  assert.equal(okResult.ok, true, JSON.stringify(okResult.errors));
  assert.deepEqual(okResult.counts, { groupA: 2, groupB: 1, total: 4 });

  const tampered = freshPackage("tampered");
  fs.appendFileSync(path.join(tampered.dir, "blend-heart", ".opencode", "lib", "a-lib.js"), "// changed\n");
  const tamperedResult = verifyPackage(tampered.dir);
  assert.equal(tamperedResult.ok, false);
  assert.ok(tamperedResult.errors.some((error) => error.includes("sha256 不符")));
  assert.ok(tamperedResult.errors.some((error) => error.includes("bytes 不符")));

  const unlisted = freshPackage("unlisted");
  fs.writeFileSync(path.join(unlisted.dir, "stray.txt"), "extra\n");
  const unlistedResult = verifyPackage(unlisted.dir);
  assert.equal(unlistedResult.ok, false);
  assert.ok(unlistedResult.errors.some((error) => error.includes("未登记文件: stray.txt")));

  const badCounts = freshPackage("bad-counts");
  badCounts.manifest.counts.groupA = 9;
  fs.writeFileSync(path.join(badCounts.dir, "MANIFEST.json"), JSON.stringify(badCounts.manifest, null, 2));
  const badCountsResult = verifyPackage(badCounts.dir);
  assert.equal(badCountsResult.ok, false);
  assert.ok(badCountsResult.errors.some((error) => error.includes("counts.groupA 不符")));

  const missing = freshPackage("missing");
  fs.rmSync(path.join(missing.dir, "patches", "本次改动-相对HEAD.diff"));
  const missingResult = verifyPackage(missing.dir);
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some((error) => error.includes("文件不存在")));

  console.log("全部通过（5 个用例）");
} finally {
  if (path.dirname(path.resolve(tmp)) === path.resolve(os.tmpdir())) {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
