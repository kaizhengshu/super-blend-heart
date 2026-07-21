#!/usr/bin/env node
/**
 * 从 bh-dev-assist 入口模拟一条完整跨系统需求的 I/O 与门禁流转。
 * 不写业务仓；在 design-docs 下建临时 topic，跑完清理（可用 --keep）。
 *
 *   cd blend-heart && node verification/scripts/sim-bh-dev-assist-cross-system-io.mjs
 *   node verification/scripts/sim-bh-dev-assist-cross-system-io.mjs --keep
 *   node verification/scripts/sim-bh-dev-assist-cross-system-io.mjs --audit-only merchant-crud
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTopicStageManager } from "../../.opencode/lib/bh-dev-runtime/topic-stage-manager.js";
import {
  CONTRACT_FILE,
  initTopic,
  resolveTopicDir,
} from "../../.opencode/lib/bh-topic-contract-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const KEEP = process.argv.includes("--keep");
const auditOnlyIdx = process.argv.indexOf("--audit-only");
const AUDIT_TOPIC =
  auditOnlyIdx >= 0 ? process.argv[auditOnlyIdx + 1] : null;

const SYSTEMS = ["mall-admin", "mallgoods", "mallstock"];
const TOPIC = `_sim-cross-io-${Date.now()}`;

/** @type {Array<{step: string, agent: string, stage: string, input: string[], output: string[], gate: string, ok: boolean, note: string}>} */
const TRACE = [];
/** @type {Array<{id: string, severity: string, detail: string}>} */
const FINDINGS = [];

function push(step, agent, stage, input, output, gate, ok, note) {
  TRACE.push({ step, agent, stage, input, output, gate, ok, note });
  if (!ok) {
    FINDINGS.push({
      id: `T${TRACE.length}`,
      severity: "fail",
      detail: `${step}: ${note}`,
    });
  }
}

function exists(dir, rel) {
  return fs.existsSync(path.join(dir, rel));
}

function write(dir, rel, body) {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body, "utf8");
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function auditTopic(topicName, label) {
  const mgr = createTopicStageManager(ROOT);
  const dir = resolveTopicDir(ROOT, "bh-dev-assist", topicName);
  if (!dir || !fs.existsSync(dir)) {
    FINDINGS.push({
      id: `A-${topicName}`,
      severity: "fail",
      detail: `${label}: 题目录不存在`,
    });
    return null;
  }
  const status = mgr.readStatus(dir);
  const artifacts = mgr.assertTopicArtifacts(dir, status);
  const planTodos = mgr.planHasTodos(dir);
  const start = mgr.ensureStartWork({ topic: topicName });

  const expectedRoot = [
    CONTRACT_FILE,
    "clarify.md",
    "spec.md",
    "plan.md",
    "agent_status.json",
  ];
  const missingRoot = expectedRoot.filter((f) => !exists(dir, f));
  const systems = mgr.resolveTopicSystems(dir, status);
  const missingSpecs = systems.filter((id) => !exists(dir, `specs/${id}.md`));
  const missingPlans = systems.filter((id) => !exists(dir, `plans/${id}.md`));

  return {
    topic: topicName,
    dir,
    label,
    stage: status?.stage ?? null,
    systems,
    missingRoot,
    missingSpecs,
    missingPlans,
    artifacts,
    planTodos,
    startOk: start.ok,
    startError: start.ok ? null : start.error,
    hasFeedback: exists(dir, "feedback.md"),
    hasHandoff: exists(dir, "handoff.md"),
    hasValidation: exists(dir, "validation-report.md"),
  };
}

function simulateHappyPath() {
  const mgr = createTopicStageManager(ROOT);

  // --- S0 入口 bh-dev-assist ---
  push(
    "S0 入口",
    "bh-dev-assist",
    "—",
    ["人需求（跨三仓）", "packs active=bh-dev-assist"],
    ["bh-topic-init", "bh_runtime_ensure_role → bh-plan"],
    "未确认澄清前不改业务码",
    true,
    "薄壳只安顿+切角色",
  );

  let init;
  try {
    init = initTopic(ROOT, {
      workflow: "bh-dev-assist",
      topic: TOPIC,
      system_ids: SYSTEMS,
      mode: "new",
      intensity: "full",
      summary: "商户 CRUD：后管页面 + 商品服务 + 库存服务契约对齐",
      force: true,
    });
  } catch (e) {
    push(
      "S0 开题",
      "bh-dev-assist",
      "align",
      ["topic", "system_ids"],
      [CONTRACT_FILE, "agent_status.json"],
      "initTopic",
      false,
      e instanceof Error ? e.message : String(e),
    );
    return null;
  }
  const dir = init.dir;
  const status0 = mgr.readStatus(dir);
  push(
    "S0 开题",
    "bh-dev-assist",
    status0?.stage || "align",
    ["--workflow bh-dev-assist", `--topic ${TOPIC}`, `--system-ids ${SYSTEMS.join(",")}`],
    [CONTRACT_FILE, "agent_status.json", "clarify.md?", "plan.md?"],
    "init 成功",
    Boolean(status0),
    `dir=${dir}`,
  );

  // ensure_role would switch to bh-plan
  const roleAlign = mgr.roleForStage(status0?.stage);
  push(
    "S0 ensure_role",
    "bh-dev-assist→bh-plan",
    status0?.stage || "align",
    ["agent_status.stage"],
    [`next_agent=${roleAlign}`],
    "PLAN_STAGES → bh-plan",
    roleAlign === "bh-plan",
    roleAlign === "bh-plan" ? "正确切到规划" : `误切到 ${roleAlign}`,
  );

  // --- S1 researcher ---
  write(
    dir,
    "clarify.md",
    `# 需求澄清 · ${TOPIC}

## 问题与目标

- 后管支持商户 CRUD；goods/stock 提供一致契约

## 非目标

- 不改支付

## 现状 / 历史要点（改已有能力时必填）

- 三仓已有商户相关表，需对齐字段

## 涉及系统 ID

- mall-admin
- mallgoods
- mallstock

## 开放问题（已关闭的划掉）

- ~~字段命名~~ 已确认用 merchantCode

## 人确认

- [ ] 澄清完成，可写规格
`,
  );
  push(
    "S1 澄清",
    "bh-worker-researcher",
    "align|plan",
    ["task-topic.md", "base-index/地图", "AGENTS.md", "capabilities.research"],
    ["clarify.md（人确认未勾）"],
    "人确认前禁止 [x]",
    exists(dir, "clarify.md") &&
      !/##\s*人确认[\s\S]*?-\s*\[[xX]\]/.test(
        fs.readFileSync(path.join(dir, "clarify.md"), "utf8"),
      ),
    "草稿已落盘，等人确认",
  );

  // Gate: analysis before confirm should be refused by process (we simulate)
  const artBefore = mgr.assertTopicArtifacts(dir);
  push(
    "S1b 未确认门禁",
    "bh-plan",
    "align",
    ["clarify.md"],
    ["禁止派 analysis"],
    "人确认硬门",
    !artBefore.ok &&
      artBefore.errors.some((e) => e.includes("人确认")),
    artBefore.errors.join("; ") || "应拒绝写规格",
  );

  // Human confirms
  write(
    dir,
    "clarify.md",
    fs
      .readFileSync(path.join(dir, "clarify.md"), "utf8")
      .replace("- [ ] 澄清完成，可写规格", "- [x] 澄清完成，可写规格"),
  );
  mgr.writeStatus(dir, { stage: "plan", next_agent: "bh-plan", systems: SYSTEMS });
  push(
    "S1c 人确认",
    "人 + bh-plan",
    "plan",
    ["口头/文字「确认」"],
    ["clarify.md ## 人确认 [x]", "stage=plan"],
    "仅人点头后勾选",
    /-\s*\[[xX]\]/.test(fs.readFileSync(path.join(dir, "clarify.md"), "utf8")),
    "可派 analysis",
  );

  // --- S2 analysis ---
  write(
    dir,
    "spec.md",
    `# 总规格 · ${TOPIC}

## 范围 / 非目标

- 范围：商户 CRUD 跨三仓
- 非目标：支付

## 跨系统契约

- merchantCode 全局唯一；admin → goods → stock

## 分规格索引

| 系统 | 分规格 |
|------|--------|
| mall-admin | specs/mall-admin.md |
| mallgoods | specs/mallgoods.md |
| mallstock | specs/mallstock.md |

## 可测验收

- [ ] V1 后管可增删改查商户
- [ ] V2 goods/stock 契约一致
`,
  );
  for (const id of SYSTEMS) {
    write(
      dir,
      `specs/${id}.md`,
      `# 分规格 · ${id}\n\n## 行为\n\n- 本仓商户相关 API/页面按契约实现\n`,
    );
  }
  const specsOk = SYSTEMS.every((id) => exists(dir, `specs/${id}.md`));
  push(
    "S2 规格",
    "bh-worker-analysis",
    "plan",
    ["clarify.md（已确认）", "capabilities.design"],
    ["spec.md", ...SYSTEMS.map((id) => `specs/${id}.md`)],
    "N 系统 → N 分规格",
    specsOk && exists(dir, "spec.md"),
    specsOk ? "总分规格齐全" : "缺分规格",
  );

  // --- S3 plan ---
  const todoLines = SYSTEMS.flatMap((id, i) => [
    `- [ ] ${i * 2 + 1}. [${id}] 对照分规格实现`,
    `- [ ] ${i * 2 + 2}. [${id}] 单测/自检`,
  ]);
  write(
    dir,
    "plan.md",
    `# 计划 · ${TOPIC}

## 目标

- 商户 CRUD 跨三仓可验收

## 系统与依赖

1. mallgoods / mallstock（契约）
2. mall-admin（FE）

## 待办

${todoLines.join("\n")}

## 验收波

- [ ] V1. 后管主路径
- [ ] V2. 契约一致
`,
  );
  for (const id of SYSTEMS) {
    write(
      dir,
      `plans/${id}.md`,
      `# 分计划 · ${id}\n\n## 改动面\n\n- CRUD\n\n## 必读\n\n- specs/${id}.md\n- AGENTS.md\n`,
    );
  }
  mgr.writeStatus(dir, { stage: "plan", systems: SYSTEMS });
  const plansOk = SYSTEMS.every((id) => exists(dir, `plans/${id}.md`));
  push(
    "S3 薄计划",
    "bh-plan",
    "plan",
    ["spec.md", "specs/", "capabilities"],
    ["plan.md（## 待办）", ...SYSTEMS.map((id) => `plans/${id}.md`)],
    "N 系统 → N 分计划 + 可勾选待办",
    plansOk && mgr.planHasTodos(dir),
    plansOk && mgr.planHasTodos(dir) ? "计划齐全" : "计划不齐",
  );

  // Start-work before approve must fail
  const earlyStart = mgr.ensureStartWork({ topic: TOPIC });
  push(
    "S3b 未批准开工",
    "bh_runtime_start_work",
    "plan",
    ["plan.md", "artifacts"],
    ["拒绝"],
    "须 approved",
    earlyStart.ok === false,
    earlyStart.error?.split("\n")[0] || "应拒绝",
  );

  // --- S4 approve ---
  mgr.writeStatus(dir, { stage: "approved", next_agent: "bh-plan" });
  const artOk = mgr.assertTopicArtifacts(dir);
  push(
    "S4 人批准",
    "人 + bh-plan",
    "approved",
    ["plan.md", "spec.md", "分规格/分计划"],
    ["stage=approved"],
    "human_approve_plan",
    artOk.ok,
    artOk.ok ? "产物完整，可提醒 /bh-start-work" : artOk.errors.concat(artOk.missing).join("; "),
  );

  // --- S5 start-work ---
  const started = mgr.ensureStartWork({ topic: TOPIC });
  push(
    "S5 开工",
    "bh-build ← /bh-start-work",
    "execute",
    ["approved", "完整产物"],
    ["stage=execute", "next_agent=bh-build"],
    "assertTopicArtifacts + plan 待办",
    started.ok === true && started.status?.stage === "execute",
    started.ok ? "进入执行" : started.error,
  );

  // --- S6 execute (simulate dispatch I/O, no real code) ---
  for (const id of SYSTEMS) {
    push(
      `S6 执行 ${id}`,
      id === "mall-admin" ? "bh-worker-frontend" : "bh-worker-backend",
      "execute",
      [
        "spec.md",
        `specs/${id}.md`,
        `plans/${id}.md`,
        "AGENTS.md",
        `system_id=${id}`,
      ],
      ["repo_code（模拟跳过）", "short_conclusion"],
      "一工一系统；禁 task 树",
      true,
      "capabilities backend|frontend I/O 对齐",
    );
  }
  push(
    "S6b 网关/单测",
    "bh-worker-gateway + bh-worker-unittest",
    "execute",
    ["spec.md", "specs/<id>", "system_id"],
    ["stub_or_tests", "short_conclusion"],
    "gateway optional",
    true,
    "capabilities.gateway_test",
  );

  // Mark todos done + verify
  let planText = fs.readFileSync(path.join(dir, "plan.md"), "utf8");
  planText = planText.replaceAll("- [ ]", "- [x]");
  write(dir, "plan.md", planText);
  mgr.writeStatus(dir, {
    stage: "verify",
    next_agent: "bh-build",
    active_system: null,
  });
  write(
    dir,
    "validation-report.md",
    `# 验收 · ${TOPIC}\n\n| 项 | 结果 |\n|----|------|\n| V1 | 通过（模拟） |\n| V2 | 通过（模拟） |\n`,
  );
  push(
    "S7 验收",
    "bh-worker-validation",
    "verify",
    ["spec.md", "specs/", "plan ## 验收波"],
    ["validation-report.md", "short_conclusion"],
    "对照规格；不写交付报告",
    exists(dir, "validation-report.md"),
    "capabilities.validate",
  );

  mgr.writeStatus(dir, { stage: "deliver", next_agent: "bh-build" });
  write(dir, "feedback.md", `# 反馈 · ${TOPIC}\n\n- 模拟交付完成\n`);
  write(dir, "handoff.md", `# 交接 · ${TOPIC}\n\n- 三仓已模拟验收\n`);
  mgr.writeStatus(dir, { stage: "done", next_agent: "bh-build" });
  push(
    "S8 交付",
    "bh-build",
    "deliver→done",
    ["validation 结论"],
    ["feedback.md", "handoff.md", "stage=done"],
    "deliver 由 build，无 report 工人",
    exists(dir, "feedback.md") && exists(dir, "handoff.md"),
    "收口完整",
  );

  // Role mapping check at end
  const roleDone = mgr.roleForStage("done");
  push(
    "S8b 终态角色",
    "bh_runtime_ensure_role",
    "done",
    ["stage=done"],
    [`agent=${roleDone}`],
    "BUILD_STAGES 含 done → bh-build",
    roleDone === "bh-build",
    `roleForStage(done)=${roleDone}`,
  );

  return dir;
}

function printReport(simDir, merchantAudit) {
  const lines = [];
  lines.push("# bh-dev-assist 跨系统 I/O 流转模拟报告");
  lines.push("");
  lines.push(`生成：${new Date().toISOString()}`);
  lines.push(`模拟题：${TOPIC}`);
  if (simDir) lines.push(`目录：${simDir}`);
  lines.push("");
  lines.push("## 流转轨迹");
  lines.push("");
  lines.push("| 步骤 | Agent | stage | 门禁 | 结果 | 说明 |");
  lines.push("|------|-------|-------|------|------|------|");
  for (const t of TRACE) {
    lines.push(
      `| ${t.step} | ${t.agent} | ${t.stage} | ${t.gate} | ${t.ok ? "OK" : "FAIL"} | ${t.note.replace(/\|/g, "/")} |`,
    );
  }
  lines.push("");
  lines.push("## 逐步 I/O（摘要）");
  lines.push("");
  for (const t of TRACE) {
    lines.push(`### ${t.step}`);
    lines.push(`- **入**：${t.input.join(" · ")}`);
    lines.push(`- **出**：${t.output.join(" · ")}`);
    lines.push("");
  }

  if (merchantAudit) {
    lines.push("## 对照：merchant-crud 实盘审计");
    lines.push("");
    lines.push(`- stage: \`${merchantAudit.stage}\``);
    lines.push(`- systems: ${merchantAudit.systems.join(", ") || "(无)"}`);
    lines.push(
      `- 缺根文件: ${merchantAudit.missingRoot.length ? merchantAudit.missingRoot.join(", ") : "无"}`,
    );
    lines.push(
      `- 缺分规格: ${merchantAudit.missingSpecs.length ? merchantAudit.missingSpecs.join(", ") : "无"}`,
    );
    lines.push(
      `- 缺分计划: ${merchantAudit.missingPlans.length ? merchantAudit.missingPlans.join(", ") : "无"}`,
    );
    lines.push(
      `- assertTopicArtifacts: ${merchantAudit.artifacts.ok ? "OK" : "FAIL"}`,
    );
    if (!merchantAudit.artifacts.ok) {
      for (const e of merchantAudit.artifacts.errors) lines.push(`  - ${e}`);
      for (const m of merchantAudit.artifacts.missing) lines.push(`  - 缺 ${m}`);
    }
    lines.push(`- plan 待办: ${merchantAudit.planTodos ? "有" : "无"}`);
    lines.push(
      `- ensureStartWork: ${merchantAudit.startOk ? "OK" : "拒绝（预期若未批准/未确认）"}`,
    );
    if (merchantAudit.startError) {
      lines.push("```");
      lines.push(merchantAudit.startError);
      lines.push("```");
    }
    lines.push(
      `- deliver 产物: feedback=${merchantAudit.hasFeedback} handoff=${merchantAudit.hasHandoff} validation=${merchantAudit.hasValidation}`,
    );
    lines.push("");

    if (merchantAudit.stage === "align" || merchantAudit.stage === "plan") {
      FINDINGS.push({
        id: "M1",
        severity: "info",
        detail:
          "merchant-crud 仍在规划期：规格/分计划已齐，但澄清未勾选、stage 未到 approved——与门禁设计一致，不能开工。",
      });
    }
    if (!merchantAudit.artifacts.ok) {
      FINDINGS.push({
        id: "M2",
        severity: "warn",
        detail: `merchant-crud 产物门禁未过：${merchantAudit.artifacts.errors.join("; ") || merchantAudit.artifacts.missing.join(", ")}`,
      });
    }
  }

  lines.push("## 发现");
  lines.push("");
  if (!FINDINGS.length) {
    lines.push("- 无：模拟路径门禁与 I/O 对齐 capabilities / runtime。");
  } else {
    for (const f of FINDINGS) {
      lines.push(`- **[${f.severity}]** ${f.id}: ${f.detail}`);
    }
  }
  lines.push("");
  const failed = TRACE.filter((t) => !t.ok).length;
  lines.push(
    `## 结论\n\n模拟步骤 ${TRACE.length}，失败 ${failed}；发现 ${FINDINGS.length} 条。`,
  );

  const reportPath = path.join(
    ROOT,
    "../design-docs/_sim-runs",
    "2026-07-21-cross-system-io",
    "REPORT.md",
  );
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${lines.join("\n")}\n`, "utf8");
  console.log(lines.join("\n"));
  console.log(`\n报告已写：${reportPath}`);
  return { reportPath, failed };
}

function rmrf(dir) {
  if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

let simDir = null;
try {
  const merchantAudit = auditTopic("merchant-crud", "实盘 merchant-crud");

  if (AUDIT_TOPIC) {
    const a = auditTopic(AUDIT_TOPIC, `审计 ${AUDIT_TOPIC}`);
    printReport(null, a);
    process.exit(a && a.artifacts?.ok && a.stage === "done" ? 0 : 1);
  }

  simDir = simulateHappyPath();
  const { failed } = printReport(simDir, merchantAudit);
  if (!KEEP && simDir) rmrf(simDir);
  process.exit(failed ? 1 : 0);
} catch (e) {
  console.error(e);
  if (!KEEP && simDir) rmrf(simDir);
  process.exit(1);
}
