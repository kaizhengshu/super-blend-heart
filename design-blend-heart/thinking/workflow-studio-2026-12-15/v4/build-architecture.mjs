// Rebuild the editable SVG, standalone viewer and offline Studio module.
// No network requests or runtime package dependencies.
import { readFileSync, writeFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const base = new URL('../', import.meta.url)
const scope = {}
runInNewContext(readFileSync(new URL('icons.js', import.meta.url), 'utf8'), scope)
const glyphs = scope.glyphs
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const palette = {
  blue: ['#1766b3', '#f5f9fe', '#80abd3'],
  teal: ['#087f79', '#f2faf8', '#68aaa1'],
  amber: ['#a37407', '#fffbef', '#d7bd65'],
  violet: ['#6d45a2', '#f9f6fd', '#af94d1'],
  slate: ['#385475', '#f6f8fb', '#9fadc1'],
}
let svg = ''
const add = (s) => {
  svg += s
}
const text = (x, y, value, opts = '') => `<text x="${x}" y="${y}" ${opts}>${esc(value)}</text>`
const icon = (name, x, y, color, size = 30) =>
  `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${glyphs[name] || glyphs.box}</g>`
const details = {}
function section(id, x, y, w, h, title, color) {
  const [ink, bg, line] = palette[color]
  add(
    `<g class="area" aria-label="${esc(title)}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="${bg}" stroke="${line}" stroke-width="1.6"/>`,
  )
  add(
    `<circle cx="${x + 36}" cy="${y + 34}" r="18" fill="${ink}"/>` +
      text(x + 36, y + 41, id, 'class="section-no" text-anchor="middle"') +
      text(x + 66, y + 42, title, `class="section-title" fill="${ink}"`) +
      `</g>`,
  )
}
function card(
  id,
  x,
  y,
  w,
  h,
  title,
  lines,
  { color = 'blue', glyph = 'box', state = '', description = '', sources = [] } = {},
) {
  const [ink] = palette[color]
  details[id] = { title, lines, description, sources, state, color }
  add(
    `<g class="acard" data-module="${id}" role="button" tabindex="0" aria-label="${esc(title + '，查看职责')}" style="--accent:${ink}"><rect class="card-frame" x="${x}" y="${y}" width="${w}" height="${h}" rx="11" fill="#fff" stroke="${ink}" stroke-width="1.5"/>`,
  )
  add(icon(glyph, x + 17, y + 20, ink, 31) + text(x + 60, y + 39, title, `class="card-title" fill="${ink}"`))
  lines.forEach((line, i) => add(text(x + 18, y + 70 + i * 27, line, 'class="card-line"')))
  if (state) {
    const len = state.length * 15 + 22
    add(
      `<rect x="${x + w - len - 10}" y="${y - 11}" width="${len}" height="23" rx="6" fill="${state === '已有' ? '#e8f6f0' : '#fff3d9'}"/>` +
        text(
          x + w - len / 2 - 10,
          y + 6,
          state,
          `class="state-label" text-anchor="middle" fill="${state === '已有' ? '#17775b' : '#8e650e'}"`,
        ),
    )
  }
  add('</g>')
}
function wire(d, color = 'control', label = '', x = 0, y = 0) {
  add(`<path d="${d}" class="wire ${color}" marker-end="url(#arr-${color})"/>`)
  if (label) add(text(x, y, label, `class="wire-label ${color}"`))
}

add(
  '<!-- Lucide icons used under ISC and MIT. ' +
    readFileSync(new URL('lucide-LICENSE.txt', import.meta.url), 'utf8').replaceAll('--', '—') +
    ' -->',
)
add(`<svg xmlns="http://www.w3.org/2000/svg" width="2200" height="1340" viewBox="0 0 2200 1340" role="img" aria-labelledby="architecture-title architecture-desc">
<title id="architecture-title">BH 工作流平台架构</title><desc id="architecture-desc">七个分区展示用户工作台、控制面、编排与调度、资料和环境、节点执行、运行记录与交付、会话后端。已有和拟扩展能力分别标记。流程助手按需介入，BH 控制确定性执行。</desc>
<defs>${['control', 'data', 'event', 'model'].map((name, i) => `<marker id="arr-${name}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M1 1L8 5L1 9" fill="none" stroke="${['#273950', '#b58b1c', '#7951b4', '#7951b4'][i]}" stroke-width="1.7"/></marker>`).join('')}</defs>
<style>
svg{background:#fff;font-family:'Segoe UI','Microsoft YaHei','PingFang SC',sans-serif;fill:#24354b}
.section-title{font-size:25px;font-weight:700}.section-no{font-size:25px;fill:white;font-weight:700}
.card-title{font-size:22px;font-weight:650}.card-line{font-size:20px;fill:#42536c}.state-label{font-size:15px;font-weight:650}
.wire{fill:none;stroke:#273950;stroke-width:2.3;stroke-linecap:round;stroke-linejoin:round}.wire.data{stroke:#b58b1c}.wire.event{stroke:#7951b4}.wire.model{stroke:#7951b4;stroke-dasharray:8 6}
.wire-label{font-size:18px;fill:#3c4d63;paint-order:stroke;stroke:#fff;stroke-width:7px;stroke-linejoin:round}.wire-label.event,.wire-label.model{fill:#7951b4}.wire-label.data{fill:#92701a}
.small{font-size:18px;fill:#66728a}.acard{cursor:pointer;outline:none}.acard:focus .card-frame,.acard:hover .card-frame{stroke-width:3.2;filter:drop-shadow(0 3px 5px #14294b18)}
</style><rect width="2200" height="1340" fill="white"/>
${text(1100, 59, 'BH 工作流平台 · 目标架构', 'text-anchor="middle" font-size="48" font-weight="750" fill="#122339"')}
${text(1100, 99, '公司标准工作流 · 自由编排 · 基于 BH 现有能力的目标设计', 'text-anchor="middle" font-size="24" fill="#65748b"')}
${text(32, 132, 'BLUEPRINT  /  2026.12', 'font-size="15" letter-spacing="2" fill="#7a879a"')}
${text(2172, 132, '已有 = 主线能力     扩展 = 本次设计', 'font-size="17" text-anchor="end" fill="#62738a"')}`)

section(1, 28, 178, 298, 746, '用户与工作台', 'blue')
card(
  'workspace',
  48,
  248,
  258,
  196,
  '工作流画布',
  ['公司模板 · 只填需求', '个人模板 · 自由编排', '点击节点 → 右侧详情', '关闭详情 → 完整画布'],
  {
    glyph: 'workflow',
    description:
      '默认展示完整流程，按需展开节点。画布保留顺序、并行、限次循环、等待确认和时间窗口，详情提供会话、输入输出和历史尝试。',
  },
)
card(
  'views',
  48,
  475,
  258,
  137,
  '任务与消息',
  ['任务 / 产物聚合', '需求 → 运行 → 开题', '人工待办 / 系统消息'],
  {
    glyph: 'panels-top-left',
    description:
      '本页按需求、运行和节点聚合演练数据。BH 原列表包含其他来源。正式接入按入口作业、节点作业和题号关联，另需绑定本轮执行号。来源筛选、同步改时和待办分发仍需对接。',
    sources: ['bh-web/src/router.js', 'tools/bh-console-api/index.mjs'],
  },
)
card('chat', 48, 643, 258, 110, '节点会话', ['历史消息 · 流式回复', '直接输入 · 终端续聊'], {
  glyph: 'message-circle',
  state: '扩展',
  description:
    '在 BH 内展示当前会话历史、流式回复与输入框。工具活动折叠，权限或问答请求按需呈现。消息送达、模型回复和流程审批独立留痕。关闭面板只停止订阅，任务继续执行。后端复用 BH 已有消息能力并补充节点流适配。',
  sources: ['tools/bh-batch-runner/index.mjs'],
})
card('rongrong', 48, 784, 258, 114, '融融 · 个人助手', ['任务委派 / 进度提醒', '把编排请求交给流程助手'], {
  glyph: 'bot',
  state: '扩展',
  description: '全天候个人助手的长期定位。工作流编排由流程助手处理，个人助手收集目标、提醒决定、汇总结果。',
})

section(2, 356, 178, 268, 746, 'BH 控制面', 'blue')
card(
  'api',
  376,
  248,
  228,
  165,
  'Console API',
  ['模板 / 运行 / 节点', '作业 / 开题 / 文件', '运行快照 / 批次日志'],
  {
    glyph: 'server',
    state: '已有',
    description: '主线启用 SUPERAGENT_ENABLED=1 后可查询模板和 Mission。注册接口按模板 ID 实例化，不直接接收画布、文件或自定义执行计划。未识别的模板 ID 可能回退到默认模板。演练不提交注册。',
    sources: ['tools/bh-console-api/index.mjs'],
  },
)
card(
  'mutations',
  376,
  454,
  228,
  165,
  '变更与权限',
  ['同一份运行定义', '修改前预览影响', '按修订批准与留痕'],
  {
    glyph: 'file-check',
    state: '扩展',
    description:
      '两边改时都提交到同一个变更入口。正式服务要用版本条件更新和审批权限。运行内改动产生个人副本，受影响证据失效。',
  },
)
card('jobs', 376, 660, 228, 110, '定时与批次', ['入口扫描全部运行', '节点作业默认禁用'], {
  glyph: 'calendar-clock',
  state: '已有',
  description: '主线默认入口每天 21:00 运行，批次执行器未传 --mission，脚本遍历全部 Mission。已结束的运行会被跳过，入口仍启用。人工关口也注册禁用的占位作业。题号和执行号需另行核对。',
  sources: ['agentic-workflow/lib/bh.js', 'agentic-workflow/lib/runner.js', 'agentic-workflow/cli/mission-tick.mjs', 'tools/bh-batch-runner/index.mjs'],
})
card('wakeup', 376, 811, 228, 87, '到点唤醒补齐', ['runAt / runOnce 适配'], {
  glyph: 'alarm-clock',
  state: '扩展',
  description:
    '利用 BH 现有一次性定时能力，按 Mission 与时刻去重。每日 21:00 入口不保证能在 20:00 的窗口开工。',
  sources: ['.opencode/lib/bh-batch-scheduler-lib.js', 'agentic-workflow/cli/mission-tick.mjs'],
})

section(3, 660, 178, 690, 746, '编排与执行控制', 'teal')
card('tianshu', 684, 248, 306, 110, '流程助手 · 编排 Agent', ['按需规划 / 提议修改', '交接冲突时整理建议'], {
  glyph: 'sparkles',
  color: 'teal',
  state: '扩展',
  description:
    '由用户请求、模板修改或交接冲突触发。流程助手给出计划与诊断，由确定性运行时执行，人工审批需要真实人的决定。',
})
card('registry', 1014, 248, 312, 110, '模板与公共节点', ['公司固定 / 个人副本', '验证发布 → 下次生效'], {
  glyph: 'library',
  color: 'teal',
  state: '扩展',
  description:
      '主线按 ID 读取个人或团队 YAML，同 ID 个人优先。演练在本浏览器发布公共节点，引用模板下次发起采用新版，历史运行锁定旧版。公司级发布仍需审核与版本仓库。',
  sources: ['agentic-workflow/lib/templates.js', 'agentic-workflow/templates/missions/'],
})
card(
  'compile',
  684,
  392,
  642,
  83,
  '计划预览 → Mission 快照',
  ['校验依赖与循环上限 · 锁定节点版本、参数和输入输出约定'],
  {
    glyph: 'git-fork',
    color: 'teal',
    state: '扩展',
    description:
      '顺序与并行可转换为 nodes 和 depends。双节点验收与修复循环缺少真实执行协议，接入前应阻止提交。不可把循环画成依赖环，也不能一律降为提示词。',
  },
)
card(
  'scheduler',
  684,
  520,
  642,
  107,
  'BH Mission 调度器',
  ['已有 · 依赖并发、执行时段、人工关口与节点后审批', '扩展 · 环境复检、限次修复循环、阶段与多方确认'],
  {
    glyph: 'cpu',
    color: 'teal',
    description:
      '主线按依赖推进，并发上限默认 2。gate 按依赖待签，不走普通派工的时段与环境检查。已有执行后人工审批。loop 的条件判断只在模拟推进中执行，控制台回报未实现验收与修复循环。多人核对、独立复核和阶段确认均在演练中。',
    sources: ['agentic-workflow/lib/engine.js', 'agentic-workflow/lib/runner.js', 'agentic-workflow/lib/port.js'],
  },
)
card(
  'context',
  684,
  672,
  642,
  94,
  '执行上下文与派工绑定',
  ['需求 / 系统 ID / Pack / 本轮产物 / 尝试 / 工作分支'],
  {
    glyph: 'boxes',
    color: 'teal',
    state: '扩展',
    description:
      '目标是把每次尝试绑定到输入快照、作业、批次执行号和输出约定。主线目前按作业回读最新记录，重试前还需隔离旧回执并复核本次绑定。',
    sources: ['agentic-workflow/lib/port.js', 'agentic-workflow/lib/bh.js'],
  },
)
card(
  'handoff',
  684,
  809,
  642,
  89,
  '执行策略与恢复约束',
  ['约定证据检查、过期隔离和回退范围 · 由调度器统一执行'],
  {
    glyph: 'shield-check',
    color: 'teal',
    state: '扩展',
    description:
      '节点会话完成本地语义自检。BH 核对运行、节点、尝试、版本、输入、产物与 Git 归属。独立语义复核按模板显式开启，冲突与超限转人工。',
  },
)

section(4, 1382, 178, 270, 746, '资料与前置条件', 'amber')
card(
  'references',
  1402,
  248,
  230,
  137,
  '需求与资料',
  ['资料包 / 节点预设', '主需求 / 参考 / 约束', '按用途选择 · 版本锁定'],
  {
    glyph: 'files',
    color: 'amber',
    state: '扩展',
    description:
      '资料包支持文件和文件夹选择，主需求、参考与执行要求各有用途。节点可以选择预设说明，运行锁定内容摘要。当前演练正文保存在 IndexedDB，正式接入需使用 BH 授权文件接口解析。系统路径仍按系统 ID 解析。',
    sources: ['config/project_map.md', 'registry/packs.yaml'],
  },
)
card(
  'packs',
  1402,
  426,
  230,
  137,
  'Pack 题目契约',
  ['task-topic.md', 'topic-progress.md', '注册作业时关联题号'],
  {
    glyph: 'folder-open',
    color: 'amber',
    state: '已有',
    description:
      'workflow 作业没有题号时，在注册阶段按 Pack 自动开题。未派工、未使用的修复分支也可以已有题号。普通 prompt 与 script 不自动开题。',
    sources: ['.opencode/lib/bh-batch-jobs-lib.js', '.opencode/lib/bh-topic-contract-lib.js'],
  },
)
card(
  'environment',
  1402,
  604,
  230,
  137,
  '环境与 Git',
  ['工具链 / 环境检查', '仓库 / 分支 / 基线', '恢复后重新核对'],
  {
    glyph: 'git-branch',
    color: 'amber',
    state: '扩展',
    description:
      '代码节点显示仓库、工作分支和本次提交。正式环境检查与工作区隔离需要适配执行器。运行回退撤回有效证据，外部代码与数据需要对应补偿。',
  },
)
card('skills', 1402, 782, 230, 116, '技能与执行约束', ['公共节点 / Pack 技能', '边界 / 审核 / 产物规范'], {
  glyph: 'wrench',
  color: 'amber',
  description:
    '复用 BH 技能与任务包。节点 Pack 或提示词说明局部工作要求，流程助手修改模板使用受限结构化操作，经过预览和验证。',
  sources: ['skills/pack/', 'packs/', 'v4/bh-flow/SKILL.md'],
})

section(5, 1686, 178, 486, 471, '节点执行层 · 可并行', 'violet')
card('adapter', 1710, 248, 438, 87, '执行适配器', ['定位会话 / 打开 / 发送 / 核对回执'], {
  glyph: 'plug',
  color: 'violet',
  state: '扩展',
  description:
    '把不同宿主的会话通信映射到统一能力。每次派工记录真实会话、执行号与题号，支持终端和 BH 内聊天。',
  sources: ['agentic-workflow/lib/port.js', 'tools/bh-batch-runner/index.mjs'],
})
const agents = [
  ['ui', '前端', 'monitor'],
  ['api-node', '后端', 'braces'],
  ['test-node', '验收', 'shield-check'],
]
agents.forEach(([id, name, glyph], i) =>
  card(id, 1710 + i * 152, 382, 134, 110, name, ['独立会话', '本地自检'], {
    glyph,
    color: 'violet',
    description:
      '独立节点根据其 Pack 或提示词执行，并提交本轮结构化结果。语义自检发生在节点内部，可在工作流中另设独立复核。',
  }),
)
card('matt', 1710, 531, 438, 92, 'Matt 节点内部 · 一题一会话', ['详细设计 → 实现 → 单测 · 可设设计后确认'], {
  glyph: 'layers',
  color: 'violet',
  state: '扩展',
  description:
    '默认一个节点，展开显示三个阶段，使用同一个题目、会话和工作分支。阶段确认要用结构化回执和修订绑定。独立排期、换人或独立验收时再拆节点。',
  sources: ['packs/mattpocock/pack.yaml', 'packs/mattpocock/usage.md'],
})

section(6, 1686, 694, 486, 412, '状态、验收与交付', 'blue')
card('evidence', 1710, 764, 438, 92, '结果收口与审核', ['交接检查 → 按需独立复核 → 配置的人工确认'], {
  glyph: 'file-check',
  state: '扩展',
  description:
    '核对本轮交付后再推进。跨分支约定冲突由人裁定，流程助手整理差异。修复超限需要人工追加或终止，不能自动延长。',
  sources: ['agentic-workflow/lib/engine.js', 'agentic-workflow/lib/runner.js'],
})
card('state', 1710, 901, 204, 110, '运行记录', ['状态 / 尝试 / 事件', '检查点 / 恢复'], {
  glyph: 'database',
  description: '复用 Mission 运行上下文与事件基础。正式接入需要持久化阶段检查点、幂等与版本条件更新。',
  sources: ['agentic-workflow/lib/state.js'],
})
card('artifacts', 1944, 901, 204, 110, '产物与开题', ['文档 / 测试证据', '总览 / 索引 / Git'], {
  glyph: 'folder',
  description:
    '工作流总体交付建议放在 BH 外层配置的 bh-output/workflows/<requestId>/runs/<runId>。既有 Pack 产物保持 manifest.output 位置，工作流用索引关联。运行状态仍由 control/superagent 管理，业务代码留在业务仓。只有当前有效产物计入交付。',
  sources: ['registry/packs.yaml', '.opencode/lib/bh-topic-contract-lib.js'],
})
add(
  `<g class="acard" data-module="events" tabindex="0" role="button" aria-label="状态与消息"><rect class="card-frame" x="1710" y="1041" width="438" height="41" rx="9" fill="white" stroke="#1766b3" stroke-width="1.5"/>${text(1929, 1069, '状态 / 消息 / 待办推送', 'font-size="20" fill="#1766b3" text-anchor="middle"')}</g>`,
)
details.events = {
  title: '状态与消息',
  lines: [],
  description:
    '主线 Mission 详情只带最近 50 条事件。批次日志和执行器消息另有流式接口。按节点尝试补读工作流事件、问答与送达回执仍需扩展。',
  sources: ['tools/bh-console-api/index.mjs'],
  state: '扩展',
  color: 'blue',
}

section(7, 660, 958, 992, 148, '会话后端 · 通过能力适配', 'violet')
;[
  ['opencode', 'OpenCode · 当前接入', 'terminal'],
  ['codex', 'Codex · 预留适配', 'bot'],
  ['other', 'Claude / 其他 · 预留', 'plug'],
].forEach(([id, title, glyph], i) =>
  card(id, 684 + i * 324, 1018, 318, 62, title, [], {
    glyph,
    color: 'violet',
    description:
      '会话后端通过执行适配器提供能力。当前本机桥接读取 BH 托管的 OpenCode。Codex 与其他宿主需要分别实现定位、发送、打开和回执核对。',
    sources: ['tools/bh-batch-runner/index.mjs'],
  }),
)

// Orthogonal routes keep control, evidence and material flows separate.
wire('M306 346H343V330H376')
wire('M604 330H642V434H684')
wire('M990 300H1014')
wire('M1168 358V392')
wire('M837 358V372H965V392')
wire('M1005 475V520')
wire('M1005 627V672')
wire('M684 854H674V575H684')
wire('M1402 317H1366V719H1326', 'data', '资料装配', 1337, 667)
wire('M1402 494H1366', 'data')
wire('M1402 672H1366', 'data')
wire('M1402 840H1372V737H1326', 'data')
wire('M684 720H642V715H604', 'control', '派工', 644, 708)
wire('M604 685H650V548H684', 'control')
wire('M604 715H634V153H1668V291H1710', 'control', 'BH 节点作业 → 执行适配器', 1390, 146)
wire('M1929 335V358H1777V382')
wire('M1929 358V382')
wire('M1929 358H2081V382')
add('<path d="M1929 492V531" fill="none" stroke="#af94d1" stroke-width="1.7" stroke-dasharray="3 4"/>')
add(text(1945, 520, '展开示例', 'class="small"'))
wire('M1929 492V508H1668', 'event')
wire('M1777 492V508H1668V811H1710', 'event')
wire('M2081 492V508H2160V811H2148', 'event', '结果 / 本轮证据', 1905, 680)
wire('M1929 623V674H1668V811', 'event')
wire('M1710 789H1676V585H1326', 'event', '核验结论 → 继续 / 重试', 1408, 579)
wire('M1929 856V880H1812V901', 'event')
wire('M1929 880H2046V901', 'event')
wire('M1812 1011V1020H1929V1041', 'event')
wire('M2046 1011V1020H1929', 'event')
wire('M1710 1063H1668V1146H342V543H306', 'event', '进度与待办 → 工作台聚合展示', 627, 1138)
wire('M604 584H656V600H684', 'control')
wire('M684 316H650V948H810V958', 'model', '按需调用', 817, 946)
wire('M2148 312H2185V1120H1490V1106', 'model')
wire('M1710 811H1668V934H642V300H684', 'model', '仅冲突时 · 诊断与裁定建议', 880, 928)

add(`<rect x="28" y="1194" width="2144" height="117" rx="16" fill="#f8fafc" stroke="#b5bece" stroke-width="1.4"/>
${icon('folder-open', 52, 1220, '#385475', 33)}${text(100, 1244, 'BH 现有能力与设计接入', 'font-size="23" font-weight="700"')}
${text(52, 1281, 'agentic-workflow/  ·  bh-web/  ·  tools/  ·  registry/  ·  packs/  ·  skills/', 'font-size="18" fill="#576d89"')}
<path d="M828 1214V1290" stroke="#c4cbd7"/>
${text(852, 1228, '约定', 'font-size="17" font-weight="700"')}
${text(852, 1254, '节点自检内容 · BH 核对交接 · 独立复核按需开启', 'font-size="18"')}
${text(852, 1281, '公共节点发布、文件快照、多人确认和修复循环均为演练', 'font-size="18" fill="#68768a"')}`)
;[
  ['control', '控制 / 派工', 1540, 1231],
  ['data', '资料 / 产物', 1845, 1231],
  ['event', '结果 / 状态', 1540, 1274],
  ['model', '模型调用', 1845, 1274],
].forEach(([color, label, x, y]) => {
  wire(`M${x} ${y - 6}h62`, color)
  add(text(x + 78, y, label, 'font-size="18"'))
})
add('</svg>')

const css = readFileSync(new URL('architecture-view.css', import.meta.url), 'utf8')
const viewer = readFileSync(new URL('architecture-view.js', import.meta.url), 'utf8')
const payload = JSON.stringify({ svg, details }).replaceAll('<', '\\u003c')
const js = `/*!\n${readFileSync(new URL('lucide-LICENSE.txt', import.meta.url), 'utf8').replaceAll('*/', '* /')}\n*/\n/* Diagram built by v4/build-architecture.mjs. */\n;(()=>{const ARCHITECTURE_DATA=${payload};\n${viewer}\n})()\n`
const file = (name, content) => writeFileSync(new URL(name, base), content, 'utf8')
file('architecture.svg', svg)
file('v4/architecture.js', js)
file(
  'architecture.html',
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BH 工作流平台架构</title><style>${css}</style></head><body><main id="architecture-root"></main><script>${js.replace(/<\/script/gi, '\\x3c/script')}</script><script>Architecture.mount(document.getElementById('architecture-root'))</script></body></html>`,
)
console.log('Architecture generated · SVG + standalone HTML + Studio module')
