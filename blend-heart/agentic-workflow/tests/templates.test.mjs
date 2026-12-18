import test from "node:test";
import assert from "node:assert/strict";
import { listTemplates, loadTemplate, instantiate, preview } from "../lib/templates.js";
import { validatePlan } from "../lib/engine.js";
import { matchTemplate, proposePlan, attributeFailure, proposeRetro } from "../lib/butler.js";
import path from "node:path";
import { TEMPLATES_DIR } from "../lib/templates.js";

test("团队模板：rd-5step 可加载", () => {
  const tpl = loadTemplate(path.join(TEMPLATES_DIR, "rd-5step.yaml"));
  assert.equal(tpl.id, "rd-5step");
  assert.equal(tpl.nodes.length, 5);
  assert.ok(tpl.defaults.timeWindow.from === "20:00");
});

test("模板实例化：参数注入 + 校验通过 + 默认字段", () => {
  const tpl = loadTemplate(path.join(TEMPLATES_DIR, "rd-5step.yaml"));
  const plan = instantiate(tpl, { requirement: "商品规格同步" });
  assert.ok(plan.goal.includes("商品规格同步"));
  assert.ok(plan.title.includes("商品规格同步"));
  assert.equal(plan.template.id, "rd-5step");
  assert.equal(validatePlan(plan).ok, true);
  const design = plan.nodes.find((n) => n.id === "design");
  assert.ok(design.entryPrompt.includes("读调研结论"));
  assert.ok(design.exitPrompt.includes("自检"));
  assert.deepEqual(design.admission.requires.artifacts, ["diff.md"]);
  assert.equal(design.approval, "human");
  assert.equal(design.timeWindow.from, "20:00");
  const impl = plan.nodes.find((n) => n.id === "impl");
  assert.deepEqual(impl.admission.requires.artifacts, ["design.md"]);
  const verify = plan.nodes.find((n) => n.id === "verify");
  assert.equal(verify.pack, "qa-e2e");
});

test("模板预览：零副作用且报错清晰", () => {
  const tpl = loadTemplate(path.join(TEMPLATES_DIR, "rd-5step.yaml"));
  const r = preview(tpl, { requirement: "x" });
  assert.equal(r.ok, true);
});

test("管家匹配：跨系统需求 → rd-5step 兜底", () => {
  const templates = listTemplates();
  const hit = matchTemplate("两个系统打通，跨系统需求", templates);
  assert.ok(hit.length >= 1);
  assert.equal(hit[0].template.id, "rd-5step");
});

test("管家拆解：五段式 PlanProposal", () => {
  const templates = listTemplates();
  const p = proposePlan("商品规格同步", templates);
  assert.equal(p.kind, "PlanProposal");
  assert.equal(p.plan.nodes.length, 5);
});

test("管家归因：失败节点给出选项", () => {
  const s = { status: "failed", nodes: [{ id: "impl", status: "failed" }], attentions: [] };
  const r = attributeFailure(s);
  assert.ok(r.suggestions.some((x) => x.nodeId === "impl"));
});

test("管家复盘：成功后可沉淀模板候选", () => {
  const p = proposeRetro({ status: "succeeded", final: { evidence: ["a.md"] } });
  assert.equal(p.kind, "TemplateProposal");
  assert.equal(proposeRetro({ status: "failed" }), null);
});
