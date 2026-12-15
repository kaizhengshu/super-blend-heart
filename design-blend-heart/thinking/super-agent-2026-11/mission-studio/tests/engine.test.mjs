import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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

console.log("engine tests");

ok("场景与 Pack 目录完整", () => {
  assert.equal(E.PACKS.length, 7);
  assert.ok(E.SCENARIOS.migration.nodes.length >= 12);
  for (const p of E.PACKS) assert.ok(p.id && p.name);
});

ok("迁移场景是合法 DAG", () => {
  const plan = E.SCENARIOS.migration;
  const order = E.topoOrder(plan);
  assert.ok(order, "topoOrder 不应为 null");
  assert.equal(order.length, plan.nodes.length);
  const v = E.validatePlan(plan);
  assert.equal(v.ok, true, JSON.stringify(v.errors));
});

ok("自动布局：阶段从左到右、阶段内自上而下", () => {
  const plan = E.layoutPlan(E.clone(E.SCENARIOS.migration));
  const byId = E.nodeMap(plan);
  assert.ok(byId["design"].x > byId["r-api"].x, "设计阶段应在调研右侧");
  assert.ok(byId["impl-api"].x > byId["design"].x, "实现阶段应在设计右侧");
  assert.ok(byId["release"].x > byId["g-test"].x, "发布阶段应在验证右侧");
  assert.ok(byId["g-design"].y > byId["design"].y, "阶段内按顺序向下");
});

ok("无头跑通复杂任务（含失败重试）", () => {
  const m = E.runHeadless(E.SCENARIOS.migration, { autoApprove: true });
  assert.equal(m.status, "succeeded", "status=" + m.status);
  assert.ok(m.events.some((e) => e.type === "failed"), "应记录一次失败");
  assert.ok(m.events.some((e) => e.type === "retry"), "应记录一次重试");
  assert.equal(m.progress(), 1);
  assert.ok(m.tokens > 0);
});

ok("并发不超过 maxParallel", () => {
  const m = new E.Mission(E.SCENARIOS.migration, { autoApprove: true, maxParallel: 2 });
  m.start();
  let steps = 0;
  while (m.status !== "succeeded" && steps++ < 2000) {
    m.tick(200);
    assert.ok(m.runningTasks().length <= 2, "running=" + m.runningTasks().length);
    if (m.status === "blocked") {
      const failed = Object.keys(m.nodes).find((id) => m.state[id].status === "failed");
      if (failed) m.retry(failed);
    }
  }
  assert.equal(m.status, "succeeded");
});

ok("闸门会挡住下游，直到人工通过", () => {
  const m = new E.Mission(E.SCENARIOS.migration, { autoApprove: false, maxParallel: 2 });
  m.start();
  let steps = 0;
  while (!m.attentions.length && steps++ < 2000) m.tick(200);
  assert.ok(m.attentions.length >= 1, "应出现 Attention");
  assert.equal(m.status, "waiting_human");
  assert.equal(m.state["g-design"].status, "awaiting");
  assert.equal(m.state["impl-api"].status, "pending");
  const a = m.attentions[0];
  m.approve(a.nodeId, "通过");
  m.tick(200);
  assert.notEqual(m.state[a.nodeId].status, "awaiting");
});

ok("重跑只重置该节点及下游，不动上游", () => {
  const m = new E.Mission(E.SCENARIOS.migration, { autoApprove: true, maxParallel: 2 });
  m.start();
  let steps = 0;
  while (m.state["test"].status !== "failed" && steps++ < 2000) {
    m.tick(200);
    if (m.status === "blocked" && m.state["test"].status === "failed") break;
  }
  assert.equal(m.state["test"].status, "failed");
  assert.equal(m.state["impl-api"].status, "done");
  m.retry("test");
  assert.equal(m.state["test"].status, "pending");
  assert.equal(m.state["g-test"].status, "pending");
  assert.equal(m.state["impl-api"].status, "done");
});

ok("写范围重叠会串行（docs 与 impl 不冲突，design 完成后才启动）", () => {
  assert.equal(E.scopesOverlap(["design-docs/**"], ["src/api/**"]), false);
  assert.equal(E.scopesOverlap(["src/**"], ["src/api/**"]), true);
  const plan = E.clone(E.SCENARIOS.migration);
  plan.maxParallel = 4;
  const m = new E.Mission(plan, { autoApprove: true, maxParallel: 4 });
  m.start();
  let steps = 0;
  while (m.status !== "succeeded" && steps++ < 3000) {
    m.tick(200);
    const running = m.runningTasks();
    const writers = running.filter((id) => (m.nodes[id].writeScope || []).length);
    for (let i = 0; i < writers.length; i++) {
      for (let j = i + 1; j < writers.length; j++) {
        assert.equal(
          E.scopesOverlap(m.nodes[writers[i]].writeScope, m.nodes[writers[j]].writeScope),
          false,
          `并发写冲突：${writers[i]} / ${writers[j]}`,
        );
      }
    }
    if (m.status === "blocked") {
      const failed = Object.keys(m.nodes).find((id) => m.state[id].status === "failed");
      if (failed) m.retry(failed);
    }
  }
  assert.equal(m.status, "succeeded");
});

ok("没有 phases 的计划也能布局（导入兜底）", () => {
  const plan = { nodes: [{ id: "a", deps: [] }, { id: "b", deps: ["a"] }, { id: "c", deps: [] }] };
  E.layoutPlan(plan);
  assert.ok(Array.isArray(plan.phases) && plan.phases.length >= 1);
  for (const n of plan.nodes) {
    assert.ok(n.phase, n.id + " 应有 phase");
    assert.ok(typeof n._phaseIndex === "number");
  }
});

ok("开题文件、进度账本、BH job 片段", () => {
  const plan = E.clone(E.SCENARIOS.migration);
  const node = plan.nodes.find((n) => n.id === "design");
  const d = E.buildTopicDocs(node, null);
  assert.ok(d.taskTopic.includes("task_id:"));
  assert.ok(d.taskTopic.includes("pack_id: superpowers"));
  assert.ok(d.taskTopic.includes("contract_version: 1"));
  assert.ok(d.taskTopic.includes("locked: true"));
  assert.ok(d.topicProgress.includes("- updated:"));
  assert.ok(d.topicProgress.includes("- summary:"));
  assert.ok(d.topicProgress.includes("- next:"));
  assert.ok(d.topicProgress.includes("- native_hint:"));
  assert.ok(d.initCommand.includes("bh-topic-init.mjs --pack superpowers"));
  assert.ok(d.jobYaml.includes("kind: workflow"));
  assert.ok(!d.jobYaml.includes("schedule:"));
  assert.ok(d.jobYaml.includes("runOnce: true"));
  assert.ok(d.templateYaml.includes("packId: superpowers"));
});

ok("卡壳：停下来等人决定", () => {
  const m = new E.Mission(E.SCENARIOS.stuck, { autoApprove: true, autoStuck: "ask" });
  m.start();
  let steps = 0;
  while (!m.attentions.some((a) => a.kind === "stuck") && steps++ < 1000) m.tick(200);
  const a = m.attentions.find((x) => x.kind === "stuck");
  assert.ok(a, "应出现 stuck attention");
  assert.equal(m.status, "waiting_human");
  assert.equal(m.state["st-fix"].stuck, true);
  assert.equal(m.state["st-verify"].status, "pending");
  assert.equal(a.options.length >= 4, true);
});

ok("卡壳：强制完成后继续跑通", () => {
  const m = new E.Mission(E.SCENARIOS.stuck, { autoApprove: true, autoStuck: "ask" });
  m.start();
  let steps = 0;
  while (!m.attentions.some((a) => a.kind === "stuck") && steps++ < 1000) m.tick(200);
  m.resolveStuck("st-fix", "强制完成");
  while (m.status !== "succeeded" && steps++ < 3000) m.tick(200);
  assert.equal(m.status, "succeeded");
  assert.ok(m.reports.some((r) => r.forced === true), "应有强制完成报告");
  assert.ok(m.events.some((e) => e.type === "stuck-resolve"));
});

ok("卡壳：转人工重做只重置该节点及下游", () => {
  const m = new E.Mission(E.SCENARIOS.stuck, { autoApprove: true, autoStuck: "ask" });
  m.start();
  let steps = 0;
  while (!m.attentions.some((a) => a.kind === "stuck") && steps++ < 1000) m.tick(200);
  assert.equal(m.state["st-req"].status, "done");
  m.resolveStuck("st-fix", "转人工重做");
  assert.equal(m.state["st-fix"].status, "pending");
  assert.equal(m.state["st-verify"].status, "pending");
  assert.equal(m.state["st-req"].status, "done");
});

ok("卡壳：自动强推模式可跑通", () => {
  const m = E.runHeadless(E.SCENARIOS.stuck, { autoApprove: true, autoStuck: "force" });
  assert.equal(m.status, "succeeded");
});

ok("融融接管：5 件事、混合类型、按点调度", () => {
  const plan = E.SCENARIOS.mission;
  assert.equal(plan.nodes.length, 5);
  assert.equal(plan.tickSec, 60);
  assert.equal(plan.manualRunPolicy, "record");
  assert.equal(plan.closePolicy, "on-plan");
  assert.equal(plan.exceptions.maxAttempts, 3);
  assert.equal(plan.exceptions.approvalTimeoutMin, 60);
  assert.equal(plan.exceptions.missedSlot, "run-late");
  const kinds = new Set(plan.nodes.map((n) => n.kind));
  assert.ok(kinds.has("workflow") && kinds.has("prompt") && kinds.has("script"));
  const m = new E.Mission(plan, { autoApprove: true });
  m.start();
  const j = m.justification();
  assert.equal(j.jobs, 5);
  assert.equal(j.packs.length, 4);
  assert.equal(j.kinds.length, 3);
  assert.equal(j.scheduled, 5);
  assert.equal(j.approvals, 2);
  assert.equal(j.deps, 4);
  assert.equal(m.state["m-design"].status, "scheduled");
  assert.equal(m.state["m-research"].status, "scheduled");
  let steps = 0;
  while (m.clockMin < 55 && steps++ < 200) m.tick(100);
  assert.equal(m.runningTasks().length, 0, "不到 1 点不派工");
  while (m.clockMin < 60 && steps++ < 20) m.tick(100);
  assert.equal(m.state["m-research"].status, "running");
  assert.equal(m.state["m-script"].status, "running");
  assert.equal(m.state["m-design"].status, "scheduled", "设计要等 2 点");
});

ok("融融场景：人工验收后才解锁下游", () => {
  const m = new E.Mission(E.SCENARIOS.mission, { autoApprove: false });
  m.start();
  let steps = 0;
  while (!m.attentions.some((a) => a.kind === "approval") && steps++ < 400) m.tick(100);
  const a = m.attentions.find((x) => x.kind === "approval");
  assert.ok(a, "设计完成应等验收");
  assert.equal(m.state["m-design"].status, "awaiting");
  assert.equal(m.state["m-impl"].status, "scheduled");
  m.approve("m-design", "通过");
  while (m.state["m-impl"].status !== "running" && m.state["m-impl"].status !== "awaiting" && steps++ < 400) m.tick(100);
  assert.ok(["running", "awaiting"].includes(m.state["m-impl"].status));
});

ok("融融场景：自动模式可跑通", () => {
  const m = E.runHeadless(E.SCENARIOS.mission, { autoApprove: true });
  assert.equal(m.status, "succeeded");
  assert.equal(E.clockLabel(60), "1:00");
  assert.equal(E.clockLabel(210), "3:30");
  assert.ok(m.final && m.final.summary.includes("5 件事"), "应有融融收口");
  assert.ok(m.final.evidence.length >= 5, "应汇总产物证据");
  assert.ok(m.events.some((e) => e.type === "handoff"), "节点应交接报告");
  assert.ok(m.events.some((e) => e.type === "dispatch" && e.msg.includes("收到")), "派工应带上游报告");
});

ok("上下文记录：一树一账，父只读报告", () => {
  const m = E.runHeadless(E.SCENARIOS.mission, { autoApprove: true });
  const root = m.contextRecord();
  assert.equal(root.kind, "mission");
  assert.equal(Object.keys(root.nodes).length, 5);
  assert.ok(root.ledger.includes("control/batch/missions"));
  assert.ok(root.checkpoints.length >= 1);
  const node = m.contextRecord("m-impl");
  assert.equal(node.parent, root.contextId);
  assert.ok(node.loaded.includes("task-topic.md"));
  assert.ok(node.loaded.includes("topic-progress.md"));
  assert.ok(node.evidence.length >= 1);
  assert.equal(node.parentSees, "report + evidence only");
  assert.ok(node.checkpoint.includes("m-impl"));
});

ok("BH 兼容与值守：节点是普通 job，监控由 tick 驱动", () => {
  const m = E.runHeadless(E.SCENARIOS.mission, { autoApprove: true });
  const mon = m.monitorInfo();
  assert.equal(mon.mode, "scheduler tick");
  assert.ok(mon.ticks > 0);
  assert.equal(mon.watching, 0);
  assert.equal(mon.waiting, 0);
  const n = E.SCENARIOS.mission.nodes.find((x) => x.id === "m-impl");
  const links = E.bhLinks(n);
  assert.ok(links.topic.includes("/pack/topics/"));
  assert.ok(links.job.includes("/batch/jobs/"));
  assert.ok(links.runs.includes("jobId="));
});

ok("团队模板：一键应用并带来源", () => {
  assert.equal(E.TEMPLATES.length, 4);
  const plan = E.applyTemplate("mission", { requirement: "支付网关 v3 迁移，要求灰度" });
  assert.ok(plan.title.includes("版本迁移"));
  assert.ok(plan.goal.includes("支付网关 v3"));
  assert.equal(plan.template.id, "mission");
  assert.equal(plan.template.team, "研发效能");
  assert.equal(plan.template.version, "1.2");
  assert.equal(plan.nodes.length, 5);
});

ok("另外两个场景也能跑通", () => {
  for (const key of ["whitepaper", "incident"]) {
    const m = E.runHeadless(E.SCENARIOS[key], { autoApprove: true });
    assert.equal(m.status, "succeeded", key + " status=" + m.status);
  }
});

console.log(`\n${passed} tests passed`);
