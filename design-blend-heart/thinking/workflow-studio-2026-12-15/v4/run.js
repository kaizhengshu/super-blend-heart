;(() => {
  'use strict'
  const {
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
    shell,
  } = Studio
  const { db, save, selected, all, settled, active, group } = Flow
  let root,
    focus,
    anchor,
    view,
    inspect,
    large,
    timer,
    ticket,
    autoplay = false
  const node = (r, k) => all(r).find((n) => n.id === k)
  const kind = (n) =>
    n.kind === 'agent' ? n.pack || '会话任务' : n.kind === 'human' ? '人工确认' : '脚本检查'
  const hasReview = (r) => r.changeRequests?.some((x) => x.status === 'pending')
  const complete = (r) => ['done', 'stopped'].includes(r.status)
  const chip = (n) =>
    `<span class="badge-ic ${n.color || 'blue'}">${icon(n.ic || 'bot', 19)}</span>`
  function open(el, nodeId) {
    root = el
    view = 'graph'
    inspect = 'task'
    large = false
    Graph.reset()
    const r = selected()
    // Only an explicit link to a node opens its details. New runs and the home page show the full canvas.
    focus = node(r, nodeId)?.id || null
    anchor = focus || active(r).id
    render(true)
  }
  function header(r) {
    const t = r.template,
      ns = all(r),
      count = ns.filter(settled).length,
      playing = autoplay,
      finished = complete(r)
    const action = { review: '查看待确认项', failed: '处理失败', blocked: '查看阻塞' }[r.status]
    const tabs = [
      ['graph', '流程画布', 'workflow'],
      ['list', '步骤列表', 'list'],
      ['out', '流程产物', 'folder-open'],
      ['log', '运行日志', 'history'],
    ]
    return `<div class="run-top">
      <div class="between run-head wrap">
        <div class="grow">
          <div class="row title-status"><h1 class="cut" title="${esc(r.goal)}">${esc(r.goal)}</h1>${flag(r.status)}</div>
          <div class="meta-line row"><span>#${r.id}</span><i></i>${btn('context', esc(t.name) + ' v' + esc(t.version), 'layers', 'run-name cut', '查看运行参数与版本')}<i></i><span>${count} / ${ns.length} 已完成</span></div>
        </div>
        <div class="row run-controls">
        ${
          finished
            ? btn('again', '再运行一次', 'rotate-cw', 'btn primary')
            : r.hold
              ? btn('resolve', '处理交接差异', 'git-merge', 'btn primary')
              : hasReview(r)
                ? btn('deviation', '审查偏差', 'file-check', 'btn primary')
                : r.paused
                  ? btn('op:resume', '继续运行', 'play', 'btn primary')
                  : btn('op:pause', '暂停', 'pause') +
                    (action
                      ? focus === active(r).id && (view === 'graph' || view === 'list')
                        ? ''
                        : btn('locate', action, 'scan', 'btn primary')
                      : btn(
                          'auto',
                          playing ? '停止演示' : '自动演示',
                          playing ? 'square' : 'play',
                          'btn primary',
                        ))
        }
        ${tool('options', 'ellipsis', '更多操作')}</div>
      </div>
      <div class="between bar-tabs"><div class="row views">${tabs.map(([k, t, i]) => btn('view:' + k, t + (k === 'out' ? ' <em>' + ns.filter((n) => Engine.deliverable(r, n)).length + '</em>' : ''), i, 'view-tab ' + (view === k ? 'on' : ''))).join('')}</div>
       ${finished || r.hold ? `<small class="ended">${date(r.now)}</small>` : btn('clock', date(r.now) + ' ' + icon('chevron-down', 13), 'clock-3', 'clock', '调整模拟时钟 · 北京时间')}</div>
    </div>`
  }
  function list(r) {
    return `<div class="step-list">${r.template.steps
      .map(
        (s, i) => `<div class="step-line">
      <div class="between"><small>${String(i + 1).padStart(2, '0')}　${s.type === 'parallel' ? '并行 · 全部完成后汇合' : s.type === 'loop' ? '验收循环 · 第 ' + s.round + ' / ' + s.limit + ' 轮' : '顺序执行'}</small></div>
      ${s.nodes
        .map(
          (n) => `<div class="row flat-node ${n.id === focus ? 'on' : ''}">
      ${btn('node:' + n.id, chip(n) + '<span class="grow"><b class="cut">' + esc(n.name) + '</b><small>' + esc(kind(n)) + ' · ' + esc(n.window || '全天') + '</small></span>' + flag(n.status), '', 'pick grow')}
      ${n.session ? tool('chat:' + n.id, 'message-circle', '进入会话') : ''}</div>`,
        )
        .join('')}</div>`,
      )
      .join('')}</div>`
  }
  function render(reveal = false) {
    const r = selected(),
      n = node(r, focus) || active(r),
      step = group(r, n)
    const hadDetail = !!root.querySelector('.inspector')
    const prev =
      $('view') && !!focus === hadDetail
        ? { x: $('view').scrollLeft, y: $('view').scrollTop }
        : null
    const oldScroll = root.querySelector('.step-list')?.scrollTop
    const title =
      step.type === 'parallel' ? '并行任务' : step.type === 'loop' ? '验收循环' : '顺序任务'
    const playing =
      r.status === 'running'
        ? all(r).filter((n) => n.status === 'running').length + ' 个节点运行中'
        : statuses[r.status]
    const attention = Flow.attention(r)
    const hint = r.hold
      ? '并行结果需核对'
      : hasReview(r)
        ? '等待审查变更'
        : r.paused
          ? '已暂停派工'
          : attention
            ? attention.node.name + ' · ' + statuses[attention.node.status]
            : r.status === 'waiting'
              ? date(Engine.due(r)) + ' 可启动'
              : playing
    const stage = `<div class="run-stage ${focus ? 'has-detail' : 'overview'} ${large ? 'max' : ''}">
      <section class="board card">
        <div class="board-top between"><div class="row">${icon('activity', 17)}<b class="cut" title="${esc(hint)}">${esc(hint)}</b>${focus || attention ? '' : '<small class="board-hint">点击节点查看详情</small>'}</div>
        <div class="row">${btn('policy', '交接规则', 'shield-check', 'linkbtn policy-btn')}${r.frames?.length > 1 ? btn('replay', '回放', 'history', 'linkbtn') : ''}${complete(r) ? btn('view:out', '查看产物', 'folder-open', 'linkbtn') : r.status === 'waiting' && !r.paused ? btn('op:jump', '快进时钟', 'clock', 'linkbtn') : attention && !r.paused && (!focus || focus !== active(r).id) ? '' : btn('locate', '定位当前', 'scan', 'linkbtn')}</div></div>
        ${view === 'graph' ? Graph.graph(r, focus) : list(r)}
      </section>
      ${
        focus
          ? `<section class="inspector card${hadDetail ? '' : ' entering'}" aria-label="节点详情">
        <div class="ins-top between"><div class="row">${chip(n)}<div class="grow"><h2 class="cut" title="${esc(n.name)}">${esc(n.name)}</h2>
          <small>${title} · 第 ${n.attempt} 次尝试</small></div></div><div class="row ins-tools">${flag(n.status)}${tool('dismissNode', 'x', '关闭节点详情 (Esc)')}</div></div>
        <div class="seg row">${[
          [
            'task',
            n.kind === 'human'
              ? ['done', 'failed'].includes(n.status)
                ? '处理结果'
                : '人工待办'
              : n.kind === 'script'
                ? '脚本详情'
                : '任务详情',
          ],
          ['io', '输入与产物'],
          ['past', n.kind === 'human' ? '审批记录' : '执行记录'],
        ]
          .map(([k, t]) => btn('inspect:' + k, t, '', 'segbtn ' + (inspect === k ? 'on' : '')))
          .join('')}</div>
        <div class="ins-body">${inspect === 'io' ? inputs(r, step, n) : inspect === 'past' ? history(r, step, n) : details(r, step, n)}</div>
        ${commands(r, step, n)}
      </section>
      <button class="ins-backdrop" data-act="dismissBackdrop" tabindex="-1" aria-label="收起详情"></button>`
          : ''
      }</div>`
    root.innerHTML = `<section class="run-shell ${r.paused || r.status === 'stopped' ? 'frozen' : ''}">${header(r)}${view === 'log' ? logPanel(r) : view === 'out' ? '<div class="rd-mount"></div>' : stage}</section>`
    if (location.protocol === 'http:') {
      const url = new URL(location.href)
      url.hash = view === 'out' ? 'delivery/' + r.id : 'run/' + r.id
      if (url.href !== location.href) window.history.replaceState(null, '', url)
    }
    Graph.bind(prev, reveal, anchor)
    if (view === 'out') return OutputCenter.mountRun(root.querySelector('.rd-mount'), r, reports)
    if (view === 'list') {
      const list = root.querySelector('.step-list')
      if (oldScroll) list.scrollTop = oldScroll
      if (reveal) list.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
    }
  }
  const checklist = (n) =>
    (Array.isArray(n.checklist) ? n.checklist : String(n.checklist || '').split('\n'))
      .map((x) => x.trim())
      .filter(Boolean)
  const decisions = (r, n) => (r.humanDecisions || []).filter((item) => item.id === n.id)
  function checkItems(n, mode) {
    const items = checklist(n)
    if (!items.length) return ''
    const fromPanel = root.querySelectorAll('[data-human-check="panel"]')
    return `<div class="human-checks"><h3>核对清单</h3>${items
      .map((item, index) =>
        mode === 'read'
          ? `<div class="row">${icon(n.status === 'done' ? 'circle-check' : 'circle', 15)}${esc(item)}</div>`
          : `<label><input type="checkbox" data-human-check="${mode}" ${mode === 'confirm' && fromPanel[index]?.checked ? 'checked' : ''}>${esc(item)}</label>`,
      )
      .join('')}</div>`
  }
  function materialSummary(r, n) {
    return globalThis.Materials?.summary?.(r, n) || ''
  }
  function humanDetails(r, s, n, adjust) {
    const prev = r.template.steps[r.template.steps.indexOf(s) - 1]
    const files = (prev?.nodes || []).filter((x) => x.status !== 'skipped')
    if (s.type === 'loop' && s.nodes[0] === n && s.nodes[1].evidence) files.push(s.nodes[1])
    const canCheck = n.status === 'review' && !r.paused && !r.hold && !s.escalated && !complete(r)
    const decision = decisions(r, n).findLast((x) => x.attempt === n.attempt)
    const summary = n.status === 'done' ? '已通过' : n.status === 'failed' ? '已退回' : ''
    return `<div>
        <div class="between"><h3>${summary ? '人工处理结果' : '人工待办'}</h3>${adjust}</div>
        ${summary ? `<div class="human-result ${n.status}"><b>${summary}</b> · ${esc(decision?.opinion || n.reason || '已记录')}</div>` : ''}
        <p>${esc(n.prompt)}</p>
      </div>
      <div class="facts">
        <div>${icon('user-round')}负责人或角色<b>${esc(n.assignee || '流程发起人')}</b></div>
        <div>${icon('clock-3')}待办开放时段<b>${esc(n.window || '全天')}</b></div>
      </div>
      <div><h3>审批依据</h3>
        ${
          files.length
            ? files
                .map((x) =>
                  x.receipt
                    ? btn(
                        'proof:' + x.id,
                        `<span class="grow cut">${esc(x.out)}</span>${icon('chevron-right', 14)}`,
                        'file-check',
                        'pick human-file',
                      )
                    : `<p>${esc(x.out)} · 尚未提交</p>`,
                )
                .join('')
            : `<p>${esc(r.context || r.goal)}</p>`
        }
        ${s.type === 'loop' && s.reports.length ? reports(s) : ''}
      </div>
      ${checkItems(n, canCheck ? 'panel' : 'read')}
      <div><h3>放行条件</h3><p>${esc(n.rule)}</p></div>
      <div><h3>结果记录要求</h3><p>${esc(n.out)}${n.evidenceRequired ? ' · 需附办理结果或凭据' : ''}</p>
      ${decision?.evidence ? `<p>放行凭据　${esc(decision.evidence)}</p>` : ''}
      ${n.receipt ? btn('proof:' + n.id, '查看结果记录', 'file-check', 'linkbtn') : ''}</div>`
  }
  function automaticDetails(r, s, n, adjust) {
    const script = n.kind === 'script'
    return `<div><div class="between"><h3>${script ? '脚本检查' : '节点指令'}</h3>${adjust}</div><p>${esc(n.prompt)}</p></div>
      ${
        script
          ? `<div class="script-spec"><small>脚本引用</small><code>${esc(n.scriptRef || '未指定登记 ID')}</code>
        <small>参数</small><code>${esc(n.args || '无')}</code><small>本地演练，不执行命令。</small></div>`
          : ''
      }
      ${n.autonomous ? `<details class="fold"><summary>自主执行 · 不主动提问</summary><p>${esc(Engine.autonomy)}</p><small>策略随本次派工锁定。已设置的确认步骤继续生效。仅作演练。</small></details>` : ''}
      ${gitLine(n)}
      <div class="facts">
       ${script ? '' : `<div>${icon('blocks')}<span>执行方式</span><b>${btn('topic:' + n.id, esc(kind(n)) + icon('chevron-right', 13), '', 'linkbtn', '研发任务与开题')}</b></div>`}
       <div>${icon('clock-3')}<span>启动时段</span><b>${btn('batchJob:' + n.id, esc(n.window?.replace('-', ' – ') || '全天') + icon('chevron-right', 13), '', 'linkbtn', '查看定时任务与调度')}</b></div>
       <div>${icon('cpu')}<span>运行环境</span><b>${esc(n.env || '无要求')} ${r.unavailable.includes(n.env) ? icon('circle-alert') : n.started != null ? icon('circle-check') : ''}</b></div>
       <div>${icon('file-check')}<span>确认方式</span><b>${s.escalated && s.nodes[1] === n ? '人工决定' : n.peerReview ? (n.manual ? 'AI 复核 + 人工' : 'AI 复核') : n.manual ? '人工确认' : n.matt === 'gate' ? '设计后确认' : 'BH 交接检查'}</b></div>
      </div>
      ${n.peerReview ? `<div><h3>另一位 AI 复核 · 模拟</h3><p>${n.peerNote ? esc(n.peerNote) : '独立会话按验收条件检查本轮产物。'}${n.manual ? ' 复核通过后仍需人工确认。' : ''}</p></div>` : ''}
      <div><h3>${script ? '成功判据' : '节点自检要求'} </h3><p>${esc(n.rule)}</p></div>
      ${script ? `<div><h3>结果与日志</h3><small>${n.receipt ? '已收到本轮模拟回执 · ' + statuses[n.status] : '尚无本轮回执'}</small></div>` : ''}
      <div class="out-file row">${icon('file-text', 17)}<div class="grow cut">${esc(n.out)}</div>${n.receipt ? btn('proof:' + n.id, '查看', '', 'linkbtn') : '<small>预期产物</small>'}</div>`
  }
  function details(r, s, n) {
    const due = Engine.due(r, n),
      last = s.reports?.at(-1),
      approved = n.evidence && n.status === 'done'
    const notice =
      r.status === 'stopped'
        ? '已终止，保留停止时的节点状态。'
        : r.hold
          ? '并行交接卡在“' + r.hold.key + '”。请对比各分支的结果，决定使用哪一个。'
          : n.resolution && !approved
            ? '按人工裁定重新交付 · ' + n.resolution
            : r.paused
              ? '流程暂停中。恢复后再继续执行。'
              : n.status === 'waiting' && due !== null
                ? '依赖已满足。本节点将在 ' +
                  date(due) +
                  (n.kind === 'human' ? ' 开放待办。' : ' 启动。')
                : n.kind === 'human' && ['done', 'failed', 'review'].includes(n.status)
                  ? ''
                  : n.reason && !approved
                    ? n.reason
                    : s.type === 'loop' && last && !last.pass && s.phase === 'fix'
                      ? '第 ' + last.round + ' 轮未通过 · ' + last.reason
                      : s.type === 'parallel' && n.status !== 'pending' && !s.nodes.every(settled)
                        ? '已有 ' +
                          s.nodes.filter(settled).length +
                          ' / ' +
                          s.nodes.length +
                          ' 条分支完成，全部通过后汇合。'
                        : ''
    const mutable = r.status !== 'stopped' && !s.escalated && !r.hold && !hasReview(r)
    const adjust = mutable ? btn('adjust', '调整节点', 'pencil', 'linkbtn') : ''
    return `<div class="reading">
      ${n.matt && !r.hold ? Policy.ribbon(n) : ''}
      ${notice && (!n.matt || n.status !== 'running' || n.resolution || r.hold || r.paused || r.status === 'stopped') ? `<div class="ins-hint ${r.hold ? 'review' : n.status}">${icon(s.type === 'parallel' ? 'git-merge' : 'info', 15)}<span>${esc(notice)}</span></div>` : ''}
      ${Rework.current(r, n)}
      ${n.kind === 'human' ? humanDetails(r, s, n, adjust) : automaticDetails(r, s, n, adjust)}
      ${materialSummary(r, n)}
      ${n.agreement ? '<div class="between"><small>并行交接约定</small><b>' + esc(n.resolution || n.agreement) + '</b></div>' : ''}
      <div class="between"><small>${n.ref ? '公共节点 · v' + esc(n.version) + ' 已锁定' : '个人节点 · 独立维护'}</small>${n.started != null && mutable ? btn('confirm:rewind', '从这里重跑', 'rotate-ccw', 'linkbtn') : ''}</div>
    </div>`
  }
  const instructions = (r) =>
    r.instructions
      ? `<div class="run-instructions"><h3>本次执行要求</h3><p>${esc(r.instructions)}</p></div>`
      : ''
  function inputs(r, s, n) {
    const index = r.template.steps.indexOf(s),
      prev = r.template.steps[index - 1]
    const input =
      s.type === 'loop' && n === s.nodes[1]
        ? '本轮失败报告'
        : s.type === 'loop' && s.round > 1
          ? '最新修复记录'
          : '上游交接'
    return `<div class="reading"><div><h3>原始需求</h3><p>${esc(r.context || r.goal)}</p><small>${esc(r.systems || '未限定系统')}</small></div>
      ${instructions(r)}${Rework.current(r, n, true)}
      ${
        input === '上游交接'
          ? prev
            ? `<div><h3>上游交接</h3>${prev.nodes
                .filter((x) => x.status !== 'skipped')
                .map((x) =>
                  btn(
                    'node:' + x.id,
                    `<span class="grow cut">${esc(x.out)}</span>${flag(x.status)}`,
                    'file-check',
                    'pick',
                  ),
                )
                .join('')}</div>`
            : ''
          : `<div><h3>${input}</h3><p>${esc(s.reports.at(-1)?.reason || '尚无记录')}</p></div>`
      }
      ${materialSummary(r, n)}
      <div><h3>${n.kind === 'human' ? '结果记录要求' : n.kind === 'script' ? '结果与日志' : '预期产物'}</h3><p>${esc(n.out)}</p></div>
      ${n.receipt ? btn('proof:' + n.id, '核对本轮证据', 'file-check') : `<div class="note">本次尝试尚未交回有效证据。旧尝试的产物只供追溯。</div>`}
      ${s.type === 'loop' ? reports(s) : ''}</div>`
  }
  function reports(s) {
    return s.reports.length
      ? `<div><h3>逐轮验收</h3>${s.reports.map((x) => `<p class="report"><span class="tag ${x.pass ? 'green' : 'red'}">第 ${x.round} 轮</span> ${esc(x.reason)}</p>`).join('')}</div>`
      : ''
  }
  const logLines = (events) =>
    `<div class="log-lines">${
      [...events]
        .reverse()
        .map((e) => `<div><time>${date(e.time)}</time><span>${esc(e.text)}</span></div>`)
        .join('') || '<p class="muted">尚未执行</p>'
    }</div>`
  function history(r, s, n) {
    const human = decisions(r, n)
      .reverse()
      .map(
        (d) =>
          `<section class="human-record"><div class="between"><h3>${d.decision === 'approve' ? '确认通过' : '已退回'} · 第 ${d.attempt} 次</h3>
       <small>${date(d.time)}</small></div><small>指定负责人 · ${esc(d.assignee)}</small>
       <p>${esc(d.opinion || '未附意见')}</p>
       ${d.evidence ? `<p>放行凭据　${esc(d.evidence)}</p>` : ''}
       ${d.checklist.map((x) => `<div class="row">${icon('circle-check', 15)}${esc(x)}</div>`).join('')}
       <small>本地演练，未验证处理人身份</small></section>`,
      )
      .join('')
    return `<div class="reading">${human}${Rework.history(r, n)}${Rework.edits(r, n)}${s.type === 'loop' ? reports(s) : ''}${logLines(r.events.filter((e) => e.nodeId === n.id))}
      ${r.attempts.map((x, i) => (x.id === n.id ? btn('old:' + i, '第 ' + x.attempt + ' 次 · 历史快照', 'archive', 'pick') : '')).join('')}</div>`
  }
  function commands(r, s, n) {
    const op = (k, t, i, cls = 'btn primary') => btn('op:' + k, t, i, cls)
    let buttons = ''
    if (r.status === 'stopped') buttons = btn('again', '重新发起', 'play')
    else if (r.hold) buttons = btn('resolve', '对比交接差异', 'git-merge', 'btn primary')
    else if (hasReview(r)) buttons = btn('deviation', '审查偏差', 'file-check', 'btn primary')
    else if (r.paused) buttons = op('resume', '继续运行', 'play')
    else if (n.designWaiting)
      buttons =
        btn('confirm:designBack', '退回设计') +
        btn('confirm:designPass', '确认设计', 'check', 'btn primary')
    else if (n.peerPending)
      buttons =
        btn('confirm:peerReject', '模拟退回') +
        btn('confirm:peerPass', '模拟通过', 'shield-check', 'btn primary')
    else if (n.status === 'review' && s.escalated)
      buttons =
        btn('confirm:stop', '终止', '', 'btn danger') +
        btn('confirm:extend', '人工追加一轮', 'plus', 'btn primary')
    else if (n.status === 'review')
      buttons =
        (s.type === 'loop' && s.nodes[0] === n
          ? btn('confirm:red', '退回修复')
          : btn('confirm:reject', '退回', '', 'btn')) +
        btn('confirm:approve', '确认通过', 'check', 'btn primary')
    else if (n.status === 'blocked') buttons = op('recover', '模拟恢复并复检', 'refresh-cw')
    else if (n.status === 'failed')
      buttons =
        n.kind === 'agent'
          ? btn('confirm:retry', '附意见重试') +
            op('retry', Rework.recent(r, n) ? '沿用意见重试' : '原样重试', 'rotate-cw')
          : op('retry', n.kind === 'human' ? '重新提交确认' : '重试此节点', 'rotate-cw')
    else if (n.status === 'running') {
      const check = s.type === 'loop' && s.nodes[0] === n
      buttons =
        (check ? btn('red', '不通过', '', 'btn danger') : '') +
        op(
          n.matt === 'gate' && n.phaseIndex === 1 ? 'milestone' : 'finish',
          n.matt === 'gate'
            ? ['交回详细设计', '交回实现', '交回单测结果'][n.phaseIndex || 0]
            : check
              ? '通过验收'
              : s.type === 'loop'
                ? '修复完成'
                : '模拟完成',
          'check',
        ) +
        tool('fault', 'ellipsis', '模拟异常')
    } else if (n.status === 'waiting')
      buttons = op('jump', '快进至 ' + time(Engine.due(r, n)), 'skip-forward')
    else if (r.status === 'done') buttons = btn('view:out', '检查交付物', 'package', 'btn primary')
    else buttons = btn('locate', '定位当前步骤', 'scan')
    return `<div class="ins-actions row">${n.session ? btn('chat:' + n.id, '会话', 'message-circle', 'btn', '进入节点会话') : ''}${buttons}</div>`
  }
  function logPanel(r) {
    return `<div class="card log-page"><div class="between"><h2>运行日志</h2><div class="row">${r.frames?.length ? btn('replay', '回放', 'history') : ''}${btn('export', '导出记录', 'download')}</div></div>${logLines(r.events)}</div>`
  }
  function stop() {
    clearTimeout(timer)
    if (autoplay) {
      autoplay = false
      if (root?.querySelector('.run-shell')) render()
    }
  }
  function act(op, id = focus, value) {
    const r = selected()
    const n = node(r, id)
    if (op === 'jump') {
      op = 'clock'
      value = Engine.due(
        r,
        !autoplay && !$('modal').open && n?.status === 'waiting' ? n : undefined,
      )
    }
    Flow.assertCurrent()
    if (hasReview(r) && op === 'resume') return Studio.jump('deviation')
    const decision =
      n?.kind === 'human' && ['approve', 'reject', 'red'].includes(op)
        ? {
            id,
            attempt: n.attempt,
            time: r.now,
            decision: op,
            opinion: typeof value === 'string' ? value : value?.reason || '',
            evidence: value?.evidence || '',
            assignee: n.assignee || '流程发起人',
            checklist: op === 'approve' ? checklist(n) : [],
          }
        : null
    const rework = Rework.prepare(r, n, op, value)
    const changes = op === 'edit' ? Rework.diff(n, value) : null
    Engine.act(r, op, id, rework?.command ?? value)
    rework?.record()
    if (changes?.length) (r.nodeEdits ??= []).push({ id, time: r.now, attempt: n.attempt, changes })
    if (decision) (r.humanDecisions ??= []).push(decision)
    if (op === 'edit') r.customized = true
    save()
    close()
    shell()
    anchor = (
      [
        'pause',
        'resume',
        'fail',
        'retry',
        'block',
        'recover',
        'reject',
        'edit',
        'rewind',
        'milestone',
        'designPass',
        'designBack',
        'peerPass',
        'peerReject',
      ].includes(op) && n
        ? n
        : active(r)
    ).id
    const waitingDesign = (op === 'finish' || op === 'milestone') && n?.designWaiting
    if (waitingDesign) anchor = n.id
    if (focus) focus = anchor
    inspect = 'task'
    render(true)
    if (waitingDesign) confirm('designPass')
  }
  function tick() {
    if (!autoplay) return
    const r = selected(),
      n = active(r),
      s = group(r, n)
    try {
      if (r.status === 'waiting') act('jump')
      else if (r.status === 'running') {
        const red = s.type === 'loop' && s.round === 1 && s.nodes[0] === n
        if (red) act('red', n.id, '边界用例未通过，需补充异常处理。')
        else act('finish', n.id)
      }
    } catch (e) {
      stop()
      return fail(e)
    }
    if (!['running', 'waiting'].includes(r.status)) {
      stop()
      toast(r.status === 'done' ? '演练完成，可以核对交付物' : '演示已停下，请处理当前节点')
    } else timer = setTimeout(tick, 1900)
  }
  function auto() {
    if (autoplay) return stop()
    const r = selected()
    if (!['running', 'waiting'].includes(r.status)) {
      locate()
      return toast('请先处理当前节点，自动演示不会代替人工确认')
    }
    autoplay = true
    view = 'graph'
    if (focus) Graph.reset()
    focus = null
    anchor = active(r).id
    inspect = 'task'
    render(true)
    timer = setTimeout(tick, 1450)
  }
  function locate() {
    const r = selected()
    choose((Flow.attention(r)?.node || active(r)).id, true)
  }
  function choose(id, locating = false) {
    stop()
    if (!locating && focus === id) return dismissNode()
    if (!focus) Graph.reset()
    focus = anchor = id
    inspect = 'task'
    if (!['list', 'graph'].includes(view)) view = 'graph'
    render(true)
    root.querySelector('.ins-tools button')?.focus({ preventScroll: true })
  }
  function dismissNode() {
    if (!focus) return
    anchor = focus
    focus = null
    Graph.reset()
    render(true)
    const buttons = root.querySelectorAll('.board [data-act^="node:"]')
    Array.from(buttons)
      .find((b) => b.dataset.act === 'node:' + anchor)
      ?.focus({ preventScroll: true })
  }
  function edit() {
    const r = selected(),
      n = node(r, focus)
    const basis = reviewTicket(r, n)
    const changed = Engine.affected(r, n.id)
      .map((id) => node(r, id))
      .filter((x) => x.started != null)
    const dlg = modal(
      '调整节点 · ' + n.name,
      `<div class="note">${r.template.builtin ? '修改后转为本次个人副本，公司模板保持不变。' : '仅影响当前运行，模板保持不变。'}修改执行内容将解除公共引用。</div>
      <div class="form-stack">${changed.length ? `<div class="ins-hint waiting">${icon('rotate-ccw', 16)}<span>将重跑 ${changed.length} 个节点　${changed.map((x) => esc(x.name)).join('、')}。保留无关分支，改动自动记入节点历史。</span></div>` : ''}${Designer.fields(
        n,
        true,
        r.template.steps.some((s) => s.type === 'parallel' && s.nodes.includes(n)),
      )}</div>`,
      btn('close', '取消') +
        '<button id="apply" class="btn primary">' +
        (changed.length ? '应用并重跑 ' + changed.length + ' 个节点' : '应用调整') +
        '</button>',
    )
    $('apply').onclick = async (e) => {
      const apply = e.currentTarget
      try {
        const change = Designer.read(dlg, n)
        if (!Rework.diff(n, change).length) throw Error('尚未修改节点')
        const refs = [
          ...(change.materials || []),
          ...(change.instructionRef ? [change.instructionRef] : []),
        ]
        if (refs.length) {
          apply.disabled = true
          await Materials.validate(refs)
          if (!apply.isConnected || !dlg.open) return
          if (JSON.stringify(Designer.read(dlg, n)) !== JSON.stringify(change))
            throw Error('输入文件或配置已变化，请重新提交')
        }
        if (selected() !== r || basis !== reviewTicket(r, n))
          throw Error('运行状态已变化，请重新调整')
        delete change.rework // The previous attempt's correction is never part of node configuration.
        act('edit', n.id, change)
        toast('已调整个人运行，原模板未改变')
      } catch (e) {
        fail(e)
      } finally {
        apply.disabled = false
      }
    }
  }
  const reviewTicket = (r, n) => JSON.stringify([r.id, n, r.events.length])
  function confirm(op) {
    const r = selected(),
      n = node(r, focus || anchor) || active(r)
    ticket = reviewTicket(r, n)
    if (op === 'designPass' || op === 'designBack') {
      modal(
        '确认详细设计 · ' + n.name,
        `<div class="form-stack">
        <div class="between"><span class="tag amber">等待批准</span><small>第 ${n.attempt} 次 · 实现尚未开始</small></div>
        ${Policy.designProof(n)}
        <div class="pk-refs"><small>研发任务</small><code>${esc(Topics.link(r, n))}</code><small>会话</small><code>${esc(n.session)}</code></div>
        <label class="field">处理意见（必填）<textarea id="reason" rows="3" maxlength="400" placeholder="填写通过依据或需修订的内容"></textarea></label></div>`,
        btn('close', '稍后') +
          btn('commit:designBack', '退回设计') +
          btn('commit:designPass', '确认并继续', 'check', 'btn primary'),
      )
      return
    }
    const title = {
      peerPass: '模拟 AI 复核通过',
      peerReject: '模拟 AI 复核退回',
      red: '退回修复',
      reject: '退回修改',
      approve: '确认通过',
      extend: '追加一轮',
      stop: '终止运行',
      rewind: '回退重跑',
      retry: '附意见重试',
    }[op]
    const withNote = Rework.supports(r, n, op)
    const human = n.kind === 'human' && ['approve', 'reject', 'red'].includes(op)
    const required = op !== 'approve'
    const scope =
      op === 'rewind'
        ? Engine.affected(r, n.id)
            .map((k) => esc(node(r, k).name))
            .join('、')
        : ''
    const hint =
      {
        stop: '终止后将停止派工并保留记录，无法直接恢复。',
        extend: '仅增加一次修复与验收机会，需重新提交证据。',
        rewind:
          '保留历史尝试，不会撤销外部代码和数据。' +
          (n.kind === 'human'
            ? '重跑说明仅留档，重新开放人工待办。'
            : n.kind === 'script'
              ? '重跑说明仅留档，不修改脚本参数。'
              : ''),
        retry:
          '仅重试当前节点，保留其他分支的结果。' + (n.reason ? '上次未通过 · ' + n.reason : ''),
      }[op] || (withNote ? '' : n.rule)
    const confirmDialog = modal(
      title,
      `<div class="form-stack"><h3>${esc(op === 'stop' ? r.goal : n.name)}</h3>${hint ? '<p class="muted">' + esc(hint) + '</p>' : ''}
      ${op.startsWith('peer') ? '<p class="note">另一位 AI 使用独立会话，对照验收条件检查「' + esc(n.out) + '」。这里只模拟复核意见，不会调用模型或代替人工签字。</p>' : ''}
      ${scope ? '<p class="note">需重新验收　' + scope + '</p>' : ''}
      ${op === 'approve' ? `<p class="note">${esc(n.prompt)}</p><small>${esc(n.out)} · 第 ${n.attempt} 次。确认后按下一步的时间窗派工。</small>` : ''}
      ${human && op === 'approve' ? checkItems(n, 'confirm') : ''}
      ${human ? `<small>指定负责人 · ${esc(n.assignee || '流程发起人')}　仅作分配演练，未验证身份。</small>` : ''}
      ${human && op === 'approve' && n.evidenceRequired ? '<label class="field">办理结果或凭据（必填）<input id="human-evidence" maxlength="400" placeholder="例如评审纪要编号、验收结论"></label>' : ''}
      ${
        withNote
          ? Rework.form(r, n, op)
          : `<label class="field">${human ? (op === 'approve' ? '通过意见' : '退回原因') : op === 'rewind' ? '重跑说明' : '处理意见'}${required ? '（必填）' : '（可选）'}<textarea rows="3" id="reason" maxlength="400"></textarea></label>`
      }</div>`,
      btn('close', '取消') +
        btn('commit:' + op, title, '', 'btn ' + (op === 'stop' ? 'danger' : 'primary')),
    )
    if (withNote) Rework.bind(confirmDialog, n)
    confirmDialog.querySelector('.form-stack').oninput = () => {
      confirmDialog.querySelector('.form-error').textContent = ''
    }
  }
  function gitLine(n, history = false) {
    const b = n.binding
    if (!b?.repo)
      return n.repo && n.kind !== 'human'
        ? '<small>目标仓库 · ' + esc(n.repo) + '　未绑定工作分支</small>'
        : ''
    if (history)
      return (
        '<p class="note">仓库 ' +
        esc(b.repo) +
        ' · ' +
        esc(b.branch) +
        ' → ' +
        esc(b.target) +
        '<br>实际交回 ' +
        esc(n.receipt?.branch || '—') +
        ' · ' +
        esc(n.receipt?.head || '—') +
        '</p>'
      )
    const diff = n.receipt && n.receipt.branch !== b.branch
    return btn(
      'git:' + n.id,
      '<span class="grow cut">' +
        esc(b.repo) +
        '　' +
        esc(b.branch) +
        '</span><small>' +
        (diff ? '分支不符' : n.receipt?.head ? esc(n.receipt.head) : '→ ' + esc(b.target)) +
        '</small>' +
        icon('chevron-right', 14),
      'git-branch',
      'branch-ref row ' + (diff ? 'mismatch' : ''),
      '查看模拟 Git 分支与证据',
    )
  }
  function gitDialog(n) {
    const b = n.binding,
      a = n.receipt
    const field = (title, value) =>
      '<div class="between"><small>' +
      title +
      '</small><code>' +
      esc(value || '尚未交回') +
      '</code></div>'
    const mismatch = a && a.branch !== b.branch
    modal(
      'Git 交接 · ' + n.name,
      `<div class="form-stack">
      <p class="note">演练数据 · 不读取或修改真实 Git 仓库。每次尝试独立绑定工作分支，交接按提交核对。</p>
      <h3>派工时锁定</h3>
      ${field('仓库 / 系统 ID', b.repo)}${field('工作分支', b.branch)}${field('目标分支', b.target)}${field('基线提交', b.base)}
      <h3>节点交回</h3>
      ${field('实际分支', a?.branch)}${field('提交', a?.head)}
      ${mismatch ? '<div class="note mismatch">节点自检通过，但实际分支不属于本次派工，BH 已拒绝交接。核对工作区后重试。</div>' : ''}
      <small>流程助手在多路变更冲突时提供建议。交接通过不会自动合并到目标分支。</small>
      </div>`,
      btn('close', '关闭') +
        (a ? btn('proof:' + n.id, '核对证据', 'shield-check', 'btn primary') : ''),
    )
  }
  function proof(n, historical = false) {
    Artifacts.open(selected(), n, historical)
  }
  function context() {
    const r = selected()
    modal(
      '运行参数与版本',
      `<div class="form-stack"><h3>${esc(r.template.name)} v${esc(r.template.version)}</h3><p>${esc(r.context || r.goal)}</p><small>系统 ID　${esc(r.systems || '未指定')}</small>
      ${instructions(r)}<p class="note">启动时锁定下列版本。公共节点更新后，下一次从模板发起时生效。</p>
      ${r.parentRunId ? '<p class="note">需求版本 v' + (r.requirementVersion || 1) + ' · 来源运行 #' + esc(r.parentRunId) + ' · 变更单 ' + esc(r.parentChangeId) + '</p>' : ''}
      ${all(r)
        .map(
          (n) =>
            `<div class="between"><b>${esc(n.name)}</b><small>${esc(kind(n))} · ${n.ref ? 'v' + esc(n.version) : '独立维护'}</small></div>`,
        )
        .join('')}</div>`,
      btn('close', '关闭'),
    )
  }
  function clock() {
    const r = selected(),
      due = Engine.due(r)
    modal(
      '调整模拟时钟',
      `<div class="form-stack"><div class="note">当前为北京时间 ${date(r.now)}。跨过窗口不会自动补跑，已开始的节点不受结束时刻影响。</div>
      <label class="field">日期<select id="day"><option value="0">当天</option><option value="1">下一天</option></select></label>
      <label class="field">时间<input id="when" type="time" value="${time(r.now)}"></label></div>`,
      (due !== null ? btn('op:jump', '跳到 ' + date(due)) : '') +
        btn('applyClock', '确定', '', 'btn primary'),
    )
  }
  function copyTemplate() {
    const r = selected()
    return {
      ...Flow.personal(r.template),
      steps: r.template.steps.map((s) => ({
        id: s.id,
        type: s.type,
        ...(s.type === 'loop' ? { limit: s.baseLimit } : {}),
        nodes: s.nodes.map(
          ({
            status,
            attempt,
            evidence,
            reason,
            session,
            started,
            receipt,
            binding,
            rework,
            peerPending,
            peerResult,
            peerNote,
            phaseIndex,
            designRound,
            designRevision,
            designFeedback,
            designWaiting,
            designAccepted,
            resolution,
            ...n
          }) => n,
        ),
      })),
    }
  }
  function again() {
    const r = selected()
    const t = r.customized
      ? null
      : Flow.templates().find((t) => t.id === r.template.id && t.version === r.template.version)
    Studio.plan(t || { ...copyTemplate(), isCopy: true }, {
      goal: r.context || r.goal,
      systems: r.systems,
      requestId: r.requestId || r.id,
      originalGoal: r.context || r.goal,
      instructions: r.instructions || '',
      originalInstructions: r.instructions || '',
      originalSystems: r.systems || '',
      inputRefs: structuredClone(r.inputRefs || []),
      originalInputRefs: JSON.stringify(r.inputRefs || []),
    })
  }

  function replay() {
    const source = selected(),
      frames = source.frames
    let index = 0,
      interval
    const dlg = modal(
      '执行回放 · #' + source.id,
      `<div id="trace"></div>
      <div class="trace-text" role="status"></div>
      <input id="trace-range" aria-label="选择运行快照" type="range" min="0" max="${frames.length - 1}" value="0">
      <div class="row trace-controls"><button class="btn" id="trace-play"></button>
      <button class="iconbtn" id="trace-prev" aria-label="上一步">${icon('skip-back')}</button>
      <button class="iconbtn" id="trace-next" aria-label="下一步">${icon('skip-forward')}</button>
      <small class="grow">仅回看，不重跑</small><small id="trace-count"></small></div>`,
      '',
      true,
    )
    const area = $('trace'),
      slider = $('trace-range'),
      play = $('trace-play'),
      prev = $('trace-prev'),
      next = $('trace-next')
    function pause() {
      clearInterval(interval)
      interval = null
      play.innerHTML = icon('play') + '播放'
    }
    function draw() {
      if (!area.isConnected || !dlg.open) return pause()
      const f = frames[index],
        past = { template: structuredClone(source.template), paused: true, status: f.status }
      all(past).forEach((n, i) => {
        const [status, attempt, name, ic, color, phaseIndex] = f.tasks[i]
        Object.assign(n, {
          status,
          attempt,
          name,
          ic,
          color,
          phaseIndex,
          designWaiting: false,
          peerPending: false,
          session: '',
        })
      })
      past.template.steps.forEach((s, i) => {
        if (f.loops[i]) [s.round, s.limit] = f.loops[i]
      })
      area.innerHTML = Graph.graph(past, f.id, 'trace-')
      area.querySelectorAll('button').forEach((el) => (el.disabled = true))
      const v = $('trace-view'),
        d = $('trace-diagram'),
        b = $('trace-bounds')
      d.querySelectorAll('button').forEach((x) => (x.style.opacity = 1))
      const scale = Math.min(
        1.15,
        Math.max(
          0.72,
          Math.min((v.clientWidth - 6) / d.offsetWidth, (v.clientHeight - 8) / d.offsetHeight),
        ),
      )
      d.style.transform = 'scale(' + scale + ')'
      b.style.cssText =
        'width:' + d.offsetWidth * scale + 'px;height:' + d.offsetHeight * scale + 'px'
      const chosen = d.querySelector('.picked')
      if (chosen) {
        v.scrollTop = chosen.offsetTop * scale - v.clientHeight * 0.4
        v.scrollLeft = chosen.offsetLeft * scale - v.clientWidth * 0.35
      }
      dlg.querySelector('.trace-text').textContent = date(f.time) + '　' + f.action
      slider.value = index
      prev.disabled = index === 0
      next.disabled = index === frames.length - 1
      $('trace-count').textContent = index + 1 + ' / ' + frames.length
      if (next.disabled) pause()
    }
    slider.oninput = () => {
      pause()
      index = Number(slider.value)
      draw()
    }
    prev.onclick = () => {
      pause()
      index--
      draw()
    }
    next.onclick = () => {
      pause()
      index++
      draw()
    }
    play.onclick = () => {
      if (interval) return pause()
      if (index === frames.length - 1) {
        index = 0
        draw()
      }
      play.innerHTML = icon('pause') + '暂停'
      interval = setInterval(() => {
        index++
        draw()
      }, 1150)
    }
    dlg.addEventListener('close', pause, { once: true })
    pause()
    draw()
  }
  function inject(fault) {
    const r = selected()
    act('finish', focus, { receipt: { ...Engine.sample(r, node(r, focus)), ...fault } })
  }
  function download() {
    const r = selected()
    const report = [
      '# ' + r.goal,
      'BH 工作流演练 #' + r.id + ' · ' + statuses[r.status],
      '本地模拟，未经真实项目验证。',
      r.context || '',
      ...(r.instructions ? ['## 本次执行要求', r.instructions] : []),
      r.template.name + ' v' + r.template.version,
      '## 节点与产物',
      ...all(r).map((n) =>
        [
          n.name,
          '第 ' + n.attempt + ' 次',
          statuses[n.status],
          Engine.deliverable(r, n) ? n.out : '未交付',
          ...(n.peerReview
            ? [
                'AI 复核（模拟）' +
                  (n.peerResult === 'pass'
                    ? '通过'
                    : n.peerResult === 'reject'
                      ? '退回'
                      : '未完成'),
                n.peerNote || '',
              ]
            : []),
          n.ref ? 'v' + n.version : '个人',
          n.binding?.repo
            ? [
                n.binding.repo,
                n.binding.branch,
                '→',
                n.binding.target,
                '基线',
                n.binding.base,
                '收到',
                n.receipt?.branch || '—',
                n.receipt?.head || '—',
              ].join(' ')
            : '',
        ].join(' · '),
      ),
      '## 变更审查',
      ...(r.changeRequests || []).flatMap((q) => [
        q.id + ' · ' + q.status + ' · ' + q.kind,
        '来源节点 ' + q.source + ' · 变更摘要 ' + q.cause,
        '期望 ' + q.expected + ' · 实际 ' + q.actual,
        '审查 ' + (q.opinion || '待审查') + ' · 目标运行 ' + (q.targetRunId || r.id),
      ]),
      ...(r.humanDecisions?.length ? ['## 人工处理记录（演练，未核验身份）'] : []),
      ...(r.humanDecisions || []).map((d) =>
        [
          date(d.time),
          d.id,
          '第 ' + d.attempt + ' 次',
          d.decision === 'approve' ? '通过' : '退回',
          '指定负责人 ' + d.assignee,
          d.opinion,
          d.evidence && '凭据 ' + d.evidence,
          d.checklist.length && '已核对 ' + d.checklist.join('、'),
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      '## 事件',
      ...r.events.map((e) => date(e.time) + '　' + e.text),
    ]
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([report.join('\n\n')], { type: 'text/markdown;charset=utf-8' }),
    )
    a.download = 'BH-' + r.id + '-演练报告.md'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 3000)
  }
  register({
    replay,
    'ai-run-edit': () => {
      const r = selected()
      const t = Flow.templates().find((x) => x.id === r.template.id)
      FlowEdit.open(t && !r.customized ? t : copyTemplate(), (draft) => {
        close()
        Studio.design({ ...draft, id: Flow.id() })
      })
    },
    op: (k) => {
      stop()
      act(k)
    },
    auto,
    locate,
    dismissNode,
    dismissBackdrop: dismissNode,
    node: choose,
    adjust: edit,
    confirm,
    clock,
    context,
    again,
    export: download,
    view: (k) => {
      stop()
      if (k !== view) {
        focus = null
        Graph.reset()
      }
      view = k
      large = false
      render(true)
    },
    inspect: (k) => {
      stop()
      inspect = k
      render()
    },
    chat: (id) => {
      const r = selected(),
        n = node(r, id)
      if (n?.session) Sessions.open(r, n)
    },
    zoom: Graph.change,
    expand: () => {
      large = !large
      render(true)
    },
    artifact: (id) => proof(node(selected(), id)),
    proof: (id) => proof(node(selected(), id)),
    old: (i) => proof(selected().attempts[i], true),
    applyClock: () => {
      const [h, m] = $('when').value.split(':').map(Number)
      act(
        'clock',
        '',
        (Math.floor(selected().now / 1440) + Number($('day').value)) * 1440 + h * 60 + m,
      )
    },
    packAdvance: (id) => {
      const n = node(selected(), id)
      if ((n.phaseIndex || 0) === 2) return act('finish', id)
      act('milestone', id)
      if (!n.designWaiting) Studio.jump('phases:' + id)
    },
    commit: (k) => {
      const r = selected(),
        n = node(r, focus || anchor) || active(r)
      if (ticket !== reviewTicket(r, n)) throw Error('运行已有变化，请重新核对本轮记录')
      const reason = $('reason').value.trim()
      if (Rework.supports(r, n, k)) return act(k, n.id, Rework.read($('modal'), n))
      if (n.kind === 'human' && k === 'approve') {
        const checked = $('modal').querySelectorAll('[data-human-check="confirm"]:checked')
        if (checked.length !== checklist(n).length) throw Error('请逐项确认核对清单')
        const evidence = $('human-evidence')?.value.trim() || ''
        if (n.evidenceRequired && !evidence) throw Error('请填写办理结果或凭据')
        return act(k, n.id, { reason, checks: checklist(n), evidence })
      }
      if (k !== 'approve' && !reason)
        throw Error(k === 'reject' || k === 'red' ? '请填写退回原因' : '请填写处理意见')
      act(k, n.id, reason)
    },
    red: () => {
      stop()
      act(
        'red',
        focus,
        '第 ' +
          group(selected(), node(selected(), focus)).round +
          ' 轮未通过 · 边界用例失败，需修复后复验。',
      )
    },
    topic: (id) => Topics.node(selected(), node(selected(), id)),
    batchJob: (id) => Batch.node(selected(), node(selected(), id)),
    git: (id) => gitDialog(node(selected(), id)),
    wrongBranch: () => inject({ branch: 'hotfix/other-task' }),
    wrongInput: () => inject({ inputs: 'old-iteration' }),
    fault: () =>
      modal(
        '模拟异常',
        `<p class="note">${esc(node(selected(), focus).name)} · 环境中断会同时影响使用同一环境的分支。</p>` +
          (node(selected(), focus).binding?.repo
            ? btn('wrongBranch', '自检通过，但交错 Git 分支', 'git-branch', 'pick')
            : '') +
          (node(selected(), focus).autonomous
            ? btn('partialCompletion', '模型报完成，但验收环境缺失', 'circle-alert', 'pick') +
              btn('pendingQuestion', '模型仍在等人回答', 'message-circle', 'pick')
            : '') +
          btn('wrongInput', '输入来自上一轮', 'layers', 'pick') +
          btn('missing', '本轮产物缺失', 'file-search', 'pick') +
          btn('stale', '误交上一次尝试的报告', 'file-clock', 'pick') +
          btn('op:block', '运行环境中断', 'cpu', 'pick'),
      ),
    partialCompletion: () =>
      inject({
        completion: {
          completed: true,
          blocked_reason: '验收环境不可用，必需验证未执行',
          open_question: null,
        },
      }),
    pendingQuestion: () =>
      inject({
        completion: {
          completed: false,
          blocked_reason: null,
          open_question: '缺少关键业务决定，尚未完成',
        },
      }),
    missing: () => inject({ valid: false }),
    stale: () => inject({ attempt: node(selected(), focus).attempt - 1 }),
    options: () =>
      modal(
        '运行操作',
        btn('context', '查看需求与版本', 'layers', 'pick') +
          btn('deviation', '偏差报告与恢复', 'file-check', 'pick') +
          btn('recovery', '节点异常与会话恢复', 'life-buoy', 'pick') +
          btn('forkRun', '复制为个人模板', 'copy', 'pick') +
          btn('export', '导出演练报告', 'download', 'pick') +
          (!complete(selected()) ? btn('confirm:stop', '终止运行', 'circle-stop', 'pick') : ''),
      ),
    forkRun: () => Studio.design(copyTemplate()),
  })
  document.addEventListener('keydown', (e) => {
    if (
      e.key !== 'Escape' ||
      e.defaultPrevented ||
      e.isComposing ||
      document.querySelector('dialog[open]')
    )
      return
    if (root?.querySelector('.run-stage .inspector')) return dismissNode()
    if (large && root?.querySelector('.max')) {
      large = false
      render(true)
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  globalThis.Run = { open, stop }
})()
