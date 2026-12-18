;(() => {
  'use strict'
  const { esc, icon, flag, btn, modal, register, date } = Studio
  const { selected, active, templates, attention, needsAttention } = Flow
  let interruptedIntent
  function explain(r, issue) {
    const n = issue?.node || active(r),
      s = Flow.group(r, n)
    const ongoing = s.nodes.filter((x) => !Flow.settled(x))
    const current = esc(n.name)
    if (issue?.kind === 'change')
      return '变更单 ' + esc(issue.change.id) + ' 等待审查。' + (r.paused ? '已暂停后续派工。' : '') +
        '先核对「' + current + '」的影响范围和外部变更，再决定如何恢复。'
    if (issue?.kind === 'question')
      return '「' + current + '」等待答复 · ' + esc(issue.question.text || '请补充信息') +
        '。请核对问题 ' + esc(issue.question.id) + '，无需重试节点。'
    if (r.status === 'done') return '所有必需产物已经交回，可查看交付清单和历次尝试。'
    if (r.status === 'paused') return '流程已暂停。恢复前不会派发新任务，已完成的结果仍保留。'
    if (r.status === 'stopped') return '这次运行已经终止。现有尝试已留存，可核对记录或发起新运行。'
    if (r.hold) return '交接字段“' + esc(r.hold.key) + '”出现差异。请选择业务约定，我会标出哪些分支需要重跑。'
    if (n.designWaiting) return '详细设计已交回。确认后，原会话继续实现与单测。'
    if (n.peerPending) return '另一位 AI 将在独立会话里检查本轮产物。演练中请模拟通过或退回，记录复核意见。'
    if (s.escalated) return '已连续 ' + s.round + ' 轮未通过。自动修复已停止，必须由你决定追加一轮或终止。'
    if (n.status === 'review') return current + '等待确认。先查看输入和产物，确认后再继续。我不能代替你签字。'
    if (n.status === 'waiting')
      return '依赖已满足。下一批将在' + date(Engine.due(r)) + '进入执行时段，可以快进演练时钟。'
    if (n.status === 'blocked') return esc(n.reason) + '。先恢复环境并复检，不需要重做已确认的上游任务。'
    if (n.receipt?.branch && n.binding?.branch && n.receipt.branch !== n.binding.branch)
      return '节点自检虽已通过，但分支与派工记录不符。请核对工作区，再重试该节点；其他分支的产物可以保留。'
    if (n.status === 'failed')
      return esc(n.reason) + '。建议只重试「' + current + '」，保留已通过的其他分支。'
    if (s.type === 'parallel')
      return (
        '正在等待' +
        ongoing.map((n) => '「' + esc(n.name) + '」').join('、') +
        '。全部分支的本次产物齐全后才会继续。'
      )
    if (s.type === 'loop')
      return (
        '当前为第 ' +
        s.round +
        ' 轮。' +
        (s.phase === 'check'
          ? '通过则退出循环，未通过则转修复。'
          : '只处理本轮报告中的问题，修复完成后再次验收。')
      )
    return current + '正在执行。下一步将核对「' + esc(n.out) + '」和本轮记录。'
  }
  function assistant() {
    const r = selected(),
      items = templates(),
      issue = attention(r)
    const target = issue?.kind === 'change'
      ? btn('deviation', '审查偏差', 'file-check', 'linkbtn')
      : btn('run:' + r.id + ':' + (issue?.node || active(r)).id, '查看对应节点', 'arrow-right', 'linkbtn')
    const dlg = modal(
      '流程助手 · 本地演练',
      `<div class="form-stack">
      <div class="between"><div class="cut">演练 #${esc(r.id)}　${esc(r.goal)}</div>${flag(r.status)}</div>
      <div class="note"><div class="row">${icon('sparkles')}<b>运行建议</b><small>${issue ? '待处理' : '基于当前状态'}</small></div>
      <p style="margin:8px 0">${explain(r, issue)}</p>
      <div class="between wrap">${btn('ai-run-edit', '基于本次运行另存设计', 'copy', 'linkbtn')}${target}</div></div>
      <div class="between"><b>发起新演练</b>${btn('page:templates', '浏览模板', 'layout-grid', 'linkbtn')}</div>
      <label class="field">工作流技能<textarea id="intent" rows="3" maxlength="800" placeholder="/bh-flow 标准研发流程 订单导出支持门店筛选"></textarea></label>
      <div class="row wrap">${[
        ['标准研发流程', '新增批量库存调整'],
        ['并行开发', '订单列表筛选'],
        ['循环验收', '旧版接口兼容性'],
      ]
        .map(([name, q]) => `<button class="btn small" data-prompt="/bh-flow ${name} ${q}">${name}</button>`)
        .join('')}</div>
      <div class="note"><div id="match" aria-live="polite"></div>
      <button type="button" class="linkbtn" id="intent-adjust" style="margin-top:8px">${icon('sparkles')}调整所选模板</button></div>
      <small>输入模板名或编号和需求，默认使用标准研发示例。调整后创建个人副本，已有运行保持不变。仅在本地解析，不向模型发送内容。</small></div>`,
      btn('close', '关闭') +
        '<button class="btn primary" id="intent-run">' +
        icon('arrow-right') +
        '预览计划</button>',
    )
    const input = dlg.querySelector('#intent'),
      adjust = dlg.querySelector('#intent-adjust'),
      run = dlg.querySelector('#intent-run')
    let chosen, goal, example
    if (interruptedIntent?.id === r.id) {
      input.value = interruptedIntent.text
      example = interruptedIntent.example
    }
    interruptedIntent = null
    function match() {
      const raw = input.value.trim().replace(/^\/bh-flow(?:\s+|$)/, '')
      const sorted = [...items].sort((a, b) => b.name.length - a.name.length)
      const hit = sorted
        .flatMap((t) => [t.name, t.id].map((key) => ({ key, t })))
        .find(({ key }) => raw === key || (raw.startsWith(key) && /\s/.test(raw[key.length])))
      chosen = hit?.t || items[0]
      goal = raw.slice(hit?.key.length || 0).trim()
      const names = items.filter((t) => t.name === chosen.name)
      const ambiguous = hit?.key === chosen.name && names.length > 1
      adjust.disabled = ambiguous
      run.disabled = !goal || ambiguous
      dlg.querySelector('#match').innerHTML = ambiguous
        ? '存在同名模板，请用编号指定。' + names.map((t) => esc(t.id)).join('、')
        : `<b>${esc(chosen.name)} v${esc(chosen.version)}</b>　${Engine.nodes(chosen).length} 个节点 · ${chosen.builtin ? '内置示例' : '个人模板'}<br>${goal ? '需求　' + esc(goal) : '等待填写需求'}`
    }
    dlg.querySelectorAll('[data-prompt]').forEach(
      (button) =>
        (button.onclick = () => {
          const keepGoal = goal && input.value !== example
          input.value = keepGoal ? '/bh-flow ' + button.textContent + ' ' + goal : button.dataset.prompt
          example = keepGoal ? null : input.value
          match()
          input.focus()
        }),
    )
    input.oninput = match
    adjust.onclick = () => {
      const template = chosen, requirement = goal
      // On cancellation the same assistant can reopen the draft without persisting it.
      interruptedIntent = { id: r.id, text: input.value, example }
      FlowEdit.open(template, (next) => {
        interruptedIntent = null
        // Built-ins are already cloned by FlowEdit. Personal templates need a fresh ID too.
        const draft = template.builtin ? next : Flow.personal(next)
        Studio.plan({ ...draft, isCopy: true }, { goal: requirement })
      })
    }
    run.onclick = () => Studio.plan(chosen, { goal })
    input.onkeydown = (e) => {
      if (e.ctrlKey && e.key === 'Enter' && !e.isComposing) run.click()
    }
    match()
    input.focus()
  }
  function personal() {
    const pending = Flow.db.runs.filter(needsAttention)
    modal(
      '融融 · 个人助手演练',
      `<div class="form-stack">
      <p class="note">仅汇总当前浏览器的演练待办。查看真实消息请前往 BH 工作台的消息中心。</p>
      <div class="between"><h3>需要你处理</h3><span class="tag amber">${pending.length} 项</span></div>
      ${pending.map((r) => {
        const issue = attention(r)
        const text = { change: '待审查偏差', question: '待答复', hold: '待裁定' }[issue.kind]
        const action = issue.kind === 'change' && r === selected() ? 'deviation' : 'run:' + r.id + ':' + issue.node.id
        return btn(action, '<span class="grow cut">' + esc(r.goal) + '</span>' + (text ? '<span class="tag amber">' + text + '</span>' : flag(issue.kind)), 'inbox', 'pick')
      }).join('') || '<small>没有待处理的工作流</small>'}
      <p>我负责收集你的要求、汇总进度和提醒你做决定。规划节点、修改模板和处理分支冲突由流程助手负责。</p>
    </div>`,
      btn('assistant', '交给流程助手编排', 'arrow-right', 'btn primary'),
    )
  }
  register({ assistant, personal })
})()
