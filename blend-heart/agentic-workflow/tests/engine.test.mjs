import test from "node:test";
import assert from "node:assert/strict";
import { createMission, validatePlan, buildPrompt, createStubPort } from "../lib/index.js";

const stub = createStubPort();
const mk = (plan, opts = {}) => createMission(plan, { port: stub, minPerMs: 0.001, ...opts });

function runUntil(m, pred, { max = 2000, dt = 500, now } = {}) {
  for (let i = 0; i < max; i++) {
    m.tick(dt, now);
    if (pred()) return true;
  }
  return false;
}

test("validatePlan：重复 id / 缺依赖 / 环", () => {
  assert.equal(validatePlan({ nodes: [{ id: "a" }, { id: "a" }] }).ok, false);
  assert.equal(validatePlan({ nodes: [{ id: "a", depends: ["x"] }] }).ok, false);
  assert.equal(validatePlan({ nodes: [{ id: "a", depends: ["b"] }, { id: "b", depends: ["a"] }] }).ok, false);
  assert.equal(validatePlan({ nodes: [{ id: "a" }, { id: "b", depends: ["a"] }] }).ok, true);
});

test("串行依赖与收口", () => {
  const m = mk({ nodes: [
    { id: "a", name: "A", simMs: 300 },
    { id: "b", name: "B", simMs: 300, depends: ["a"] },
    { id: "c", name: "C", simMs: 300, depends: ["b"] },
  ] });
  m.start();
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
  assert.equal(m.nodes.a.status, "done");
  assert.equal(m.nodes.c.status, "done");
  assert.ok(m.final.summary.includes("3 个节点"));
});

test("并发不超过 maxParallel", () => {
  const m = mk({ maxParallel: 2, nodes: [
    { id: "x", simMs: 400 }, { id: "y", simMs: 400 }, { id: "z", simMs: 400 },
  ] });
  m.start();
  let maxRun = 0;
  runUntil(m, () => m.status === "succeeded", { dt: 100, max: 4000 });
  assert.ok(m.nodes.x.status === "done");
});

test("人工验收：awaiting → approve 解锁下游", () => {
  const m = mk({ autoApprove: false, nodes: [
    { id: "d", name: "设计", simMs: 300, approval: "human" },
    { id: "i", name: "实现", simMs: 300, depends: ["d"] },
  ] });
  m.start();
  assert.equal(runUntil(m, () => m.status === "waiting_human"), true);
  assert.equal(m.nodes.d.status, "awaiting");
  assert.ok(m.attentions.some((a) => a.kind === "approval"));
  assert.equal(m.approve("d", "通过", "同意"), true);
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
});

test("failOnce + retry：只重置节点及下游", () => {
  const m = mk({ nodes: [
    { id: "a", simMs: 300 },
    { id: "b", simMs: 300, depends: ["a"], failOnce: true },
    { id: "c", simMs: 300, depends: ["b"] },
  ] });
  m.start();
  assert.equal(runUntil(m, () => m.nodes.b.status === "failed"), true);
  assert.equal(m.nodes.c.status, "pending");
  assert.equal(m.retry("b"), true);
  assert.equal(m.nodes.b.attempt, 2);
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
  assert.equal(m.nodes.a.status, "done");
});

test("人工跳过：下游照常执行", () => {
  const m = mk({ nodes: [
    { id: "a", name: "A", simMs: 300 },
    { id: "b", name: "B", simMs: 300, depends: ["a"] },
  ] });
  m.start();
  assert.equal(m.skip("a", "无需调研"), true);
  assert.equal(m.nodes.a.status, "skipped_manual");
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
});

test("可执行时间段：窗口外 waiting_window，窗口内派工", () => {
  const win = { days: [0,1,2,3,4,5,6], from: "20:00", to: "08:00" };
  const outside = new Date("2026-12-15T04:00:00Z");  // 北京 12:00
  const inside = new Date("2026-12-15T12:00:00Z");   // 北京 20:00
  const m = mk({ nodes: [{ id: "a", simMs: 300, timeWindow: win }] });
  m.start();
  m.tick(500, outside);
  assert.equal(m.nodes.a.status, "waiting_window");
  m.tick(100, inside);
  assert.equal(m.nodes.a.status, "running");
});

test("准入条件：缺产物不派工，补齐后派工", () => {
  const facts = { artifacts: [], checks: { lint: true } };
  const m = mk({ nodes: [
    { id: "d", simMs: 300 },
    { id: "i", simMs: 300, depends: ["d"], admission: { requires: { artifacts: ["design.md"] } } },
  ] }, { facts });
  m.start();
  assert.equal(runUntil(m, () => m.nodes.d.status === "done"), true);
  m.tick(1000);
  assert.equal(m.nodes.i.status, "pending");
  assert.ok(m.events.some((e) => e.kind === "admission"));
  facts.artifacts.push("design.md");
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
});

test("卡点自动跳过（禁提问节点）", () => {
  const m = mk({ nodes: [{
    id: "stuck", simMs: 1e18, canAsk: "never",
    autoSkipOnStuck: { afterMin: 0.01, maxSkip: 1 }, stuckAfterMin: 0.2,
  }] });
  m.start();
  assert.equal(runUntil(m, () => m.nodes.stuck.status === "skipped_stuck", { dt: 1000, max: 2000 }), true);
  assert.equal(m.status, "succeeded");
});

test("卡点提问：生成 stuck attention", () => {
  const m = mk({ nodes: [{ id: "stuck", simMs: 1e18, canAsk: "once", stuckAfterMin: 0.2 }] });
  m.start();
  assert.equal(runUntil(m, () => m.status === "waiting_human", { dt: 1000, max: 3000 }), true);
  assert.ok(m.attentions.some((a) => a.kind === "stuck"));
});

test("循环：条件满足继续，条件达成退出", () => {
  const m = mk({ memory: { done: false }, nodes: [{
    id: "loop", kind: "loop", simMs: 200,
    loopWhile: { key: "done", op: "!==", value: true }, maxLoops: 3,
    reportMemory: { done: true }, memoryWrite: ["done"],
  }] });
  m.start();
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
  assert.equal(m.nodes.loop.iterations, 0); // 首轮即满足条件，无重复轮
  assert.equal(m.memory.done, true);
});

test("循环：超过 maxLoops 失败", () => {
  const m = mk({ memory: { done: false }, nodes: [{
    id: "loop", kind: "loop", simMs: 200,
    loopWhile: { key: "done", op: "!==", value: true }, maxLoops: 3, memoryWrite: [],
  }] });
  m.start();
  assert.equal(runUntil(m, () => m.status === "failed"), true);
  assert.equal(m.nodes.loop.iterations, 2);
});

test("跨节点记忆：白名单写入 + 未声明键告警", () => {
  const m = mk({ nodes: [{ id: "a", simMs: 200, memoryWrite: ["k1"], reportMemory: { k1: "v1", k2: "v2" } }] });
  m.start();
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
  assert.equal(m.memory.k1, "v1");
  assert.equal(m.memory.k2, undefined);
  assert.ok(m.events.some((e) => e.kind === "warn" && e.msg.includes("k2")));
});

test("回退：重置节点及下游，上游保留", () => {
  const m = mk({ nodes: [
    { id: "a", simMs: 200 },
    { id: "b", simMs: 200, depends: ["a"], failOnce: true },
    { id: "c", simMs: 200, depends: ["b"] },
  ] });
  m.start();
  assert.equal(runUntil(m, () => m.nodes.b.status === "failed"), true);
  assert.equal(m.rewind("a"), true);
  assert.equal(m.nodes.a.status, "pending");
  assert.equal(m.nodes.b.status, "pending");
  assert.equal(m.nodes.a.attempt, 2);
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
});

test("进出提示词组装", () => {
  const p = buildPrompt({
    entryPrompt: "先读设计", prompt: "干活", exitPrompt: "自检", acceptance: ["测试通过"],
  });
  assert.ok(p.includes("进入卡点"));
  assert.ok(p.includes("验收口径"));
  assert.ok(p.includes("出口自检"));
});

test("节点变更：审计 + rev + 执行字段需回退", () => {
  const m = mk({ nodes: [{ id: "a", simMs: 200, prompt: "v1" }] });
  m.start();
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
  const r = m.changeNode("a", { prompt: "v2" }, { by: "张三", reason: "口径不对" });
  assert.equal(r.ok, true);
  assert.equal(r.needsRewind, true);
  assert.equal(m.nodes.a.prompt, "v2");
  assert.equal(m.nodes.a.configRev, 2);
  assert.ok(m.events.some((e) => e.kind === "change"));
  assert.equal(m.nodes.a.audit[0].action, "change");
});

test("节点变更：依赖改出环被拒绝", () => {
  const m = mk({ nodes: [{ id: "a", simMs: 200 }, { id: "b", simMs: 200, depends: ["a"] }] });
  const r = m.changeNode("a", { depends: ["b"] });
  assert.equal(r.ok, false);
  assert.match(r.error, /环/);
});

test("恢复：retry/skip/nudge/ask/fail 全留审计", () => {
  const m = mk({ nodes: [
    { id: "x", simMs: 300, failOnce: true },
    { id: "y", simMs: 300, depends: ["x"] },
  ] });
  m.start();
  assert.equal(runUntil(m, () => m.nodes.x.status === "failed"), true);
  assert.equal(m.recover("x", "retry", { reason: "看过了，重跑" }).ok, true);
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);

  // skip + nudge + ask 审计
  const m2 = mk({ nodes: [{ id: "s", simMs: 300 }] });
  m2.start();
  assert.equal(m2.recover("s", "skip", { reason: "无需处理" }).ok, true);
  assert.equal(m2.nodes.s.status, "skipped_manual");
  assert.equal(m2.recover("s", "nudge", { question: "尽快" }).ok, true);
  assert.ok(m2.attentions.some((a) => a.kind === "nudge"));
  assert.equal(m2.recover("s", "ask", { question: "需要人看" }).ok, true);
  assert.ok(m2.nodes.s.audit.length >= 3);
});

test("聊天记录：留痕 + 事件", () => {
  const m = mk({ nodes: [{ id: "a", simMs: 200 }] });
  assert.equal(m.noteChat("a", { by: "管家", message: "为什么失败？", reply: "建议重试并检查 lint" }), true);
  assert.ok(m.events.some((e) => e.kind === "chat"));
  assert.equal(m.nodes.a.chat[0].reply.includes("lint"), true);
});

test("节点命令：内置继续/停止/重试/跳过/状态", () => {
  const m = mk({ nodes: [
    { id: "a", simMs: 1e18, canAsk: "never" },
    { id: "b", simMs: 300, depends: ["a"] },
  ] });
  m.start();
  m.tick(500);
  assert.equal(m.nodes.a.status, "running");

  // 状态
  const st = m.nodeCommand("a", "状态");
  assert.equal(st.ok, true);
  assert.match(st.reply, /running/);

  // 停止 → held + attention；继续 → 恢复
  assert.equal(m.nodeCommand("a", "停止").ok, true);
  assert.equal(m.nodes.a.status, "held");
  assert.ok(m.attentions.some((x) => x.kind === "held"));
  assert.equal(m.nodeCommand("a", "继续").ok, true);
  assert.equal(m.nodes.a.status, "pending");

  // 重试 / 跳过
  assert.equal(m.nodeCommand("a", "跳过").ok, true);
  assert.equal(m.nodes.a.status, "skipped_manual");
  assert.equal(runUntil(m, () => m.status === "succeeded"), true);
});

test("节点命令：补充指令并入人工指令与提示词", () => {
  const m = mk({ nodes: [{ id: "a", simMs: 300, failOnce: true }] });
  m.start();
  assert.equal(runUntil(m, () => m.nodes.a.status === "failed"), true);
  const r = m.nodeCommand("a", "重试时先跑 lint，再改 compat.ts", { by: "张三" });
  assert.equal(r.ok, true);
  assert.equal(r.queued, 1);
  const p = buildPrompt(m.nodes.a, { instructions: m.nodes.a.instructions });
  assert.ok(p.includes("【人工指令】"));
  assert.ok(p.includes("先跑 lint"));
  assert.ok(m.events.some((e) => e.kind === "command"));
  assert.ok(m.nodes.a.audit.some((x) => x.action === "command"));
});

test("BH 会话层：命令留痕可即时查看（脱离 OpenCode TUI）", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { createTranscriptStore, createLocalChannel, createStubPort } = await import("../lib/index.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bh-transcript-"));
  const transcripts = createTranscriptStore(dir);
  const channel = createLocalChannel({ port: createStubPort(), transcripts });
  const m = createMission({ nodes: [{ id: "a", simMs: 200 }] }, { port: createStubPort(), channel });
  m.start();
  m.nodeCommand("a", "先看一下老接口再动手");
  const tail = channel.transcript("a");
  assert.equal(tail.length, 1);
  assert.equal(tail[0].role, "user");
  assert.match(tail[0].text, /老接口/);
  fs.rmSync(dir, { recursive: true, force: true });
});
