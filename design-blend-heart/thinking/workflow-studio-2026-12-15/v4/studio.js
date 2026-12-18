;(() => {
  'use strict'
  const { db, save, selected, all, settled, active, id, templates } = Flow
  const $ = (id) => document.getElementById(id)
  const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (k) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[k],
    )
  const icon = (name, size = 16) =>
    `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphs[name] || glyphs.box}</svg>`
  const btn = (action, label, ic = '', cls = 'btn', title = '') =>
    `<button type="button" class="${cls}" data-act="${esc(action)}" ${title ? 'aria-label="' + esc(title) + '" title="' + esc(title) + '"' : ''}>${ic ? icon(ic, cls === 'btn small' ? 14 : 16) : ''}${label}</button>`
  const tool = (action, ic, title) => btn(action, '', ic, 'iconbtn', title)
  const statuses = {
    pending: '待执行',
    waiting: '等时间窗',
    blocked: '环境阻塞',
    running: '运行中',
    review: '待确认',
    failed: '执行失败',
    done: '已完成',
    skipped: '已跳过',
    paused: '已暂停',
    stopped: '已终止',
  }
  const flag = (s) => `<span class="state ${s}"><i></i>${statuses[s]}</span>`
  const time = (x) =>
    [Math.floor((x % 1440) / 60), x % 60].map((v) => String(v).padStart(2, '0')).join(':')
  const date = (x) =>
    (x < 1440 ? '今天 ' : x < 2880 ? '明天 ' : '第 ' + (Math.floor(x / 1440) + 1) + ' 天 ') +
    time(x)
  const logo = `<svg class="logo" viewBox="0 0 38 38" width="34" height="34" aria-hidden="true"><defs><linearGradient id="bh" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#26bcdc"/><stop offset=".55" stop-color="#5963ef"/><stop offset="1" stop-color="#7846eb"/></linearGradient></defs><path fill="url(#bh)" d="M19 34C12 28 1 20 1 12A10 10 0 0 1 19 6a10 10 0 0 1 18 6c0 8-11 16-18 22Z"/><path fill="none" stroke="white" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" d="M7 16h6l3-6 5 12 3-6h7"/></svg>`
  const actions = {},
    register = (items) => Object.assign(actions, items)
  let toastId,
    page = 'run',
    planState,
    filter = 'all',
    searchText = '',
    starting = false,
    leaving = false
  const restoreToast = () => {
    if ($('modal').contains($('toast'))) document.body.append($('toast'))
  }
  const close = () => {
    restoreToast()
    const dlg = $('modal')
    dlg.close()
    dlg.replaceChildren()
  }
  function modal(title, body, footer = '', wide = false) {
    const dlg = $('modal')
    restoreToast()
    Run.stop()
    dlg.className = wide ? 'wide' : ''
    dlg.innerHTML = `<div class="modal-title between"><h2 id="modal-title">${esc(title)}</h2>${tool('close', 'x', '关闭')}</div><div class="modal-body">${body}<div class="form-error" role="alert"></div></div>${footer ? '<div class="modal-foot">' + footer + '</div>' : ''}`
    if (!dlg.open) dlg.showModal()
    dlg.querySelector('.modal-body').scrollTop = 0
    return dlg
  }
  function toast(text) {
    const t = $('toast')
    if ($('modal').open) $('modal').append(t)
    else document.body.append(t)
    t.textContent = text
    t.classList.add('visible')
    clearTimeout(toastId)
    toastId = setTimeout(() => t.classList.remove('visible'), 3100)
  }
  function fail(e) {
    const inline = $('modal').querySelector('.form-error')
    if (inline) {
      inline.textContent = e.message
      inline.scrollIntoView({ block: 'nearest' })
    } else toast(e.message)
  }
  function jump(action) {
    const [name, ...args] = action.split(':')
    try {
      if (!actions[name]) throw Error('该操作当前不可用')
      actions[name](...args)
    } catch (e) {
      fail(e)
    }
  }
  document.addEventListener('click', (ev) => {
    const item = ev.target.closest('[data-act],[data-close]')
    if (item && !item.disabled) {
      if (item.closest('#rail')) document.body.classList.remove('menu')
      if (item.dataset.act === 'close' && $('modal').querySelector('#planApply, #replace-template'))
        return renderPlan()
      jump(item.dataset.act || 'close')
    }
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.body.classList.remove('menu')
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !$('modal').open) {
      e.preventDefault()
      find()
    }
  })
  const pending = () => db.runs.filter((r) => Flow.needsAttention(r))
  const nav = (k, text, ic, action = 'page:' + k, tail = '') =>
    btn(action, text + tail, ic, 'nav' + (k === page ? ' current' : ''))
  const pages = {
    live: 'BH 工作台',
    run: '运行详情',
    runs: '运行记录',
    templates: '模板库',
    edit: '设计工作流',
    lab: '公共节点',
    outputs: '产物中心',
    topics: '研发任务',
    batch: '定时任务',
  }
  function shell() {
    const r = selected()
    $('rail').innerHTML = `<div class="brand row">${logo}<b>Blend Heart</b></div>
      <div class="rail-inner">
      ${btn('newRun', '从模板发起', 'plus', 'btn primary start-flow')}
      ${nav('runs', '运行记录', 'workflow', 'page:runs', pending().length ? '<span class="count" title="待处理">' + pending().length + '</span>' : '')}
      <div class="row template-nav">${nav('templates', '模板库', 'layout-grid')}${tool('newTemplate', 'plus', '新建个人模板')}</div>
      ${nav('copilot', '流程助手', 'sparkles', 'assistant')}
      ${nav('outputs', '产物中心', 'folder-open')}
      <p class="group-label">流程管理</p>
      ${nav('topics', '研发任务', 'folder')}
      ${nav('batch', '定时任务', 'calendar-clock')}
      ${nav('lab', '公共节点', 'blocks')}
      <p class="group-label">最近运行</p>
      ${db.runs
        .slice(0, 3)
        .map(
          (x) =>
            `<button title="#${esc(x.id)} · ${esc(x.goal)}" class="recent ${page === 'run' && r === x ? 'chosen' : ''}" data-act="run:${esc(x.id)}"><span class="state ${x.status}"><i></i></span><span class="cut">${esc(x.goal)}</span>${db.runs.filter((a) => a.goal === x.goal).length > 1 ? '<small>#' + esc(x.id) + '</small>' : ''}</button>`,
        )
        .join('')}
      </div>
      <div class="rail-bottom">
        ${nav('live', 'BH 工作台', 'panels-top-left')}
        <div class="rail-shortcuts row">
          ${btn('personal', '融融助手', 'bot', 'rail-tool', '融融 · 个人助手')}
          ${btn('local', '本机会话', 'terminal', 'rail-tool', '本机会话 · 真实操作')}
          ${btn('arch', '架构图', 'network', 'rail-tool', '架构与接入')}
        </div>
      </div>`
    $('top').innerHTML =
      `<div class="row crumb">${tool('menu', 'menu', '打开导航')}<span class="realm">工作空间</span>${icon('chevron-right', 14)}${btn(page === 'live' ? 'page:live' : 'page:runs', page === 'live' ? '本机' : '工作流', '', 'bare')}${icon('chevron-right', 14)}<b>${pages[page]}</b><span class="source-mode ${page === 'live' ? 'live' : ''}">${page === 'live' ? 'BH 记录' : '本地演练'}</span></div>
      <div class="row top-actions">${btn('search', (page === 'live' ? '查找当前列表 ' : '查找演练 ') + '<kbd>Ctrl K</kbd>', 'search', 'search-btn')}
      ${btn('guide', '演练场景', 'play', 'mode')}
      ${page === 'live' ? '<a class="iconbtn" href="http://127.0.0.1:8787/notifications" target="_blank" rel="noopener" aria-label="BH 消息中心">' + icon('bell') + '</a>' : tool('inbox', 'inbox', '演练待处理事项')}</div>`
    document.body.dataset.source = page === 'live' ? 'bh' : 'demo'
    if (page === 'live') document.getElementById('nt-stack')?.replaceChildren()
    else globalThis.Notifications?.sync()
    document.title = (page === 'run' ? r.goal : pages[page]) + ' · 融核工作流'
  }
  function leave(fn) {
    if (page === 'edit' && Designer.dirty() && !leaving) {
      const dlg = modal(
        '离开设计器？',
        '未保存的更改将丢失。',
        btn('close', '继续编辑') + '<button id="discard" class="btn danger">放弃并离开</button>',
      )
      dlg.querySelector('#discard').onclick = () => {
        leaving = true
        try {
          fn()
        } finally {
          leaving = false
        }
      }
    } else fn()
  }
  function show(k, render) {
    Run.stop()
    close()
    document.body.classList.remove('menu')
    page = k
    if (location.protocol === 'http:' && k !== 'edit') {
      const url = new URL(location.href)
      url.hash = k
      history.replaceState(null, '', url)
    }
    shell()
    const el = $('main')
    el.replaceChildren()
    render(el)
    window.scrollTo(0, 0)
  }
  function openDelivery(id) {
    const run = db.runs.find((x) => String(x.id) === String(id))
    if (!run) {
      jump('page:runs')
      return toast('未找到这次演练，请从列表选择')
    }
    openRun(run.id)
    jump('view:out')
  }
  function openRun(key, nodeId) {
    leave(() => {
      if (!db.runs.some((r) => r.id === key)) {
        jump('page:runs')
        return toast('没有这次运行，请重新选择')
      }
      db.selected = key
      save()
      show('run', (el) => Run.open(el, nodeId))
    })
  }
  function changeWindow(r, n, window, reason) {
    if (!db.runs.includes(r) || !all(r).includes(n)) throw Error('当前运行已更换，请重新核对')
    if (n.kind === 'human' || ['stopped', 'done'].includes(r.status))
      throw Error('不能从定时任务调整此节点')
    if (n.window === window) throw Error('时段没有变化')
    Flow.assertCurrent()
    Engine.act(r, 'edit', n.id, { window })
    r.customized = true
    r.events.push({ time: r.now, nodeId: n.id, text: '定时任务 · ' + reason })
    save()
    shell()
  }
  function design(template) {
    if (template.builtin) template = Flow.personal(template)
    show('edit', (el) =>
      Designer.open(el, structuredClone(template), {
        save: (t) => {
          Flow.saveMine(t)
          show('templates', (el) => Library.render(el, t.id))
          toast('已保存到我的模板')
        },
        run: (t) => {
          const saved = Flow.saveMine(t)
          show('templates', (el) => Library.render(el, saved.id))
          plan(saved)
        },
        cancel: () => show('templates', Library.render),
      }),
    )
  }
  const progress = (r) =>
    `<span class="micro">${all(r)
      .map((n) => '<i class="' + n.status + '"></i>')
      .join('')}</span><small>${all(r).filter(settled).length} / ${all(r).length}</small>`
  function recordTarget(r) {
    const a = Flow.attention(r)
    const label = !a
      ? r.status === 'done'
        ? '已交付'
        : r.status === 'stopped'
          ? '已终止'
          : r.status === 'waiting'
            ? date(Engine.due(r)) + ' 可启动'
            : active(r).name
      : { change: '审查变更', hold: '核对交接', question: '回答问题' }[a.kind] || a.node.name
    return { label, id: a?.node?.id }
  }
  const runRow = (r, { label, id } = recordTarget(r)) =>
    `<button class="runrow" data-act="run:${esc(r.id)}${id ? ':' + esc(id) : ''}"><span class="row"><span class="badge-ic ${r.template.builtin ? 'blue' : 'purple'}">${icon('workflow', 18)}</span><span class="grow"><b class="cut">${esc(r.goal)}</b><small class="cut">#${r.id}　${esc(r.template.name)}</small></span></span><span class="row">${progress(r)}</span>${flag(r.status)}<span class="cut">${esc(label)}</span>${icon('chevron-right', 15)}</button>`
  function runs(el) {
    el.innerHTML = `<section class="page"><div class="between wrap"><h1>运行记录</h1>${btn('newRun', '从模板发起', 'plus', 'btn primary mobile-start')}</div>
      <div class="list-tools between wrap"><div class="row filters">${[
        ['all', '全部'],
        ['todo', '待我处理'],
        ['doing', '进行中'],
        ['done', '已结束'],
      ]
        .map(([k, t]) => btn('filter:' + k, t, '', 'tabbtn ' + (k === filter ? 'selected' : '')))
        .join('')}</div>
      <label class="inline-search row">${icon('search')}<input type="search" id="query" aria-label="搜索运行记录" placeholder="搜索需求、模板或编号" value="${esc(searchText)}"></label></div>
      <div class="card clip"><div class="runrow captions"><span>需求 / 模板</span><span>流程进度</span><span>状态</span><span>当前进展</span></div><div id="matches"></div></div></section>`
    const fill = () => {
      const list = db.runs.filter(
        (r) =>
          ({
            all: true,
            todo: pending().includes(r),
            doing: ['running', 'paused', 'waiting'].includes(r.status),
            done: ['done', 'stopped'].includes(r.status),
          })[filter] &&
          [r.goal, r.id, r.template.name].some((s) =>
            s.toLowerCase().includes(searchText.toLowerCase()),
          ),
      )
      $('matches').innerHTML =
        list
          .map(
            (r) =>
              `<div class="record-line">${runRow(r)}${btn('delivery:' + r.id, '流程产物', 'folder-open', 'linkbtn')}</div>`,
          )
          .join('') || '<p class="empty">这里暂无符合条件的运行</p>'
    }
    fill()
    $('query').oninput = (e) => {
      searchText = e.target.value
      fill()
    }
  }
  function find() {
    if (page === 'live') {
      const input = document.querySelector('[data-lb-search]')
      if (input) {
        input.focus()
        input.select()
      } else toast('先选择一个可读取的记录列表')
      return
    }
    modal(
      '快速查找',
      `<label class="inline-search row">${icon('search')}<input id="finder" aria-label="搜索运行记录和模板" type="search" placeholder="输入需求、编号或模板名"></label><div id="hits"></div>`,
    )
    const input = $('finder')
    input.oninput = () => {
      const q = input.value.toLowerCase()
      $('hits').innerHTML =
        [
          ...db.runs.map((r) => ['run:' + r.id, r.goal, '#' + r.id]),
          ...templates().map((t) => ['plan:' + t.id, t.name, '模板']),
        ]
          .filter(([, name, detail]) => (name + detail).toLowerCase().includes(q))
          .slice(0, 12)
          .map(([k, t, d]) =>
            btn(
              k,
              `<span class="grow cut">${esc(t)}</span><small>${d}</small>`,
              'workflow',
              'pick',
            ),
          )
          .join('') || '<p class="empty">没有匹配项</p>'
    }
    input.oninput()
    input.focus()
    input.onkeydown = (e) => {
      if (!e.isComposing && e.key === 'Enter') $('hits').querySelector('button')?.click()
    }
  }
  function plan(t, params = {}) {
    if (page === 'edit' && !leaving && Designer.dirty()) return leave(() => plan(t, params))
    planState = { t: Flow.resolve(t), params }
    renderPlan()
  }
  function renderPlan() {
    const { t, params: p } = planState,
      nodes = Engine.nodes(t)
    const choose = templates()
      .map(
        (o) =>
          `<option value="${o.id}" ${t.id === o.id ? 'selected' : ''}>${esc(o.name)} · ${o.builtin ? '公司内置' : '个人'}</option>`,
      )
      .join('')
    modal(
      '从模板发起 · 本地演练',
      `<div class="plan-layout"><div class="form-stack">
      <label class="field">使用模板<select id="planTpl">${t.isCopy ? '<option value="" selected>本次个人副本</option>' : ''}${choose}</select></label>
      <label class="field">需求<textarea rows="3" maxlength="800" id="goal" placeholder="要完成什么？也可以直接导入需求文件">${esc(p.goal)}</textarea></label>
      <div class="between">${btn('sample', '填入示例', 'sparkles', 'linkbtn')}<small>仅保存在当前浏览器</small></div>
      <label class="field">执行要求（可选）<textarea rows="2" id="instructions" maxlength="2000" placeholder="仅限本次，例如保留旧接口、不引入新依赖">${esc(p.instructions)}</textarea></label>
      ${globalThis.Materials ? Materials.planFields(p) : ''}
      <div class="plan-pair"><label class="field">系统 ID<input id="systems" maxlength="120" placeholder="可选，逗号分隔" value="${esc(p.systems)}"></label>
      <label class="field">启动时间 · 北京<input type="time" id="at" value="${esc(p.at) || '09:30'}"></label></div>
      <details class="fold" ${p.env ? 'open' : ''}><summary>模拟环境异常</summary><label class="field">模拟无法使用的环境<select id="env"><option value="">全部可用</option>${[
        ...new Set(nodes.map((n) => n.env)),
      ]
        .filter(Boolean)
        .map((v) => `<option ${p.env === v ? 'selected' : ''}>${esc(v)}</option>`)
        .join('')}</select></label><small>节点实际启动时再复检。</small></details>
      </div><div><div class="between"><h3>步骤预览</h3><small>${nodes.length} 个节点 · ${nodes.reduce((total, n) => total + Number(Boolean(n.manual || n.kind === 'human')) + Number(n.matt === 'gate'), 0)} 处确认</small></div>
      <div class="note">${t.builtin ? '公司模板已锁定。调整节点会生成个人副本。' : t.isCopy ? '启动后会把副本加入我的模板。' : '本次修改将另存，不覆盖原模板。'}</div>
      ${t.steps.map((s) => `<div class="preview-step">${s.type === 'single' ? '' : `<small>${s.type === 'loop' ? '循环验收 · 上限 ' + s.limit + ' 轮' : '并行 · 等待所有分支'}</small>`}${s.nodes.map((n) => `<button class="pick" data-act="planEdit:${n.id}" title="调整节点"><span class="badge-ic ${n.color || 'blue'}">${icon(n.ic || 'bot')}</span><span class="grow"><b class="cut">${esc(n.name)}</b><small class="cut">${esc(n.window || '全天')} · ${n.ref ? 'v' + esc(n.version) : '独立维护'}${n.matt === 'gate' ? ' · 设计确认' : ''}${n.autonomous ? ' · 自主执行' : ''}${n.peerReview ? ' · AI 复核' : ''}${n.manual ? ' · 确认' : ''}</small></span>${icon('pencil', 14)}</button>`).join('')}</div>`).join('')}</div></div>`,
      btn('close', '取消') + btn('start', '启动演练', 'play', 'btn primary'),
      true,
    )
    $('planTpl').onchange = (e) => {
      capturePlan()
      const next = templates().find((item) => item.id === e.target.value)
      if (!next) return renderPlan()
      if (!t.isCopy) return plan(next, p)
      const dialog = modal(
        '切换模板？',
        '当前副本尚未保存。切换后会丢弃节点调整，保留需求、执行要求和资料。',
        btn('backPlan', '保留副本') +
          '<button id="replace-template" class="btn primary">切换模板</button>',
      )
      dialog.querySelector('#replace-template').onclick = () => plan(next, p)
    }
  }
  function capturePlan() {
    for (const key of ['goal', 'instructions', 'systems', 'at', 'env'])
      planState.params[key] = $(key).value.trim()
  }
  async function startPlan() {
    capturePlan()
    const { params: p, t } = planState
    const inputRefs = p.inputRefs || []
    const typedGoal = p.goal
    if (!p.goal && inputRefs.some((x) => x.role === 'requirement'))
      p.goal = '按《' + inputRefs.find((x) => x.role === 'requirement').name + '》执行'
    if (!p.goal) {
      $('goal').focus()
      throw Error('请先填写研发需求')
    }
    if (!p.at) throw Error('请指定启动时间')
    Flow.assertCurrent()
    const frozen = JSON.stringify(planState)
    try {
      await Materials.validate([
        ...inputRefs,
        ...Engine.nodes(t).flatMap((n) => [
          ...(n.materials || []),
          ...(n.instructionRef ? [n.instructionRef] : []),
        ]),
      ])
    } catch (e) {
      return fail(e)
    }
    if (!$('goal') || !$('modal').open || t !== planState.t) return
    // File reads are asynchronous. Do not lose later input, even on a slow disk.
    const frozenGoal = p.goal
    capturePlan()
    if (p.goal === typedGoal) p.goal = frozenGoal
    if (JSON.stringify(planState) !== frozen) return fail(Error('计划已变化，请重新核对'))

    Flow.assertCurrent()
    const [h, m] = p.at.split(':').map(Number)
    const { isCopy, ...template } = t
    const r = Engine.create(Flow.resolve(template), {
      id: String(db.seq + 1),
      goal: p.goal.split('\n')[0].slice(0, 68),
      context: p.goal,
      instructions: p.instructions,
      systems: p.systems,
      inputRefs,
      now: h * 60 + m,
      unavailable: p.env ? [p.env] : [],
    })
    if (isCopy) Flow.saveMine(template)
    db.seq++
    r.requestId =
      p.originalGoal === p.goal &&
      (p.originalInstructions || '') === p.instructions &&
      p.originalSystems === (p.systems || '') &&
      (!p.originalInputRefs || p.originalInputRefs === JSON.stringify(inputRefs))
        ? p.requestId
        : r.id
    db.runs.unshift(r)
    leaving = true
    try {
      openRun(r.id)
    } finally {
      leaving = false
    }
  }
  function planEdit(nodeId) {
    capturePlan()
    const n = Engine.nodes(planState.t).find((n) => n.id === nodeId)
    const dlg = modal(
      '调整节点',
      Designer.fields(
        n,
        false,
        planState.t.steps.some((s) => s.type === 'parallel' && s.nodes.includes(n)),
      ),
      btn('backPlan', '返回') + '<button id="planApply" class="btn primary">应用到副本</button>',
    )
    $('planApply').onclick = () => {
      try {
        const changes = Designer.read(dlg, n)
        if (JSON.stringify(changes) !== JSON.stringify(n)) {
          Object.assign(n, changes)
          if (!planState.t.isCopy) planState.t = { ...Flow.personal(planState.t), isCopy: true }
        }
        renderPlan()
      } catch (e) {
        fail(e)
      }
    }
  }
  function guide() {
    const scenes = [
      ['example:full', '并行开发与循环验收', '自动演示三路并行、修复、复验和交付', 'workflow'],
      ['example:day', '白天评审，夜间执行', '你来审批方案，再快进到 20:00', 'moon'],
      ['example:fast', '并行开发', '让一路失败，只重试这一支', 'git-fork'],
      ['example:loop', '循环验收', '验收不通过时修复，达到上限再由人决定', 'repeat-2'],
      ['packDemo', 'Matt 分阶段开发', '同一会话完成设计、实现与单测', 'layers'],
      ['conflictDemo', '并行结果冲突', '对比单位差异，只重做不一致的分支', 'git-merge'],
      ['peerDemo', '另一位 AI 复核', '先复核本轮证据，再由你确认', 'shield-check'],
      ['deviation', '需求变化与回退', '在当前运行中审查影响、回退或调整需求', 'file-check'],
      ['recovery', '异常与会话恢复', '独立体验断流、卡住和会话损坏', 'life-buoy'],
    ]
    modal(
      '选择演练场景',
      `<div class="scene-grid">${scenes.map(([key, name, desc, glyph]) => btn(key, `<span class="grow"><b>${name}</b><small>${desc}</small></span>`, glyph, 'pick')).join('')}</div>`,
      btn('reset', '重置演练数据', 'rotate-ccw', 'linkbtn') + btn('close', '关闭'),
      true,
    )
  }
  async function capabilities() {
    if (location.origin !== 'http://127.0.0.1:18877') return null
    try {
      return await (await fetch('/api/capabilities', { signal: AbortSignal.timeout(7500) })).json()
    } catch {
      return null
    }
  }
  register({
    close,
    reloadLatest: () => location.reload(),
    menu: () => document.body.classList.toggle('menu'),
    search: find,
    guide,
    backPlan: renderPlan,
    planEdit,
    local: () => Sessions.local(),
    arch: () => Quality.arch(),
    newRun: () => plan(templates()[0]),
    run: openRun,
    delivery: openDelivery,
    records: (kind) => leave(() => show('live', (el) => LiveBH.render(el, kind))),
    page: (k) =>
      leave(() => {
        filter = 'all'
        searchText = ''
        show(
          k,
          {
            live: LiveBH.render,
            templates: Library.render,
            lab: Quality.render,
            batch: Batch.render,
            topics: Topics.render,
            outputs: OutputCenter.render,
            runs,
          }[k],
        )
      }),
    filter: (k) => {
      filter = k
      runs($('main'))
    },
    inbox: () =>
      leave(() => {
        filter = 'todo'
        searchText = ''
        show('runs', runs)
      }),
    newTemplate: () => jump('create'),
    create: () =>
      leave(() => {
        close()
        Library.create()
      }),
    plan: (k) => plan(templates().find((t) => t.id === k)),
    sample: () => {
      $('goal').value = '商品库存批量调整\n保留单条入口，库存不足逐行提示，重复请求不会重复扣减。'
      $('systems').value = 'product, inventory'
    },
    planMaterials: () => {
      capturePlan()
      Materials.picker(planState.params, renderPlan)
    },
    start: () => {
      if (starting) return
      starting = true
      const button = $('modal').querySelector('[data-act=start]')
      if (button) button.disabled = true
      startPlan()
        .catch(fail)
        .finally(() => {
          starting = false
          if (button?.isConnected) button.disabled = false
        })
    },
    example: (k) =>
      leave(() => {
        const r = Engine.create(
          templates().find((t) => t.id === (k === 'full' ? 'day' : k)),
          { id: String(++db.seq), now: 1030, goal: '商品库存批量调整' },
        )
        if (k === 'day' || k === 'full') {
          Engine.act(r, 'finish', 'req')
          Engine.act(r, 'finish', 'plan')
        }
        if (k === 'full') {
          Engine.act(r, 'approve', 'sign', '已确认的演练示例')
          Engine.act(r, 'clock', '', 1200)
        }
        db.runs.unshift(r)
        openRun(r.id)
        if (k === 'full') jump('auto')
      }),
    reset: () =>
      modal(
        '重置 V4 演练？',
        '将移除本浏览器的 V4 个人模板、运行、节点版本及模拟消息，恢复初始示例。',
        btn('close', '取消') + btn('resetYes', '确认重置', '', 'btn danger'),
      ),
    resetYes: () => {
      Flow.assertCurrent()
      globalThis.Notifications?.reset()
      sessionStorage.removeItem(Flow.key)
      localStorage.setItem(Flow.key, '{}')
      localStorage.removeItem('bh-v4-chat')
      location.reload()
    },
  })
  function route(key = location.hash.slice(1)) {
    if (/^live\/(jobs|topics|runs|missions|templates)$/.test(key))
      return jump('records:' + key.slice(5))
    if (key.startsWith('run/')) return openRun(key.slice(4))
    if (key === 'delivery' || key.startsWith('delivery/'))
      return openDelivery(key === 'delivery' ? selected()?.id : key.slice(9))
    if (key === 'architecture') {
      openRun(selected()?.id || db.runs[0].id)
      return jump('arch')
    }
    if (key === 'inputs' || key === 'messages') {
      openRun(selected()?.id || db.runs[0].id)
      if (key === 'messages') return jump('inbox')
      jump('newRun')
      return jump('planMaterials')
    }
    if (key === 'matt') {
      if (location.protocol === 'http:') history.replaceState(null, '', location.pathname)
      const current = db.runs.find(
        (x) => x.scenario === 'pack' && !['done', 'stopped'].includes(x.status),
      )
      if (!current) return jump('packDemo')
      openRun(current.id, 'api')
      return jump('phases:api')
    }
    if (['live', 'templates', 'runs', 'lab', 'batch', 'topics', 'outputs'].includes(key))
      jump('page:' + key)
    else if (!key && location.origin === 'http://127.0.0.1:18877') jump('page:live')
    else openRun(selected()?.id || db.runs[0].id, null)
  }
  function start() {
    $('modal').addEventListener('close', restoreToast)
    $('modal').addEventListener('cancel', (e) => {
      if ($('modal').querySelector('[data-act=backPlan]')) {
        e.preventDefault()
        renderPlan()
      }
    })
    window.addEventListener('hashchange', () => {
      const key = location.hash.slice(1)
      if (page === 'edit' && Designer.dirty()) {
        const url = new URL(location.href)
        url.hash = 'edit'
        history.replaceState(null, '', url)
      }
      leave(() => route(key))
    })
    route()
  }
  globalThis.Studio = Object.freeze({
    $,
    esc,
    icon,
    btn,
    tool,
    flag,
    statuses,
    time,
    date,
    modal,
    close,
    toast,
    fail,
    register,
    handles: (key) => Object.hasOwn(actions, key.split(':')[0]),
    jump,
    shell,
    leave,
    openRun,
    changeWindow,
    plan,
    design,
    catalog: Flow.catalog,
    start,
    capabilities,
  })
})()
