import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "..", "..", "..", ".."); // repo root
const bhLib = path.join(root, "blend-heart", ".opencode", "lib");

const contract = await import(pathToFileURL(path.join(bhLib, "bh-topic-contract-lib.js")).href);
const progress = await import(pathToFileURL(path.join(bhLib, "bh-topic-progress-lib.js")).href);

const require = createRequire(import.meta.url);
const E = require(path.join(__dirname, "..", "engine.js"));

let passed = 0;
function ok(name, fn) {
  try {
    fn();
    passed++;
    console.log("  ok  " + name);
  } catch (e) {
    console.error("  FAIL " + name + "\n       " + e.message);
    process.exitCode = 1;
  }
}

console.log("BH 契约兼容测试");

const node = {
  id: "design",
  title: "迁移方案设计",
  pack: "superpowers",
  kind: "workflow",
  brief: "基于两份调研出方案：灰度、回滚、兼容层、验收口径。",
  topic: { systemIds: ["pay-gateway"] },
};
const docs = E.buildTopicDocs(node, null);

ok("生成的 task-topic.md 能被 BH 的解析器读回", () => {
  const fm = contract.parseFrontmatterFile(docs.taskTopic);
  assert.ok(fm, "parseFrontmatterFile 应返回对象");
  assert.equal(fm.meta.task_id, docs.taskId);
  assert.equal(fm.meta.pack_id, "superpowers");
  assert.equal(fm.meta.topic, "迁移方案设计");
  assert.deepEqual(fm.meta.system_ids, ["pay-gateway"]);
  assert.equal(fm.meta.contract_version, contract.CONTRACT_VERSION);
  assert.equal(fm.meta.locked, true);
});

ok("task_id 符合 BH 的命名格式", () => {
  assert.match(docs.taskId, /-t\d{8}-[0-9a-f]{4}$/);
  assert.ok(contract.newTaskId("测试题").includes("-t"));
});

ok("生成的 topic-progress.md 能被 BH 的解析器读回", () => {
  const p = progress.parseTopicProgress(docs.topicProgress);
  assert.ok(p.summary, "summary 不应为空");
  assert.ok(p.next, "next 不应为空");
  assert.equal(p.native_hint.length, 1);
  assert.ok(p.native_hint[0].includes("design-docs/superpowers"));
});

ok("开题命令使用 BH 的真实 CLI 与参数", () => {
  assert.ok(docs.initCommand.includes("tools/topic/bh-topic-init.mjs"));
  assert.ok(docs.initCommand.includes("--pack superpowers"));
  assert.ok(docs.initCommand.includes("--topic"));
  assert.ok(docs.initCommand.includes("--system-ids pay-gateway"));
});

ok("BH job 片段包含必需字段且不单独定时", () => {
  for (const key of ["kind: workflow", "packId: superpowers", "topicId:", "runOnce: true", "sessionMode: new"]) {
    assert.ok(docs.jobYaml.includes(key), "缺少 " + key);
  }
  assert.ok(!docs.jobYaml.includes("schedule:"), "Mission 节点不应单独加 cron");
});

ok("模板片段包含 BH 模板字段", () => {
  for (const key of ["kind: workflow", "packId: superpowers", "scope: user", "distribution: local", "visibility: normal"]) {
    assert.ok(docs.templateYaml.includes(key), "缺少 " + key);
  }
});

console.log(`\n${passed} BH contract checks passed`);
