/**
 * 关键逻辑示意图（人话标签 · 少术语）
 * 运行：node make-diagrams.cjs
 */
const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "diagrams");
fs.mkdirSync(DIR, { recursive: true });

const MARKER = `
<defs>
  <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
    <path d="M0,1.5 L8,5 L0,8.5 Z" fill="#1a5fb4"/>
  </marker>
</defs>`;

function svg(w, h, title, hint, body) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Microsoft YaHei, Segoe UI, sans-serif">
  <rect width="100%" height="100%" fill="#f4f7fb"/>
  <rect x="12" y="10" width="${w - 24}" height="${h - 20}" rx="12" fill="#fff" stroke="#c5d0de"/>
  ${MARKER}
  <text x="32" y="40" fill="#1a5fb4" font-size="15" font-weight="700">${esc(title)}</text>
  <text x="32" y="62" fill="#6b7c94" font-size="12">${esc(hint)}</text>
  ${body}
</svg>`;
}

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function box(x, y, w, h, title, lines = [], opts = {}) {
  const fill = opts.fill || "#fff";
  const stroke = opts.stroke || "#1a5fb4";
  const sw = opts.sw || 1.4;
  const titleY = y + 26;
  const lineEls = lines
    .map((t, i) => `<text x="${x + w / 2}" y="${titleY + 22 + i * 18}" text-anchor="middle" fill="#3d4f66" font-size="12">${esc(t)}</text>`)
    .join("\n");
  return `
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>
  <text x="${x + w / 2}" y="${titleY}" text-anchor="middle" fill="#0f1c2e" font-size="13" font-weight="700">${esc(title)}</text>
  ${lineEls}`;
}

function arrow(x1, y1, x2, y2, label) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - 8;
  const lab = label
    ? `<text x="${mx}" y="${my}" text-anchor="middle" fill="#1a5fb4" font-size="11">${esc(label)}</text>`
    : "";
  return `<path d="M${x1},${y1} L${x2},${y2}" stroke="#1a5fb4" stroke-width="1.6" marker-end="url(#arr)"/>${lab}`;
}

function hArrow(x1, x2, y, label) {
  return arrow(x1, y, x2, y, label);
}

const files = {};

files["d01-chat-vs-ledger.svg"] = svg(
  1100,
  420,
  "对照：进度写在哪",
  "左边是聊天现场（会忘）；右边是底座账本（人能改、Agent 能读、Git 能跟）",
  `
  ${box(48, 90, 460, 280, "以前：只在聊天里", ["做到哪了？问当事人", "换会话 / 压缩后就丢", "下一班重新对齐", "失败原因靠回忆"], { fill: "#fff7f7", stroke: "#e11d48" })}
  ${box(592, 90, 460, 280, "现在：写在题目录", ["task-topic.md = 这题是谁", "topic-progress.md = 做到哪、下一刀", "spec / plan = 可交接产物", "控制台把账本摊开给人看"], { fill: "#f0f9ff", stroke: "#1a5fb4", sw: 1.8 })}
  <text x="550" y="240" text-anchor="middle" fill="#1a5fb4" font-size="22" font-weight="700">→</text>
  `,
);

files["d02-load-pipeline.svg"] = svg(
  1100,
  380,
  "开题装载：人选工作方式，算出一份结果交给宿主",
  "插件不许自己拼技能路径。白天只走这一条出口：resolveLoadResult()",
  `
  ${box(40, 100, 180, 200, "1. 人选择", ["/bh-start-topic", "选 0–3 或续跑", "勾系统、填题名"])}
  ${hArrow(228, 268, 200)}
  ${box(276, 100, 200, 200, "2. 写下选择", ["control/", "pack-load.yaml", "active_pack"])}
  ${hArrow(484, 524, 200)}
  ${box(532, 90, 250, 220, "3. 算出装载结果", ["resolveLoadResult()", "技能路径 · Agent", "产物根 · 能力开关"], { fill: "rgba(26,95,180,0.08)", sw: 1.8 })}
  ${hArrow(790, 830, 200)}
  ${box(838, 100, 210, 200, "4. 宿主消费", ["OpenCode 会话", "只读这份结果", "换宿主不必改登记"])}
  `,
);

files["d03-day-vs-batch.svg"] = svg(
  1100,
  440,
  "硬约束：夜间批跑不得改掉白天的 Pack",
  "两条装载通道。白天看 pack-load.yaml；夜间看作业自己的 packId / skillPaths",
  `
  ${box(50, 95, 480, 300, "白天 · IDE 会话", ["人选 → pack-load.yaml", "resolveLoadResult()", "当前 active_pack 一直有效", "控制台「加载配置」只读展示"], { fill: "#f0f9ff" })}
  ${box(570, 95, 480, 300, "夜间 · 定时 / 立即跑", ["读 jobs.yaml 这一条作业", "resolveBatchLoadResult()", "禁止改写 pack-load.yaml", "新开会话，不带白天闲聊"], { fill: "#fff7ed", stroke: "#c2410c" })}
  <text x="550" y="255" text-anchor="middle" fill="#6b7c94" font-size="13">互不污染</text>
  `,
);

files["d04-batch-flow.svg"] = svg(
  1100,
  400,
  "跑批怎么跑：谁点、谁排、谁执行、谁写历史",
  "三个进程写不同文件。控制台不能伪造跑史；调度器不能改作业定义",
  `
  ${box(36, 110, 190, 210, "你 / 控制台", ["点立即执行", "或到点了 cron", "改作业、启停"])}
  ${hArrow(234, 270, 210, "HTTP")}
  ${box(278, 110, 200, 210, "bh-console-api", ["写 jobs.yaml", "写入队 trigger-queue", "不写 runs/"])}
  ${hArrow(486, 522, 210)}
  ${box(530, 110, 210, 210, "bh-scheduler", ["60 秒看一眼", "闸门：全局/同题", "写 runs/ 跑史"], { fill: "rgba(26,95,180,0.08)", sw: 1.8 })}
  ${hArrow(748, 784, 210)}
  ${box(792, 110, 260, 210, "Runner + OpenCode", ["独立会话干活", "心跳还活着", "融融可选验收"])}
  `,
);

files["d05-template-job-run.svg"] = svg(
  1100,
  360,
  "三层不要混：样板 → 作业 → 这一次",
  "模板只说「跑什么」；我的任务说「何时、绑哪题」；执行历史是每一次触发",
  `
  ${box(50, 100, 280, 200, "任务模板", ["Code Review / 单测 / 续跑", "不含研发Id", "不能点立即执行"], { fill: "#f8fafc" })}
  ${hArrow(340, 390, 200, "创建")}
  ${box(400, 100, 300, 200, "我的任务 Job", ["jobs.yaml 一条规则", "可绑研发Id = 续跑", "启用 / 立即执行"], { fill: "rgba(26,95,180,0.08)", sw: 1.8 })}
  ${hArrow(710, 760, 200, "触发")}
  ${box(770, 100, 280, 200, "执行历史 Run", ["1 次触发 = 1 条 Run", "1 Run 绑 1 道题", "日志 + 融融报告"])}
  `,
);

files["d06-assist-stages.svg"] = svg(
  1100,
  340,
  "日常开发主路径：先说清楚，再批准，再动手",
  "默认 Pack bh-dev-assist。控制台研发任务详情，就是这条路在磁盘上的投影",
  `
  ${box(30, 120, 140, 150, "对齐", ["要干什么", "非目标"])}
  ${hArrow(178, 206, 195)}
  ${box(214, 120, 150, 150, "澄清/规格", ["clarify", "spec / specs"])}
  ${hArrow(372, 400, 195)}
  ${box(408, 120, 140, 150, "薄计划", ["plan.md", "可勾待办"])}
  ${hArrow(556, 584, 195)}
  ${box(592, 120, 150, 150, "人批准", ["计划且规格", "门禁"], { fill: "#fff7ed", stroke: "#c2410c", sw: 1.8 })}
  ${hArrow(750, 778, 195)}
  ${box(786, 110, 280, 170, "开工 → 验收 → 收口", ["/bh-dev-assist-start-work", "一工一系统", "对照规格验收"])}
  `,
);

files["d07-continue-loop.svg"] = svg(
  1100,
  420,
  "续跑 / 失败怎么接着干",
  "不要在跑史里改 prompt 碰运气。改账本的「接下来做什么」，再跑同一条作业",
  `
  ${box(70, 100, 220, 140, "读账本", ["topic-progress", "summary / next", "native_hint"])}
  ${hArrow(300, 360, 170)}
  ${box(368, 100, 240, 140, "定时或立即跑", ["同一条 Job", "独立会话", "按 next 推进"], { fill: "rgba(26,95,180,0.08)", sw: 1.8 })}
  ${hArrow(618, 678, 170)}
  ${box(686, 90, 360, 160, "看执行历史", ["成功 → 更新账本，等下次", "失败 → 先改 next", "需人决定 → 融融 needs_user"])}
  <path d="M866,250 V310 H180 V170" fill="none" stroke="#1a5fb4" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#arr)"/>
  <text x="430" y="338" fill="#1a5fb4" font-size="12">失败：改 next 后再跑，不新开一条续跑抢同一题</text>
  `,
);

files["d08-supervisor.svg"] = svg(
  1100,
  400,
  "融融监看：执行完空闲后，第二双眼睛怎么判",
  "闲聊问法在「融融助手」；验收协议在「融融监看」。两套入口不要混",
  `
  ${box(40, 110, 230, 210, "执行 Agent", ["按 Job 提示词干活", "写产物 / 更新账本", "会话空闲"])}
  ${hArrow(278, 318, 210, "空闲")}
  ${box(326, 100, 280, 230, "融融（可选）", ["固定 JSON：answer", "confirm / verified", "needs_user 必须交给人"], { fill: "rgba(26,95,180,0.08)", sw: 1.8 })}
  ${hArrow(614, 654, 180)}
  ${box(662, 90, 390, 250, "三种收口", ["verified = 本轮可收", "confirm = 代答后续还能问", "needs_user = 停，等人看对话留痕"], { fill: "#fff7ed", stroke: "#c2410c" })}
  `,
);

files["d09-three-paths.svg"] = svg(
  1100,
  340,
  "控制台先记住三条路",
  "侧栏很长，日常其实就这三件事",
  `
  ${box(36, 100, 330, 190, "① 改进度", ["研发任务 → 详情", "改「当前进展」", "改「接下来做什么」"], { fill: "#f0f9ff" })}
  ${box(386, 100, 330, 190, "② 配定时 / 立即跑", ["详情顶栏「加入定时」", "或模板 → 创建任务", "我的任务里点执行"], { fill: "rgba(26,95,180,0.08)", sw: 1.8 })}
  ${box(736, 100, 330, 190, "③ 失败后续跑", ["执行历史看报告", "回账本改 next", "同一 Job 再立即执行"], { fill: "#fff7ed", stroke: "#c2410c" })}
  `,
);

files["d10-skill-slots.svg"] = svg(
  1100,
  340,
  "Skill 四槽：什么时候进会话",
  "提示词任务填写 skillPaths 时，只能填这四类目录",
  `
  ${box(30, 100, 250, 190, "global 全局", ["开题即挂", "skills/global/", "每会话都在"])}
  ${box(295, 100, 250, 190, "pack 随工作方式", ["选了 Pack 才挂", "skills/pack/<id>/", "bmad / superpowers"])}
  ${box(560, 100, 250, 190, "hourly 按需", ["默认不自动加载", "skills/hourly/", "可写进提示词任务"])}
  ${box(825, 100, 240, 190, "local 本机草稿", ["只有你这台机器", "skills/local/user/", "不要提交进仓库"])}
  `,
);

files["d11-pack-layers.svg"] = svg(
  1100,
  360,
  "Pack 两层：登记是索引，正文是做法",
  "开题选项来自登记层；阶段、模板、派活写在内容层。控制台只读预览，改完要提交仓库",
  `
  ${box(80, 100, 440, 210, "登记层  registry/packs.yaml", ["开题显示的名字（label）", "入口 Agent / 产物根", "挂哪些技能"], { fill: "#f0f9ff", sw: 1.8 })}
  ${box(580, 100, 440, 210, "内容层  packs/<id>/", ["workflow-outline 怎么做", "dispatch 派谁干", "welcome-after 选完说什么"], { fill: "rgba(26,95,180,0.08)", sw: 1.8 })}
  `,
);

files["d12-e2e.svg"] = svg(
  1100,
  380,
  "一条完整走法（对应第 7 章）",
  "OpenCode 里开题和批准；控制台里看账本、配定时、看跑史",
  `
  ${box(24, 110, 170, 190, "准备", ["project_map", "bh-doctor", "开控制台"])}
  ${hArrow(202, 232, 205)}
  ${box(240, 110, 190, 190, "开题", ["/bh-start-topic", "选日常开发", "建题目录"])}
  ${hArrow(438, 468, 205)}
  ${box(476, 110, 190, 190, "说清楚", ["澄清 / 规格", "薄计划", "人点头批准"], { fill: "#fff7ed", stroke: "#c2410c", sw: 1.8 })}
  ${hArrow(674, 704, 205)}
  ${box(712, 110, 170, 190, "开工", ["start-work", "按系统做", "改账本"])}
  ${hArrow(890, 920, 205)}
  ${box(928, 110, 148, 190, "夜间", ["加入定时", "融融监看", "看跑史"])}
  `,
);

files["d13-topic-files.svg"] = svg(
  1100,
  360,
  "一道题在磁盘上长什么样",
  "控制台详情页左侧树，就是这个目录。契约认题，账本续跑，其余是 Pack 产出",
  `
  ${box(50, 100, 300, 200, "契约", ["task-topic.md", "题名 · Pack · 系统 ID", "身份证，必须有"], { fill: "#f0f9ff", sw: 1.8 })}
  ${box(400, 100, 300, 200, "账本", ["topic-progress.md", "summary / next", "native_hint 只指向产出"], { fill: "#fff7ed", stroke: "#c2410c", sw: 1.8 })}
  ${box(750, 100, 300, 200, "Pack 产出", ["clarify · spec · plan", "specs/ · plans/", "Agent 按需来读"])}
  `,
);

for (const [name, xml] of Object.entries(files)) {
  const svgPath = path.join(DIR, name);
  fs.writeFileSync(svgPath, xml, "utf8");
  const svgInner = xml.replace(/^<\?xml[^>]*>\s*/, "");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#f4f7fb}</style></head><body>${svgInner}</body></html>`;
  fs.writeFileSync(path.join(DIR, name.replace(/\.svg$/, ".html")), html, "utf8");
  console.log("wrote", name);
}
console.log("diagrams", Object.keys(files).length);
