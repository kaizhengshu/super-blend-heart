;(() => {
  'use strict'
  // This view models the job projection. It never calls a running console.
  const esc = (s) => Studio.esc(String(s ?? ''))
  const icon = (k, size = 16) => Studio.icon(k, size)
  const action = (k, label, glyph, css = 'btn small') =>
    `<button type="button" class="${css}" data-bt="${k}">${glyph ? icon(glyph, 15) : ''}${label}</button>`
  const identity = (r, n) => JSON.stringify([r.id, n.id])
  const records = () => (Flow.db.batchProjection ??= {})
  const state = (r, n) => records()[identity(r, n)] || {}
  const revision = (r, n) =>
    JSON.stringify([
      r.template.id,
      r.template.version,
      n.id,
      n.version,
      n.window,
      n.attempt,
      n.status,
      r.status,
    ])
  const start = (n) => n.window?.slice(0, 5) || '21:00'
  const cron = (time) => Number(time.slice(3)) + ' ' + Number(time.slice(0, 2)) + ' * * *'
  const enabled = (value) =>
    `<span class="bt-switch ${value ? 'bt-on' : ''}"><i></i>${value ? '启用' : '禁用'}</span>`
  const ended = (r) => ['done', 'stopped'].includes(r.status)
  function projection(r, n) {
    const managedBy = 'demo-' + r.id
    const common = { scope: 'superagent', managedBy }
    if (!n)
      return {
        ...common,
        id: managedBy + '-entry',
        name: '[Mission] ' + r.goal,
        enabled: true,
        kind: 'script',
        exec: 'script',
        schedule: '0 21 * * *',
        scriptPath: 'agentic-workflow/cli/mission-tick.mjs',
      }
    const script = n.kind === 'script',
      workflow = Topics.isPack(n)
    return {
      ...common,
      id: managedBy + '-node-' + n.id,
      name: '[Mission] ' + n.name,
      kind: script ? 'script' : workflow ? 'workflow' : 'prompt',
      exec: script ? 'script' : 'agent',
      schedule: cron(start(n)),
      runOnce: true,
      ...(workflow ? { packId: n.pack, continue: false } : {}),
      enabled: !ended(r) && n.status === 'running',
    }
  }
  function source(r, n) {
    const job = projection(r, n),
      external = n && state(r, n).pending
    const history = '/batch/runs?jobId=' + encodeURIComponent(job.id)
    const model = n
      ? {
          node: n.id,
          window: n.window || '全天',
          attempt: n.attempt,
          status: n.status,
        }
      : { mission: r.id, status: r.status, cron: job.schedule }
    const data = {
      workflow: model,
      projected: job,
      observed: external ? { ...job, schedule: cron(external.time) } : job,
    }
    if (n?.started != null && n.kind !== 'human') data.runId = job.id + '-a' + n.attempt
    if (n && Topics.link(r, n)) data.topicId = Topics.link(r, n)
    return `<details class="bt-src"><summary>${icon('code', 14)} 源数据与控制台位置</summary>
      <p>我的任务　/batch/jobs/${esc(job.id)}/edit<br>执行历史　${esc(history)}</p>
      <pre>${esc(JSON.stringify(data, null, 2))}</pre>
      <small>以上为模拟数据。正式接入读取 entryJobId、jobIds[nodeId] 和作业的 topicId。主线只保留 user 或 base 管理标记，不能用 managedBy 识别运行。派工后还需绑定本次批次执行号。</small></details>`
  }
  function latest(r, n) {
    const last =
      n.started != null ? n : r.attempts.findLast((x) => x.id === n.id && x.started != null)
    return last ? '第 ' + last.attempt + ' 次 · ' + Studio.date(last.started) : '尚未启动'
  }
  function jobRow(r, n, index) {
    const changed = state(r, n).pending
    const job = projection(r, n)
    return `<div class="bt-item">
      <span class="row">${icon(n.ic || 'workflow')}<b>${esc(n.name)}</b></span>
      <div>${esc(n.window || '全天')}<small>${changed ? '外部改为 ' + esc(changed.time) : n.kind === 'human' ? '等待人员操作' : '工作流派工'}</small></div>
      ${n.kind === 'human' ? '不派工' : enabled(job.enabled)}<div>${Studio.flag(n.status)}<small>${esc(latest(r, n))}</small></div>
      ${action('node-' + index, changed ? '处理差异' : '任务详情', changed ? 'circle-alert' : 'chevron-right', changed ? 'btn small bt-warn' : 'btn small')}
    </div>`
  }
  // Project the next daily entry independently from the next eligible node.
  // The batch scheduler scans jobs periodically. A scan alone does not tick a mission.
  function wake(r) {
    const daily = r.now + ((1260 - (r.now % 1440) + 1440) % 1440)
    const due = ended(r) || r.paused ? null : Engine.due(r)
    const selected = due == null ? [] : Flow.all(r).filter((n) => Engine.due(r, n) === due)
    const supplement = due != null && due % 1440 !== 1260
    const regular = due != null && daily < due ? daily + 1440 : daily
    let note
    if (ended(r)) note = '此运行已结束。入口仍启用，扫描时跳过已结束的运行。'
    else if (r.paused) note = '运行已暂停，恢复后重新计算窗口'
    else if (due == null)
      note = r.status === 'review' ? '等待人工决定，确认后再排唤醒' : '当前没有等待时间窗的节点'
    else if (!supplement) note = '入口与窗口起点重合，仍需重新检查派工条件'
    else {
      const missed = selected.some((n) => {
        const [h, m] = n.window.slice(-5).split(':').map(Number)
        const duration = (h * 60 + m - (due % 1440) + 1440) % 1440
        return regular >= due + duration
      })
      note = missed
        ? '每天 21:00 不在部分目标窗口内，仅靠入口会错过执行机会'
        : '仅靠每日入口，最早需等到' + Studio.date(regular) + ' 才检查派工'
    }
    return { daily, due, selected, supplement, note }
  }
  function nextWake(r) {
    const { daily, due, supplement, note } = wake(r)
    return `<div class="bt-wake"><div class="grow"><b>下一次唤醒</b>
      <span>${ended(r) ? '无待派工任务' : '每日入口 · ' + Studio.date(daily)}</span>
      ${due == null ? '' : `<span class="tag ${supplement ? 'amber' : 'green'}">${supplement ? '拟补唤醒' : '匹配窗口'} · ${Studio.date(due)}</span>`}
      <small>${esc(note)}</small></div>${action('wake', '查看推演', 'alarm-clock')}</div>`
  }
  function previewWake(r) {
    const { daily, due, selected, supplement, note } = wake(r)
    const canPreview = due != null && selected.length > 0
    const dlg = Studio.modal(
      '下一次唤醒 · 北京时间',
      `<div class="bt-panel">
      <div class="between wrap"><b>${esc(r.goal)}</b><span class="tag blue">模拟时钟 · ${Studio.date(r.now)}</span></div>
      <div class="bt-settings">
        <div class="between"><span>每日入口 · 0 21 * * *</span><b>${Studio.date(daily)}</b></div>
        <div class="between"><span>最早可启动窗口</span><b>${due == null ? '尚无待唤醒节点' : Studio.date(due)}</b></div>
        ${canPreview ? '<p>' + selected.map((n) => esc(n.name)).join('、') + '</p>' : ''}
        <p>${esc(note)}</p>
      </div>
      <h3>现有能力</h3>
      <p>控制台扫描定时任务后，只有到期的入口会触发检查。默认入口每天 21:00 触发，无法保证在 20:00 窗口开放时启动。当前入口脚本会检查全部运行。</p>
      <h3 class="row">按窗口补唤醒 <span class="tag amber">拟接入</span></h3>
      <p>${supplement ? '建议在' + Studio.date(due) + ' 补一次检查。' : '当入口和窗口起点错开时，额外安排一次检查。'}同一运行同一时刻只安排一次。到点再核对审批、环境、依赖和时间，错过窗口则重新排期。</p>
      <details class="bt-guide"><summary>如何复用 BH 调度器</summary>
        <p>参考现有消息任务，使用 schedule = * * * * *，由 runAt 指定最早时间，runOnce 在开始后关闭任务。控制台离线或排队仍会造成延迟。</p>
        <p>正式接入须按运行定向调用 tick。mission-tick 未指定 --mission 时会扫描所有运行。还需对入口与补唤醒去重，改期或终止时撤销旧唤醒，在任务结束后回读并重算。</p>
      </details>
      <div class="bt-result" role="status" hidden></div>
      </div>`,
      action('back', '关闭', '', 'btn') +
        (canPreview ? action('trial', '试算到点结果', 'play', 'btn primary') : ''),
    )
    dlg.querySelector('[data-bt=back]').onclick = Studio.close
    const trial = dlg.querySelector('[data-bt=trial]')
    if (trial)
      trial.onclick = () => {
        const copy = structuredClone(r)
        Engine.act(copy, 'clock', '', due)
        const result = dlg.querySelector('.bt-result')
        result.hidden = false
        result.innerHTML = `<b>${Studio.date(due)} · 仅试算，未改动当前运行</b>${selected
          .map((n) => {
            const projected = Flow.all(copy).find((x) => x.id === n.id)
            return '<div class="between">' + esc(n.name) + Studio.flag(projected.status) + '</div>'
          })
          .join('')}`
        result.scrollIntoView({ block: 'nearest' })
      }
  }
  function manual(r, refresh) {
    const initial = JSON.stringify(r)
    let completed = false
    const trial = structuredClone(r)
    let error = ''
    try {
      Engine.act(trial, 'check')
    } catch (e) {
      error = e.message
    }
    const newlyStarted = (model) =>
      Flow.all(model).filter((n) => {
        const before = Flow.all(r).find((x) => x.id === n.id)
        return before?.started == null && n.started != null && n.kind !== 'human'
      })
    const rows = (model, started = []) =>
      Flow.all(model)
        .map((n) => {
          const message = started.includes(n.id)
            ? '本次检查已启动'
            : n.status === 'running'
              ? '已有执行，不重复创建'
              : n.status === 'review'
                ? '等待人工处理'
                : n.status === 'failed'
                  ? '请先查看失败，再显式重试'
                  : n.status === 'blocked'
                    ? n.reason || '等待环境恢复'
                    : n.status === 'waiting'
                      ? '下一窗口 · ' + Studio.date(Engine.due(model, n))
                      : ['done', 'skipped'].includes(n.status)
                        ? '已有结果，不再触发'
                        : '等待上游或当前循环分支'
          return (
            '<div class="bt-now-row"><b>' +
            esc(n.name) +
            '</b>' +
            Studio.flag(n.status) +
            '<small>' +
            esc(message) +
            '</small></div>'
          )
        })
        .join('')
    const dlg = Studio.modal(
      '立即检查并推进 · 演练',
      '<div class="bt-panel"><div class="between wrap"><h3>' +
        esc(r.goal) +
        '</h3><span class="tag blue">仅本次流程 #' +
        esc(r.id) +
        '</span></div>' +
        '<p>现在检查可启动的节点，原来的每日21:00计划和节点时段保持不变。依赖、人工确认、环境、暂停及待审变更仍然生效。</p>' +
        '<div class="note">这是浏览器演练，不向 BH 派工。正在执行的节点不会再创建一次；失败节点仍需显式重试。</div>' +
        (error
          ? '<div class="bt-conflict">' + esc(error) + '</div>'
          : '<p data-bt-preview>检查预览 · ' +
            newlyStarted(trial).length +
            ' 个节点可新增派工</p>') +
        '<div class="bt-now-receipt" role="status"></div><div class="bt-now-list">' +
        rows(r) +
        '</div></div>',
      action('now-close', '关闭', '', 'btn') +
        (error
          ? action('now-run', '查看运行并处理', 'arrow-up-right', 'btn primary')
          : action('now-confirm', '确认检查一次', 'play', 'btn primary')),
      true,
    )
    dlg.querySelector('[data-bt=now-close]').onclick = Studio.close
    const visit = dlg.querySelector('[data-bt=now-run]')
    if (visit) visit.onclick = () => Studio.openRun(r.id)
    const confirm = dlg.querySelector('[data-bt=now-confirm]')
    if (confirm)
      confirm.onclick = () => {
        if (completed) return
        try {
          Flow.assertCurrent()
          if (Flow.db.runs.find((x) => x.id === r.id) !== r || JSON.stringify(r) !== initial)
            throw Error('运行已变化，请重新打开检查')
          const copy = structuredClone(r)
          Engine.act(copy, 'check')
          const started = newlyStarted(copy).map((n) => n.id)
          ;(copy.manualChecks ??= []).push({
            time: copy.now,
            source: 'manual',
            started,
          })
          Object.assign(r, copy)
          completed = true
          confirm.disabled = true
          confirm.textContent = '已完成本次检查'
          Flow.save()
          Studio.shell()
          refresh()
          dlg.querySelector('.bt-now-list').innerHTML = rows(r, started)
          dlg.querySelector('[data-bt-preview]')?.remove()
          dlg.querySelector('.bt-now-receipt').innerHTML =
            '<div class="bt-result"><b>检查完成 · 新增派工 ' +
            started.length +
            ' 个节点</b><p>原定时计划与启动窗口未修改。结果已记入本次演练日志。</p></div>'
          dlg.querySelector('.bt-now-receipt').scrollIntoView({ block: 'nearest' })
        } catch (e) {
          Studio.fail(e)
        }
      }
  }
  function render(el) {
    const root = document.createElement('section')
    root.className = 'page bt-page'
    el.replaceChildren(root)
    const draw = () => {
      const open = new Set(
        [...root.querySelectorAll('.bt-group[open]')].map((element) => element.dataset.run),
      )
      const groups = Flow.db.runs.map((r, i) => {
        const nodes = Flow.all(r),
          changed = nodes.filter((n) => state(r, n).pending)
        const due = ended(r) || r.paused ? null : Engine.due(r)
        const next = ended(r)
          ? '已停止派工'
          : r.paused
            ? '已暂停'
            : r.status === 'review'
              ? '待确认后排期'
              : due != null
                ? '窗口 ' + Studio.date(due)
                : '暂无等待窗口'
        return `<details class="card bt-group" data-run="${esc(r.id)}" data-idx="${i}" ${open.has(String(r.id)) ? 'open' : ''}>
          <summary>${icon('chevron-right')}<span class="grow"><b>#${esc(r.id)}　${esc(r.goal)}</b>
          <small>${esc(r.template.name)} · ${nodes.length} 个节点 · ${next}</small></span>
          ${changed.length ? `<span class="tag amber">${changed.length} 处差异</span>` : '<span class="tag green">配置一致</span>'}
          ${Studio.flag(r.status)}</summary>
          <div class="bt-entry"><div class="row grow">${icon('calendar-clock', 19)}
            <div><b>定时入口 · 每天 21:00</b><small>0 21 * * *　·　${ended(r) ? '此运行已结束，入口仍启用' : '主线入口会扫描全部运行'}</small></div></div>
            ${enabled(true)}${ended(r) ? '' : action('now', '立即检查并推进', 'play', 'btn primary')}${action('entry', '入口详情', 'clock')}${action('run', '查看运行', 'arrow-up-right')}</div>
          ${nextWake(r)}
          <div class="bt-item bt-titles"><span>受管节点任务</span><span>启动窗口</span><span>任务开关</span><span>节点状态 / 最近启动</span><span>同步核对</span></div>
          ${nodes.map((n, i) => jobRow(r, n, i)).join('')}</details>`
      })
      root.innerHTML = `<div class="between wrap">
          <div class="row wrap"><h1>定时任务</h1><span class="tag blue">工作流任务</span></div>
          <div class="row wrap bt-console">${Topics.originalList('batch')}</div>
        </div>
        <p>展开运行可调整时段或立即检查。这里的操作只影响演练。</p>
        <div class="bt-stack">${groups.join('')}</div>
        <details class="bt-guide"><summary>为什么节点任务默认禁用？</summary>
          <p>BH 要求每条任务有 cron 表达式。节点任务创建时禁用，工作流派工时启用并触发一次，收到执行结果后再禁用。入口按日触发不保证在节点窗口起点准时执行。</p>
          <p>主线读取节点 schedule，缺省为每天 21:00。人工关口会登记一个禁用的占位作业。演练只显示人工确认记录，并模拟按窗口起点生成调度、同步改时和定向补唤醒。</p>
        </details>`
    }
    root.addEventListener('click', (e) => {
      const button = e.target.closest('[data-bt]')
      if (!button) return
      const r = Flow.db.runs[Number(button.closest('.bt-group').dataset.idx)]
      const key = button.dataset.bt
      if (key === 'run') return Studio.openRun(r.id)
      if (key === 'wake') return previewWake(r)
      if (key === 'now') return manual(r, draw)
      if (key === 'entry')
        return Studio.modal(
          '定时入口',
          `<div class="bt-panel"><b>${esc(r.goal)}</b>
        <p>主线默认每天 21:00 调用 mission-tick。批次执行器未传入 --mission，脚本会遍历全部运行。已结束的运行会被跳过，入口不会随之自动停用。</p>
        <p>定向检查仍待接入。正式运行需指定 Mission、避免重复派工，并在结束时核对作业开关。</p>
        ${source(r)}</div>`,
        )
      node(r, Flow.all(r)[Number(key.slice(5))], draw)
    })
    root.addEventListener('projectionchange', draw)
    draw()
  }

  function node(r, n, refresh) {
    const current = () => Flow.db.runs.find((x) => x.id === r.id)
    const open = () => {
      Studio.close()
      Studio.openRun(r.id, n.id)
    }
    if (n.kind === 'human') {
      const dlg = Studio.modal(
        '人工环节',
        `<div class="bt-panel"><b>${esc(n.name)}</b>
        <p>演练等待负责人确认，暂不派发下游。主线 gate 会注册一个禁用的占位作业，审批由 Mission 处理。负责人、核对清单和分级审批仍属演练。</p>
        <p>${esc(n.rule)}</p>${Studio.flag(n.status)}</div>`,
        action('open', '定位节点', 'arrow-up-right', 'btn primary'),
      )
      dlg.querySelector('[data-bt="open"]').onclick = open
      return
    }
    const record = state(r, n),
      diff = record.pending,
      job = projection(r, n)
    const initial = revision(r, n)
    const editable = !ended(r) && !r.hold && n.kind !== 'human'
    const stale = diff && diff.revision !== revision(r, n)
    const time = diff?.time || start(n)
    const f = `<div class="bt-panel">
      <div class="between"><b>${esc(n.name)}</b>${Studio.flag(n.status)}</div>
      <p>#${esc(r.id)} · ${esc(r.goal)}<br>${esc(job.id)} · ${esc(latest(r, n))}</p>
      <div class="bt-settings"><div class="between">节点任务开关 ${enabled(job.enabled)}</div>
        <div class="between">工作流窗口 <b>${esc(n.window || '全天')}</b></div>
        ${n.status === 'waiting' ? '<div class="between">拟唤醒检查 <b>' + Studio.date(Engine.due(r, n)) + '</b></div>' : ''}
        <div class="between">受管调度 <code>${esc(job.schedule)}</code></div>
        <div class="between">模拟控制台 <code>${esc(cron(time))}</code></div></div>
      <p>一次性任务由工作流派工。演练以窗口起点生成调度，全天时采用默认 21:00。</p>
      ${r.hold ? '<div class="bt-conflict">跨节点交接存在差异，请先回到运行页处理，再调整启动时段。</div>' : ''}
      ${
        Topics.isPack(n)
          ? `<p>拟映射为任务包 workflow · ${esc(n.pack)}，注册任务时关联题号，派工后记录执行编号。现有 BH 适配器直接接收 agent 时会转成 prompt，默认不开题，正式接入需显式指定 workflow 和 packId。</p>
         <div class="between wrap"><small>${esc(Topics.link(r, n) || '等待注册关联')}</small>${action('topic', '开题关联', 'folder-open')}</div>`
          : n.kind === 'script'
            ? '<p>脚本不自动开题。主线需指定实际 scriptPath，缺省会运行占位脚本。脚本标识和参数转换仍属演练。</p>'
            : '<p>普通提示词任务 prompt 默认不开题。</p>'
      }
      ${
        diff
          ? `<div class="bt-conflict"><b>检测到外部改时</b>
        <p>${esc(start(n))} → ${esc(time)} · 尚未影响工作流。恢复后，控制台调度与工作流重新一致。</p>
        ${stale ? '<p>运行状态已变化，请先恢复受管配置，再重新模拟。</p>' : ''}</div>`
          : editable
            ? `<div class="bt-test"><label>模拟控制台修改启动时间
          <input type="time" value="${start(n) === '22:30' ? '23:00' : '22:30'}"></label>
          ${action('simulate', '模拟外部改时', 'clock')}</div>`
            : ''
      }
      ${record.note ? `<small>上次处理　${esc(record.note)}</small>` : ''}
      ${source(r, n)}</div>`
    const dialog = Studio.modal(
      '关联任务 · 演练',
      f,
      action('open', '定位节点', 'arrow-up-right', 'btn') +
        (!diff && editable ? action('edit', '调整启动时段', 'clock', 'btn primary') : '') +
        (diff ? action('restore', '恢复受管配置', 'rotate-ccw', 'btn') : '') +
        (diff && editable && !stale
          ? action('accept', '预览采纳影响', 'arrow-right', 'btn primary')
          : ''),
    )
    const bind = (key, fn) => {
      const b = dialog.querySelector('[data-bt="' + key + '"]')
      if (b)
        b.onclick = () => {
          try {
            fn()
          } catch (e) {
            Studio.fail(e)
          }
        }
    }
    function store(data) {
      Flow.assertCurrent()
      records()[identity(r, n)] = data
      Flow.save()
      if (refresh) refresh()
      else document.querySelector('.bt-page')?.dispatchEvent(new Event('projectionchange'))
    }
    bind('open', open)
    bind('topic', () => Topics.node(r, n))
    bind('simulate', () => {
      const value = dialog.querySelector('.bt-test input').value
      if (!/^\d\d:\d\d$/.test(value) || value === start(n))
        return Studio.fail(Error('请选择与当前调度不同的有效时间'))
      store({ ...record, pending: { time: value, revision: revision(r, n) } })
      node(r, n, refresh)
    })
    bind('restore', () => {
      store({ note: '保留工作流，模拟控制台已恢复至 ' + start(n) })
      node(r, n, refresh)
    })
    bind('edit', () => review(false))
    bind('accept', () => review(true))
    function review(external) {
      const affected = new Set(Engine.affected(r, n.id))
      const scope = Flow.all(r).filter((item) => affected.has(item.id))
      const end = n.window?.slice(-5) || '08:00'
      Studio.modal(
        '核对时间变更',
        `<div class="bt-panel"><div class="bt-conflict">
        <b>${r.template.builtin ? '公司模板保持原样，当前运行将转为个人副本。' : '仅修改当前个人运行，不覆盖保存的模板。'}</b>
        <p>接受后，受影响的已执行节点将重新派工，旧证据失效。保留其他分支，不撤销文件改动。</p></div>
        <p>${esc(n.name)} · 原窗口 ${esc(n.window || '全天')}</p>
        ${external ? '' : `<label class="row"><input type="checkbox" data-bt-all> 全天可启动</label>`}
        <div class="bt-times">
          ${external ? '' : `<label class="field">开始时间<input data-bt-start type="time" value="${esc(time)}"></label>`}
          <label class="field">${external ? esc(time) + ' 开始，结束时间为' : '结束时间'}
            <input data-bt-end type="time" value="${esc(end)}"></label>
        </div>
        <small>${external ? '控制台只提供启动时间。' : ''}${n.window ? '' : '原节点全天可用，请确认预填时段。'}结束早于开始时跨天，均按北京时间。</small>
        <b>受影响的 ${scope.length} 个节点</b><p>${scope.map((x) => esc(x.name)).join('、')}</p></div>`,
        action('back', '返回', '', 'btn') +
          action(
            'apply',
            external ? '确认采纳到本次运行' : '应用到本次运行',
            'check',
            'btn primary',
          ),
      )
      const all = dialog.querySelector('[data-bt-all]')
      if (all)
        all.onchange = () =>
          dialog
            .querySelectorAll('.bt-times input')
            .forEach((input) => (input.disabled = all.checked))
      bind('back', () => node(r, n, refresh))
      bind('apply', () => {
        const value = dialog.querySelector('[data-bt-end]').value
        const from = external ? time : dialog.querySelector('[data-bt-start]').value
        try {
          if (!all?.checked && (!from || !value || value === from))
            throw Error('请填写不同于启动时间的结束时间')
          const run = current(),
            item = run && Flow.all(run).find((x) => x.id === n.id)
          if (
            !item ||
            revision(run, item) !== (external ? diff.revision : initial) ||
            state(run, item).pending !== diff
          )
            throw Error('当前记录已变化，请重新打开核对。')
          const range = all?.checked ? '' : from + '-' + value
          Studio.changeWindow(
            run,
            item,
            range,
            (external ? '采纳定时任务差异' : '主动改时') + ' · ' + (range || '全天'),
          )
          store({ note: '本次个人运行已调整至 ' + (range || '全天') })
          if (!refresh) return open()
          Studio.close()
          Studio.toast('已更新个人运行，模板原件保持不变')
        } catch (e) {
          Studio.fail(e)
        }
      })
    }
  }
  globalThis.Batch = Object.freeze({ render, node })
})()
