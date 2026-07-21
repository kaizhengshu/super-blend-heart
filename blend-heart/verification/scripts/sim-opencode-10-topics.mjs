#!/usr/bin/env node
/**
 * @deprecated 请用 verification/scripts/sim-opencode-10-febe-sdd.mjs（SDD + 真实 project_map + FE↔BE 评分）。
 * 本文件仍含旧 S1–S9 桩，仅作历史对照，勿作为默认回归入口。
 *
 * 模拟 OpenCode 全流程 × 10 个跨系统新需求（多 Pack；不写业务仓代码）
 *
 *   cd blend-heart && node verification/scripts/sim-opencode-10-topics.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyPackRoute } from "../../.opencode/lib/bh-route-lib.js";
import {
  checkTopic,
  initTopic,
  listTopicsNewestFirst,
  resolveTopicDir,
  CONTRACT_FILE,
} from "../../.opencode/lib/bh-topic-contract-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RUN_ID = "2026-07-20-multipack";
const RUN_DIR = path.join(ROOT, "../design-docs/_sim-runs", RUN_ID);

/** @type {Array<{n:number,slug:string,title:string,pack:string,intensity:string,systems:string[],summary:string,lens:string}>} */
const SCENARIOS = [
  {
    n: 1,
    slug: "pdp-batch-price",
    title: "PDP批量查价",
    pack: "chat",
    intensity: "express",
    systems: ["mall-mobile-web", "mall-detail-query", "mall-price"],
    summary: "详情页一次请求批量拉取多 SKU 价格，避免 N+1。",
    lens: "跨系统却开 chat：测「事情变大要换 Pack」提示是否存在。",
  },
  {
    n: 2,
    slug: "spec-filter",
    title: "规格筛选增强",
    pack: "bmad",
    intensity: "full",
    systems: ["mall-meta", "mall-detail-query", "mall-mobile-web"],
    summary: "按规格组/关键字筛选，前后端契约对齐。",
    lens: "BMAD 文档重；产物在 bmad-output，与 bh-dev-assist 目录割裂。",
  },
  {
    n: 3,
    slug: "inventory-reserve",
    title: "库存预占接口",
    pack: "bh-dev-assist",
    intensity: "full",
    systems: ["mall-inventory", "mall-item", "mall-detail-query"],
    summary: "下单前预占可售库存，超时释放。",
    lens: "默认编排；强一致题最吃 S8 硬证据。",
  },
  {
    n: 4,
    slug: "admin-batch-price",
    title: "后管批量调价",
    pack: "superpowers",
    intensity: "full",
    systems: ["mall-admin-web", "mall-admin-api", "mall-price"],
    summary: "运营批量改价并审计日志。",
    lens: "SP 澄清→计划；admin 混域时 base-index 声明是否被读到。",
  },
  {
    n: 5,
    slug: "promo-badge",
    title: "详情页促销标签",
    pack: "chat",
    intensity: "express",
    systems: ["mall-mobile-web", "mall-price", "mall-detail-query"],
    summary: "聚合促销标签展示规则。",
    lens: "轻规则改动走 chat 合理；缺升级到 orch 的门槛信号。",
  },
  {
    n: 6,
    slug: "sku-saleable",
    title: "SKU可售状态聚合",
    pack: "bmad",
    intensity: "full",
    systems: ["mall-inventory", "mall-item", "mall-detail-query"],
    summary: "详情 BFF 聚合可售/无货状态。",
    lens: "与 iter3 系统重叠但 Pack 不同；续跑列表若不标 workflow 易串 Pack。",
  },
  {
    n: 7,
    slug: "brand-spec-import",
    title: "品牌规格导入",
    pack: "superpowers",
    intensity: "full",
    systems: ["mall-admin-api", "mall-meta", "mall-admin-web"],
    summary: "后管导入品牌规格 CSV。",
    lens: "批处理适合小步计划；缺 Job 形态产物清单。",
  },
  {
    n: 8,
    slug: "cart-stock-check",
    title: "购物车库存校验",
    pack: "bh-dev-assist",
    intensity: "full",
    systems: ["mall-mobile-web", "mall-inventory", "mall-price"],
    summary: "加购前校验库存与现价。",
    lens: "跳过 BFF；编排未告警拓扑异常。",
  },
  {
    n: 9,
    slug: "stock-alert",
    title: "后管库存告警",
    pack: "bmad",
    intensity: "full",
    systems: ["mall-admin-web", "mall-admin-api", "mall-inventory"],
    summary: "低库存阈值告警与列表。",
    lens: "BMAD 角色多适合告警域；与 orch S7 网关门语义不对齐。",
  },
  {
    n: 10,
    slug: "price-consistency",
    title: "跨仓价格一致性巡检",
    pack: "superpowers",
    intensity: "full",
    systems: ["mall-price", "mall-item", "mall-admin-api"],
    summary: "定时巡检主数据与价格仓不一致。",
    lens: "无 UI 巡检；SP 计划文档可承载，勿套 demo.html。",
  },
];

const PACK_META = {
  chat: { agent: "bh-chat", route: "0", shape: "chat" },
  "bh-dev-assist": { agent: "bh-dev-assist", route: "1", shape: "orch" },
  bmad: { agent: "bh-bmad", route: "2", shape: "bmad" },
  superpowers: { agent: "bh-superpowers", route: "3", shape: "sp" },
};

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
}

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, "/");
}

function fpIds(n) {
  return Array.from({ length: n }, (_, i) => `FP-${String(i + 1).padStart(3, "0")}`);
}

function systemsBlock(systems) {
  return systems.map((s) => `- \`${s}\``).join("\n");
}

function writeSimMeta(dir, sc) {
  write(
    path.join(dir, "SIMULATION.md"),
    `# 模拟元数据\n\n- run: ${RUN_ID}\n- iter: ${sc.n}\n- pack: ${sc.pack}\n- agent: ${PACK_META[sc.pack].agent}\n- route_id: ${PACK_META[sc.pack].route}\n- intensity: ${sc.intensity}\n- skipped: business repo code\n- contract: ${CONTRACT_FILE}\n`,
  );
}

function buildChatArtifacts(dir, sc, taskId) {
  write(
    path.join(dir, "session-notes.md"),
    `# Chat 会话纪要 · ${sc.title}\n\n## 诉求\n${sc.summary}\n\n## 涉及系统\n${systemsBlock(sc.systems)}\n\n## 结论（模拟）\n- 先对齐跨仓调用顺序\n- 事情已跨 3 仓：建议新开 session 选 Pack=bh-dev-assist\n\n> task_id: ${taskId}\n`,
  );
  write(
    path.join(dir, "change-intent.md"),
    `# 改动意图（无代码）\n\n| 系统 | 意图 |\n|------|------|\n${sc.systems.map((s) => `| \`${s}\` | 契约/调用适配（模拟） |`).join("\n")}\n`,
  );
  write(
    path.join(dir, "feedback.md"),
    `# Feedback · ${sc.title} (chat)\n\n- 跨系统题走 chat 过轻，缺升级门禁\n- 见本轮复盘\n`,
  );
  writeSimMeta(dir, sc);
}

function buildBmadArtifacts(dir, sc, taskId) {
  write(
    path.join(dir, "prd.md"),
    `# PRD · ${sc.title}\n\n## Problem\n${sc.summary}\n\n## Systems\n${systemsBlock(sc.systems)}\n\n## Success\n- 跨仓契约可测\n- 无业务仓代码（模拟）\n\n> task_id: ${taskId}\n`,
  );
  write(
    path.join(dir, "architecture.md"),
    `# Architecture · ${sc.title}\n\n\`\`\`\n${sc.systems.join(" → ")}\n\`\`\`\n\n## Risks\n- 跨仓一致性\n- Pack=bmad 产物根与 orch 分离，续跑易迷路\n`,
  );
  write(
    path.join(dir, "epics.md"),
    `# Epics\n\n1. Epic-A 契约\n2. Epic-B 调用方\n3. Epic-C 观测\n`,
  );
  write(
    path.join(dir, "stories.md"),
    `# Stories\n\n| ID | Story | System |\n|----|-------|--------|\n| S-1 | API 契约 | ${sc.systems[1] || sc.systems[0]} |\n| S-2 | 调用接入 | ${sc.systems[0]} |\n| S-3 | 降级观测 | ${sc.systems[2] || sc.systems[0]} |\n`,
  );
  write(
    path.join(dir, "handoff.md"),
    `# Handoff（模拟·无代码）\n\n准备进仓，但本模拟跳过实现。进仓前读各仓 \`AGENTS.md\`。\n`,
  );
  write(
    path.join(dir, "feedback.md"),
    `# Feedback · ${sc.title} (bmad)\n\n- 文档链完整，但与 orch FP/INDEXING 无自动映射\n`,
  );
  writeSimMeta(dir, sc);
}

function buildSpArtifacts(dir, sc, taskId) {
  write(
    path.join(dir, "clarifying.md"),
    `# Clarifying · ${sc.title}\n\n## Intent\n${sc.summary}\n\n## Systems\n${systemsBlock(sc.systems)}\n\n## Open questions\n- 超时与降级？\n- 是否必须经 BFF？\n\n> task_id: ${taskId}\n`,
  );
  write(
    path.join(dir, "design-plan.md"),
    `# Design Plan\n\n1. 钉 system_ids\n2. 写契约草案\n3. 小步验证（本模拟无代码）\n`,
  );
  write(
    path.join(dir, "tasks.md"),
    `# Tasks\n\n- [x] 澄清（模拟）\n- [x] 计划（模拟）\n- [ ] 实现（跳过）\n- [ ] 验证（跳过）\n`,
  );
  write(
    path.join(dir, "verification.md"),
    `# Verification\n\n| Check | Result |\n|-------|--------|\n| 契约可读 | pass |\n| 代码/测试 | n/a |\n`,
  );
  write(
    path.join(dir, "feedback.md"),
    `# Feedback · ${sc.title} (superpowers)\n\n- 计划友好；缺与 project_map 拓扑 warn 联动\n`,
  );
  writeSimMeta(dir, sc);
}

function buildOrchArtifacts(dir, sc, taskId) {
  const fps = fpIds(3);
  const systems = sc.systems;

  write(
    path.join(dir, "requirement-research-result.md"),
    `# S1 需求研究 · ${sc.title}\n\n## 背景\n${sc.summary}\n\n## 候选系统ID\n${systemsBlock(systems)}\n\n## 模拟说明\n无业务仓代码。\n`,
  );
  write(
    path.join(dir, "demo.html"),
    `<!doctype html><html lang="zh"><meta charset="utf-8"><title>${sc.title}</title>
<body><h1>${sc.title}</h1><p>${sc.summary}</p>
<ul>${systems.map((s) => `<li>${s}</li>`).join("")}</ul></body></html>\n`,
  );
  write(
    path.join(dir, "s2-confirm.md"),
    `# S2 需求确认 · ${sc.title}\n\n- [x] 人确认（模拟）\n`,
  );
  write(
    path.join(dir, "design.md"),
    `# S3 设计 · ${sc.title}\n\n## 目标\n${sc.summary}\n\n## 系统\n${systemsBlock(systems)}\n`,
  );
  write(
    path.join(dir, "test-cases.md"),
    `# 测试用例\n\n| ID | 场景 | 期望 |\n|----|------|------|\n| TC-01 | 正常 | 200 |\n| TC-02 | 超时 | 降级 |\n| TC-03 | 非法 | 400 |\n`,
  );
  write(
    path.join(dir, "design-index.md"),
    `# 设计索引\n\n- [design.md](./design.md)\n- [test-cases.md](./test-cases.md)\n- [demo.html](./demo.html)\n`,
  );
  write(path.join(dir, "s4-confirm.md"), `# S4 设计确认 · ${sc.title}\n\n- [x] 人确认（模拟）\n`);
  write(
    path.join(dir, "feature-list.md"),
    `# S5 功能点\n\n| FP | 标题 | 系统 |\n|----|------|------|\n| ${fps[0]} | 契约 | ${systems[1] || systems[0]} |\n| ${fps[1]} | 调用方 | ${systems[0]} |\n| ${fps[2]} | 观测 | ${systems[2] || systems[0]} |\n`,
  );
  write(
    path.join(dir, "workflow.json"),
    JSON.stringify(
      {
        topic: sc.topicName,
        mode: "new",
        pack: "bh-dev-assist",
        fps: fps.map((id, i) => ({
          id,
          title: ["契约", "调用方", "观测"][i],
          system_id: systems[Math.min(i, systems.length - 1)],
        })),
      },
      null,
      2,
    ) + "\n",
  );
  write(
    path.join(dir, "agent_status.json"),
    JSON.stringify(
      {
        topic: sc.topicName,
        task_id: taskId,
        mode: "new",
        stage: "s9_delivery",
        progress_percent: 100,
        fp_status: Object.fromEntries(fps.map((id) => [id, "done"])),
        note: "模拟：无业务仓代码",
      },
      null,
      2,
    ) + "\n",
  );
  write(
    path.join(dir, "s6-coding-handoff.md"),
    `# S6 编码交接（模拟·无代码）\n\n进仓前读 \`AGENTS.md\`。代码跳过。\n`,
  );
  write(path.join(dir, "s7-gateway-unit.md"), `# S7（模拟）\n\nGateway/Unit 勾选完成；无真实测试。\n`);
  write(path.join(dir, "s8-validation.md"), `# S8（模拟）\n\n文档交叉 pass；实现 n/a。\n`);
  write(
    path.join(dir, "delivery-report.md"),
    `# S9 · ${sc.title}\n\n- pack: bh-dev-assist\n- task_id: ${taskId}\n- systems: ${systems.join(", ")}\n`,
  );
  write(
    path.join(dir, "feedback.md"),
    `# Feedback · ${sc.title} (bh-dev-assist)\n\n- 阶段完整；证据链仍弱\n`,
  );
  writeSimMeta(dir, sc);
}

function buildArtifacts(dir, sc, taskId) {
  const shape = PACK_META[sc.pack].shape;
  if (shape === "chat") return buildChatArtifacts(dir, sc, taskId);
  if (shape === "bmad") return buildBmadArtifacts(dir, sc, taskId);
  if (shape === "sp") return buildSpArtifacts(dir, sc, taskId);
  return buildOrchArtifacts(dir, sc, taskId);
}

function analyzeIteration(sc, check, continueList, routeResult) {
  const findings = [];
  const packMeta = PACK_META[sc.pack];

  if (!check.ok) {
    findings.push({
      angle: "契约/脚本",
      severity: "high",
      issue: `topic-check 失败: ${check.errors.map((e) => e.code).join(",")}`,
    });
  } else {
    findings.push({
      angle: "契约/脚本",
      severity: "info",
      issue: `workflow=${sc.pack} init+check 通过（expect-active）`,
    });
  }

  findings.push({
    angle: "Pack 切换",
    severity: routeResult?.ok === false ? "high" : "info",
    issue: `applyPackRoute(${sc.pack}) → agent=${packMeta.agent} route=${packMeta.route}`,
  });

  const hit = continueList.find((x) => x.topic === sc.topicName);
  findings.push({
    angle: "开题/续跑",
    severity: hit ? "info" : "medium",
    issue: hit
      ? `续跑可见；workflow=${hit.workflow || "?"}（列表是否展示 Pack 仍弱）`
      : "题未出现在续跑列表",
  });

  if (sc.pack === "chat" && sc.systems.length >= 3) {
    findings.push({
      angle: "选型匹配",
      severity: "medium",
      issue: "跨 3 仓新需求落在 chat：底座无自动升级建议钩子",
    });
  }

  if (sc.pack === "bmad" || sc.pack === "superpowers") {
    findings.push({
      angle: "产物根分裂",
      severity: "medium",
      issue: `产物在 design-docs/${sc.pack === "bmad" ? "bmad-output" : "superpowers"}，与 orch 续跑体验不统一`,
    });
  }

  if (sc.pack === "bh-dev-assist") {
    findings.push({
      angle: "阶段产物",
      severity: "medium",
      issue: "S6–S8 仅文档，无编译/单测硬证据",
    });
    findings.push({
      angle: "人机门禁",
      severity: "medium",
      issue: "S2/S4 被脚本假确认",
    });
  } else {
    findings.push({
      angle: "阶段产物",
      severity: "info",
      issue: `${sc.pack} 使用方法论形态产物桩（非 S1–S9）`,
    });
  }

  findings.push({
    angle: "Pack 隔离",
    severity: "info",
    issue: "本轮只验证 route 写入+契约对齐；未真机测 skills deny",
  });

  if (sc.n === 8) {
    findings.push({
      angle: "拓扑假设",
      severity: "medium",
      issue: "未含 mall-detail-query，无 warn",
    });
  }

  if (sc.n === 6) {
    findings.push({
      angle: "续跑辨识",
      severity: "medium",
      issue: "与库存预占系统重叠且 Pack 不同，缺 workflow 标签易点错",
    });
  }

  if (sc.lens) {
    findings.push({ angle: "题型透镜", severity: "info", issue: sc.lens });
  }

  return findings;
}

function writeRetro(sc, findings, paths) {
  const file = path.join(RUN_DIR, `iter-${String(sc.n).padStart(2, "0")}-retro.md`);
  const lines = [
    `# 复盘 · Iter ${sc.n} · ${sc.title}`,
    "",
    `- pack: \`${sc.pack}\` (route ${PACK_META[sc.pack].route} / ${PACK_META[sc.pack].agent})`,
    `- topic: \`${sc.topicName}\``,
    `- systems: ${sc.systems.map((s) => `\`${s}\``).join(", ")}`,
    `- 契约: \`${paths.contract}\``,
    "",
    "## 本轮做了什么",
    "",
    `1. 开题选 Pack=\`${sc.pack}\` → \`applyPackRoute\``,
    `2. \`bh-topic-init\` workflow=${sc.pack}`,
    `3. 生成 ${sc.pack} 形态产物桩（无业务代码）`,
    "4. `bh-topic-check --expect-active`",
    "",
    "## 多视角发现",
    "",
    "| 视角 | 级别 | 发现 |",
    "|------|------|------|",
  ];
  for (const f of findings) {
    lines.push(`| ${f.angle} | ${f.severity} | ${f.issue} |`);
  }
  lines.push(
    "",
    "## 题型透镜",
    "",
    sc.lens || "（无）",
    "",
    "## 本轮优化点子（局部）",
    "",
    "- 续跑列表强制展示 workflow + system_ids",
    "- 跨 ≥3 仓且 Pack=chat 时 welcome 提示升级",
    sc.pack === "bmad" || sc.pack === "superpowers"
      ? "- 统一续跑索引（跨 output 根）"
      : "- orch：人签 + S6 证据钩子",
    "",
  );
  write(file, lines.join("\n"));
  return file;
}

function cleanupLegacySinglePackSims() {
  // 上一轮单 Pack 遗留的 sim-*（仅 bh-dev-assist）
  const legacyRoot = path.join(ROOT, "../design-docs/bh-dev-assist");
  if (!fs.existsSync(legacyRoot)) return;
  for (const name of fs.readdirSync(legacyRoot)) {
    if (/^sim-\d{2}-/.test(name)) {
      fs.rmSync(path.join(legacyRoot, name), { recursive: true, force: true });
    }
  }
}

function main() {
  fs.mkdirSync(RUN_DIR, { recursive: true });
  cleanupLegacySinglePackSims();

  /** @type {any[]} */
  const allFindings = [];
  const summaryRows = [];
  /** @type {Record<string, number>} */
  const packCounts = { chat: 0, "bh-dev-assist": 0, bmad: 0, superpowers: 0 };

  for (const raw of SCENARIOS) {
    const topicName = `sim-${String(raw.n).padStart(2, "0")}-${raw.slug}`;
    const sc = { ...raw, topicName };
    packCounts[sc.pack] = (packCounts[sc.pack] || 0) + 1;
    console.log(`\n==== Iter ${sc.n}/10 [${sc.pack}] ${sc.title} ====`);

    const routeResult = applyPackRoute(ROOT, sc.pack);
    const dir = resolveTopicDir(ROOT, sc.pack, topicName);
    if (!dir) throw new Error(`无法解析产物目录: ${sc.pack}/${topicName}`);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });

    const init = initTopic(ROOT, {
      workflow: sc.pack,
      topic: topicName,
      system_ids: sc.systems,
      mode: "new",
      intensity: sc.intensity,
      sensitivity: "normal",
      force: true,
      summary: sc.summary,
    });

    buildArtifacts(dir, sc, init.meta.task_id);

    const check = checkTopic(ROOT, {
      topic: topicName,
      workflow: sc.pack,
      expectActive: true,
      audit: true,
    });

    const continueList = listTopicsNewestFirst(ROOT, { limit: 40, includeChat: true });
    const findings = analyzeIteration(sc, check, continueList, routeResult);
    allFindings.push({
      n: sc.n,
      title: sc.title,
      pack: sc.pack,
      findings,
      topic: topicName,
      task_id: init.meta.task_id,
    });

    const retro = writeRetro(sc, findings, { contract: rel(init.contractPath) });
    summaryRows.push({
      n: sc.n,
      title: sc.title,
      pack: sc.pack,
      topic: topicName,
      task_id: init.meta.task_id,
      check_ok: check.ok,
      systems: sc.systems.join("+"),
      retro: rel(retro),
      dir: rel(dir),
    });

    console.log(
      JSON.stringify({
        ok: check.ok,
        pack: sc.pack,
        topic: topicName,
        task_id: init.meta.task_id,
        errors: check.errors,
        active: routeResult?.active_pack || routeResult?.pack,
        retro: rel(retro),
      }),
    );
  }

  const synth = path.join(RUN_DIR, "FINAL-synthesis.md");
  writeSynthesis(synth, summaryRows, allFindings, packCounts);
  write(
    path.join(RUN_DIR, "summary.json"),
    JSON.stringify({ run: RUN_ID, packCounts, rows: summaryRows }, null, 2) + "\n",
  );
  console.log(`\nDONE → ${rel(synth)}`);
  console.log("packCounts", packCounts);
}

function writeSynthesis(file, rows, allFindings, packCounts) {
  const highs = [];
  const mediums = [];
  for (const it of allFindings) {
    for (const f of it.findings) {
      if (f.severity === "high") highs.push({ ...f, n: it.n, title: it.title, pack: it.pack });
      if (f.severity === "medium") mediums.push({ ...f, n: it.n, title: it.title, pack: it.pack });
    }
  }

  const lines = [
    `# 底座模拟总评 · ${RUN_ID}`,
    "",
    "> 多 Pack 循环：chat / bmad / bh-dev-assist / superpowers；跨系统新需求 ×10；**未**写业务仓代码。",
    "",
    "## Pack 分布",
    "",
    `| Pack | 轮次 |`,
    `|------|------|`,
    `| chat | ${packCounts.chat} |`,
    `| bmad | ${packCounts.bmad} |`,
    `| bh-dev-assist | ${packCounts["bh-dev-assist"]} |`,
    `| superpowers | ${packCounts.superpowers} |`,
    "",
    "## 运行一览",
    "",
    "| # | Pack | 题 | topic | check | 系统 |",
    "|---|------|----|-------|-------|------|",
  ];
  for (const r of rows) {
    lines.push(
      `| ${r.n} | \`${r.pack}\` | ${r.title} | \`${r.topic}\` | ${r.check_ok ? "OK" : "FAIL"} | ${r.systems} |`,
    );
  }

  lines.push(
    "",
    "## 底座优势（多 Pack 视角）",
    "",
    "| 视角 | 优势 |",
    "|------|------|",
    "| 开题选型 | 4 Pack 均可脚本 applyPackRoute，契约 workflow 与 active_pack 可对齐 |",
    "| 产物根 | packs.yaml output 分仓清晰（chat / bh-dev-assist / bmad-output / superpowers） |",
    "| 契约 | 非 orch Pack 也能 init/check task-topic.md |",
    "| 形态差异 | chat/bmad/sp/orch 可长不同产物，避免强行 S1–S9 |",
    "| 隔离模型 | 每轮切 Pack 后 expect-active 能抓环境漂移 |",
    "",
    "## 底座劣势 / 风险（多 Pack 暴露）",
    "",
    "| 视角 | 问题 |",
    "|------|------|",
    "| 选型门禁 | 跨 3 仓新需求可落在 chat，无自动升级提示 |",
    "| 续跑索引 | 跨多个 output 根；列表若不标 workflow 易串 Pack 续跑 |",
    "| 方法论映射 | bmad stories ↔ orch FP 无桥；sp tasks ↔ S 阶段无桥 |",
    "| 证据链 | orch 仍文档勾选；其他 Pack 更无编译门 |",
    "| 真机 | 未 reload TUI / 未验 skills deny 切换手感 |",
    "",
    "## 优化方案（按优先级）",
    "",
    "### P0",
    "",
    "1. **续跑列表**：`workflow` + `system_ids` + 一句话 summary（跨 output 根）。  ",
    "2. **选型守卫**：`system_ids.length≥3 && mode=new` 时 chat 开题警告「建议 1/2/3」。  ",
    "3. **跨 Pack 索引**：`design-docs/_topic-index.yaml` 或 doctor 扫描四根。  ",
    "",
    "### P1",
    "",
    "4. bmad/sp → orch 迁移命令（保留 task_id，改 workflow+目录）。  ",
    "5. 续跑 `applyContinueTopic` 强制切到契约 workflow（已有则加固提示）。  ",
    "6. orch 人签 + S6 证据钩子（承接上轮）。  ",
    "",
    "### P2",
    "",
    "7. Pack 形态产物清单写入 modules/*/module.yaml。  ",
    "8. 本模拟进 CI（断言 4 Pack 均被用到）。  ",
    "",
    "## 题型 × Pack",
    "",
  );

  for (const it of allFindings) {
    const lens = it.findings.find((f) => f.angle === "题型透镜");
    lines.push(`- **${it.n}. [${it.pack}] ${it.title}**：${lens ? lens.issue : ""}`);
  }

  lines.push("", "## high/medium 汇总", "");
  if (!highs.length) lines.push("- high: 无");
  else for (const h of highs) lines.push(`- high iter${h.n}[${h.pack}] ${h.title}: ${h.issue}`);
  lines.push("");
  for (const m of [...new Set(mediums.map((x) => x.issue))]) {
    lines.push(`- medium: ${m}`);
  }

  lines.push(
    "",
    "## 结论",
    "",
    "多 Pack 循环证明：**契约+切 Pack 脚本闭环可用**；短板从「单编排证据弱」扩展为",
    "**选型门禁缺失**与 **跨产物根续跑辨识**。P0 三项优先。",
    "",
    `逐轮复盘：\`design-docs/_sim-runs/${RUN_ID}/\``,
    "",
  );

  write(file, lines.join("\n"));
}

main();
