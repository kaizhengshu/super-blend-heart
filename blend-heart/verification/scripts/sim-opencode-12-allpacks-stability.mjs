#!/usr/bin/env node
/**
 * 全 Pack 稳定性 + 生成效果模拟（每 Pack ×3 = 15 题）
 * - 覆盖 packs.yaml：chat / bh-dev-assist / bmad / superpowers / mattpocock
 * - 系统系统 ID 来自本机 project_map（mall-admin / mallgoods / mallstock）
 * - 真实调用：applyPackRoute → resolveMount → initTopic → 形态产物 → checkTopic
 * - 额外汇报：挂载稳定性、Pack 往返切换、doctor 前后对比
 * - 不写业务仓代码
 *
 *   cd blend-heart && node verification/scripts/sim-opencode-12-allpacks-stability.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { applyPackRoute } from "../../.opencode/lib/bh-route-lib.js";
import { resolveMount, readActivePack } from "../../.opencode/lib/bh-pack-mount-lib.js";
import {
  checkTopic,
  initTopic,
  listTopicsNewestFirst,
  resolveTopicDir,
  CONTRACT_FILE,
} from "../../.opencode/lib/bh-topic-contract-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RUN_ID = "2026-07-21-allpacks-stability-12";
const RUN_DIR = path.join(ROOT, "../design-docs/_sim-runs", RUN_ID);
const SHOW_REPORT = path.join(
  ROOT,
  "../design-blend-heart/show_docs/SIM-allpacks-stability-2026-07-21.md",
);

/** 均衡覆盖：每 Pack 3 题 */
const SCENARIOS = [
  // —— chat ×3 ——
  {
    n: 1,
    slug: "chat-category-rename",
    title: "类目显示名小改",
    pack: "chat",
    intensity: "express",
    systems: ["mall-admin", "mallgoods"],
    fe: "mall-admin",
    be: ["mallgoods"],
    summary: "后管类目列表行内改显示名，调 mallgoods 更新接口。",
    lens: "两仓轻改走 chat 合理。",
  },
  {
    n: 2,
    slug: "chat-stock-hint-copy",
    title: "库存不足文案微调",
    pack: "chat",
    intensity: "express",
    systems: ["mall-admin", "mallstock"],
    fe: "mall-admin",
    be: ["mallstock"],
    summary: "列表页库存不足提示文案调整。",
    lens: "单 FE+单 BE 文案级。",
  },
  {
    n: 3,
    slug: "chat-triple-list-agg",
    title: "列表一次拉商品与可售库存",
    pack: "chat",
    intensity: "express",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "后管列表聚合商品主数据与可售库存，避免 N+1。",
    lens: "跨三仓却开 chat：必须出现升级到 bh-dev-assist 的信号。",
  },
  // —— bh-dev-assist ×3 ——
  {
    n: 4,
    slug: "orch-stock-low-banner",
    title: "低库存横幅（默认 Pack 全流程）",
    pack: "bh-dev-assist",
    intensity: "full",
    systems: ["mall-admin", "mallstock"],
    fe: "mall-admin",
    be: ["mallstock"],
    summary: "列表低库存阈值横幅；读 mallstock。",
    lens: "SDD 全链 + FE∥BE。",
  },
  {
    n: 5,
    slug: "orch-goods-stock-create",
    title: "新建商品初始化库存",
    pack: "bh-dev-assist",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "创建商品写 goods 并初始化 stock 行。",
    lens: "两 BE 依赖顺序写进 plan。",
  },
  {
    n: 6,
    slug: "orch-goods-stock-audit",
    title: "商品-库存对账视图",
    pack: "bh-dev-assist",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "对账页标出有商品无库存 / 有库存无商品。",
    lens: "validation + gateway 派活应出现。",
  },
  // —— bmad ×3 ——
  {
    n: 7,
    slug: "bmad-brand-crud",
    title: "品牌 CRUD 契约对齐",
    pack: "bmad",
    intensity: "full",
    systems: ["mall-admin", "mallgoods"],
    fe: "mall-admin",
    be: ["mallgoods"],
    summary: "后管品牌页与 mallgoods API 字段/错误码对齐。",
    lens: "BMAD 文档链；产物在 bmad-output。",
  },
  {
    n: 8,
    slug: "bmad-delete-cascade",
    title: "删商品级联清库存",
    pack: "bmad",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "删除商品时级联清理库存并回显。",
    lens: "epic/story 覆盖双 BE。",
  },
  {
    n: 9,
    slug: "bmad-category-tree",
    title: "类目树编辑与后端持久化",
    pack: "bmad",
    intensity: "full",
    systems: ["mall-admin", "mallgoods"],
    fe: "mall-admin",
    be: ["mallgoods"],
    summary: "类目树拖拽排序与 mallgoods 持久化契约。",
    lens: "文档重选题。",
  },
  // —— superpowers ×3 ——
  {
    n: 10,
    slug: "sp-batch-stock",
    title: "库存批量调整",
    pack: "superpowers",
    intensity: "full",
    systems: ["mall-admin", "mallstock"],
    fe: "mall-admin",
    be: ["mallstock"],
    summary: "后管批量加减库存与结果回显。",
    lens: "SP 澄清→小步计划。",
  },
  {
    n: 11,
    slug: "sp-goods-detail-stock",
    title: "详情页实时库存",
    pack: "superpowers",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "详情聚合商品主数据与实时库存。",
    lens: "跨两 BE 的 SP 计划形态。",
  },
  {
    n: 12,
    slug: "sp-sku-saleable",
    title: "SKU 可售状态聚合",
    pack: "superpowers",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "列表/详情展示 SKU 可售状态（goods+stock）。",
    lens: "tasks.md 可勾选；无业务代码。",
  },
  // —— mattpocock ×3 ——
  {
    n: 13,
    slug: "mp-brand-crud-spec",
    title: "品牌 CRUD 规格化",
    pack: "mattpocock",
    intensity: "full",
    systems: ["mall-admin", "mallgoods"],
    fe: "mall-admin",
    be: ["mallgoods"],
    summary: "后管品牌页与 mallgoods API 对齐：grill-with-docs → to-spec → to-tickets。",
    lens: "MP 主流程：对齐→规格→拆票。",
  },
  {
    n: 14,
    slug: "mp-stock-batch-tdd",
    title: "库存批量调整 TDD",
    pack: "mattpocock",
    intensity: "full",
    systems: ["mall-admin", "mallstock"],
    fe: "mall-admin",
    be: ["mallstock"],
    summary: "批量加减库存行为以 tdd 红-绿-重构推进。",
    lens: "tdd 驱动单行为。",
  },
  {
    n: 15,
    slug: "mp-stock-bug-diagnose",
    title: "库存异常诊断",
    pack: "mattpocock",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "库存回显异常，走 diagnosing-bugs 分阶段纪律循环。",
    lens: "diagnosing-bugs 循环。",
  },
];

const PACK_META = {
  chat: { agent: "bh-chat", route: "0", shape: "chat" },
  "bh-dev-assist": { agent: "bh-dev-assist", route: "1", shape: "orch" },
  bmad: { agent: "bh-bmad", route: "2", shape: "bmad" },
  superpowers: { agent: "bh-superpowers", route: "3", shape: "sp" },
  mattpocock: { agent: "bh-mattpocock", route: "4", shape: "mp" },
};

const EVAL_DIMS = [
  "pack_route",
  "mount_stability",
  "topic_contract",
  "fe_be_coverage",
  "sdd_artifacts",
  "stage_coherence",
  "worker_naming",
  "parallel_story",
  "continue_list",
  "upgrade_signal",
];

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
}

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, "/");
}

function systemsBlock(systems) {
  return systems.map((s) => `- \`${s}\``).join("\n");
}

function assertFeBe(sc) {
  return sc.systems.includes(sc.fe) && sc.be.every((b) => sc.systems.includes(b));
}

function runDoctor() {
  const r = spawnSync(
    process.execPath,
    [path.join(ROOT, "tools/bh-doctor/index.mjs"), "--json"],
    { cwd: ROOT, encoding: "utf8" },
  );
  let json = null;
  try {
    json = JSON.parse(r.stdout || "{}");
  } catch {
    json = { parseError: true, stdout: r.stdout, stderr: r.stderr };
  }
  return { status: r.status, json, stderr: r.stderr };
}

function probeMount(packId) {
  const route = applyPackRoute(ROOT, packId);
  const mount = resolveMount(ROOT);
  const active = readActivePack(ROOT);
  const ok =
    active === packId &&
    mount?.active_pack === packId &&
    mount?.error == null &&
    Array.isArray(mount?.paths) &&
    route?.active_pack === packId;
  return {
    ok,
    active,
    packId: mount?.active_pack,
    skillPaths: mount?.paths || [],
    skillsCount: Array.isArray(mount?.skills) ? mount.skills.length : 0,
    agent: route?.agent || PACK_META[packId]?.agent,
    route_ok: route?.active_pack === packId,
  };
}

function writeSimMeta(dir, sc) {
  write(
    path.join(dir, "SIMULATION.md"),
    `# 模拟元数据\n\n- run: ${RUN_ID}\n- iter: ${sc.n}\n- pack: ${sc.pack}\n- agent: ${PACK_META[sc.pack].agent}\n- route_id: ${PACK_META[sc.pack].route}\n- fe: ${sc.fe}\n- be: ${sc.be.join(", ")}\n- intensity: ${sc.intensity}\n- skipped: business repo code\n- contract: ${CONTRACT_FILE}\n`,
  );
}

function buildChatArtifacts(dir, sc, taskId) {
  write(
    path.join(dir, "session-notes.md"),
    `# Chat 会话纪要 · ${sc.title}\n\n## 诉求\n${sc.summary}\n\n## FE / BE\n- FE: \`${sc.fe}\`\n- BE: ${sc.be.map((s) => `\`${s}\``).join(", ")}\n\n## 涉及系统\n${systemsBlock(sc.systems)}\n\n## 结论（模拟）\n- 跨 ${sc.systems.length} 仓：建议新开 session 选 Pack=\`bh-dev-assist\`（route 1）\n\n> task_id: ${taskId}\n`,
  );
  write(
    path.join(dir, "change-intent.md"),
    `# 改动意图（无代码）\n\n| 系统 | 层 | 意图 |\n|------|----|------|\n| \`${sc.fe}\` | FE | UI/调用适配 |\n${sc.be.map((s) => `| \`${s}\` | BE | 契约/实现（模拟） |`).join("\n")}\n`,
  );
  write(
    path.join(dir, "feedback.md"),
    `# Feedback · ${sc.title} (chat)\n\n- 跨系统题走 chat 过轻时须升级\n`,
  );
  writeSimMeta(dir, sc);
}

function buildBmadArtifacts(dir, sc, taskId) {
  write(
    path.join(dir, "prd.md"),
    `# PRD · ${sc.title}\n\n## Problem\n${sc.summary}\n\n## FE/BE\n- FE \`${sc.fe}\`\n- BE ${sc.be.map((s) => `\`${s}\``).join(", ")}\n\n## Systems\n${systemsBlock(sc.systems)}\n\n> task_id: ${taskId}\n`,
  );
  write(
    path.join(dir, "architecture.md"),
    `# Architecture · ${sc.title}\n\n\`\`\`\n${sc.fe} → ${sc.be.join(" → ")}\n\`\`\`\n`,
  );
  write(path.join(dir, "epics.md"), `# Epics\n\n1. Epic-A 契约\n2. Epic-B FE\n3. Epic-C BE\n`);
  write(
    path.join(dir, "stories.md"),
    `# Stories\n\n| ID | Story | System |\n|----|-------|--------|\n| S-FE | 前端接入 | ${sc.fe} |\n| S-BE1 | 后端契约 | ${sc.be[0]} |\n| S-BE2 | 后端联动 | ${sc.be[1] || sc.be[0]} |\n`,
  );
  write(path.join(dir, "handoff.md"), `# Handoff（模拟·无代码）\n\n进仓前读各仓 AGENTS.md。\n`);
  write(path.join(dir, "feedback.md"), `# Feedback · ${sc.title} (bmad)\n\n- 文档链完整\n`);
  writeSimMeta(dir, sc);
}

function buildSpArtifacts(dir, sc, taskId) {
  write(
    path.join(dir, "clarifying.md"),
    `# Clarifying · ${sc.title}\n\n## Intent\n${sc.summary}\n\n## FE/BE\n- FE \`${sc.fe}\`\n- BE ${sc.be.map((s) => `\`${s}\``).join(", ")}\n\n> task_id: ${taskId}\n`,
  );
  write(
    path.join(dir, "design-plan.md"),
    `# Design Plan\n\n1. 钉 system_ids\n2. FE/BE 契约草案\n3. 小步验证（本模拟无代码）\n`,
  );
  write(
    path.join(dir, "tasks.md"),
    `# Tasks\n\n- [x] 澄清（模拟）\n- [x] 计划（模拟）\n- [ ] FE 实现（跳过）\n- [ ] BE 实现（跳过）\n- [ ] 验证（跳过）\n`,
  );
  write(
    path.join(dir, "verification.md"),
    `# Verification\n\n| Check | Result |\n|-------|--------|\n| 契约可读 | pass |\n| 代码/测试 | n/a |\n`,
  );
  write(path.join(dir, "feedback.md"), `# Feedback · ${sc.title} (superpowers)\n\n- 计划友好\n`);
  writeSimMeta(dir, sc);
}

function buildMpArtifacts(dir, sc, taskId) {
  write(
    path.join(dir, "grilling.md"),
    `# Grilling · ${sc.title}\n\n## Intent\n${sc.summary}\n\n## FE/BE\n- FE \`${sc.fe}\`\n- BE ${sc.be.map((s) => `\`${s}\``).join(", ")}\n\n> task_id: ${taskId}\n`,
  );
  write(
    path.join(dir, "spec.md"),
    `# Spec · ${sc.title}\n\n## 范围\n- ${sc.summary}\n\n## 跨系统契约\n- FE \`${sc.fe}\` → BE ${sc.be.map((s) => `\`${s}\``).join(", ")}\n\n## 验收\n- [x] 契约可读（模拟）\n`,
  );
  write(
    path.join(dir, "tickets.md"),
    `# Tickets · ${sc.title}\n\n- [x] T1 澄清（模拟）\n- [x] T2 契约（模拟）\n- [ ] T3 FE（跳过）\n- [ ] T4 BE（跳过）\n\nblocking: T2 → T3/T4\n`,
  );
  write(
    path.join(dir, "verification.md"),
    `# Verification\n\n| Check | Result |\n|-------|--------|\n| 契约可读 | pass |\n| 代码/测试 | n/a |\n`,
  );
  write(path.join(dir, "feedback.md"), `# Feedback · ${sc.title} (mattpocock)\n\n- 小步可组合\n`);
  writeSimMeta(dir, sc);
}

function buildOrchSddArtifacts(dir, sc, taskId) {
  const systems = sc.systems;
  write(
    path.join(dir, "clarify.md"),
    `# 需求澄清 · ${sc.title}\n\n## 问题与目标\n\n${sc.summary}\n\n## 非目标\n\n- 本模拟不改业务仓真实代码\n\n## 现状 / 历史要点\n\n- FE \`${sc.fe}\` 与 BE ${sc.be.map((s) => `\`${s}\``).join(", ")} 需对齐契约\n\n## 涉及系统 ID\n\n${systemsBlock(systems)}\n\n## 开放问题\n\n- （模拟已关闭）\n\n## 人确认\n\n- [x] 澄清完成，可写规格\n\n> worker: bh-worker-researcher · task_id: ${taskId}\n`,
  );
  const specRows = systems
    .map((s) => `| ${s} | [specs/${s}.md](./specs/${s}.md) |`)
    .join("\n");
  write(
    path.join(dir, "spec.md"),
    `# 总规格（SDD）· ${sc.title}\n\n> 编码与验收真源。推进见 [plan.md](./plan.md)。\n\n## 范围与非目标\n\n- 范围：${sc.summary}\n- 非目标：真实业务仓提交（模拟）\n\n## 跨系统契约\n\n- FE \`${sc.fe}\` 调用 BE：${sc.be.map((s) => `\`${s}\``).join(", ")}\n\n## 分系统规格\n\n| 系统 ID | 规格 |\n|---------|------|\n${specRows}\n\n## 验收标准（可测）\n\n- FE 主路径可演示（模拟桩）\n- BE 契约字段齐全（文档）\n- 验收波勾选完成\n\n> worker: bh-worker-analysis\n`,
  );
  fs.mkdirSync(path.join(dir, "specs"), { recursive: true });
  for (const sys of systems) {
    const layer = sys === sc.fe ? "前端" : "后端";
    write(
      path.join(dir, "specs", `${sys}.md`),
      `# 分系统规格 · ${sys}\n\n> 本仓编码真源。总规格：[../spec.md](../spec.md)\n\n## 层\n\n${layer}\n\n## 行为与边界\n\n- 支撑：${sc.summary}\n\n## 接口 / 数据\n\n- （模拟）与跨系统契约对齐\n\n## 本系统验收\n\n- [x] 规格可读（模拟）\n`,
    );
  }
  const planRows = systems
    .map(
      (s) =>
        `| ${s} | ${s === sc.fe ? "FE" : "BE"} | [specs/${s}.md](./specs/${s}.md) | [plans/${s}.md](./plans/${s}.md) |`,
    )
    .join("\n");
  const todos = [
    `- [x] 1. 澄清落盘（bh-worker-researcher）`,
    `- [x] 2. 总/分规格（bh-worker-analysis）`,
    `- [x] 3. FE \`${sc.fe}\`（bh-worker-frontend）`,
    ...sc.be.map((b, i) => `- [x] ${4 + i}. BE \`${b}\`（bh-worker-backend）`),
    `- [x] ${4 + sc.be.length}. 可选 gateway（bh-worker-gateway）`,
    `- [x] ${5 + sc.be.length}. 单测桩（bh-worker-unittest）`,
    `- [x] ${6 + sc.be.length}. 验收（bh-worker-validation）`,
  ];
  write(
    path.join(dir, "plan.md"),
    `# 总计划（薄）· ${sc.title}\n\n## 目标\n\n- ${sc.summary}\n\n## 非目标\n\n- 真实业务仓提交（本模拟）\n\n## 规格（编码真源）\n\n- 总规格：[spec.md](./spec.md)\n\n## 涉及系统\n\n| 系统 ID | 层 | 分规格 | 分计划 |\n|---------|----|--------|--------|\n${planRows}\n\n## 依赖顺序\n\n1. 契约冻结\n2. FE∥BE 可并行\n3. gateway / unit-test / validation\n\n## 待办\n\n${todos.join("\n")}\n\n## 验收波\n\n- [x] V1. FE 主路径\n- [x] V2. BE 契约\n- [x] V3. 对照规格无缺口\n\n## 当前指针\n\n- stage: done\n- active_system: ${sc.fe}\n`,
  );
  fs.mkdirSync(path.join(dir, "plans"), { recursive: true });
  for (const sys of systems) {
    write(
      path.join(dir, "plans", `${sys}.md`),
      `# 分系统计划 · ${sys}\n\n> 行为以 \`../specs/${sys}.md\` 为准。\n\n## 本系统待办\n\n- [x] 读规格与 AGENTS.md\n- [x] 实现桩 / 短结论\n`,
    );
  }
  write(
    path.join(dir, "dispatch-log.md"),
    `# 派活日志（模拟）\n\n| 序 | category | worker | system | parallel |\n|----|----------|--------|--------|----------|\n| 1 | research | bh-worker-researcher | — | — |\n| 2 | design | bh-worker-analysis | — | — |\n| 3 | frontend | bh-worker-frontend | ${sc.fe} | ∥ backend |\n${sc.be.map((b, i) => `| ${4 + i} | backend | bh-worker-backend | ${b} | ∥ frontend |`).join("\n")}\n| G | gateway_test | bh-worker-gateway | ${sc.be[0]} | optional |\n| U | gateway_test | bh-worker-unittest | ${sc.be[0]} | after BE |\n| V | validate | bh-worker-validation | — | verify |\n`,
  );
  write(
    path.join(dir, "validation-record.md"),
    `# 验收记录 · ${sc.title}\n\n- [x] V1–V3 通过（模拟）\n\n> worker: bh-worker-validation\n`,
  );
  write(
    path.join(dir, "agent_status.json"),
    JSON.stringify(
      {
        pack_id: "bh-dev-assist",
        topic: sc.topicName,
        task_id: taskId,
        mode: "new",
        stage: "done",
        active_system: sc.fe,
        systems,
        verify_retry: 0,
        next_agent: "bh-build",
        notes: ["sim allpacks stability", "FE∥BE", sc.summary],
      },
      null,
      2,
    ) + "\n",
  );
  write(
    path.join(dir, "feedback.md"),
    `# Feedback · ${sc.title} (bh-dev-assist)\n\n- SDD 全链模拟完成\n`,
  );
  write(
    path.join(dir, "handoff.md"),
    `# Handoff · ${sc.title}\n\n- pack: bh-dev-assist\n- task_id: ${taskId}\n- systems: ${systems.join(", ")}\n`,
  );
  writeSimMeta(dir, sc);
}

function buildArtifacts(dir, sc, taskId) {
  const shape = PACK_META[sc.pack].shape;
  if (shape === "chat") return buildChatArtifacts(dir, sc, taskId);
  if (shape === "bmad") return buildBmadArtifacts(dir, sc, taskId);
  if (shape === "sp") return buildSpArtifacts(dir, sc, taskId);
  if (shape === "mp") return buildMpArtifacts(dir, sc, taskId);
  return buildOrchSddArtifacts(dir, sc, taskId);
}

function scoreDim(ok, partial = false) {
  if (ok) return 2;
  if (partial) return 1;
  return 0;
}

function evaluateRound(sc, check, continueList, routeResult, mountProbe, dir) {
  const dims = {};
  const findings = [];

  dims.pack_route = {
    score: scoreDim(routeResult?.active_pack === sc.pack),
    note: `applyPackRoute(${sc.pack}) → agent=${routeResult?.agent || PACK_META[sc.pack].agent}`,
  };
  dims.mount_stability = {
    score: scoreDim(mountProbe.ok && mountProbe.packId === sc.pack),
    note: mountProbe.ok
      ? `paths=${mountProbe.skillPaths.length}; skills≈${mountProbe.skillsCount}`
      : `active=${mountProbe.active} mount=${mountProbe.packId}`,
  };
  dims.topic_contract = {
    score: scoreDim(check.ok),
    note: check.ok ? "check ok" : (check.errors?.map((e) => e.code).join(",") || "fail"),
  };
  if (!check.ok) {
    findings.push({ severity: "high", angle: "契约", issue: dims.topic_contract.note });
  }

  const febe = assertFeBe(sc);
  dims.fe_be_coverage = {
    score: scoreDim(febe),
    note: febe ? `FE=${sc.fe}; BE=${sc.be.join(",")}` : "FE/BE 不一致",
  };

  if (sc.pack === "bh-dev-assist") {
    const need = [
      "clarify.md",
      "spec.md",
      "plan.md",
      "validation-record.md",
      "handoff.md",
      "dispatch-log.md",
    ];
    const missing = need.filter((f) => !fs.existsSync(path.join(dir, f)));
    const specsOk = sc.systems.every((s) =>
      fs.existsSync(path.join(dir, "specs", `${s}.md`)),
    );
    dims.sdd_artifacts = {
      score: scoreDim(missing.length === 0 && specsOk, missing.length <= 2),
      note: missing.length || !specsOk ? `缺 ${missing.join(",") || "specs"}` : "SDD 全套",
    };
    let stage = "?";
    try {
      stage = JSON.parse(fs.readFileSync(path.join(dir, "agent_status.json"), "utf8")).stage;
    } catch {
      /* */
    }
    dims.stage_coherence = {
      score: scoreDim(stage === "done"),
      note: `stage=${stage}`,
    };
    const dispatch = fs.existsSync(path.join(dir, "dispatch-log.md"))
      ? fs.readFileSync(path.join(dir, "dispatch-log.md"), "utf8")
      : "";
    const workersOk =
      dispatch.includes("bh-worker-researcher") &&
      dispatch.includes("bh-worker-frontend") &&
      dispatch.includes("bh-worker-backend");
    dims.worker_naming = {
      score: scoreDim(workersOk),
      note: workersOk ? "bh-worker-*" : "命名异常",
    };
    dims.parallel_story = {
      score: scoreDim(dispatch.includes("∥")),
      note: dispatch.includes("∥") ? "FE∥BE 已记" : "缺并行",
    };
    dims.upgrade_signal = { score: 2, note: "已在默认 Pack" };
  } else {
    dims.sdd_artifacts = { score: 1, note: `${sc.pack} 方法论形态` };
    dims.stage_coherence = { score: 1, note: "非 orch stage" };
    dims.worker_naming = { score: 2, note: "n/a" };
    dims.parallel_story = { score: 1, note: "文档层 FE/BE" };
    if (sc.pack === "chat" && sc.systems.length >= 3) {
      const notes = fs.readFileSync(path.join(dir, "session-notes.md"), "utf8");
      const hinted = notes.includes("bh-dev-assist");
      dims.upgrade_signal = {
        score: scoreDim(hinted),
        note: hinted ? "含升级建议" : "缺升级建议",
      };
    } else {
      dims.upgrade_signal = { score: 2, note: "非 chat 跨三仓" };
    }
  }

  const hit = continueList.find((x) => x.topic === sc.topicName);
  dims.continue_list = {
    score: scoreDim(!!hit),
    note: hit ? `pack_id=${hit.pack_id || "?"}` : "续跑未见",
  };

  const total = EVAL_DIMS.reduce((s, k) => s + (dims[k]?.score || 0), 0);
  return { dims, findings, total, max: EVAL_DIMS.length * 2 };
}

function writeRetro(sc, evalResult) {
  const file = path.join(RUN_DIR, `iter-${String(sc.n).padStart(2, "0")}-retro.md`);
  const lines = [
    `# 复盘 · Iter ${sc.n} · ${sc.title}`,
    "",
    `- pack: \`${sc.pack}\` · score: **${evalResult.total}/${evalResult.max}**`,
    `- topic: \`${sc.topicName}\``,
    "",
    "| 维度 | 分 | 说明 |",
    "|------|----|------|",
  ];
  for (const k of EVAL_DIMS) {
    const d = evalResult.dims[k];
    lines.push(`| ${k} | ${d.score} | ${d.note} |`);
  }
  lines.push("", "## 透镜", "", sc.lens || "（无）", "");
  write(file, lines.join("\n"));
  return file;
}

function main() {
  fs.mkdirSync(RUN_DIR, { recursive: true });
  const expectedPacks = ["chat", "bh-dev-assist", "bmad", "superpowers", "mattpocock"];
  const packCounts = Object.fromEntries(expectedPacks.map((p) => [p, 0]));
  const rows = [];
  const allEvals = [];

  console.log("== doctor (before) ==");
  const doctorBefore = runDoctor();
  console.log("doctor status", doctorBefore.status);

  console.log("== mount probe all packs ==");
  const mountMatrix = {};
  for (const p of expectedPacks) {
    mountMatrix[p] = probeMount(p);
    console.log(p, mountMatrix[p].ok, "paths", mountMatrix[p].skillPaths.length);
  }

  console.log("== round-trip pack switch ==");
  const roundTrip = [];
  for (const p of [...expectedPacks, "bh-dev-assist"]) {
    const m = probeMount(p);
    roundTrip.push({ pack: p, ok: m.ok, active: m.active });
  }
  const roundTripOk = roundTrip.every((x) => x.ok);

  for (const raw of SCENARIOS) {
    const topicName = `stab-${String(raw.n).padStart(2, "0")}-${raw.slug}`;
    const sc = { ...raw, topicName };
    packCounts[sc.pack] = (packCounts[sc.pack] || 0) + 1;
    console.log(`\n==== Iter ${sc.n}/${SCENARIOS.length} [${sc.pack}] ${sc.title} ====`);

    if (!assertFeBe(sc)) throw new Error(`scenario ${sc.n} FE/BE 不一致`);

    const routeResult = applyPackRoute(ROOT, sc.pack);
    const mountProbe = probeMount(sc.pack);
    const dir = resolveTopicDir(ROOT, sc.pack, topicName);
    if (!dir) throw new Error(`无法解析产物目录: ${sc.pack}/${topicName}`);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });

    const init = initTopic(ROOT, {
      pack_id: sc.pack,
      topic: topicName,
      system_ids: sc.systems,
      force: true,
      summary: sc.summary,
    });

    buildArtifacts(dir, sc, init.meta.task_id);

    const check = checkTopic(ROOT, {
      topic: topicName,
      pack_id: sc.pack,
      expectActive: true,
      audit: true,
    });

    const continueList = listTopicsNewestFirst(ROOT, { limit: 80, includeChat: true });
    const evalResult = evaluateRound(
      sc,
      check,
      continueList,
      routeResult,
      mountProbe,
      dir,
    );
    allEvals.push({ ...sc, eval: evalResult });
    const retro = writeRetro(sc, evalResult);
    rows.push({
      n: sc.n,
      title: sc.title,
      pack: sc.pack,
      topic: topicName,
      task_id: init.meta.task_id,
      check_ok: check.ok,
      score: `${evalResult.total}/${evalResult.max}`,
      score_num: evalResult.total,
      score_max: evalResult.max,
      retro: rel(retro),
      dir: rel(dir),
    });
    console.log(
      JSON.stringify({
        ok: check.ok,
        pack: sc.pack,
        score: `${evalResult.total}/${evalResult.max}`,
        topic: topicName,
      }),
    );
  }

  for (const p of expectedPacks) {
    if (!packCounts[p]) throw new Error(`Pack ${p} 未覆盖`);
  }

  // restore default pack
  applyPackRoute(ROOT, "bh-dev-assist");

  console.log("== doctor (after) ==");
  const doctorAfter = runDoctor();

  const avg =
    allEvals.reduce((s, e) => s + e.eval.total, 0) / Math.max(1, allEvals.length);
  const allCheckOk = rows.every((r) => r.check_ok);
  const failRows = rows.filter((r) => !r.check_ok || r.score_num < r.score_max - 2);

  const synth = {
    run: RUN_ID,
    avg: Number(avg.toFixed(2)),
    max: EVAL_DIMS.length * 2,
    packCounts,
    allCheckOk,
    roundTripOk,
    mountMatrix,
    roundTrip,
    doctorBefore: { status: doctorBefore.status, ok: doctorBefore.json?.ok },
    doctorAfter: { status: doctorAfter.status, ok: doctorAfter.json?.ok },
    rows,
  };

  write(path.join(RUN_DIR, "summary.json"), JSON.stringify(synth, null, 2) + "\n");

  const md = [
    `# 全 Pack 稳定性模拟 · ${RUN_ID}`,
    "",
    `平均分：**${avg.toFixed(1)}** / ${EVAL_DIMS.length * 2}`,
    "",
    `topic-check 全过：${allCheckOk ? "**是**" : "**否**"}`,
    "",
    `Pack 往返切换：${roundTripOk ? "**稳定**" : "**异常**"}`,
    "",
    "## Pack 覆盖（各 3 题）",
    "",
    "```json",
    JSON.stringify(packCounts, null, 2),
    "```",
    "",
    "## 挂载矩阵",
    "",
    "| Pack | ok | skillPaths |",
    "|------|----|------------|",
    ...expectedPacks.map(
      (p) =>
        `| ${p} | ${mountMatrix[p].ok} | ${mountMatrix[p].skillPaths.length} |`,
    ),
    "",
    "## 每轮",
    "",
    "| # | Pack | 题 | 分 | check |",
    "|---|------|----|----|-------|",
    ...rows.map(
      (r) =>
        `| ${r.n} | ${r.pack} | ${r.title} | ${r.score} | ${r.check_ok ? "OK" : "FAIL"} |`,
    ),
    "",
    "## 稳定性结论",
    "",
    allCheckOk && roundTripOk
      ? "- 路由 / 挂载 / 开题契约 / 形态产物生成在本轮全部通过。"
      : "- 存在失败项，见 failRows / doctor。",
    "",
    failRows.length
      ? ["## 需关注", "", ...failRows.map((r) => `- #${r.n} ${r.pack} ${r.title} ${r.score}`)].join(
          "\n",
        )
      : "## 需关注\n\n- 无低分/失败轮次。",
    "",
    "## 生成效果观察",
    "",
    "- **chat**：轻量纪要 + 跨三仓升级提示。",
    "- **bh-dev-assist**：SDD 全套（clarify/spec/plan/派活/验收/交接）+ stage=done。",
    "- **bmad**：prd/architecture/epics/stories 文档链。",
    "- **superpowers**：clarifying/design-plan/tasks/verification。",
    "- **mattpocock**：grilling/spec/tickets/verification（ask-matt 路由）。",
    "",
    `产物根：\`design-docs/_sim-runs/${RUN_ID}/\` + 各 Pack output 下 \`stab-*\` topic。`,
    "",
  ].join("\n");

  write(path.join(RUN_DIR, "FINAL-synthesis.md"), md);
  write(SHOW_REPORT, md);

  console.log(`\nDONE → ${rel(path.join(RUN_DIR, "FINAL-synthesis.md"))}`);
  console.log("also →", rel(SHOW_REPORT));
  console.log("packCounts", packCounts);
  console.log("avg", avg.toFixed(1), "allCheckOk", allCheckOk, "roundTripOk", roundTripOk);

  if (!allCheckOk || !roundTripOk) process.exitCode = 1;
}

main();
