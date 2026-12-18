// Local rehearsal. A change starts from the locked run, never the live template catalogue.
;(() => {
  'use strict'
  const { db, all, active } = Flow
  const { esc, icon, date, statuses, modal, openRun } = Studio
  const kinds = { drift: '实现偏离原需求', requirement: '需求变化' }
  const states = { pending: '待审查', approved: '已批准', rejected: '已驳回' }
  const pending = (r) => r.changeRequests?.find((q) => q.status === 'pending')
  const node = (r, id) => all(r).find((n) => n.id === id)
  const version = (r) => r.requirementVersion || 1
  const input = (r) => r.context || r.goal
  const brief = (value) => {
    const chars = Array.from(value.replace(/\s+/g, ' '))
    return chars.length > 60 ? chars.slice(0, 59).join('') + '…' : chars.join('')
  }
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const log = (r, q, text) =>
    r.events.push({ time: r.now, nodeId: q.source, text: q.id + ' · ' + text })
  const blocked = (r) =>
    r.hold
      ? '请先处理并行交接差异。'
      : ['done', 'stopped'].includes(r.status)
        ? '运行已结束，可查看记录或从原运行重新发起。'
        : r.template.steps.some((s) => s.escalated)
          ? '请先处理验收循环上限。'
          : ''
  function snapshot(r) {
    return {
      runId: r.id,
      goal: r.goal,
      requirement: input(r),
      requirementVersion: version(r),
      inputRefs: structuredClone(r.inputRefs || []),
      template: structuredClone(r.template),
      nodes: all(r).map((n) => ({
        id: n.id,
        name: n.name,
        attempt: n.attempt,
        status: n.status,
        started: n.started,
        branch: n.binding?.branch || '',
        base: n.binding?.base || '',
        head: n.receipt?.head || n.binding?.head || '',
        received: Boolean(n.receipt?.head),
      })),
    }
  }
  // Exact comparison of the saved JSON also covers changed prompts, attempts, bindings and receipts.
  function stamp(r, q) {
    return JSON.stringify([
      r.id,
      r.requestId,
      version(r),
      r.context,
      r.instructions,
      r.goal,
      r.fullInput,
      r.systems,
      r.inputRefs,
      r.status,
      r.paused,
      r.now,
      r.unavailable,
      r.hold,
      r.events.length,
      r.attempts.length,
      q.kind,
      q.source,
      q.cause,
      q.expected,
      q.actual,
      q.correction,
      q.newRequirement,
      q.affected,
      q.wasPaused,
    ])
  }
  const matches = (r, q) =>
    r.paused &&
    !blocked(r) &&
    stamp(r, q) === q.baseline &&
    JSON.stringify(r.template) === JSON.stringify(q.before.template)
  function report(r, data) {
    Flow.assertCurrent()
    check(db.runs.includes(r) && !pending(r), '运行已变化，请重新打开偏差记录')
    check(!blocked(r), blocked(r))
    const source = node(r, data.source)
    check(source, '请选择偏差来源')
    check(data.expected && data.actual, '请填写期望行为与实际表现')
    const changed = data.kind === 'requirement'
    if (changed)
      check(
        data.newRequirement && data.newRequirement !== input(r).trim(),
        '请填写变更后的完整需求',
      )
    else check(source.started != null, '请选择已启动的节点，未启动节点可直接调整')
    const q = {
      ...data,
      // Existing notifications and history use cause as the short change summary.
      cause: brief(data.actual) + ' → ' + brief(data.expected),
      id: 'CR-' + r.id + '-' + ((r.changeRequests?.length || 0) + 1),
      status: 'pending',
      createdAt: new Date().toISOString(),
      createdTime: r.now,
      wasPaused: r.paused,
      before: snapshot(r),
      affected: changed ? all(r).map((n) => n.id) : Engine.affected(r, source.id),
    }
    if (!r.paused) Engine.act(r, 'pause')
    log(r, q, kinds[q.kind] + ' · ' + source.name + ' · ' + q.cause + ' · 待人工审查')
    q.baseline = stamp(r, q)
    ;(r.changeRequests ??= []).push(q)
    Flow.save()
    return q
  }
  function restart(r, q) {
    // Copy only node definitions. A previous extension to a loop is not a template setting.
    const t = Flow.personal(r.template)
    const fields = [
      'id',
      'name',
      'kind',
      'prompt',
      'out',
      'rule',
      'env',
      'manual',
      'window',
      'ref',
      'version',
      'repo',
      'matt',
      'pack',
      'ic',
      'color',
      'agreement',
      'peerReview',
      'autonomous',
      'assignee',
      'checklist',
      'evidenceRequired',
      'scriptRef',
      'args',
      'materials',
      'instructionRef',
    ]
    t.steps = t.steps.map((s) => ({
      id: s.id,
      type: s.type,
      ...(s.type === 'loop' ? { limit: s.baseLimit || s.limit } : {}),
      nodes: s.nodes.map((n) =>
        Object.fromEntries(fields.filter((k) => Object.hasOwn(n, k)).map((k) => [k, n[k]])),
      ),
    }))
    const next = Engine.create(t, {
      id: String(db.seq + 1),
      goal: q.newRequirement.split('\n')[0].slice(0, 68),
      context: q.newRequirement,
      instructions: r.instructions,
      inputRefs: (r.inputRefs || []).filter((x) => x.role !== 'requirement'),
      systems: r.systems,
      now: r.now,
      unavailable: r.unavailable,
    })
    Object.assign(next, {
      requestId: r.requestId || r.id,
      parentRunId: r.id,
      parentChangeId: q.id,
      changeSummary: {
        cause: q.cause,
        source: q.source,
        opinion: q.opinion,
        reviewedAt: q.reviewedAt,
      },
      requirementVersion: version(r) + 1,
      customized: true,
    })
    Engine.act(r, 'stop', '', q.id + ' · 旧需求停止派工，后续见运行 #' + next.id)
    log(next, q, '需求 v' + version(next) + ' · 从运行 #' + r.id + ' 重新开始')
    return next
  }
  function decide(r, q, approve, opinion, checked) {
    Flow.assertCurrent()
    check(db.runs.includes(r) && pending(r) === q, '该记录已处理，请刷新查看')
    check(opinion, '请填写审查意见')
    if (approve) {
      check(matches(r, q), '运行基线已变化。请驳回旧记录，核对现状后重新报告')
      check(checked, '请先人工核对在途工具、代码和外部影响')
    }
    // Commit only after all engine checks succeed, including the resume preflight.
    const work = structuredClone(r)
    const record = pending(work)
    Object.assign(record, {
      status: approve ? 'approved' : 'rejected',
      reviewedAt: new Date().toISOString(),
      reviewedTime: r.now,
      opinion,
      effectsChecked: checked,
    })
    log(work, record, states[record.status] + ' · ' + opinion)
    let target = work
    if (approve) {
      if (q.kind === 'requirement') target = restart(work, record)
      else {
        if (q.correction) {
          const prompt = node(work, q.source).prompt + '\n修正要求：' + q.correction
          Engine.act(work, 'edit', q.source, { prompt })
          work.customized = true
        } else Engine.act(work, 'rewind', q.source, q.cause)
        if (!q.wasPaused) Engine.act(work, 'resume')
      }
      record.after = snapshot(target)
      record.targetRunId = target.id
      record.targetStatus = target.status
    }
    Object.assign(r, work)
    if (target !== work) {
      db.seq++
      db.runs.unshift(target)
    }
    Flow.save()
    return record
  }
  const button = (id, text, glyph, primary = false) =>
    `<button type="button" class="btn${primary ? ' primary' : ''}" data-cr="${id}">${glyph ? icon(glyph) : ''}${text}</button>`
  const note = (text) => `<div class="cr-note">${esc(text)}</div>`
  const line = (name, value) =>
    `<div class="cr-line"><small>${name}</small><span>${esc(value)}</span></div>`
  const text = (id, title, hint, rows = 2) =>
    `<label class="field">${title}<textarea rows="${rows}" id="cr-${id}" maxlength="5000" placeholder="${hint}"></textarea></label>`
  function panel(r, stage, body, footer, actions) {
    const steps = ['报告偏差', '影响预览', '人工审查', '处理结果']
    const dlg = modal(
      '偏差与恢复 · #' + r.id,
      `<div class="cr-layout">
        <div class="between wrap"><div class="cr-steps">${steps
          .map(
            (label, i) => `<span class="${i === stage ? 'current' : ''}">${i + 1} ${label}</span>`,
          )
          .join('')}</div>
          <small>本地演练 · 不操作真实环境</small></div>
        ${body}</div>`,
      footer,
      true,
    )
    for (const b of dlg.querySelectorAll('[data-cr]'))
      b.onclick = () => {
        try {
          actions[b.dataset.cr]()
        } catch (err) {
          Studio.fail(err)
        }
      }
    return dlg
  }
  function form(r) {
    const d = panel(
      r,
      0,
      `
      <div class="between wrap"><b>${esc(r.goal)}</b>${button('sample', '填入示例', 'sparkles')}</div>
      <details class="fold"><summary>当前需求 · v${version(r)}</summary><p>${esc(input(r))}</p></details>
      <div class="cr-pair">
        <label class="field">问题类型<select id="cr-kind"><option value="drift">实现偏离原需求 · 局部重做</option><option value="requirement">需求变化 · 新建运行</option></select></label>
        <label class="field">源节点<select id="cr-source">${all(r)
          .map(
            (n) =>
              `<option value="${esc(n.id)}" ${n === active(r) ? 'selected' : ''}>${esc(n.name)} · ${statuses[n.status]}</option>`,
          )
          .join('')}</select></label>
      </div>
      <div class="cr-pair">${text('expected', '期望行为', '怎样才符合要求？')}${text('actual', '实际表现', '观察到的结果或证据')}</div>
      <div id="cr-change"></div>
      ${note('提交后暂停后续派工，已启动的工具可能仍在运行。请先联系执行人核实进度，审批前不会修改节点。')}`,
      button('history', '审查记录', 'history') + button('submit', '记录并暂停派工', 'pause', true),
      {
        sample() {
          const changed = val('kind') === 'requirement'
          const api = node(r, 'api')
          if (api?.started != null) el('source').value = api.id
          el('expected').value = changed ? '每批调整先审批再执行' : '仅拒绝库存不足的行'
          el('actual').value = changed ? '现有方案直接生效' : '一行失败导致整批被拒绝'
          if (changed) el('requirement').value = input(r) + '\n每批调整须经负责人审批后才能执行。'
          else el('correction').value = '独立校验每行，返回失败行号和原因。补充部分成功的回归用例。'
        },
        history: () => history(r),
        submit() {
          const q = report(r, {
            kind: val('kind'),
            source: val('source'),
            expected: val('expected'),
            actual: val('actual'),
            correction: val('correction'),
            newRequirement: val('requirement'),
          })
          openRun(r.id)
          preview(r, q)
        },
      },
    )
    const el = (k) => d.querySelector('#cr-' + k)
    const val = (k) => el(k)?.value.trim() || ''
    el('kind').onchange = () => {
      el('change').innerHTML =
        val('kind') === 'requirement'
          ? text(
              'requirement',
              '变更后的完整需求',
              '新运行将仅使用这份需求，须包含仍然有效的原要求。',
              3,
            )
          : text(
              'correction',
              '追加节点修正要求（可选）',
              '留空按原要求重做。填写后仅改本次个人副本。',
            )
    }
    el('kind').onchange()
  }
  function evidence(q) {
    const src = q.before.nodes.find((x) => x.id === q.source)
    return `<section class="cr-box">
      <div class="between wrap"><b>${kinds[q.kind]} · ${esc(src.name)}</b><small>${esc(q.id)} · ${date(q.createdTime)}</small></div>
      ${line('期望', q.expected)}${line('实际', q.actual)}
      ${
        q.newRequirement
          ? line('原需求', q.before.requirement) + line('新需求', q.newRequirement)
          : line('修正要求', q.correction || '沿用原要求')
      }
    </section>`
  }
  function scope(q) {
    const changed = q.kind === 'requirement'
    const rows = q.before.nodes
    const names = (test) =>
      rows
        .filter(test)
        .map((x) => x.name)
        .join('、') || '无'
    const affected = (x) => q.affected.includes(x.id)
    return `<section class="cr-box">
      <b>${
        changed
          ? '旧运行停止派工，新需求从第一步开始'
          : q.correction
            ? '当前运行转为个人副本 · 源节点解除公共引用'
            : '按原要求重做 · 模板保持不变'
      }</b>
      ${line(
        changed ? '重新执行' : '重跑',
        names((x) => affected(x) && x.started != null),
      )}
      ${line(
        '重新排队',
        names((x) => affected(x) && x.started == null),
      )}
      ${line('保留', changed ? '旧执行记录仅供追溯，不复用任何交付证据' : names((x) => !affected(x)))}
      ${line(
        '在途工具',
        names((x) => x.status === 'running'),
      )}
      <details class="cr-table"><summary>核对节点基线 · ${esc(q.before.template.name)} v${esc(q.before.template.version)}</summary>
        ${line('原需求', q.before.requirement)}
        ${rows
          .map(
            (n) => `<div><span>${esc(n.name)} · 第 ${n.attempt} 次</span>
          <code>${esc(n.branch || '无分支')} ${n.head ? (n.received ? '回执 ' : '预期 ') + esc(n.head) : ''}</code>
          <small>${affected(n) ? '受影响' : '保留'}</small></div>`,
          )
          .join('')}</details>
    </section>`
  }
  function preview(r, q, review = false) {
    const fresh = matches(r, q)
    const next =
      q.kind === 'requirement' ? '批准并新建运行' : q.wasPaused ? '批准并保持暂停' : '批准并恢复'
    const message = fresh
      ? '后续派工已暂停。受影响的旧证据将在批准后失效，未自动撤销 Git、数据库或部署变更。'
      : '运行基线已变化，禁止应用旧方案。请驳回本次记录，核对现状后重新报告。'
    let d
    const decideNow = (approve) => {
      const record = decide(
        r,
        q,
        approve,
        d.querySelector('#cr-opinion').value.trim(),
        d.querySelector('#cr-check').checked,
      )
      openRun(record.targetRunId || r.id)
      result(r, record)
    }
    d = panel(
      r,
      review ? 2 : 1,
      note(message) +
        evidence(q) +
        (review
          ? `<details class="cr-table"><summary>复核影响范围 · ${q.affected.length} 个节点</summary>${scope(q)}</details>
      <div class="cr-checks">
        <b>人工核对外部影响</b>
        <ul><li>联系在途工具的执行人，确认已停止写入或已隔离。</li>
        <li>核对 Git 分支与提交，保存未提交的工作。</li>
        <li>逐项确认数据库、发布与已发通知是否需要补偿。</li></ul>
        <label class="row"><input id="cr-check" type="checkbox">已逐项核对，允许按上述范围处理</label>
      </div>${text('opinion', '审查意见（必填）', '填写核对依据和批准或驳回原因')}`
          : scope(q)),
      review
        ? button('back', '返回预览') +
            button('reject', '驳回') +
            (fresh ? button('approve', next, 'check', true) : '')
        : button('history', '审查记录', 'history') +
            button('review', '人工审查', 'user-check', true),
      {
        history: () => history(r),
        review: () => preview(r, q, true),
        back: () => preview(r, q),
        reject: () => decideNow(false),
        approve: () => decideNow(true),
      },
    )
  }
  function result(r, q) {
    const target = q.targetRunId || r.id
    const message =
      q.status === 'rejected'
        ? '已驳回，偏差记录保留。未更改节点或恢复派工。'
        : q.kind === 'requirement'
          ? '原运行 #' +
            r.id +
            ' 已终止派工。需求 v' +
            q.after.requirementVersion +
            ' 从运行 #' +
            target +
            ' 重新开始。'
          : '已按批准范围重新排队。处理时运行状态为「' + statuses[q.targetStatus] + '」。'
    panel(
      r,
      3,
      note(message) +
        evidence(q) +
        line('审查意见', q.opinion) +
        line('审查时刻', date(q.reviewedTime) + ' · ' + states[q.status]) +
        (q.after ? line('执行模板', q.after.template.name + ' v' + q.after.template.version) : '') +
        scope(q),
      button('history', '审查记录', 'history') +
        (target !== r.id ? button('source', '原运行 #' + esc(r.id)) : '') +
        button('run', '查看运行 #' + esc(target), 'arrow-up-right', true),
      { history: () => history(r), source: () => openRun(r.id), run: () => openRun(target) },
    )
  }
  function history(r) {
    const rows = (r.changeRequests || []).map((q) => ({ owner: r, q })).reverse()
    const parent = db.runs.find((x) => x.id === r.parentRunId)
    const inherited = parent?.changeRequests?.find((q) => q.id === r.parentChangeId)
    if (inherited) rows.push({ owner: parent, q: inherited })
    const actions = { report: () => form(r) }
    const html = rows
      .map(({ owner, q }, i) => {
        actions[i] = () => (q.status === 'pending' ? preview(owner, q) : result(owner, q))
        return `<button type="button" data-cr="${i}" class="pick">
        <span class="grow"><b>${esc(q.id)} · ${kinds[q.kind]}</b>
        <small>${date(q.createdTime)} · ${esc(q.cause)}</small></span>
        <span class="tag ${q.status === 'pending' ? 'amber' : q.status === 'approved' ? 'green' : ''}">${states[q.status]}</span>
        ${icon('chevron-right')}</button>`
      })
      .join('')
    panel(
      r,
      -1,
      '<h3>审查记录</h3>' +
        (blocked(r) ? note(blocked(r)) : '') +
        (html || '<p class="muted">暂无偏差记录。</p>'),
      pending(r) || blocked(r) ? '' : button('report', '报告新偏差', 'plus', true),
      actions,
    )
  }
  function open(r) {
    if (pending(r)) return preview(r, pending(r))
    if (blocked(r) || r.changeRequests?.length || r.parentRunId) return history(r)
    form(r)
  }
  globalThis.Changes = Object.freeze({ open })
  Studio.register({ deviation: () => Changes.open(Flow.selected()) })
})()
