// Session panels are isolated from workflow state. No run can dispatch a real message.
;(() => {
  'use strict'
  const icon = (name, size) => Studio.icon(name, size)
  const esc = (text) => Studio.esc(String(text ?? ''))
  const storage = 'bh-v4-chat'
  const localPreview = location.origin === 'http://127.0.0.1:18877'
  const chats = new Map()
  const drafts = new Map()
  const receipts = new Map()
  const busy = new Set()
  const stamp = () => new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  const button = (action, label, glyph, style = 'small') =>
    `<button type="button" class="btn ${style}" data-chat="${action}">${glyph ? icon(glyph, 15) : ''}${label}</button>`
  const sessionCode = (sid) => `<div class="bhx-code"><code>${esc(sid)}</code>
    <button type="button" title="复制会话编号" aria-label="复制会话编号" data-chat="copy">${icon('copy', 14)}</button></div>`
  function panel(title, body, footer = '') {
    const dialog = Studio.modal(title, `<section class="bhx">${body}</section>`, footer)
    const root = dialog.querySelector('.bhx')
    const actions = new Map()
    const click = (event) => {
      const item = event.target.closest('[data-chat]')
      if (item && !item.disabled) actions.get(item.dataset.chat)?.(item)
    }
    // Studio may reuse a dialog. Handlers belong only to elements of this view.
    root.addEventListener('click', click)
    dialog
      .querySelectorAll('.modal-foot [data-chat]')
      .forEach((item) => item.addEventListener('click', click))
    actions.set('copy', async () => {
      try {
        await navigator.clipboard.writeText(root.querySelector('code').textContent)
        Studio.toast('已复制会话编号')
      } catch {
        Studio.toast('请选中会话编号手动复制')
      }
    })
    return {
      root,
      on: (key, fn) => actions.set(key, fn),
      find: (key) => dialog.querySelector('[data-chat="' + key + '"]'),
    }
  }

  // Only simulated conversations are persisted in this browser.
  try {
    for (const [key, values] of Object.entries(JSON.parse(localStorage.getItem(storage) || '{}'))) {
      if (Array.isArray(values))
        chats.set(
          key,
          values.map((m) => (m.state === 'pending' ? { ...m, state: 'unknown' } : m)),
        )
    }
  } catch {}
  let storageError = false
  function save() {
    try {
      localStorage.setItem(storage, JSON.stringify(Object.fromEntries(chats)))
    } catch {
      if (!storageError) Studio.toast('浏览器存储不可用，本次会话仅在当前页面保留')
      storageError = true
    }
  }
  const states = {
    delivered: ['已送达', 'check-check'],
    pending: ['正在确认', 'clock'],
    failed: ['发送失败', 'circle-alert'],
    unknown: ['回执超时', 'clock'],
  }
  // Each reply stores a planned finish time, not a DOM/subscription handle.
  // A newly opened view can resume a partial reply without dispatching a new turn.
  const streamMs = 1620
  const snippet = (value) =>
    Array.from(value || '')
      .slice(0, 80)
      .join('')
  function answer(n, message) {
    const subject = '「' + n.name + '」'
    const status = Studio.statuses[n.status] || n.status
    const about = '第 ' + n.attempt + ' 次 · ' + status
    const proof = n.evidence ? '已交回「' + n.out + '」。' : '还没有本轮「' + n.out + '」的有效记录。'
    let text, tool, detail
    if (/进度|状态|到哪|卡住|完成了吗|下一步/.test(message)) {
      tool = '读取节点进度'
      detail = about + ' · ' + (n.reason || '当前运行快照')
      text = subject + '目前' + status + '。' + proof + (n.reason ? '\n' + n.reason : '')
    } else if (/验收|检查|条件|标准|用例/.test(message)) {
      tool = '读取验收约定'
      detail = n.out + ' · ' + (n.manual ? '需人工确认' : '自动核验')
      text = subject + '应提交「' + n.out + '」。\n' + n.rule + (n.manual ? '\n核验后还要由负责人确认。' : '')
    } else if (/审批|批准|通过|回退|撤回|重试|跳过|修改节点/.test(message)) {
      tool = '核对可操作范围'
      detail = about
      text = '会话仅用于沟通。请回到节点操作区，核对证据和受影响的步骤后再决定是否调整流程。'
    } else {
      tool = '核对任务范围'
      detail = n.name + ' · ' + (n.pack || '会话任务') + ' · ' + (n.env || '工作区')
      text =
        '收到对' +
        subject +
        '的补充「' +
        snippet(message) +
        '」。\n本轮交付目标是「' +
        n.out +
        '」。若补充内容改变了验收标准，请用「调整节点」更新要求。'
    }
    return { text, tool, detail, started: Date.now(), time: stamp() }
  }
  function assistant(label, reply, index) {
    const streaming = Date.now() - reply.started < streamMs
    return `<article class="bhx-assistant" data-reply="${index}">
      <header>${icon('bot', 15)} ${esc(label)} <small>${esc(reply.time)}</small>
        <span class="bhx-generation" role="status">${streaming ? '生成中' : ''}</span></header>
      <details class="bhx-tool"><summary>${icon('chevron-right', 13)}${icon('check', 13)}${esc(reply.tool)}</summary>
        <div>${esc(reply.detail)}</div></details>
      <p class="bhx-answer">${streaming ? '' : esc(reply.text)}</p>
    </article>`
  }
  function initialHistory(r, n) {
    const time = n.started == null ? '任务交接' : Studio.date(n.started)
    return `<div class="bhx-order"><small>任务交接 · ${esc(time)}</small><p>${esc(n.prompt || r.goal)}</p></div>
      ${assistant(
        n.name,
        {
          time,
          tool: '读取任务与输入',
          detail: '运行 #' + r.id + ' · ' + r.goal,
          text:
            '本次目标是交付「' +
            n.out +
            '」。' +
            (n.manual ? '完成后会等待人工确认。' : '我会按本轮要求核对结果。'),
          started: 0,
        },
        'brief',
      )}`
  }
  function bubble(m, index, actor) {
    const [label, glyph] = states[m.state] || states.unknown
    return `<div class="bhx-sent" data-index="${index}"><p>${esc(m.text)}</p>
      <div class="bhx-receipt ${esc(m.state)}">${esc(m.time)} · ${icon(glyph, 13)} ${label}
      ${m.state === 'failed' ? button('retry', '重试', 'rotate-cw', 'small') : ''}
      ${m.state === 'unknown' ? button('verify', '核对回执', 'refresh-cw', 'small') : ''}
      </div></div>${m.reply && m.state === 'delivered' ? assistant(actor, m.reply, index) : ''}`
  }
  function open(r, n) {
    if (!n?.session) return Studio.toast('还没有会话。节点启动后可进入。')
    const key = n.session
    const messages = chats.get(key) || []
    chats.set(key, messages)
    const { root, on, find } = panel(
      '节点会话',
      `<div class="between bhx-wrap"><div class="row"><b>${esc(n.name)} · 第 ${esc(n.attempt || 1)} 次</b>
        <span class="tag blue">对话演练</span></div>${button('demo-terminal', 'Git Bash 打开', 'terminal')}</div>
      ${sessionCode(key)}
      <div class="bhx-note" hidden></div>
      <div class="bhx-log" role="log" aria-live="off" tabindex="0" aria-label="模拟会话消息"></div>
      <div class="bhx-suggestions">
        ${button('progress', '当前进度', 'activity')}${button('criteria', '验收标准', 'clipboard-check')}
      </div>
      <div class="bhx-compose">
        <textarea aria-label="消息内容" rows="2" placeholder="向${esc(n.name)}补充要求，或询问进度…" maxlength="1200"></textarea>
        <div class="between bhx-wrap"><select aria-label="模拟发送结果" class="bhx-scenario">
          <option value="delivered">模拟正常送达</option><option value="failed">模拟发送失败</option><option value="unknown">模拟回执超时</option>
        </select>${button('send', '发送', 'send', 'primary')}</div>
      </div>
      <div class="bhx-hint">Ctrl + Enter 发送 · 本地模拟回复，聊天不会改变节点验收状态。</div>`,
    )
    const text = root.querySelector('textarea')
    const log = root.querySelector('[role=log]')
    const send = find('send')
    const outcome = root.querySelector('select')
    let timer
    function sync() {
      const loading = messages.some(
        (m) => m.state === 'pending' || (m.reply && Date.now() - m.reply.started < streamMs),
      )
      send.disabled = !text.value.trim() || loading
      for (const button of log.querySelectorAll('[data-chat]')) button.disabled = loading
    }
    function paint() {
      if (!root.isConnected || !root.closest('dialog')?.open) return
      const pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 32
      let active = false
      for (const label of log.querySelectorAll('.bhx-generation:not(:empty)')) {
        const card = label.closest('[data-reply]')
        const reply = messages[Number(card.dataset.reply)].reply
        const ratio = Math.min(1, Math.max(0, (Date.now() - reply.started) / streamMs))
        const chars = Array.from(reply.text)
        const body = card.querySelector('.bhx-answer')
        body.textContent = chars.slice(0, Math.max(1, Math.ceil(chars.length * ratio))).join('')
        body.classList.toggle('streaming', ratio < 1)
        if (ratio === 1) label.textContent = ''
        else active = true
      }
      if (pinned) log.scrollTop = log.scrollHeight
      if (active) timer = setTimeout(paint, 48)
      else sync()
    }
    function render() {
      clearTimeout(timer)
      const expanded = [...log.querySelectorAll('details[open]')].map(
        (el) => el.closest('[data-reply]').dataset.reply,
      )
      log.innerHTML = initialHistory(r, n) + messages.map((m, i) => bubble(m, i, n.name)).join('')
      for (const id of expanded) log.querySelector('[data-reply="' + id + '"] details').open = true
      log.scrollTop = log.scrollHeight
      sync()
      paint()
    }
    log.addEventListener('bhx-delivered', (event) => {
      if (event.detail === key) render()
    })
    text.value = drafts.get(key) || ''
    function deliver(m, expected) {
      const actor = structuredClone(n)
      m.state = 'pending'
      save()
      render()
      setTimeout(() => {
        m.state = expected
        if (expected === 'delivered') m.reply = answer(actor, m.text)
        save()
        document
          .querySelector('dialog[open] .bhx-log')
          ?.dispatchEvent(new CustomEvent('bhx-delivered', { detail: key }))
      }, 420)
    }
    function sendMessage() {
      if (send.disabled || !text.value.trim()) return
      if (n.session !== key) return Studio.toast('节点已重试，请重新进入当前会话')
      const message = { time: stamp(), text: text.value.trim() }
      messages.push(message)
      text.value = ''
      drafts.delete(key)
      deliver(message, outcome.value)
      outcome.selectedIndex = 0
      text.focus()
    }
    function retry(item) {
      const message = messages[Number(item.closest('.bhx-sent').dataset.index)]
      if (n.session !== key) return Studio.toast('会话已变更，请重新进入节点')
      if (message && ['failed', 'unknown'].includes(message.state)) deliver(message, 'delivered')
    }
    text.addEventListener('input', () => {
      drafts.set(key, text.value)
      sync()
    })
    text.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        sendMessage()
      }
    })
    function suggest(question) {
      if (text.value.trim()) return text.focus()
      text.value = question
      text.dispatchEvent(new Event('input'))
      text.focus()
    }
    on('progress', () => suggest('当前进度如何？'))
    on('criteria', () => suggest('本轮有哪些验收标准？'))
    on('retry', retry)
    on('verify', retry) // Simulated lookup only. No duplicate message is appended.
    on('send', sendMessage)
    on('demo-terminal', () => {
      const note = root.querySelector('.bhx-note')
      note.innerHTML =
        '模拟会话没有真实终端。' +
        (localPreview
          ? '从本机运行中选择已绑定的会话。 ' + button('local', '查看本机运行', 'monitor')
          : '请运行同目录的 open-v4.cmd，进入「本机会话」后再打开。')
      note.hidden = false
      note.scrollIntoView({ block: 'nearest' })
    })
    on('local', local)
    render()
  }

  // Every live action requires a ticket issued for the specific run, attempt and session.
  const identity = (row) => JSON.stringify([row.run, row.attempt, row.session])
  async function request(path, payload) {
    const options = { redirect: 'error', signal: AbortSignal.timeout(95000) }
    if (payload)
      Object.assign(options, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-BH-Preview': 'local' },
        body: JSON.stringify(payload),
      })
    const res = await fetch('/api/' + path, options)
    const data = await res.json()
    if (!res.ok && !data.error) throw Error('服务未返回明确结果')
    return data
  }
  async function local() {
    if (!localPreview) {
      panel(
        '本机会话',
        `<div class="bhx-note">此页面仅提供离线演练。访问真实会话需要启动本机预览。</div>
        <ol><li>保持 BH 控制台运行。</li><li>双击原型目录中的 <code>open-v4.cmd</code>。</li>
        <li>在新打开的页面中选择「本机会话」，核对任务和尝试编号。</li></ol>`,
      )
      return
    }
    const { root, on } = panel(
      '本机会话',
      `<div class="between bhx-wrap">
      <span class="bhx-hint">最近 30 条 BH 运行中已绑定的会话</span>${button('refresh', '刷新', 'refresh-cw')}</div>
      <label class="bhx-search">${icon('search', 16)}<input type="search" aria-label="搜索本机运行" placeholder="搜索任务、运行或会话编号"></label>
      <div class="bhx-list" aria-live="polite"><div class="bhx-empty">正在读取本机运行…</div></div>`,
    )
    const list = root.querySelector('.bhx-list'),
      search = root.querySelector('input')
    on('refresh', local)
    try {
      const { rows, error, unavailable } = await request('local-runs')
      if (!root.isConnected) return
      if (error) throw Error(error)
      const draw = () => {
        const query = search.value.trim().toLowerCase()
        const result = rows
          .map((row, i) => {
            if (![row.name, row.run, row.session].join(' ').toLowerCase().includes(query)) return ''
            return `<button type="button" class="bhx-entry" data-index="${i}" data-chat="select">
            <span class="grow"><b>${esc(row.name || row.run)}</b>
              <small>${esc(row.run)} · 第 ${esc(row.attempt)} 次</small></span>
            ${receipts.has(identity(row)) ? '<span class="tag">查看回执</span>' : ''}${icon('chevron-right', 16)}</button>`
          })
          .join('')
        list.innerHTML =
          (unavailable
            ? `<div class="bhx-note">有 ${Number(unavailable)} 条记录暂不可用，请稍后刷新。</div>`
            : '') +
          (result || `<div class="bhx-empty">${query ? '没有匹配的运行' : '暂无已绑定的会话'}</div>`)
      }
      search.addEventListener('input', draw)
      on('select', (item) => live(rows[Number(item.dataset.index)]))
      draw()
    } catch (e) {
      list.textContent = '读取失败，确认 BH 控制台正在运行后刷新。' + e.message
    }
  }
  function live(row) {
    const id = identity(row)
    const { root, on, find } = panel(
      '真实会话',
      `
      <div class="between bhx-wrap">${button('back', '本机会话', 'arrow-left')}${button('terminal', 'Git Bash 打开', 'terminal')}</div>
      <div class="bhx-target"><b>${esc(row.name || row.run)}</b>
        <div class="bhx-hint">${esc(row.run)} · 第 ${esc(row.attempt)} 次</div>${sessionCode(row.session)}</div>
      <div class="bhx-hint" role="status" hidden></div>
      <label class="field">消息内容<textarea placeholder="输入要发给这个会话的消息…" maxlength="1200" rows="4"></textarea></label>
      <div class="bhx-note">这会向真实会话发送指令，可能触发工具调用和文件变更。</div>
      <div class="bhx-feedback" role="status"></div>`,
      button('edit', '返回修改', 'arrow-left', '') + button('confirm', '核对消息', 'send', 'primary'),
    )
    const text = root.querySelector('textarea'),
      confirm = find('confirm'),
      edit = find('edit')
    const feedback = root.querySelector('.bhx-feedback')
    let review = false
    function sync() {
      const receipt = receipts.get(id)
      const locked = busy.has(id) || receipt?.uncertain
      text.readOnly = review || locked
      feedback.textContent = receipt?.message || ''
      feedback.className = 'bhx-feedback ' + (receipt?.tone || '')
      edit.hidden = !review || locked
      confirm.textContent = busy.has(id) ? '正在发送…' : review ? '确认发送到真实会话' : '核对消息'
      confirm.disabled = !!locked || !text.value.trim()
      confirm.classList.toggle('danger', review)
      confirm.classList.toggle('primary', !review)
    }
    root.addEventListener('bhx-status', sync)
    const notify = () =>
      document.querySelectorAll('.bhx').forEach((el) => el.dispatchEvent(new Event('bhx-status')))
    text.addEventListener('input', sync)
    on('back', local)
    on('terminal', async () => {
      const note = root.querySelector('[role=status]')
      note.hidden = false
      note.textContent = '正在核对会话…'
      find('terminal').disabled = true
      try {
        const res = await request('open', { key: row.key })
        note.textContent = res.ok
          ? '已请求 Git Bash 打开会话，请在终端核对。'
          : res.error || '无法确认是否已打开终端。'
      } catch {
        note.textContent = '请检查本机预览服务与终端状态。'
      } finally {
        if (root.isConnected) find('terminal').disabled = false
      }
    })
    on('edit', () => {
      review = false
      sync()
      text.focus()
    })
    on('confirm', async () => {
      if (confirm.disabled || busy.has(id) || receipts.get(id)?.uncertain) return
      if (!review) {
        review = true
        sync()
        return
      }
      const body = text.value.trim()
      if (!body) return
      busy.add(id)
      receipts.set(id, { message: '核对会话后发送，请等待回执。' })
      notify()
      try {
        const { status, error } = await request('send', {
          key: row.key,
          body,
          requestId: crypto.randomUUID(),
        })
        const delivered = status?.startsWith('已送达')
        receipts.set(id, {
          message: error || status || '结果未知，请核对终端。',
          tone: error ? 'failed' : delivered ? 'delivered' : 'unknown',
          uncertain: !error && !delivered,
        })
        if (delivered) text.value = ''
      } catch {
        receipts.set(id, {
          message: '回执未知，请在终端核对，避免重复发送。',
          tone: 'unknown',
          uncertain: true,
        })
      } finally {
        busy.delete(id)
        review = false
        notify()
        if (!root.isConnected) Studio.toast('本机运行的消息状态已更新，可返回查看回执。')
      }
    })
    sync()
  }
  globalThis.Sessions = Object.freeze({ open, local })
})()
