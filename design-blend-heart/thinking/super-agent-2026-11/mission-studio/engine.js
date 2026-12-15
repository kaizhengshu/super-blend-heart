/*
 * BH Mission Studio · 纯逻辑引擎（无依赖，浏览器/Node 通用）
 * - 场景、Pack 目录、图校验、自动布局
 * - Mission 模拟器：DAG 调度、并发、写冲突、闸门、报告、失败重试
 * UMD：浏览器挂 window.BHEngine，Node 走 module.exports
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BHEngine = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* ---------------- Pack 目录 ----------------
   * 前两个是 BH 已装 Pack；后四个是从 GitHub 高星项目挑选的候选 Pack。
   * 演示里用于「按场景挑最合适的 Pack」，不改变 BH 运行时。
   */
  const PACKS = [
    {
      id: "superpowers",
      name: "Superpowers",
      repo: "obra/superpowers",
      stars: 323978,
      installed: true,
      color: "#7c83f7",
      tagline: "先想清楚再写码：brainstorm → plan → TDD → review",
      bestFor: ["方案设计", "TDD 实现", "代码评审", "复杂迁移"],
      skills: ["brainstorming", "writing-plans", "tdd", "subagent-driven-development", "requesting-code-review"],
    },
    {
      id: "mattpocock",
      name: "Matt Pocock Skills",
      repo: "mattpocock/skills",
      stars: 330256,
      installed: true,
      color: "#14b8c6",
      tagline: "一线工程师手艺：类型、测试、重构、评审",
      bestFor: ["前端实现", "TypeScript", "测试", "联调回归"],
      skills: ["tdd", "code-review", "codebase-design", "writing-for-agents", "grilling"],
    },
    {
      id: "anthropic",
      name: "Anthropic Skills",
      repo: "anthropics/skills",
      stars: 198878,
      installed: false,
      color: "#c2740a",
      tagline: "官方文档/表格/PDF/演示稿技能",
      bestFor: ["迁移文档", "交付物排版", "PPT", "表格"],
      skills: ["docx", "pptx", "xlsx", "pdf", "artifacts-builder"],
    },
    {
      id: "addy",
      name: "Addy Agent Skills",
      repo: "addyosmani/agent-skills",
      stars: 119717,
      installed: false,
      color: "#19734a",
      tagline: "生产级工程：性能、可访问性、安全审查",
      bestFor: ["安全审计", "性能", "无障碍", "上线检查"],
      skills: ["performance", "accessibility", "security-review", "testing", "observability"],
    },
    {
      id: "research",
      name: "Academic Research",
      repo: "Imbad0202/academic-research-skills",
      stars: 58080,
      installed: false,
      color: "#8b5cf6",
      tagline: "调研 → 写 → 审 → 改 → 定稿",
      bestFor: ["调研", "文献综述", "白皮书", "方案对比"],
      skills: ["research", "literature-review", "academic-writing", "peer-review"],
    },
    {
      id: "science",
      name: "Scientific Skills",
      repo: "K-Dense-AI/scientific-agent-skills",
      stars: 58099,
      installed: false,
      color: "#0f766e",
      tagline: "数据分析、统计、科学计算与可视化",
      bestFor: ["数据分析", "指标核算", "实验设计", "图表"],
      skills: ["data-analysis", "statistics", "visualization", "notebook"],
    },
    {
      id: "core",
      name: "BH Core",
      repo: "blend-heart",
      stars: null,
      installed: true,
      color: "#59657a",
      tagline: "轻量编排：脚本、闸门、归档、通知",
      bestFor: ["脚本任务", "审批闸门", "归档发布", "复盘"],
      skills: ["bh-chat", "bh-update-topic-progress"],
    },
  ];

    function clockLabel(min) {
    const m = Math.max(0, Math.round(Number(min) || 0));
    return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0");
  }

  /** BH 控制台深链：节点在 BH 里就是一条普通 job */
  function bhLinks(node) {
    const base = "http://127.0.0.1:8787";
    const jobId = node.jobId || "job-" + node.id;
    const docs = buildTopicDocs(node, null);
    const topicId = docs ? docs.taskId : "";
    return {
      jobId,
      topicId,
      topic: topicId ? base + "/pack/topics/" + encodeURIComponent(topicId) : "",
      job: base + "/batch/jobs/" + encodeURIComponent(jobId) + "/edit",
      runs: base + "/batch/runs?jobId=" + encodeURIComponent(jobId) + (topicId ? "&topicId=" + encodeURIComponent(topicId) : ""),
      supervisor: base + "/batch/supervisor",
      jobs: base + "/batch/jobs",
    };
  }

  /* ---------------- 场景 ---------------- */
  const SCENARIOS = {
    migration: {
      id: "migration",
      title: "支付网关 v2 迁移",
      goal: "接口兼容、数据可回滚、灰度可控；两周内完成迁移并留下可复用流程。",
      pack: "superpowers",
      maxParallel: 2,
      budget: 1200000,
      mandate: {
        scope: "pay-gateway · src/pay/** · design-docs/**",
        strength: "explicit",
        policyVersion: "2026-11-22.3",
        rules: ["版本迁移"],
      },
      nodes: [
        {
          id: "r-api", title: "接口差异调研", type: "task", pack: "research", kind: "prompt",
          deps: [], simMs: 5200, tokens: 24,
          brief: "只读调研：v1→v2 接口差异、鉴权变化、下游依赖。产出 research/api-diff.md。",
        },
        {
          id: "r-data", title: "数据迁移调研", type: "task", pack: "research", kind: "prompt",
          deps: [], simMs: 6000, tokens: 26,
          brief: "只读调研：表结构差异、数据量、回滚窗口、双写可行性。",
        },
        {
          id: "design", title: "迁移方案设计", type: "task", pack: "superpowers", kind: "workflow",
          deps: ["r-api", "r-data"], simMs: 6500, tokens: 40,
          writeScope: ["design-docs/**"],
          topic: { id: "pay-v2-design", contract: "ok" },
          brief: "基于两份调研出方案：灰度、回滚、兼容层、验收口径。",
        },
        {
          id: "g-design", title: "设计评审", type: "gate", pack: "core",
          deps: ["design"],
          gate: {
            question: "灰度按 5% → 50% → 100% 推进，可以吗？",
            options: ["可以，按这个来", "改成 10% 起，更稳", "先补回滚演练"],
            impact: "影响回滚窗口与发布节奏",
          },
        },
        {
          id: "impl-api", title: "兼容层 + API 实现", type: "task", pack: "superpowers", kind: "workflow",
          deps: ["g-design"], simMs: 8000, tokens: 70,
          writeScope: ["src/api/**", "src/compat/**"],
          topic: { id: "pay-v2-impl-api", contract: "ok" },
          brief: "TDD 实现兼容层与 v2 API，保留 v1 读路径。",
        },
        {
          id: "impl-ui", title: "前端适配", type: "task", pack: "mattpocock", kind: "workflow",
          deps: ["g-design"], simMs: 7400, tokens: 52,
          writeScope: ["src/web/**"],
          brief: "按设计适配前端调用与错误码，只改声明范围。",
        },
        {
          id: "audit", title: "安全审计", type: "task", pack: "addy", kind: "prompt",
          deps: ["g-design"], simMs: 6200, tokens: 20,
          writeScope: [],
          brief: "只读审计：越权、注入、凭据泄漏、依赖漏洞。",
        },
        {
          id: "docs", title: "迁移文档与交付物", type: "task", pack: "anthropic", kind: "prompt",
          deps: ["g-design"], simMs: 5000, tokens: 16,
          writeScope: ["design-docs/**"],
          brief: "生成迁移手册、回滚步骤、对外说明（docx/pdf）。",
        },
        {
          id: "test", title: "联调与回归", type: "task", pack: "mattpocock", kind: "workflow",
          deps: ["impl-api", "impl-ui", "audit"], simMs: 7000, tokens: 38,
          writeScope: ["test/**"], failOnce: true,
          brief: "汇总三侧产物跑联调与回归；失败按归属回退，不整体重跑。",
        },
        {
          id: "g-test", title: "发布评审", type: "gate", pack: "core",
          deps: ["test"],
          gate: {
            question: "回归通过，是否进入 5% 灰度？",
            options: ["进入灰度", "先修性能再发", "只发内部环境"],
            impact: "影响线上流量与回滚窗口",
          },
        },
        {
          id: "release", title: "归档与发布", type: "script", pack: "core", kind: "script",
          deps: ["g-test"], simMs: 2200, tokens: 1,
          brief: "确定性脚本：归档产物、写交付记录、发通知。",
        },
        {
          id: "retro", title: "复盘与沉淀", type: "join", pack: "core", kind: "script",
          deps: ["release"], simMs: 1800, tokens: 1,
          brief: "生成 retro.md，提炼可复用模板候选。",
        },
      ],
    },

    whitepaper: {
      id: "whitepaper",
      title: "行业白皮书调研",
      goal: "三周内产出一份有数据支撑、可对外发布的行业白皮书。",
      pack: "research",
      maxParallel: 3,
      budget: 800000,
      mandate: {
        scope: "行业研究 · design-docs/**",
        strength: "explicit",
        policyVersion: "2026-11-22.3",
        rules: ["对外发布"],
      },
      nodes: [
        { id: "wp-admit", title: "选题准入", type: "script", pack: "core", kind: "script", deps: [], simMs: 1000, tokens: 1, brief: "确认选题价值与合规边界。" },
        { id: "wp-lit", title: "文献与竞品扫描", type: "task", pack: "research", kind: "prompt", deps: ["wp-admit"], simMs: 6000, tokens: 40, brief: "收集 20 篇一手资料与 5 个竞品。" },
        { id: "wp-data", title: "数据与图表", type: "task", pack: "science", kind: "workflow", deps: ["wp-admit"], simMs: 6500, tokens: 35, writeScope: ["data/**"], brief: "清洗数据、算指标、出图。" },
        { id: "wp-outline", title: "提纲与叙事", type: "task", pack: "research", kind: "prompt", deps: ["wp-lit", "wp-data"], simMs: 4500, tokens: 18, writeScope: ["design-docs/**"], brief: "定结构、定论点、定证据链。" },
        { id: "wp-draft", title: "正文初稿", type: "task", pack: "research", kind: "workflow", deps: ["wp-outline"], simMs: 8000, tokens: 60, writeScope: ["design-docs/**"], brief: "按提纲写正文，引用必须可追溯。" },
        { id: "wp-gate", title: "事实与合规评审", type: "gate", pack: "core", deps: ["wp-draft"], gate: { question: "初稿事实核对与合规检查是否通过？", options: ["通过，进入排版", "退回补证据", "删减敏感段落"], impact: "影响对外发布" } },
        { id: "wp-format", title: "排版与交付物", type: "task", pack: "anthropic", kind: "prompt", deps: ["wp-gate"], simMs: 4000, tokens: 12, writeScope: ["design-docs/**"], brief: "生成 docx/pdf 与图表附录。" },
        { id: "wp-publish", title: "发布与归档", type: "script", pack: "core", kind: "script", deps: ["wp-format"], simMs: 1800, tokens: 1, brief: "归档、生成分享页、发通知。" },
      ],
    },

    incident: {
      id: "incident",
      title: "线上故障应急修复",
      goal: "30 分钟内定位并修复支付成功率下跌，带复盘。",
      pack: "addy",
      maxParallel: 2,
      budget: 400000,
      mandate: {
        scope: "支付线上 · src/pay/** · 日志只读",
        strength: "explicit",
        policyVersion: "2026-11-22.3",
        rules: ["P0 故障"],
      },
      nodes: [
        { id: "in-alert", title: "告警分诊", type: "script", pack: "core", kind: "script", deps: [], simMs: 900, tokens: 1, brief: "解析告警、定位受影响系统与时间窗。" },
        { id: "in-triage", title: "影响面评估", type: "task", pack: "addy", kind: "prompt", deps: ["in-alert"], simMs: 3000, tokens: 10, brief: "评估影响用户数、资金风险、是否回滚。" },
        { id: "in-repro", title: "复现与取证", type: "script", pack: "core", kind: "script", deps: ["in-triage"], simMs: 2200, tokens: 1, brief: "拉日志、比对版本、固化证据。" },
        { id: "in-fix", title: "修复实现", type: "task", pack: "superpowers", kind: "workflow", deps: ["in-repro"], simMs: 5200, tokens: 30, writeScope: ["src/pay/**"], failOnce: true, brief: "最小改动修复，附回归用例。" },
        { id: "in-verify", title: "验证与灰度", type: "task", pack: "mattpocock", kind: "workflow", deps: ["in-fix"], simMs: 3600, tokens: 14, writeScope: ["test/**"], brief: "验证成功率恢复，观察 10 分钟。" },
        { id: "in-gate", title: "是否全量", type: "gate", pack: "core", deps: ["in-verify"], gate: { question: "灰度 10 分钟无异常，是否全量？", options: ["全量", "再观察 30 分钟", "回滚"], impact: "影响线上稳定性" } },
        { id: "in-retro", title: "事故复盘", type: "join", pack: "anthropic", kind: "prompt", deps: ["in-gate"], simMs: 3000, tokens: 10, brief: "生成复盘文档：时间线、根因、改进项。" },
      ],
    },

    mission: {
      id: "mission",
      title: "融融接手的迁移任务",
      goal: "融融把「支付网关 v2 迁移」拆成 5 件事：1 点并行调研与归档脚本，2 点出设计（等你批），3 点开工实现（等你批），3:30 验证并交付。",
      brief: "你只说了目标，没有排期。融融负责拆解、定时、催办、汇总；关键节点按配置停下来等你点头。",
      planBy: "融融",
      pack: "superpowers",
      maxParallel: 2,
      budget: 900000,
      tickSec: 60,
      manualRunPolicy: "record",
      closePolicy: "on-plan",
      exceptions: {
        missedSlot: "run-late",
        nodeTimeoutMin: 30,
        maxAttempts: 3,
        approvalTimeoutMin: 60,
        onBudget: "pause",
        onPoison: "quarantine",
        onPartial: "report-and-hold",
        onClose: "finish-running",
      },
      mandate: {
        scope: "pay-gateway · src/pay/** · design-docs/**",
        strength: "explicit",
        policyVersion: "2026-11-23.1",
        rules: ["版本迁移", "关键节点人工审批"],
      },
      nodes: [
        {
          id: "m-research",
          title: "接口差异调研",
          type: "task",
          pack: "research",
          kind: "prompt",
          deps: [],
          dispatchAt: 60,
          approval: "auto",
          simMs: 900,
          tokens: 8,
          brief: "对比 v1/v2 接口、字段与错误码，产出差异清单。",
          evidence: ["design-docs/research/pay-v2/interface-diff.md"],
        },
        {
          id: "m-script",
          title: "归档脚本升级",
          type: "task",
          pack: "core",
          kind: "script",
          deps: [],
          dispatchAt: 60,
          approval: "auto",
          simMs: 600,
          tokens: 1,
          brief: "升级归档脚本，独立于调研，1 点并行跑。",
          evidence: ["tools/archive/pay-v2.mjs"],
        },
        {
          id: "m-design",
          title: "迁移方案设计",
          type: "task",
          pack: "superpowers",
          kind: "workflow",
          deps: ["m-research"],
          dispatchAt: 120,
          approval: "human",
          simMs: 1000,
          tokens: 28,
          writeScope: ["design-docs/**"],
          brief: "基于调研出方案：灰度、回滚、兼容层、验收口径。",
          evidence: ["design-docs/superpowers/pay-v2/design.md"],
        },
        {
          id: "m-impl",
          title: "兼容层与 API 实现",
          type: "task",
          pack: "mattpocock",
          kind: "workflow",
          deps: ["m-design"],
          dispatchAt: 180,
          approval: "human",
          simMs: 1200,
          tokens: 30,
          writeScope: ["src/**"],
          brief: "实现兼容层与 API 适配，附单元测试。",
          evidence: ["src/pay/compat.ts", "test/pay/compat.test.ts"],
        },
        {
          id: "m-verify",
          title: "验证与交付",
          type: "task",
          pack: "core",
          kind: "script",
          deps: ["m-impl", "m-script"],
          dispatchAt: 210,
          approval: "observe",
          simMs: 700,
          tokens: 1,
          brief: "跑回归、生成验收摘要并归档。",
          evidence: ["control/batch/runs/pay-v2/verification.md"],
        },
      ],
    },

    stuck: {
      id: "stuck",
      title: "卡住的研发任务",
      goal: "演示研发任务卡壳时，等人批还是强推：继续等、催办、强制完成、转人工、重规划，五种选择各自发生什么。",
      pack: "superpowers",
      maxParallel: 2,
      budget: 300000,
      mandate: {
        scope: "pay-gateway · src/pay/**",
        strength: "explicit",
        policyVersion: "2026-11-22.3",
        rules: ["卡壳处理"],
      },
      nodes: [
        { id: "st-req", title: "问题复现", type: "task", pack: "research", kind: "prompt", deps: [], simMs: 2500, tokens: 6, brief: "复现问题并固化最小用例。" },
        { id: "st-fix", title: "修复方案实现", type: "task", pack: "superpowers", kind: "workflow", deps: ["st-req"], simMs: 6000, tokens: 30, writeScope: ["src/pay/**"], stuckAt: 0.55, brief: "实现修复；这里会卡住，等待人决定。" },
        { id: "st-verify", title: "验证与回归", type: "task", pack: "mattpocock", kind: "workflow", deps: ["st-fix"], simMs: 4000, tokens: 12, writeScope: ["test/**"], brief: "验证修复，跑回归。" },
        { id: "st-retro", title: "复盘归档", type: "script", pack: "core", kind: "script", deps: ["st-verify"], simMs: 1500, tokens: 1, brief: "生成复盘与归档。" },
      ],
    },
  };

  assignPhases(SCENARIOS.migration, {
    调研: ["r-api", "r-data"],
    设计: ["design", "g-design"],
    实现: ["impl-api", "impl-ui", "audit", "docs"],
    验证: ["test", "g-test"],
    发布: ["release", "retro"],
  });
  assignPhases(SCENARIOS.whitepaper, {
    准入: ["wp-admit"],
    调研: ["wp-lit", "wp-data"],
    写作: ["wp-outline", "wp-draft"],
    评审: ["wp-gate"],
    交付: ["wp-format", "wp-publish"],
  });
  assignPhases(SCENARIOS.incident, {
    分诊: ["in-alert", "in-triage", "in-repro"],
    修复: ["in-fix"],
    验证: ["in-verify", "in-gate"],
    复盘: ["in-retro"],
  });
  assignPhases(SCENARIOS.mission, {
    调研: ["m-research", "m-script"],
    设计: ["m-design"],
    实现: ["m-impl"],
    验证: ["m-verify"],
  });
  assignPhases(SCENARIOS.stuck, {
    复现: ["st-req"],
    修复: ["st-fix"],
    验证: ["st-verify"],
    复盘: ["st-retro"],
  });

  /* ---------------- 图工具 ---------------- */
  const clone = (o) => JSON.parse(JSON.stringify(o));

  /** 按显式映射把节点归到阶段（顺序即列顺序） */
  function assignPhases(plan, map) {
    plan.phases = Object.keys(map);
    plan.nodes.forEach((n) => {
      const name = plan.phases.find((p) => map[p].includes(n.id)) || "其他";
      n.phase = name;
      n._phaseIndex = plan.phases.indexOf(name);
    });
    return plan;
  }

  function nodeMap(plan) {
    const m = {};
    (plan.nodes || []).forEach((n) => (m[n.id] = n));
    return m;
  }

  function topoOrder(plan) {
    const nodes = plan.nodes || [];
    const byId = nodeMap(plan);
    const indeg = {};
    const adj = {};
    nodes.forEach((n) => {
      indeg[n.id] = 0;
      adj[n.id] = [];
    });
    nodes.forEach((n) => {
      (n.deps || []).forEach((d) => {
        if (byId[d]) {
          adj[d].push(n.id);
          indeg[n.id]++;
        }
      });
    });
    const q = nodes.filter((n) => indeg[n.id] === 0).map((n) => n.id);
    const out = [];
    while (q.length) {
      const id = q.shift();
      out.push(id);
      adj[id].forEach((t) => {
        indeg[t]--;
        if (indeg[t] === 0) q.push(t);
      });
    }
    return out.length === nodes.length ? out : null;
  }

  function validatePlan(plan) {
    const errors = [];
    const warnings = [];
    const nodes = plan.nodes || [];
    const ids = new Set();
    nodes.forEach((n) => {
      if (!n.id) errors.push({ node: n.id, msg: "节点缺少 id" });
      if (ids.has(n.id)) errors.push({ node: n.id, msg: "节点 id 重复" });
      ids.add(n.id);
    });
    nodes.forEach((n) => {
      (n.deps || []).forEach((d) => {
        if (!ids.has(d)) errors.push({ node: n.id, msg: `依赖不存在：${d}` });
        if (d === n.id) errors.push({ node: n.id, msg: "节点依赖自己" });
      });
      if (n.type === "gate" && !(n.gate && n.gate.question)) {
        warnings.push({ node: n.id, msg: "闸门没有结构化问题（Attention）" });
      }
      if (n.type === "task" && !(n.brief || "").trim()) {
        warnings.push({ node: n.id, msg: "任务没有 brief" });
      }
    });
    if (nodes.length && !topoOrder(plan)) errors.push({ msg: "存在环：DAG 不成立" });
    // 写范围冲突：可能并行的写节点
    const writable = nodes.filter((n) => (n.writeScope || []).length);
    for (let i = 0; i < writable.length; i++) {
      for (let j = i + 1; j < writable.length; j++) {
        if (
          scopesOverlap(writable[i].writeScope, writable[j].writeScope) &&
          !isAncestor(plan, writable[i].id, writable[j].id) &&
          !isAncestor(plan, writable[j].id, writable[i].id)
        ) {
          warnings.push({
            node: writable[i].id,
            msg: `写范围与 ${writable[j].id} 可能重叠，调度时会串行`,
          });
        }
      }
    }
    return { ok: errors.length === 0, errors, warnings };
  }

  function scopeBase(s) {
    return String(s).replace(/\/\*\*?$/, "").replace(/\*+$/, "");
  }
  function scopesOverlap(a, b) {
    const as = (a || []).map(scopeBase).filter(Boolean);
    const bs = (b || []).map(scopeBase).filter(Boolean);
    return as.some((x) => bs.some((y) => x === y || x.startsWith(y + "/") || y.startsWith(x + "/")));
  }
  /** a 是否是 b 的祖先（判断顺序写节点是否真的会并发） */
  function isAncestor(plan, a, b) {
    const by = nodeMap(plan);
    const seen = new Set();
    const walk = (id) => {
      for (const d of (by[id] && by[id].deps) || []) {
        if (d === a) return true;
        if (!seen.has(d)) {
          seen.add(d);
          if (walk(d)) return true;
        }
      }
      return false;
    };
    return walk(b);
  }

  /** 阶段泳道布局：阶段从左到右，阶段内节点自上而下 */
  function layoutPlan(plan, opts) {
    const o = opts || {};
    const phaseW = o.phaseW || 236;
    const rowH = o.rowH || 126;
    const padX = o.padX || 88;
    const padY = o.padY || 66;
    const order = topoOrder(plan) || (plan.nodes || []).map((n) => n.id);
    const byId = nodeMap(plan);
    const depth = {};
    order.forEach((id) => {
      const n = byId[id];
      const d = (n.deps || []).reduce((m, dep) => Math.max(m, (depth[dep] || 0) + 1), 0);
      depth[id] = d;
    });
    const lanes = {};
    order.forEach((id) => {
      const n = byId[id];
      const p = n._phaseIndex != null ? n._phaseIndex : Math.floor(depth[id] / 2);
      n._phaseIndex = p;
      n.phase = n.phase || "阶段" + (p + 1);
      (lanes[p] = lanes[p] || []).push(id);
    });
    if (!plan.phases || !plan.phases.length) {
      plan.phases = [...new Set(plan.nodes.map((n) => n.phase))];
    }
    Object.keys(lanes)
      .map(Number)
      .sort((a, b) => a - b)
      .forEach((p) => {
        lanes[p].forEach((id, i) => {
          const n = byId[id];
          n.x = padX + p * phaseW;
          n.y = padY + i * rowH;
          n._phaseIndex = p;
          n._lane = i;
          n._depth = depth[id];
        });
      });
    return plan;
  }

  /* ---------------- 模拟器 ---------------- */
  const TERMINAL = { succeeded: true, blocked: true, cancelled: true };

  class Mission {
    constructor(plan, opts) {
      this.plan = clone(plan);
      this.opts = Object.assign({ autoApprove: false, maxParallel: plan.maxParallel || 2, autoStuck: "ask" }, opts || {});
      this.events = [];
      this.reports = [];
      this.attentions = [];
      this.reset();
    }

    reset() {
      this.nodes = nodeMap(this.plan);
      this.state = {};
      Object.keys(this.nodes).forEach((id) => {
        const at = this.nodes[id].dispatchAt || 0;
        this.state[id] = {
          status: at > 0 ? "scheduled" : "pending",
          progress: 0,
          attempt: 0,
          tokens: 0,
          startedAt: null,
          finishedAt: null,
          recovered: false,
          stuck: false,
          stuckResolved: false,
        };
      });
      this.elapsed = 0;
      this.clockMin = 0;
      this.tokens = 0;
      this.status = "idle";
      this.events = [];
      this.reports = [];
      this.attentions = [];
      this.final = null;
      this.monitor = { ticks: 0, lastCheck: 0, nextCheck: 1, intervalMin: 1 };
      this.seq = 0;
    }

    emit(type, nodeId, msg, extra) {
      const e = Object.assign(
        { i: ++this.seq, at: Math.round(this.elapsed), clock: Math.round(this.clockMin || 0), type, nodeId: nodeId || null, msg },
        extra || {},
      );
      this.events.push(e);
      return e;
    }

    start() {
      if (this.status === "idle") {
        this.status = "running";
        this.emit("mission", null, "Mission 已准入，开始调度");
        if (this.plan.planBy) {
          this.emit("plan", null, this.plan.planBy + " 已拆成 " + Object.keys(this.nodes).length + " 件事，按计划调度");
        }
      }
      return this;
    }

    runningTasks() {
      return Object.keys(this.nodes).filter(
        (id) => this.nodes[id].type !== "gate" && this.state[id].status === "running",
      );
    }

    depsDone(id) {
      const n = this.nodes[id];
      return (n.deps || []).every((d) => this.state[d] && this.state[d].status === "done");
    }

    startable() {
      return Object.keys(this.nodes)
        .filter((id) => {
          const n = this.nodes[id];
          const s = this.state[id];
          if (n.type === "gate") return false;
          if (s.status !== "pending") return false;
          if (this.clockMin < (n.dispatchAt || 0)) return false;
          return this.depsDone(id);
        })
        .sort((a, b) => (this.nodes[a].dispatchAt || 0) - (this.nodes[b].dispatchAt || 0) || (this.nodes[a].x || 0) - (this.nodes[b].x || 0) || a.localeCompare(b));
    }

    conflict(node, runningIds) {
      if (!(node.writeScope || []).length) return false;
      return runningIds.some((rid) => scopesOverlap(node.writeScope, this.nodes[rid].writeScope || []));
    }

    tick(dt) {
      if (this.status === "paused" || TERMINAL[this.status]) return this;
      this.elapsed += dt;
      this.clockMin += dt / 20;
      this.monitor.ticks += 1;
      this.monitor.lastCheck = Math.round(this.clockMin);
      this.monitor.nextCheck = this.monitor.lastCheck + this.monitor.intervalMin;

      // 0) 到点：计划中的节点转为可派工
      Object.keys(this.nodes).forEach((id) => {
        const n = this.nodes[id];
        const s = this.state[id];
        if (s.status === "scheduled" && this.clockMin >= (n.dispatchAt || 0)) {
          s.status = "pending";
          this.emit("due", id, "到点 " + clockLabel(n.dispatchAt || 0) + "，检查依赖");
        }
      });

      // 0) 卡壳策略：auto 模式下自动处置
      if (this.opts.autoStuck && this.opts.autoStuck !== "ask") {
        const a = this.attentions.find((x) => x.kind === "stuck");
        if (a) this.resolveStuck(a.nodeId, this.opts.autoStuck);
      }

      // 1) 闸门：依赖满足即等待或自动通过
      Object.keys(this.nodes).forEach((id) => {
        const n = this.nodes[id];
        const s = this.state[id];
        if (n.type !== "gate" || s.status !== "pending" || !this.depsDone(id)) return;
        if (this.opts.autoApprove) {
          s.status = "done";
          s.finishedAt = this.elapsed;
          this.reports.push({ nodeId: id, state: "ready", summary: "自动通过（演示模式）", at: this.elapsed });
          this.emit("gate", id, "闸门自动通过（演示模式）");
        } else {
          s.status = "awaiting";
          const g = n.gate || {};
          this.attentions.push({
            nodeId: id,
            question: g.question || "是否继续？",
            options: g.options || ["通过", "驳回"],
            impact: g.impact || "",
            at: this.elapsed,
          });
          this.emit("attention", id, "需要人工决定：" + (g.question || ""));
          this.status = "waiting_human";
        }
      });

      // 2) 派工
      let running = this.runningTasks();
      for (const id of this.startable()) {
        if (running.length >= this.opts.maxParallel) break;
        const n = this.nodes[id];
        if (this.conflict(n, running)) {
          this.emit("queue", id, "写范围与在跑节点重叠，排队");
          continue;
        }
        const s = this.state[id];
        s.status = "running";
        s.progress = 0;
        s.attempt += 1;
        s.startedAt = this.elapsed;
        running.push(id);
        const deps = n.deps || [];
        this.emit("dispatch", id, `派工 ${n.pack}·${n.kind || "task"}（第 ${s.attempt} 次）` + (deps.length ? ` · 收到 ${deps.join("、")} 的报告` : ""));
      }

      // 3) 推进
      let anyRunning = false;
      Object.keys(this.nodes).forEach((id) => {
        const n = this.nodes[id];
        const s = this.state[id];
        if (s.status !== "running") return;
        anyRunning = true;
        if (s.stuck) return;
        s.progress += dt / Math.max(400, n.simMs || 4000);
        if (n.stuckAt && s.progress >= n.stuckAt && !s.stuckResolved) {
          s.progress = n.stuckAt;
          s.stuck = true;
          this.attentions.push({
            nodeId: id,
            kind: "stuck",
            question: "「" + (n.title || id) + "」有一阵没有实质进展了，你想怎么处理？",
            options: ["继续等", "催办一下", "强制完成", "转人工重做", "重规划"],
            impact: "继续等可能拖慢整体；强推会留下风险；转人工/重规划会重置这一段",
            at: this.elapsed,
          });
          this.emit("stuck", id, "卡住了：等待人决定");
          this.status = "waiting_human";
          return;
        }
        if (s.progress < 1) return;
        s.progress = 1;
        s.finishedAt = this.elapsed;
        if (n.failOnce && s.attempt === 1 && !s.recovered) {
          s.status = "failed";
          this.reports.push({
            nodeId: id,
            state: "failed",
            summary: "回归失败（演示：第一次故意失败）",
            at: this.elapsed,
            clock: Math.round(this.clockMin),
          });
          this.emit("failed", id, "执行失败：第一次故意失败，等待重试");
        } else if (n.approval === "human" && !this.opts.autoApprove) {
          s.status = "awaiting";
          this.attentions.push({
            nodeId: id,
            kind: "approval",
            question: "「" + (n.title || id) + "」已完成，是否接受这个结果？",
            options: ["通过", "驳回"],
            impact: "通过后解锁下游；驳回会卡住依赖它的任务",
            at: this.elapsed,
          });
          this.emit("attention", id, "等你验收：" + (n.title || id));
          this.status = "waiting_human";
        } else {
          this.finishNode(id, n, s, n.approval === "observe" ? "已通知（不阻塞）" : "");
        }
      });

      // 4) 状态收敛
      const ids = Object.keys(this.nodes);
      const allDone = ids.every((id) => this.state[id].status === "done");
      if (allDone) {
        const evidence = ids.reduce((acc, id) => acc.concat(this.nodes[id].evidence || []), []);
        this.final = {
          summary: `${ids.length} 件事全部完成，交付 ${evidence.length} 个产物`,
          evidence,
          at: this.elapsed,
          clock: Math.round(this.clockMin),
        };
        this.status = "succeeded";
        this.emit("mission", null, "融融收口：" + this.final.summary, { evidence });
        return this;
      }
      const failed = ids.filter((id) => this.state[id].status === "failed");
      const ready = this.startable();
      const runningNow = this.runningTasks();
      if (!runningNow.length && !ready.length && failed.length) {
        this.status = "blocked";
        this.emit("mission", null, "无可执行节点且有失败，Mission 阻塞");
      } else if (this.status === "waiting_human" && !this.attentions.length) {
        this.status = "running";
      } else if (this.status !== "waiting_human") {
        this.status = "running";
      }
      return this;
    }

    /** 这一层到底带来了什么增量：用来判断「是否需要 Mission」 */
    justification() {
      const nodes = Object.values(this.nodes);
      return {
        jobs: nodes.length,
        kinds: [...new Set(nodes.map((n) => n.kind).filter(Boolean))],
        packs: [...new Set(nodes.map((n) => n.pack).filter(Boolean))],
        scheduled: nodes.filter((n) => n.dispatchAt != null).length,
        approvals: nodes.filter((n) => n.approval === "human").length,
        deps: nodes.reduce((acc, n) => acc + (n.deps || []).length, 0),
        parallel: this.opts.maxParallel,
      };
    }

    /** 融融全天值守：由 scheduler tick 驱动，不是第二个进程 */
    monitorInfo() {
      const ids = Object.keys(this.nodes);
      return {
        mode: "scheduler tick",
        intervalMin: this.monitor.intervalMin,
        ticks: this.monitor.ticks,
        lastCheck: this.monitor.lastCheck,
        nextCheck: this.monitor.nextCheck,
        watching: ids.filter((id) => !["done", "failed"].includes(this.state[id].status)).length,
        waiting: this.attentions.length,
        state: this.status,
      };
    }

    /** 每个大上下文一条持久记录：父只读子报告，不读完整轨迹 */
    contextRecord(nodeId) {
      const mid = String(this.plan.id || "mission");
      const rootId = "mission:" + mid;
      const nodeRows = {};
      Object.keys(this.nodes).forEach((id) => {
        const s = this.state[id];
        nodeRows[id] = {
          contextId: "node:" + mid + "/" + id,
          state: s.status,
          attempts: s.attempt,
          tokens: s.tokens,
          evidence: (this.nodes[id].evidence || []).length,
        };
      });
      const root = {
        contextId: rootId,
        kind: "mission",
        parent: null,
        goal: this.plan.goal || this.plan.title || mid,
        planRev: 1,
        state: this.status,
        clock: Math.round(this.clockMin),
        tokens: this.tokens,
        budget: this.plan.budget || null,
        policyVersion: this.plan.mandate ? this.plan.mandate.policyVersion : null,
        nodes: nodeRows,
        openQuestions: this.attentions.length,
        checkpoints: ["checkpoints/" + mid + "/latest.json"],
        ledger: "control/batch/missions/" + mid + "/events.jsonl",
        parentSees: "report + evidence only",
        updatedAt: new Date().toISOString(),
      };
      if (!nodeId) return root;
      const n = this.nodes[nodeId];
      const s = this.state[nodeId];
      if (!n || !s) return null;
      const loaded =
        n.kind === "workflow"
          ? ["task-topic.md", "topic-progress.md", n.brief ? "brief" : "", "pack:" + n.pack].filter(Boolean)
          : n.kind === "prompt"
            ? [n.brief ? "brief" : "", "skills", "pack:" + n.pack].filter(Boolean)
            : [n.brief ? "brief" : "", "script:" + (n.scriptPath || n.pack)].filter(Boolean);
      return {
        contextId: "node:" + mid + "/" + nodeId,
        parent: rootId,
        kind: n.kind || n.type,
        pack: n.pack,
        title: n.title || nodeId,
        goal: n.brief || n.title || nodeId,
        state: s.status,
        attempts: s.attempt,
        progress: Math.round((s.progress || 0) * 100),
        clock: Math.round(this.clockMin),
        tokens: s.tokens,
        writeScope: n.writeScope || [],
        loaded,
        evidence: n.evidence || [],
        inbox: this.attentions.filter((a) => a.nodeId === nodeId),
        checkpoint: "checkpoints/" + mid + "/" + nodeId + ".json",
        parentSees: "report + evidence only",
        updatedAt: new Date().toISOString(),
      };
    }

    finishNode(id, n, s, note) {
      s.status = "done";
      s.tokens = n.tokens || 0;
      this.tokens += s.tokens;
      const summary = (n.title || id) + " 完成" + (note ? " · " + note : "");
      this.reports.push({
        nodeId: id,
        state: "ready",
        summary,
        evidence: n.evidence || [],
        at: this.elapsed,
        clock: Math.round(this.clockMin),
      });
      this.emit("done", id, "完成 · " + s.tokens + "k tokens" + (note ? " · " + note : ""), {
        evidence: n.evidence || [],
      });
      this.emit("handoff", id, "报告已放进融融的收件箱" + ((n.evidence || []).length ? " · " + n.evidence.length + " 个产物" : ""), {
        evidence: n.evidence || [],
      });
    }

    approve(nodeId, decision, note) {
      const s = this.state[nodeId];
      if (!s || s.status !== "awaiting") return false;
      const d = decision || "通过";
      const att = this.attentions.find((a) => a.nodeId === nodeId);
      const isApproval = att && att.kind === "approval";
      this.attentions = this.attentions.filter((a) => a.nodeId !== nodeId);
      if (isApproval) {
        this.finishNode(nodeId, this.nodes[nodeId], s, "人工验收通过" + (note ? " · " + note : ""));
        this.emit("approve", nodeId, "人工验收通过" + (note ? " · " + note : ""));
      } else {
        s.status = "done";
        s.finishedAt = this.elapsed;
        this.reports.push({ nodeId, state: "ready", summary: `人工决定：${d}${note ? " · " + note : ""}`, at: this.elapsed, clock: Math.round(this.clockMin) });
        this.emit("approve", nodeId, `人工决定：${d}${note ? " · " + note : ""}`);
      }
      if (this.status === "waiting_human" && !this.attentions.length) this.status = "running";
      return true;
    }

    reject(nodeId, note) {
      const s = this.state[nodeId];
      if (!s || s.status !== "awaiting") return false;
      const att = this.attentions.find((a) => a.nodeId === nodeId);
      const isApproval = att && att.kind === "approval";
      s.status = "failed";
      s.finishedAt = this.elapsed;
      this.attentions = this.attentions.filter((a) => a.nodeId !== nodeId);
      this.reports.push({
        nodeId,
        state: "failed",
        summary: (isApproval ? "验收驳回" : "驳回") + (note ? "：" + note : ""),
        at: this.elapsed,
        clock: Math.round(this.clockMin),
      });
      this.emit("reject", nodeId, (isApproval ? "验收驳回" : "驳回") + (note ? "：" + note : ""));
      this.status = "blocked";
      return true;
    }

    /** 重置该节点及其下游，保留已完成的上游 */
    _resetFrom(nodeId) {
      const kill = new Set([nodeId]);
      const stack = [nodeId];
      while (stack.length) {
        const cur = stack.pop();
        Object.keys(this.nodes).forEach((id) => {
          if ((this.nodes[id].deps || []).includes(cur) && !kill.has(id)) {
            kill.add(id);
            stack.push(id);
          }
        });
      }
      kill.forEach((id) => {
        const st = this.state[id];
        st.status = "pending";
        st.progress = 0;
        st.startedAt = null;
        st.finishedAt = null;
        st.tokens = 0;
        st.stuck = false;
        st.stuckResolved = false;
      });
      this.attentions = this.attentions.filter((a) => !kill.has(a.nodeId));
      return kill;
    }

    retry(nodeId) {
      const s = this.state[nodeId];
      if (!s || (s.status !== "failed" && s.status !== "done")) return false;
      const kill = this._resetFrom(nodeId);
      s.recovered = true;
      s.attempt = Math.max(1, s.attempt);
      this.status = "running";
      this.emit("retry", nodeId, `重跑 ${nodeId} 及其下游 ${kill.size - 1} 个节点`);
      return true;
    }

    /** 卡壳处理：继续等 / 催办 / 强制完成 / 转人工 / 重规划 */
    resolveStuck(nodeId, action) {
      const s = this.state[nodeId];
      const n = this.nodes[nodeId];
      if (!s || !s.stuck) return false;
      s.stuck = false;
      this.attentions = this.attentions.filter((a) => !(a.nodeId === nodeId && a.kind === "stuck"));
      const label = String(action || "继续等");

      if (label === "继续等" || label === "wait") {
        s.stuckResolved = true;
        this.emit("stuck-resolve", nodeId, "选择继续等，恢复推进");
      } else if (label === "催办一下" || label === "nudge") {
        s.stuckResolved = true;
        s.progress = Math.min(0.95, s.progress + 0.25);
        this.emit("stuck-resolve", nodeId, "已催办，进度推进");
      } else if (label === "强制完成" || label === "force") {
        s.stuckResolved = true;
        s.status = "done";
        s.progress = 1;
        s.finishedAt = this.elapsed;
        s.tokens = n.tokens || 0;
        this.tokens += s.tokens;
        this.reports.push({ nodeId, state: "ready", summary: "强制完成（人已批准）", forced: true, at: this.elapsed });
        this.emit("stuck-resolve", nodeId, "强制完成，标记风险");
      } else if (label === "转人工重做" || label === "reassign") {
        const kill = this._resetFrom(nodeId);
        s.recovered = true;
        this.emit("stuck-resolve", nodeId, `转人工重做，重置 ${kill.size} 个节点`);
      } else {
        const kill = this._resetFrom(nodeId);
        this.emit("stuck-resolve", nodeId, `重规划，重置 ${kill.size} 个节点`);
      }

      if (this.status === "waiting_human" && !this.attentions.length) this.status = "running";
      return true;
    }

    progress() {
      const ids = Object.keys(this.nodes);
      if (!ids.length) return 0;
      return ids.filter((id) => this.state[id].status === "done").length / ids.length;
    }

    snapshot() {
      return {
        status: this.status,
        progress: this.progress(),
        elapsed: this.elapsed,
        tokens: this.tokens,
        events: this.events.slice(),
        attentions: this.attentions.slice(),
        reports: this.reports.slice(),
        state: clone(this.state),
      };
    }
  }

  /* ---------------- 无头运行（测试用） ---------------- */
  function runHeadless(plan, opts) {
    const o = Object.assign({ autoApprove: true, autoStuck: "force", maxParallel: plan.maxParallel || 2, stepMs: 200, maxSteps: 5000 }, opts || {});
    const m = new Mission(plan, o);
    m.start();
    let steps = 0;
    while (!TERMINAL[m.status] && steps++ < o.maxSteps) {
      m.tick(o.stepMs);
      if (m.status === "blocked") {
        const failed = Object.keys(m.nodes).find((id) => m.state[id].status === "failed");
        if (failed && !m.state[failed].recovered) {
          m.retry(failed);
        } else break;
      }
    }
    return m;
  }

  /* ---------------- BH 题 / 定时 / 模板 文本 ---------------- */
  function slug(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[^\w\u4e00-\u9fa5]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "topic";
  }

  function hash4(s) {
    let h = 0;
    for (let i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) >>> 0;
    return h.toString(16).padStart(4, "0").slice(0, 4);
  }

  /** 给一个节点生成它对应的题、进度账本、开题命令、定时任务与模板片段 */
  function buildTopicDocs(node, mission) {
    if (!node || node.kind !== "workflow") return null;
    const title = node.title || node.id;
    const taskId = (node.topic && node.topic.taskId) || slug(title) + "-t20261122-" + hash4(node.id);
    const systemIds = (node.topic && node.topic.systemIds) || ["pay-gateway"];
    const st = mission && mission.state ? mission.state[node.id] : null;
    const status = st ? st.status : "pending";

    const taskTopic = [
      "---",
      "task_id: " + taskId,
      "pack_id: " + node.pack,
      "topic: " + JSON.stringify(title),
      "system_ids:",
      ...systemIds.map((s) => "  - " + s),
      "contract_version: 1",
      "locked: true",
      "---",
      "",
      "# " + title,
      "",
    ].join("\n");

    const summary =
      status === "done"
        ? "本轮已完成，产物见题目录"
        : status === "running"
          ? "正在执行"
          : status === "failed"
            ? "执行失败，待重试"
            : "已开题，待推进";
    const next =
      status === "done"
        ? "校对产物并决定是否进入下一阶段"
        : status === "running"
          ? "等待本轮执行结束"
          : "续跑先读本题目录与本账本";
    const topicProgress = [
      "# topic-progress（底座桥接 · 非 Pack 真源）",
      "",
      "- updated: 2026-11-22 14:20",
      "- summary: " + summary,
      "- next: " + next,
      "- native_hint:",
      "  - design-docs/" + node.pack + "/" + taskId,
      "",
    ].join("\n");

    const initCommand =
      'node tools/topic/bh-topic-init.mjs --pack ' + node.pack +
      ' --topic "' + title + '" --system-ids ' + systemIds.join(",");

    const jobYaml = [
      "- id: job-" + taskId,
      "  name: " + JSON.stringify(title),
      "  enabled: true",
      "  kind: workflow",
      "  exec: agent",
      "  packId: " + node.pack,
      "  topicId: " + taskId,
      "  # 由 Mission 依赖 + 计划时刻触发；不要单独加 cron",
      "  runOnce: true",
      "  closeJobOnSuccess: true",
      "  sessionMode: new",
      "  maxRetries: 3",
    ].join("\n");

    const templateYaml = [
      "- id: tpl-" + slug(title),
      "  name: " + JSON.stringify(title),
      "  kind: workflow",
      "  packId: " + node.pack,
      "  prompt: |",
      "    " + (node.brief || title),
      "  runOnce: true",
      "  scope: user",
      "  distribution: local",
      "  visibility: normal",
    ].join("\n");

    return { taskId, taskTopic, topicProgress, initCommand, jobYaml, templateYaml, summary, next };
  }

  /* ---------------- 团队模板 ---------------- */
  const TEMPLATES = [
    {
      id: "mission",
      name: "版本迁移",
      team: "研发效能",
      version: "1.2",
      scenario: "mission",
      desc: "调研 → 设计 → 实现 → 验证，带 1:00/2:00/3:00 计划与两个人工作业点。",
      tags: ["迁移", "兼容", "多任务"],
      params: ["requirement", "systemIds", "deadline"],
      defaultRequirement: "支付网关 v2 迁移，要求可回滚、灰度可控。",
    },
    {
      id: "incident",
      name: "故障应急",
      team: "SRE",
      version: "1.0",
      scenario: "incident",
      desc: "告警分诊 → 影响面 → 取证 → 修复 → 验证 → 是否全量。",
      tags: ["故障", "告警", "应急"],
      params: ["requirement", "systemIds", "severity"],
      defaultRequirement: "支付成功率下跌，30 分钟内恢复。",
    },
    {
      id: "whitepaper",
      name: "白皮书",
      team: "解决方案",
      version: "0.9",
      scenario: "whitepaper",
      desc: "调研 → 大纲 → 写作 → 评审 → 渲染，带闸门。",
      tags: ["文档", "白皮书", "研究"],
      params: ["requirement", "audience", "deadline"],
      defaultRequirement: "写一份面向客户的支付网关迁移白皮书。",
    },
    {
      id: "stuck",
      name: "卡壳演练",
      team: "研发效能",
      version: "1.0",
      scenario: "stuck",
      desc: "复现 → 修复（卡住）→ 验证 → 复盘，演示五种卡壳处理。",
      tags: ["卡壳", "演练", "异常"],
      params: ["requirement"],
      defaultRequirement: "演示研发任务卡住时，等人批还是强推。",
    },
  ];

  function applyTemplate(id, params) {
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t) return null;
    const plan = clone(SCENARIOS[t.scenario]);
    const requirement = String((params && params.requirement) || "").trim() || t.defaultRequirement;
    plan.title = t.name + " · " + requirement.slice(0, 18) + (requirement.length > 18 ? "…" : "");
    plan.goal = requirement + "（来自团队模板「" + t.name + "」v" + t.version + "）";
    plan.template = {
      id: t.id,
      name: t.name,
      team: t.team,
      version: t.version,
      appliedAt: new Date().toISOString(),
    };
    return plan;
  }

  /* ---------------- BH 任务场景矩阵 ----------------
   * 按 BH 当前的 job/run 语义，把「类型 × 触发 × 状态」压成可断言的用例。
   * 不执行真实任务，只跑确定性的状态机；用于覆盖测试与演示。
   */
  const BH_CASES = [
    { id: "prompt-manual", kind: "prompt", trigger: "manual", expect: { status: "success" } },
    { id: "prompt-cron", kind: "prompt", trigger: "cron", expect: { status: "success" } },
    { id: "prompt-incomplete", kind: "prompt", trigger: "manual", completion: "incomplete", expect: { status: "incomplete", code: "max_asks_exhausted" } },
    { id: "prompt-permission", kind: "prompt", trigger: "manual", permissionDenied: true, expect: { status: "error", code: "permission_denied" } },
    { id: "prompt-question", kind: "prompt", trigger: "manual", question: true, expect: { status: "question_blocked" } },
    { id: "prompt-cancel", kind: "prompt", trigger: "manual", cancel: true, expect: { status: "cancelled" } },
    { id: "prompt-timeout", kind: "prompt", trigger: "manual", timeout: true, expect: { status: "timeout" } },
    { id: "prompt-needs-user", kind: "prompt", trigger: "manual", supervisor: "needs_user", expect: { status: "needs_user" } },
    { id: "prompt-supervisor-exhausted", kind: "prompt", trigger: "manual", supervisor: "exhausted", expect: { status: "supervisor_exhausted" } },
    { id: "prompt-supervisor-rejected", kind: "prompt", trigger: "manual", supervisor: "rejected", expect: { status: "supervisor_rejected" } },
    { id: "prompt-force-complete", kind: "prompt", trigger: "manual", forceComplete: true, envBlocked: true, expect: { status: "success", code: "env_blocked" } },
    { id: "prompt-orphan", kind: "prompt", trigger: "manual", restartWhileRunning: true, expect: { status: "orphan_failed", code: "heartbeat_stale" } },
    { id: "prompt-overlap", kind: "prompt", trigger: "manual", sameJobRunning: true, expect: { status: "skipped_overlap" } },
    { id: "prompt-global-busy", kind: "prompt", trigger: "manual", globalBusy: true, expect: { status: "skipped_global_busy" } },
    { id: "prompt-pack-busy", kind: "prompt", trigger: "manual", differentPack: true, expect: { status: "skipped_pack_busy" } },
    { id: "prompt-opencode-down", kind: "prompt", trigger: "manual", opencodeDown: true, expect: { status: "skipped_opencode" } },
    { id: "prompt-consumer-retry", kind: "prompt", trigger: "retry", expect: { status: "success" } },

    { id: "workflow-success", kind: "workflow", trigger: "manual", topicId: "pay-v2", topic: { exists: true, contract: "ok" }, expect: { status: "success", topicBound: true } },
    { id: "workflow-no-systems", kind: "workflow", trigger: "manual", topicId: "research-1", topic: { exists: true, contract: "ok", systemIds: [] }, expect: { status: "success", topicBound: true } },
    { id: "workflow-contract-missing", kind: "workflow", trigger: "manual", topicId: "t1", topic: { exists: true, contract: "missing" }, expect: { status: "error", code: "contract_missing" } },
    { id: "workflow-contract-invalid", kind: "workflow", trigger: "manual", topicId: "t2", topic: { exists: true, contract: "invalid" }, expect: { status: "error", code: "contract_invalid" } },
    { id: "workflow-contract-errors", kind: "workflow", trigger: "manual", topicId: "t2b", topic: { exists: true, contract: "errors" }, expect: { status: "error", code: "contract_errors" } },
    { id: "workflow-output-mismatch", kind: "workflow", trigger: "manual", topicId: "t2c", topic: { exists: true, contract: "ok", outputMismatch: true }, expect: { status: "error", code: "output_mismatch" } },
    { id: "workflow-resume", kind: "workflow", trigger: "manual", topicId: "t2d", topic: { exists: true, contract: "ok" }, resume: true, expect: { status: "success", resumed: true } },
    { id: "workflow-continue", kind: "workflow", trigger: "manual", topicId: "t2e", topic: { exists: true, contract: "ok" }, continue: true, expect: { status: "success" } },
    { id: "workflow-locked", kind: "workflow", trigger: "manual", topicId: "t3", topic: { exists: true, contract: "ok", locked: true }, expect: { status: "error", code: "topic_locked" } },
    { id: "workflow-topic-busy", kind: "workflow", trigger: "manual", topicId: "t4", topic: { exists: true, contract: "ok" }, topicBusy: true, expect: { status: "skipped_topic_busy" } },
    { id: "workflow-cron-no-topic", kind: "workflow", trigger: "cron", expect: { status: "no_match", code: "workflow_cron_needs_topic" } },
    { id: "workflow-pack-disabled", kind: "workflow", trigger: "manual", topicId: "t5", topic: { exists: true, contract: "ok" }, packDisabled: true, expect: { status: "error", code: "load_error" } },
    { id: "workflow-topic-missing", kind: "workflow", trigger: "manual", topicId: "t6", topic: { exists: false }, expect: { status: "error", code: "topic_not_found" } },

    { id: "script-manual", kind: "script", trigger: "manual", expect: { status: "success" } },
    { id: "script-cron", kind: "script", trigger: "cron", expect: { status: "success" } },
    { id: "script-delivery-webhook-fail", kind: "script", trigger: "manual", delivery: "webhook", webhookFail: true, expect: { status: "success", delivery: "failed" } },
    { id: "script-retry", kind: "script", trigger: "retry", expect: { status: "success" } },

    { id: "session-bind-missing", kind: "prompt", trigger: "manual", sessionMode: "bind", bindExists: false, expect: { status: "success", session: "new" } },
    { id: "session-bind-existing", kind: "prompt", trigger: "manual", sessionMode: "bind", bindExists: true, expect: { status: "success", session: "bind" } },

    { id: "budget-exceeded", kind: "prompt", trigger: "manual", budgetExceeded: true, expect: { status: "paused", code: "budget_exceeded" } },
    { id: "gate-approve", kind: "prompt", trigger: "manual", gate: "approve", expect: { status: "success", gate: "approved" } },
    { id: "gate-reject", kind: "prompt", trigger: "manual", gate: "reject", expect: { status: "replanning", code: "plan_rejected" } },

    { id: "invalid-continue", kind: "prompt", trigger: "manual", continue: true, topicId: null, expect: { status: "error", code: "J10_continue_without_topic" } },
  ];

  function runBhCase(c) {
      const out = { id: c.id, status: null, code: null, topicBound: false, delivery: c.delivery || "file", session: null, gate: null, events: [] };
    const done = (status, code) => {
      out.status = status;
      out.code = code || null;
      out.events.push({ status, code: code || null });
      return out;
    };

    if (c.jobDisabled) return done("skipped_disabled", "job_disabled");
    if (c.continue && !c.topicId) return done("error", "J10_continue_without_topic");

    if (c.kind === "workflow" && c.trigger === "cron" && !c.topicId) {
      return done("no_match", "workflow_cron_needs_topic");
    }

    if (c.sameJobRunning) return done("skipped_overlap", "same_job_running");
    if (c.topicBusy) return done("skipped_topic_busy", "same_topic_running");
    if (c.globalBusy) return done("skipped_global_busy", "global_max_running");
    if (c.differentPack) return done("skipped_pack_busy", "different_pack_running");
    if (c.opencodeDown) return done("skipped_opencode", "opencode_unreachable");

    if (c.packDisabled) return done("error", "load_error");

    if (c.kind === "workflow") {
      if (!c.topic || !c.topic.exists) return done("error", "topic_not_found");
      if (c.topic.contract === "missing") return done("error", "contract_missing");
      if (c.topic.contract === "invalid") return done("error", "contract_invalid");
      if (c.topic.contract === "errors") return done("error", "contract_errors");
      if (c.topic.outputMismatch) return done("error", "output_mismatch");
      if (c.topic.locked) return done("error", "topic_locked");
      out.topicBound = true;
      if (c.resume) out.resumed = true;
    }

    if (c.kind === "script") {
      if (c.delivery === "webhook" && c.webhookFail) {
        out.delivery = "failed";
        return done("success", "delivery_failed");
      }
      return done("success");
    }

    if (c.restartWhileRunning) return done("orphan_failed", "heartbeat_stale");
    if (c.cancel) return done("cancelled", "cancelled_by_user");
    if (c.timeout) return done("timeout", "timeout");
    if (c.permissionDenied) return done("error", "permission_denied");
    if (c.question) return done("question_blocked", "question");

    if (c.sessionMode === "bind") {
      out.session = c.bindExists ? "bind" : "new";
    } else {
      out.session = c.kind === "script" ? null : "new";
    }

    if (c.supervisor === "needs_user") return done("needs_user", "supervisor_needs_user");
    if (c.supervisor === "exhausted") return done("supervisor_exhausted", "max_rounds");
    if (c.supervisor === "rejected") return done("supervisor_rejected", "supervisor_rejected");

    if (c.budgetExceeded) return done("paused", "budget_exceeded");

    if (c.completion === "incomplete") return done("incomplete", "max_asks_exhausted");

    if (c.gate === "reject") {
      out.gate = "rejected";
      return done("replanning", "plan_rejected");
    }
    if (c.gate === "approve") out.gate = "approved";

    if (c.forceComplete && c.envBlocked) {
      out.blockedReason = "缺少 mvn / JAVA_HOME";
      return done("success", "env_blocked");
    }

    return done("success");
  }

  function bhCoverage() {
    return BH_CASES.map((c) => {
      const r = runBhCase(c);
      const ok =
        r.status === c.expect.status &&
        (!c.expect.code || r.code === c.expect.code) &&
        (c.expect.topicBound === undefined || r.topicBound === c.expect.topicBound) &&
        (c.expect.session === undefined || r.session === c.expect.session) &&
        (c.expect.delivery === undefined || r.delivery === c.expect.delivery) &&
        (c.expect.resumed === undefined || r.resumed === c.expect.resumed) &&
        (c.expect.gate === undefined || r.gate === c.expect.gate);
      return { case: c, result: r, ok };
    });
  }

  return {
    PACKS,
    SCENARIOS,
    TEMPLATES,
    applyTemplate,
    BH_CASES,
    bhCoverage,
    runBhCase,
    buildTopicDocs,
    clockLabel,
    bhLinks,
    assignPhases,
    clone,
    nodeMap,
    topoOrder,
    validatePlan,
    scopesOverlap,
    layoutPlan,
    Mission,
    runHeadless,
  };
});
