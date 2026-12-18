// Offline artifact fixtures. The UI never reads project files or treats a prompt as an output.
;(() => {
  'use strict'
  const esc = (s) => Studio.esc(String(s ?? ''))
  const icon = (name, size = 16) => Studio.icon(name, size)
  const formats = {
    doc: ['文档', 'file-text'],
    code: ['代码', 'file-code'],
    test: ['测试', 'clipboard-check'],
  }
  const titles = {
    req: '需求说明',
    plan: '设计方案',
    sign: '评审结论',
    ui: '前端改动',
    api: '接口改动',
    fix: '修复记录',
    tests: '用例设计',
    qa: '验收报告',
    join: '联调报告',
    ship: '交付记录',
    other: '节点结果',
  }
  function identify(n) {
    if (Object.hasOwn(titles, n.ref)) return n.ref
    const label = n.name || ''
    return (
      [
        ['req', /需求|调研/],
        ['tests', /用例设计|用例清单/],
        ['plan', /方案设计|详细设计/],
        ['sign', /确认|签字|评审/],
        ['fix', /修复/],
        ['ui', /前端|界面|页面/],
        ['join', /联调|集成/],
        ['qa', /验收|回归|测试/],
        ['api', /后端|接口|代码实现/],
        ['ship', /交付|归档/],
      ].find(([, match]) => match.test(label))?.[0] || 'other'
    )
  }
  function format(n) {
    const k = identify(n)
    if (['api', 'ui', 'fix'].includes(k)) return 'code'
    if (['tests', 'qa', 'join'].includes(k)) return 'test'
    return 'doc'
  }
  const readable = (n) => !!n.receipt?.valid
  const hint = (body) => `<p class="ar-hint">${esc(body)}</p>`
  function table(head, rows) {
    return `<table class="ar-table"><thead><tr>${head.map((x) => `<th scope="col">${esc(x)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((row) => `<tr>${row.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  }

  const inventory = {
    objective: '运营人员可以一次修改多条库存。部分商品库存不足时，成功行保留结果，失败行单独说明。',
    constraints: [
      '逐行展示结果，保留原有单条入口。',
      '同一批次重复提交不得重复扣减。',
      '库存不足时返回行号、商品与可用数量。',
    ],
    design:
      '沿用单条写入的库存约束。批量接口为每项生成独立幂等键，在事务内校验版本并扣减。前端仅允许重试失败行。',
    contract: [
      ['batchId', '区分批次，重试沿用原值'],
      ['items[].sku', '按商品定位库存记录'],
      ['results[].error', '返回失败行原因，成功行为空'],
    ],
    ui: [
      ['-', 'showToast("批量操作已提交")'],
      ['+', 'const failed = rows.filter(row => row.error)'],
      ['+', 'showRowErrors(failed)'],
      ['+', 'allowRetry(failed.map(row => row.id))'],
    ],
    api: [
      ['-', 'return updateStock(sku, delta)'],
      ['+', 'const key = [batchId, rowId]'],
      ['+', 'return applyOnce(key, () =>'],
      ['+', '  updateIfAvailable(sku, delta, version)'],
      ['+', ')'],
    ],
    cases: [
      ['正常扣减', '库存 8，扣减 3', '可用库存变为 5'],
      ['不足提示', '库存 2，扣减 3', '库存保持 2，定位失败行'],
      ['重复提交', '相同批次与行号重发', '不再扣减'],
      ['兼容旧入口', '从原单条入口调整', '原流程仍可用'],
    ],
  }
  const pagination = {
    objective: '查看分页列表时，末页保持稳定，列表为空时给出明确提示。',
    constraints: ['筛选条件变化后回到第一页。', '末页禁用下一页，空列表不请求无效页。'],
    design: '服务端返回本次筛选的总数，前端用当前页和总数推导翻页状态。',
    contract: [
      ['page', '当前页，从 1 开始'],
      ['total', '实际命中总条数'],
    ],
    ui: [
      ['-', 'next.disabled = false'],
      ['+', 'next.disabled = page * size >= total'],
    ],
    api: [
      ['-', 'return rows'],
      ['+', 'return { rows, total: count(filters) }'],
    ],
    cases: [
      ['末页', '20 条，每页 10 条', '第 2 页禁用下一页'],
      ['无结果', '筛选无匹配项', '显示空状态'],
      ['中间页', '共有 3 页，停在第 2 页', '允许翻页'],
    ],
  }
  const generic = {
    objective: '采用渐进式变更，保留现有入口。输入异常时用户应能定位并修正问题。',
    constraints: [
      '正确输入产生唯一可核对的结果。',
      '异常输入不产生写入，显示可操作的提示。',
      '历史调用仍可使用既有路径。',
    ],
    design: '在输入边界统一校验。通过后复用原处理函数，失败时直接返回字段和原因。',
    contract: [
      ['input', '当前业务参数'],
      ['result', '处理结果与可追踪标识'],
      ['issues', '字段与失败原因'],
    ],
    ui: [
      ['-', 'submit(form)'],
      ['+', 'const issues = validate(form)'],
      ['+', 'if (issues.length) return showIssues(issues)'],
      ['+', 'submit(form)'],
    ],
    api: [
      ['-', 'return save(input)'],
      ['+', 'const issues = validate(input)'],
      ['+', 'return issues.length ? { issues } : save(input)'],
    ],
    cases: [
      ['正常路径', '输入合法参数', '返回预期结果'],
      ['异常路径', '缺少必要字段', '显示提示，不写入数据'],
      ['兼容路径', '使用旧版输入', '既有路径可用'],
    ],
  }
  function documentBody(r, n, kind) {
    const scenario = String(r.goal) + ' ' + String(r.context || '')
    const ex = /库存|扣减/.test(scenario) ? inventory : /分页/.test(scenario) ? pagination : generic
    const clauses = `<ul>${ex.constraints.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
    const contract = table(['字段', '处理约定'], ex.contract)
    switch (kind) {
      case 'req':
        return `<h4>目标</h4><p>${ex.objective}</p><h4>验收边界</h4>${clauses}`
      case 'plan':
        return `<h4>处理流程</h4><p>${ex.design}</p><h4>接口约定</h4>${contract}
        <h4>回退方案</h4><p>先关闭新增入口，保留已提交记录，核对受影响范围后再决定是否需要补偿。</p>`
      case 'sign':
        return `<h4>决定</h4><p>${esc(n.reason || '等待确认')}</p><h4>本次核对范围</h4>${clauses}`
      case 'ship':
        return `<h4>交付范围</h4><p>${ex.objective}</p><h4>上线前复核</h4>${clauses}
        <h4>回退与追踪</h4><p>先停用变更入口，复核本轮提交、测试记录和已写数据。工作流回退只撤销交付资格。</p>`
      case 'ui':
      case 'api':
      case 'fix': {
        const ui = kind === 'ui'
        const diff = ui ? ex.ui : ex.api
        return `<p>${ui ? ex.constraints[0] : ex.design}</p>
        <div class="ar-diff"><div class="between"><b>${ui ? '界面逻辑' : '服务逻辑'} · 示例伪代码</b><span>+${diff.length - 1}　−1</span></div>
        <pre>${diff.map(([symbol, line]) => `<code class="${symbol === '+' ? 'ar-add' : 'ar-remove'}"><i>${symbol}</i>${esc(line)}</code>`).join('')}</pre></div>
        ${n.receipt?.agreement ? `<p>交接约定　${esc(n.receipt.agreement)}</p>` : ''}
        ${n.matt ? `<h4>阶段记录</h4><p>${(n.receipt?.stages || []).map((x) => esc({ design: '详细设计', implementation: '实现', unit: '单元测试' }[x] || x)).join(' → ')}</p>` : ''}`
      }
      case 'qa':
      case 'join':
      case 'tests': {
        const ran = kind !== 'tests'
        const result = n.status === 'done' ? '达标' : '待核对'
        return `<p>${ran ? '示例报告展示本次核对的关键路径，实际通过情况以真实执行器的记录为准。' : '按用户行为拆分用例，运行时记录每项的实际结果。'}</p>
        ${table(
          ['场景', '输入', '预期', ...(ran ? ['示例结果'] : [])],
          ex.cases.map((row) => [...row, ...(ran ? [result] : [])]),
        )}
        ${kind === 'join' ? `<h4>联调约定</h4>${contract}` : ''}`
      }
      default:
        return `<p>${esc(n.name)}的交付记录关联到「${esc(r.goal)}」。</p>
        ${table(
          ['记录项', '本次交回'],
          [
            ['产物名称', n.receipt.out],
            ['来源版本', n.receipt.version],
            ['处理记录', n.reason || '无附加说明'],
          ],
        )}`
    }
  }

  function content(r, n, valid) {
    if (!readable(n))
      return hint(
        n.receipt ? '回执中缺少本轮有效产物，请查看证据。' : '本次尝试未交回产物。这里显示的是预期产物名称。',
      )
    if (!valid) return hint('该回执与本次尝试不匹配。为避免误读，已隐藏正文，请查看证据。')
    const kind = identify(n)
    return `<article class="ar-paper"><small>${titles[kind]}　/　示例内容</small><h3>${esc(r.goal)}</h3>
      ${documentBody(r, n, kind)}</article>`
  }

  function evidence(r, n, checks) {
    const a = n.receipt || {}
    const rows = [
      ['运行 / 节点 / 尝试', [r.id, n.id, n.attempt].join(' / '), [a.run, a.id, a.attempt].join(' / ')],
      ['版本', n.version, a.version],
      ['产物', n.out, a.out],
    ]
    if (n.binding?.repo)
      rows.push(
        ['系统 / 分支', n.binding.repo + ' / ' + n.binding.branch, [a.repo, a.branch].join(' / ')],
        ['基线 → 提交', n.binding.base + ' → ' + n.binding.head, [a.base, a.head].join(' → ')],
      )
    if (n.agreement) rows.push(['交接约定', n.resolution || n.agreement, a.agreement])
    if (n.designRevision) rows.push(['设计修订', n.designRevision, a.designRevision])
    return `<div class="ar-evidence">${n.reason ? hint(n.reason) : ''}
      <h3>BH 交接检查</h3>
      ${
        n.receipt
          ? `<div class="ar-checks">${checks.map(([key, ok]) => `<div class="between"><span>${esc(key)}</span><span class="tag ${ok ? 'green' : 'red'}">${ok ? '通过' : '拒绝'}</span></div>`).join('')}</div>
      ${table(['核对项', '派工要求', '实际交回'], rows)}`
          : hint('没有本次回执，无法完成核验。')
      }
      <h4>验收条件</h4><p>${esc(n.rule)}</p>
      ${n.peerReview ? `<h4>另一位 AI 复核 · 模拟</h4><p>${n.peerResult === 'pass' ? '通过' : n.peerResult === 'reject' ? '退回' : n.peerPending ? '等待复核' : '尚未复核'}${n.peerNote ? ' · ' + esc(n.peerNote) : ''}</p>` : ''}
      ${n.session ? `<small>会话　<code>${esc(n.session)}</code></small>` : ''}
    </div>`
  }

  function open(r, n, historical = false) {
    if (!n) return Studio.toast('未找到对应尝试')
    const all = Engine.nodes(r.template)
    const current = all.filter((x) => x.receipt || x.id === n.id)
    const previous = r.attempts || []
    const checks = Engine.inspect(r, n, n.receipt)
    const valid = !!n.receipt && checks.every(([, ok]) => ok)
    const old = historical || !all.includes(n)
    const counted = !old && Engine.deliverable(r, n)
    const status = old
      ? '历史快照 · 不计入交付'
      : counted
        ? '本轮已确认'
        : !n.receipt
          ? '暂无回执'
          : !valid
            ? '核验未通过'
            : '尚未计入交付'
    const title = (n.receipt ? '' : '预期 · ') + n.out
    const dlg = Studio.modal(
      title,
      `<section class="ar-reader">
      <div class="ar-source">
        <div class="ar-meta"><span class="tag blue">演示样例</span>
          <span class="tag ${counted ? 'green' : 'amber'}">${status}</span>
          <small>仅供阅读，未读取或生成真实文件</small>
        </div>
        <div class="ar-origin">
          <label>来源节点<select data-ar-source aria-label="切换本轮产物">${current.map((x, i) => `<option value="${i}" ${x.id === n.id ? 'selected' : ''}>${esc(x.name)} · ${esc(x.out)}</option>`).join('')}</select></label>
          <small>运行 #${esc(r.id)}　·　第 ${n.attempt} 次　·　${esc(n.pack || n.kind)}${n.ref ? ' v' + esc(n.version) : ''}</small>
        </div>
      </div>
      <div class="ar-tabs" role="tablist" aria-label="产物阅读">
        ${[
          ['body', '正文', 'file-text'],
          ['proof', '证据', 'shield-check'],
          ['history', '历史', 'history'],
        ]
          .map(
            ([id, name, glyph]) =>
              `<button type="button" role="tab" aria-controls="ar-panel" data-ar-tab="${id}" id="ar-${id}">${icon(glyph, 15)}${name}</button>`,
          )
          .join('')}
      </div>
      <div id="ar-panel" class="ar-panel" role="tabpanel" tabindex="0"></div>
    </section>`,
      '',
      true,
    )
    const root = dlg.querySelector('.ar-reader')
    const tabs = [...root.querySelectorAll('[data-ar-tab]')]
    const panel = root.querySelector('.ar-panel')
    const history = () => {
      const past = previous
        .map((x, i) => ({ x, i }))
        .filter(({ x }) => x.id === n.id)
        .reverse()
      const present = all.find((x) => x.id === n.id)
      const item = (x, i) => `<button type="button" data-ar-try="${i}">
        ${icon(i === -1 ? 'file-text' : 'archive', 17)}<span class="grow"><b>${esc(x.name)} · 第 ${x.attempt} 次</b>
        <small>${esc(x.out)}　·　${x.receipt ? '有回执' : '无回执'}</small></span>
        <span class="tag">${i === -1 ? '当前' : '历史'}</span>${icon('chevron-right')}</button>`
      return `<div class="ar-history">${present ? item(present, -1) : ''}
        <p>${past.length ? '以下尝试只供追溯，不计入当前交付。' : '该节点没有更早的尝试。'}</p>
        ${past.map(({ x, i }) => item(x, i)).join('')}</div>`
    }
    function selectTab(id) {
      for (const button of tabs) {
        const selected = button.dataset.arTab === id
        button.setAttribute('aria-selected', String(selected))
        button.tabIndex = selected ? 0 : -1
      }
      panel.setAttribute('aria-labelledby', 'ar-' + id)
      panel.innerHTML =
        id === 'body' ? content(r, n, valid) : id === 'proof' ? evidence(r, n, checks) : history()
      dlg.querySelector('.modal-body').scrollTop = 0
    }
    root.querySelector('[data-ar-source]').onchange = (e) => open(r, current[Number(e.target.value)])
    root.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-ar-tab]')
      if (tab) selectTab(tab.dataset.arTab)
      const item = e.target.closest('[data-ar-try]')
      if (item) {
        const index = Number(item.dataset.arTry)
        open(r, index === -1 ? all.find((x) => x.id === n.id) : previous[index], index !== -1)
      }
    })
    root.addEventListener('keydown', (e) => {
      const index = tabs.indexOf(e.target)
      if (index < 0 || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
      e.preventDefault()
      const next = tabs[(index + (e.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length]
      selectTab(next.dataset.arTab)
      next.focus()
    })
    selectTab(valid ? 'body' : 'proof')
  }

  function summary(r) {
    const all = Engine.nodes(r.template)
    const confirmed = all.filter((n) => Engine.deliverable(r, n))
    const pending = all.filter((n) => !n.receipt && n.status !== 'skipped')
    const unchecked =
      all.length - confirmed.length - pending.length - all.filter((n) => n.status === 'skipped').length
    return `<section class="card ar-summary" aria-label="本轮产物概览">
      <div class="between wrap"><h3>产物概览</h3>
        <small>已确认 ${confirmed.length} 份　·　未确认回执 ${unchecked} 份　·　预期未交 ${pending.length} 份</small></div>
      <div class="ar-categories">${Object.entries(formats)
        .map(([key, [label, glyph]]) => {
          const group = confirmed.filter((n) => format(n) === key)
          const first = group[0]
          const card = `<span class="ar-type">${icon(glyph, 18)}${label}</span><b>${group.length}</b>${first ? icon('chevron-right', 15) : ''}`
          return first
            ? Studio.btn('artifact:' + first.id, card, '', 'ar-category', '阅读' + label + ' · ' + first.out)
            : `<div class="ar-category muted">${card}</div>`
        })
        .join('')}</div>
      <small>示例内容仅供预览。仅统计本轮有效产物，历史尝试单独保留。</small>
    </section>`
  }

  globalThis.Artifacts = Object.freeze({ open, summary, format, content, evidence })
})()
