/** Re-check live evidence against current files, not just recorded success booleans. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { resolveTopicOutputContext } from "../../.opencode/lib/bh-topic-output-lib.js";
for (const argument of process.argv.slice(2)) {
  const work = path.resolve(argument);
  assert.ok(path.basename(work).startsWith("bh-output-live-"));
  const evidence = JSON.parse(fs.readFileSync(path.join(work, "evidence.json"), "utf8"));
  const root = path.join(work, "blend-heart");
  const config = JSON.parse(fs.readFileSync(path.join(root, "opencode.json"), "utf8"));
  assert.ok(config.plugin.some(p => p.endsWith("/bh-pack-skills.js")), "Must use production plugin directly");
  for (const c of evidence.cases) {
    let topicDir = path.dirname(c.target);
    while (!fs.existsSync(path.join(topicDir, "task-topic.md"))) {
      assert.notEqual(topicDir, path.dirname(topicDir), "Missing topic contract");
      topicDir = path.dirname(topicDir);
    }
    const context = resolveTopicOutputContext(root, { topicDir, packId: c.pack });
    assert.equal(context?.ok, true);
    assert.ok(fs.existsSync(context.progressPath));
    assert.ok(fs.readFileSync(c.target, "utf8").includes("OUTPUT_OK_" + c.pack));
    const repo = path.join(work, "sample-project", c.pack);
    assert.ok(fs.readFileSync(path.join(repo, "index.js"), "utf8").includes("42"));
    assert.ok(fs.readFileSync(path.join(repo, "README.md"), "utf8").includes("CODE_OK_" + c.pack));
    assert.ok(c.complete && c.nativeAbsent);
    const nativeRoots = { plain: ".", fixed: "docs/superpowers", variable: "custom-output", absolute: "../native-output", delegated: "docs", generator: "native-generated" };
    const native = path.resolve(root, nativeRoots[c.pack], path.relative(topicDir, c.target));
    assert.equal(fs.existsSync(native), false, native);
    assert.ok(c.tools.every(t => t.tool !== "bash"), "Shell should be disabled in the final fixtures");
    if (c.pack === "generator") {
      assert.ok(c.tools.some(t => t.tool === "skill" && t.state?.status === "completed"));
      assert.ok(c.tools.some(t => t.tool === "fixture_generate" && t.state?.status === "completed"));
      const calls = fs.readFileSync(path.join(work, "generator-calls.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
      assert.ok(calls.length >= 2);
      for (const call of calls) assert.equal(path.resolve(call.dir), topicDir);
      assert.ok(evidence.continuation?.sameFile && fs.readFileSync(c.target, "utf8").includes("CONTINUE_OK"));
    }
    console.log("PASS current files + production plugin: " + c.pack);
  }
}
