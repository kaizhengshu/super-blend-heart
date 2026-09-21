import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { initTopic } from "../../.opencode/lib/bh-topic-contract-lib.js";
import { resolveTopicOutputContext, resolveSessionOutputContext, formatTopicOutputBlock, injectTopicOutputSystem, TOPIC_OUTPUT_START } from "../../.opencode/lib/bh-topic-output-lib.js";
import { composeExecutionSystem } from "../../tools/bh-batch-runner/opencode.mjs";
import { buildWorkflowPrompt } from "../../.opencode/lib/bh-batch-topic-lib.js";
import { bootstrapRoutedSession } from "../../.opencode/lib/bh-batch-session-bootstrap-lib.js";
import { BhPackSkillsPlugin } from "../../.opencode/plugins/bh-pack-skills.js";

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "bh-topic-output-"));
const root = path.join(workspace, "blend-heart");
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`PASS ${name}`); };
const put = (rel, body) => {
  const file = path.resolve(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
};
const packs = {
  plain: { output: "../deliveries/plain" },
  fixed: { output: "../design-docs/固定 目录" },
  variable: { output: path.join(workspace, "absolute output").replace(/\\/g, "/") },
};
try {
  put("registry/packs.yaml", `packs_version: 2\npacks:\n${Object.keys(packs).map(id => `  ${id}:\n    manifest: packs/${id}/pack.yaml\n    status: active`).join("\n")}\n`);
  put("control/pack-load.yaml", "disabled_packs: []\n");
  for (const [id, config] of Object.entries(packs)) {
    put(`packs/${id}/pack.yaml`, `format_version: 1\nid: ${id}\nlabel: ${id}\nentry: bh-chat\nentry_type: agent\noutput: ${JSON.stringify(config.output)}\n`);
  }
  const topics = Object.fromEntries(Object.keys(packs).map(id => [id, initTopic(root, { pack_id: id, topic: `验证 ${id}` })]));
  for (const [id, topic] of Object.entries(topics)) {
    bootstrapRoutedSession(root, `ses-${id}`, { agentId: "bh-chat", packId: id, topicDir: topic.rel });
    check(`${id}: registration + contract + progress share the resolved topic`, () => {
      const context = resolveTopicOutputContext(root, { sessionID: `ses-${id}` });
      assert.equal(context.ok, true);
      assert.equal(context.topicDir, path.resolve(topic.dir));
      assert.equal(context.outputRoot, path.resolve(root, packs[id].output));
      assert.ok(fs.existsSync(context.progressPath));
      assert.equal(fs.existsSync(path.join(root, "design-docs")), false);
    });
  }
  const payload = (sid, text = "原有 Pack 系统提示") => ({ system: [text] });
  const inject = (sid, out) => injectTopicOutputSystem(root, { sessionID: sid }, out);
  check("fixed native folders and output variables get the same directory contract", () => {
    const block = formatTopicOutputBlock(resolveTopicOutputContext(root, { sessionID: "ses-fixed" }));
    for (const token of ["docs/superpowers", "自定义目录", "output_folder", "相对子目录", "项目已有 README", ".md"]) assert.ok(block.includes(token), token);
    assert.ok(block.includes(topics.fixed.dir.replace(/\\/g, "/")));
  });
  check("two sessions do not use the global handoff or latest topic", () => {
    put(".opencode/bh-session-load.json", JSON.stringify({ packId: "variable" }));
    for (const id of ["plain", "fixed"]) {
      const out = payload(`ses-${id}`);
      inject(`ses-${id}`, out);
      assert.ok(out.system.join("\n").includes(topics[id].dir.replace(/\\/g, "/")));
      assert.ok(!out.system.join("\n").includes(topics.variable.dir.replace(/\\/g, "/")));
    }
  });
  check("transform is idempotent and refreshes continuation history", () => {
    const out = payload("ses-fixed");
    inject("ses-fixed", out);
    const once = JSON.stringify(out);
    inject("ses-fixed", out);
    assert.equal(JSON.stringify(out), once);
    inject("ses-plain", out);
    assert.equal(out.system[0], "原有 Pack 系统提示");
    assert.ok(out.system[1].includes(topics.plain.dir.replace(/\\/g, "/")));
    assert.ok(!out.system.join("\n").includes(topics.fixed.dir.replace(/\\/g, "/")));
  });
  check("unbound sessions do not borrow a directory", () => {
    assert.equal(resolveTopicOutputContext(root, { sessionID: "unknown" }), null);
    const out = payload("unknown", "改代码");
    inject("unknown", out);
    assert.deepEqual(out.system, ["改代码"]);
  });
  check("stale blocks are removed when there is no binding", () => {
    const out = payload("ses-fixed");
    inject("ses-fixed", out);
    inject("unknown", out);
    assert.deepEqual(out.system, ["原有 Pack 系统提示"]);
  });
  check("invalid topic and pack mismatch get explicit errors, no guessed output", () => {
    assert.equal(resolveTopicOutputContext(root, { topicDir: "missing" }).ok, false);
    assert.equal(resolveTopicOutputContext(root, { topicDir: topics.fixed.dir, packId: "plain" }).ok, false);
    const rogue = path.join(root, "design-docs/rogue");
    fs.mkdirSync(rogue, { recursive: true });
    fs.copyFileSync(topics.fixed.contractPath, path.join(rogue, "task-topic.md"));
    const context = resolveTopicOutputContext(root, { topicDir: rogue });
    assert.equal(context.ok, false);
    assert.ok(formatTopicOutputBlock(context).includes("先修复题绑定"));
  });
  check("runner system and workflow prompt agree with interactive injection", () => {
    const context = resolveTopicOutputContext(root, { sessionID: "ses-variable" });
    const system = composeExecutionSystem(root, { topicDir: topics.variable.dir, packId: "variable" });
    assert.ok(system.includes(formatTopicOutputBlock(context)));
    assert.ok(!composeExecutionSystem(root).includes(TOPIC_OUTPUT_START));
    const prompt = buildWorkflowPrompt(root, { kind: "workflow", packId: "variable", prompt: "生成报告" }, topics.variable.task_id);
    assert.ok(prompt.includes(context.topicDir.replace(/\\/g, "/")));
  });
  check("official batch block is deduplicated without changing Pack system text", () => {
    const block = formatTopicOutputBlock(resolveTopicOutputContext(root, { sessionID: "ses-fixed" }));
    const out = { system: ["Pack instructions\n\n" + block, block] };
    const original = out.system;
    inject("ses-fixed", out);
    assert.equal(out.system, original);
    assert.deepEqual(out.system, ["Pack instructions", block]);
    const before = JSON.stringify(out);
    injectTopicOutputSystem(root, {}, out);
    assert.equal(JSON.stringify(out), before);
  });
  check("v1 inline registry has the same output semantics", () => {
    put("registry/packs.yaml", `packs_version: 1\npacks:\n  plain:\n    label: Plain\n    entry: bh-chat\n    entry_type: agent\n    output: ../deliveries/plain\n`);
    assert.equal(resolveTopicOutputContext(root, { sessionID: "ses-plain" }).topicDir, topics.plain.dir);
  });
  const plugin = await BhPackSkillsPlugin({ directory: root });
  const out = payload("ses-plain");
  await plugin["experimental.chat.system.transform"]({ sessionID: "ses-plain" }, out);
  check("production plugin reaches the payload, without changing files", () => {
    assert.ok(out.system[1].includes(TOPIC_OUTPUT_START));
    assert.equal(plugin["experimental.chat.messages.transform"], undefined);
    assert.equal(fs.existsSync(path.join(root, "registry/system-nudge.md")), false);
  });
  const delegated = await BhPackSkillsPlugin({ directory: root, client: { session: {
    get: async ({ path: p }) => ({ data: { parentID: p.id === "child" ? "ses-plain" : null } }),
  } } });
  const child = payload("child");
  await delegated["experimental.chat.system.transform"]({ sessionID: "child" }, child);
  check("delegated agent inherits only its own parent topic", () => {
    assert.ok(child.system[1].includes(topics.plain.dir.replace(/\\/g, "/")));
  });
  const cyclic = await resolveSessionOutputContext(root, "cycle", async () => ({ parentID: "cycle" }));
  check("parent cycles terminate without borrowing a topic", () => assert.equal(cyclic, null));
  console.log(`test-topic-output: ${passed} passed`);
} finally {
  // Only the checked mkdtemp directory belongs to this test.
  assert.ok(path.dirname(workspace) === os.tmpdir() && path.basename(workspace).startsWith("bh-topic-output-"));
  fs.rmSync(workspace, { recursive: true, force: true });
}
