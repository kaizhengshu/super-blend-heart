// Read-only projection of simulated runs. No BH calls.
;(() => {
  'use strict'
  const { esc, icon, flag, statuses } = Studio
  const packs = new Set(['chat', 'superpowers', 'mattpocock', 'qa-e2e'])
  const started = (n) => n.started != null
  const onHold = (r, n) => r.hold?.items?.some((x) => x.id === n.id)
  const isPack = (n) => n.kind === 'agent' && packs.has(n.pack)
  const prior = (r, n) =>
    (r.attempts || []).filter((old) => old.id === n.id && old.attempt < n.attempt).reverse()
  function link(r, n) {
    if (!isPack(n)) return ''
    // registerMission registers every node job, including branches never dispatched.
    return 'demo-' + r.id + '-' + n.id + '-' + n.pack
  }
  function description(r, n) {
    if (n.kind === 'human') return '人工步骤 · 保留确认记录'
    if (n.kind === 'script') return '脚本步骤 · 保留执行日志'
    if (!isPack(n)) return '提示词任务 · 默认不开题'
    return started(n) ? '已开题 · 已派工' : '已开题 · 未派工'
  }
  const action = (key, text, glyph, css = 'btn small') =>
    `<button type="button" data-topic="${key}" class="${css}">${glyph ? icon(glyph, 15) : ''}${text}</button>`
  const info = (label, value) =>
    `<div class="tp-info"><span>${esc(label)}</span><div>${esc(value)}</div></div>`
  // Keep real BH identifiers separate from the local exercise.
  const originalList = (kind) =>
    LiveBH.isLocal()
      ? Studio.btn(
          'records:' + (kind === 'batch' ? 'jobs' : 'topics'),
          '查看 BH 真实记录',
          'arrow-up-right',
          'linkbtn',
        )
      : Studio.btn(
          'originalList:' + kind,
          '查看 BH 原列表' + icon('external-link', 14),
          '',
          'linkbtn',
        )
  Studio.register({
    originalList(kind) {
      const batch = kind === 'batch'
      const path = batch ? '/batch/jobs' : '/pack/topics'
      Studio.modal(
        '打开 BH · ' + (batch ? '定时任务' : '研发任务'),
        `<p>需要先启动本机 BH 控制台。原列表包含其他来源的任务，演练编号不会带入。</p>
        <p class="note">本机默认地址　<code>http://127.0.0.1:8787${path}</code></p>`,
        Studio.btn('close', '返回演练') +
          `<a class="btn primary" href="http://127.0.0.1:8787${path}" target="_blank" rel="noopener">打开原列表 ${icon('external-link', 14)}</a>`,
      )
    },
  })
  const policy = `<div class="tp-policy">
    <p>主线在注册 Mission 时创建节点作业。只有 workflow 作业会按 Pack 关联题号，未指定题号时自动开题。分支即使没有派工，也可能有题号。</p>
    <p>演练把已登记 Pack 的 Agent 映射为 workflow。正式接入需显式转换。普通 prompt 和脚本不开题。人工关口 gate 当前会登记禁用的占位作业，由 Mission 等待签字。</p>
    <p>从 entryJobId 和 jobIds[nodeId] 定位入口与节点作业，再读取作业的 topicId。不能按标题或 managedBy 推断归属。重试需重新核对题号与本次派工。</p>
    <p>文档写入 Pack 题目录，业务代码在业务仓维护。会话固定 Pack，切换 Pack 需另行绑定。</p>
    <small>控制台页面</small><code>/pack/topics　/pack/topics/:id　/batch/runs?topicId=…</code>
    <small>文件索引接口</small><code>GET /api/v1/pack/topics/:taskId/files</code>
    <small>以上仅作接口对照，演练编号不能用于查询真实任务。</small>
  </div>`

  function render(el) {
    const runs = Flow.db.runs,
      grouped = new Map()
    for (const r of runs) {
      const goal = r.requestId || r.id
      if (!grouped.has(goal)) grouped.set(goal, [])
      grouped.get(goal).push(r)
    }
    el.innerHTML = `<section class="page tp-page">
      <div class="between wrap">
        <div class="row wrap"><h1>研发任务</h1><span class="tag blue">工作流任务</span>${action('policy', '关联规则', 'circle-help')}</div>
        <div class="row wrap tp-console">${originalList('topics')}</div>
      </div>
      <p class="muted">按运行归集开题和产物。这里只展示演练记录。</p>
      <div class="between wrap tp-tools">
        <div class="row filters">
          ${['全部节点', '已开题', '未派工', '无需开题'].map((text, i) => action('filter' + i, text, '', 'tabbtn' + (!i ? ' selected' : ''))).join('')}
        </div>
        <label class="inline-search row">${icon('search')}<input aria-label="搜索研发任务" type="search" placeholder="需求、题号、节点或 Pack"></label>
      </div><div class="tp-list"></div>
    </section>`
    const root = el.querySelector('.tp-page'),
      list = root.querySelector('.tp-list'),
      query = root.querySelector('input')
    let filter = 0
    function row(r, n) {
      const id = link(r, n),
        old = prior(r, n)
      const matches = [true, Boolean(id), Boolean(id) && !started(n), !id]
      if (!matches[filter]) return ''
      const values = [
        r.id,
        r.context,
        r.goal,
        r.template.name,
        n.name,
        n.pack,
        n.repo,
        n.session,
        n.out,
        id,
        ...old.map((x) => link(r, x)),
      ]
      if (!values.join(' ').toLowerCase().includes(query.value.trim().toLowerCase())) return ''
      return `<button class="tp-node" type="button" data-run="${esc(r.id)}" data-n="${esc(n.id)}">
        <span class="row"><span class="badge-ic ${esc(n.color || 'blue')}">${icon(n.ic || 'bot', 17)}</span><span class="grow"><b class="cut">${esc(n.name)}</b>
          <small class="cut">${esc(n.pack || n.kind)} · 第 ${n.attempt} 次${old.length ? ' · ' + old.length + ' 份历史' : ''}</small></span></span>
        <span><span class="cut">${esc(description(r, n))}</span>${id ? `<small class="cut">${esc(id)}</small>` : ''}</span>
        <span class="tp-output"><span class="cut">${esc(n.out)}</span><small>${onHold(r, n) ? '等待解决冲突' : Engine.deliverable(r, n) ? '已确认' : n.status === 'skipped' ? '无需执行' : n.evidence ? '待确认' : '预期产物'}</small></span>
        ${flag(n.status)}${icon('chevron-right', 16)}
      </button>`
    }
    function populate() {
      let shown = 0
      list.innerHTML =
        [...grouped.values()]
          .map((group) => {
            const sections = group
              .map((r) => {
                const nodes = Flow.all(r),
                  rows = nodes.map((n) => row(r, n)).join('')
                if (!rows) return ''
                const ids = new Set(
                  [...nodes, ...r.attempts].map((n) => link(r, n)).filter(Boolean),
                )
                return `<details class="card tp-run" ${!shown++ || query.value.trim() || filter ? 'open' : ''}>
            <summary><span class="row grow">${icon('chevron-right', 16)} <b>#${esc(r.id)}</b><span class="cut">${esc(r.template.name)}</span></span>
              <small>${ids.size} 个研发任务</small>${flag(r.status)}${Studio.btn('delivery:' + r.id, '流程产物', '', 'linkbtn')}</summary>
            <div class="tp-rows">${rows}</div>
          </details>`
              })
              .join('')
            return sections
              ? `<section><h2>${esc(group[0].goal)} <small>需求 #${esc(group[0].requestId || group[0].id)} · ${group.length} 次运行</small></h2>${sections}</section>`
              : ''
          })
          .join('') || '<p class="empty">没有匹配的节点，请更换关键词或筛选条件。</p>'
    }
    root.onclick = (e) => {
      const button = e.target.closest('button')
      if (!button) return
      if (button.dataset.act) {
        e.preventDefault()
        return
      }
      const op = button.dataset.topic
      if (op === 'policy') return Studio.modal('研发任务关联规则', policy)
      if (op?.startsWith('filter')) {
        filter = Number(op.slice(-1))
        root
          .querySelectorAll('.tabbtn')
          .forEach((b) => b.classList.toggle('selected', b === button))
        return populate()
      }
      const r = runs.find((x) => String(x.id) === button.dataset.run)
      if (r)
        node(
          r,
          Flow.all(r).find((n) => n.id === button.dataset.n),
        )
    }
    query.oninput = populate
    populate()
  }

  function inputs(r, n) {
    if (!n.binding?.inputs)
      return `<small>${started(n) ? '此历史尝试没有完整的输入快照。' : '尚未派工，实际输入将在派工时锁定。'}</small>`
    try {
      const [runId, goal, refs] = JSON.parse(n.binding.inputs)
      if (runId !== r.id || !Array.isArray(refs)) throw Error()
      if (!refs.length) return info('需求', goal)
      return refs
        .map(([id, attempt, head]) => {
          if (id === 'failed-check') return info('验收反馈', '第 ' + attempt + ' 轮未通过')
          const src = [...Flow.all(r), ...r.attempts].find(
            (x) => x.id === id && x.attempt === attempt,
          )
          if (!src) return info('缺少上游快照', id + ' · 第 ' + attempt + ' 次')
          return info(src.name, src.out + ' · 第 ' + attempt + ' 次' + (head ? ' · ' + head : ''))
        })
        .join('')
    } catch {
      return '<small>当前记录缺少可核对的交接信息。</small>'
    }
  }

  // The three phases belong to a single Matt task, never three registered jobs.
  function phases(r, n, old) {
    if (!isPack(n) || n.pack !== 'mattpocock' || !['track', 'gate'].includes(n.matt)) return ''
    const done = Math.min(3, Math.max(0, Number(n.phaseIndex) || 0))
    const gated = n.matt === 'gate'
    const waiting = gated && n.designWaiting
    const active =
      started(n) &&
      !old &&
      !waiting &&
      !r.paused &&
      r.status !== 'stopped' &&
      n.status === 'running'
    const steps = ['详细设计', '实现', '单元测试']
      .map((title, i) => {
        const state =
          waiting && i === 0
            ? 'waiting'
            : i < done
              ? 'passed'
              : i === done && active
                ? 'active'
                : 'pending'
        const label =
          state === 'waiting'
            ? '待审批'
            : state === 'passed'
              ? '已完成'
              : state === 'active'
                ? '进行中'
                : waiting && i === 1
                  ? '等待批准'
                  : '未完成'
        return `<li class="tp-${state}"><b>${icon(state === 'passed' ? 'circle-check' : state === 'active' ? 'activity' : 'circle', 15)}${title}</b>
        <small>${label}</small></li>`
      })
      .join('')
    return `<article class="tp-progress">
      <div class="between wrap"><h3>同一研发任务 · 三阶段</h3><small>已交回 ${done} / 3</small></div>
      <ol>${steps}</ol>
      <small>${waiting ? (old ? '当时等待设计审批。' : '详细设计已交回，等待人工审批。') : gated ? '设计通过后进入实现。' : '阶段进度跟踪。'} 实现时逐项验证失败和通过，最后执行完整单测与边界验证。</small>
    </article>`
  }
  function node(r, current, index = 0) {
    if (!r || !current) return Studio.toast('未找到关联节点')
    const history = [current, ...prior(r, current)]
    const n = history[index],
      id = link(r, n),
      old = index > 0,
      job = 'demo-' + r.id + '-node-' + n.id
    const output = old
      ? '历史尝试，不计入交付'
      : onHold(r, n)
        ? '等待解决冲突'
        : Engine.deliverable(r, n)
          ? '已确认'
          : n.evidence
            ? '待确认'
            : '尚无有效产物'
    const summary =
      onHold(r, n) && !old ? '本次产物存在冲突，尚未交接。' : n.reason || statuses[n.status]
    const next =
      onHold(r, n) && !old
        ? '解决冲突并复核后才能交接。'
        : old
          ? '历史尝试不参与本轮交付。'
          : r.status === 'stopped'
            ? '本次运行已终止。'
            : {
                done: r.status === 'done' ? '本次运行已交付。' : '等待下游消费本次交付。',
                failed: '排查失败原因后重试。',
                review: n.designWaiting
                  ? '先确认详细设计，再在当前会话进入实现。'
                  : '等待人工决定。',
                waiting: '到达启动时段后重新检查。',
                blocked: '环境恢复后复检。',
                running: '交回产物并核对验收条件。',
                skipped: '此分支已跳过，保留注册时的开题契约。',
                pending: '等待前序步骤完成。',
              }[n.status] || '查看运行进度。'
    const root = id ? '../design-docs/' + n.pack + '/' + id + '/' : ''
    const body = `<section class="tp-detail">
      <div class="between wrap"><div class="row"><span class="tag blue">本地演练</span>${flag(n.status)}</div>
        ${history.length > 1 ? `<select aria-label="切换节点尝试">${history.map((x, k) => `<option value="${k}" ${k === index ? 'selected' : ''}>第 ${x.attempt} 次 · ${k ? '历史' : '当前'}</option>`).join('')}</select>` : `<small>第 ${n.attempt} 次尝试</small>`}</div>
      <div class="note">${old ? '历史快照，不计入当前交付。 ' : ''}${esc(description(r, n))}。模拟编号与关联信息，未创建真实文件。</div>
      <article><h3>${esc(r.goal)} · #${esc(r.id)}</h3>
        ${info('任务包', isPack(n) ? n.pack : '不使用 Pack')}
        ${id ? info('研发任务号', id) + info('模拟题根', root) : ''}
        ${info('系统 ID', n.repo || r.systems || '未指定')}
        ${n.kind !== 'human' ? info('作业编号', job) : ''}
        ${started(n) && n.kind !== 'human' ? info('执行编号', job + '-a' + n.attempt) : ''}
        ${n.session ? info('节点会话', n.session) : ''}
      </article>
      ${phases(r, n, old)}
      <article><h3>输入交接</h3>${inputs(r, n)}
        ${info('产物', n.out + ' · ' + output)}${n.receipt?.head ? info('提交', n.receipt.head) : ''}
      </article>
      ${
        id
          ? `<details><summary>${icon('file-text')} task-topic.md · 开题契约</summary>
        ${info('task_id', id)}${info('pack_id', n.pack)}${info('system_ids', n.repo || r.systems || '未指定')}
        ${info('任务要求', n.prompt)}${info('验收约定', n.rule)}
      </details>
      <details><summary>${icon('history')} topic-progress.md · 续跑账本</summary>
        ${info('summary', summary)}${info('next', next)}${info('native_hint', '未读取真实文件索引')}
      </details>`
          : info('接下来', next)
      }
      <details><summary>${icon('circle-help')} 关联规则与真实入口</summary>${policy}</details>
    </section>`
    const dlg = Studio.modal(
      '开题关联 · ' + n.name,
      body,
      (n.session && !old ? action('chat', '节点会话', 'message-circle', 'btn') : '') +
        (globalThis.Batch?.node && !old && n.kind !== 'human'
          ? action('batch', '派工记录', 'clock', 'btn')
          : '') +
        Studio.btn('delivery:' + r.id, '流程产物', 'folder-open') +
        action('run', '定位当前节点', 'scan', 'btn primary'),
    )
    const select = dlg.querySelector('.tp-detail select')
    if (select) select.onchange = () => node(r, current, Number(select.value))
    for (const btn of dlg.querySelectorAll('[data-topic]'))
      btn.onclick = () => {
        if (btn.dataset.topic === 'chat') return Sessions.open(r, current)
        if (btn.dataset.topic === 'batch') return Batch.node(r, current)
        Studio.openRun(r.id, current.id)
      }
  }
  globalThis.Topics = Object.freeze({ render, node, link, isPack, originalList })
})()
