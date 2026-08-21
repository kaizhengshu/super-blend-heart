import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(__dirname, "../public/help/control-plane-layers.svg");
fs.mkdirSync(path.dirname(out), { recursive: true });

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 720" font-family="Geist, system-ui, sans-serif">
  <rect width="100%" height="100%" fill="#f4f7fb"/>
  <rect x="16" y="10" width="968" height="700" rx="12" fill="#fff" stroke="#c5d0de" stroke-width="1"/>
  <text x="62" y="36" fill="#3d4f66" font-size="13" font-weight="600">blend-heart 控制面分层 · CURRENT 2026-08-17</text>
  <text x="62" y="54" fill="#6b7c94" font-size="10">读法：每层一行职责 · 框内第三行=现仓路径 · 全表见下方「层→目录」· 时序见流程图</text>
  <line x1="40" y1="78" x2="40" y2="680" stroke="#c5d0de" stroke-width="1.5" stroke-dasharray="4 3"/>
  <rect x="25" y="78" width="30" height="20" rx="5" fill="rgba(26,95,180,0.12)" stroke="#1a5fb4"/>
  <text x="40" y="92" text-anchor="middle" fill="#1a5fb4" font-size="9" font-weight="700">L1</text>
  <rect x="25" y="210" width="30" height="20" rx="5" fill="rgba(26,95,180,0.18)" stroke="#1a5fb4"/>
  <text x="40" y="224" text-anchor="middle" fill="#1a5fb4" font-size="9" font-weight="700">L2</text>
  <rect x="25" y="430" width="30" height="20" rx="5" fill="rgba(26,95,180,0.12)" stroke="#1a5fb4"/>
  <text x="40" y="444" text-anchor="middle" fill="#1a5fb4" font-size="9" font-weight="700">L3</text>
  <rect x="25" y="530" width="30" height="20" rx="5" fill="rgba(26,95,180,0.12)" stroke="#1a5fb4"/>
  <text x="40" y="544" text-anchor="middle" fill="#1a5fb4" font-size="9" font-weight="700">L4</text>
  <rect x="25" y="630" width="30" height="20" rx="5" fill="rgba(26,95,180,0.12)" stroke="#1a5fb4"/>
  <text x="40" y="644" text-anchor="middle" fill="#1a5fb4" font-size="9" font-weight="700">L5</text>
  <rect x="62" y="70" width="900" height="120" rx="10" fill="#f8fafc" stroke="#c5d0de"/>
  <text x="76" y="90" fill="#3d4f66" font-size="11" font-weight="600">入口面 — 人选 Pack · 本机策略 · 跑批控制面</text>
  <rect x="76" y="102" width="280" height="72" rx="6" fill="#fff" stroke="#1a5fb4" stroke-width="1.6"/>
  <rect x="76" y="110" width="3" height="56" rx="1.5" fill="#1a5fb4"/>
  <text x="216" y="124" text-anchor="middle" fill="#0f1c2e" font-size="12" font-weight="600">选择</text>
  <text x="216" y="142" text-anchor="middle" fill="#3d4f66" font-size="10">声明 Pack selection → 装载</text>
  <text x="216" y="158" text-anchor="middle" fill="#6b7c94" font-size="9">control/pack-load.yaml · @bh-welcome</text>
  <rect x="372" y="102" width="280" height="72" rx="6" fill="#fff" stroke="#c5d0de"/>
  <text x="512" y="124" text-anchor="middle" fill="#0f1c2e" font-size="12" font-weight="600">本机策略</text>
  <text x="512" y="142" text-anchor="middle" fill="#3d4f66" font-size="10">横切能力「怎么跑」</text>
  <text x="512" y="158" text-anchor="middle" fill="#6b7c94" font-size="9">control/continuation · compaction-preserve</text>
  <rect x="668" y="102" width="280" height="72" rx="6" fill="#fff" stroke="#1a5fb4" stroke-width="1.6"/>
  <rect x="668" y="110" width="3" height="56" rx="1.5" fill="#1a5fb4"/>
  <text x="808" y="124" text-anchor="middle" fill="#0f1c2e" font-size="12" font-weight="600">跑批控制面</text>
  <text x="808" y="142" text-anchor="middle" fill="#3d4f66" font-size="10">作业 · 触发 · 跑次 SSOT</text>
  <text x="808" y="158" text-anchor="middle" fill="#6b7c94" font-size="9">control/batch/{jobs,runs,templates}</text>
  <rect x="62" y="202" width="900" height="208" rx="10" fill="rgba(26,95,180,0.05)" stroke="#1a5fb4"/>
  <text x="76" y="222" fill="#0f1c2e" font-size="11" font-weight="600">控制面核心 — 登记 · 装载 · 跑批执行 · 横切</text>
  <rect x="76" y="234" width="430" height="70" rx="6" fill="#fff" stroke="#1a5fb4" stroke-width="1.4"/>
  <text x="291" y="254" text-anchor="middle" fill="#0f1c2e" font-size="11" font-weight="600">① 登记册</text>
  <text x="291" y="272" text-anchor="middle" fill="#3d4f66" font-size="10">开题索引 · 能力字典 · 技能四桶</text>
  <text x="291" y="288" text-anchor="middle" fill="#6b7c94" font-size="9">registry/ · skills/{global,pack,hourly,local}</text>
  <rect x="520" y="234" width="426" height="70" rx="6" fill="#fff" stroke="#1a5fb4" stroke-width="1.4"/>
  <text x="733" y="254" text-anchor="middle" fill="#0f1c2e" font-size="11" font-weight="600">② 装载</text>
  <text x="733" y="272" text-anchor="middle" fill="#3d4f66" font-size="10">selection → LoadResult → coreSlot</text>
  <text x="733" y="288" text-anchor="middle" fill="#6b7c94" font-size="9">.opencode/lib/bh-load-result-lib.js · packs/&lt;id&gt;/</text>
  <rect x="76" y="316" width="430" height="78" rx="6" fill="#fff" stroke="#1a5fb4" stroke-width="1.4"/>
  <text x="291" y="338" text-anchor="middle" fill="#0f1c2e" font-size="11" font-weight="600">③ 跑批执行</text>
  <text x="291" y="356" text-anchor="middle" fill="#3d4f66" font-size="10">cron / 立即触发 · OpenCode HTTP · 投递</text>
  <text x="291" y="372" text-anchor="middle" fill="#6b7c94" font-size="9">tools/bh-scheduler · bh-batch-runner · control/batch/</text>
  <rect x="520" y="316" width="426" height="78" rx="6" fill="#fff" stroke="#c5d0de"/>
  <text x="733" y="338" text-anchor="middle" fill="#0f1c2e" font-size="11" font-weight="600">④ 横切</text>
  <text x="733" y="356" text-anchor="middle" fill="#3d4f66" font-size="10">压缩 · 弱催 · 插件 · 题进度账本</text>
  <text x="733" y="372" text-anchor="middle" fill="#6b7c94" font-size="9">plugins×3 · continuation · topic-progress.md</text>
  <rect x="62" y="422" width="900" height="88" rx="10" fill="#f8fafc" stroke="#c5d0de"/>
  <text x="76" y="442" fill="#3d4f66" font-size="11" font-weight="600">支撑内容 — 可读材料与治理（多数不进登记册）</text>
  <text x="76" y="466" fill="#0f1c2e" font-size="11" font-weight="600">规范 · 本机地图 · AGENTS 透镜 · 技术栈</text>
  <text x="76" y="486" fill="#6b7c94" font-size="10">standards/ · config/project_map.md · AGENTS.md · docs/stacks/ · registry/doc-index</text>
  <rect x="62" y="522" width="900" height="88" rx="10" fill="#f8fafc" stroke="#c5d0de"/>
  <text x="76" y="542" fill="#3d4f66" font-size="11" font-weight="600">适配 / 观测 — 消费 LoadResult · 宿主可换 · 控制台与融融旁路</text>
  <text x="76" y="566" fill="#0f1c2e" font-size="11" font-weight="600">宿主适配器 · 调度/Runner · 观测面 · 维护验收</text>
  <text x="76" y="586" fill="#6b7c94" font-size="10">.opencode/ · bh-scheduler · bh-batch-runner · bh-web · bh-agent · tools/bh-console-api · verification/</text>
  <rect x="62" y="622" width="900" height="72" rx="10" fill="#f8fafc" stroke="#c5d0de"/>
  <text x="76" y="642" fill="#3d4f66" font-size="11" font-weight="600">任务现场 — 业务与生成物（不进底座 Git）</text>
  <text x="76" y="666" fill="#0f1c2e" font-size="11" font-weight="600">业务仓 · topic（契约⊕进度账本⊕Pack正文） · 设计/夹具</text>
  <text x="76" y="682" fill="#6b7c94" font-size="10">config/project_map · ../design-docs/&lt;pack-output&gt;/ · design-blend-heart · test-blend-heart</text>
</svg>
`;

fs.writeFileSync(out, svg, "utf8");
console.log("wrote", out, fs.statSync(out).size);
