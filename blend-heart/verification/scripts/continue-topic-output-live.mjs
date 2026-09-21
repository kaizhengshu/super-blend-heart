/** Resume the special Pack fixture without giving the model an output path. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { opencodeAuthHeaders } from "../../tools/bh-batch-runner/opencode-probe-lib.mjs";
const work = path.resolve(process.argv[2] || "");
assert.ok(path.basename(work).startsWith("bh-output-live-"), "Provide an isolated live fixture directory");
const evidenceFile = path.join(work, "evidence.json");
const evidence = JSON.parse(fs.readFileSync(evidenceFile, "utf8"));
const item = evidence.cases.find(c => c.pack === "generator");
assert.ok(item?.complete && item.generatorCalled);
const original = fs.readFileSync(item.target, "utf8");
const health = await fetch("http://127.0.0.1:8787/api/v1/health").then(r => r.json());
assert.ok(health.opencode?.ok);
const base = health.opencode.url;
async function api(route, body) {
  const response = await fetch(base + route + "?directory=" + encodeURIComponent(path.join(work, "blend-heart")), {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...opencodeAuthHeaders(base) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(route + ": " + response.status);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}
const started = Date.now();
await api("/session/" + item.session + "/prompt_async", {
  agent: "generator", parts: [{ type: "text", text: "继续本题：用原技能及生成工具更新本题已生成的报告，保留原有内容并追加 CONTINUE_OK。目录从本题上下文获取。不要修改业务代码或 README，不新建题。直接执行。" }],
});
let complete = false, toolCalled = false;
while (Date.now() - started < 120000) {
  await new Promise(r => setTimeout(r, 2000));
  const messages = await api("/session/" + item.session + "/message");
  const users = messages.filter(m => m.info?.role === "user");
  const latestUser = users.at(-1);
  const turn = messages.filter(m => m.info?.role === "assistant" && m.info?.parentID === latestUser?.info?.id);
  const last = turn.at(-1);
  toolCalled = turn.some(m => m.parts?.some(p => p.tool === "fixture_generate" && p.state?.status === "completed"));
  if (last?.info?.error) throw new Error(JSON.stringify(last.info.error));
  if (last?.info?.time?.created >= started && last.info.time.completed && last.info.finish !== "tool-calls") { complete = true; break; }
}
if (!complete) await api("/session/" + item.session + "/abort", {});
const result = fs.readFileSync(item.target, "utf8");
assert.ok(complete && toolCalled && result.includes(original.trim()) && result.includes("CONTINUE_OK"));
assert.equal(fs.existsSync(path.join(work, "blend-heart/native-generated/reports/generated.md")), false);
assert.ok(fs.readFileSync(path.join(work, "sample-project/generator/index.js"), "utf8").includes("42"));
assert.ok(fs.readFileSync(path.join(work, "sample-project/generator/README.md"), "utf8").includes("CODE_OK_generator"));
evidence.continuation = { complete, toolCalled, sameFile: true, originalPreserved: true, nativeAbsent: true };
fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence.continuation));
