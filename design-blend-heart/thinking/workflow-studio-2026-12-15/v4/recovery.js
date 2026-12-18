// Isolated protocol rehearsal. No run, job, terminal or messaging adapter is called.
;(() => {
  'use strict'
  const { esc, icon } = Studio
  const cases = {
    stream: [
      '流中断',
      'cloud-off',
      'stream.disconnected',
      '更新流在第 208 条断开，任务心跳仍正常。',
      '保留原派工',
      '只重连观察通道，不重发任务。',
    ],
    question: [
      '等待答复',
      'message-circle',
      'question.opened',
      '执行器发来问题 Q-17。',
      '等待答复',
      '执行停在问题处，下游尚未派工。',
    ],
    failure: [
      '技术失败',
      'triangle-alert',
      'worker.exited',
      '构建进程异常退出。',
      '核对执行现场',
      '旧进程已退出，未执行外部写入，可有限重试。',
    ],
    drift: [
      '实现偏离',
      'git-branch',
      'scope.mismatch',
      '模型生成了整批回滚逻辑，与批准的逐行处理冲突。',
      '暂停后续派工',
      '保留现场。即使测试全绿，也不能自动接纳。',
    ],
    lost: [
      '会话失效',
      'unlink',
      'session.unrecoverable',
      '原会话无法恢复，重连和历史回读均已失败。',
      '冻结旧派工',
      '原会话仅供追溯，必须人工核对现场。',
    ],
  }
  const status = {
    stream: ['running', '无 · 观察通道断开', '可用 · 流中断'],
    question: ['waiting', '等待 Q-17 答复', '可用 · 等待输入'],
    unsent: ['waiting', '答复未送达', '可用 · 等待输入'],
    failure: ['failed', '构建进程退出', '可用 · 已停止'],
    limit: ['failed', '已达重试上限', '可用 · 已停止'],
    drift: ['paused', '实现偏离', '保留 · 待核对'],
    review: ['paused', '待变更审查', '保留 · 待核对'],
    lost: ['blocked', '待核对现场', '失效 · 已冻结'],
    unknown: ['blocked', '外部写入未核实', '失效 · 已冻结'],
    verified: ['blocked', '待预览迁移', '失效 · 已冻结'],
    preview: ['blocked', '待确认迁移', '失效 · 已冻结'],
    running: ['running', '无 · 等待本轮回执', '可用 · 已连接'],
  }
  const labels = { running: '执行中', waiting: '等待中', failed: '失败', paused: '已暂停', blocked: '已阻塞' }
  const log = (s, type, event, action, result, source = s) => ({
    ...s,
    history: [
      ...s.history,
      {
        event,
        action,
        result,
        envelope: {
          type,
          runId: 'demo-042',
          nodeId: 'api',
          topicId: 'stock-12',
          attempt: source.attempt,
          sessionId: source.session,
          epoch: source.epoch,
          seq: s.history.length + 1,
          ...(s.scene === 'question' ? { questionId: 'Q-17' } : {}),
          ...(s.scene === 'stream' ? { lastEventSeq: s.cursor } : {}),
        },
      },
    ],
  })
  function initial(scene = 'stream') {
    const s = { scene, phase: scene, attempt: 1, session: 'ses_7A', epoch: 4, cursor: 208, history: [] }
    return log(s, ...cases[scene].slice(2))
  }

  // Only listed transitions can change the rehearsal. Out-of-order actions are ignored.
  function reduce(s, op, value = '') {
    const next = (phase, ...entry) => log({ ...s, phase }, ...entry)
    switch (s.phase) {
      case 'stream':
        if (op === 'reconnect')
          return log(
            { ...s, phase: 'running', cursor: 211 },
            'stream.replayed',
            '原订阅重新连接',
            '按序号去重补读 209–211',
            '已补回 3 条进度，继续跟随原派工。',
          )
        break
      case 'question':
      case 'unsent':
        if (op === 'undelivered' && value.trim())
          return next(
            'unsent',
            'answer.rejected',
            '消息通道拒绝发送',
            '保留答复草稿',
            '答复发送失败。问题仍待处理，请检查后重试。',
          )
        if (op === 'answer' && value.trim())
          return next(
            'running',
            'answer.delivered',
            'Q-17 收到答复',
            '答复「' + value.trim() + '」',
            '发送成功。节点继续执行，验收尚未通过。',
          )
        break
      case 'failure':
        if (op === 'retry' && s.attempt < 3)
          return log(
            { ...s, phase: 'running', attempt: s.attempt + 1 },
            'attempt.started',
            '执行环境复检通过',
            '同题重新派工',
            '已启动新尝试，原失败记录保留。',
          )
        break
      case 'drift':
        if (op === 'report')
          return next(
            'review',
            'change.requested',
            '已记录期望与实际差异',
            '模拟移交 Changes',
            'CR-DEMO-1 待人工审查。批准纠偏后须重新执行并验收。',
          )
        break
      case 'lost':
        if (op === 'inspect')
          return next(
            'unknown',
            'workspace.checked',
            '旧执行器已停止，Git 现场已封存',
            '查询外部库存写入',
            '请求 TX-81 结果未知，禁止重复写入或迁移。',
          )
        break
      case 'unknown':
        if (op === 'reconcile')
          return next(
            'verified',
            'effects.reconciled',
            '外部流水已回查',
            '核对 TX-81 幂等键',
            '已确认原请求入账。带入凭据，禁止重放这笔写入。',
          )
        break
      case 'verified':
        if (op === 'preview')
          return next(
            'preview',
            'migration.proposed',
            '现场与副作用已核实',
            '整理最小恢复上下文',
            '请确认迁移范围。尚未新建会话。',
          )
        break
      case 'preview':
        if (op === 'migrate')
          return log(
            { ...s, phase: 'running', session: 'ses_8B', epoch: s.epoch + 1, attempt: s.attempt + 1 },
            'session.migrated',
            '人工确认迁移',
            '绑定隔离工作区与新会话',
            '已恢复执行。旧授权失效，既往产物仅作参考，本轮须重新验收。',
          )
        break
      case 'running':
        if (op === 'crash' && s.scene === 'failure')
          return next(
            s.attempt === 3 ? 'limit' : 'failure',
            'worker.exited',
            '构建再次失败，进程已退出',
            '核对无外部写入',
            s.attempt === 3 ? '已重试 2 次，请转人工排查环境。' : '仍可重试 1 次。',
          )
        if (op === 'late' && s.scene === 'lost' && !s.quarantined) {
          const old = s.history[0].envelope
          const stale = old.attempt !== s.attempt || old.sessionId !== s.session || old.epoch !== s.epoch
          if (stale)
            return log(
              { ...s, quarantined: true },
              'receipt.quarantined',
              '旧会话迟到的成功回执',
              '核对尝试、会话与授权代次',
              '旧回执已隔离。当前尝试仍在执行，未计入交付。',
              { ...old, session: old.sessionId },
            )
        }
    }
    return s
  }
  const button = (name, text, primary = true, disabled = false) =>
    '<button type="button" data-rc-op="' +
    name +
    '" class="btn' +
    (primary ? ' primary' : '') +
    '"' +
    (disabled ? ' disabled' : '') +
    '>' +
    text +
    '</button>'
  const pair = (label, value) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>'
  const manifest = [
    ['需求', '库存批量调整 v2 · 独立处理每行'],
    ['已批准设计', 'D-3 · 按批次与行号去重，失败行可重试'],
    ['Git 现场', 'stock-api · feat/stock @ 0c41a8f，已封存 2 处未提交改动'],
    ['产物', '接口草稿、差异补丁。仅供恢复，测试报告需重做'],
    ['外部写入', 'TX-81 已入账，禁止重放'],
    ['未解问题', '重复行提示文案待确认'],
    ['新工作区', 'stock-recovery-2 · 从封存基线隔离恢复，不在原目录并发写入'],
  ]
  function controls(s) {
    switch (s.phase) {
      case 'stream':
        return button('reconnect', '重连并补读进度')
      case 'question':
      case 'unsent':
        return `<label class="field">Q-17　某一行库存不足时，其余行是否继续？
        <textarea data-rc-answer rows="2" maxlength="360" placeholder="输入答复，例如其余行继续，只报告失败行"></textarea></label>
        ${button('answer', s.phase === 'unsent' ? '重新发送' : '发送答复', true, true)}
        ${button('undelivered', '模拟发送失败', false, true)}`
      case 'failure':
        return button('retry', '重试 · 剩余 ' + (3 - s.attempt) + ' 次')
      case 'limit':
        return button('retry', '重试次数已用完', false, true)
      case 'drift':
        return button('report', '移交偏离审查')
      case 'review':
        return '<small>演练止于移交。回到运行页，可通过「审查偏差」处理已提交的问题。</small>'
      case 'lost':
        return button('inspect', '核对原执行器、Git 与外部写入')
      case 'unknown':
        return button('reconcile', '回查外部流水') + button('preview', '预览迁移', false, true)
      case 'verified':
        return button('preview', '预览迁移内容')
      case 'preview':
        return `<dl class="rc-manifest">${manifest.map((x) => pair(...x)).join('')}</dl>
        ${button('migrate', '确认迁移到新会话')}<small>第 2 次尝试 · ses_8B · epoch 5</small>`
      case 'running':
        if (s.scene === 'failure') return button('crash', '模拟再次失败', false)
        if (s.scene === 'lost' && !s.quarantined) return button('late', '模拟旧回执迟到', false)
        return ''
    }
  }
  function render(s) {
    const [state, reason, session] = status[s.phase]
    const last = s.history.at(-1)
    const strips = Object.entries(cases)
      .map(
        ([key, [label, glyph]]) =>
          `<button type="button" data-rc-case="${key}" aria-pressed="${s.scene === key}">${icon(glyph, 15)}${label}</button>`,
      )
      .join('')
    const content = controls(s)
    return `<div class="rc-header between wrap"><span class="tag blue">协议演练</span>
        <small>独立示例 · 不会派工、发消息或更改当前运行</small>
        <button type="button" class="rc-reset" data-rc-op="reset">${icon('rotate-ccw', 14)}重置场景</button></div>
      <nav class="rc-scenes" aria-label="选择异常场景">${strips}</nav>
      <div class="between wrap rc-binding"><h3>库存批量调整 · 接口开发</h3>
        <small>尝试 ${s.attempt}　·　${s.session}　·　授权代次 epoch ${s.epoch}</small></div>
      <dl class="rc-state">
        ${pair('执行状态', labels[state] + ' <code>' + state + '</code>')}
        ${pair('阻塞原因', reason)}${pair('会话状态', session)}
      </dl>
      <section class="rc-action">
        <strong>${last.event}</strong><p role="status">${last.result}</p>
        ${content ? '<div class="rc-controls">' + content + '</div>' : ''}
      </section>
      <details class="rc-history" open><summary>处置记录 · ${s.history.length}</summary>
        <div class="rc-grid rc-head"><span>事件</span><span>动作</span><span>结果</span></div>
        ${s.history
          .slice()
          .reverse()
          .map(
            (x) =>
              `<div class="rc-grid"><span>${esc(x.event)}</span><span>${esc(x.action)}</span><span>${esc(x.result)}</span></div>`,
          )
          .join('')}
      </details>
      <details class="rc-json"><summary>最新事件协议 · JSON 示例</summary><pre>${esc(JSON.stringify(last.envelope, null, 2))}</pre></details>
      <small class="rc-foot">BH 可沿题目记录追溯进度。此处的补读、问答回执、授权代次和迁移均为拟议协议，接入取决于执行器能力。</small>`
  }
  function open(scene = 'stream') {
    let s = initial(Object.hasOwn(cases, scene) ? scene : 'stream')
    const progress = new Map()
    let draft = ''
    const modal = Studio.modal('节点异常与恢复', '<div class="rc-demo"></div>', '', true)
    const root = modal.querySelector('.rc-demo')
    function draw() {
      root.innerHTML = render(s)
      const answer = root.querySelector('[data-rc-answer]')
      if (answer) {
        answer.value = draft
        answer.oninput = () => {
          draft = answer.value
          for (const el of root.querySelectorAll('.rc-controls button')) el.disabled = !draft.trim()
        }
        answer.oninput()
      }
    }
    root.onclick = (e) => {
      const el = e.target.closest('button')
      if (!el || el.disabled) return
      const { rcCase: key, rcOp: op } = el.dataset
      const showJson = root.querySelector('.rc-json').open
      const showHistory = root.querySelector('.rc-history').open
      if (key) {
        progress.set(s.scene, s)
        s = progress.get(key) || initial(key)
      } else if (op === 'reset') {
        if (s.scene === 'question') draft = ''
        s = initial(s.scene)
      } else s = reduce(s, op, draft)
      draw()
      if (op && op !== 'reset') {
        root.querySelector('.rc-json').open = showJson
        root.querySelector('.rc-history').open = showHistory
      }
      if (key || op === 'reset') modal.querySelector('.modal-body').scrollTop = 0
      const focus = key
        ? '.rc-scenes [aria-pressed=true]'
        : '.rc-controls textarea,.rc-controls button:enabled'
      const target = root.querySelector(focus) || root.querySelector('.rc-reset')
      target.focus({ preventScroll: true })
      if (op && op !== 'reset') root.querySelector('.rc-action').scrollIntoView({ block: 'nearest' })
    }
    draw()
  }
  Studio.register({ recovery: open })
  globalThis.Recovery = Object.freeze({ open, initial, reduce })
})()
