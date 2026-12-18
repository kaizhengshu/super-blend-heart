;(() => {
  'use strict'
  const { btn, icon, esc, modal, close, register, toast, openRun, $, leave } = Studio
  const { all, db, selected } = Flow
  const phaseNames = ['详细设计', '实现', '单元测试']
  const phaseDescription = [
    '核对接口、约束和可验证的行为，记录设计与测试边界。',
    '对每项行为先写失败的测试，再实现到通过。',
    '补齐边界场景，跑完整套件，交回结果和变更记录。',
  ]
  function ribbon(n) {
    if (!n.matt) return ''
    const index = n.phaseIndex || 0
    return btn(
      'phases:' + n.id,
      phaseNames
        .map(
          (label, i) =>
            `<span class="${n.designWaiting && i === 0 ? 'awaiting' : i < index ? 'past' : i === index && n.status === 'running' ? 'here' : ''}">${n.designWaiting && i === 0 ? icon('clock', 13) : i < index ? icon('check', 13) : '<i>' + (i + 1) + '</i>'}${label}</span>`,
        )
        .join(icon('chevron-right', 12)) + icon('chevron-right', 13),
      '',
      'pk-ribbon',
      '展开 Matt 内部阶段与会话',
    )
  }
  function phases(id) {
    const r = selected(),
      n = all(r).find((x) => x.id === id)
    if (!n?.matt) return
    const ix = n.phaseIndex || 0,
      active = n.status === 'running' && !r.paused && !['stopped', 'done'].includes(r.status)
    const waiting = n.designWaiting && r.status !== 'stopped' && !r.paused
    const detail = phaseNames
      .map((name, i) => {
        const state =
          i === 0 && n.designWaiting
            ? '待确认'
            : i < ix
              ? '已回报'
              : i === ix && active
                ? '进行中'
                : i === ix && n.status === 'failed'
                  ? '未通过'
                  : '未开始'
        return `<div class="pk-step ${state === '进行中' ? 'current' : ''}"><span class="badge-ic ${state === '待确认' ? 'orange' : i < ix ? 'teal' : 'blue'}">${state === '待确认' ? icon('clock') : i < ix ? icon('check') : i + 1}</span>
       <div class="grow"><div class="between"><b>${name}</b><small>${state}</small></div><p>${phaseDescription[i]}</p></div></div>`
      })
      .join('')
    const next = active
      ? btn(
          'packAdvance:' + id,
          ix < 2 ? '模拟交回' + phaseNames[ix] : '交回完整结果',
          'arrow-right',
          'btn primary',
        )
      : waiting
        ? btn('confirm:designPass', '确认设计', 'check', 'btn primary')
        : ''
    modal(
      'Matt · ' + n.name,
      `<div class="form-stack">
    <div class="between wrap"><b>一个工作流节点 · 三个阶段</b><span class="tag blue">阶段回执演练</span></div>
    <div class="pk-stages">${detail}</div>
    ${n.designWaiting ? designProof(n) : ''}
    <div class="pk-refs"><small>研发任务</small><code>${esc(Topics.link(r, n) || '未注册')}</code>
     <small>本次会话</small><code>${esc(n.session || '派工后建立')}</code>
     ${n.binding?.branch ? '<small>工作分支</small><code>' + esc(n.binding.branch) + '</code>' : ''}</div>
    <p class="note">${n.matt === 'gate' ? '设计交回后停在检查点，确认后继续。' : '连续执行，点一次模拟完成可交回全部结果。'}三个阶段共用作业，只在最后向下游交付一次。</p>
    <details class="fold"><summary>什么时候另拆节点？</summary><p>需要换负责人、并行、独立时间窗或独立重试时，使用单独节点并声明输入。只看进度时用内部阶段即可。</p><small>现有 Pack 没有强制阶段回执。演练模拟可恢复的检查点。正式接入时，如原会话失效，需说明新会话如何从同题记录恢复。</small></details>
   </div>`,
      btn('topic:' + id, '开题记录', 'folder') +
        (n.session ? btn('chat:' + id, '会话', 'message-circle') : '') +
        next,
    )
  }
  function designProof(n) {
    return `<div class="note"><b>详细设计 v${n.designRound} · 演练摘要</b>
     <p>${selected().scenario === 'pack' ? '按商品逐行校验库存。成功行返回新库存与行号，库存不足只拒绝当前行。相同请求号重复提交时返回原结果。' : esc(n.prompt)}</p>
     <p>测试边界　${esc(n.rule)}</p>
     ${n.designFeedback ? '<p>上版退回意见　' + esc(n.designFeedback) + '</p>' : ''}
     <small>本次批准仅用于继续当前会话，单测交回后还需检查整个节点。</small></div>`
  }
  function showPolicy() {
    const r = selected(),
      p = all(r).filter((n) => n.peerReview)
    const rows = [
      [
        '交接正常',
        'BH 自动推进',
        '节点自行验收内容。BH 核对当前尝试、输入来源、产物、版本和代码分支，条件满足就继续。',
      ],
      ['证据缺失或错配', 'BH 拦截', '旧轮次回调隔离。缺证据、交错分支时拒收，修正后只重试失败节点。'],
      ['并行约定冲突', '流程助手整理差异', '同一字段有不同取值时暂停汇合。由人决定，保留符合决定的分支。'],
      ['另一位 AI 复核', '独立的 AI 会话', '按需开启。另一位 AI 对照验收条件检查本轮产物，给出通过或退回意见。已配置的人工确认仍需本人操作。'],
      ['达到循环上限', '人工决定', '自动修复停止。人可以追加一轮或终止，流程助手无权延长。'],
    ]
    modal(
      '交接与审核',
      `<div class="form-stack">
      <div class="note">本次 #${esc(r.id)} · ${r.hold ? '交接冲突待你处理' : p.length ? 'AI 复核已开启　' + p.map((n) => esc(n.name)).join('、') : '默认只做节点自检与 BH 交接检查'}。流程助手仅在你请求编排或出现约定冲突时介入。</div>
      <div class="policy-rows">${rows.map(([event, who, detail]) => `<article><div class="between"><b>${event}</b><span>${who}</span></div><p>${detail}</p></article>`).join('')}</div>
      <details class="fold"><summary>节点之间会互相发消息吗？</summary><p>默认只传本轮的结构化交接记录和产物引用，不共享完整对话。同组分支互不改指令。会话里的补充说明不会更改模板、代替确认或解锁下游。</p><small>演练使用明确的字段和值对比，不分析真实文档语义。流程助手与 AI 复核均使用本地模拟。</small></details>
   </div>`,
      btn('peerDemo', '演练 AI 复核', 'shield-check') +
        (r.hold && r.status === 'review'
          ? btn('resolve', '处理当前冲突', '', 'btn primary')
          : btn('conflictDemo', '体验并行冲突', 'git-merge', 'btn primary')),
    )
  }
  function demo(kind) {
    leave(() => {
      Flow.assertCurrent()
      const parallel = kind === 'conflict'
      const t = Flow.personal(Flow.templates().find((t) => t.id === (parallel ? 'fast' : 'simple')))
      const api = Engine.nodes(t).find((n) => n.id === 'api')
      if (parallel)
        t.steps[0].nodes.forEach((n) => {
          n.agreement = '库存单位=' + (n.id === 'api' ? '箱' : '件')
        })
      else {
        t.steps = t.steps.filter((s) => ['api', 'ship'].includes(s.nodes[0].id))
        if (kind === 'peer') {
          api.peerReview = true
          api.manual = true
        } else api.matt = 'gate'
      }
      const label = parallel ? '库存单位交接' : kind === 'peer' ? '库存接口 AI 复核' : '库存服务 · 设计到单测'
      t.name = label + ' · 个人演练'
      const r = Engine.create(t, { id: String(++db.seq), goal: label, now: 940 })
      r.scenario = kind
      if (parallel) for (const n of t.steps[0].nodes) Engine.act(r, 'finish', n.id)
      if (kind === 'peer') Engine.act(r, 'finish', 'api')
      db.runs.unshift(r)
      openRun(r.id, 'api')
      if (parallel) resolve()
      else if (kind === 'pack') phases('api')
    })
  }
  function resolve() {
    const r = selected(),
      h = r.hold
    if (!h || r.status !== 'review') throw Error('当前没有需要处理的交接差异')
    const choices = [...new Set(h.items.map((x) => x.value))]
    modal(
      '汇合暂停 · ' + h.key + '不一致',
      `<div class="form-stack">
     <p class="note">流程助手 · 本地比对　各分支自检通过，但对“${esc(h.key)}”的理解不同。下游尚未启动。请按已确认的需求裁定。</p>
     <div class="policy-rows">${h.items.map((x) => `<article class="between"><div><b>${esc(x.name)}</b><small>${esc(x.out)} · 第 ${x.attempt} 次</small></div><span class="tag blue">${esc(x.value)}</span></article>`).join('')}</div>
     <label class="field">统一采用<select id="resolution"><option value="">请选择约定</option>${choices.map((c, i) => '<option value="' + i + '">' + esc(c) + '</option>').join('')}</select></label>
     <div class="note" id="consequence" aria-live="polite">选择后将显示需要重跑的分支。</div>
     <label class="field">决定依据<textarea id="caseReason" rows="2" maxlength="300" placeholder="例如，评审要求所有库存按单件计数"></textarea></label>
   </div>`,
      btn('close', '稍后处理') +
        '<button class="btn primary" id="resolveConfirm" disabled>确认并重跑差异分支</button>',
    )
    const input = $('resolution'),
      why = $('caseReason'),
      ok = $('resolveConfirm')
    const update = () => {
      const result = choices[input.value]
      ok.disabled = !result || !why.value.trim()
      const names = (match) =>
        h.items
          .filter((x) => (x.value === result) === match)
          .map((x) => x.name)
          .join('、')
      $('consequence').textContent = result
        ? '重新执行　' + names(false) + '。保留　' + names(true) + '。重跑后再次比对。'
        : '选择后将显示需要重跑的分支。'
    }
    input.oninput = why.oninput = update
    ok.onclick = () => {
      try {
        Flow.assertCurrent()
        if (r !== selected()) throw Error('当前运行已变化')
        Engine.act(r, 'align', '', { token: h.token, choice: choices[input.value], reason: why.value.trim() })
        openRun(r.id)
        toast('裁定已记录，仅重跑不一致的分支')
      } catch (e) {
        Studio.fail(e)
      }
    }
  }
  register({
    policy: showPolicy,
    phases,
    resolve,
    packDemo: () => demo('pack'),
    peerDemo: () => demo('peer'),
    conflictDemo: () => demo('conflict'),
  })
  globalThis.Policy = Object.freeze({ ribbon, designProof })
})()
