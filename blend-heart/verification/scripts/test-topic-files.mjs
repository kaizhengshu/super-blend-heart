#!/usr/bin/env node
/** Pack 产出文件树与常见文本预览回归。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { initTopic } from "../../.opencode/lib/bh-topic-contract-lib.js";
import { buildTopicFileTrees, readTopicFile } from "../../.opencode/lib/bh-topic-files-lib.js";

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "bh-topic-files-"));
const root = path.join(workspace, "blend-heart");
const put = (rel, content) => {
  const file = path.resolve(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
};
const flatten = (nodes, out = []) => {
  for (const node of nodes || []) {
    out.push(node);
    if (node.isDir) flatten(node.children, out);
  }
  return out;
};

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
};

try {
  put(
    "registry/packs.yaml",
    "packs_version: 2\npacks:\n  file-check:\n    manifest: packs/file-check/pack.yaml\n    status: active\n",
  );
  put(
    "packs/file-check/pack.yaml",
    "format_version: 1\nid: file-check\nlabel: File Check\nentry: bh-chat\nentry_type: agent\noutput: ../deliveries/file-check\n",
  );

  const topic = initTopic(root, { pack_id: "file-check", topic: "文件预览回归" });
  const samples = {
    "schema.sql": "CREATE TABLE demo (id INTEGER);\n",
    "page.html": "<!doctype html><html><body><h1>HTML preview</h1></body></html>\n",
    "notes.txt": "plain text\n",
    "data.json": '{"ok":true}\n',
    "config.yaml": "enabled: true\n",
    "config.yml": "name: sample\n",
    "rows.csv": "id,name\n1,alpha\n",
    "view.xml": "<root><item>sample</item></root>\n",
    "trace.log": "INFO sample\n",
  };
  for (const [name, content] of Object.entries(samples)) put(path.join(path.relative(root, topic.dir), name), content);
  put(path.join(path.relative(root, topic.dir), ".review", "nested.sql"), "SELECT 1;\n");
  put(path.join(path.relative(root, topic.dir), ".review", "nested.txt"), "hidden folder text\n");

  const trees = buildTopicFileTrees(root, topic.task_id);
  check("builds topic file tree", () => assert.equal(trees.ok, true));
  const nodes = flatten(trees.topicTree);
  check("shows hidden directory and its files", () => {
    assert.ok(nodes.some((node) => node.isDir && node.path === ".review"));
    assert.ok(nodes.some((node) => !node.isDir && node.path === ".review/nested.sql"));
    assert.ok(nodes.some((node) => !node.isDir && node.path === ".review/nested.txt"));
  });

  for (const name of Object.keys(samples)) {
    check(`reads ${name} as text`, () => {
      const result = readTopicFile(root, topic.task_id, name, "topic");
      assert.equal(result.ok, true);
      assert.equal(result.binary, false);
      assert.equal(typeof result.content, "string");
    });
  }
  check("reads SQL inside hidden directory", () => {
    const result = readTopicFile(root, topic.task_id, ".review/nested.sql", "topic");
    assert.equal(result.ok, true);
    assert.equal(result.binary, false);
    assert.match(result.content, /SELECT 1/);
  });
  check("marks HTML for browser rendering", () => {
    const result = readTopicFile(root, topic.task_id, "page.html", "topic");
    assert.equal(result.ok, true);
    assert.equal(result.isHtml, true);
  });

  console.log(`test-topic-files: ${passed} passed`);
} finally {
  assert.ok(path.dirname(workspace) === os.tmpdir() && path.basename(workspace).startsWith("bh-topic-files-"));
  fs.rmSync(workspace, { recursive: true, force: true });
}
