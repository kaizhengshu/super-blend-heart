;(() => {
  'use strict'
  const esc = (value) => Studio.esc(String(value ?? ''))
  const icon = (name, size = 16) => Studio.icon(name, size)
  const nodes = (t) => t.steps.flatMap((s) => s.nodes)
  const approvals = (t) =>
    nodes(t).reduce(
      (count, n) =>
        count + Number(Boolean(n.manual || n.kind === 'human')) + Number(n.matt === 'gate'),
      0,
    )
  const modes = { single: '顺序', parallel: '并行', loop: '循环' }
  const stepLabel = (s) =>
    s.type === 'loop'
      ? '循环 · 上限 ' + s.limit + ' 轮'
      : s.type === 'parallel'
        ? '并行 · ' + s.nodes.length + ' 路'
        : s.nodes[0].name
  const btn = (action, label, glyph, style = 'btn') =>
    `<button type="button" class="${style}" data-library="${action}">${icon(glyph, 15)}${label}</button>`
  function duplicate(t) {
    const copy = Flow.personal(t)
    const names = new Set(Flow.db.mine.map((item) => item.name))
    const base = t.name.slice(0, 44) + ' · 个人副本'
    copy.name = base
    for (let i = 2; names.has(copy.name); i++) copy.name = base + ' ' + i
    return copy
  }
  const edit = (t) => (t.builtin ? duplicate(t) : structuredClone(t))
  const blank = () => ({
    id: Flow.id(),
    name: '未命名工作流',
    version: '1.0',
    builtin: false,
    steps: [],
    desc: '',
  })

  // One horizontal column per step. A bounded loop occupies two columns.
  function thumbnail(t) {
    const marks = [],
      paths = []
    const pitch = 50,
      mid = 53
    let x = 12
    const path = (d, kind = '') => paths.push(`<path d="${d}" class="${kind}"/>`)
    const point = (n, cx, cy, dimension = 22) => {
      const size = Math.max(3, Math.min(14, dimension - 6))
      const glyph =
        n.manual || n.kind === 'human'
          ? 'user-check'
          : n.ic || (n.kind === 'script' ? 'terminal' : 'bot')
      const tone =
        n.manual || n.kind === 'human' ? 'approval' : n.kind === 'script' ? 'script' : 'agent'
      marks.push(`<g transform="translate(${cx},${cy})" class="${tone}"><title>${esc(n.name)}</title>
        <rect x="${-dimension / 2}" y="${-dimension / 2}" width="${dimension}" height="${dimension}" rx="${dimension * 0.28}"/>
        <g transform="translate(${-size / 2},${-size / 2})">${icon(glyph, size)}</g></g>`)
    }
    marks.push(`<circle cx="12" cy="${mid}" r="3" class="start"/>`)
    for (const step of t.steps) {
      const left = x,
        cx = left + pitch / 2,
        right = left + pitch
      if (step.type === 'parallel') {
        const count = step.nodes.length,
          gap = Math.min(29, 82 / count)
        step.nodes.forEach((n, i) => {
          const y = mid + (i - (count - 1) / 2) * gap
          path(
            `M${left} ${mid} C${left + 13} ${mid} ${left + 8} ${y} ${cx} ${y} S${right - 13} ${mid} ${right} ${mid}`,
          )
          point(n, cx, y, Math.max(6, Math.min(21, gap - 3)))
        })
        x = right
      } else if (step.type === 'loop') {
        path(`M${left} ${mid}h${pitch * 2}`)
        path(`M${cx} ${mid}v-18q0-10 10-10h30q10 0 10 10v18`, 'return')
        path(`M${cx + 21} 21l-5 4 5 4`, 'return')
        point(step.nodes[0], cx, mid)
        point(step.nodes[1], cx + pitch, mid)
        marks.push(
          `<text x="${right}" y="85" text-anchor="middle">≤ ${Number(step.limit)} 轮</text>`,
        )
        x = right + pitch
      } else {
        path(`M${left} ${mid}h${pitch}`)
        point(step.nodes[0], cx, mid)
        x = right
      }
    }
    marks.push(`<circle cx="${x}" cy="${mid}" r="3.5" class="end"/>`)
    return `<svg class="lib-graph" aria-label="${esc(t.steps.map(stepLabel).join(' → '))}" role="img" viewBox="0 0 ${x + 12} 106">
      <g class="lib-wire">${paths.join('')}</g>${marks.join('')}</svg>`
  }
  function preview(t) {
    const info = t.steps
      .map(
        (s, i) => `<li>
      <span class="lib-step">${String(i + 1).padStart(2, '0')}</span><div class="grow">
      <b>${esc(stepLabel(s))}</b>
      ${s.nodes
        .map(
          (
            n,
          ) => `<div class="lib-meta">${s.type === 'single' ? '' : esc(n.name) + ' · '}${esc(n.out)}
        ${n.window ? ' · ' + esc(n.window) : ''}${n.manual || n.kind === 'human' ? ' · 需要确认' : ''}</div>`,
        )
        .join('')}
      </div></li>`,
      )
      .join('')
    const dlg = Studio.modal(
      t.builtin ? '内置示例 · 本地演练' : '个人模板 · 本地演练',
      `<div class="lib-detail">
      <h3>${esc(t.name)} <span class="tag">v${esc(t.version)}</span></h3>
      <p class="muted">${esc(t.desc)}</p>
      <div class="lib-map">${thumbnail(t)}</div>
      <ol>${info}</ol></div>`,
      btn('edit', t.builtin ? '创建个人副本' : '编辑模板', t.builtin ? 'copy' : 'pencil') +
        btn('use', '用此模板', 'play', 'btn primary'),
    )
    dlg.querySelector('[data-library="edit"]').onclick = () => {
      Studio.close()
      Studio.design(edit(t))
    }
    dlg.querySelector('[data-library="use"]').onclick = () => {
      Studio.close()
      Studio.plan(t)
    }
  }
  function card(t, i, saved) {
    const all = nodes(t)
    const theme = t.builtin
      ? { day: 'violet', simple: 'blue', fast: 'teal', loop: 'plum' }[t.id] || 'violet'
      : 'teal'
    return `<article class="card lib-card lib-${theme}${saved ? ' lib-saved' : ''}" data-tpl="${i}" data-template-id="${esc(t.id)}">
      <button type="button" class="lib-map" data-library="preview" aria-label="查看${esc(t.name)}的流程">
        ${thumbnail(t)}<span class="lib-expand">${icon('maximize-2', 15)}</span></button>
      <div class="lib-copy">
        <div class="between"><h3>${esc(t.name)}</h3><span class="lib-owner">${icon(saved ? 'check' : t.builtin ? 'lock' : 'user', 13)} ${saved ? '刚刚保存' : t.builtin ? '内置示例' : '个人模板'}</span></div>
        <p title="${esc(t.desc)}">${esc(t.desc || '个人工作流')}</p>
        <div class="lib-meta">${icon('workflow', 14)} ${all.length} 个节点
        ${icon('user-check', 14)} ${approvals(t)} 处确认
        ${all.some((n) => n.window) ? icon('clock', 14) + ' 有时间窗' : ''}
        <span class="grow"></span>v${esc(t.version)}</div>
      </div>
      <div class="between lib-actions">
        <button type="button" data-library="export" class="iconbtn" aria-label="导出模板 JSON" title="导出模板 JSON">${icon('download')}</button>
        <div class="row">${btn('edit', t.builtin ? '复制为个人模板' : '编辑模板', t.builtin ? 'copy' : 'pencil')}
        ${btn('use', '用此模板', 'play', 'btn primary')}</div>
      </div>
    </article>`
  }
  function download(t) {
    const blob = new Blob([JSON.stringify(t, null, 2)], { type: 'application/json;charset=utf-8' })
    const link = document.createElement('a')
    link.download = 'bh-template-' + t.id + '.json'
    link.href = URL.createObjectURL(blob)
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 2000)
  }

  function render(el, savedId) {
    const templates = Flow.templates()
    const saved = templates.find((t) => t.id === savedId && !t.builtin)
    if (saved) templates.unshift(...templates.splice(templates.indexOf(saved), 1))
    const mine = templates.filter((t) => !t.builtin).length
    const filters = [
      ['all', '全部', templates.length],
      ['company', '内置示例', templates.length - mine],
      ['personal', '我的模板', mine],
    ]
    el.innerHTML = `<section class="lib">
      <header class="between wrap">
        <div><h1>模板库</h1><p>公司模板只填需求和参数。改动会保存为个人副本。</p></div>
        ${btn('create', '新建个人模板', 'plus', 'btn primary')}
      </header>
      <div class="between lib-bar">
        <div class="lib-tabs" role="group" aria-label="按归属过滤">
          ${filters.map(([k, title, count]) => `<button type="button" data-library="filter" data-filter="${k}">${title}<span>${count}</span></button>`).join('')}
        </div>
        <label class="lib-search">${icon('search')}<input type="search" placeholder="搜索模板或节点" aria-label="搜索模板或节点"></label>
      </div>
      <div class="lib-grid"></div></section>`
    const root = el.querySelector('.lib'),
      input = root.querySelector('input')
    let filter = saved ? 'personal' : 'all'
    function draw() {
      const q = input.value.toLowerCase().trim()
      for (const item of root.querySelectorAll('[data-filter]'))
        item.setAttribute('aria-pressed', String(item.dataset.filter === filter))
      const items = templates.map((t, i) => {
        if (filter !== 'all' && t.builtin !== (filter === 'company')) return ''
        const terms = [
          t.name,
          t.id,
          t.desc,
          ...t.steps.map((s) => modes[s.type]),
          ...nodes(t).map((n) => n.name),
        ]
        return terms.join(' ').toLowerCase().includes(q) ? card(t, i, saved === t) : ''
      })
      root.querySelector('.lib-grid').innerHTML =
        items.join('') ||
        `<div class="card lib-empty">
        ${icon('folder', 28)}<h3>${q ? '没找到匹配的模板' : '还没有个人模板'}</h3>
        <p>${q ? '试试节点名称，如「回归验收」。' : '可以复制内置示例，也可以从头设计。'}</p>
        ${q ? btn('reset', '查看全部', 'layout-grid') : btn('start-new', '新建个人模板', 'plus', 'btn primary')}</div>`
    }
    root.addEventListener('click', (event) => {
      const target = event.target.closest('[data-library]')
      if (!target) return
      const t = templates[target.closest('[data-tpl]')?.dataset.tpl]
      switch (target.dataset.library) {
        case 'filter':
          filter = target.dataset.filter
          return draw()
        case 'reset':
          input.value = ''
          filter = 'all'
          return draw()
        case 'start-new':
        case 'create':
          return create()
        case 'preview':
          return preview(t)
        case 'use':
          return Studio.plan(t)
        case 'edit':
          return Studio.design(edit(t))
        case 'export':
          return download(t)
      }
    })
    input.addEventListener('input', draw)
    draw()
  }
  function create(mode = 'choose') {
    const examples = [
      [
        '白天评审，夜间开发',
        '先分析需求、设计方案并人工确认，夜间前后端并行开发，验收失败修复，最多 3 轮。',
      ],
      ['并行开发', '前端、后端与用例设计并行执行，联调后验收。'],
      ['循环验收', '回归验收不通过时修复，循环最多 2 轮。'],
    ]
    const dialog = Studio.modal(
      '新建个人模板',
      `<div class="lib-create">
      <label class="field">模板名称（可选）<input maxlength="60" placeholder="可稍后命名，例如订单批量导入"></label>
      <div class="lib-choices">${btn('blank', '空白搭建', 'pencil')}${btn('copy', '复制现有模板', 'copy')}</div>
      <div class="lib-ai">
      <label class="field"><span class="row">${icon('sparkles')} AI 起草 <span class="tag blue">本地模拟</span></span>
        <textarea rows="3" maxlength="600" placeholder="描述哪些工作可以并行、谁审批、何时执行，以及失败时如何处理。"></textarea></label>
      <div class="lib-examples">${examples.map(([label], i) => `<button type="button" data-example="${i}">${label}</button>`).join('')}</div>
      <p>按关键词生成草稿，下一步可逐个编辑节点。</p>
      </div>
      <div class="lib-source" hidden>
        <label class="field">从哪个模板复制？<select></select></label>
        <p>复制步骤与节点设置，保存为独立的个人模板。原模板保持不变。</p>
      </div>
      <div class="lib-draft" aria-live="polite"></div>
      </div>`,
      Studio.btn('close', '取消') +
        btn('back', '返回', 'arrow-left') +
        btn('generate', '生成并编辑', 'sparkles', 'btn primary') +
        btn('duplicate', '复制并编辑', 'copy', 'btn primary'),
    )
    const prompt = dialog.querySelector('textarea'),
      field = dialog.querySelector('.lib-create input')
    const action = (key) => dialog.querySelector('[data-library="' + key + '"]')
    const generate = action('generate')
    const sample = dialog.querySelector('.lib-draft')
    const list = Flow.templates()
    const source = dialog.querySelector('.lib-source select')
    for (const t of list)
      source.add(
        new Option(
          (t.builtin ? '内置示例' : '我的模板') + ' · ' + t.name + ' · v' + t.version,
          t.id,
        ),
      )
    let draft
    const draw = () => {
      const text = prompt.value.trim()
      generate.disabled = !text
      draft =
        mode === 'copy' ? list[source.selectedIndex] : text ? Flow.resolve(Flow.draft(text)) : null
      sample.hidden = !draft
      if (!draft) return
      sample.innerHTML = `<div class="lib-map">${thumbnail(draft)}</div><div class="lib-meta">
        ${nodes(draft).length} 个节点 · ${approvals(draft)} 处确认 · ${draft.steps.map((s) => esc(stepLabel(s))).join(' → ')}</div>`
    }
    prompt.addEventListener('input', draw)
    source.onchange = draw
    function switchTo(next) {
      mode = next
      const copying = mode === 'copy'
      dialog.querySelector('.lib-source').hidden = !copying
      dialog.querySelector('.lib-choices').hidden = copying
      dialog.querySelector('.lib-ai').hidden = copying
      generate.hidden = copying
      action('back').hidden = !copying
      action('duplicate').hidden = !copying
      draw()
      const focus = copying ? source : mode === 'ai' ? prompt : field
      focus.focus()
    }
    dialog.querySelectorAll('[data-example]').forEach(
      (button) =>
        (button.onclick = () => {
          prompt.value = examples[button.dataset.example][1]
          draw()
          prompt.focus()
        }),
    )
    function design(t) {
      const name = field.value.trim()
      if (name) t.name = name
      Studio.close()
      Studio.design(t)
    }
    action('blank').onclick = () => design(blank())
    action('copy').onclick = () => switchTo('copy')
    action('back').onclick = () => switchTo('choose')
    action('duplicate').onclick = () => design(duplicate(list[source.selectedIndex]))
    generate.onclick = () => {
      if (draft) design(draft)
    }
    switchTo(mode)
  }
  globalThis.Library = Object.freeze({ render, create })
})()
