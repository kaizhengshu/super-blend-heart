// This surface reads BH records through the local bridge. It never drives the demo Engine.
;(() => {
  'use strict'
  const { esc, icon, btn, modal } = Studio
  const isLocal = () => location.origin === 'http://127.0.0.1:18877'
  const names = {
    missions: '编排实例',
    templates: '编排模板',
    jobs: '作业调度',
    runs: '执行历史',
    topics: '研发任务',
  }
  const stateNames = {
    pending: '待处理',
    ready: '就绪',
    queued: '已排队',
    running: '运行中',
    done: '执行结束',
    success: '执行成功',
    failed: '失败',
    incomplete: '未完成',
    blocked: '受阻',
    held: '等待处理',
    awaiting_approval: '等待确认',
    stopped: '已停止',
    cancelled: '已取消',
    skipped_manual: '人工跳过',
    skipped_stuck: '阻塞跳过',
  }
  let current = 'topics',
    snapshot = null,
    serial = 0
  const time = (value) => (value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—')
  const state = (value) =>
    `<span class="lb-state ${['done', 'success', 'running', 'failed', 'blocked'].includes(value) ? value : ''}">${esc(stateNames[value] || value || '未提供')}</span>`
  async function get(path, signal) {
    if (!isLocal()) throw Error('离线文件没有连接 BH。请使用本机预览。')
    const response = await fetch(path, { signal, cache: 'no-store' })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw Error(body.error || '读取失败，请刷新后重试')
    return body
  }
  const nativePath = (kind, id) =>
    kind === 'templates'
      ? '/flows/templates'
      : ({
          missions: '/flows/instances/',
          topics: '/pack/topics/',
          runs: '/batch/runs/',
          jobs: '/batch/jobs/',
        }[kind] || '/flows/templates/') +
        encodeURIComponent(id) +
        (kind === 'jobs' ? '/edit' : '')
  const native = (kind, id, label = '在 BH 中查看') =>
    `<a class="btn small" href="http://127.0.0.1:8787${nativePath(kind, id)}" target="_blank" rel="noopener">${esc(label)}${icon('arrow-up-right', 14)}</a>`
  const fields = (pairs) =>
    pairs
      .filter(([, v]) => v != null && v !== '')
      .map(
        ([label, value]) =>
          `<div class="lb-field"><small>${esc(label)}</small><span>${esc(Array.isArray(value) ? value.join('、') : value)}</span></div>`,
      )
      .join('')

  // Never infer membership from titles. A manual selection is temporary and
  // cannot certify a file as belonging to a particular attempt.
  function browseFiles(root, groups, title, subtitle, back) {
    const host = document.createElement('section')
    host.className = 'rd card lb-collection'
    root.replaceChildren(host)
    host.innerHTML = `<header class="rd-head between wrap"><div class="row wrap"><button class="linkbtn" data-files-back>${icon('chevron-left')}返回列表</button><h2>${esc(title)}</h2><span class="tag green">BH 只读</span></div></header>
      <p class="note">${esc(subtitle)} 文件来自开题时登记的目录，尚未认定为本次有效交付。</p>
      <div class="rd-split"><aside class="rd-side"><label class="inline-search row">${icon('search')}<input type="search" aria-label="搜索开题文件" placeholder="搜索题号、节点、文件名"></label><div class="rd-tree"></div></aside>
      <section class="rd-reader" aria-label="BH 文件预览"><p class="empty">请选择左侧文件阅读</p></section></div>`
    const tree = host.querySelector('.rd-tree'),
      reader = host.querySelector('.rd-reader'),
      search = host.querySelector('input')
    const records = groups.map((x) => ({
      ...x,
      files: [],
      status: x.id ? '正在读取…' : '未关联研发任务',
    }))
    let active = '',
      seq = 0
    const pathOf = (f) => f.relativePath || f.path
    function draw() {
      const q = search.value.toLowerCase().trim()
      tree.innerHTML =
        records
          .map(({ id, title, files, status }, i) => {
            const match = [id, title].join(' ').toLowerCase().includes(q)
            const list = files
              .map((f, j) => {
                if (!match && !pathOf(f).toLowerCase().includes(q)) return ''
                const key = i + '-' + j
                return `<div class="rd-entry"><button data-collection-file="${key}" aria-pressed="${key === active}" ${f.missing ? 'disabled' : ''}>
            ${icon('file-text')}<span class="grow"><b class="cut" title="${esc(pathOf(f))}">${esc(f.name)}</b><small class="cut">${f.missing ? '文件缺失' : f.root === 'output' ? '输出目录' : '题目录'} · ${esc(pathOf(f))}</small></span></button></div>`
              })
              .join('')
            if (!match && !list) return ''
            return `<h3>${esc(title)} · ${files.length} 项</h3>${id ? `<small>${esc(id)}</small>` : ''}${status ? `<p>${esc(status)}</p>` : ''}${list}`
          })
          .join('') || '<p class="empty">没有匹配的文件</p>'
    }
    search.oninput = draw
    host.querySelector('[data-files-back]').onclick = back
    tree.onclick = async (e) => {
      const button = e.target.closest('[data-collection-file]')
      if (!button) return
      active = button.dataset.collectionFile
      for (const b of tree.querySelectorAll('button'))
        b.setAttribute('aria-pressed', String(b === button))
      const [i, j] = active.split('-').map(Number),
        group = records[i],
        f = group.files[j]
      const ticket = ++seq
      reader.innerHTML = `<header class="between wrap"><div class="grow"><h2>${esc(f.name)}</h2><small>${esc(group.title)} · ${f.root === 'output' ? '输出目录' : '题目录'} / ${esc(pathOf(f))}</small></div>${native('topics', group.id, '查看原开题')}</header><div class="lb-file-view"><p>读取中…</p></div>`
      const body = reader.querySelector('.lb-file-view')
      if (matchMedia('(max-width:760px)').matches) reader.scrollIntoView({ block: 'start' })
      try {
        const data = await readFile(group.id, f)
        if (!body.isConnected || ticket !== seq) return
        body.innerHTML =
          (data.redacted ? '<p class="note">已隐藏疑似本机路径或凭据。</p>' : '') +
          '<pre>' +
          esc(data.content ?? '无可预览的文本') +
          '</pre>'
      } catch (err) {
        if (body.isConnected && ticket === seq) body.textContent = err.message
      }
    }
    draw()
    // Bound parallel index reads and isolate errors per topic.
    const pending = records.filter((g) => g.id)
    async function next() {
      while (pending.length && host.isConnected) {
        const g = pending.shift()
        try {
          const data = await get(
            '/api/bh/files?topic=' + encodeURIComponent(g.id),
            AbortSignal.timeout(12000),
          )
          g.files = data.items
          g.status = g.files.length ? '' : '未找到文件'
        } catch (err) {
          g.status = err.message
        }
        if (host.isConnected) draw()
      }
    }
    for (let i = 0; i < 3; i++) next()
    window.scrollTo(0, 0)
  }
  function readFile(topic, item) {
    const query = new URLSearchParams({
      topic,
      path: item.relativePath || item.path,
      root: item.root,
    })
    return get('/api/bh/file?' + query, AbortSignal.timeout(12000))
  }
  function render(el, kind) {
    if (Object.hasOwn(names, kind)) current = kind
    const selectedTopics = new Set()
    const root = document.createElement('section')
    root.className = 'page lb-page'
    el.replaceChildren(root)
    let loading = false,
      filter = '',
      view = 'records',
      readError = ''
    const source = () => snapshot?.sections?.[current]
    function draw() {
      if (kind && isLocal())
        window.history.replaceState(null, '', view === 'records' ? '#live/' + current : '#live')
      const connected = snapshot?.connected,
        section = source(),
        caps = snapshot?.capabilities || {}
      const count = (kind) =>
        snapshot?.sections?.[kind]?.available
          ? String(snapshot.sections[kind].total ?? snapshot.sections[kind].items.length)
          : '未提供'
      root.innerHTML = `<header class="between wrap"><div><div class="row"><h1>BH 工作台</h1><span class="tag ${connected ? 'green' : 'blue'}">${connected ? '真实数据 · 只读' : '接入状态'}</span></div>
      <p>${connected ? (readError ? '上次读取 ' : '已更新 ') + time(snapshot.checkedAt) + ' · ' + esc(snapshot.workspace) : isLocal() ? '正在核对当前工作区' : '离线演练 · 未连接本机服务'}</p></div>
      <div class="row wrap">${btn('page:templates', '浏览演练模板', 'layout-grid')}<button class="btn" data-lb-refresh ${loading ? 'disabled' : ''}>${icon('refresh-cw', 15)}${loading ? '正在读取' : '刷新记录'}</button></div></header>
      <div class="lb-tabs">${['topics', 'jobs', 'runs', 'missions', 'templates'].map((kind) => `<button data-lb-kind="${kind}" class="${view === 'records' && current === kind ? 'on' : ''}">${names[kind]}${snapshot?.sections?.[kind]?.available ? '<small>' + count(kind) + '</small>' : ''}</button>`).join('')}<button data-lb-readiness class="${view === 'readiness' ? 'on' : ''}">接入核对${!caps.superagent ? '<i></i>' : ''}</button></div>
        <div class="lb-body"></div><div class="lb-error" role="status">${esc(readError)}</div>`
      const body = root.querySelector('.lb-body')
      if (view === 'readiness') body.innerHTML = readiness(snapshot)
      else if (!section?.available) {
        body.innerHTML = `<section class="card lb-empty">${icon(loading ? 'loader-circle' : 'network', 30)}<h2>${loading ? '正在读取 ' + names[current] : !isLocal() ? '当前是离线预演' : section?.state === 'disabled' ? '编排接口未启用或当前版本未提供' : '暂时无法读取' + names[current]}</h2><p>${esc(section?.reason || (!isLocal() ? '真实数据只在本机预览中读取，演练记录保存在另一套浏览器空间。' : '服务可用时会显示真实记录，请查看接入核对。'))}</p><div class="row wrap"><button class="btn" data-lb-readiness>查看接入核对</button>${btn('page:templates', '预演工作流设计', 'workflow', 'btn primary')}</div></section>`
      } else {
        body.innerHTML = `<section class="card lb-table"><div class="between lb-list-top"><label class="inline-search row">${icon('search', 15)}<input data-lb-search aria-label="搜索当前列表" type="search" placeholder="搜索名称、编号或状态" value="${esc(filter)}"></label>${['topics', 'jobs'].includes(current) ? btn(current === 'topics' ? 'page:topics' : 'page:batch', '查看流程演练', 'workflow', 'btn small') : ''}${current === 'topics' ? `<button class="btn small" data-merge-files ${selectedTopics.size ? '' : 'disabled'}>${icon('folder-open')}合并查看产物（${selectedTopics.size}）</button>` : ''}<small>已载入 ${section.items.length} 条${section.total > section.items.length ? ' · 接口统计 ' + section.total + ' 条' : ''}${current === 'runs' ? ' · 近 7 日' : ''}</small></div><div class="lb-rows"></div></section>`
        const fill = () => {
          const items = section.items.filter((x) =>
            [
              x.id,
              x.name,
              x.title,
              x.jobName,
              x.packId,
              x.status,
              stateNames[x.status],
              rowTail(current, x),
              x.topicId,
            ]
              .join(' ')
              .toLowerCase()
              .includes(filter.toLowerCase()),
          )
          body.querySelector('.lb-rows').innerHTML =
            items
              .map((item) =>
                current === 'topics'
                  ? `<div class="lb-check-row"><input type="checkbox" data-choose-topic="${esc(item.id)}" aria-label="选择 ${esc(item.id)}" ${selectedTopics.has(item.id) ? 'checked' : ''}>${row(current, item)}</div>`
                  : row(current, item),
              )
              .join('') || '<p class="empty">没有匹配记录</p>'
        }
        body.querySelector('[data-lb-search]').oninput = (e) => {
          filter = e.target.value
          fill()
        }
        fill()
      }
    }
    async function refresh() {
      if (loading) return
      if (!isLocal()) {
        draw()
        return
      }
      loading = true
      readError = ''
      draw()
      try {
        const data = await get('/api/bh/snapshot', AbortSignal.timeout(15000))
        if (!root.isConnected) return
        snapshot = data
        for (const id of selectedTopics)
          if (!data.sections.topics?.items.some((x) => x.id === id)) selectedTopics.delete(id)
        readError = ''
      } catch (e) {
        if (!root.isConnected) return
        readError = '同步失败 · ' + e.message + (snapshot ? '。当前仍显示上次读取结果。' : '')
      } finally {
        loading = false
        // A late list refresh must not eject the reader from an opened file collection.
        if (root.isConnected && !root.querySelector('.lb-collection')) draw()
      }
    }
    root.onchange = (e) => {
      if (!e.target.hasAttribute('data-choose-topic')) return
      const id = e.target.dataset.chooseTopic
      if (e.target.checked) selectedTopics.add(id)
      else selectedTopics.delete(id)
      const b = root.querySelector('[data-merge-files]')
      b.disabled = !selectedTopics.size
      b.innerHTML = icon('folder-open') + '合并查看产物（' + selectedTopics.size + '）'
    }
    root.onclick = (e) => {
      if (e.target.closest('[data-merge-files]')) {
        const groups = source().items.filter((x) => selectedTopics.has(x.id))
        if (groups.length)
          browseFiles(
            root,
            groups,
            '开题产物 · ' + groups.length + ' 题',
            '仅合看手选任务，不会修改流程归属。',
            draw,
          )
        return
      }
      const kind = e.target.closest('[data-lb-kind]')?.dataset.lbKind
      if (kind) {
        current = kind
        view = 'records'
        filter = ''
        draw()
        return
      }
      if (e.target.closest('[data-lb-readiness]')) {
        view = 'readiness'
        draw()
        return
      }
      if (e.target.closest('[data-lb-refresh]')) return refresh()
      const target = e.target.closest('[data-lb-item]')
      if (target)
        detail(current, target.dataset.lbItem, (mission) => {
          const groups = mission.nodes.map((n) => {
            const job = n.jobId && snapshot.sections.jobs?.items.find((x) => x.id === n.jobId)
            return { title: n.name || n.id, id: job?.topicId || '' }
          })
          Studio.close()
          browseFiles(
            root,
            groups,
            '流程产物 · ' + mission.id,
            '按节点关联的作业和题号归集。缺少关联的节点单独标明。',
            draw,
          )
        })
    }
    draw()
    refresh()
  }
  function row(kind, x) {
    const title = x.title || x.name || x.jobName || x.id
    const sub =
      kind === 'jobs'
        ? [x.kind, x.scope, x.packId].filter(Boolean).join(' · ')
        : kind === 'topics'
          ? [x.packLabel || x.packId, (x.systemIds || []).join('、')].filter(Boolean).join(' · ')
          : kind === 'templates'
            ? [x.source, x.version && 'v' + x.version].filter(Boolean).join(' · ')
            : kind === 'runs'
              ? [x.jobId, x.startedAt && time(x.startedAt)].filter(Boolean).join(' · ')
              : '完成 ' + (x.nodesDone ?? 0) + ' / ' + (x.nodesTotal ?? 0) + ' 个节点'
    const tail = rowTail(kind, x)
    return `<button class="lb-row" data-lb-item="${esc(x.id)}"><span class="badge-ic ${kind === 'topics' ? 'teal' : 'blue'}">${icon(kind === 'jobs' ? 'calendar-clock' : kind === 'runs' ? 'history' : 'workflow', 18)}</span><span class="grow"><b>${esc(title)}</b><small>${esc(x.id)}${sub ? '　' + esc(sub) : ''}</small></span><span class="lb-tail">${x.status ? state(x.status) : esc(tail)}</span>${icon('chevron-right', 16)}</button>`
  }
  function rowTail(kind, x) {
    return kind === 'jobs'
      ? (x.enabled ? '已启用' : '已停用') + (x.schedule ? ' · ' + x.schedule : '')
      : kind === 'topics'
        ? x.contractMissing
          ? '契约缺失'
          : x.contractOk
            ? '契约已登记'
            : '待核对'
        : kind === 'templates'
          ? (x.nodesCount ?? x.nodeCount ?? '—') + ' 个节点'
          : ''
  }
  function readiness(data) {
    const caps = data?.capabilities || {},
      yes = (key) =>
        caps[key]
          ? '<span class="tag green">可读取</span>'
          : '<span class="tag amber">未提供</span>'
    const rows = [
      ['BH 控制台', yes('console'), '核对服务与当前工作区，再读取数据。'],
      [
        '作业、研发任务、执行历史',
        caps.jobs && caps.runs && caps.topics
          ? '<span class="tag green">已接读取</span>'
          : '<span class="tag amber">等待接口</span>',
        '沿用原记录和编号，可打开 BH 原页管理。',
      ],
      [
        '任务产物',
        caps.topics
          ? '<span class="tag blue">按题核对</span>'
          : '<span class="tag amber">等待任务接口</span>',
        '打开任务后分别读取文件索引和正文，逐份核对可读性，保留 Pack 的现有输出位置。',
      ],
      [
        '编排模板',
        yes('templates'),
        caps.templates
          ? '当前服务可读取模板。提交与发布仍需单独接入。'
          : '模板接口未提供。未启用与空列表分别呈现。',
      ],
      [
        '编排实例',
        yes('missions'),
        caps.missions
          ? '当前服务可读取实例。推进与派工仍需单独接入。'
          : '实例接口未提供。接通后可查看实际节点。',
      ],
      [
        '设计器提交真实模板',
        '<span class="tag amber">待适配</span>',
        '本地 steps、资料、公共节点版本需要编译与校验。现接口未知模板会回退，不能直接提交演练 ID。',
      ],
      [
        '可靠派工、重试与验收',
        '<span class="tag amber">待补齐</span>',
        '持久绑定本次作业、执行号和尝试，再核对结果。循环及阶段回执需要服务端实现。',
      ],
      [
        '系统消息',
        '<span class="tag blue">本地能力已有</span>',
        '内外网均走 BH 本地消息池。工作流事件写入尚待接入，当前演练提醒保存在浏览器。',
      ],
    ]
    return `<section class="card lb-readiness"><div class="between wrap"><h2>按当前 BH 能力接入</h2><span class="tag blue">可读取与可执行分别核对</span></div>${rows.map(([name, status, description]) => `<article><div class="between"><b>${name}</b>${status}</div><p>${description}</p></article>`).join('')}<div class="note">此页没有启用模块、注册作业、派工或发送模型消息。真实管理操作沿用 BH 已有页面。点击右上角「演练场景」可试跑示例。</div></section>`
  }
  async function detail(kind, id, onMission) {
    const ticket = ++serial
    const dialog = modal(
      names[kind] + '详情',
      `<div class="lb-detail"><p class="empty">正在读取真实记录…</p></div>`,
      native(kind, id),
      true,
    )
    const target = dialog.querySelector('.lb-detail')
    try {
      const data = await get(
        '/api/bh/detail?kind=' + kind + '&id=' + encodeURIComponent(id),
        AbortSignal.timeout(12000),
      )
      if (ticket !== serial || !target.isConnected) return
      target.innerHTML = `<div class="between wrap"><h3>${esc(data.title || data.name || data.jobName || id)}</h3><span class="tag green">BH 真实记录</span></div>
        <div class="lb-fields">${fields([
          ['编号', data.id || id],
          ['状态', stateNames[data.status] || data.status],
          ['类型', data.kind],
          [
            '是否启用',
            typeof data.enabled === 'boolean' ? (data.enabled ? '已启用' : '已停用') : null,
          ],
          [
            '任务范围',
            data.scope === 'base' ? '底座运维' : data.scope === 'user' ? '用户任务' : null,
          ],
          ['本次尝试', data.attempt || null],
          ['任务包', data.packLabel || data.packId],
          ['所属作业', data.jobId],
          ['研发任务', data.topicId],
          ['开始', data.startedAt && time(data.startedAt)],
          ['结束', data.finishedAt && time(data.finishedAt)],
          ['启动规则', data.schedule],
          ['系统', data.systemIds],
          ['当前进展', data.summary],
          ['下一步', data.next],
          ['模板来源', data.source],
          ['模板版本', data.version],
        ])}</div>
        ${data.brief || data.prompt ? `<details class="fold"><summary>要求与说明</summary><pre>${esc(data.brief || data.prompt)}</pre></details>` : ''}
        ${data.nodes?.length ? `<h3>实际节点</h3><div class="lb-nodes">${data.nodes.map((n) => `<article><div class="between"><b>${esc(n.name || n.title || n.id)}</b>${state(n.status)}</div><small>${esc(n.id)} · ${esc(n.kind || '未提供类型')}${n.pack ? ' · ' + esc(n.pack) : ''}</small>${n.depends?.length ? '<p>依赖　' + esc(n.depends.join('、')) + '</p>' : ''}${n.windowLabel ? '<p>执行时段　' + esc(n.windowLabel) + '</p>' : ''}${n.jobId ? '<p>关联作业　' + esc(n.jobId) + '</p>' : ''}${n.acceptance?.length ? '<details class="fold"><summary>验收要求</summary><pre>' + esc(n.acceptance.join('\n')) + '</pre></details>' : ''}</article>`).join('')}</div><p class="note">按服务端原始状态呈现。执行结束不代表已通过本轮证据验收。</p>` : ''}
        ${kind === 'topics' ? '<section class="lb-files"><h3>本题产物</h3><p>正在读取文件索引…</p></section>' : ''}
        ${data.hasSession ? '<p class="note">此执行记录存在会话绑定。完整会话可从“本机会话”核对查看，消息发送仍需核对目标。</p>' : ''}`
      if (kind === 'missions' && onMission && data.nodes?.length) {
        const open = document.createElement('button')
        open.className = 'btn primary'
        open.textContent = '查看流程产物'
        open.onclick = () => onMission(data)
        target.firstElementChild.append(open)
      }
      if (kind === 'topics') {
        const files = await get(
          '/api/bh/files?topic=' + encodeURIComponent(id),
          AbortSignal.timeout(10000),
        )
        if (ticket !== serial || !target.isConnected) return
        const list = target.querySelector('.lb-files')
        list.innerHTML =
          '<div class="between"><h3>本题产物</h3><small>' +
          files.items.length +
          ' 项</small></div>' +
          files.items
            .map(
              (f, i) =>
                `<button class="pick" data-lb-file="${i}">${icon('file-text', 16)}<span class="grow"><b>${esc(f.name)}</b><small>${esc(f.relativePath || f.path)} · ${f.root === 'output' ? '输出目录' : '题目录'}</small></span>${f.missing ? '<small>缺失</small>' : icon('chevron-right', 14)}</button>`,
            )
            .join('')
        if (!files.items.length) list.innerHTML += '<p class="empty">索引中没有可读取文件</p>'
        list.onclick = (e) => {
          const button = e.target.closest('[data-lb-file]')
          if (button) file(id, files.items[Number(button.dataset.lbFile)], () => detail(kind, id))
        }
      }
    } catch (e) {
      if (target.isConnected) target.innerHTML = '<p class="lb-error">' + esc(e.message) + '</p>'
    }
  }
  async function file(topic, item, back) {
    const ticket = ++serial
    const dialog = modal(
      item.name,
      '<div class="lb-file-view"><p class="empty">正在读取 BH 文件…</p></div>',
      '<button class="btn" id="lb-back-files">返回本题文件</button>',
      true,
    )
    dialog.querySelector('#lb-back-files').onclick = back
    const target = dialog.querySelector('.lb-file-view')
    try {
      const data = await readFile(topic, item)
      if (ticket !== serial || !target.isConnected) return
      target.innerHTML = `<div class="between wrap"><span class="tag green">BH 真实文件</span><small>${esc(item.relativePath || item.path)}</small></div>${data.redacted ? '<p class="note">已隐藏疑似本机路径或凭据。</p>' : ''}<pre>${esc(data.content ?? '此文件没有可显示的文本正文')}</pre>`
    } catch (e) {
      if (target.isConnected) target.innerHTML = '<p class="lb-error">' + esc(e.message) + '</p>'
    }
  }
  globalThis.LiveBH = Object.freeze({ render, detail, isLocal })
})()
