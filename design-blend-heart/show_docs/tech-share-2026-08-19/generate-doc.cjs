/**
 * blend-heart 技术分享 Word 文档生成器
 * 结构：痛点 → 解法 → 架构 → 控制台分模块 → 实践举例
 */
const fs = require("fs");
const path = require("path");
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  ImageRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType,
  VerticalAlign,
  PageNumber,
  Footer,
  Header,
  PageBreak,
  LevelFormat,
  ShadingType,
  TableOfContents,
  TabStopType,
  TabStopPosition,
  PositionalTab,
  PositionalTabAlignment,
  PositionalTabLeader,
} = require("docx");

const ROOT = __dirname;
const ASSETS = path.join(ROOT, "assets");
const OUT = path.join(ROOT, "blend-heart技术分享-从痛点到控制台落地.docx");

const NAVY = "1A5FB4";
const INK = "0F1C2E";
const MUTED = "3D4F66";
const LINE = "C5D0DE";
const PAPER = "F4F7FB";
const WHITE = "FFFFFF";
const HEART = "E11D48";
const CYAN = "0891B2";
const OK = "15803D";
const WARN = "B45309";

const PAGE_W = 11906;
const MARGIN_X = 1080;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 9746

const thin = { style: BorderStyle.SINGLE, size: 4, color: LINE };
const borders = { top: thin, bottom: thin, left: thin, right: thin };
const noBorder = {
  style: BorderStyle.NONE,
  size: 0,
  color: WHITE,
};
const noBorders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };

function pngSize(buf) {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function img(filename, caption, maxHIn = 4.6) {
  const file = path.join(ASSETS, filename);
  const data = fs.readFileSync(file);
  const { width, height } = pngSize(data);
  const maxW = 5.95;
  let wIn = maxW;
  let hIn = (maxW * height) / width;
  if (hIn > maxHIn) {
    hIn = maxHIn;
    wIn = (maxHIn * width) / height;
  }
  return [
    new Paragraph({
      spacing: { before: 160, after: 80 },
      alignment: AlignmentType.CENTER,
      children: [
        new ImageRun({
          type: "png",
          data,
          transformation: {
            width: Math.round(wIn * 96),
            height: Math.round(hIn * 96),
          },
          altText: {
            title: caption || filename,
            description: caption || filename,
            name: caption || filename,
          },
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 220 },
      children: [
        new TextRun({
          text: caption,
          italics: true,
          size: 18,
          color: MUTED,
          font: "微软雅黑",
        }),
      ],
    }),
  ];
}

function run(text, opts = {}) {
  return new TextRun({
    text,
    font: opts.font || "微软雅黑",
    size: opts.size || 21,
    color: opts.color || INK,
    bold: !!opts.bold,
    italics: !!opts.italics,
    underline: opts.underline ? {} : undefined,
  });
}

function p(text, opts = {}) {
  return new Paragraph({
    spacing: { after: opts.after ?? 160, before: opts.before ?? 0, line: 360 },
    alignment: opts.align,
    indent: opts.indent ? { firstLine: 420 } : undefined,
    children: [run(text, opts)],
  });
}

function rich(parts, opts = {}) {
  return new Paragraph({
    spacing: { after: opts.after ?? 160, before: opts.before ?? 0, line: 360 },
    indent: opts.indent ? { firstLine: 420 } : undefined,
    children: parts.map((x) => (typeof x === "string" ? run(x) : x)),
  });
}

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 200 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: NAVY, space: 6 } },
    children: [run(text, { bold: true, size: 32, color: NAVY })],
  });
}

function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 280, after: 140 },
    children: [run(text, { bold: true, size: 26, color: INK })],
  });
}

function h3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 200, after: 100 },
    children: [run(text, { bold: true, size: 22, color: CYAN })],
  });
}

function bullet(text, ref = "bullets") {
  return new Paragraph({
    numbering: { reference: ref, level: 0 },
    spacing: { after: 80, line: 340 },
    children: [run(text, { size: 21 })],
  });
}

let listInst = 0;
function numbered(text, restart = false) {
  if (restart || listInst === 0) listInst += 1;
  return new Paragraph({
    numbering: { reference: "numbers", level: 0, instance: listInst },
    spacing: { after: 80, line: 340 },
    children: [run(text, { size: 21 })],
  });
}

function code(text) {
  return new Paragraph({
    shading: { type: ShadingType.CLEAR, fill: PAPER },
    spacing: { after: 60, line: 300 },
    indent: { left: 200, right: 200 },
    children: [run(text, { font: "Consolas", size: 18, color: INK })],
  });
}

function callout(title, body) {
  return new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    columnWidths: [CONTENT_W],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: CONTENT_W, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, fill: "E8F1FB" },
            borders,
            margins: { top: 80, bottom: 80, left: 140, right: 140 },
            children: [
              new Paragraph({
                spacing: { after: 60 },
                children: [run(title, { bold: true, size: 20, color: NAVY })],
              }),
              new Paragraph({
                spacing: { after: 0 },
                children: [run(body, { size: 20, color: MUTED })],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function remember(text) {
  return new Paragraph({
    spacing: { after: 160, before: 0, line: 360 },
    children: [run(text, { size: 22, color: NAVY })],
  });
}

function fig(filename, caption, maxHIn = 3.15) {
  return img(filename, caption, maxHIn);
}

function cell(text, opts = {}) {
  const fill = opts.fill || WHITE;
  const color = opts.color || INK;
  const align = opts.align || AlignmentType.LEFT;
  const w = opts.w;
  return new TableCell({
    width: { size: w, type: WidthType.DXA },
    shading: { type: ShadingType.CLEAR, fill },
    borders,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
    children: [
      new Paragraph({
        alignment: align,
        children: [run(String(text), { bold: !!opts.bold, size: opts.size || 18, color, font: opts.font })],
      }),
    ],
  });
}

function simpleTable(headers, rows, colWidths) {
  const widths = colWidths || headers.map(() => Math.floor(CONTENT_W / headers.length));
  const sum = widths.reduce((a, b) => a + b, 0);
  if (sum !== CONTENT_W) widths[widths.length - 1] += CONTENT_W - sum;
  const head = new TableRow({
    tableHeader: true,
    children: headers.map((h, i) =>
      cell(h, { fill: NAVY, color: WHITE, bold: true, w: widths[i], align: AlignmentType.CENTER }),
    ),
  });
  const body = rows.map((r, ri) =>
    new TableRow({
      children: r.map((c, i) =>
        cell(c, { fill: ri % 2 === 0 ? PAPER : WHITE, w: widths[i] }),
      ),
    }),
  );
  return new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    columnWidths: widths,
    rows: [head, ...body],
  });
}

function spacer(after = 160) {
  return new Paragraph({ spacing: { after }, children: [] });
}

function pageBreak() {
  return new Paragraph({ children: [new PageBreak()] });
}

function footer() {
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        border: { top: { style: BorderStyle.SINGLE, size: 6, color: LINE, space: 8 } },
        children: [
          run("blend-heart 技术分享  ·  ", { size: 16, color: MUTED }),
          new TextRun({ children: [PageNumber.CURRENT], font: "微软雅黑", size: 16, color: MUTED }),
        ],
      }),
    ],
  });
}

function header() {
  return new Header({
    children: [
      new Paragraph({
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: HEART, space: 6 } },
        children: [
          run("blend", { bold: true, size: 16, color: CYAN }),
          run("-", { bold: true, size: 16, color: MUTED }),
          run("heart", { bold: true, size: 16, color: HEART }),
          run("   融核  ·  团队 AI 跨项目开发底座", { size: 16, color: MUTED }),
        ],
      }),
    ],
  });
}

const children = [];

// ========== 封面 ==========
children.push(
  spacer(600),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 80 },
    children: [run("内部技术分享", { size: 22, color: CYAN, bold: true })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 200 },
    children: [run("blend-heart 技术分享", { size: 56, bold: true, color: INK })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 80 },
    children: [run("跨系统怎么干、控制台怎么用", { size: 28, color: NAVY })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 400 },
    children: [run("痛点、解法、架构、模块、举例", { size: 20, color: MUTED })],
  }),
);

children.push(
  simpleTable(
    ["项", "说明"],
    [
      ["产品", "blend-heart / 融核 · 团队共用的 AI 跨项目开发底座"],
      ["宿主", "OpenCode（可替换适配器，控制面拥有协议）"],
      ["观测面", "bh-web 控制台 + bh-agent 融融"],
      ["默认 Pack", "bh-dev-assist（日常开发 · 跨系统可交接）"],
      ["文档日期", "2026-08-19"],
      ["对齐快照", "CURRENT.md · 2026-08-17"],
      ["读者", "研发同学、底座维护者、准备接入的业务团队"],
    ],
    [2200, 7546],
  ),
);

children.push(
  spacer(400),
  callout(
    "北极星",
    "高质量跨系统、少沟通、百人共建少造轮子；朝最小干预完整交付演进。结构与协议固定，内容可进化。",
  ),
  pageBreak(),
);

// ========== 目录 ==========
children.push(
  h1("目录"),
  new Paragraph({
    spacing: { after: 200 },
    children: [run("打开文档后如目录未自动刷新，可在 Word 中右键目录选择「更新域」。", { size: 18, color: MUTED, italics: true })],
  }),
  new TableOfContents("目录", { hyperlink: true, headingStyleRange: "1-2" }),
  pageBreak(),
);

// ========== 1 怎么读 ==========
children.push(
  h1("1  这篇分享怎么读"),
  remember("建议顺序：先图、再表、再打开控制台点一遍。术语第一次出现会夹一句解释。"),
  spacer(120),
  p("路线固定：团队卡在哪、底座怎么处理、层和关键逻辑长什么样、控制台每个模块怎么点。"),
  p("OpenCode 负责干活。控制台让你看见题目做到哪、晚上怎么跑、现在装了哪套方法。这些状态写在磁盘文件里。"),
  spacer(80),
  simpleTable(
    ["章节", "读完你能带走什么"],
    [
      ["2 痛点", "为什么聊天式 AI 编码撑不住跨系统交付"],
      ["3 解法", "控制面 / Pack / SSOT / 观测面四条原则"],
      ["4 架构", "L1–L5 分层、装载管道、跑批进程模型"],
      ["5 控制台总览", "侧栏地图和三条日常路径"],
      ["6 分模块", "每个功能块的设计特点 + 截图 + 举例"],
      ["7 端到端实践", "从开题到夜间续跑的一条完整走法"],
      ["8 原则速查", "维护时「新东西往哪挂」"],
    ],
    [2800, 6946],
  ),
  spacer(160),
  callout(
    "边界先说清",
    "blend-heart/ 是底座（控制面）。业务仓、题目产物 ../design-docs/、设计记忆 design-blend-heart/、验收夹具 test-blend-heart/ 都不进底座 Git。本机路径只写在 gitignore 的 config/project_map.md。",
  ),
);

// ========== 2 痛点 ==========
children.push(
  h1("2  痛点：团队用 AI 做跨系统研发，卡在哪"),
  remember("进度如果只写在聊天里，下一班只能重新问「做到哪了」。"),
  spacer(120),
  p("人多了、仓多了、方法包也杂了，现场还是聊天窗口。控制台每个模块都能对上下面某一条。"),
  ...fig("d01-chat-vs-ledger.png", "图 2-1  进度写在聊天里会忘；写在题目录里才能交接。"),
  h2("2.1  跨系统需求，沟通比编码还贵"),
  p("一次改动常同时碰到后台、库存、网关。范围、非目标、接口要在多个群里对齐。AI 只记得当前窗口，下一班只能重新问。"),
  h2("2.2  新能力不知道挂哪一层"),
  p("规范、能力清单、业务系统对照、工作方式、可复用技能，变化节奏不同。塞进同一层，就会有人把方法写进规范、把路径提交进仓库。分层一糊，百人共建必然造轮子。"),
  h2("2.3  会话会忘，进度写在聊天里"),
  p("上下文会被压缩，人也会换会话。要能交接，进度得落在人能改、Agent 能读的文件上。"),
  h2("2.4  白天 IDE 与夜间批跑互相污染"),
  p("白天选中的工作方式和会话，不该被夜间 CR / 续跑改写。没有独立作业真相，定时任务要么不敢做，要么一跑冲掉白天环境。"),
  h2("2.5  业务仓路径绑死在仓库里"),
  p("每人磁盘布局不同。绝对路径一旦进 Git，同事一拉仓就坏。系统只用稳定 ID，路径只留本机。"),
  h2("2.6  没有观测面，现场只在 IDE 里"),
  p("开了几道题、续跑配了没有、上次为什么失败，如果只能翻聊天，底座对团队就是黑盒。这些状态要出现在控制台。"),
  spacer(120),
  simpleTable(
    ["痛点", "如果没有底座，日常会怎样"],
    [
      ["跨系统少交接", "规格在聊天里，计划在脑里，验收靠感觉"],
      ["方法散落", "每人一套提示词，同样的 CR 流程写十遍"],
      ["会话失忆", "压缩后 Agent 假装记得，续跑跑偏"],
      ["批跑污染白天", "夜间作业改掉 active_pack，早上下班发现环境不对"],
      ["路径进 Git", "同事拉仓后 project 全红"],
      ["无观测面", "失败要当事人回忆「昨晚那次对话」"],
    ],
    [2800, 6946],
  ),
);

// ========== 3 解法 ==========
children.push(
  h1("3  解法：底座怎么处理这些痛点"),
  remember("宿主可换。选择、登记、装载和协议归底座。OpenCode 只消费算好的结果。"),
  spacer(120),
  h2("3.1  产品定位"),
  p("blend-heart 是团队共用的 AI 跨项目开发底座。它不管业务代码本身，管的是：用哪套方法干活、题目写到哪、晚上怎么续跑、这些状态别人能不能看见。"),
  p("业务仓和题目产物都在底座仓库外面。你在控制台看到的内容，都能对上磁盘上的真源文件。"),
  h2("3.2  四条设计原则"),
  numbered("层固定，内容可长。新方法、新技能可以加；「往哪挂」的判别不能糊。", true),
  numbered("进度写在文件里。题目认 task-topic.md，续跑读 topic-progress.md，定时作业在 jobs.yaml。"),
  numbered("一次会话只用一套工作方式（Pack）。中途要换，请新开 session。"),
  numbered("控制台是观测面。夜间跑批有自己的装载通道，不许改白天的选择。"),
  h2("3.3  痛点 → 机制对照"),
  spacer(80),
  simpleTable(
    ["痛点", "机制", "你在控制台哪看到"],
    [
      ["跨系统难交接", "题目录 + 规格/计划分文件 + 系统 ID", "研发任务详情 · Pack 产出树"],
      ["不知道挂哪", "登记册 / Pack 内容 / 规范 三分", "工作方式 · 平台能力 · 系统仓库"],
      ["会话失忆", "topic-progress 账本 + 压缩保全", "研发任务详情 · 平台能力"],
      ["批跑污染白天", "resolveBatchLoadResult + 独立 scheduler", "我的任务 · 执行历史"],
      ["路径进 Git", "project_map.md 本机私有", "系统仓库"],
      ["无观测面", "bh-web + 融融 + bh-doctor", "整侧栏 + 健康检查"],
    ],
    [2400, 3600, 3746],
  ),
  spacer(160),
  h2("3.4  官方 Pack：先选工作方式，再谈怎么做"),
  p("开题时选的是工作方式：日常开发、BMAD、Superpowers，或闲聊小改。别把所有题都塞进同一套重流程。"),
  spacer(80),
  simpleTable(
    ["开题选项", "Pack", "适合"],
    [
      ["0", "chat", "一两处、问一句、当场能改完"],
      ["1（默认）", "bh-dev-assist", "跨系统、要交接、要可验收"],
      ["2", "bmad", "完整需求/架构材料、多角色协作"],
      ["3", "superpowers", "方案未定，想先想清楚再写码"],
    ],
    [2200, 2800, 4746],
  ),
);

// ========== 4 架构 ==========
children.push(
  h1("4  架构设计：分层、装载、跑批、观测"),
  remember("先问「改哪里」（层），再问「今晚这题写什么」（题目目录）。"),
  spacer(120),
  h2("4.1  控制面分层（L1–L5）"),
  p("读图方法：每一层一行职责；框里第三行是仓库路径。层解决维护时「文件往哪放」。"),
  ...img("20-arch-svg.png", "图 4-1  blend-heart 控制面分层（CURRENT 2026-08-17）", 6.4),
  ...img("19-help-arch.png", "图 4-2  控制台「帮助 → 架构图」页：图与层→目录表同屏", 4.8),
  spacer(80),
  simpleTable(
    ["层", "模块在干什么", "现仓落点"],
    [
      ["L1 入口面", "人选 Pack · 本机策略 · 跑批作业真相", "control/pack-load.yaml · control/batch/"],
      ["L2 控制面核心", "登记 · 装载 · 调度执行 · 横切能力", "registry/ · packs/ · skills/ · tools/bh-scheduler"],
      ["L3 支撑内容", "规范、本机地图、AGENTS 透镜、技术栈", "standards/ · config/project_map.md · docs/stacks/"],
      ["L4 适配/观测", "宿主适配器、控制台、融融、验收", ".opencode/ · bh-web/ · bh-agent/ · bh-console-api"],
      ["L5 任务现场", "业务仓与题目产物（不进底座 Git）", "../design-docs/<pack>/ · 业务仓"],
    ],
    [1800, 3800, 4146],
  ),
  spacer(160),
  h2("4.2  装载管道：人选完，算出一份结果交给 OpenCode"),
  remember("白天只走 resolveLoadResult()。插件不许自己拼技能路径。"),
  spacer(120),
  p("人在开题时选出工作方式。底座把选择写进 pack-load.yaml，再算出一份装载结果（技能、Agent、产物根）交给宿主。换宿主时，登记册不用重写。"),
  ...fig("d02-load-pipeline.png", "图 4-3  开题装载四步：选 → 写下 → 计算 → 宿主只读消费。"),
  p("夜间跑批走另一条计算口：resolveBatchLoadResult()。它读作业上的 packId 或 skillPaths，不改写白天的 active_pack。"),
  ...fig("d03-day-vs-batch.png", "图 4-4  白天通道和夜间通道分开。白天环境不会被夜间任务改掉。"),
  h2("4.3  跑批进程：谁点、谁排、谁执行、谁写历史"),
  p("控制台、调度器、执行器分成三个进程，写的文件不允许交叉。点菜的人不能改后厨流水单。"),
  ...fig("d04-batch-flow.png", "图 4-5  点执行只写入队；跑史由调度器写。控制台不能伪造历史。"),
  spacer(80),
  simpleTable(
    ["进程", "职责", "可写真源"],
    [
      ["bh-console-api", "薄 BFF + 托管 bh-web/dist", "jobs.yaml · templates.yaml · trigger-queue/"],
      ["bh-scheduler", "60s tick、闸门、心跳回收", "runs/ · runs-index.json · 消费 trigger-queue"],
      ["bh-batch-runner", "执行 SPI（首实现 OpenCode）", "run.log · heartbeat · 投递文件"],
      ["OpenCode", "Agent 会话（可托管可复用）", "题目产物目录（L5）"],
    ],
    [2400, 3600, 3746],
  ),
  spacer(160),
  h2("4.4  默认工作方式：先说清楚，再批准，再动手"),
  p("跨系统默认走可控路径，不要直接开改。阶段真源在 packs/bh-dev-assist/workflow-outline.md。控制台的研发任务详情，就是这条路在磁盘上的样子。"),
  ...fig("d06-assist-stages.png", "图 4-6  日常开发主路径。橙色框是人的门禁：计划和规格都要点头。"),
  spacer(80),
  simpleTable(
    ["阶段", "做什么", "产物 / 门禁"],
    [
      ["align", "对齐要干什么", "系统 ID、非目标、红线；未点头不改业务代码"],
      ["plan", "澄清 → 规格 → 薄计划", "clarify.md · spec.md/specs/ · plan.md/plans/"],
      ["approved", "人批准计划和规格", "门禁：人明确点头"],
      ["execute", "/bh-dev-assist-start-work", "一工一系统；工人禁止再开子任务树"],
      ["verify", "验收波", "对照规格；失败可重试"],
      ["deliver / done", "收口", "handoff；停自动续跑"],
    ],
    [1800, 2800, 5146],
  ),
  spacer(160),
  h2("4.5  Skill 四槽：什么时候进会话"),
  p("技能按「全局 / 随工作方式 / 按需 / 本机草稿」分开。写提示词任务时，路径必须落在这四类目录里。"),
  ...fig("d10-skill-slots.png", "图 4-7  四槽分工。hourly 默认不自动加载，避免会话被技能灌满。"),
  spacer(80),
  simpleTable(
    ["槽", "路径", "何时加载"],
    [
      ["global", "skills/global/", "每会话 common，开题即挂"],
      ["pack", "skills/pack/<id>/", "选定对应 Pack 后投影"],
      ["hourly", "skills/hourly/", "按需调用；部分可常挂（如 topic-progress）"],
      ["local", "skills/local/user/", "本机草稿，pack-load.local_skills"],
    ],
    [1800, 3200, 4746],
  ),
);

// ========== 5 控制台总览 ==========
children.push(
  h1("5  控制台总览：从侧栏看产品地图"),
  remember("侧栏页很多。日常高频就三件事：改进度、配定时、失败后再跑。"),
  spacer(120),
  p("控制台是一张 Vue 页面。左边是导航。右上角绿灯表示 OpenCode 已连上。融融对话和定时跑批共用这一条链接。"),
  ...fig("d09-three-paths.png", "图 5-1  三条日常路径。"),
  ...img("01-topics.png", "图 5-2  控制台默认页：做事 → 研发任务。左侧栏就是产品地图。", 4.5),
  h2("5.1  侧栏模块与路由"),
  spacer(80),
  simpleTable(
    ["侧栏", "页面", "解决的观测问题"],
    [
      ["融融助手", "/agent/companion", "用自然语言问底座怎么用、题开了没"],
      ["研发任务", "/pack/topics", "题目进度、账本、加入定时"],
      ["任务模板", "/batch/templates", "「跑什么」的可复用样板"],
      ["我的任务", "/batch/jobs", "何时跑、绑哪题、立即执行"],
      ["执行历史", "/batch/runs", "这一次到底成功还是卡在哪"],
      ["融融监看", "/batch/supervisor", "跑完空闲后谁来验收"],
      ["pack 列表 / 加载配置", "/config/packs · /config/load", "工作方式登记与当前装载"],
      ["Skills / 平台能力", "/config/skills · /platform", "技能四槽与共用能力开关"],
      ["系统仓库 / 健康检查", "/config/systems · /doctor", "本机地图与底座体检"],
      ["使用说明 / 架构图", "/help/*", "术语与分层图，和本文同源"],
    ],
    [2600, 3200, 3946],
  ),
  spacer(160),
  h2("5.2  三条日常路径"),
  numbered("改进度：研发任务 → 详情 → 改 topic-progress 的「当前进展 / 接下来做什么」。", true),
  numbered("配定时或立即跑：详情顶栏「加入定时」；或任务模板 → 创建 → 我的任务。"),
  numbered("失败后续跑：执行历史看报告 → 研发任务改 next → 我的任务再点立即执行。"),
  spacer(120),
  callout(
    "设计特点：说明条就在页面上",
    "几乎每个模块顶部都有可折叠的「·说明」。文案与字段提示来自同一份 consoleHelp.js，避免「帮助页一套词、表单一套词」。新人可以在页面内完成第一次理解，而不必先读完本文。",
  ),
);

// ========== 6 分模块 ==========
children.push(
  h1("6  分模块拆解：每个功能块怎么设计、怎么用"),
  remember("每个模块都写：卡在哪、怎么设计、文件在哪、怎么点。"),
  spacer(120),
  p("按侧栏顺序往下。截图来自本机正在跑的控制台。"),
);

// 6.1 融融
children.push(
  h2("6.1  融融助手：把「问底座」从群里搬进控制台"),
  h3("卡在哪"),
  p("新人第一问通常是「这题怎么开」「上次批跑完没」。答案如果只在维护者脑子里，沟通会回到群聊。融融用来问底座用法、开题和跑批状态，不在这里改业务代码。"),
  h3("设计特点"),
  bullet("职责收窄：问用法、问开题、问跑批状态；定时任务要不要融融验收，专门放在「融融监看」，避免把监工协议和闲聊混在一个输入框。"),
  bullet("与跑批共用 OpenCode 链接：顶栏绿灯同时服务对话和 Runner，状态一眼可见。"),
  bullet("右下角机器人 FAB：在非助手页也可一键跳回对话，不打断当前模块。"),
  ...img("10-companion.png", "图 6-1  融融助手。监看验收不走这里，页面顶部会直接写明。", 4.4),
  h3("真源"),
  p("对话实现在 bh-web 的 CompanionView + bh-agent；监看规则在 control/batch 与 supervisor 配置。助手页只消费，不充当作业 SSOT。"),
  h3("实践举例"),
  numbered("打开控制台 → 侧栏「融融助手」。", true),
  numbered("问：「日常开发怎么开题？」「全流程演练0818 现在 next 是什么？」"),
  numbered("若要配置「跑完谁来验收」，离开本页，去「定时任务 → 融融监看」。"),
);

// 6.2 研发任务
children.push(
  h2("6.2  研发任务：题目进度从聊天变成账本"),
  h3("卡在哪"),
  p("最怕「做到哪了」只存在于压缩前的对话。列表把摘要、下一步、是否已配续跑放在一起，早班和夜班看同一份状态。"),
  ...fig("d13-topic-files.png", "图 6-2  一道题三件套：契约认题、账本续跑、其余是可交接产出。"),
  h3("设计特点"),
  bullet("列表列的是 topic-progress 的 summary / next，外加 Pack、任务 Id、定时续跑状态。"),
  bullet("定时续跑列只显示状态。加入/查看定时放在详情顶栏，避免在列表上误操作改作业。"),
  bullet("详情采用「契约 ⊕ 账本 ⊕ Pack 产出树」：task-topic.md 是身份证，topic-progress.md 是续跑账本，左侧树是人与 Agent 的共同工作区。"),
  bullet("native_hint 只允许指向本题 Pack 产出路径，禁止把业务仓改码路径写进账本。续跑读的是方法产物，不要把整个商城源码塞进提示词。"),
  ...img("01-topics.png", "图 6-3  研发任务列表：进展、下一步、定时续跑状态同屏。", 4.4),
  ...img("02-topic-detail.png", "图 6-4  任务详情：已配置每日 04:00 续跑；账本与 Pack 产出分列。", 4.6),
  h3("真源"),
  spacer(80),
  simpleTable(
    ["文件", "角色"],
    [
      ["../design-docs/<pack>/<topic>/task-topic.md", "题目契约（Pack、系统 ID、题名）"],
      ["同目录 topic-progress.md", "续跑账本：summary / next / native_hint"],
      ["clarify.md · spec.md · plan.md …", "Pack 产出（assist 主路径）"],
      ["agent_status.json", "阶段指针（stage / active_system）"],
    ],
    [5200, 4546],
  ),
  spacer(140),
  h3("实践举例：改下一步并查看续跑"),
  numbered("打开「研发任务」，搜索「全流程演练0818」。", true),
  numbered("点进详情。确认顶栏是否已有「已配置续跑」和 cron 提示。"),
  numbered("在账本里把「接下来做什么」写成下一刀可执行动作（失败后续跑优先改这一项）。"),
  numbered("需要夜间接着干：点「加入定时」或「查看定时」，进入我的任务编辑页。"),
  numbered("要核对产物：左侧树打开 spec.md / plan.md，确认 native_hint 指向这些文件。"),
);

// 6.3 模板
children.push(
  h2("6.3  任务模板：把「跑什么」做成可复制样板"),
  h3("卡在哪"),
  p("CR、补单测、按账本续跑会反复出现。每次从空白表单填，团队口径一定漂。模板先定「做什么」，实例再绑「哪一题、何时跑」。"),
  ...fig("d05-template-job-run.png", "图 6-5  三层不要混：模板不能直接跑；作业才能触发；跑史是每一次。"),
  h3("设计特点"),
  bullet("两层：底座预置模板只读（platform-templates.yaml）；自定义模板可 CRUD（templates.yaml）。"),
  bullet("模板不含研发Id。创建「我的任务」时再选题或留空，避免样板绑死某一题。"),
  bullet("模板页不提供立即执行。执行权只在实例，防止未绑定题目就开跑。"),
  ...img("03-templates.png", "图 6-6  底座模板：Code Review / 单元测试 / 续跑推进；自定义模板可另建。", 4.4),
  h3("真源"),
  p("control/batch/platform-templates.yaml（底座）与 control/batch/templates.yaml（自定义）。创建动作只是预填 Job 编辑页，落盘仍是 jobs.yaml。"),
  h3("实践举例：用底座模板创建 CR 任务"),
  numbered("进入「定时任务 → 任务模板」。", true),
  numbered("在「Code Review」卡片点「创建任务」。"),
  numbered("进入我的任务编辑页：名称、提示词、调度默认值已预填；按需要改 Pack 或绑定研发Id。"),
  numbered("保存后回到「我的任务」，再决定启用 cron 还是立即执行。"),
);

// 6.4 我的任务
children.push(
  h2("6.4  我的任务：作业实例、两类执行、不污染白天 Pack"),
  h3("卡在哪"),
  p("夜间要跑 CR 或续跑，但不能改掉白天选中的工作方式。我的任务只声明何时跑、跑哪类活；调度器在独立会话里执行。"),
  h3("设计特点"),
  bullet("两类 kind：提示词任务（prompt，自包含 prompt + skillPaths）与 Pack 任务（workflow，装载指定 packId）。"),
  bullet("Pack 任务填研发Id = 续跑（continue=true，Pack 随题锁定）；留空 = 新 Pack 任务，执行时再选题。"),
  bullet("一题最多一条 continue:true 的 workflow job，创建时 BFF 校验 topic_already_enrolled。"),
  bullet("会话策略 sessionMode：每次新建（默认，不带 IDE 闲聊历史）或绑定 Session（首次跑可自动写回 sessionId）。"),
  bullet("融融监看开关在作业上：开则空闲后由融融盯；关则只用问询提示词。"),
  bullet("启用开关关闭后 cron 不触发，立即跑返回 409。要停作业，关开关即可。"),
  ...img("04-jobs.png", "图 6-7  我的任务：提示词任务 / Pack 任务两类并存，启停与立即执行在行内。", 4.4),
  ...img("05-job-edit-pack.png", "图 6-8  编辑 Pack 任务：类型、Pack、研发Id、续跑、融融监看分层填写。", 4.5),
  h3("真源与写职责"),
  p("jobs.yaml 由 console-api 写；runs 由 scheduler 写。Runner 通过 resolveBatchLoadResult(packId | skillPaths) 装载，禁止修改 pack-load.yaml。"),
  h3("实践举例 A：给已有题加入每日续跑"),
  numbered("研发任务详情 →「加入定时」（带 enrollTopic 进入新建任务页）。", true),
  numbered("确认类型为 Pack 任务、研发Id 已填、续跑打开、Pack 随题只读。"),
  numbered("调度填每天 04:00（或按团队约定），启用打开，保存。"),
  numbered("回到列表，定时续跑列应变为「已配置」。"),
  h3("实践举例 B：提示词任务挂 hourly Skill"),
  numbered("我的任务 → 新建定时任务 → 类型选「提示词任务」。", true),
  numbered("在 skillPaths 按行填写，例如 skills/hourly/code-wiki（须存在 SKILL.md）。"),
  numbered("不要填 packId。保存后点立即执行，到执行历史看本次 LoadResult 是否只挂了声明的技能。"),
);

// 6.5 执行历史
children.push(
  h2("6.5  执行历史：一次触发一张跑史，失败从账本接着改"),
  h3("卡在哪"),
  p("失败如果只留在某次会话的滚动日志里，第二天无法复盘。执行历史把每一次触发变成可检索的记录。"),
  ...fig("d07-continue-loop.png", "图 6-9  失败后续跑：改账本 next，再跑同一条作业。不要新开一条续跑抢同一题。"),
  h3("设计特点"),
  bullet("1 Run = 1 topicId。多题立即跑会按 topicIds 顺序各建一次 Run。Job 不以数组当主键。"),
  bullet("状态不只是成功/失败：还有待融融验收、待你确认、验收未通过、跳过（全局忙/题目忙）等，对应调度闸门与监工协议。"),
  bullet("workflow 续跑失败：先去研发任务改「接下来做什么」，再回我的任务立即执行。不要在跑史里直接改 prompt 碰运气。"),
  bullet("并发闸门：全局 running 上限默认 2；同一 topic 永不并行两个批跑。"),
  ...img("07-runs.png", "图 6-10  执行历史列表：按任务/研发Id 筛选，状态与触发方式可见。", 4.3),
  ...img("08-run-detail.png", "图 6-11  执行详情：日志里能看到装载了哪个 Pack、哪些 Skill，以及融融验收结论。", 4.6),
  h3("实践举例：读一次成功的 Pack 跑次"),
  numbered("执行历史打开 run-20260818-140415-920ea6 这类记录（或按任务名筛选「控制台Pack融融0818」）。", true),
  numbered("看日志：是否 load 了 bh-dev-assist、是否挂上 bh-update-topic-progress。"),
  numbered("看融融报告：action 为 verified 表示监工认为本轮可收口。"),
  numbered("若是失败：复制报告里的缺口，写回该题 topic-progress.next，再立即执行。"),
);

// 6.6 监看
children.push(
  h2("6.6  融融监看：跑完空闲之后，谁来当第二双眼睛"),
  h3("卡在哪"),
  p("定时任务最容易「跑完了但没人看」。人不可能每次凌晨四点值班。监看是可选的第二 Agent：空闲后判断是代答、确认完成，还是必须交给人。"),
  ...fig("d08-supervisor.png", "图 6-12  执行 Agent 干活，融融只在空闲后按固定 JSON 收口。问用法请去融融助手，不要混。"),
  h3("设计特点"),
  bullet("先选谁来盯：融融盯 或 只用问询提示词。JSON 返回格式与任务占位不可改，防止协议被提示词改崩。"),
  bullet("人能改的是「遇到问题时怎么办」的说明，以及次数上限。"),
  bullet("与作业级开关配合：job 上开监看，规则在本页统一改，避免每个 job 复制一段监工 prompt。"),
  ...img("09-supervisor.png", "图 6-13  融融监看页：盯场说明、次数上限、问询预览分区。", 4.6),
  h3("实践举例"),
  numbered("打开「定时任务 → 融融监看」，确认融融盯已开。", true),
  numbered("按团队口径改「遇到问题时怎么办」（例如：涉及删表/发版必须 needs_user）。"),
  numbered("到我的任务编辑页打开「融融监看」，跑一次立即执行。"),
  numbered("在执行详情查看「双 AI 对话」和报告 action（verified / confirm / needs_user）。"),
);

// 6.7 Pack
children.push(
  h2("6.7  工作方式 Pack：登记层与内容层二分"),
  h3("卡在哪"),
  p("「一整套方法」和「一个可复用技能」若走同一个入口，登记册会再次膨胀。Pack 把方法论做成可插拔盒子。"),
  ...fig("d11-pack-layers.png", "图 6-14  左边是开题菜单，右边是怎么做。控制台只读预览，改完提交仓库。"),
  h3("设计特点"),
  bullet("登记层（label、entry、output、skills、route_id）和内容层（workflow-outline、dispatch、模板、welcome-after）分开。"),
  bullet("控制台详情只读预览 yaml/md。页脚写明改完提交仓库，不在 UI 里暗改协议文件。"),
  bullet("三个页签：配置文件、能力详情、参考文档 INDEX。能力详情里 Pack 可覆盖平台 default。"),
  ...img("11-packs.png", "图 6-15  Pack 列表：开题可选的工作方式一览。", 4.2),
  ...img("12-pack-detail.png", "图 6-16  bh-dev-assist 配置详情：registry/ 与 packs/bh-dev-assist/ 分栏。", 4.6),
  h3("真源"),
  p("registry/packs.yaml 是开题/挂载真源；packs/bh-dev-assist/ 是默认日常开发正文。vendor/ 只读镜像，禁止改正文。"),
  h3("实践举例：看懂默认 Pack 再决定要不要切"),
  numbered("设置 → 工作方式 → pack 列表，点开「日常开发（推荐）」。", true),
  numbered("配置文件页签对照 packs.yaml 的 output：../design-docs/bh-dev-assist。"),
  numbered("能力详情页签查看 proximity / compaction / weak_continuation 相对平台 default 的覆盖。"),
  numbered("切 Pack 不要在本页乱改 yaml。正确路径是新开 session，用 /bh-start-topic 或 @bh-welcome 选择 0–3。"),
);

// 6.8 加载配置
children.push(
  h2("6.8  加载配置：当前装载只读，禁用 Pack 可勾"),
  h3("卡在哪"),
  p("active_pack 若人人手改 yaml，会话中途换方法，题目产物会串仓。加载配置展示当前装了谁，并把 active_pack 做成只读。它应由开题流程写入。"),
  h3("设计特点"),
  bullet("展示 resolveLoadResult 的只读结果：技能路径、agent、产物根。"),
  bullet("disabled_packs 可勾选，但不能禁用当前已装载 Pack。"),
  bullet("local_skills 决定是否加载个人草稿槽。"),
  ...img("13-load.png", "图 6-17  加载配置：看清当前 Pack 与禁用列表。", 4.4),
  h3("实践举例"),
  numbered("开题前后各看一次本页，确认 active_pack 已变为所选 Pack。", true),
  numbered("试用环境若不想出现 BMAD：勾选 disabled_packs 中的 bmad，保存后再开题，选项里应不再出现 2。"),
);

// 6.9 Skills
children.push(
  h2("6.9  Skills 目录：四槽一目了然"),
  h3("卡在哪"),
  p("技能若散落在 .opencode/skills 与业务仓各处，权限和发现都会失控。四槽把「全局 / 随 Pack / 按需 / 本机草稿」分开，控制台右侧直接预览 SKILL.md 的 name 与 description。"),
  h3("设计特点"),
  bullet("global 开题即进会话；hourly 默认不自动加载；local 仅本机；pack 随工作方式投影。"),
  bullet("提示词任务的 skillPaths 白名单必须落在这四类前缀下，且目录存在 SKILL.md。"),
  ...img("14-skills.png", "图 6-18  Skills 目录：按槽浏览，右侧是 SKILL.md 摘要。", 4.4),
  h3("实践举例"),
  numbered("打开 Skills，切到 hourly，找到 code-wiki 或 bh-update-topic-progress。", true),
  numbered("写提示词任务时，把对应目录路径抄到 skillPaths，不要发明未登记路径。"),
  numbered("个人试验技能放到 skills/local/user/，不要提交进 global。"),
);

// 6.10 平台能力
children.push(
  h2("6.10  平台能力：全局 default，Pack 覆盖"),
  h3("卡在哪"),
  p("就近 AGENTS、压缩保全、弱催办是横切能力。写在某个 Pack 里，切 Pack 就丢；写死在宿主插件列表，又无法按 Pack 关闭。"),
  h3("设计特点"),
  bullet("登记真源 registry/system-capabilities.yaml 只声明可挂载共用能力及其 default。"),
  bullet("Pack 在 packs/<id>/system-capabilities.yaml 用 true/false 覆盖。运行结果 = 合并。"),
  bullet("控制台用「总分」图表达登记中枢与能力项，点行可看源文件与行为说明（例如 proximity 如何向上找 AGENTS.md）。"),
  ...img("15-platform.png", "图 6-19  平台能力：压缩保全 / 就近 AGENTS / 弱催办的登记关系。", 4.6),
  h3("实践举例：理解就近 AGENTS"),
  numbered("打开平台能力，点 proximity_agents。", true),
  numbered("阅读「怎么找」：从刚触及的文件向上最多 40 层，跳过 blend-heart/AGENTS.md。"),
  numbered("到 Pack 详情 → 能力详情，确认 bh-dev-assist 是否挂载该项。"),
  numbered("改 default 走 PR；临时关闭只改对应 Pack 的 yaml，不要改插件列表。"),
);

// 6.11 系统仓库
children.push(
  h2("6.11  系统仓库：本机地图，系统 ID 才是跨仓钥匙"),
  h3("卡在哪"),
  p("业务仓不在底座里。若把盘符路径写进可提交文件，协作即崩。系统仓库页展示 config/project_map.md：系统 | 路径 | 探索指南。开题勾选的系统 ID 必须先在这里登记。"),
  h3("设计特点"),
  bullet("真源 gitignore，控制台可看可改本机文件，但不把路径同步进 Git。"),
  bullet("跨系统关系不以底座内 graph 为真源，而在各仓根 AGENTS.md。"),
  bullet("进仓纪律：系统 ID → 路径列 → 一次深读一个仓根 AGENTS.md。"),
  ...img("16-systems.png", "图 6-20  系统仓库：本机业务系统映射（勿提交）。", 4.4),
  h3("实践举例：登记一个业务仓"),
  numbered("复制 config/project_map.example.md 为 project_map.md。", true),
  numbered("分配稳定系统 ID（如 mall-admin），填本机路径。"),
  numbered("确认目标仓根有 AGENTS.md。"),
  numbered("控制台系统仓库刷新，应能看到新行；开题第二步即可勾选该系统。"),
);

// 6.12 doctor
children.push(
  h2("6.12  健康检查：只诊断，不在控制台里「自动修复」"),
  h3("卡在哪"),
  p("底座文件多、Pack 多、Agent 多。缺一个 yaml 或 agent 未登记，开题会在很远的地方报错。bh-doctor 把体检收口成一张表。"),
  h3("设计特点"),
  bullet("控制台只读调用 doctor，不自动改仓库。避免 Web 点击悄悄改协议文件。"),
  bullet("覆盖 registry、各 Pack doc-index、Agent 声明、runtime 插件等。"),
  ...img("17-doctor.png", "图 6-21  健康检查全绿：Run bh-doctor 可随时重跑。", 4.5),
  h3("实践举例"),
  numbered("新克隆或改完 packs.yaml 后，打开健康检查点「Run bh-doctor」。", true),
  numbered("等价命令：在 blend-heart 根目录执行 node tools/bh-doctor/index.mjs。"),
  numbered("失败项按说明回到对应文件修改，再跑一次，直到通过。"),
);

// 6.13 帮助
children.push(
  h2("6.13  帮助：术语与架构图放进控制台"),
  h3("卡在哪"),
  p("协议写在 specs 里，新人却从控制台进门。帮助页和页面用同一套术语。使用说明平铺 glossary；架构图与 CURRENT 分层图同步。"),
  ...img("18-help-usage.png", "图 6-22  使用说明：工作方式、研发任务、模板、Job、Run、融融监看。", 4.4),
  h3("实践举例"),
  numbered("第一次用控制台，先读「帮助 → 使用说明」三条常用路径。", true),
  numbered("改架构或目录时，同步 show_docs 图与 /help/arch，避免分享材料与线上帮助脱节。"),
);

// ========== 7 端到端 ==========
children.push(
  h1("7  端到端实践：从开题到夜间续跑"),
  remember("OpenCode 里开题和批准；控制台里看账本、配定时、看跑史。"),
  spacer(120),
  p("把前面的模块串成一条可演示的路：跨系统需求开一道日常开发题，白天把规格和薄计划落盘，再配上每日续跑。"),
  ...fig("d12-e2e.png", "图 7-1  一条完整走法。橙色是人的门禁：计划和规格都要点头才开工。"),
  h2("7.1  准备（一次即可）"),
  numbered("工作区打开 blend-heart/。复制 project_map 与 pack-load 示例文件。", true),
  numbered("编辑 project_map 路径列；仓根准备 AGENTS.md。"),
  numbered("node tools/bh-doctor/index.mjs 通过。"),
  numbered("启动控制台：node tools/bh-console-api/index.mjs，打开 http://127.0.0.1:8787 ，确认顶栏「OpenCode 已连接」。"),
  h2("7.2  开题（在 OpenCode）"),
  numbered("新开 session，执行 /bh-start-topic。", true),
  numbered("第一轮选「1 日常开发」（或「继续已有任务」）。同一 session 不换 Pack。"),
  numbered("第二轮勾选系统、填题名。宿主创建 ../design-docs/bh-dev-assist/<topic>/ 骨架。"),
  numbered("走澄清 → 规格 → 薄计划。人批准计划且规格后，执行 /bh-dev-assist-start-work。"),
  h2("7.3  控制台跟进度"),
  numbered("研发任务列表应出现新题；点进详情核对契约与账本。", true),
  numbered("把 summary 写成当前阶段一句话，把 next 写成下一刀。native_hint 补 1–3 条最常续跑要读的 spec/plan。"),
  numbered("加载配置确认 active_pack 为 bh-dev-assist。"),
  h2("7.4  配定时续跑"),
  numbered("详情顶栏「加入定时」，或从任务模板「续跑推进」创建。", true),
  numbered("确认 continue 与研发Id，调度 04:00，打开融融监看与启用。"),
  numbered("先「立即执行」一次，到执行历史确认 Run 成功或给出可改的 next。"),
  numbered("不要为了试跑去改 pack-load.yaml。"),
  h2("7.5  失败怎么收"),
  numbered("执行详情读日志与融融报告。", true),
  numbered("回研发任务改 next（以及必要的 native_hint）。"),
  numbered("我的任务对同一 job 再立即执行。不要新开一条续跑 job 抢同一 topic。"),
  spacer(120),
  callout(
    "成功标准（Day-1）",
    "磁盘出现 ../design-docs/bh-dev-assist/<topic>/（含 task-topic.md 与 topic-progress.md）；控制台列表能搜到该题；可选：一条 enabled 的续跑 job 和至少一次 Run 记录。",
  ),
);

// ========== 8 原则 ==========
children.push(
  h1("8  设计原则速查：新东西往哪挂"),
  p("维护底座时用这张判别表。它对应第 2 章「不知道改哪一层」，也解释控制台为什么这样切模块。"),
  spacer(80),
  simpleTable(
    ["要加的是…", "挂到", "不要"],
    [
      ["一整套工作方式", "registry/packs.yaml + packs/<id>/", "塞进 skills/ 或 standards/"],
      ["可调用本事 / 步骤说明", "skills 四槽对应目录", "写进 .opencode/skills 旁路"],
      ["平台横切能力", "registry/system-capabilities.yaml + Pack 覆盖", "只改某个 Pack 当全局"],
      ["编码/协作规范", "standards/ · docs/stacks/", "写进 project_map"],
      ["业务系统对照", "本机 project_map + 仓根 AGENTS.md", "提交绝对路径；底座内 graph"],
      ["定时作业", "control/batch/ 模板或 jobs.yaml", "改 pack-load 来切换夜间环境"],
      ["题目进度", "题目录 topic-progress.md", "只留在聊天或 IDE 本地笔记"],
      ["上游方法包", "vendor/ 只读镜像再投影", "直接改 vendor 正文"],
    ],
    [2600, 3800, 3346],
  ),
  spacer(200),
  h2("8.1  控制台模块和层怎么对上"),
  p("研发任务、模板、我的任务、跑史、监看对着 L5 现场和 L1 跑批真相。Pack 与加载配置对着 L1 选择和 L2 装载。Skills 与平台能力对着登记册。系统仓库对本机地图。健康检查和帮助把协议变成体检与图。"),
  h2("8.2  收一下"),
  p("跨系统需求要有方法、账本、交接物。夜间作业自己装载、自己写跑史，不借用白天 IDE 的记忆。维护时层已冻、入口已少；改完跑 bh-doctor。"),
  p("打开控制台，从侧栏点一遍，再按第 7 章走一条开题到续跑。"),
);

// 附录
children.push(
  h1("附录"),
  h2("A  常用启动"),
  code("cd blend-heart"),
  code("node tools/bh-doctor/index.mjs"),
  code("node tools/bh-console-api/index.mjs          # http://127.0.0.1:8787"),
  code("node tools/bh-scheduler/index.mjs --loop     # 定时调度（可选）"),
  spacer(80),
  p("开发态前端：cd bh-web && npm run dev（代理到 8787）。生产由 console-api 托管 bh-web/dist。"),
  h2("B  开题与开工命令"),
  spacer(80),
  simpleTable(
    ["命令", "作用"],
    [
      ["/bh-start-topic", "两步向导：选 Pack 或续跑，新开则填系统+题名"],
      ["/bh-dev-assist-start-work", "人批准后进入 execute"],
      ["/bh-handoff", "交接收口"],
      ["node tools/topic/bh-topic-init.mjs …", "CI/脚本补登记（助手未建目录时）"],
    ],
    [4200, 5546],
  ),
  spacer(160),
  h2("C  延伸阅读（仓库内）"),
  bullet("blend-heart/README.md · docs/howto/上手.md"),
  bullet("design-blend-heart/CURRENT.md · specs/2026-08-06-控制台与跑批-design.md"),
  bullet("packs/bh-dev-assist/workflow-outline.md"),
  bullet("控制台内：帮助 → 使用说明 / 架构图"),
  spacer(200),
  p("截图环境：本机控制台 127.0.0.1:8787，OpenCode 已连接；示例题目「全流程演练0818」。文档只描述仓库中已落地行为，不把规划中的 P3 项（webhook 等）写成现成功能。", { size: 18, color: MUTED, italics: true }),
);

const doc = new Document({
  styles: {
    default: {
      document: {
        run: { font: "微软雅黑", size: 21 },
      },
    },
    paragraphStyles: [
      {
        id: "Heading1",
        name: "Heading 1",
        basedOn: "Normal",
        next: "Normal",
        quickStyle: true,
        paragraph: {
          outlineLevel: 0,
          spacing: { before: 360, after: 200 },
        },
        run: { font: "微软雅黑", size: 32, bold: true, color: NAVY },
      },
      {
        id: "Heading2",
        name: "Heading 2",
        basedOn: "Normal",
        next: "Normal",
        quickStyle: true,
        paragraph: { outlineLevel: 1, spacing: { before: 280, after: 140 } },
        run: { font: "微软雅黑", size: 26, bold: true, color: INK },
      },
      {
        id: "Heading3",
        name: "Heading 3",
        basedOn: "Normal",
        next: "Normal",
        quickStyle: true,
        paragraph: { outlineLevel: 2, spacing: { before: 200, after: 100 } },
        run: { font: "微软雅黑", size: 22, bold: true, color: CYAN },
      },
    ],
  },
  numbering: {
    config: [
      {
        reference: "bullets",
        levels: [
          {
            level: 0,
            format: LevelFormat.BULLET,
            text: "•",
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 420, hanging: 240 } } },
          },
        ],
      },
      {
        reference: "numbers",
        levels: [
          {
            level: 0,
            format: LevelFormat.DECIMAL,
            text: "%1.",
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 420, hanging: 240 } } },
          },
        ],
      },
    ],
  },
  sections: [
    {
      properties: {
        page: {
          size: { width: PAGE_W, height: 16838 },
          margin: { top: 900, bottom: 900, left: MARGIN_X, right: MARGIN_X },
        },
      },
      headers: { default: header() },
      footers: { default: footer() },
      children,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  console.log("wrote", OUT, "bytes", buf.length);
});
