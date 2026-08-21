/**
 * 控制台操作教程（截图 Word）
 * 运行：node generate-tutorial.cjs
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
} = require(path.join(__dirname, "../tech-share-2026-08-19/node_modules/docx"));

const ASSETS = path.join(__dirname, "../tech-share-2026-08-19/assets");
const OUT = path.join(__dirname, "控制台操作教程.docx");

const NAVY = "1A5FB4";
const INK = "0F1C2E";
const MUTED = "3D4F66";
const LINE = "C5D0DE";
const PAPER = "F4F7FB";
const WHITE = "FFFFFF";
const HEART = "E11D48";
const CYAN = "0891B2";

const PAGE_W = 11906;
const MARGIN_X = 1080;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const thin = { style: BorderStyle.SINGLE, size: 4, color: LINE };
const borders = { top: thin, bottom: thin, left: thin, right: thin };

function pngSize(buf) {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function img(filename, caption, maxHIn = 4.4) {
  const file = path.join(ASSETS, filename);
  if (!fs.existsSync(file)) throw new Error("missing asset " + file);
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
          altText: { title: caption, description: caption, name: caption },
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
  });
}

function p(text, opts = {}) {
  return new Paragraph({
    spacing: { after: opts.after ?? 160, before: opts.before ?? 0, line: 360 },
    children: [run(text, opts)],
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

function bullet(text) {
  return new Paragraph({
    numbering: { reference: "bullets", level: 0 },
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

function cell(text, opts = {}) {
  const fill = opts.fill || WHITE;
  const color = opts.color || INK;
  const w = opts.w;
  return new TableCell({
    width: { size: w, type: WidthType.DXA },
    shading: { type: ShadingType.CLEAR, fill },
    borders,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
    children: [
      new Paragraph({
        children: [run(String(text), { bold: !!opts.bold, size: opts.size || 18, color })],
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
      cell(h, { fill: NAVY, color: WHITE, bold: true, w: widths[i] }),
    ),
  });
  const body = rows.map((r, ri) =>
    new TableRow({
      children: r.map((c, i) => cell(c, { fill: ri % 2 === 0 ? PAPER : WHITE, w: widths[i] })),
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

function header() {
  return new Header({
    children: [
      new Paragraph({
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: HEART, space: 6 } },
        children: [
          run("blend", { bold: true, size: 16, color: CYAN }),
          run("-", { bold: true, size: 16, color: MUTED }),
          run("heart", { bold: true, size: 16, color: HEART }),
          run("   控制台操作教程", { size: 16, color: MUTED }),
        ],
      }),
    ],
  });
}

function footer() {
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        border: { top: { style: BorderStyle.SINGLE, size: 6, color: LINE, space: 8 } },
        children: [
          run("控制台操作教程  ·  ", { size: 16, color: MUTED }),
          new TextRun({ children: [PageNumber.CURRENT], font: "微软雅黑", size: 16, color: MUTED }),
        ],
      }),
    ],
  });
}

const children = [];

children.push(
  spacer(480),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 80 },
    children: [run("内部操作手册", { size: 22, color: CYAN, bold: true })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 200 },
    children: [run("blend-heart 控制台操作教程", { size: 48, bold: true, color: INK })],
  }),
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 400 },
    children: [run("操作四册里的第 2 册：控制台怎么点。", { size: 22, color: NAVY })],
  }),
  simpleTable(
    ["项", "说明"],
    [
      ["本册", "控制台使用（截图）"],
      ["其它三册", "同目录 03 OpenCode开发 · 04 底座维护 · 05 系统启动"],
      ["一键启动", "blend-heart 根目录 .\\bh-start-console.ps1"],
      ["地址", "http://127.0.0.1:8787 （开发前端 5173）"],
      ["顶栏", "需显示「OpenCode 已连接」，融融和跑批共用这一条链接"],
      ["示例题", "截图环境用「全流程演练0818」"],
      ["文档日期", "2026-08-19"],
    ],
    [2800, 6946],
  ),
  spacer(240),
  p("开题、批准、开工在 OpenCode 里，见 03。加 Pack / Skill / 能力见 04。启动脚本见 05。设计原因见 01、02。"),
  pageBreak(),
);

children.push(
  h1("1  三条日常路径"),
  p("侧栏页很多。日常就这三件事。"),
  numbered("改进度：研发任务 → 详情 → 改「当前进展 / 接下来做什么」。", true),
  numbered("配定时或立即跑：详情顶栏「加入定时」；或任务模板 → 创建 → 我的任务。"),
  numbered("失败后再跑：执行历史看报告 → 研发任务改 next → 我的任务对同一条作业点立即执行。"),
  spacer(80),
  simpleTable(
    ["你想", "打开"],
    [
      ["问底座怎么用", "融融助手"],
      ["看题、改账本", "研发任务"],
      ["复制常用口径", "任务模板"],
      ["启停、立即执行", "我的任务"],
      ["看这一次跑得怎样", "执行历史"],
      ["改夜间盯场口径", "融融监看"],
      ["看当前装了哪套方法", "加载配置"],
    ],
    [4000, 5746],
  ),
  pageBreak(),
);

children.push(
  h1("2  研发任务：看进度、改下一刀"),
  p("默认首页就是研发任务。搜索题名或任务 Id。定时续跑列只显示状态；加入定时在详情顶栏。开题本身在 OpenCode，见同目录 03。"),
  ...img("01-topics.png", "图 2-1  研发任务列表：进展、下一步、定时续跑状态同屏。"),
  numbered("点进一道题。确认契约（task-topic）和账本（topic-progress）都在。", true),
  numbered("summary 写成当前阶段一句话。next 写成下一刀可执行动作。失败后续跑优先改 next。"),
  numbered("有 spec/plan 之后，native_hint 补 1–3 条最常续跑要读的路径，必须能在左侧 Pack 产出树里找到。"),
  numbered("夜间要接着干：顶栏「加入定时」。已经配过则「查看定时」。"),
  ...img("02-topic-detail.png", "图 2-2  任务详情：账本与 Pack 产出分列；顶栏可加入定时。", 4.6),
  pageBreak(),
);

children.push(
  h1("3  任务模板：先定跑什么"),
  p("模板不含研发Id，也不能点立即执行。点「创建」只是预填我的任务编辑页。底座三条只读样板：Code Review、单元测试、续跑推进。自定义模板可另建。"),
  ...img("03-templates.png", "图 3-1  任务模板。点创建进入作业编辑，落盘仍是 jobs.yaml。"),
  numbered("进入「定时任务 → 任务模板」。", true),
  numbered("在 Code Review 或「续跑推进」上点「创建任务」。"),
  numbered("到编辑页再填名称、调度、是否绑研发Id、是否开融融监看。"),
  pageBreak(),
);

children.push(
  h1("4  我的任务：两类作业"),
  p("Pack 任务：填研发Id = 续跑（Pack 随题只读）；留空 = 新 Pack 任务。提示词任务不填 packId，按行写 skillPaths。不要为了试跑去改 pack-load.yaml。"),
  ...img("04-jobs.png", "图 4-1  我的任务列表：启停与立即执行在行内。"),
  h2("4.1  给已有题加每日续跑"),
  numbered("研发任务详情 →「加入定时」。", true),
  numbered("确认类型为 Pack 任务、研发Id 已填、续跑打开、Pack 随题只读。"),
  numbered("调度按团队约定填写（截图环境常用每天 04:00），启用打开，保存。"),
  numbered("先点一次立即执行，到执行历史看结果。同一题不要再新建第二条续跑作业。"),
  ...img("05-job-edit-pack.png", "图 4-2  编辑 Pack 任务：类型、Pack、研发Id、续跑、融融监看。", 4.5),
  h2("4.2  提示词任务"),
  numbered("我的任务 → 新建 → 类型选「提示词任务」。", true),
  numbered("skillPaths 每行一个目录，前缀必须是 skills/global/、skills/hourly/、skills/local/、skills/pack/。"),
  numbered("保存后立即执行。执行详情里应能看到本次只挂了声明的技能。"),
  pageBreak(),
);

children.push(
  h1("5  执行历史：失败怎么收"),
  p("一次触发一条 Run。workflow 续跑失败：先改账本 next，再跑同一条作业，不要改 prompt 碰运气。"),
  ...img("07-runs.png", "图 5-1  执行历史：按任务或研发Id 筛选。"),
  numbered("打开一条记录，看日志里装载了哪个 Pack、哪些 Skill。", true),
  numbered("开了融融则看报告 action：verified 可收；confirm 还有缺口；needs_user 停下来看双 AI 对话。"),
  numbered("失败：复制缺口写回该题 next，我的任务对同一 job 再立即执行。"),
  ...img("08-run-detail.png", "图 5-2  执行详情：日志、融融报告、对话留痕。", 4.6),
  pageBreak(),
);

children.push(
  h1("6  融融：助手和监看分开"),
  p("融融助手用来问「这题怎么开」「next 是什么」。夜间盯场不走这一页。作业编辑里「融融监看」开 = 她盯；关 = 只用问询提示词。盯场说明和次数上限在「定时任务 → 融融监看」。"),
  ...img("10-companion.png", "图 6-1  融融助手。监看验收不走这里。"),
  numbered("问法示例：「日常开发怎么开题？」「全流程演练0818 现在 next 是什么？」", true),
  numbered("要改「遇到问题时怎么办」，去融融监看页，不要改助手对话。"),
  numbered("作业上打开融融监看，立即执行一次，到执行详情看双 AI 对话。"),
  ...img("09-supervisor.png", "图 6-2  融融监看：盯场说明、轮次、空闲多久发问询。", 4.6),
  pageBreak(),
);

children.push(
  h1("7  设置页去哪看"),
  p("加载配置、工作方式、Skills、平台能力、系统仓库、健康检查属于底座维护，步骤写在同目录 04-操作-底座维护.md，不在本册展开。控制台对应入口在侧栏「设置」。"),
  p("启动请用 blend-heart 根目录的 bh-start-console.ps1（或 .sh），会起控制台、运行 opencode、打开网页。说明见 05-操作-系统启动.md。"),
  pageBreak(),
);

children.push(
  h1("8  帮助"),
  p("第一次用，先读「帮助 → 使用说明」里的术语和三条路径。架构图给维护者看层。"),
  ...img("18-help-usage.png", "图 8-1  使用说明。"),
  spacer(200),
  p("成功标准：控制台能搜到题、能改账本、能对同一条作业立即执行并在执行历史看到 Run。开题和开工是否完成看 OpenCode 与题目录，见 03。", { size: 20 }),
);

const doc = new Document({
  styles: {
    default: { document: { run: { font: "微软雅黑", size: 21 } } },
    paragraphStyles: [
      {
        id: "Heading1",
        name: "Heading 1",
        basedOn: "Normal",
        next: "Normal",
        quickStyle: true,
        paragraph: { outlineLevel: 0, spacing: { before: 360, after: 200 } },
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
