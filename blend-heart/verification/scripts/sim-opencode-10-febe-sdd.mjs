#!/usr/bin/env node
/**
 * 模拟 OpenCode：选 Pack → 开题 → 全流程产物 × 10 跨系统 FE↔BE 需求
 * 覆盖 packs.yaml 全部可选 Pack；bh-dev-assist 走 SDD 默认路径（clarify→spec→plan→execute→verify→deliver）
 * 不写业务仓代码。每轮复盘 + 终评 + 可执行优化清单。
 *
 *   cd blend-heart && node verification/scripts/sim-opencode-10-febe-sdd.mjs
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
const RUN_ID = "2026-07-21-febe-sdd-multipack";
const RUN_DIR = path.join(ROOT, "../design-docs/_sim-runs", RUN_ID);

/**
 * 系统 ID 必须来自本机 config/project_map.md（夹具三仓）：
 *   mall-admin (FE) · mallgoods (BE) · mallstock (BE)
 */
/** @type {Array<object>} */
const SCENARIOS = [
  {
    n: 1,
    slug: "admin-stock-badge",
    title: "后管商品列表展示可售库存角标",
    pack: "chat",
    intensity: "express",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "后管列表一次聚合商品与库存可售数，避免 N+1。",
    lens: "跨三仓却开 chat：应出现升级到 bh-dev-assist 的信号。",
  },
  {
    n: 2,
    slug: "admin-stock-edit",
    title: "后管改库存联动商品页刷新",
    pack: "bh-dev-assist",
    intensity: "full",
    systems: ["mall-admin", "mallstock", "mallgoods"],
    fe: "mall-admin",
    be: ["mallstock", "mallgoods"],
    summary: "改库存后 FE 刷新；goods 读库存一致性。",
    lens: "默认 Pack 全流程；FE∥BE 可并行。",
  },
  {
    n: 3,
    slug: "brand-crud-contract",
    title: "品牌 CRUD 前后端契约对齐",
    pack: "bmad",
    intensity: "full",
    systems: ["mall-admin", "mallgoods"],
    fe: "mall-admin",
    be: ["mallgoods"],
    summary: "后管品牌页与 mallgoods API 字段/错误码对齐。",
    lens: "BMAD 文档重；与 SDD 产物根分裂。",
  },
  {
    n: 4,
    slug: "goods-stock-create",
    title: "新建商品时初始化库存",
    pack: "superpowers",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "创建商品事务：写 goods + 初始化 stock。",
    lens: "SP 澄清→计划；跨两 BE。",
  },
  {
    n: 5,
    slug: "category-quick-fix",
    title: "类目名快改",
    pack: "chat",
    intensity: "express",
    systems: ["mall-admin", "mallgoods"],
    fe: "mall-admin",
    be: ["mallgoods"],
    summary: "后管类目行内编辑名称。",
    lens: "两仓轻改走 chat；仍应提示可控路径可选。",
  },
  {
    n: 6,
    slug: "stock-low-banner",
    title: "低库存横幅提示",
    pack: "bh-dev-assist",
    intensity: "full",
    systems: ["mall-admin", "mallstock"],
    fe: "mall-admin",
    be: ["mallstock"],
    summary: "列表页低库存阈值横幅；读 mallstock。",
    lens: "默认路径；一 FE 一 BE。",
  },
  {
    n: 7,
    slug: "goods-delete-cascade",
    title: "删商品级联清库存",
    pack: "bmad",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "删除商品时级联清理库存行并回显。",
    lens: "BMAD epic/story。",
  },
  {
    n: 8,
    slug: "goods-detail-stock",
    title: "商品详情页展示实时库存",
    pack: "bh-dev-assist",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "详情聚合商品主数据与实时库存。",
    lens: "默认 Pack；总规格写清聚合契约。",
  },
  {
    n: 9,
    slug: "stock-batch-adjust",
    title: "库存批量调整",
    pack: "superpowers",
    intensity: "full",
    systems: ["mall-admin", "mallstock"],
    fe: "mall-admin",
    be: ["mallstock"],
    summary: "后管批量加减库存与结果回显。",
    lens: "SP 小步计划。",
  },
  {
    n: 10,
    slug: "goods-stock-audit",
    title: "商品-库存对账视图",
    pack: "bh-dev-assist",
    intensity: "full",
    systems: ["mall-admin", "mallgoods", "mallstock"],
    fe: "mall-admin",
    be: ["mallgoods", "mallstock"],
    summary: "对账页标出有商品无库存/有库存无商品。",
    lens: "默认 Pack 收口；gateway + unit-test + validation。",
  },
];

const PACK_META = {
  chat: { agent: "bh-chat", route: "0", shape: "chat" },
  "bh-dev-assist": { agent: "bh-dev-assist", route: "1", shape: "orch" },
  bmad: { agent: "bh-bmad", route: "2", shape: "bmad" },
  superpowers: { agent: "bh-superpowers", route: "3", shape: "sp" },
};

const EVAL_DIMS = [
  "pack_route",
  "topic_contract",
  "fe_be_coverage",
  "sdd_artifacts",
  "stage_coherence",
  "worker_naming",
  "parallel_story",
  "continue_list",
  "legacy_redundancy",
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
  const hasFe = sc.systems.includes(sc.fe);
  const beOk = sc.be.every((b) => sc.systems.includes(b));
  return hasFe && beOk && sc.be.length >= 1;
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
    `# Feedback · ${sc.title} (chat)\n\n- 跨系统题走 chat 过轻\n- 需 welcome/chat 明示升级门禁\n`,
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
  write(path.join(dir, "feedback.md"), `# Feedback · ${sc.title} (bmad)\n\n- 文档链完整；与 bh-dev-assist SDD 无自动映射\n`);
  writeSimMeta(dir, sc);
}

function buildSpArtifacts(dir, sc, taskId) {
  write(
    path.join(dir, "clarifying.md"),
    `# Clarifying · ${sc.title}\n\n## Intent\n${sc.summary}\n\n## FE/BE\n- FE \`${sc.fe}\`\n- BE ${sc.be.map((s) => `\`${s}\``).join(", ")}\n\n> task_id: ${taskId}\n`,
  );
  write(path.join(dir, "design-plan.md"), `# Design Plan\n\n1. 钉 system_ids\n2. FE/BE 契约草案\n3. 小步验证（本模拟无代码）\n`);
  write(
    path.join(dir, "tasks.md"),
    `# Tasks\n\n- [x] 澄清（模拟）\n- [x] 计划（模拟）\n- [ ] FE 实现（跳过）\n- [ ] BE 实现（跳过）\n- [ ] 验证（跳过）\n`,
  );
  write(
    path.join(dir, "verification.md"),
    `# Verification\n\n| Check | Result |\n|-------|--------|\n| 契约可读 | pass |\n| 代码/测试 | n/a |\n`,
  );
  write(path.join(dir, "feedback.md"), `# Feedback · ${sc.title} (superpowers)\n\n- 计划友好；与 project_map warn 联动仍弱\n`);
  writeSimMeta(dir, sc);
}

/** bh-dev-assist：在 init 种子上补齐 SDD 全流程（模拟人批与执行） */
function buildOrchSddArtifacts(dir, sc, taskId) {
  const systems = sc.systems;

  write(
    path.join(dir, "clarify.md"),
    `# 需求澄清 · ${sc.title}\n\n## 问题与目标\n\n${sc.summary}\n\n## 非目标\n\n- 本模拟不改业务仓真实代码\n\n## 现状 / 历史要点\n\n- FE \`${sc.fe}\` 与 BE ${sc.be.map((s) => `\`${s}\``).join(", ")} 需对齐契约\n\n## 涉及系统 ID\n\n${systemsBlock(systems)}\n\n## 开放问题\n\n- （模拟已关闭）超时与降级策略取默认\n\n## 人确认\n\n- [x] 澄清完成，可写规格\n\n> worker: bh-worker-researcher · task_id: ${taskId}\n`,
  );

  const specRows = systems
    .map((s) => `| ${s} | [specs/${s}.md](./specs/${s}.md) |`)
    .join("\n");
  write(
    path.join(dir, "spec.md"),
    `# 总规格（SDD）· ${sc.title}\n\n> 编码与验收真源。推进见 [plan.md](./plan.md)。\n\n## 范围与非目标\n\n- 范围：${sc.summary}\n- 非目标：真实业务仓提交（模拟）\n\n## 跨系统契约\n\n- FE \`${sc.fe}\` 调用 BE：${sc.be.map((s) => `\`${s}\``).join(", ")}\n- 错误码与超时：按仓 AGENTS 默认\n\n## 分系统规格\n\n| 系统 ID | 规格 |\n|---------|------|\n${specRows}\n\n## 验收标准（可测）\n\n- FE 主路径可演示（模拟桩）\n- BE 契约字段齐全（文档）\n- 验收波勾选完成\n\n> worker: bh-worker-analysis\n`,
  );

  fs.mkdirSync(path.join(dir, "specs"), { recursive: true });
  for (const sys of systems) {
    const layer = sys === sc.fe ? "前端" : "后端";
    write(
      path.join(dir, "specs", `${sys}.md`),
      `# 分系统规格 · ${sys}\n\n> 本仓编码真源。总规格：[../spec.md](../spec.md)\n\n## 层\n\n${layer}\n\n## 行为与边界\n\n- 支撑：${sc.summary}\n\n## 接口 / 数据\n\n- （模拟）与跨系统契约对齐\n\n## 非目标（本系统）\n\n- 无真实代码\n\n## 本系统验收\n\n- [x] 规格可读（模拟）\n`,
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
    `- [x] ${4 + sc.be.length}. 可选 gateway 假处理（bh-worker-gateway）`,
    `- [x] ${5 + sc.be.length}. 后端单测桩（bh-worker-unittest）`,
    `- [x] ${6 + sc.be.length}. 对照规格验收（bh-worker-validation）`,
  ];
  write(
    path.join(dir, "plan.md"),
    `# 总计划（薄）· ${sc.title}\n\n## 目标\n\n- ${sc.summary}\n\n## 非目标\n\n- 真实业务仓提交（本模拟）\n\n## 规格（编码真源）\n\n- 总规格：[spec.md](./spec.md)\n- 澄清：[clarify.md](./clarify.md)\n\n## 涉及系统\n\n| 系统 ID | 层 | 分规格 | 分计划 |\n|---------|----|--------|--------|\n${planRows}\n\n## 依赖顺序\n\n1. 契约冻结（总规格）\n2. FE∥BE 可并行（capabilities parallel_allowed）\n3. gateway / unit-test / validation\n\n## 待办\n\n${todos.join("\n")}\n\n## 验收波\n\n- [x] V1. FE 主路径\n- [x] V2. BE 契约\n- [x] V3. 对照规格无缺口说明\n\n## 当前指针\n\n- stage: done\n- active_system: ${sc.fe}\n- 下一步: 已交付（模拟）\n`,
  );

  fs.mkdirSync(path.join(dir, "plans"), { recursive: true });
  for (const sys of systems) {
    write(
      path.join(dir, "plans", `${sys}.md`),
      `# 分系统计划 · ${sys}\n\n> 行为以 \`../specs/${sys}.md\` 为准；本页执行备忘。\n\n## 改动面（模拟）\n\n- 对照规格实现（跳过真实代码）\n\n## 本系统待办\n\n- [x] 读规格与 AGENTS.md\n- [x] 实现桩 / 短结论交回 bh-build\n`,
    );
  }

  write(
    path.join(dir, "dispatch-log.md"),
    `# 派活日志（模拟）\n\n| 序 | category | worker | system | parallel |\n|----|----------|--------|--------|----------|\n| 1 | research | bh-worker-researcher | — | — |\n| 2 | design | bh-worker-analysis | — | — |\n| 3 | frontend | bh-worker-frontend | ${sc.fe} | ∥ backend |\n${sc.be.map((b, i) => `| ${4 + i} | backend | bh-worker-backend | ${b} | ∥ frontend |`).join("\n")}\n| G | gateway_test | bh-worker-gateway | ${sc.be[0]} | optional |\n| U | gateway_test | bh-worker-unittest | ${sc.be[0]} | after BE |\n| V | validate | bh-worker-validation | — | verify |\n`,
  );

  write(
    path.join(dir, "validation-record.md"),
    `# 验收记录 · ${sc.title}\n\n对照 \`spec.md\` / \`specs/*\` 与验收波：\n\n- [x] V1–V3 通过（模拟文档交叉）\n- 实现 n/a（无业务仓代码）\n\n> worker: bh-worker-validation → @bh-build\n`,
  );

  write(
    path.join(dir, "agent_status.json"),
    JSON.stringify(
      {
        workflow: "bh-dev-assist",
        topic: sc.topicName,
        task_id: taskId,
        mode: "new",
        stage: "done",
        active_system: sc.fe,
        systems,
        verify_retry: 0,
        next_agent: "bh-build",
        notes: ["sim SDD full path", "FE∥BE", sc.summary],
      },
      null,
      2,
    ) + "\n",
  );

  write(
    path.join(dir, "feedback.md"),
    `# Feedback · ${sc.title} (bh-dev-assist)\n\n- SDD 链：clarify → spec → plan → execute → verify → deliver\n- FE \`${sc.fe}\` ∥ BE 已在派活日志体现\n`,
  );
  write(
    path.join(dir, "handoff.md"),
    `# Handoff · ${sc.title}\n\n- pack: bh-dev-assist\n- task_id: ${taskId}\n- systems: ${systems.join(", ")}\n- 无业务仓 diff（模拟）\n`,
  );
  writeSimMeta(dir, sc);
}

function buildArtifacts(dir, sc, taskId) {
  const shape = PACK_META[sc.pack].shape;
  if (shape === "chat") return buildChatArtifacts(dir, sc, taskId);
  if (shape === "bmad") return buildBmadArtifacts(dir, sc, taskId);
  if (shape === "sp") return buildSpArtifacts(dir, sc, taskId);
  return buildOrchSddArtifacts(dir, sc, taskId);
}

function scoreDim(ok, partial = false) {
  if (ok) return 2;
  if (partial) return 1;
  return 0;
}

function evaluateRound(sc, check, continueList, routeResult, dir) {
  /** @type {Record<string, {score:number,note:string}>} */
  const dims = {};
  const findings = [];

  const routeOk = routeResult?.ok !== false;
  dims.pack_route = {
    score: scoreDim(routeOk),
    note: `applyPackRoute(${sc.pack}) agent=${PACK_META[sc.pack].agent}`,
  };

  dims.topic_contract = {
    score: scoreDim(check.ok),
    note: check.ok ? "check ok" : check.errors?.map((e) => e.code).join(",") || "fail",
  };
  if (!check.ok) {
    findings.push({ angle: "契约", severity: "high", issue: dims.topic_contract.note });
  }

  const febe = assertFeBe(sc);
  dims.fe_be_coverage = {
    score: scoreDim(febe),
    note: febe ? `FE=${sc.fe}; BE=${sc.be.join(",")}` : "FE/BE 声明与 systems 不一致",
  };

  if (sc.pack === "bh-dev-assist") {
    const need = ["clarify.md", "spec.md", "plan.md", "validation-record.md", "handoff.md", "dispatch-log.md"];
    const missing = need.filter((f) => !fs.existsSync(path.join(dir, f)));
    const specsOk = sc.systems.every((s) => fs.existsSync(path.join(dir, "specs", `${s}.md`)));
    dims.sdd_artifacts = {
      score: scoreDim(missing.length === 0 && specsOk, missing.length <= 2),
      note: missing.length || !specsOk ? `缺 ${missing.join(",") || "specs"}` : "SDD 全套在盘",
    };
    let stage = "?";
    try {
      stage = JSON.parse(fs.readFileSync(path.join(dir, "agent_status.json"), "utf8")).stage;
    } catch {
      /* ignore */
    }
    dims.stage_coherence = {
      score: scoreDim(stage === "done"),
      note: `stage=${stage}（期望 done）`,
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
      note: workersOk ? "派活日志用 bh-worker-*" : "派活命名过期",
    };
    dims.parallel_story = {
      score: scoreDim(dispatch.includes("∥")),
      note: dispatch.includes("∥") ? "FE∥BE 已记录" : "缺并行说明",
    };
    dims.legacy_redundancy = {
      score: scoreDim(
        !fs.existsSync(path.join(dir, "feature-list.md")) &&
          !fs.existsSync(path.join(dir, "delivery-report.md")),
      ),
      note: "无旧 S1–S9 桩文件",
    };
    dims.upgrade_signal = { score: 2, note: "已在默认 Pack" };
  } else {
    dims.sdd_artifacts = { score: 1, note: `${sc.pack} 用方法论形态产物（非 SDD）` };
    dims.stage_coherence = { score: 1, note: "非 orch stage 机" };
    dims.worker_naming = { score: 2, note: "n/a" };
    dims.parallel_story = {
      score: scoreDim(true, true),
      note: "FE/BE 仅在文档层声明",
    };
    dims.legacy_redundancy = { score: 2, note: "n/a" };
    if (sc.pack === "chat" && sc.systems.length >= 3) {
      const notes = fs.readFileSync(path.join(dir, "session-notes.md"), "utf8");
      const hinted = notes.includes("bh-dev-assist");
      dims.upgrade_signal = {
        score: scoreDim(hinted),
        note: hinted ? "chat 纪要含升级建议" : "缺升级建议",
      };
      if (!hinted) {
        findings.push({ angle: "选型", severity: "medium", issue: "跨仓 chat 无升级提示" });
      }
    } else {
      dims.upgrade_signal = { score: 2, note: "非 chat 跨仓或仓数<3" };
    }
  }

  const hit = continueList.find((x) => x.topic === sc.topicName);
  dims.continue_list = {
    score: scoreDim(!!hit),
    note: hit ? `workflow=${hit.workflow || "?"}` : "续跑列表未见",
  };

  const total = EVAL_DIMS.reduce((s, k) => s + (dims[k]?.score || 0), 0);
  const max = EVAL_DIMS.length * 2;

  if (sc.lens) findings.push({ angle: "透镜", severity: "info", issue: sc.lens });

  return { dims, findings, total, max };
}

function writeRetro(sc, evalResult, paths) {
  const file = path.join(RUN_DIR, `iter-${String(sc.n).padStart(2, "0")}-retro.md`);
  const lines = [
    `# 复盘 · Iter ${sc.n} · ${sc.title}`,
    "",
    `- pack: \`${sc.pack}\` · score: **${evalResult.total}/${evalResult.max}**`,
    `- topic: \`${sc.topicName}\``,
    `- FE/BE: \`${sc.fe}\` / ${sc.be.map((s) => `\`${s}\``).join(", ")}`,
    `- 契约: \`${paths.contract}\``,
    "",
    "## 维度评分（0–2）",
    "",
    "| 维度 | 分 | 说明 |",
    "|------|----|------|",
  ];
  for (const k of EVAL_DIMS) {
    const d = evalResult.dims[k];
    lines.push(`| ${k} | ${d.score} | ${d.note} |`);
  }
  lines.push("", "## 发现", "");
  for (const f of evalResult.findings) {
    lines.push(`- **${f.severity}** [${f.angle}] ${f.issue}`);
  }
  lines.push("", "## 透镜", "", sc.lens || "（无）", "");
  write(file, lines.join("\n"));
  return file;
}

function collectOptimizations(allEvals) {
  /** @type {Array<{id:string,priority:string,action:string,evidence:string}>} */
  const opts = [];
  const chatCross = allEvals.filter((e) => e.pack === "chat" && e.systems.length >= 3);
  if (chatCross.some((e) => (e.eval.dims.upgrade_signal?.score || 0) < 2)) {
    opts.push({
      id: "OPT-chat-upgrade",
      priority: "P0",
      action: "bh-chat / bh-welcome：跨 ≥3 仓时强制提示改选 bh-dev-assist",
      evidence: "chat 轮 upgrade_signal",
    });
  }
  opts.push({
    id: "OPT-assert-workers",
    priority: "P0",
    action: "assert-bh-dev-assist-capabilities：校验 agents 为 bh-worker-* 且 stages 含 align（非仅 intent）",
    evidence: "命名已迁 bh-worker；断言仍弱",
  });
  opts.push({
    id: "OPT-retire-legacy-sim",
    priority: "P1",
    action: "旧 sim-opencode-10-topics / sim-bh-dev-assist-5rounds 的 S1–S9 桩改为委托本脚本或标 deprecated",
    evidence: "legacy_redundancy 维度；旧脚本仍写 delivery-report",
  });
  opts.push({
    id: "OPT-continue-workflow-label",
    priority: "P1",
    action: "续跑列表 UI/文案强制带 workflow + system_ids",
    evidence: "continue_list / 多 Pack 易串",
  });
  opts.push({
    id: "OPT-prompt-dispatch-template",
    priority: "P1",
    action: "bh-build 提示词增加派活填空模板（目标/系统/必读规格/禁止/是否∥）",
    evidence: "默认流程派活质量",
  });
  opts.push({
    id: "OPT-howto-pack-matrix",
    priority: "P2",
    action: "howto 增加「FE↔BE 跨仓选 Pack」对照表",
    evidence: "覆盖所有 pack 的选型成本",
  });
  return opts;
}

function writeSynthesis(rows, allEvals, packCounts, opts) {
  const file = path.join(RUN_DIR, "FINAL-synthesis.md");
  const avg =
    allEvals.reduce((s, e) => s + e.eval.total, 0) / Math.max(1, allEvals.length);
  const lines = [
    `# 终评 · ${RUN_ID}`,
    "",
    `平均分：**${avg.toFixed(1)}** / ${EVAL_DIMS.length * 2}`,
    "",
    "## Pack 覆盖",
    "",
    "```json",
    JSON.stringify(packCounts, null, 2),
    "```",
    "",
    "## 每轮",
    "",
    "| # | Pack | 题 | 分 | check |",
    "|---|------|----|----|-------|",
  ];
  for (const r of rows) {
    lines.push(
      `| ${r.n} | ${r.pack} | ${r.title} | ${r.score} | ${r.check_ok ? "OK" : "FAIL"} |`,
    );
  }
  lines.push("", "## 优化清单（将自动落地 P0/P1 能改的）", "");
  for (const o of opts) {
    lines.push(`- **${o.id}** (${o.priority}): ${o.action} — _${o.evidence}_`);
  }
  lines.push(
    "",
    "## 维度说明",
    "",
    EVAL_DIMS.map((d) => `- \`${d}\``).join("\n"),
    "",
  );
  write(file, lines.join("\n"));
  return file;
}

function main() {
  fs.mkdirSync(RUN_DIR, { recursive: true });

  const expectedPacks = ["chat", "bh-dev-assist", "bmad", "superpowers"];
  /** @type {Record<string, number>} */
  const packCounts = Object.fromEntries(expectedPacks.map((p) => [p, 0]));

  const rows = [];
  const allEvals = [];

  for (const raw of SCENARIOS) {
    const topicName = `sim-${String(raw.n).padStart(2, "0")}-${raw.slug}`;
    const sc = { ...raw, topicName };
    packCounts[sc.pack] = (packCounts[sc.pack] || 0) + 1;
    console.log(`\n==== Iter ${sc.n}/10 [${sc.pack}] ${sc.title} ====`);

    if (!assertFeBe(sc)) {
      throw new Error(`scenario ${sc.n} FE/BE 与 systems 不一致`);
    }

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

    const continueList = listTopicsNewestFirst(ROOT, { limit: 50, includeChat: true });
    const evalResult = evaluateRound(sc, check, continueList, routeResult, dir);
    allEvals.push({ ...sc, eval: evalResult });

    const retro = writeRetro(sc, evalResult, { contract: rel(init.contractPath) });
    rows.push({
      n: sc.n,
      title: sc.title,
      pack: sc.pack,
      topic: topicName,
      task_id: init.meta.task_id,
      check_ok: check.ok,
      score: `${evalResult.total}/${evalResult.max}`,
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
    if (!packCounts[p]) throw new Error(`Pack ${p} 未被任何题覆盖`);
  }

  const opts = collectOptimizations(allEvals);
  const synth = writeSynthesis(rows, allEvals, packCounts, opts);
  write(
    path.join(RUN_DIR, "summary.json"),
    JSON.stringify({ run: RUN_ID, packCounts, rows, optimizations: opts }, null, 2) + "\n",
  );
  write(
    path.join(RUN_DIR, "optimizations.json"),
    JSON.stringify({ run: RUN_ID, items: opts }, null, 2) + "\n",
  );

  console.log(`\nDONE → ${rel(synth)}`);
  console.log("packCounts", packCounts);
}

main();
