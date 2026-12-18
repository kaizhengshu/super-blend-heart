/**
 * 本地消息的浏览器演练适配器，不向 BH 服务写入演练数据。
 * 内外网正式实现统一复用 BH 本地消息池与原消息入口，不依赖公司级分发。
 * 合并前先读 company-message-merge.md。collect 的待办判据需接工作流已提交事实，
 * 正式消息由本地 BH 后端持久化、去重和记录已读；localStorage 仅保存本浏览器演练。
 * 工作流审批跳转业务详情，不借通用可执行提示词的 accept/execute 代替节点签字。
 */
;(() => {
  'use strict'
  const { esc, icon } = Studio
  const kinds = {
    review: ['待人工确认', 'user-check', 'blue'],
    design: ['详细设计待确认', 'file-check', 'blue'],
    peer: ['等待 AI 复核', 'shield-check', 'blue'],
    hold: ['交接差异待裁定', 'git-branch', 'amber'],
    change: ['变更待审查', 'git-pull-request', 'amber'],
    question: ['节点等待答复', 'message-circle', 'blue'],
    failed: ['执行失败', 'circle-alert', 'red'],
    blocked: ['环境阻塞', 'clock-alert', 'amber'],
    test: ['测试提醒', 'bell', 'blue'],
  }
  const short = (text, limit = 110) => {
    const s = String(text || '')
      .trim()
      .replace(/\s+/g, ' ')
    return s.length > limit ? s.slice(0, limit) + '…' : s
  }
  // Compact local revision only. A workflow integration should prefer a durable source event ID.
  function revision(fields) {
    let h = 2166136261
    for (const ch of JSON.stringify(fields)) h = Math.imul(h ^ ch.codePointAt(0), 16777619)
    return (h >>> 0).toString(36)
  }

  // Pure projection. No I/O, permissions, recipient guesses or workflow mutations here.
  function collect(runs) {
    const rows = new Map()
    for (const r of runs) {
      const nodes = r.template.steps.flatMap((step) => step.nodes)
      const get = (id) => nodes.find((n) => n.id === id)
      function put(n, kind, reason, version) {
        if (!n) return
        const rev = revision([reason, version])
        const key = JSON.stringify([r.id, n.id, n.attempt, kind, rev])
        rows.set(key, {
          key,
          run: r.id,
          node: n.id,
          attempt: n.attempt,
          kind,
          rev,
          goal: short(r.goal, 72),
          name: short(n.name, 52),
          reason: short(reason),
        })
      }
      // Change requests can target a paused or completed run.
      for (const q of r.changeRequests ?? []) {
        if (q.status === 'pending') put(get(q.source), 'change', q.cause, [q.id, q.revision])
      }
      if (['done', 'stopped'].includes(r.status)) continue
      if (r.hold) {
        put(
          get(r.hold.items[0]?.id),
          'hold',
          '并行分支的「' + r.hold.key + '」不一致',
          r.hold.token,
        )
      }
      for (const n of nodes) {
        if (['done', 'skipped'].includes(n.status)) continue
        const questions = n.questions || (n.question ? [n.question] : [])
        for (const q of questions) {
          if (q.id && q.status === 'open')
            put(n, 'question', q.text || '需要补充信息', [q.id, q.revision])
        }
        if (n.status === 'review') {
          const kind = n.designWaiting ? 'design' : n.peerPending ? 'peer' : 'review'
          const detail =
            n.kind === 'human' && kind === 'review'
              ? (n.assignee || '流程发起人') +
                ' · ' +
                (n.prompt || n.rule || '请核对本次产物并记录意见')
              : n.reason
          put(n, kind, detail, [n.designRound, n.designRevision, n.receipt?.head, n.reason])
        } else if (n.status === 'failed' || n.status === 'blocked') put(n, n.status, n.reason)
      }
    }
    return [...rows.values()]
  }

  // Browser demo only. The runtime adapter should reuse BH's local notification pool.
  const key = 'bh-v4-local-notices-v1'
  let memory = null,
    volatile = false
  function read() {
    if (!volatile) {
      try {
        const data = JSON.parse(localStorage.getItem(key))
        memory = data && data.v === 1 && Array.isArray(data.rows) ? data : null
      } catch {
        volatile = true
      }
    }
    return memory || { v: 1, ready: false, desktop: false, rows: [] }
  }
  function write(state) {
    memory = state
    if (!volatile) {
      try {
        localStorage.setItem(key, JSON.stringify(state))
      } catch {
        volatile = true
      }
    }
  }
  function reconcile(notices) {
    const state = read()
    const pending = new Map(notices.map((item) => [item.key, item]))
    const fresh = [],
      active = [],
      history = []
    let changed = !state.ready
    for (const old of state.rows) {
      const current = pending.get(old.key)
      if (current) {
        pending.delete(old.key)
        if (old.resolved || old.name !== current.name || old.goal !== current.goal) changed = true
        active.push({ ...old, ...current, resolved: false })
      } else {
        if (!old.resolved) changed = true
        history.push(old.resolved ? old : { ...old, resolved: true })
      }
    }
    for (const item of pending.values()) {
      fresh.push({ ...item, time: Date.now(), read: false, resolved: false })
    }
    const first = !state.ready
    if (changed || fresh.length) {
      state.ready = true
      state.rows = [...fresh, ...active, ...history.slice(0, 120)]
      write(state)
    }
    return { state, fresh: first ? [] : fresh }
  }
  function markRead(itemKey) {
    const state = read()
    for (const row of state.rows) if (!itemKey || row.key === itemKey) row.read = true
    write(state)
    refresh(state)
  }
  function permission() {
    if (!globalThis.Notification || !globalThis.isSecureContext) return 'unsupported'
    return Notification.permission
  }
  const desktopOn = (state) => state.desktop && permission() === 'granted'
  let feedback = ''
  async function toggleDesktop() {
    try {
      const enable = !desktopOn(read())
      const result =
        enable && permission() === 'default' ? await Notification.requestPermission() : permission()
      const state = read()
      state.desktop = enable && result === 'granted'
      write(state)
      feedback = !enable
        ? '已关闭浏览器提醒，网页提醒仍然可用。'
        : state.desktop
          ? '已开启。页面运行期间可接收本机提醒。'
          : result === 'denied'
            ? '浏览器已拒绝。请在网站设置中允许通知，网页提醒仍可用。'
            : '未取得通知权限，仍可查看网页提醒。'
    } catch {
      feedback = '无法申请浏览器通知权限，仍可查看网页提醒。'
    }
    refresh(read())
  }
  function desktop(item) {
    if (!desktopOn(read())) return
    const fail = () => {
      feedback = '浏览器提醒未能显示，消息仍保留在网页内。'
      Studio.toast(feedback)
      refresh(read())
    }
    try {
      // Keep free text, project names and model replies off the OS lock screen.
      const note = new Notification('BH 演练 · ' + kinds[item.kind][0], {
        body: item.kind === 'test' ? '浏览器提醒已启用' : '打开工作流查看详情',
        tag: 'bh-demo-' + revision(item.key),
      })
      note.onclick = () => {
        note.close()
        window.focus()
        visit(item)
      }
      note.onerror = fail
    } catch {
      fail()
    }
  }
  function reset() {
    memory = null
    feedback = ''
    try {
      localStorage.removeItem(key)
    } catch {}
    document.getElementById('nt-stack')?.replaceChildren()
  }
  const localAdapter = Object.freeze({
    read,
    reconcile,
    markRead,
    toggleDesktop,
    desktop,
    reset,
  })

  let panel,
    filter = 'all'
  function visit(item) {
    if (item.kind === 'test') return open()
    try {
      Flow.assertCurrent()
      const r = Flow.db.runs.find((x) => x.id === item.run)
      if (!r) return Studio.toast('原运行已移除')
      markRead(item.key)
      const node = Flow.all(r).find((n) => n.id === item.node)
      Studio.openRun(r.id, node?.id)
      if (node?.attempt !== item.attempt) Studio.toast('这条提醒属于历史尝试，已定位当前运行')
      else if (Flow.selected() === r && !item.resolved && !document.querySelector('#modal[open]')) {
        if (item.kind === 'change' && r.changeRequests?.some((q) => q.status === 'pending'))
          Studio.jump('deviation')
        if (item.kind === 'hold' && r.hold) Studio.jump('resolve')
      }
    } catch (err) {
      Studio.toast(err.message)
    }
  }
  function symbol(item) {
    const [, glyph, tone] = kinds[item.kind]
    return `<span class="nt-symbol ${item.resolved ? 'done' : tone}">${icon(item.resolved ? 'circle-check' : glyph, 18)}</span>`
  }
  function stack() {
    let target = document.getElementById('nt-stack')
    if (!target) {
      target = document.createElement('div')
      target.id = 'nt-stack'
      target.setAttribute('aria-live', 'polite')
      document.body.append(target)
    }
    return target
  }
  function card(item) {
    const root = stack()
    const el = document.createElement('section')
    el.className = 'nt-float'
    el.dataset.key = item.key
    el.innerHTML = `${symbol(item)}<button class="nt-target"><b>${kinds[item.kind][0]}</b>
      <span>${esc(item.goal ? short(item.goal, 26) : item.name)} · ${esc(item.reason)}</span>
      <small>${item.kind === 'test' ? '打开系统消息' : '查看节点'} ${icon('arrow-right', 13)}</small></button>
      <button class="iconbtn" aria-label="关闭提醒">${icon('x', 15)}</button>`
    el.querySelector('.nt-target').onclick = () => {
      el.remove()
      visit(item)
    }
    el.querySelector('.iconbtn').onclick = () => el.remove()
    root.prepend(el)
    while (root.childElementCount > 3) root.lastElementChild.remove()
    const expire = () => {
      if (!el.isConnected) return
      if (el.matches(':hover,:focus-within') || document.querySelector('#modal[open]'))
        return setTimeout(expire, 1800)
      el.remove()
    }
    setTimeout(expire, 9500)
  }
  function test() {
    if (panel?.isConnected) Studio.close()
    const item = {
      key: 'test',
      kind: 'test',
      name: '网页提醒正常',
      reason: '这是演练，不会改变运行或待办',
    }
    card(item)
    desktop(item)
  }
  const unread = (state) => state.rows.filter((row) => !row.read).length
  function badge(state = read()) {
    const count = unread(state)
    for (const btn of document.querySelectorAll('[data-act="inbox"]')) {
      const text = '系统消息，' + (count ? count + ' 条未读' : '暂无未读')
      if (btn.title === text) continue
      btn.title = text
      btn.setAttribute('aria-label', text)
      btn.innerHTML =
        icon('bell', 18) +
        (count ? `<span class="nt-count">${count > 99 ? '99+' : count}</span>` : '')
    }
    return count
  }
  function rowHTML(item, i) {
    const { name, goal, run, reason, attempt, resolved } = item
    const date = new Date(item.time).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    return `<div class="nt-item ${item.read ? '' : 'nt-new'}">
      <button class="nt-target" data-index="${i}">
        ${symbol(item)}<span class="grow">
          <span class="nt-subject"><b>${kinds[item.kind][0]}</b>
          <span class="nt-state ${resolved ? 'done' : ''}">${resolved ? '已处理' : '待处理'}</span>
          ${!item.read ? '<i aria-label="未读"></i>' : ''}</span>
          <span class="nt-location">#${esc(run)} · ${esc(goal)}　/　${esc(name)} · 第 ${esc(attempt)} 次</span>
          <span class="nt-detail">${esc(reason)}</span>
        </span>
        <span class="nt-end"><time>${esc(date)}</time><small>查看节点 ${icon('arrow-up-right', 13)}</small></span>
      </button>
      ${item.read ? '' : `<button class="nt-mark" data-read="${i}" title="标为已读" aria-label="标为已读">${icon('check', 15)}</button>`}
    </div>`
  }
  function refresh(state) {
    badge(state)
    const pending = new Set(state.rows.filter((r) => !r.resolved && !r.read).map((r) => r.key))
    document.querySelectorAll('.nt-float').forEach((el) => {
      if (el.dataset.key !== 'test' && !pending.has(el.dataset.key)) el.remove()
    })
    if (!panel?.isConnected) return
    const groups = {
      all: ['全部', state.rows],
      unread: ['未读', state.rows.filter((r) => !r.read)],
      todo: ['待处理', state.rows.filter((r) => !r.resolved)],
      read: ['已读', state.rows.filter((r) => r.read)],
    }
    const current = groups[filter][1]
    const selected = panel.contains(document.activeElement) ? document.activeElement.dataset : null
    const scroll = panel.querySelector('.nt-list')?.scrollTop || 0
    panel.innerHTML = `<div class="nt-head">
      <div class="nt-filters">${Object.entries(groups)
        .map(
          ([key, [label, list]]) =>
            `<button data-filter="${key}" aria-pressed="${key === filter}">${label}<small>${list.length}</small></button>`,
        )
        .join('')}</div>
      <button class="nt-all" data-nt="all" ${unread(state) ? '' : 'disabled'}>${icon('check-check', 16)} 全部已读</button>
    </div>
    <div class="nt-list" aria-label="系统消息列表">${
      current.map(rowHTML).join('') ||
      `<div class="nt-empty">${icon('inbox', 26)}暂无${filter === 'all' ? '' : groups[filter][0]}消息</div>`
    }</div>
    <div class="nt-foot">
      <div class="grow"><b>本地消息演练</b><small>内外网均使用 BH 本地消息。已读不代表审批。</small></div>
      <button class="btn small" data-nt="desktop">${icon('bell', 14)}${desktopOn(state) ? '关闭浏览器提醒' : '开启浏览器提醒'}</button>
      <div class="nt-feedback" role="status">${esc(volatile ? '浏览器存储不可用，已读状态仅保留至本页关闭。' : '')}${esc(feedback)}</div>
    </div>`
    const list = panel.querySelector('.nt-list')
    list.scrollTop = scroll
    if (selected?.filter)
      panel.querySelector('[data-filter="' + filter + '"]').focus({ preventScroll: true })
    panel.onclick = (event) => {
      const button = event.target.closest('button')
      if (!button || button.disabled) return
      const { nt, index, read: mark, filter: next } = button.dataset
      if (next) {
        filter = next
        list.scrollTop = 0
        refresh(read())
      } else if (index !== undefined) visit(current[index])
      else if (mark !== undefined) markRead(current[mark].key)
      else if (nt === 'all') markRead()
      else if (nt === 'desktop') toggleDesktop()
    }
  }
  function sync() {
    if (document.body.dataset.source === 'bh') return 0
    try {
      Flow.assertCurrent()
    } catch {
      return badge()
    }
    const { state, fresh } = localAdapter.reconcile(collect(Flow.db.runs))
    refresh(state)
    for (const row of fresh.slice(0, 3).reverse()) {
      card(row)
      localAdapter.desktop(row)
    }
    return unread(state)
  }
  function open() {
    filter = 'all'
    const dialog = Studio.modal('系统消息', '<div class="nt-panel"></div>', '', true)
    dialog
      .querySelector('.modal-title h2')
      .insertAdjacentHTML(
        'afterend',
        `<button class="btn small" style="margin-left:auto" data-nt="test" data-act="testNotice">${icon('bell-dot', 14)} 测试提醒</button>`,
      )
    panel = dialog.querySelector('.nt-panel')
    refresh(read())
  }
  // Only the tab saving a workflow emits reminders. Other tabs mirror read state without replay.
  window.addEventListener('storage', (event) => {
    if (event.key === key) refresh(read())
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh(read())
  })
  window.addEventListener('pageshow', () => refresh(read()))
  Studio.register({ inbox: open, testNotice: test })
  globalThis.Notifications = Object.freeze({
    collect,
    localAdapter,
    sync,
    open,
    badge,
    test,
    reset,
  })
})()
