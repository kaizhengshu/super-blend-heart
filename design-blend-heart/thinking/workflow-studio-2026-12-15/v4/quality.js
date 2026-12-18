// Local release rehearsal. Every version is immutable, including a release restored from history.
;(() => {
  'use strict'
  const esc = (s) => Studio.esc(String(s ?? ''))
  const icon = (s, size = 16) => Studio.icon(s, size)
  const btn = (id, label, glyph, style = '', extra = '') =>
    `<button type="button" class="btn ${style}" data-quality="${id}" ${extra}>${glyph ? icon(glyph) : ''}${label}</button>`
  const pick = (n) => ({ prompt: n.prompt, rule: n.rule, version: n.version })
  const next = (n) => n.version.split('.')[0] + '.' + (Number(n.version.split('.')[1] || 0) + 1)
  const references = (key) =>
    Flow.templates().filter((t) => Engine.nodes(t).some((n) => n.ref === key))
  const locked = (key) =>
    Flow.db.runs.filter(
      (r) => !['done', 'stopped'].includes(r.status) && Flow.all(r).some((n) => n.ref === key),
    )
  const versions = (key) => Flow.db.releases.filter((x) => x.key === key)
  const drafts = new Map()
  let selected = 'qa'

  // Each case has its own isolated run. The output must be specific to the scheduled attempt.
  function testPlan(node, draft, templates) {
    const candidate = { ...node, prompt: draft.prompt.trim(), rule: draft.rule.trim() }
    const proposal = templates.map((t) => ({
      ...t,
      steps: t.steps.map((s) => ({
        ...s,
        nodes: s.nodes.map((n) =>
          n.ref === node.ref
            ? { ...n, prompt: candidate.prompt, rule: candidate.rule, version: next(node) }
            : n,
        ),
      })),
    }))
    const trial = {
      name: '隔离验证',
      steps: ['upstream', 'candidate', 'downstream'].map((id) => ({
        id,
        type: 'single',
        nodes: [{ ...candidate, id, kind: 'script', matt: '', manual: false, window: '' }],
      })),
    }
    const play = (change) => {
      const r = Engine.create(trial, { id: 'probe', goal: '核对节点产物' })
      const [up, n, down] = Engine.nodes(r.template)
      Engine.act(r, 'finish', up.id)
      const receipt = { ...Engine.sample(r, n), ...change }
      // Inject a broken adapter that silently relabels or invents evidence.
      if (draft.fault === 'stale') receipt.attempt = n.attempt
      if (draft.fault === 'missing') receipt.valid = true
      Engine.act(r, 'finish', n.id, { receipt })
      return down.status === 'running'
    }
    const cases = [
      ['正常产物', true, play({}), '完整的本轮产物必须可以放行。'],
      ['证据缺失', false, play({ valid: false }), '缺失证据的结果流入下游。请恢复证据检查。'],
      ['旧轮次报告', false, play({ attempt: 0 }), '上次尝试的报告被当成本轮成果。请恢复轮次检查。'],
      ['其他节点的报告', false, play({ id: 'other' }), '验收时必须核对产物所属节点。'],
      [
        '上下游契约',
        true,
        play({ out: draft.fault === 'contract' ? node.out + '-v2' : node.out }),
        '下游不接受更名后的产物。请保留原有契约。',
      ],
      [
        '引用模板 · ' + templates.length + ' 个',
        true,
        proposal.every((t) => !Engine.validate(t).length),
        '有引用模板未通过结构检查。',
      ],
    ]
    return cases.map(([label, expected, actual, why]) => ({
      label,
      expected,
      actual,
      why,
      ok: expected === actual,
    }))
  }

  function checks(results = []) {
    const passed = results.filter((x) => x.ok).length,
      bad = results.find((x) => !x.ok)
    const rows = results.length
      ? results
      : ['正常产物', '证据缺失', '旧轮次报告', '其他节点的报告', '上下游契约', '引用模板'].map(
          (label) => ({
            label,
          }),
        )
    return `<div class="between"><b>模拟验证</b><span class="tag ${bad ? 'red' : results.length ? 'green' : ''}">${results.length ? passed + ' / ' + rows.length + ' 通过' : '待验证'}</span></div>
    <div class="q-rows">${rows
      .map(
        (x, i) => `<div class="between" style="--i:${i}">
      <span class="row">${icon(x.ok == null ? 'circle-dashed' : x.ok ? 'circle-check' : 'circle-x')}${x.label}</span>
      <small class="${x.ok == null ? 'muted' : x.ok ? 'q-ok' : 'q-error'}">${x.ok == null ? '待执行' : !x.ok ? '结果异常' : i === 5 ? '结构有效' : x.actual ? '已放行' : '已拦截'}</small>
    </div>`,
      )
      .join('')}</div>
    ${bad ? `<div class="q-warning">${bad.why}</div>` : ''}`
  }

  function render(el) {
    const list = Flow.catalog(),
      n = list.find((x) => x.ref === selected)
    const key = n.ref,
      refs = references(key),
      fixed = locked(key)
    const live = versions(key)
    if (!drafts.has(key) || drafts.get(key).version !== n.version)
      drafts.set(key, { ...pick(n), fault: '' })
    const d = drafts.get(key)
    const changed = () => n.prompt !== d.prompt.trim() || n.rule !== d.rule.trim()
    const fingerprint = () =>
      JSON.stringify([d.prompt, d.rule, d.fault, n.version, references(key)])
    el.innerHTML = `<section class="quality">
      <header class="between"><div><h1>公共节点</h1><p>验证并发布新版。引用它的模板下次运行时自动更新。</p></div></header>
      <div class="q-grid">
        <aside class="card q-list">
          <div class="between q-pad"><b>公共节点</b><small class="muted">${list.length} 个</small></div>
          <nav aria-label="公共节点">${list.map((x) => `<button type="button" class="row" data-ref="${x.ref}" aria-pressed="${key === x.ref}">${icon(x.ic, 17)}<span class="grow">${esc(x.name)}</span><small>v${esc(x.version)}</small></button>`).join('')}</nav>
        </aside>
        <div class="q-main">
          <section class="card q-pad">
            <div class="between q-wrap"><div class="row"><span class="q-avatar">${icon(n.ic, 21)}</span><div><h2>${esc(n.name)}</h2><small class="muted">${esc(n.pack)} · 产物为${esc(n.out)}</small></div></div>
            ${btn('history', '版本历史', 'history', 'small')}</div>
            <div class="q-path row"><span>当前 v${esc(n.version)}</span>${icon('arrow-right', 15)}<span>候选 v${next(n)}</span><small class="grow"></small><small data-q-status></small></div>
            <form class="q-form">
              <label class="field">节点指令<textarea rows="4" data-q-field="prompt" maxlength="1200">${esc(d.prompt)}</textarea></label>
              <label class="field">验收条件<textarea rows="3" data-q-field="rule" maxlength="900">${esc(d.rule)}</textarea></label>
            </form>
            <div class="between q-wrap">${btn('sample', '补充示例要求', 'sparkles', 'small')}${btn('reset', '还原当前版', 'rotate-ccw', 'small')}</div>
          </section>
          <section class="card q-pad q-impact">
            <div class="between"><b>发布影响</b><small class="muted">${refs.length} 个模板</small></div>
            <div class="row q-wrap">${refs.map((t) => `<span class="tag ${t.builtin ? '' : 'blue'}">${icon(t.builtin ? 'building-2' : 'user', 13)} ${esc(t.name)}</span>`).join('')}</div>
            <div class="row muted">${icon('lock-keyhole', 15)}${fixed.length} 个未结束的运行保留快照，个人独立节点不受影响。</div>
          </section>
        </div>
        <aside class="card q-pad q-lab">
          <div role="status" data-q-results>${checks(d.results)}</div>
          <label class="field">模拟故障<select data-q-field="fault">${[
            ['', '无故障'],
            ['missing', '省略证据检查'],
            ['stale', '忽略轮次校验'],
            ['contract', '输出契约变更'],
          ]
            .map(
              ([k, name]) =>
                `<option value="${k}" ${d.fault === k ? 'selected' : ''}>${name}</option>`,
            )
            .join('')}</select></label>
          <div class="q-actions">${btn('test', '运行验证', 'play')}${btn('publish', '发布候选版', 'upload', 'primary', 'disabled')}</div>
          <p>通过隔离样例检查证据与流程结构。文字内容仍需人工评审。发布仅在此浏览器生效。</p>
        </aside>
      </div></section>`
    const root = el.querySelector('.quality'),
      find = (id) => root.querySelector('[data-quality="' + id + '"]')
    const ready = () => changed() && d.results?.every((x) => x.ok) && d.signature === fingerprint()
    const sync = () => {
      find('publish').disabled = !ready()
      find('test').disabled = !d.prompt.trim() || !d.rule.trim()
      root.querySelector('[data-q-status]').textContent = d.restore
        ? '恢复自 v' + d.restore
        : changed()
          ? '已修改'
          : '与当前版一致'
    }
    sync()
    root.addEventListener('input', (e) => {
      const field = e.target.dataset.qField
      if (!field) return
      d[field] = e.target.value
      if (field !== 'fault') delete d.restore
      if (d.results) {
        delete d.results
        root.querySelector('[data-q-results]').innerHTML = checks()
      }
      sync()
    })
    root.addEventListener('click', (e) => {
      const ref = e.target.closest('[data-ref]')?.dataset.ref
      if (ref) {
        selected = ref
        return render(el)
      }
      switch (e.target.closest('[data-quality]')?.dataset.quality) {
        case 'arch':
          return arch()
        case 'sample':
          d.prompt = n.prompt + '\n交回「' + n.out + '」前逐项列出来源与核对结果。'
          d.rule = n.rule + '\n缺少本次运行编号、节点编号或本轮证据时停止放行。'
          delete d.restore
          delete d.results
          return render(el)
        case 'reset':
          drafts.delete(key)
          return render(el)
        case 'test':
          d.results = testPlan(n, d, refs)
          d.signature = fingerprint()
          root.querySelector('[data-q-results]').innerHTML = checks(d.results)
          sync()
          if (!changed() && d.results.every((x) => x.ok))
            Studio.toast('基准检查通过。修改后再验证即可发布。')
          return
        case 'history': {
          const all = [pick(n), ...live.map((x) => x.previous)]
          const dlg = Studio.modal(
            esc(n.name) + ' · 版本历史',
            `<section class="q-history">
            <small class="muted">回滚会将历史内容带回候选版。重新验证和发布后生效，已有记录全部保留。</small>
            ${all
              .map(
                (v, i) => `<article class="q-version">
              <div class="between"><b>v${esc(v.version)} ${live[i]?.from ? ' · 恢复自 v' + esc(live[i].from) : ''}</b>
              ${i ? btn('restore', '回滚到此版', 'rotate-ccw', 'small', 'data-index="' + i + '"') : '<span class="tag green">当前</span>'}</div>
              <p>${esc(v.prompt)}</p><p class="muted">${esc(v.rule)}</p>
            </article>`,
              )
              .join('')}</section>`,
          )
          dlg.querySelectorAll('[data-quality="restore"]').forEach(
            (button) =>
              (button.onclick = () => {
                const prior = all[Number(button.dataset.index)]
                drafts.set(key, { ...prior, version: n.version, restore: prior.version, fault: '' })
                Studio.close()
                render(el)
                Studio.toast('已载入历史内容，请重新验证')
              }),
          )
          return
        }
        case 'publish': {
          if (!ready()) return
          const dlg = Studio.modal(
            '确认发布 · ' + esc(n.name),
            `<section class="q-history">
            <div class="row"><span class="tag green">6 项已通过</span>候选 v${next(n)}</div>
            <p>${esc(d.prompt)}</p><p>${esc(d.rule)}</p>
            <div class="q-path">${refs.length} 个模板下次启动生效。${fixed.length} 个未结束的运行继续使用原版本。</div>
          </section>`,
            btn('cancel', '取消') + btn('commit', '已复核，确认发布', 'check', 'primary'),
          )
          dlg.querySelector('[data-quality="cancel"]').onclick = () => Studio.close()
          dlg.querySelector('[data-quality="commit"]').onclick = () => {
            if (!ready() || Flow.catalog().find((x) => x.ref === key).version !== n.version) {
              Studio.close()
              render(el)
              return Studio.toast('候选版或引用范围已变，请重新验证')
            }
            const release = { version: next(n), prompt: d.prompt.trim(), rule: d.rule.trim() }
            Flow.db.published[key] = release
            Flow.db.releases.unshift({
              key,
              ...release,
              previous: pick(n),
              time: Date.now(),
              from: d.restore || '',
            })
            Flow.save()
            drafts.delete(key)
            Studio.close()
            render(el)
            Studio.toast('已发布 v' + release.version + '，新运行将采用此版')
          }
        }
      }
    })
  }

  async function arch() {
    const layer = (style, glyph, name, role, body) => `
      <div class="qa-layer ${style}">
        <span class="qa-symbol">${icon(glyph, 19)}</span>
        <div><b>${name}</b><small>${role}</small></div>
        <div class="qa-duty">${body}</div>
      </div>`
    const split = `<svg class="qa-wires" viewBox="0 0 600 17" preserveAspectRatio="none" aria-hidden="true">
      <path d="M300 0V17 M96 17V14Q96 8 102 8H498Q504 8 504 14V17" />
    </svg>`
    const workers = [
      ['monitor', '前端开发', '逐行显示库存不足'],
      ['braces', '后端开发', '防止重复扣减'],
      ['clipboard-check', '用例设计', '覆盖并发与旧接口'],
    ]
    const dlg = Studio.modal(
      '工作流架构与 BH 接入',
      `<section class="q-arch">
      <div class="between q-wrap"><b class="row">${icon('boxes', 19)} 商品库存批量调整</b><span class="tag blue">目标架构 · 本地演练</span></div>
      <div class="qa-stack" aria-label="任务委派、工作流编排、调度、并行执行和验收">
        ${layer(
          'qa-person',
          'message-circle',
          '融融',
          '未来 · 全天候个人 Agent',
          '只负责委派任务、向你汇报进度和结果。',
        )}
        ${layer(
          'qa-orchestra',
          'workflow',
          '流程助手',
          '独立工作流编排 Agent',
          '起草计划，协调跨节点约定。汇合冲突时给出诊断与建议，不逐节点复审，也不审批。',
        )}
        ${layer(
          'qa-engine',
          'cpu',
          'BH 调度器',
          '执行客观契约',
          '锁定版本，核对输入、时间窗与环境。20:00 起允许启动，唤醒后再复核，汇合时核验输出、Git 变更与本轮证据。',
        )}
        ${split}
        <div class="qa-workers">
          ${workers.map(([ic, title, example]) => `<div><b>${icon(ic, 16)}${title}</b><span>${example}</span></div>`).join('')}
        </div>
        <div class="qa-notes">节点会话按 Pack 或提示词执行，各自完成本地语义自检。</div>
        <div class="qa-merge">${split}</div>
        ${layer(
          'qa-review',
          'shield-check',
          '独立评审',
          '按风险触发',
          '库存扣减可能导致超卖时，让另一位 AI 复核幂等与并发。关键决策由人确认，验收失败退回修复，超限转人工。',
        )}
      </div>
      <details class="qa-conflict">
        <summary>如果前后端对库存不足的处理不一致，谁来决定？</summary>
        <p>前端准备逐行展示错误，后端却整批拒绝。交接检查发现联调契约不匹配，暂停汇合。流程助手定位分歧，建议两种处理方案。负责人确认业务口径后，受影响的分支重跑并重新验收。已有证据留档，代码变更不会自动撤销。</p>
      </details>
      <div class="q-connection" data-q-connection role="status">${icon('activity')} 正在核对本机能力…</div>
      <details><summary>BH 现有能力、演练边界与存储位置</summary>
        <div class="q-frame">
          <div><b>BH 现有模块</b><p>SuperAgent 按开关启用。Mission 引擎管理运行记录与检查点，经本机控制台调用定时任务和研发任务。团队模板随 BH 管理。</p></div>
          <div><b>当前演练</b><p>角色协作、调度、验收和节点发布在浏览器中模拟，不写入真实 Mission。本机预览的真实会话入口独立运行，需手动确认发送。</p></div>
        </div>
        <p>公司模板 · <code>blend-heart/agentic-workflow/templates/missions/</code></p>
        <p>个人模板 · <code>~/.config/blend-heart/superagent/templates/missions/</code></p>
        <p>正式接入需将定义转换为兼容的 Mission，连接环境检查、Git 证据、持久化事件和审批权限。切换会话后端需分别适配发送、回执和终端。</p>
      </details>
    </section>`,
      '',
      true,
    )
    const target = dlg.querySelector('[data-q-connection]')
    let c
    try {
      c = await Studio.capabilities()
    } catch {
      c = { console: false }
    }
    if (!target.isConnected) return
    const text = !c
      ? '离线演练 · 在本机预览中可核对 BH 接入状态'
      : !c.console
        ? '当前工作区的 BH 控制台未连接，仍可离线演练'
        : 'BH 已连接　·　托管会话' +
          (c.managed ? '可用' : '未就绪') +
          '　·　' +
          (c.superagent
            ? 'SuperAgent 可读，' + c.templates + ' 个模板，' + c.missions + ' 个运行'
            : '未读取到 SuperAgent 接口')
    target.innerHTML = icon(c?.console ? 'circle-check' : 'info') + esc(text)
  }
  globalThis.Quality = Object.freeze({ render, arch })
})()
