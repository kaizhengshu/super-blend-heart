// Read-only index across runs. The artifact reader owns all example content.
;(() => {
  'use strict'
  const { esc, icon, flag } = Studio
  const types = {
    doc: ['文档', 'file-text', 'blue'],
    code: ['代码', 'braces', 'purple'],
    test: ['测试', 'clipboard-check', 'teal'],
  }
  const states = {
    all: ['全部记录'],
    confirmed: ['已确认', 'green'],
    review: ['待确认', 'amber'],
    conflict: ['冲突', 'red'],
    rejected: ['未通过', 'red'],
    expected: ['预期未交', ''],
    history: ['历史尝试', ''],
  }
  const request = (r) => String(r.requestId || r.id)
  function validity(r, n, old) {
    if (old) return 'history'
    if (r.hold?.items.some((x) => x.id === n.id)) return 'conflict'
    if (Engine.deliverable(r, n)) return 'confirmed'
    if (!n.receipt) return 'expected'
    if (
      n.status === 'review' &&
      n.evidence &&
      Engine.inspect(r, n, n.receipt).every(([, ok]) => ok)
    )
      return 'review'
    return 'rejected'
  }
  function index(runs) {
    const rows = []
    for (const r of runs) {
      const add = (n, old) => {
        const state = validity(r, n, old)
        const type = Artifacts.format(n)
        const branch = n.receipt?.branch || n.binding?.branch || ''
        const pack =
          n.pack || { human: '人工', script: '脚本', agent: '提示词' }[n.kind]
        const search = [
          request(r),
          r.id,
          r.goal,
          r.template.name,
          n.id,
          n.name,
          n.out,
          pack,
          n.repo,
          branch,
          n.receipt?.head,
        ]
          .join(' ')
          .toLowerCase()
        rows.push({
          r,
          n,
          old,
          state,
          type,
          branch,
          pack,
          search,
          key: rows.length,
        })
      }
      for (const n of Flow.all(r)) if (n.status !== 'skipped') add(n, false)
      for (const n of [...(r.attempts || [])].reverse()) add(n, true)
    }
    return rows
  }
  const option = (id, label) =>
    `<option value="${esc(id)}">${esc(label)}</option>`
  function entry({ n, state, type, branch, pack, key, old }) {
    const [label, glyph, tint] = types[type]
    const [status, color] = states[state]
    const name = n.out || '未命名产物'
    const detail = n.receipt ? label : old ? '无回执' : '预期' + label
    const intent = !n.receipt
      ? '查看要求'
      : state === 'rejected'
        ? '查看详情'
        : '阅读'
    const source = [n.id, '第 ' + n.attempt + ' 次', pack].join(' · ')
    const location = [n.receipt?.repo || n.repo, branch]
      .filter(Boolean)
      .join(' / ')
    return `<div class="oc-row" data-oc-state="${state}">
      <button class="oc-read" type="button" data-oc-read="${key}" aria-label="${n.receipt ? '查看' : '查看预期'}${esc(name)} · ${esc(source)}">
        <span class="row oc-title"><span class="badge-ic ${tint}">${icon(glyph, 17)}</span>
          <span class="grow"><b>${esc(name)}</b><small>${detail}</small></span></span>
        <span class="oc-source"><span>${esc(n.name)}</span><small>${esc(source)}</small></span>
        <span class="oc-branch" title="${esc(location)}">${location ? icon('git-branch', 14) + ' ' + esc(location) : ''}</span>
        <span class="tag ${color}">${status}</span>
        <span class="oc-intent">${intent}</span>
      </button>
      <button type="button" class="oc-locate linkbtn" data-oc-node="${key}" title="定位本次运行的当前节点" aria-label="定位节点 ${esc(n.name)}">定位${icon('arrow-up-right', 14)}</button>
    </div>`
  }
  function runSection(r, rows, filter, hasQuery, groupTitle) {
    const active = rows.filter(
      (x) => !['history', 'expected'].includes(x.state),
    )
    const group = (state, title) => {
      const groupRows = rows.filter((x) => x.state === state)
      if (!groupRows.length) return ''
      return `<details class="oc-extra" ${filter === state || hasQuery ? 'open' : ''}>
        <summary>${icon('chevron-right', 15)}${title} · ${groupRows.length}</summary>
        ${groupRows.map(entry).join('')}</details>`
    }
    const v = r.requirementVersion || 1
    return `<section class="card oc-run" data-oc-run="${esc(r.id)}">
      <div class="oc-runhead between wrap">
        <div class="row wrap"><b>运行 #${esc(r.id)}</b>${flag(r.status)}<small>${esc(r.template.name)} · 需求 v${esc(v)}${r.goal !== groupTitle ? ' · ' + esc(r.goal) : ''}</small></div>
        <div class="row wrap"><small>${rows.length} 条记录 · ${active.filter((x) => x.state === 'confirmed').length} 份已确认</small>${Studio.btn('delivery:' + r.id, '流程产物', 'folder-open', 'linkbtn')}</div>
      </div>
      ${active.map(entry).join('')}
      ${group('expected', '预期未交')}
      ${group('history', '历史尝试 · 不计入交付')}
    </section>`
  }
  function render(el, { runId = '', requestId = '' } = {}) {
    const runs = Flow.db.runs
    const requests = new Map()
    for (const r of runs)
      if (!requests.has(request(r))) requests.set(request(r), r.goal)
    const rows = index(runs)
    el.innerHTML = `<section class="page oc-page">
      <header class="between wrap">
        <div class="row wrap"><h1>产物中心</h1><span class="tag blue">示例内容</span></div>
        <small>按需求编号归集 · 仅展示演练记录，未读取真实文件</small>
      </header>
      <div class="card oc-filters">
        <div class="oc-controls">
          <label class="inline-search row">${icon('search')}<input type="search" data-oc-filter="search" aria-label="搜索产物" placeholder="产物、节点、Pack 或分支"></label>
          <select data-oc-filter="request" aria-label="筛选需求">${option('', '全部需求')}${[...requests].map(([id, goal]) => option(id, '#' + id + ' · ' + goal)).join('')}</select>
          <select data-oc-filter="run" aria-label="筛选运行"></select>
          <select data-oc-filter="type" aria-label="产物类型">${option('', '全部类型')}${Object.entries(
            types,
          )
            .map(([k, [label]]) => option(k, label))
            .join('')}</select>
          <button type="button" class="linkbtn" data-oc-clear>${icon('rotate-ccw', 14)}清空筛选</button>
        </div>
        <div class="oc-valid" role="group" aria-label="有效性">
          ${Object.entries(states)
            .map(
              ([k, [label]]) =>
                `<button type="button" data-oc-filter-state="${k}">${label} <span></span></button>`,
            )
            .join('')}
        </div>
      </div>
      <small class="oc-count" role="status"></small><div class="oc-results"></div>
    </section>`
    const root = el.querySelector('.oc-page')
    const field = (k) => root.querySelector('[data-oc-filter="' + k + '"]')
    const req = field('request'),
      run = field('run'),
      type = field('type'),
      search = field('search')
    let filter = 'all'
    function runOptions() {
      run.innerHTML =
        option('', '全部运行') +
        runs
          .filter((r) => !req.value || req.value === request(r))
          .map((r) => option(r.id, '#' + r.id + ' · ' + r.goal))
          .join('')
    }
    function show() {
      const q = search.value.trim().toLowerCase().replace(/^#/, '')
      const matched = rows.filter(
        (x) =>
          (!req.value || req.value === request(x.r)) &&
          (!run.value || run.value === String(x.r.id)) &&
          (!type.value || x.type === type.value) &&
          x.search.includes(q),
      )
      const groups = new Map()
      const counts = { all: matched.length }
      for (const x of matched) {
        counts[x.state] = (counts[x.state] || 0) + 1
        if (filter !== 'all' && filter !== x.state) continue
        const id = request(x.r)
        if (!groups.has(id)) groups.set(id, new Map())
        const group = groups.get(id)
        if (!group.has(x.r)) group.set(x.r, [])
        group.get(x.r).push(x)
      }
      for (const b of root.querySelectorAll('[data-oc-filter-state]')) {
        const k = b.dataset.ocFilterState
        b.setAttribute('aria-pressed', String(filter === k))
        b.querySelector('span').textContent = counts[k] || 0
      }
      const runCount = [...groups.values()].reduce((sum, g) => sum + g.size, 0)
      root.querySelector('.oc-count').textContent =
        groups.size +
        ' 个需求 · ' +
        runCount +
        ' 次运行 · ' +
        (counts[filter] || 0) +
        ' 条记录'
      root.querySelector('.oc-results').innerHTML =
        [...groups]
          .map(([id, group]) => {
            const first = group.keys().next().value
            return `<section data-oc-request="${esc(id)}">
          <h2><small>需求 #${esc(id)}</small>${esc(first.goal)}</h2>
          ${[...group].map(([r, list]) => runSection(r, list, filter, !!q, first.goal)).join('')}
        </section>`
          })
          .join('') ||
        '<div class="card oc-empty">没有符合条件的记录。<button type="button" class="linkbtn" data-oc-clear>清空筛选</button></div>'
    }
    // A stale deep link should not silently widen its scope to every run.
    function preselect(select, id) {
      if (id === '') return
      if (![...select.options].some((o) => o.value === String(id)))
        select.add(new Option('#' + id + ' · 无记录', String(id)))
      select.value = String(id)
    }
    preselect(req, requestId)
    runOptions()
    preselect(run, runId)
    req.onchange = () => {
      runOptions()
      show()
    }
    type.onchange = run.onchange = search.oninput = show
    root.onclick = (e) => {
      const b = e.target.closest('button')
      if (!b) return
      if (b.hasAttribute('data-oc-clear')) {
        req.value = type.value = search.value = ''
        runOptions()
        filter = 'all'
        return show()
      }
      if (b.dataset.ocFilterState) {
        filter = b.dataset.ocFilterState
        return show()
      }
      const item = rows[Number(b.dataset.ocRead ?? b.dataset.ocNode)]
      if (!item) return
      if (b.hasAttribute('data-oc-node')) Studio.openRun(item.r.id, item.n.id)
      else Artifacts.open(item.r, item.n, item.old)
    }
    show()
  }
  // A run owns this view. Read the same checked receipts as the cross-run index.
  function mountRun(root, r, reports) {
    const rows = index([r])
    const confirmed = rows.filter((x) => x.state === 'confirmed')
    const first =
      rows.find(
        (x) =>
          x.state === 'review' ||
          x.state === 'conflict' ||
          x.state === 'rejected',
      ) ||
      confirmed.find((x) => x.n.ref === 'ship') ||
      confirmed.find((x) => x.n.ref === 'plan') ||
      confirmed[0] ||
      rows[0]
    let selected = first,
      tab = 'body'
    const history = rows.filter((x) => x.old)
    const waiting = rows.filter((x) => x.state === 'expected')
    const actual = rows.filter((x) => !x.old && x.state !== 'expected')
    const topics = new Set(rows.map((x) => Topics.link(r, x.n)).filter(Boolean))
    const loop = r.template.steps
      .filter((s) => s.type === 'loop')
      .map(reports)
      .join('')
    root.innerHTML = `<section class="rd card">
      <header class="rd-head between wrap"><div class="row wrap"><h2>流程产物</h2><span class="tag blue">演练样例</span><small>${topics.size} 个开题 · 已确认 ${confirmed.length} 份 · 待核对 ${actual.length - confirmed.length} 份 · 未交 ${waiting.length} 份</small></div>
      ${Studio.btn('export', '导出报告', 'download', 'btn small')}</header>
      <div class="rd-split"><aside class="rd-side"><label class="inline-search row">${icon('search', 15)}<input type="search" aria-label="查找本次产物" placeholder="查找产物、节点或分支"></label><div class="rd-tree"></div></aside>
      <section class="rd-reader" aria-label="产物详情"></section></div></section>`
    const tree = root.querySelector('.rd-tree'),
      reader = root.querySelector('.rd-reader'),
      search = root.querySelector('input')
    const item = ({ key, n, state, type, old }) => {
      const [status, color] = states[state]
      const title =
        state === 'expected'
          ? Studio.statuses[n.status]
          : old
            ? '第 ' + n.attempt + ' 次'
            : status
      return `<div class="rd-entry" data-rd-state="${state}">
        <button data-rd-item="${key}" aria-pressed="${key === selected?.key}">${icon(types[type][1], 17)}<span class="grow"><b class="cut">${esc(n.out)}</b><small class="cut">${esc(n.name)} · ${esc(n.pack || n.kind)}</small></span><span class="tag ${color || ''}">${esc(title)}</span></button>
        ${state === 'expected' ? Studio.tool('node:' + n.id, 'arrow-up-right', '定位 ' + n.name) : ''}</div>`
    }
    function list() {
      const q = search.value.trim().toLowerCase()
      const filtered = rows.filter((x) => x.search.includes(q))
      if (!filtered.includes(selected)) {
        selected = filtered[0]
        tab = 'body'
      }
      const group = (title, entries, fold) => {
        const visible = entries.filter((x) => filtered.includes(x))
        if (!visible.length) return ''
        const label = esc(title) + ' · ' + visible.length,
          body = visible.map(item).join('')
        return fold
          ? `<details ${q || visible.includes(selected) ? 'open' : ''}><summary>${label}</summary>${body}</details>`
          : `<h3>${label}</h3>${body}`
      }
      tree.innerHTML =
        group('本轮交回', actual) +
          group('尚未交回', waiting, false) +
          group('历史尝试 · 不计入交付', history, true) ||
        '<p class="empty">没有匹配的产物</p>'
      read()
    }
    function read() {
      if (!selected) {
        reader.innerHTML = '<p class="empty">请更换搜索词</p>'
        return
      }
      const { n, state, old, branch } = selected
      const checks = Engine.inspect(r, n, n.receipt)
      const valid = !!n.receipt && checks.every(([, ok]) => ok)
      const linked = Topics.link(r, n)
      const [label, color] = states[state]
      const badge = old ? '历史快照 · 不计入交付' : label
      const sections = [
        ['body', n.receipt ? '产物正文' : '产物要求'],
        ['proof', '验收与复核'],
        ['source', '来源与历史'],
      ]
      const related = rows.filter((x) => x.n.id === n.id)
      const source = `<h4>来源节点</h4><p>${esc(n.name)} · ${esc(n.id)} · 第 ${n.attempt} 次尝试</p>
        <h4>研发任务</h4><p>${esc(linked || '此节点不单独开题')}</p>
        ${linked && !old ? Studio.btn('topic:' + n.id, '查看开题详情', 'folder-open', 'linkbtn') : ''}
        ${branch ? `<h4>代码版本</h4><p>${esc([n.repo, branch, n.receipt?.head].filter(Boolean).join(' / '))}</p>` : ''}
        <h4>同一节点的尝试</h4>${related.map((x) => `<button class="pick" data-rd-item="${x.key}">第 ${x.n.attempt} 次 · ${esc(x.n.out)} <small>${x.old ? '历史快照' : '当前'}</small></button>`).join('')}
        ${loop}`
      const reason = old
        ? '已由后续尝试替代。'
        : state === 'conflict'
          ? '并行分支交接有冲突，解决后才能继续。'
          : n.peerPending
            ? '等待另一位 AI 复核，尚未放行。'
            : state === 'review'
              ? '等待人工确认，尚未放行。'
              : state === 'confirmed'
                ? '本节点已通过。下游仍需满足依赖、环境与启动时段。'
                : n.reason || '尚未取得有效回执。'
      const proof = `<div class="note">${esc(reason)}</div>${Artifacts.evidence(r, n, checks)}
      ${n.manual || n.kind === 'human' ? `<h4>人工确认</h4><p>${n.status === 'done' ? '已确认' : n.status === 'failed' ? '未通过' : '尚未确认'}</p>` : ''}`
      reader.innerHTML = `<header class="between wrap"><div class="grow"><div class="row wrap"><h2>${esc(n.out)}</h2><span class="tag ${color || ''}">${badge}</span></div>
        <small>${esc(n.name)} · 第 ${n.attempt} 次 · ${esc(n.pack || n.kind)}${branch ? ' · ' + esc(branch) : ''}</small></div>
        ${Studio.btn('node:' + n.id, old ? '定位当前节点' : '定位节点', 'scan', 'linkbtn')}</header>
        <div class="rd-tabs" role="group" aria-label="阅读方式">${sections.map(([id, name]) => `<button data-rd-tab="${id}" aria-pressed="${id === tab}">${name}</button>`).join('')}</div>
        <div class="ar-panel" tabindex="0">${tab === 'proof' ? proof : tab === 'source' ? source : n.receipt ? Artifacts.content(r, n, valid) : `<div class="note">${esc(reason)}</div><h4>预期产物</h4><p>${esc(n.out)}</p><h4>验收条件</h4><p>${esc(n.rule)}</p>`}</div>`
      reader.scrollTop = 0
    }
    search.oninput = list
    root.onclick = (e) => {
      const b = e.target.closest('button')
      if (!b) return
      if (b.dataset.rdTab) {
        tab = b.dataset.rdTab
        read()
        reader
          .querySelector('[data-rd-tab="' + tab + '"]')
          .focus({ preventScroll: true })
      }
      if (b.hasAttribute('data-rd-item')) {
        selected = rows[Number(b.dataset.rdItem)]
        tab = selected.state === 'rejected' ? 'proof' : 'body'
        for (const el of tree.querySelectorAll('[data-rd-item]')) {
          const active = el.dataset.rdItem === b.dataset.rdItem
          el.setAttribute('aria-pressed', String(active))
          if (active && el.closest('details')) el.closest('details').open = true
        }
        read()
        if (matchMedia('(max-width: 760px)').matches)
          reader.scrollIntoView({ block: 'start' })
      }
    }
    list()
  }
  globalThis.OutputCenter = Object.freeze({ render, mountRun })
})()
