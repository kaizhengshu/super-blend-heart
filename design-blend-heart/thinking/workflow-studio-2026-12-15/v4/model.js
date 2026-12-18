;(() => {
  'use strict'
  const clone = structuredClone
  const id = () => 'n' + crypto.randomUUID().replaceAll('-', '').slice(0, 12)
  const table = {
    req: [
      '需求分析',
      'file-search',
      'blue',
      'chat',
      '确定目标用户、业务边界和异常路径，整理需要在评审会上确认的问题。',
      '需求清单',
      '范围、影响系统与用户验收标准都有明确出处。',
    ],
    plan: [
      '方案设计',
      'layers',
      'purple',
      'superpowers',
      '梳理接口、页面与数据变化，给出可逆的迁移方案。',
      '技术方案',
      '包含兼容策略、影响范围与回退路径。',
    ],
    sign: [
      '方案确认',
      'user-check',
      'orange',
      '人工',
      '核对范围、接口约定和实施风险。确认后仅在允许的时段启动开发。',
      '评审结论',
      '负责人确认方案和回退路径。',
    ],
    ui: [
      '前端开发',
      'monitor',
      'blue',
      'mattpocock',
      '根据评审结论实现页面交互及表单校验，处理加载、空数据和逐行错误状态。',
      '页面变更',
      '主要操作可用，错误定位到行，原入口保持可用。',
      '浏览器',
    ],
    api: [
      '后端开发',
      'braces',
      'indigo',
      'mattpocock',
      '根据评审结论实现接口和数据校验。兼容原有调用方式，补充异常处理和幂等测试。',
      '接口变更',
      '覆盖并发写入、库存不足与重复提交。旧接口契约保持兼容。',
      '开发工具链',
    ],
    tests: [
      '用例设计',
      'clipboard-list',
      'teal',
      'qa-e2e',
      '根据需求边界编写正常、并发、兼容与异常场景的回归用例。',
      '用例清单',
      '每项验收条件均可追溯到具体用例。',
    ],
    join: [
      '集成联调',
      'git-merge',
      'blue',
      '脚本',
      '收集各分支最新有效产物，核对接口契约并运行集成检查。',
      '联调报告',
      '输入完整，脚本退出码为零，接口契约一致。',
      '脚本运行器',
    ],
    qa: [
      '回归验收',
      'shield-check',
      'teal',
      'qa-e2e',
      '按用例清单验证最新变更。核对本轮请求、响应与测试记录，失败项必须附复现步骤。',
      '验收报告',
      '本轮报告存在，全部必要用例通过，无未解决的阻塞项。',
      '测试环境',
    ],
    fix: [
      '定向修复',
      'wrench',
      'orange',
      'mattpocock',
      '只处理本轮验收报告的失败项，补充针对性的回归测试并提交新版本。',
      '修复记录',
      '逐条对应失败用例，附本轮测试记录。',
      '开发工具链',
    ],
    ship: [
      '交付归档',
      'package',
      'indigo',
      'chat',
      '汇总变更范围、有效报告、部署与回退说明，列明遗留风险。',
      '交付清单',
      '所有结论引用当前有效证据，附回退说明。',
    ],
  }
  const base = (key, window = '') => {
    const [name, ic, color, pack, prompt, out, rule, env = '工作区'] = table[key]
    return {
      id: key,
      name,
      ic,
      color,
      pack,
      prompt,
      out,
      rule,
      env: pack === '人工' ? '' : env,
      kind: pack === '人工' ? 'human' : pack === '脚本' ? 'script' : 'agent',
      manual: pack === '人工',
      window,
      matt: ['ui', 'api'].includes(key) ? 'track' : '',
      peerReview: false,
      agreement: '',
      repo: { ui: 'web', api: 'service', fix: 'service' }[key] || '',
      ref: key,
      version: key === 'qa' ? '1.4' : '1.0',
    }
  }
  const single = (key, w) => ({ id: 's-' + key, type: 'single', nodes: [base(key, w)] })
  const parallel = (w = '') => ({
    id: 'build',
    type: 'parallel',
    nodes: ['ui', 'api', 'tests'].map((key) => base(key, w)),
  })
  const loop = (w = '') => ({ id: 'verify', type: 'loop', nodes: [base('qa', w), base('fix', w)], limit: 3 })
  const night = '20:00-08:00'
  const template = (id, name, desc, steps) => ({ id, name, desc, builtin: true, version: '1.0', steps })
  const builtin = [
    template('day', '标准研发流程', '白天分析与评审，夜间并行开发，验收通过后归档。', [
      single('req'),
      single('plan'),
      single('sign'),
      parallel(night),
      single('join', night),
      loop(night),
      single('ship'),
    ]),
    template(
      'simple',
      '通用研发五段式',
      '从调研、设计、实现到验证和交付，适合范围明确的日常任务。',
      ['req', 'plan', 'api', 'qa', 'ship'].map((x) => single(x)),
    ),
    template('fast', '并行开发', '已有评审方案，前端、后端与用例设计同步推进。', [
      parallel(),
      single('join'),
      single('ship'),
    ]),
    template('loop', '循环验收', '针对已有变更回归验证，未通过时修复，三轮后由人决定。', [
      loop(),
      single('ship'),
    ]),
  ]
  // The day/night example demonstrates hands-off coding after the daytime gate.
  for (const n of Engine.nodes(builtin[0]))
    if (n.window === night && n.kind === 'agent') n.autonomous = true
  builtin[1].steps[1].nodes[0].manual = true
  function draft(text) {
    const stages = []
    if (/需求|分析|调研/.test(text)) stages.push(single('req'))
    if (/方案|设计|评审/.test(text)) stages.push(single('plan'))
    if (/批准|确认|评审|审批|人工/.test(text)) stages.push(single('sign'))
    const w = /晚上|夜|下班/.test(text) ? night : ''
    if (/并行|同步开发|前后端/.test(text)) stages.push(parallel(w), single('join', w))
    else if (/开发|实现|修改|接口/.test(text)) stages.push(single('api', w))
    if (/循环|修复|重试|直到/.test(text)) {
      const l = loop(w),
        num = text.match(/([1-9])\s*(轮|次)/)
      if (num) l.limit = Number(num[1])
      stages.push(l)
    } else if (/验收|验证|回归|测试/.test(text)) stages.push(single('qa', w))
    if (!stages.length) stages.push(single('req'), single('plan'), single('api', w), single('qa', w))
    stages.push(single('ship'))
    return { id: id(), name: '我的研发流程', builtin: false, version: '1.0', desc: text, steps: stages }
  }
  const personal = (t) => ({
    ...clone(t),
    id: id(),
    name: t.name + ' · 个人副本',
    builtin: false,
    version: '1.0',
    source: t.id,
  })
  const key = 'bh-flow-studio-v4.2'
  function seed() {
    const r = Engine.create(builtin[0], {
      id: '1048',
      goal: '商品库存批量调整',
      now: 550,
      context: '运营可一次调整多条商品库存。保留单条入口，库存不足逐行提示，重复提交不能重复扣减。',
      systems: '商品中心、库存服务',
    })
    const act = (op, node, value) => Engine.act(r, op, node, value)
    act('clock', '', 620)
    act('finish', 'req')
    act('clock', '', 925)
    act('finish', 'plan')
    act('clock', '', 1030)
    act('approve', 'sign', '沿用现有接口规范，按行返回结果。')
    act('clock', '', 1200)
    act('clock', '', 1218)
    const q = Engine.create(builtin[0], { id: '1047', goal: '订单导出增加门店筛选', now: 940 })
    Engine.act(q, 'finish', 'req')
    Engine.act(q, 'finish', 'plan')
    const a = Engine.create(builtin[3], { id: '1046', goal: '客户列表分页回归', now: 665 })
    Engine.act(a, 'red', 'qa', '边界页仍显示下一页')
    Engine.act(a, 'finish', 'fix')
    Engine.act(a, 'finish', 'qa')
    Engine.act(a, 'finish', 'ship')
    return { runs: [r, q, a], selected: r.id, seq: 1048, mine: [], published: {}, releases: [] }
  }
  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(key))
      if (data?.runs?.length) {
        return data
      }
      // Old runs are preserved under the old key. Never synthesize missing proofs.
      const old = !data && JSON.parse(localStorage.getItem('bh-flow-studio-v4.1'))
      if (old?.mine?.length || old?.releases?.length) {
        const db = seed()
        return { ...db, mine: old.mine || [], published: old.published || {}, releases: old.releases || [] }
      }
    } catch {}
    return seed()
  }
  const db = load()
  let stale = false
  const serialize = () => JSON.stringify({ ...db, selected: db.runs[0].id })
  try {
    const current = sessionStorage.getItem(key)
    if (db.runs.some((r) => r.id === current)) db.selected = current
  } catch {}
  if (globalThis.addEventListener)
    globalThis.addEventListener('storage', (e) => {
      if (e.key !== key || e.newValue === serialize()) return
      stale = true
      globalThis.Run?.stop()
      globalThis.Studio?.modal(
        '另一页更新了演练',
        '为避免覆盖较新的派工或审批记录，本页已停止保存。刷新可载入最新状态。',
        Studio.btn('reloadLatest', '刷新并载入', '', 'btn primary'),
      )
    })
  function assertCurrent() {
    if (stale) throw Error('另一页更新了演练，请刷新后再操作')
  }
  function save() {
    assertCurrent()
    try {
      localStorage.setItem(key, serialize())
      sessionStorage.setItem(key, db.selected)
      globalThis.Notifications?.sync()
    } catch {
      document.documentElement.classList.add('volatile')
      globalThis.Studio?.toast('无法写入浏览器存储，当前修改只保留到本页关闭')
    }
  }
  function catalog() {
    return Object.keys(table).map((k) => ({ ...base(k), ...db.published[k] }))
  }
  function resolve(t) {
    const next = clone(t)
    for (const n of Engine.nodes(next)) {
      if (n.ref && db.published[n.ref]) Object.assign(n, db.published[n.ref])
    }
    return next
  }
  function saveMine(t) {
    if (t.builtin) throw Error('请先创建个人副本')
    const i = db.mine.findIndex((x) => x.id === t.id),
      item = clone(t)
    if (i < 0) db.mine.unshift(item)
    else {
      item.version = (Number(db.mine[i].version) + 0.1).toFixed(1)
      db.mine[i] = item
    }
    save()
    return item
  }
  const templates = () => [...builtin, ...db.mine].map(resolve)
  const selected = () => db.runs.find((x) => x.id === db.selected)
  const all = (r) => Engine.nodes(r.template)
  const settled = (n) => ['done', 'skipped'].includes(n.status)
  const active = (r) =>
    (r.status==='done' && all(r).findLast(n=>n.status==='done')) ||
    (r.hold && all(r).find((n) => n.id === r.hold.items[0].id)) ||
    all(r).find((n) => n.status === r.status) ||
    all(r).find((n) => !settled(n) && n.status !== 'pending') ||
    all(r).at(-1)
  const group = (r, n) => r.template.steps.find((s) => s.nodes.includes(n))
  // An unread message and a decision still required by a run have separate lifetimes.
  function attention(r) {
    const nodes = all(r)
    const change = r.changeRequests?.find((x) => x.status === 'pending')
    if (change) return { kind: 'change', node: nodes.find((n) => n.id === change.source) || active(r), change }
    if (['done', 'stopped'].includes(r.status)) return null
    if (r.hold) return { kind: 'hold', node: active(r) }
    for (const n of nodes) {
      if (settled(n)) continue
      const question = (n.questions || (n.question ? [n.question] : [])).find((q) => q.id && q.status === 'open')
      if (question) return { kind: 'question', node: n, question }
    }
    // Match the engine's parallel-step priority even when dispatch is paused.
    for (const kind of ['review', 'failed', 'blocked']) {
      const node = nodes.find((n) => n.status === kind)
      if (node) return { kind, node }
    }
    return null
  }
  const needsAttention = (r) => Boolean(attention(r))
  globalThis.Flow = Object.freeze({
    db,
    assertCurrent,
    save,
    saveMine,
    selected,
    templates,
    catalog,
    resolve,
    draft,
    personal,
    id,
    all,
    settled,
    active,
    group,
    attention,
    needsAttention,
    key,
  })
})()
