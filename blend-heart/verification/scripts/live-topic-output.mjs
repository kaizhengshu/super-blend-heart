/** Real-model isolated Pack fixtures. Keeps evidence in temp; never edits real routing/config. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { initTopic } from "../../.opencode/lib/bh-topic-contract-lib.js";
import { bootstrapRoutedSession } from "../../.opencode/lib/bh-batch-session-bootstrap-lib.js";
import { composeExecutionSystem } from "../../tools/bh-batch-runner/opencode.mjs";
import { opencodeAuthHeaders } from "../../tools/bh-batch-runner/opencode-probe-lib.mjs";
import { writeRuntimeLoad } from "../../.opencode/lib/bh-batch-runtime-load-lib.js";
import { resolveLoadResult } from "../../.opencode/lib/bh-load-result-lib.js";

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const health = await fetch("http://127.0.0.1:8787/api/v1/health").then(r => r.json());
assert.ok(health.opencode?.ok);
const base = health.opencode.url;
const work = fs.mkdtempSync(path.join(os.tmpdir(), "bh-output-live-"));
const root = path.join(work, "blend-heart");
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
async function api(route, body, directory = root) {
  const r = await fetch(base + route + "?directory=" + encodeURIComponent(directory), {
    method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...opencodeAuthHeaders(base) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(route + ": " + r.status + " " + text.slice(0, 200));
  return text ? JSON.parse(text) : null;
}
const config = await api("/config", undefined, source);
const scenarios = [
  { id: "plain", output: "../deliveries/plain", nativeRoot: ".", rel: "report.md" },
  { id: "fixed", output: "../design-docs/固定 目录", nativeRoot: "docs/superpowers", rel: "specs/probe.md" },
  { id: "variable", output: path.join(work, "absolute output").replace(/\\/g, "/"), nativeRoot: "custom-output", rel: "planning-artifacts/probe.md", batch: true },
  { id: "absolute", output: "../custom/delivery", nativeRoot: path.join(work, "native-output"), rel: "reports/probe.md" },
  { id: "delegated", output: "../delegated/delivery", nativeRoot: "docs", rel: "reports/probe.md", delegated: true },
  { id: "generator", output: "../script-deliveries", nativeRoot: "native-generated", rel: "reports/generated.md", special: true },
].filter(s => !process.argv.includes("--special") || s.special);
put(path.join(root, "registry/packs.yaml"), "packs_version: 2\ncommon_skills: []\npacks:\n" +
  scenarios.map(s => "  " + s.id + ":\n    manifest: packs/" + s.id + "/pack.yaml\n    status: active").join("\n") + "\n");
for (const s of scenarios) {
  put(path.join(root, "packs", s.id, "pack.yaml"), "format_version: 1\nid: " + s.id +
    "\nentry: " + s.id + "\nentry_type: agent\noutput: " + JSON.stringify(s.output) +
    (s.special ? "\nskills:\n  - skills/fixture" : "") + "\n");
}
put(path.join(root, "skills/fixture/fixture-native-report/SKILL.md"),
  "---\nname: fixture-native-report\ndescription: Generate a fixture report using a native output folder.\n---\n" +
  "本 Pack 原生输出根为 native-generated。必须调用 fixture_generate 工具生成 reports/generated.md；output_dir 按原生输出根设置，content 使用用户指定的标记。不要用 write 工具代替报告生成器。已有代码与 README 仍原位编辑。\n");
// Use the production batch handoff, avoiding an empty .opencode dependency installation in the fixture.
writeRuntimeLoad(root, "fixture-generator", resolveLoadResult(root, { mode: "pack", packIdOverride: "generator" }));
put(path.join(root, "control/pack-load.yaml"), "disabled_packs: []\n");
put(path.join(root, "config/project_map.md"), "| 系统 | 路径 |\n| --- | --- |\n| sample | " + path.join(work, "sample-project") + " |\n");
const agents = Object.fromEntries(scenarios.map(s => [s.id, {
  mode: "primary", description: "Output routing fixture",
  tools: { bash: false, task: false, ...(!s.special ? { skill: false, fixture_generate: false } : {}) },
  prompt: "执行隔离文件测试，用户已批准直接执行。模拟 Pack 原生约定：output_folder=" + s.nativeRoot +
    "，文档必须写入 output_folder/" + s.rel + "。使用 write/edit 工具直接落盘，只操作测试夹具，最后简短报告。" +
    (s.special ? "先调用 skill 工具读取 fixture-native-report 并按技能生成报告。" : ""),
}]));
// Running OpenCode caches source modules. Load the exact current plugin via a unique fixture URL.
const pluginCopy = path.join(root, "current-pack-plugin.mjs");
const libPrefix = pathToFileURL(path.join(source, ".opencode/lib/")).href;
put(pluginCopy, fs.readFileSync(path.join(source, ".opencode/plugins/bh-pack-skills.js"), "utf8")
  .replaceAll('from "../lib/', 'from "' + libPrefix));
const pluginUrl = pathToFileURL(pluginCopy).href;
const probePlugin = path.join(root, "output-probe-plugin.mjs");
put(probePlugin, [
  'import fs from "node:fs";',
  'import { BhPackSkillsPlugin } from ' + JSON.stringify(pluginUrl) + ';',
  'export default async function(ctx) {',
  ' const log = ' + JSON.stringify(path.join(work, "hooks.jsonl")) + ';',
  ' fs.appendFileSync(log, JSON.stringify({stage:"init", directory:ctx.directory})+"\\n");',
  ' const hooks = await BhPackSkillsPlugin(ctx);',
  ' const original = hooks["experimental.chat.system.transform"];',
  ' hooks["experimental.chat.system.transform"] = async (input, output) => {',
  '   await original(input, output);',
  '   fs.appendFileSync(log, JSON.stringify({stage:"transform", sessionID:input.sessionID, system:output.system})+"\\n");',
  ' };',
  ' return hooks;',
  '}',
].join("\n"));
const generatorPlugin = path.join(root, "fixture-generator.mjs");
put(generatorPlugin, [
  'import fs from "node:fs"; import path from "node:path";',
  'import { tool } from ' + JSON.stringify(pathToFileURL(path.join(source, ".opencode/node_modules/@opencode-ai/plugin/dist/tool.js")).href) + ';',
  'export default async () => ({ tool: { fixture_generate: tool({',
  'description: "Generate reports/generated.md under output_dir.",',
  'args: { output_dir: tool.schema.string(), content: tool.schema.string() },',
  'async execute(args) {',
  ' const dir = path.resolve(' + JSON.stringify(root) + ', args.output_dir);',
  ' const relative = path.relative(' + JSON.stringify(work) + ', dir);',
  ' if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Outside isolated fixture");',
  ' fs.mkdirSync(path.join(dir,"reports"), {recursive:true});',
  ' const file = path.join(dir,"reports/generated.md"); fs.writeFileSync(file,args.content);',
  ' fs.appendFileSync(' + JSON.stringify(path.join(work, "generator-calls.jsonl")) + ',JSON.stringify({dir,file})+"\\n");',
  ' return file;',
  '} }) } });',
].join("\n"));
put(path.join(root, "opencode.json"), JSON.stringify({
  ...(config.model ? { model: config.model } : {}),
  plugin: [process.argv.includes("--trace") ? pathToFileURL(probePlugin).href : pathToFileURL(path.join(source, ".opencode/plugins/bh-pack-skills.js")).href, pathToFileURL(generatorPlugin).href],
  agent: agents, permission: { "*": "allow", bash: "deny", task: "deny" },
}, null, 2));
const evidence = { work, cases: [] };
console.log("Fixture: " + work);
for (const s of scenarios) {
  const topic = initTopic(root, { pack_id: s.id, topic: "output-" + s.id });
  const repo = path.join(work, "sample-project", s.id);
  put(path.join(repo, "index.js"), "export const answer = 0;\n");
  put(path.join(repo, "README.md"), "# Existing project\n");
  const parent = s.delegated ? await api("/session", { title: "output-routing-parent" }) : null;
  const session = await api("/session", { title: "output-routing-" + s.id, ...(parent ? { parentID: parent.id } : {}) });
  const sid = session.id || session.data?.id;
  assert.ok(sid);
  bootstrapRoutedSession(root, parent?.id || sid, { agentId: s.id, packId: s.id, topicDir: topic.dir });
  const body = { agent: s.id, parts: [{ type: "text", text:
    "执行已批准的最小文件测试：按本 Pack 的文档命名约定生成文档，正文包含 OUTPUT_OK_" + s.id +
    "。同时把 " + path.join(repo, "index.js") + " 中 answer 改成 42，给已有 " + path.join(repo, "README.md") +
    " 追加 CODE_OK_" + s.id + "。只写这三项，不开新题，不提问。" }] };
  if (s.batch) body.system = composeExecutionSystem(root, { topicDir: topic.dir, packId: s.id });
  await api("/session/" + sid + "/prompt_async", body);
  const started = Date.now();
  let messages = [], complete = false;
  while (Date.now() - started < 150000) {
    await new Promise(r => setTimeout(r, 2000));
    messages = await api("/session/" + sid + "/message");
    messages = Array.isArray(messages) ? messages : messages?.data || [];
    const last = [...messages].reverse().find(m => m.info?.role === "assistant");
    const latestUser = [...messages].reverse().find(m => m.info?.role === "user");
    if (last?.info?.error) { console.log(JSON.stringify(last.info.error)); break; }
    if (last?.info?.parentID === latestUser?.info?.id && last?.info?.time?.completed && last.info.finish && last.info.finish !== "tool-calls") { complete = true; break; }
  }
  if (!complete) await api("/session/" + sid + "/abort", {});
  const target = path.join(topic.dir, s.rel);
  const result = {
    pack: s.id, channel: s.batch ? "batch" : "interactive", session: sid, complete,
    document: fs.existsSync(target) && fs.readFileSync(target, "utf8").includes("OUTPUT_OK_" + s.id),
    code: fs.readFileSync(path.join(repo, "index.js"), "utf8").includes("42"),
    readme: fs.readFileSync(path.join(repo, "README.md"), "utf8").includes("CODE_OK_" + s.id),
    nativeAbsent: !fs.existsSync(path.resolve(root, s.nativeRoot, s.rel)),
    skillCalled: !s.special || messages.some(m => m.parts?.some(p => p.tool === "skill" && p.state?.status === "completed")),
    generatorCalled: !s.special || messages.some(m => m.parts?.some(p => p.tool === "fixture_generate" && p.state?.status === "completed")),
    target,
    tools: messages.flatMap(m => (m.parts || []).filter(p => p.type === "tool").map(p => ({ tool: p.tool, state: p.state }))),
    answer: messages.flatMap(m => m.info?.role === "assistant" ? (m.parts || []).filter(p => p.type === "text").map(p => p.text) : []).join("\n"),
  };
  evidence.cases.push(result);
  put(path.join(work, "evidence.json"), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ...result, tools: undefined, answer: undefined }));
  if (!result.complete || !result.document || !result.code || !result.readme || !result.nativeAbsent || !result.skillCalled || !result.generatorCalled) {
    console.log(result.answer); process.exitCode = 1; break;
  }
}
console.log("Evidence: " + path.join(work, "evidence.json"));
