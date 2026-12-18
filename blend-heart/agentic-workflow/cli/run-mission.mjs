#!/usr/bin/env node
/**
 * run-mission.mjs — 用自研薄引擎真实跑一遍「通用研发流程」。
 * 场景：跨系统需求（默认 mall-admin ↔ mall-goods 商品规格同步）。
 * 用法：
 *   node agentic-workflow/cli/run-mission.mjs --auto --fast
 *   node agentic-workflow/cli/run-mission.mjs --auto --chaos stuck   # 注入卡点自动跳过演示
 *   node agentic-workflow/cli/run-mission.mjs                        # 人工审批交互（stdin）
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { createMission } from "../lib/engine.js";
import { loadTemplate, instantiate } from "../lib/templates.js";
import { saveMission, appendEvent, saveCheckpoint } from "../lib/state.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_REQ =
  "mall-admin 与 mall-goods 商品规格同步：admin 编辑规格后 goods 5 分钟内可见，兼容老接口，可回滚";

function parseArgs(argv) {
  const a = { auto: false, fast: false, night: true, chaos: "", persist: true, req: DEFAULT_REQ, out: null, tpl: null, id: null };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--auto") a.auto = true;
    else if (x === "--fast") a.fast = true;
    else if (x === "--day") a.night = false;
    else if (x === "--chaos") a.chaos = argv[++i] || "stuck";
    else if (x === "--req") a.req = argv[++i] || a.req;
    else if (x === "--out") a.out = argv[++i];
    else if (x === "--tpl") a.tpl = argv[++i];
    else if (x === "--id") a.id = argv[++i];
    else if (x === "--no-persist") a.persist = false;
  }
  return a;
}

/** 文件系统端口：模拟各 Pack 真实执行并落盘产物；verify 走 qa-e2e 真实检查 */
function createFsPort(outRoot, log, chaos = "") {
  const state = { artifacts: new Set(), checks: {} };
  return {
    kind: "fs",
    checkAdmission(node) {
      const req = node?.admission?.requires || {};
      const missing = [];
      for (const a of req.artifacts || []) if (!state.artifacts.has(a)) missing.push("缺产物 " + a);
      const checks = Array.isArray(req.check) ? req.check : [req.check];
      for (const c of checks) if (c && !state.checks[c]) missing.push("检查未通过 " + c);
      return { ok: missing.length === 0, missing };
    },
    runNode(node, ctx = {}) {
      const dir = path.join(outRoot, node.id);
      fs.mkdirSync(dir, { recursive: true });
      const w = (f, t) => { fs.writeFileSync(path.join(dir, f), t, "utf8"); log(`  产物 → ${path.relative(outRoot, path.join(dir, f))}`); };
      const memory = {};
      let status = "success", output = "";
      switch (node.id) {
        case "research": {
          // chaos=fabricate：调研节点「臆造结论」（声称存在 specV9）；
          // v1.2 变更（exitPrompt 收紧「不得臆造」）后重跑产出正确结论 —— 卡点拦截闭环
          const fab = chaos === "fabricate" && !String(node.exitPrompt || "").includes("不得臆造");
          const content = fab
            ? `# 接口差异清单\n- 新接口存在 specV9 字段（臆造）\n- 时序：admin → goods < 5min\n`
            : `# 接口差异清单\n- storegoods 规格字段：specId/specName/items（老接口不含 specVersion）\n- 错误码：老 40001 / 新 40002\n- 时序：admin 落库 → mq 广播 → goods 消费（目标 < 5min）\n- 回滚：老接口保留读，新字段渐进开放`;
          w("diff.md", content);
          memory["调研结论"] = fab ? "臆造 specV9（缺回滚策略）" : "字段/错误码/时序差异已列明；回滚=老接口保留读";
          output = "diff.md 产出";
          break;
        }
        case "design":
          w("design.md", `# 方案设计\n- 灰度：admin 按门店白名单开新字段\n- 回滚：goods 消费端 feature flag\n- 验收口径：契约双向、5min 时序、回归通过`);
          state.artifacts.add("design.md");
          state.checks["lint"] = true;
          memory["设计摘要"] = "灰度+回滚+验收口径已定";
          output = "design.md 产出";
          break;
        case "impl":
          w("compat.ts", `// 兼容层：v1 老接口保留读；v2 新增 specVersion\nexport const compatV2 = (spec) => ({ ...spec, specVersion: spec.specVersion ?? 1 });`);
          state.artifacts.add("design.md"); // impl 准入用（design 已产）
          state.checks["lint"] = true;
          memory["实现摘要"] = "compat.ts 已落盘，lint 通过";
          output = "compat.ts 产出";
          break;
        case "verify": {
          const design = fs.existsSync(path.join(outRoot, "design", "design.md"));
          const compat = fs.readFileSync(path.join(outRoot, "impl", "compat.ts"), "utf8");
          // 验收口径卡点：调研结论必须含回滚策略且不得有臆造字段
          const diff = fs.readFileSync(path.join(outRoot, "research", "diff.md"), "utf8");
          const pass = design && compat.includes("compatV2") && compat.includes("specVersion") && diff.includes("回滚") && !diff.includes("specV9");
          const fails = [];
          if (!diff.includes("回滚")) fails.push("调研结论缺回滚策略");
          if (diff.includes("specV9")) fails.push("调研结论含臆造字段 specV9");
          w("report.md", `# 验证报告\n- 契约检查：${pass ? "pass" : "fail"}\n- 回归：${pass ? "pass" : "fail"}\n- 端到端：${pass ? "pass（5min 内可见）" : "fail"}\n- 未决项：无\n${fails.length ? "- 卡点拦截：" + fails.join("；") : ""}`);
          status = pass ? "success" : "failed";
          output = pass ? "qa-e2e 全部通过" : "qa-e2e 发现失败：" + fails.join("；");
          memory["验证结论"] = pass ? "pass：契约/回归/端到端通过" : "fail：" + fails.join("；");
          break;
        }
        case "retro":
          w("retro.md", `# 复盘\n- 决策：兼容层 compatV2 + 消费端 flag\n- 未决项：门店白名单由运营维护\n- 沉淀：rd-5step 模板可复用`);
          output = "retro.md 产出";
          break;
        default:
          w(node.id + ".md", node.prompt || "");
          output = node.id + " 完成";
      }
      for (const e of node.evidence || []) state.artifacts.add(e.split("/").pop());
      return { status, output, evidence: node.evidence || [], tokens: { research: 8, design: 28, impl: 14, verify: 6, retro: 2 }[node.id] || 5, memory };
    },
    openRunUrl(node, missionId) {
      return `http://127.0.0.1:8787/batch/runs?jobId=job-${encodeURIComponent(node.id)}&mission=${encodeURIComponent(missionId)}`;
    },
  };
}

const NIGHT_NOW = () => new Date("2026-12-15T12:00:00Z"); // 北京 20:00

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const tplFile = a.tpl || path.join(__dirname, "..", "templates", "missions", "rd-5step.yaml");
  const tpl = loadTemplate(tplFile);
  const plan = instantiate(tpl, { requirement: a.req });

  // 场景注入：实现节点第一次故意失败（验证重试）；可选 chaos=stuck 注入卡点节点
  plan.nodes.find((n) => n.id === "impl").failOnce = true;
  plan.nodes.find((n) => n.id === "verify").canAsk = "never";
  if (a.chaos === "stuck") {
    const retroIdx = plan.nodes.findIndex((n) => n.id === "retro");
    plan.nodes.splice(retroIdx, 0, {
      id: "sync-doc", name: "文档同步", kind: "script", pack: "core", depends: ["verify"],
      simMs: 1e18, canAsk: "never", autoSkipOnStuck: { afterMin: 0.5, maxSkip: 1 }, stuckAfterMin: 0.2,
      memoryWrite: [],
    });
    plan.nodes.find((n) => n.id === "retro").depends = ["sync-doc"];
  }

  const outRoot = a.out || path.resolve(__dirname, "..", "..", "..", "design-docs", "superagent-sim", plan.id);
  const log = (s) => console.log("  " + s);
  const port = createFsPort(outRoot, log, a.chaos);

  const m = createMission(plan, {
    id: a.id || plan.id,
    port,
    autoApprove: a.auto,
    minPerMs: a.fast ? 0.01 : 0.001, // fast：1s = 10 模拟分钟
    onStuck: a.auto ? "autoSkip" : "ask",
    persist: a.persist,
    persistEvents: (id, e) => { try { appendEvent(id, e); } catch { /* 忽略持久化错误 */ } },
  });

  const now = () => (a.night ? NIGHT_NOW() : new Date());
  const dt = a.fast ? 200 : 1000;

  console.log("Mission:", m.id);
  console.log("需求:", a.req);
  console.log("模板:", tpl.id, "·", tpl.version, "· 节点", plan.nodes.length, "个");
  console.log("产物目录:", outRoot);
  console.log("模式:", a.auto ? "自动审批" : "人工审批", "|", a.night ? "夜间窗口" : "当前时间", "|", a.chaos ? "chaos=" + a.chaos : "无注入");
  console.log("");

  m.start();
  if (a.persist) saveMission(m);

  const rl = a.auto ? null : readline.createInterface({ input: process.stdin, output: process.stdout });
  let lastEventIdx = 0;

  const handleAttention = async () => {
    for (const att of m.attentions.slice()) {
      const n = m.nodes[att.nodeId];
      if (a.auto) {
        if (att.kind === "approval") { m.approve(att.nodeId, "自动通过（--auto）"); console.log("  [自动] 审批通过 " + att.nodeId); }
        else if (att.kind === "gate") { m.approve(att.nodeId, "通过"); console.log("  [自动] 闸门通过 " + att.nodeId); }
        else if (att.kind === "stuck") { m.skip(att.nodeId, "自动跳过（--auto）"); console.log("  [自动] 卡点跳过 " + att.nodeId); }
      } else {
        console.log(`\n  ⚠ 需要人工: [${att.kind}] ${att.question}`);
        if (rl) {
          const ans = await new Promise((res) => rl.question("  approve <nodeId> | skip <nodeId> | reject <nodeId> > ", res));
          const [cmd, id] = ans.trim().split(/\s+/);
          if (cmd === "approve") m.approve(id || att.nodeId);
          else if (cmd === "skip") m.skip(id || att.nodeId, "人工跳过");
          else if (cmd === "reject") m.reject(id || att.nodeId, "人工驳回");
        }
      }
    }
  };

  const autoRetry = () => {
    for (const n of Object.values(m.nodes)) {
      if (n.status === "failed" && n.failOnce && n.attempt < (n.maxAttempts ?? 3)) {
        m.retry(n.id);
        console.log("  [自动] 重试 " + n.id + "（第 " + n.attempt + " 次）");
      }
    }
  };

  let guard = 0;
  while (!["succeeded", "failed", "cancelled"].includes(m.status) && guard++ < 5000) {
    m.tick(dt, now());
    autoRetry();
    await handleAttention();
    if (a.persist) saveMission(m);
    if (guard % 10 === 0) await new Promise((r) => setTimeout(r, 10)); // 让出事件循环
  }

  // 异常注入 fabricate 的人工恢复演示：管家归因 → 变更 research prompt（v1.2 收紧）→ 回退重跑
  if (m.status !== "succeeded" && a.auto && a.chaos === "fabricate" && !m.fabricateRecovered) {
    m.fabricateRecovered = true;
    const { attributeFailure } = await import("../lib/butler.js");
    const diag = attributeFailure(m.state());
    console.log("\n== 管家归因（融融管家）==");
    for (const s of diag.suggestions) console.log(`  [${s.nodeId || "mission"}] ${s.reason} → ${s.options.join("/")}`);
    console.log("人工处置：变更 research 出点提示词（v1.2：无差异不得臆造）→ 回退重跑 research 及下游");
    const r1 = m.changeNode("research", { exitPrompt: "对照验收口径自检：无差异写『差异为空』，不得臆造字段；必须明确回滚策略。" }, { by: "人工", reason: "臆造结论被 qa-e2e 卡点拦截" });
    if (r1.ok) {
      m.rewind("research");
      let g2 = 0;
      while (!["succeeded", "failed", "cancelled"].includes(m.status) && g2++ < 5000) {
        m.tick(dt, now());
        autoRetry();
        await handleAttention();
        if (g2 % 10 === 0) await new Promise((r) => setTimeout(r, 10));
      }
    }
  }

  if (a.persist) { saveCheckpoint(m.id, m.state()); }
  if (rl) rl.close();

  console.log("");
  console.log("== 结果 ==");
  console.log("状态:", m.status, "| 模拟时钟:", m.clockMin, "min | Token:", m.tokens + "k");
  for (const n of Object.values(m.nodes)) {
    console.log(`  ${n.id.padEnd(12)} ${n.status.padEnd(15)} attempt=${n.attempt}${n.skippedReason ? " · " + n.skippedReason : ""}`);
  }
  console.log("跨节点记忆:", JSON.stringify(m.memory, null, 1));
  const ev = m.events.map((e) => `${e.clock}m [${e.kind}] ${e.msg}`).slice(-12);
  console.log("事件尾迹:\n  " + ev.join("\n  "));
  console.log("");
  console.log("产出物清单:", fs.existsSync(outRoot) ? fs.readdirSync(outRoot, { withFileTypes: true }).map((d) => d.name).join(", ") : "无");
  console.log("运行过程深链:", port.openRunUrl(plan.nodes[0], m.id));

  if (m.status === "succeeded") console.log("EXIT_OK");
  else {
    const progressed = Object.values(m.nodes).some((n) => !["pending", "scheduled", "waiting_window"].includes(n.status));
    if (!progressed) {
      console.log("EXIT_WAIT（全部节点在等待可执行时间段/到点，属正常挂起，非失败）");
      process.exitCode = 2;
    } else {
      console.log("EXIT_FAIL");
      process.exitCode = 1;
    }
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
