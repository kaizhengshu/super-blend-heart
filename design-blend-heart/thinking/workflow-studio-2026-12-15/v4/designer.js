// Shared node form and structured workflow editor. No framework or external assets.
;(() => {
  'use strict'
  const esc = (s) => Studio.esc(String(s ?? ''))
  const ico = (name, size = 16) => Studio.icon(name, size)
  const copy = (o) => structuredClone(o)
  const uid = () =>
    'd' + Array.from(crypto.getRandomValues(new Uint32Array(2)), (v) => v.toString(36)).join('')
  const kinds = {
    agent: ['模型任务', 'bot'],
    human: ['人工', 'user-round'],
    script: ['脚本', 'terminal'],
  }
  const environments = ['工作区', '开发工具链', '测试环境', '浏览器', '脚本运行器']
  const editing = ['name', 'kind', 'prompt', 'rule', 'out']
  const labels = { name: '节点名称', prompt: '节点指令', out: '预期产物', rule: '验收条件' }
  const byType = {
    agent: { ...labels, time: '限制启动时段' },
    human: {
      ...labels,
      prompt: '人工待办',
      rule: '放行条件',
      out: '结果记录要求',
      time: '限制待办开放时段',
    },
    script: {
      ...labels,
      prompt: '脚本用途',
      rule: '成功判据',
      out: '结果与日志',
      time: '限制启动时段',
    },
  }
  const options = (list, value, name = (v) => v) =>
    list
      .map(
        (v) =>
          `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(name(v))}</option>`,
      )
      .join('')
  const label = (n, key) => `<span data-d-label="${key}">${byType[n.kind][key]}</span>`
  const field = (n, key, limit, rows) => {
    const props = `data-d-field="${key}" maxlength="${limit}" required`
    return `<label class="field">${label(n, key)}${
      rows
        ? `<textarea ${props} rows="${rows}">${esc(n[key])}</textarea>`
        : `<input ${props} value="${esc(n[key])}">`
    }</label>`
  }
  const packFor = (n) => (n.kind === 'agent' ? n.pack || 'chat' : kinds[n.kind][0])
  const checklist = (n) => (Array.isArray(n.checklist) ? n.checklist.join('\n') : n.checklist || '')
  function fields(n, compact = false, parallel = false) {
    const packs = [
      ...new Set([
        'chat',
        ...Studio.catalog()
          .filter((item) => item.kind === 'agent')
          .map(packFor),
      ]),
    ]
    if (n.kind === 'agent' && n.pack && !packs.includes(n.pack)) packs.push(n.pack)
    const [from, to] = (n.window || '20:00-08:00').split('-')
    const env = [...new Set([...environments, n.env].filter(Boolean))]
    return `<section class="ds-fields" data-kind="${esc(n.kind)}">
      ${field(n, 'name', 48)}
      <div class="ds-grid">
        <label class="field">节点类型<select data-d-field="kind">${options(Object.keys(kinds), n.kind, (v) => kinds[v][0])}</select></label>
        <label class="field ds-automatic">运行环境<select data-d-field="env">${options(env, n.env)}</select></label>
        <label class="field ds-for-human">负责人或角色<input data-d-field="assignee" maxlength="80" value="${esc(n.assignee)}" placeholder="如产品负责人"></label>
      </div>
      <div class="ds-for-agent ds-subfields">
        ${compact ? `<details class="fold"><summary>执行 Pack 与内部进度</summary>` : ''}
        <label class="field ds-pack">执行 Pack<select data-d-field="pack">${options(packs, packFor(n))}</select></label>
        <label class="field ds-matt" ${n.pack === 'mattpocock' ? '' : 'hidden'}>Pack 内部进度<select data-d-field="matt">${options(['', 'track', 'gate'], n.matt || '', (x) => (x === 'gate' ? '三阶段 · 详细设计后需确认' : x === 'track' ? '三阶段 · 同一会话连续执行' : '只展示整体结果'))}</select><small>详细设计 → 实现 → 单元测试。共用题目、会话和分支。</small></label>
        ${compact ? '</details>' : ''}
      </div>
      <div class="ds-for-script ds-subfields">
        <label class="field">脚本引用 · 登记 ID<input data-d-field="scriptRef" maxlength="96" value="${esc(n.scriptRef)}" placeholder="如 inventory-check"></label>
        <label class="field">参数（可选）<input data-d-field="args" maxlength="1000" value="${esc(n.args)}" placeholder="如 --scope inventory"></label>
        <small>仅模拟登记脚本的运行结果，不执行命令。</small>
      </div>
      ${field(n, 'prompt', 2400, 3)}
      <div class="ds-for-agent ds-autonomy">
        <label class="ds-switch"><input type="checkbox" data-d-field="autonomous" ${n.autonomous ? 'checked' : ''}>自主执行，不主动提问</label>
        <small>按已确认方案直接做。遇到可逆的小决定自行选择，交付时列出假设。</small>
        <details class="fold"><summary>查看执行规则 · 模拟</summary><p>${esc(Engine.autonomy)}</p><small>仍保留设计确认、AI 复核和人工放行。演练不向模型发送指令。</small></details>
      </div>
      <label class="field ds-for-human">核对清单 · 每行一项<textarea rows="3" data-d-field="checklist" maxlength="2400" placeholder="核实需求范围&#10;确认回退方案">${esc(checklist(n))}</textarea><small>填写后须逐项勾选才能通过。</small></label>
      ${field(n, 'rule', 1000, 2)}
      ${field(n, 'out', 100)}
      <label class="ds-switch ds-for-human"><input type="checkbox" data-d-field="evidenceRequired" ${n.evidenceRequired ? 'checked' : ''}>通过时必须填写办理结果或凭据</label>
      <label class="field ds-automatic ds-repo">代码仓库（系统 ID）<input data-d-field="repo" maxlength="48" placeholder="留空表示不写代码" value="${esc(n.repo || '')}"></label>
      <label class="ds-switch ds-automatic"><input type="checkbox" data-d-field="manual" ${n.manual && n.kind !== 'human' ? 'checked' : ''}>完成后需人工确认</label>
      <label class="ds-switch ds-automatic"><input type="checkbox" data-d-field="peerReview" ${n.peerReview ? 'checked' : ''}>另一位 AI 复核（模拟）</label>
      <small class="ds-automatic ds-peer-info">另开会话核对本轮产物。已设置的人工确认仍保留。</small>
      <label class="ds-switch"><input type="checkbox" data-d-field="timed" ${n.window ? 'checked' : ''}>${label(n, 'time')} <small>北京时间</small></label>
      <div class="ds-times">
        <div class="row"><input aria-label="开始时间" data-d-field="from" type="time" value="${esc(from)}"><span>至</span><input aria-label="结束时间" data-d-field="to" type="time" value="${esc(to)}"></div>
        <small>结束时间早于开始时间时跨天。时段只限制开始时间。</small>
      </div>
      <details class="fold ds-automatic" ${parallel || n.agreement ? '' : 'hidden'} ${n.agreement ? 'open' : ''}><summary>并行交接约定</summary>
        <label class="field">本节点模拟回报的字段<input data-d-field="agreement" maxlength="71" placeholder="例如 库存单位=件" value="${esc(n.agreement || '')}"></label>
        <small>仅并行汇合时对比同名字段。值不同会停下，等人决定。</small>
      </details>
      <div class="ds-materials">${globalThis.Materials?.nodeFields?.(n, n.kind) || ''}</div>
    </section>`
  }
  function collect(container, original, validate) {
    const box = container.querySelector('.ds-fields') || container
    const get = (key) => box.querySelector(`[data-d-field="${key}"]`)
    const n = { ...original }
    for (const k of editing) n[k] = validate ? get(k).value.trim() : get(k).value
    if (validate) {
      for (const k of Object.keys(labels)) if (!n[k]) throw Error('请填写' + byType[n.kind][k])
    }
    const human = n.kind === 'human',
      script = n.kind === 'script'
    n.repo = human ? '' : get('repo').value.trim()
    n.env = human ? (original.kind === 'human' ? original.env : '') : get('env').value
    if (validate && n.repo && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/.test(n.repo))
      throw Error('请输入系统 ID，不能填写文件路径')
    n.pack = n.kind === 'agent' ? get('pack').value : kinds[n.kind][0]
    if (n.kind !== original.kind) {
      n.ic = kinds[n.kind][1]
      n.color = human ? 'orange' : script ? 'teal' : 'indigo'
    }
    n.matt = n.kind === 'agent' && n.pack === 'mattpocock' ? get('matt').value : ''
    n.peerReview = !human && get('peerReview').checked
    n.agreement = human ? '' : get('agreement').value.trim()
    n.manual = human || get('manual').checked
    const setOptional = (key, value) => {
      if (Object.hasOwn(original, key) || (Array.isArray(value) ? value.length : value))
        n[key] = value
    }
    setOptional('autonomous', n.kind === 'agent' && get('autonomous').checked)
    setOptional('assignee', human ? get('assignee').value.trim() : '')
    setOptional(
      'checklist',
      human
        ? get('checklist')
            .value.split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
    )
    setOptional('evidenceRequired', human && get('evidenceRequired').checked)
    setOptional('scriptRef', script ? get('scriptRef').value.trim() : '')
    setOptional('args', script ? get('args').value.trim() : '')
    if (validate && n.scriptRef && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(n.scriptRef))
      throw Error('请填写登记脚本 ID，不支持命令或文件路径')
    if (globalThis.Materials?.collectNode) {
      const resources = Materials.collectNode(box, n)
      setOptional('materials', resources.materials || [])
      setOptional('instructionRef', resources.instructionRef || null)
    }
    const a = get('from').value,
      b = get('to').value
    n.window = get('timed').checked ? a + '-' + b : ''
    if (validate && n.window && (!a || !b || a === b))
      throw Error('请设置有效的起止时间，全天执行请取消时段限制')
    if (
      n.ref &&
      (n.pack !== packFor(original) ||
        editing.some((key) => key !== 'name' && n[key] !== original[key]) ||
        ['checklist', 'evidenceRequired', 'scriptRef', 'args', 'instructionRef'].some(
          (key) => JSON.stringify(n[key]) !== JSON.stringify(original[key]),
        ))
    ) {
      n.ref = ''
      n.version = '个人'
    }
    return n
  }
  const read = (container, original) => collect(container, original, true)
  // The same form lives in the designer, the launch preview and the running-node dialog.
  document.addEventListener(
    'input',
    (e) => {
      if (!e.target.matches('[data-d-field="kind"],[data-d-field="pack"]')) return
      const box = e.target.closest('.ds-fields')
      const kind = box.querySelector('[data-d-field="kind"]').value
      box.querySelector('.ds-matt').hidden =
        box.querySelector('[data-d-field="pack"]').value !== 'mattpocock'
      if (box.dataset.kind === kind) return
      if (globalThis.Materials?.nodeFields && Materials.collectNode) {
        const resources = Materials.collectNode(box, { kind: box.dataset.kind })
        box.querySelector('.ds-materials').innerHTML = Materials.nodeFields(
          { ...resources, kind },
          kind,
        )
      }
      box.dataset.kind = kind
      box.querySelectorAll('[data-d-label]').forEach((el) => {
        el.textContent = byType[kind][el.dataset.dLabel]
      })
    },
    true,
  )

  function custom(name = '新任务', kind = 'agent') {
    return {
      ic: kinds[kind][1],
      color: kind === 'human' ? 'orange' : kind === 'script' ? 'teal' : 'indigo',
      pack: kind === 'agent' ? 'chat' : kinds[kind][0],
      id: uid(),
      name,
      kind,
      prompt: '根据上游交付物完成本步工作，并说明变更与风险。',
      out: '处理记录',
      rule: '结果可追溯，说明未完成项并附本轮证据。',
      env: '工作区',
      repo: '',
      matt: '',
      peerReview: false,
      agreement: '',
      manual: kind === 'human',
      window: '',
      ref: '',
      version: '1.0',
    }
  }
  function group(type, nodes) {
    return { id: uid(), type, nodes, ...(type === 'loop' ? { limit: 3 } : {}) }
  }
  function preset(key, name) {
    const n = Studio.catalog().find((item) => item.ref === key)
    return n ? { ...copy(n), id: uid() } : custom(name)
  }
  function loop() {
    const qa = preset('qa', '回归验收'),
      fix = preset('fix', '定向修复')
    if (qa.ref && fix.ref) return group('loop', [qa, fix])
    return group('loop', [
      {
        ...custom('回归验收'),
        prompt: '核对最新变更，运行回归用例并逐项记录结果。',
        out: '验收报告',
        rule: '所有必测项通过，报告对应当前变更。',
        env: '测试环境',
      },
      {
        ...custom('定向修复'),
        prompt: '仅修复本轮报告中的失败项，提交补丁和复测记录。',
        out: '修复补丁',
        rule: '变更未超出失败项范围，已补充回归用例。',
        env: '开发工具链',
      },
    ])
  }
  const button = (action, text, icon = '', classes = 'btn', attrs = '') =>
    `<button type="button" class="${classes}" data-d="${esc(action)}" ${attrs}>${icon ? ico(icon) : ''}${text}</button>`
  const tool = (action, label, icon, disabled = false) =>
    button(
      action,
      '',
      icon,
      'iconbtn',
      `title="${label}" aria-label="${label}" ${disabled ? 'disabled' : ''}`,
    )
  const count = (t) => t.steps.reduce((acc, st) => acc + st.nodes.length, 0)
  const nameOf = (n) => n.name.trim() || '未命名节点'
  const status = (n) =>
    n.ref
      ? `<span class="tag blue">公共节点 · v${esc(n.version)}</span><small>修改内容后独立维护</small>`
      : '<span class="tag">个人节点</span><small>仅作用于当前模板</small>'

  function tile(n, selected, badge = '') {
    const [kind, icon] = kinds[n.kind]
    const sub = [
      badge || kind,
      n.kind === 'human' ? n.assignee || '待办' : n.manual ? '需确认' : '',
      n.window,
    ]
      .filter(Boolean)
      .join(' · ')
    return `<button type="button" class="ds-node ${n.id === selected ? 'is-current' : ''}" data-d="pick" data-node="${esc(n.id)}" aria-pressed="${n.id === selected}">
      <span class="ds-icon ds-${n.kind}">${ico(n.ic || icon, 18)}</span>
      <span class="grow"><b>${esc(nameOf(n))}</b><small>${esc(sub)}</small></span>
      ${n.ref ? ico('link-2', 14) : ''}
    </button>`
  }
  function block(st, i, selected) {
    const isLoop = st.type === 'loop'
    const hasSelection = st.nodes.some((n) => n.id === selected)
    const content =
      st.type === 'single'
        ? tile(st.nodes[0], selected)
        : `<div class="ds-group ds-${st.type}">
        <div class="between"><b class="row">${ico(isLoop ? 'repeat-2' : 'git-fork', 15)}${isLoop ? '验收循环' : '并行执行'}</b>
          ${isLoop ? `<small>最多 ${st.limit} 轮</small>` : button('branch', '添加分支', 'plus', 'ds-text')}
        </div>
        <div class="ds-children">${st.nodes
          .map((n, k) => tile(n, selected, isLoop ? ['检查', '修复'][k] : ''))
          .join(isLoop ? `<span class="ds-return">${ico('repeat-2', 20)}</span>` : '')}</div>
        <small>${isLoop ? '失败后修复并复检，超限转人工' : st.nodes.length + ' 路全部完成后汇合'}</small>
      </div>`
    return `<div class="ds-stage ${hasSelection ? 'is-selected' : ''}" data-pos="${i}" draggable="true">
      <span class="ds-index" title="拖动调整顺序">${ico('grip-vertical', 15)}${String(i + 1).padStart(2, '0')}</span>${content}
    </div>`
  }
  const junction = (p) =>
    `<div class="ds-gap" data-insert="${p}">${tool('insert', '在此添加步骤', 'plus')}</div>`
  const endpoint = (label) => `<div class="ds-end">${label}</div>`
  function canvas(t, sel) {
    if (!t.steps.length)
      return `<div class="ds-empty">${ico('workflow', 34)}<h2>添加第一个步骤</h2><p>选择已验证的公共节点，或自定义任务、并行和循环。</p>${button('add', '选择节点', 'plus', 'btn primary')}</div>`
    return `${endpoint('需求输入')}${t.steps.map((st, i) => junction(i) + block(st, i, sel)).join('')}${junction(t.steps.length)}${endpoint('交付汇总')}`
  }

  let dirty = () => false
  function open(el, template, callbacks) {
    const initial = JSON.stringify(template)
    const undo = [],
      redo = []
    let t = copy(template),
      sel = t.steps[0]?.nodes[0]?.id
    let dragging = -1,
      editingField,
      finished = false
    const current = () => t.steps.findIndex((s) => s.nodes.some((n) => n.id === sel))
    const selected = () => t.steps[current()]?.nodes.find((n) => n.id === sel)
    const original = (n) => Studio.catalog().find((item) => n.ref && item.ref === n.ref)
    const shared = new Map(
      t.steps.flatMap((st) => st.nodes.filter((n) => n.ref).map((n) => [n.id, copy(n)])),
    )
    const snapshot = () => ({ template: copy(t), id: sel })
    dirty = () => !!el.querySelector('.ds-shell') && !finished && initial !== JSON.stringify(t)
    function remember() {
      undo.push(snapshot())
      if (undo.length > 60) undo.shift()
      redo.length = 0
      editingField = undefined
    }
    function history(source, dest) {
      if (!source.length) return
      dest.push(snapshot())
      const entry = source.pop()
      t = entry.template
      sel = entry.id
      editingField = undefined
      render(true)
    }
    function change(operation) {
      remember()
      operation()
      render(true)
    }
    function inspector() {
      const n = selected()
      if (!n)
        return '<div class="ds-help"><h3>节点设置</h3><p>选中节点后，在这里修改节点指令、验收和时间条件。</p></div>'
      const st = t.steps[current()],
        type = st.type,
        index = current()
      return `<div class="ds-hd between">
        <h3>节点设置</h3>
        <div class="row">${tool('up', '上移整步', 'arrow-up', !index)}${tool('down', '下移整步', 'arrow-down', index === t.steps.length - 1)}${tool('duplicate', '复制整步', 'copy')}${tool('remove', type === 'parallel' ? '移除当前分支' : type === 'loop' ? '移除整个循环' : '移除节点', 'trash-2')}</div>
      </div>
      <div class="ds-inside">
        ${type === 'loop' ? `<div class="ds-rule"><label class="between">最大轮次<select data-d-limit>${options([1, 2, 3, 4, 5, 6, 7, 8, 9], st.limit, (x) => x + ' 轮')}</select></label><small>通过即退出，超过上限转人工确认。</small></div>` : ''}
        <div class="ds-source">${status(n)}</div>
        ${fields(n, false, st.type === 'parallel')}
        <div class="ds-bottom">
          ${type === 'single' ? button('parallel', '增加并行分支', 'git-fork', 'btn small') : type === 'parallel' ? button('extract', '移到并行组之后', 'split', 'btn small') : ''}
          ${shared.has(n.id) ? button('restore', '恢复公共引用', 'rotate-ccw', 'btn small', n.ref ? 'hidden' : '') : ''}
        </div>
      </div>`
    }
    const query = (s) => el.querySelector(s)
    const board = () => query('.ds-canvas')
    function updateTools() {
      query('[data-d=undo]').disabled = !undo.length
      query('[data-d=redo]').disabled = !redo.length
      query('.ds-life').textContent = dirty() ? '有未保存修改' : '个人草稿'
    }
    function render(reveal = false) {
      const scrollTop = board()?.scrollTop || 0
      el.innerHTML = `<div class="ds-shell">
        <header class="ds-header">
          ${tool('cancel', '退出设计', 'arrow-left')}
          <div class="grow">
            <input class="ds-title" maxlength="60" aria-label="模板名称" placeholder="输入模板名称" value="${esc(t.name)}">
            <div class="ds-sub"><span class="ds-life"></span> · ${t.steps.length} 步 · ${count(t)} 个节点</div>
          </div>
          <div class="row ds-actions">${button('ai-edit', '流程助手修改', 'sparkles', 'btn')}${button('save', '保存模板', 'check')}${button('run', '保存并运行', 'play', 'btn primary')}</div>
        </header>
        <div class="ds-layout">
          <section class="ds-board card">
            <div class="ds-hd between">
              <div class="row">${button('add', '添加步骤', 'plus', 'btn small')}${button('fork', '并行', 'git-fork', 'ds-text')}${button('loop', '循环', 'repeat-2', 'ds-text')}</div>
              <div class="row">${tool('undo', '撤销', 'undo-2')}${tool('redo', '重做', 'redo-2')}</div>
            </div>
            <div class="ds-canvas">${canvas(t, sel)}</div>
            <div class="ds-foot between"><small>拖动步骤排序，点连线上的 + 插入步骤</small>${button('lint', '检查流程', 'list-checks', 'ds-text')}</div>
          </section>
          <aside class="ds-panel card">${inspector()}</aside>
        </div></div>`
      updateTools()
      board().scrollTop = scrollTop
      if (reveal) query('.ds-node.is-current')?.scrollIntoView({ block: 'nearest' })
      const root = query('.ds-shell')
      root.onclick = click
      root.oninput = input
      root.onfocusout = () => {
        editingField = undefined
      }
      root.ondragstart = (e) => {
        const st = e.target.closest('[data-pos]')
        if (!st) return
        dragging = Number(st.dataset.pos)
        e.dataTransfer.setData('text/plain', String(dragging))
        e.dataTransfer.effectAllowed = 'move'
      }
      const clear = () => query('.ds-drop')?.classList.remove('ds-drop')
      const slot = (target, y) => {
        const st = target.closest('[data-pos]')
        if (!st) return target.closest('[data-insert]')
        const box = st.getBoundingClientRect()
        return y < box.top + box.height / 2 ? st.previousElementSibling : st.nextElementSibling
      }
      root.ondragover = (e) => {
        if (dragging < 0) return
        e.preventDefault()
        clear()
        slot(e.target, e.clientY)?.classList.add('ds-drop')
      }
      root.ondragend = () => {
        dragging = -1
        clear()
      }
      root.ondrop = (e) => {
        const gap = slot(e.target, e.clientY),
          from = dragging
        root.ondragend()
        if (from < 0 || !gap) return
        e.preventDefault()
        const after = Number(gap.dataset.insert)
        move(from, after > from ? after - 1 : after)
      }
    }
    function move(a, b) {
      if (a === b || a < 0 || b < 0 || b >= t.steps.length) return
      change(() => {
        if (current() !== a) sel = t.steps[a].nodes[0].id
        t.steps.splice(b, 0, ...t.steps.splice(a, 1))
      })
    }
    function input(e) {
      const f = e.target
      if (editingField !== f) {
        remember()
        editingField = f
      }
      if (f.matches('.ds-title')) t.name = f.value
      else {
        const st = t.steps[current()],
          n = selected()
        if (f.matches('[data-d-limit]')) st.limit = Number(f.value)
        else Object.assign(n, collect(query('.ds-panel'), n, false))
        query('.ds-source').innerHTML = status(n)
        const restore = query('[data-d=restore]')
        if (restore) restore.hidden = Boolean(n.ref)
        const y = board().scrollTop
        query('.ds-stage.is-selected').outerHTML = block(st, current(), sel)
        board().scrollTop = y
      }
      updateTools()
    }
    function insert(pos, st) {
      change(() => {
        t.steps.splice(pos, 0, st)
        sel = st.nodes[0].id
        for (const n of st.nodes) if (n.ref) shared.set(n.id, copy(n))
      })
    }
    const addFork = (pos) =>
      insert(pos, group('parallel', [preset('ui', '前端开发'), preset('api', '后端开发')]))
    function picker(pos, attach) {
      const lib = Studio.catalog()
      const item = (key, name, note, icon) =>
        button(
          key,
          `<span class="grow"><b>${esc(name)}</b><small>${esc(note)}</small></span>${ico('chevron-right', 14)}`,
          icon,
          'ds-choice',
        )
      const dlg = Studio.modal(
        attach ? '添加并行分支' : '插入步骤',
        `<div class="ds-picker">${attach ? '' : item('fork', '并行执行', '多路同时启动，全部完成后汇合', 'git-fork') + item('loop', '验收循环', '检查、修复与有上限的复检', 'repeat-2')}
          ${item('agent', '自定义任务', '输入要求，交给模型处理', 'bot')}
          ${item('human', '人工确认', '指定负责人，逐项核对后放行', 'user-round')}
          ${item('script', '脚本检查', '由已登记的脚本完成检查', 'terminal')}
          ${lib.length ? '<div class="ds-caption">公共节点 · 自动采用验证通过的版本</div>' : ''}
          ${lib.map((n, i) => item(String(i), n.name, 'v' + n.version + ' · ' + n.out, 'link-2')).join('')}
        </div>`,
      )
      const menu = dlg.querySelector('.ds-picker')
      menu.onclick = (e) => {
        const b = e.target.closest('[data-d]')
        if (!b) return
        const key = b.dataset.d
        Studio.close()
        if (key === 'loop') return insert(pos, loop())
        if (key === 'fork') return addFork(pos)
        const n = lib[key] ? { ...copy(lib[key]), id: uid() } : custom('新任务', key)
        if (key === 'human')
          Object.assign(n, {
            name: '人工确认',
            prompt: '核对上游结果，记录是否继续。',
            out: '确认记录',
            rule: '负责人已确认交付内容与例外情况。',
            assignee: '流程发起人',
            evidenceRequired: true,
            env: '',
          })
        if (key === 'script')
          Object.assign(n, {
            name: '脚本检查',
            prompt: '执行已登记的检查脚本。',
            out: '执行日志',
            rule: '退出码为零并附日志。',
            env: '脚本运行器',
            scriptRef: 'example-check',
          })
        if (!attach) return insert(pos, group('single', [n]))
        change(() => {
          t.steps[pos].type = 'parallel'
          t.steps[pos].nodes.push(n)
          if (n.ref) shared.set(n.id, copy(n))
          sel = n.id
        })
      }
    }

    function remove(st, n) {
      st.nodes.splice(st.nodes.indexOf(n), 1)
      if (st.nodes.length === 1) st.type = 'single'
      sel = st.nodes[0].id
    }
    function submit(mode) {
      const errors = Engine.validate(t)
      if (errors.length) {
        const dialog = Studio.modal(
          '请修正以下内容',
          `<div class="ds-errors">${errors.map((x) => '<p>' + esc(x) + '</p>').join('')}</div>`,
          button('goto', '返回修改', 'arrow-left'),
        )
        dialog.querySelector('[data-d=goto]').onclick = () => {
          Studio.close()
          const i = Number(errors[0].match(/第 (\d+) 步/)?.[1] || 0) - 1
          const st = t.steps[i]
          if (st) {
            sel = (
              st.nodes.find((n) => errors[0].includes('「' + (n.name || '未命名') + '」')) ||
              st.nodes[0]
            ).id
            render(true)
          } else if (!t.name.trim()) query('.ds-title').focus()
        }
        return
      }
      if (mode === 'lint')
        return Studio.toast(
          '检查通过 · ' +
            count(t) +
            ' 个节点，' +
            t.steps.filter((s) => s.type === 'loop').length +
            ' 处循环',
        )
      if (t.builtin) return Studio.toast('公司模板只读，请先创建个人副本')
      const result = copy(t)
      result.name = result.name.trim()
      result.steps.forEach((s) =>
        s.nodes.forEach((n) => {
          for (const k of Object.keys(labels)) n[k] = n[k].trim()
        }),
      )
      finished = true
      callbacks[mode](result)
    }
    function exit() {
      const leave = () => {
        finished = true
        callbacks.cancel()
      }
      if (!dirty()) return leave()
      const dialog = Studio.modal(
        '离开设计器？',
        '<p>还有未保存的修改，离开后将丢失这些内容。</p>',
        button('stay', '继续编辑') + button('leave', '放弃修改', '', 'btn danger'),
      )
      dialog.querySelector('[data-d=stay]').onclick = () => Studio.close()
      dialog.querySelector('[data-d=leave]').onclick = () => {
        Studio.close()
        leave()
      }
    }
    function click(e) {
      const target = e.target.closest('[data-d]')
      if (!target) return
      const action = target.dataset.d,
        index = current(),
        st = t.steps[index],
        n = selected()
      switch (action) {
        case 'ai-edit':
          return FlowEdit.open(copy(t), (next) => {
            Studio.close()
            change(() => {
              t = copy(next)
              for (const item of Engine.nodes(t))
                if (item.ref && !shared.has(item.id)) shared.set(item.id, copy(item))
              if (!selected()) sel = t.steps[0]?.nodes[0]?.id
            })
            Studio.toast('已应用到草稿，可撤销。保存后生效')
          })
        case 'undo':
          return history(undo, redo)
        case 'redo':
          return history(redo, undo)
        case 'up':
          return move(index, index - 1)
        case 'down':
          return move(index, index + 1)
        case 'pick':
          sel = target.dataset.node
          render()
          if (matchMedia('(max-width: 880px)').matches)
            query('.ds-panel').scrollIntoView({ block: 'start' })
          return
        case 'add':
          return picker(index + 1)
        case 'insert':
          return picker(Number(target.closest('[data-insert]').dataset.insert))
        case 'fork':
          return addFork(index + 1)
        case 'loop':
          return insert(index + 1, loop())
        case 'branch':
          return picker(Number(target.closest('[data-pos]').dataset.pos), true)
        case 'parallel':
          return picker(index, true)
        case 'extract':
          return change(() => {
            remove(st, n)
            t.steps.splice(index + 1, 0, group('single', [n]))
            sel = n.id
          })
        case 'duplicate':
          return insert(index + 1, {
            ...copy(st),
            id: uid(),
            nodes: st.nodes.map((x) => ({
              ...copy(x),
              id: uid(),
              name: x.name.slice(0, 43) + ' 副本',
            })),
          })
        case 'restore':
          return change(() => {
            const saved = shared.get(n.id)
            const current = original(saved) || saved
            const retained = {
              id: n.id,
              manual: current.kind === 'human' || (n.kind !== 'human' && n.manual),
              window: n.window,
              env: current.kind === 'human' ? '' : n.env || current.env,
              name: n.name,
              ...(n.materials?.length ? { materials: n.materials } : {}),
            }
            for (const key of Object.keys(n)) delete n[key]
            Object.assign(n, current, retained)
          })
        case 'remove':
          change(() => {
            if (st.type === 'parallel') return remove(st, n)
            t.steps.splice(index, 1)
            sel = (t.steps[index] || t.steps.at(-1))?.nodes[0].id
          })
          return Studio.toast((st.type === 'loop' ? '已移除整个循环' : '已移除节点') + '，可撤销')
        case 'cancel':
          return exit()
        case 'save':
        case 'lint':
        case 'run':
          return submit(action)
      }
    }
    render()
  }

  globalThis.Designer = { open, fields, read, dirty: () => dirty() }
})()
