import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { initTopic } from "../../.opencode/lib/bh-topic-contract-lib.js";
import { writeTopicProgress, parseTopicProgress } from "../../.opencode/lib/bh-topic-progress-lib.js";
import { buildTopicFileTrees, readTopicFile, writeTopicFile } from "../../.opencode/lib/bh-topic-files-lib.js";

const work = fs.mkdtempSync(path.join(os.tmpdir(), "bh-artifact-recovery-"));
const root = path.join(work, "blend-heart");
const put = (file, text = "artifact") => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
put(path.join(root, "registry/packs.yaml"), "packs_version: 2\npacks:\n  test:\n    manifest: packs/test/pack.yaml\n    status: active\n");
put(path.join(root, "packs/test/pack.yaml"), "format_version: 1\nid: test\nentry: test\nentry_type: agent\noutput: ../deliveries\n");
const topic = initTopic(root, { pack_id: "test", topic: "中文 空格" });
const other = initTopic(root, { pack_id: "test", topic: "other" });
const normal = path.join(topic.dir, "specs/report.md");
const sibling = path.resolve(root, "../deliveries/plans/sibling.md");
const external = path.join(root, "native-output/report.md");
const unrelated = path.join(root, "native-output/unrelated.md");
const hidden = path.join(topic.dir, ".state.json");
const secret = path.join(root, ".env");
const otherFile = path.join(other.dir, "private.md");
for (const f of [normal, sibling, external, unrelated, hidden, secret, otherFile]) put(f);
const missing = path.join(root, "native-output/missing.md");
writeTopicProgress(topic.dir, { native_hint: [normal, sibling, external, hidden, missing, secret, otherFile], blendHeartRoot: root });
const flat = nodes => (nodes || []).flatMap(n => n.isDir ? flat(n.children) : [n]);
const tests = [];
const check = (name, fn) => { try { fn(); tests.push({ name, ok: true }); console.log("PASS " + name); } catch (error) { tests.push({ name, ok: false }); console.error("FAIL " + name + ": " + error.message); } };
check("all hints stay absolute, including files inside runtime root", () => assert.ok(parseTopicProgress(fs.readFileSync(path.join(topic.dir, "topic-progress.md"), "utf8")).native_hint.every(path.isAbsolute)));
let tree = buildTopicFileTrees(root, topic.task_id);
let nodes = flat(tree.outputTree);
check("fixed topic output root; exact external artifacts are indexed", () => {
  assert.equal(tree.outputRoot.abs, topic.dir);
  for (const f of [normal, sibling, external, hidden]) assert.ok(nodes.some(n => n.absolutePath === f), f);
  assert.ok(nodes.find(n => n.absolutePath === external).misplaced);
});
check("external artifact can be previewed and edited at its actual location", () => {
  const n = nodes.find(n => n.absolutePath === external); assert.ok(n);
  const preview = readTopicFile(root, topic.task_id, n.path, "output"); assert.equal(preview.content, "artifact");
  assert.equal(writeTopicFile(root, topic.task_id, n.path, "continued", "output", preview.modifiedAt).ok, true);
  assert.equal(fs.readFileSync(external, "utf8"), "continued");
  assert.equal(fs.existsSync(path.join(topic.dir, "native-output/report.md")), false);
});
check("missing artifact remains visible and returns a missing-file result", () => {
  const n = nodes.find(n => n.absolutePath === missing); assert.ok(n?.missing);
  assert.equal(readTopicFile(root, topic.task_id, n.path, "output").code, "file_not_found");
});
check("unregistered files, credentials, other topics and traversal are denied", () => {
  for (const f of [unrelated, secret, otherFile]) {
    assert.ok(!nodes.some(n => n.absolutePath === f));
    assert.equal(readTopicFile(root, topic.task_id, f, "output").ok, false);
  }
  assert.equal(readTopicFile(root, topic.task_id, "../native-output/unrelated.md", "output").ok, false);
});
check("legacy Pack-root relative links still open indexed documents", () => assert.equal(readTopicFile(root, topic.task_id, "plans/sibling.md", "output").content, "artifact"));
check("relative old hints normalize once and merging retains more than 24 artifacts", () => {
  const files = Array.from({ length: 30 }, (_, i) => path.join(root, "native-output", `history-${i}.md`));
  for (const f of files) put(f);
  writeTopicProgress(topic.dir, { native_hint: ["specs/report.md", ...files], mergeHints: true, blendHeartRoot: root });
  const hints = parseTopicProgress(fs.readFileSync(path.join(topic.dir, "topic-progress.md"), "utf8")).native_hint;
  assert.ok(hints.every(path.isAbsolute)); assert.ok(hints.includes(normal.replace(/\\/g, "/"))); assert.ok(hints.length >= 35);
});
check("an external directory hint does not expose neighboring files", () => {
  writeTopicProgress(topic.dir, { native_hint: [path.dirname(external)], blendHeartRoot: root });
  assert.ok(!flat(buildTopicFileTrees(root, topic.task_id).outputTree).some(n => n.absolutePath === unrelated));
});
check("a new foreign-topic marker revokes parent access on the next request", () => {
  writeTopicProgress(topic.dir, { native_hint: [external], blendHeartRoot: root });
  assert.equal(readTopicFile(root, topic.task_id, external, "output").ok, true);
  const marker = path.join(path.dirname(external), "task-topic.md");
  put(marker, "foreign topic");
  try { assert.equal(readTopicFile(root, topic.task_id, external, "output").ok, false); }
  finally { fs.unlinkSync(marker); }
  assert.equal(readTopicFile(root, topic.task_id, external, "output").ok, true);
  writeTopicProgress(topic.dir, { native_hint: [], blendHeartRoot: root });
});
check("removing a file hint revokes its previous preview identifier", () => {
  const n = nodes.find(n => n.absolutePath === external); assert.ok(n);
  assert.equal(readTopicFile(root, topic.task_id, n.path, "output").ok, false);
});
check("junctions do not grant access to unregistered files", () => {
  const link = path.join(topic.dir, "linked-output");
  fs.symlinkSync(path.dirname(external), link, process.platform === "win32" ? "junction" : "dir");
  writeTopicProgress(topic.dir, { native_hint: [path.join(link, "unrelated.md")], blendHeartRoot: root });
  assert.ok(!flat(buildTopicFileTrees(root, topic.task_id).outputTree).some(n => n.absolutePath === path.join(link, "unrelated.md")));
  assert.equal(readTopicFile(root, topic.task_id, "linked-output/unrelated.md", "topic").ok, false);
  fs.unlinkSync(link);
});
const result = { work, tests, failed: tests.filter(t => !t.ok).length };
console.log(JSON.stringify(result));
if (result.failed) process.exitCode = 1;
else { assert.equal(path.dirname(work), os.tmpdir()); fs.rmSync(work, { recursive: true, force: true }); }
