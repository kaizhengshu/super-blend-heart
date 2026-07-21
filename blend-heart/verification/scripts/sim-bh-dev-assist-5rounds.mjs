/**
 * @deprecated 请用 sim-opencode-10-febe-sdd.mjs。本脚本仍写旧阶段产物名，勿作 SDD 回归。
 *
 * 5 轮大型跨系统开发全套产物模拟（bh-dev-assist）
 * 产出：design-docs/bh-dev-assist/_sim-runs/<date>/ + 各 topic 全套文件
 * 并写 REPORT.md 对照计划查卡点
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBhDevAssistConfig } from "../../.opencode/lib/bh-dev-assist-config.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BH = path.resolve(__dirname, "../..");
const OUT_ROOT = path.resolve(BH, "../design-docs/bh-dev-assist");
const stamp = "2026-07-20-dev-assist-5rounds";
const SIM = path.join(OUT_ROOT, "_sim-runs", stamp);

const SCENARIOS = [
  {
    n: 1,
    topic: "order-timeout-cross",
    title: "订单超时联动库存与支付回滚",
    systems: ["mall-order", "mall-inventory", "pay-gateway"],
    mode: "modify",
    summary: "下单超时后库存预占释放、支付单关闭；三仓契约对齐",
  },
  {
    n: 2,
    topic: "member-coupon-bff",
    title: "会员券核销经 BFF 聚合",
    systems: ["member-center", "promo-coupon", "mall-bff"],
    mode: "new",
    summary: "新核销接口；BFF 聚合券状态；前端不直连券服务",
  },
  {
    n: 3,
    topic: "search-price-sync",
    title: "搜索价与商品中心价格同步",
    systems: ["goods-center", "search-service", "price-engine"],
    mode: "modify",
    summary: "改价事件驱动搜索索引；失败重试与对账",
  },
  {
    n: 4,
    topic: "aftersale-refund-chain",
    title: "售后仅退款全链路",
    systems: ["aftersale", "mall-order", "pay-gateway", "mall-inventory"],
    mode: "new",
    summary: "仅退款状态机；回滚库存；支付退款幂等",
  },
  {
    n: 5,
    topic: "ops-audit-trace",
    title: "运营审计 Trace 跨仓贯通",
    systems: ["ops-portal", "mall-order", "member-center", "audit-log"],
    mode: "modify",
    summary: "统一 traceId；审计查询；敏感字段脱敏",
  },
];

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function write(p, body) {
  ensureDir(path.dirname(p));
  fs.writeFileSync(p, body, "utf8");
}

function taskId(sc) {
  return `bhda-${stamp}-r${String(sc.n).padStart(2, "0")}`;
}

function buildTopic(sc) {
  const dir = path.join(OUT_ROOT, sc.topic);
  const tid = taskId(sc);
  ensureDir(path.join(dir, "plans"));

  write(
    path.join(dir, "task-topic.md"),
    `---
task_id: ${tid}
workflow: bh-dev-assist
topic: ${sc.topic}
system_ids:
${sc.systems.map((s) => `  - ${s}`).join("\n")}
mode: ${sc.mode}
intensity: full
sensitivity: normal
contract_version: 1
locked: true
---

# ${sc.title}

${sc.summary}
`,
  );

  write(
    path.join(dir, "plan.md"),
    `# 总计划 · ${sc.title}

## 目标
- ${sc.summary}
- 跨仓契约可测、可交接

## 非目标
- 不改无关营销玩法
- 不做一次性全库扫描脚本上线

## 涉及系统

| 系统 ID | 一句话 | 分计划 |
|---------|--------|--------|
${sc.systems.map((s) => `| ${s} | 见分计划 | [plans/${s}.md](./plans/${s}.md) |`).join("\n")}

## 依赖顺序
${sc.systems.map((s, i) => `${i + 1}. ${s}`).join("\n")}

## 接口 / 契约要点
- 统一错误码与幂等键
- 跨仓调用带 traceId

## 总验收
- [ ] 主路径联调通过
- [ ] 失败回滚可验证
- [ ] 交接文档齐全

## 风险
- 契约漂移；超时窗口不一致

## 当前指针
- stage: s9_delivery
- active_system: ${sc.systems[sc.systems.length - 1]}
- 下一步: 结案 / 可 handoff
`,
  );

  for (const sys of sc.systems) {
    write(
      path.join(dir, "plans", `${sys}.md`),
      `# 分系统计划 · ${sys}

## 本系统目标
- 支撑「${sc.title}」在本仓落地

## 改动面
- 服务层 / 接口层（模拟）

## 接口
- 入参 / 出参与错误码对齐总计划

## 开工前必读
- 公司栈约定索引：docs/stacks/java/README.md（若 Java；按表只读命中单文件）
- 仓 AGENTS.md（若有）
- 总计划：../plan.md

## 单系统验收
- [ ] 单测绿
- [ ] 与上下游契约对齐

## 依赖与阻塞
- 依赖：依赖链上前序系统
- 被依赖：后续系统
`,
    );
  }

  write(
    path.join(dir, "agent_status.json"),
    JSON.stringify(
      {
        workflow: "bh-dev-assist",
        topic: sc.topic,
        task_id: tid,
        stage: "s9_delivery",
        mode: sc.mode,
        active_system: sc.systems[sc.systems.length - 1],
        systems: sc.systems,
        rollback: { s2_to_s1: 0, s4_to_s3: 0, s8_retry: 0 },
        next_agent: "bh-build",
        notes: ["sim full-pack round", sc.summary],
      },
      null,
      2,
    ),
  );

  const stages = [
    ["requirement-research-result.md", `# 需求研究 · ${sc.title}\n\n${sc.summary}\n\n系统：${sc.systems.join(", ")}\n`],
    ["demo.html", `<!doctype html><meta charset=utf-8><title>${sc.title}</title><h1>${sc.title}</h1><p>${sc.summary}</p>`],
    ["design.md", `# 设计 · ${sc.title}\n\n## 方案\n总分计划驱动；一系统一工。\n\n## 跨仓影响\n${sc.systems.join(" → ")}\n`],
    ["test-cases.md", `# 用例 · ${sc.title}\n\n- 主路径\n- 超时\n- 幂等重试\n`],
    ["design-index.md", `# 设计索引 · ${sc.topic}\n\n- design.md\n- test-cases.md\n- plans/*\n`],
    ["feature-list.md", `# 功能点 · ${sc.topic}\n\n| FP | 系统 | 说明 |\n|----|------|------|\n${sc.systems.map((s, i) => `| FP-${i + 1} | ${s} | 本仓改动 |`).join("\n")}\n`],
    ["workflow.json", JSON.stringify({ topic: sc.topic, systems: sc.systems, mode: sc.mode }, null, 2)],
    ["s6-coding-handoff.md", `# S6 编码交接 · ${sc.topic}\n\n已按一工一系统推进；细节见各仓（模拟）。\n`],
    ["validation-report.md", `# 验证 · ${sc.topic}\n\n- 主路径：通过（模拟）\n- 回滚：通过（模拟）\n`],
    ["delivery-report.md", `# 交付 · ${sc.title}\n\n- pack: bh-dev-assist\n- task_id: ${tid}\n- systems: ${sc.systems.join(", ")}\n`],
    ["feedback.md", `# 反馈 · ${sc.topic}\n\n模拟轮次 ${sc.n}：流程可走通。\n`],
    ["handoff.md", `# 交接 · ${sc.topic}\n\n- stage: s9_delivery\n- active_system: ${sc.systems.at(-1)}\n- 未决：无（模拟结案）\n- 产物根：design-docs/bh-dev-assist/${sc.topic}/\n`],
  ];

  if (sc.mode === "modify") {
    stages.push(["history.md", `# 历史 · ${sc.topic}\n\n相关历史变更面（模拟）。\n`]);
    stages.push(["history-change.md", `# 历史变更 HTML 说明 · ${sc.topic}\n\n（模拟）\n`]);
  }

  for (const [name, body] of stages) write(path.join(dir, name), body);
  return { dir, tid };
}

function checkFlowIssues(cfg) {
  const issues = [];
  const checks = [
    {
      id: "config-ssot",
      ok: fs.existsSync(path.join(BH, "config/bh-dev-assist.yaml")),
      msg: "能力配置单文件存在",
    },
    {
      id: "loader",
      ok: fs.existsSync(path.join(BH, ".opencode/lib/bh-dev-assist-config.mjs")),
      msg: "config loader 存在",
    },
    {
      id: "commands",
      ok: ["bh-start-work", "bh-stop", "bh-handoff"].every((c) =>
        fs.existsSync(path.join(BH, `.opencode/commands/${c}.md`)),
      ),
      msg: "开工/停止/交接命令齐全",
    },
    {
      id: "human-voice",
      ok: (() => {
        const text = fs.readFileSync(
          path.join(BH, ".opencode/agents/bh-dev-assist.md"),
          "utf8",
        );
        return text.includes("说人话") || text.includes("用人话");
      })(),
      msg: "入口 agent 强调说人话/用人话",
    },
    {
      id: "no-dev-orch-module",
      ok: !fs.existsSync(path.join(BH, "modules/dev-orch")),
      msg: "modules/dev-orch 已删除",
    },
    {
      id: "compaction-default-on",
      ok: cfg.features?.compaction_preserve?.enabled === true,
      msg: "防压缩默认开",
    },
    {
      id: "no-dead-feature-flags",
      ok:
        cfg.features?.goal === undefined &&
        cfg.features?.ultrawork === undefined &&
        cfg.features?.team === undefined &&
        cfg.features?.thin_delegate === undefined &&
        cfg.features?.handoff === undefined,
      msg: "yaml 无未接线假开关（goal/ultrawork/team/thin_delegate/handoff）",
    },
  ];

  // UX friction from sim perspective
  const friction = [
    {
      id: "ux-topic-init-discoverability",
      severity: "medium",
      detail:
        "新人仍需记 node scripts/bh-topic-init.mjs —— welcome/Day1 已写，但聊天首屏可再短一句「直接回 1」",
    },
    {
      id: "ux-plan-template-copy",
      severity: "low",
      detail: "模板在 modules/.../_template，助手应主动 copy 到 topic，避免人空手写",
    },
    {
      id: "ux-continuation-discoverability",
      severity: "low",
      detail: "弱续跑默认关合理；需要挂机再开 runtime.continuation，并告知 /bh-stop",
    },
  ];

  return { checks, friction, cfgSummary: {
    compaction: cfg.features?.compaction_preserve?.enabled,
    runtime_enabled: cfg.runtime?.enabled,
    continuation: cfg.runtime?.continuation?.enabled,
    background: cfg.runtime?.background?.enabled,
    gates: cfg.runtime?.gates,
  }};
}

ensureDir(SIM);
const cfg = loadBhDevAssistConfig(BH);
const results = [];

for (const sc of SCENARIOS) {
  const r = buildTopic(sc);
  results.push({ ...sc, ...r });
  console.log(`OK round ${sc.n} ${sc.topic} → ${r.dir}`);
}

const flow = checkFlowIssues(cfg);
const report = `# bh-dev-assist 5 轮跨系统模拟报告

日期：${stamp}

## 配置快照（SSOT）

\`\`\`json
${JSON.stringify(flow.cfgSummary, null, 2)}
\`\`\`

## 五轮题目

| # | topic | 系统数 | mode | task_id |
|---|-------|--------|------|---------|
${results.map((r) => `| ${r.n} | ${r.topic} | ${r.systems.length} | ${r.mode} | ${r.tid} |`).join("\n")}

## 全套产物（每题）

- task-topic / plan.md / plans/* / agent_status.json
- 研究·设计·FP·编码交接·验证·交付·handoff（modify 含 history）

## 结构性检查

${flow.checks.map((c) => `- [${c.ok ? "x" : " "}] ${c.id}: ${c.msg}`).join("\n")}

## 流程卡点 / 摩擦（对照计划 · 底座）

${flow.friction.map((f) => `- **${f.id}** (${f.severity}): ${f.detail}`).join("\n")}

## 再设计结论（本轮）

1. **能用**：开题 1 → bh-dev-assist → 总分计划 → 阶段产物 → handoff 路径已齐。  
2. **好操作优先**：保持单文件配置；命令三件套；入口说人话。  
3. **下一刀（不挡日常）**：开题时自动从 _template 拷计划骨架；按需开弱续跑 / Background。  
4. **默认保持轻**：Background 等仍按需，默认关。

## 优化执行清单（定制）

| 优先级 | 项 | 状态 |
|--------|-----|------|
| P0 | 硬切 + 入口 + 单文件配置 + 命令 | 已做 |
| P0 | 5 轮全套模拟产物 | 已做 |
| P1 | 开题自动拷贝 plan 模板到 topic | 待做 |
| P1 | 弱续跑 / Background 按需开 | 配置已有 |
| — | 压缩保全 | 已接线 |
`;

write(path.join(SIM, "REPORT.md"), report);
write(
  path.join(SIM, "rounds.json"),
  JSON.stringify({ stamp, results, cfg: flow.cfgSummary, friction: flow.friction }, null, 2),
);

console.log("\nREPORT", path.join(SIM, "REPORT.md"));
console.log(
  "friction",
  flow.friction.length,
  "checks fail",
  flow.checks.filter((c) => !c.ok).length,
);
