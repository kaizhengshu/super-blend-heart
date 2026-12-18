// Rework is scoped to one local attempt. No provider, transport or BH writes.
;(() => {
  'use strict'
  const { esc, icon, date } = Studio
  const labels = { rewind: '回退重跑', retry: '重试', reject: '人工退回', peerReject: '复核退回' }
  const deferred = (op) => op === 'reject' || op === 'peerReject'
  const supports = (r, n, op) => {
    if (n?.kind !== 'agent' || !Object.hasOwn(labels, op)) return false
    const step = Flow.group(r, n)
    // A failed loop check starts the repair branch; it is not a retry of the checker.
    return !(deferred(op) && step.type === 'loop' && step.nodes[0] === n)
  }
  const entries = (r, n) => (r.reworkNotes || []).filter((item) => item.id === n.id)
  const recent = (r, n) => {
    const note = entries(r, n).findLast((item) => item.attempt === n.attempt)
    if (!note || n.kind !== 'agent') return null
    if (deferred(note.input.origin)) return n.status === 'failed' ? note : null
    // A rewound, not-yet-dispatched node can retain an attempt number while losing its inputs.
    return n.rework ? note : null
  }
  function body(note) {
    const fields = [
      ['修改意见', note.instruction || '等待填写修改意见'],
      ['必须保留', note.keep],
      ['原验收条件', note.rule],
      ['补充验收', note.acceptance],
    ]
    return `<dl class="rw-body">${fields.filter(([, v]) => v).map(([key, v]) =>
      `<div><dt>${key}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`
  }
  function form(r, n, op) {
    const last = (op === 'retry' || n.status === 'failed') && recent(r, n)
    const prior = last?.input || {}
    return `<section class="rw-form">
      <label class="field">修改意见（必填）<textarea id="reason" rows="3" maxlength="400" placeholder="例如，库存不足时只返回失败行，其他行继续处理。">${esc(prior.instruction || '')}</textarea></label>
      <details class="fold"><summary>必须保留和补充验收（选填）</summary>
        <label class="field">必须保留<textarea id="rw-keep" rows="2" maxlength="300" placeholder="例如，保留单条入口和旧接口响应格式。">${esc(prior.keep || '')}</textarea></label>
        <label class="field">补充验收<textarea id="rw-acceptance" rows="2" maxlength="300" placeholder="例如，补充多行部分成功和重复提交的测试。">${esc(prior.acceptance || '')}</textarea></label>
      </details>
      <section class="rw-preview">
        <div class="between wrap"><b>${icon('file-text', 15)} 给模型的返工说明</b><span class="tag blue">本地预览</span></div>
        <small>${esc(n.name)} · 第 ${n.attempt + 1} 次尝试 · 追加到原节点要求</small>
        <div data-rw-body></div>
        <small>${deferred(op) ? '退回只记录意见，重试时才带入。' : '仅绑定目标节点本次尝试，原验收条件仍有效。'}演练不向模型发送消息。</small>
      </section>
    </section>`
  }
  function read(root, n) {
    const text = (key) => root.querySelector('#' + key).value.trim()
    return {
      input: { instruction: text('reason'), keep: text('rw-keep'), acceptance: text('rw-acceptance'), rule: n.rule },
    }
  }
  function bind(root, n) {
    const draw = () => {
      root.querySelector('[data-rw-body]').innerHTML = body(read(root, n).input)
    }
    root.querySelector('.rw-form').addEventListener('input', draw)
    draw()
  }

  // A rejected review waits for an explicit retry. A quick retry carries the
  // current attempt's correction forward, never a prior run's note or a fault log.
  function prepare(r, n, op, value) {
    if (!supports(r, n, op)) return null
    const source = value?.input ? value : op === 'retry' && recent(r, n)
    if (!source) return null
    const fromAttempt = n.attempt
    const { instruction, keep, acceptance } = source.input
    if (!instruction) throw Error('请填写修改意见')
    const input = { origin: op, fromAttempt, instruction, keep, acceptance, rule: n.rule }
    const command = { attempt: fromAttempt, reason: instruction }
    if (!deferred(op)) command.rework = input
    return {
      command,
      // Commit only after Engine.act succeeds.
      record() {
        ;(r.reworkNotes ??= []).push({ id: n.id, attempt: n.attempt, time: r.now, input })
      },
    }
  }
  function current(r, n, expand = false) {
    const note = recent(r, n)
    if (!note) return ''
    const pending = deferred(note.input.origin)
    const bound = n.binding?.inputs?.includes(JSON.stringify(['rework-v1', n.rework]))
    const status = pending ? '重试时带入' : bound ? '已绑定本轮输入' : n.binding ? '绑定待核对' : '等待派工'
    return `<details class="rw-record" ${expand ? 'open' : ''}>
      <summary>${pending ? '退回意见' : '本轮返工说明'} · ${status}</summary>
      ${body(note.input)}
      <small>已记录 · 未向模型发送 · ${n.status === 'done' ? '本轮演练已完成' : '执行结果以节点状态为准'}</small>
    </details>`
  }
  function history(r, n) {
    const list = entries(r, n).reverse()
    if (!list.length) return ''
    return `<div class="rw-history"><h3>返工记录 · ${list.length} 条</h3>
      ${list.map((note) => `<details class="rw-record">
        <summary>第 ${note.attempt} 次 · ${labels[note.input.origin]}　${date(note.time)}</summary>
        ${body(note.input)}
        <small>本地演练记录，未向模型发送。</small>
      </details>`).join('')}</div>`
  }

  const config = {
    name: '节点名称', prompt: '任务正文', rule: '验收条件', out: '结果要求', kind: '执行方式',
    pack: '任务包', window: '执行时段', env: '运行环境', manual: '人工确认', repo: '系统 ID',
    agreement: '交接约定', peerReview: 'AI 复核', autonomous: '自主执行', matt: '阶段设置', assignee: '负责人',
    checklist: '核对清单', evidenceRequired: '必填凭据', scriptRef: '脚本引用', args: '参数',
    materials: '参考资料', instructionRef: '执行要求文件',
  }
  // Only configuration differences are recorded here, never sessions or evidence.
  function diff(n, edited) {
    return Object.keys(config)
      .filter((key) => JSON.stringify(n[key]) !== JSON.stringify(edited[key]))
      .map((key) => ({ key, before: structuredClone(n[key]), after: structuredClone(edited[key]) }))
  }
  function display(v) {
    if (Array.isArray(v)) return v.map(display).join('、') || '无'
    if (typeof v === 'boolean') return v ? '是' : '否'
    if (v?.sha256) return esc(v.name) + ' · ' + esc(v.sha256.slice(0, 8))
    return esc(v || '未设置')
  }
  function edits(r, n) {
    return (r.nodeEdits || []).filter((edit) => edit.id === n.id).reverse().map((edit) =>
      `<details class="rw-record rw-edit"><summary>节点调整 · 第 ${edit.attempt} 次　${date(edit.time)}</summary>
        ${edit.changes.map(({ key, before, after }) =>
          `<div><b>${config[key]}</b><p>修改前　${display(before)}</p><p>修改后　${display(after)}</p></div>`
        ).join('')}</details>`
    ).join('')
  }
  globalThis.Rework = Object.freeze({ supports, form, bind, read, prepare, current, history, recent, diff, edits })
})()
