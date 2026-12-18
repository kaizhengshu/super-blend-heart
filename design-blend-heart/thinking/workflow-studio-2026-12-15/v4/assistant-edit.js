// Local command adapter. Proposals never mutate the input, saved templates or running jobs.
;(() => {
  'use strict'
  const all = (t) => Engine.nodes(t)
  const ensure = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const dev = (n) =>
    n.kind === 'agent' && (['ui', 'api'].includes(n.ref) || /(?:开发|代码实现)$/.test(n.name))
  const unique = (items, label) => {
    ensure(items.length, '当前模板里找不到「' + label + '」，请按节点名称指定。')
    ensure(items.length === 1, '有多个「' + label + '」，请加上步骤编号，例如“第 2 步' + label + '”。')
    return items[0]
  }
  const clean = (s) => s.replace(/[「」“”"『』\s]/g, '')
  function target(t, raw) {
    const label = clean(raw)
    const [, no, exact] = label.match(/^(?:第(\d+)步)?(.*)$/)
    const nodes = no ? t.steps[Number(no) - 1]?.nodes || [] : all(t)
    const aliases = {
      前端: 'ui',
      后端: 'api',
      测试用例: 'tests',
      用例: 'tests',
      验收: 'qa',
      修复: 'fix',
      交付: 'ship',
      联调: 'join',
    }
    const literal = nodes.filter((n) => clean(n.name) === exact)
    const name = literal.length ? exact : exact.replace(/(?:的)?节点$/, '')
    const named = nodes.filter((n) => clean(n.name) === name)
    if (named.length) return [unique(named, label)]
    if (['开发', '开发阶段', '所有开发', '前后端', '前后端开发'].includes(name)) {
      const matches = nodes.filter(dev)
      if (['前后端', '前后端开发'].includes(name)) {
        const roles = ['ui', 'api'].map((ref, i) =>
          unique(
            matches.filter((n) => n.ref === ref || n.name.includes(['前端', '后端'][i])),
            ['前端', '后端'][i],
          ),
        )
        ensure(new Set(roles).size === 2, '无法分别识别前端与后端，请指定节点名称。')
        return roles
      }
      ensure(matches.length, '没有可匹配的开发节点，请指定完整节点名称。')
      ensure(
        no || name === '所有开发' || t.steps.filter((s) => s.nodes.some(dev)).length === 1,
        '有多个开发步骤，请指定“第几步开发”或“所有开发”。',
      )
      return matches
    }
    return [
      unique(
        nodes.filter((n) => aliases[name] && n.ref === aliases[name]),
        label,
      ),
    ]
  }
  function stage(t, type, no) {
    return unique(
      t.steps.filter((s, i) => s.type === type && (!no || i + 1 === Number(no))),
      type === 'loop' ? '验收循环' : '并行组',
    )
  }
  const at = (op, list, value) => list.map((n) => ({ op, id: n.id, value }))
  function parse(t, clause) {
    const text = clause
      .trim()
      .replace(/。$/, '')
      .replace(/^(?:请帮我|请|帮我)?(?:把|让|将|给|在|为)?\s*/, '')
    let m = text.match(
      /^(.+?)(?:的)?(?:追加|加上|添加|增加|新增|补充)验收(?:条件|要求|标准|规则)\s*[:：]?\s*(.+)$/,
    )
    if (m) {
      const n = unique(target(t, m[1]), m[1])
      ensure(
        !/(?:并且|同时|然后|再把|顺便).*(?:删除|新增|改成|改为|取消|拆成|调整)/.test(m[2]),
        '检测到多项请求，请分行描述。',
      )
      return at('rule', [n], m[2].trim().replace(/^「(.+)」$/, '$1'))
    }
    const line = clean(text)
      .replaceAll('：', ':')
      .replace(/([0-9]{1,2})点(?:(\d\d)分)?/g, (_, h, m) => h + ':' + (m || '00'))
      .replace(/([一二三四五六七八九])(?=轮$)/, (ch) => String('一二三四五六七八九'.indexOf(ch) + 1))
    m = line.match(
      /^(?:第(\d+)步)?(?:验收|回归)?循环(?:的)?(?:上限|最大轮次|次数|轮数)?(?:改成|改为|调整为|设置为|设为|最多|限制为)?(\d+)(?:轮|次)?$/,
    )
    if (m) return at('limit', [stage(t, 'loop', m[1])], Number(m[2]))
    m = line.match(
      /^(?:第(\d+)步)?并行(?:组|开发|阶段)?(?:中)?(?:增加|添加|加|新增|追加)(?:一条|一个|一路)?(?:分支[:：]?)?(.+?)(?:分支)?$/,
    )
    if (m) {
      ensure(
        !/^(?:一路|一条|一个|一支|分支|[一二三四五六七八九0-9]+(?:个|条|支|路)(?:分支)?)$|人工(?:确认|审核)|验收(?:条件|要求)|^分支/.test(
          m[2],
        ),
        '请明确写出分支名，例如“并行组新增「兼容性检查」分支”。',
      )
      return at('branch', [stage(t, 'parallel', m[1])], m[2])
    }
    m = line.match(
      /^(.+?)(?:拆成|拆为|拆分为|改为)(?:前端(?:开发)?、?后端(?:开发)?(?:和|、|及)?(?:测试)?用例(?:设计)?(?:三路)?并行(?:开发)?|三路并行)$/,
    )
    if (m) return at('split', [unique(target(t, m[1]), m[1])])
    m = line.match(/^(.+?)(?:的)?详细设计后(?:加|需|要|需要|增加)?人工确认$/)
    if (m) return at('matt', target(t, m[1]), 'gate')
    m = line.match(/^(.+?)(?:后|完成后)?(?:加|需|要|需要|增加|开启)?(?:独立复核|(?:另一位|三方|第三方)?\s*AI\s*复核)$/i)
    if (m) return at('peerReview', target(t, m[1]), true)
    m = line.match(/^(.+?)(?:节点)?(?:开启|设置为|改为)?(?:自主执行|不要提问|不主动提问)$/)
    if (m) return at('autonomous', target(t, m[1]), true)
    m = line.match(
      /^(.+?)(?:后|完成后|的)?(?:添加|新增|增加|需要|开启|设置|改为|加上|加|设置为)?(?:一次|一个)?人工(?:确认|审批|审核)$/,
    )
    if (m) return at('manual', target(t, m[1]), true)
    m = line.match(
      /^(.+?)(?:的)?(?:执行时间|执行时段|启动时间|启动时段|启动窗口|时间窗口|时间窗|时间|时段)?(?:改成|改为|调整为|调整到|改到|设置为|设为|限制为|限制在|只在|在)?(\d{1,2}:\d\d)(?:-|–|—|到|至|~|～)(?:次日)?(\d{1,2}:\d\d)(?:启动|执行|运行)?$/,
    )
    if (m) return at('window', target(t, m[1]), m[2].padStart(5, '0') + '-' + m[3].padStart(5, '0'))
    throw Error('暂时无法识别「' + clause + '」。请参考示例逐条描述，本次未应用任何修改。')
  }

  // Structural edits use reproducible node IDs so the same patch can be replayed
  // later, including instructions that refer to a branch created earlier in it.
  function nextNodeId(t, role) {
    const existing = new Set(all(t).map((n) => n.id))
    let i = 1
    while (existing.has('fe-' + role + '-' + i)) i++
    return 'fe-' + role + '-' + i
  }
  function* commands(draft, lines, ops) {
    if (!lines) {
      yield* ops
      return
    }
    for (const line of lines) {
      const items = parse(draft, line)
      ensure(ops.length + items.length <= 50, '一次最多提交 50 项修改。')
      ops.push(...items)
      yield* items
    }
  }
  function execute(source, ops, lines) {
    ensure(
      lines?.length || (Array.isArray(ops) && ops.length && ops.length <= 50),
      '请一次提交 1 至 50 项修改。',
    )
    const t = source.builtin ? Flow.personal(source) : structuredClone(source)
    const changes = [],
      used = new Set()
    for (const item of commands(t, lines, ops)) {
      ensure(item && typeof item.id === 'string', '修改目标无效。')
      ensure(
        Object.keys(item).every((key) => ['op', 'id', 'value'].includes(key)),
        '修改包含未支持的字段，请重新生成。',
      )
      const { op, id, value } = item
      ensure(op !== 'split' || value === undefined, '拆分操作不接受额外配置。')
      const stepTarget = op === 'limit' || op === 'branch'
      const s = t.steps.find((step) => (stepTarget ? step.id === id : step.nodes.some((n) => n.id === id)))
      ensure(s, '找不到修改目标，请重新生成建议。')
      const n = s.nodes.find((n) => n.id === id)
      const key = op + '/' + id
      ensure(!used.has(key), '同一项配置出现多次，请合并为一条明确要求。')
      used.add(key)
      function add(label, before, after, impact) {
        ensure(before !== after, '「' + label + '」已经是目标设置。请移除重复的指令。')
        changes.push({ id, op, label, before, after, impact })
      }
      switch (op) {
        case 'window':
          ensure(typeof value === 'string', '请指定时间窗。')
          add(
            n.name + ' · 启动时段',
            n.window || '全天',
            value || '全天',
            '只影响新尝试，跨午夜的时段延续到次日。',
          )
          n.window = value
          break
        case 'matt':
          ensure(
            value === 'gate' && n.kind === 'agent' && n.pack === 'mattpocock' && n.matt !== 'gate',
            '须指定尚未设置设计审批的 Matt 节点。',
          )
          add(
            n.name + ' · 详细设计',
            n.matt ? '连续执行' : '整体交付',
            '设计后确认',
            '原题原会话继续，保留节点结束时的验收设置。',
          )
          n.matt = 'gate'
          break
        case 'autonomous':
          ensure(value === true && n.kind === 'agent' && !n.autonomous, '请选择尚未启用自主执行的模型节点。')
          add(n.name + ' · 提问方式', '默认', '自主执行，不主动提问', '保留原有审批，关键条件缺失时停止放行。')
          n.autonomous = true
          break
        case 'peerReview':
          ensure(
            value === true && !n.peerReview && n.kind !== 'human',
            '请选择尚未开启 AI 复核的非人工节点。',
          )
          add(n.name + ' · 另一位 AI 复核', '未开启', '交付前由另一位 AI 复核', '在新会话中检查本轮产物。已设的人工确认仍然保留。')
          n.peerReview = true
          break
        case 'manual':
          ensure(
            value === true && !n.manual && n.kind !== 'human',
            n.name + ' 已经需要人工确认，或指令无效。',
          )
          add(n.name + ' · 确认方式', '自动核验', '人工确认', '核验通过后仍需人工确认，才会继续派工。')
          n.manual = true
          break
        case 'limit':
          ensure(
            s.type === 'loop' && Number.isInteger(value) && value >= 1 && value <= 9,
            '循环上限应为 1 至 9 轮。',
          )
          add(
            s.nodes[0].name + ' · 循环上限',
            s.limit + ' 轮',
            value + ' 轮',
            '超限后暂停，由人决定是否追加一轮。',
          )
          s.limit = value
          break
        case 'rule': {
          ensure(
            typeof value === 'string' && value.trim() && n.rule.length + value.length < 1000,
            '请提供有效的验收条件，合计最多 1000 字。',
          )
          ensure(!n.rule.includes(value.trim()), '已有相同的验收条件。')
          const next = n.rule + '\n' + value.trim()
          add(
            n.name + ' · 验收条件',
            n.rule,
            next,
            n.ref ? '此节点将独立维护，不再跟随公共升级。' : '只调整个人节点的验收条件。',
          )
          n.rule = next
          n.ref = ''
          n.version = '个人'
          break
        }
        case 'split': {
          ensure(s.type === 'single' && dev(n) && n.kind === 'agent', '请选择一个单独执行的开发节点。')
          const sourceKey = n.ref === 'ui' || n.name.includes('前端') ? 'ui' : 'api'
          s.nodes = ['ui', 'api', 'tests'].map((k) => {
            if (k === sourceKey) return n
            const base = Flow.catalog().find((row) => row.ref === k)
            ensure(base, '缺少公共节点，无法完成拆分。')
            return { ...base, id: nextNodeId(t, k), window: n.window }
          })
          s.type = 'parallel'
          add(
            '并行拆分',
            n.name,
            s.nodes.map((x) => x.name).join(' + '),
            '保留原节点。新增分支继承启动时段，三路完成才继续。',
          )
          break
        }
        case 'branch': {
          ensure(
            s.type === 'parallel' &&
              typeof value === 'string' &&
              /^[\p{L}\p{N}_ -]{2,24}$/u.test(value) &&
              !/删除|同时|然后|并且|审批|改为|改成|再加|以及|取消/.test(value),
            '请明确指定一个 2 至 24 字的分支名。',
          )
          ensure(!s.nodes.some((x) => x.name === value), '并行组里已有同名分支。')
          const windows = new Set(s.nodes.map((x) => x.window))
          ensure(windows.size === 1, '并行分支的时段不同，请手动添加并选择启动时段。')
          const prev = s.nodes.map((x) => x.name).join(' + ')
          s.nodes.push({
            id: nextNodeId(t, 'branch'),
            ref: '',
            version: '个人',
            kind: 'agent',
            pack: 'chat',
            env: '工作区',
            repo: '',
            manual: false,
            ic: 'bot',
            color: 'indigo',
            window: s.nodes[0].window,
            name: value,
            prompt: '依据上游输入完成' + value + '，记录风险和验证结果。',
            out: value + '记录',
            rule: '提供本次执行的核对结果，明确风险与未完成项。',
          })
          add('增加并行分支', prev, prev + ' + ' + value, '新增个人节点，沿用组内时段，全部分支完成后继续。')
          break
        }
        default:
          throw Error('不支持的修改类型，请重新生成。')
      }
    }
    const errors = Engine.validate(t)
    ensure(!errors.length, errors.join('。'))
    return { template: t, changes }
  }

  const applyPatch = (t, ops) => execute(t, ops).template
  function propose(t, text) {
    ensure(typeof text === 'string' && text.trim() && text.length <= 600, '请用 600 字以内描述要调整的地方。')
    const lines = text
      .split(/[，,；;\n]/)
      .map((x) => x.trim())
      .filter(Boolean)
    const ops = []
    const result = execute(t, ops, lines)
    // Fast-forward the deterministic model without crossing a human or time gate.
    const trial = Engine.create(result.template, { id: 'isolated', goal: '流程助手结构预演', now: 540 })
    const budget = all(result.template).length
    for (let i = 0; i < budget && trial.status === 'running'; i++) {
      const n = all(trial.template).find((x) => x.status === 'running')
      if (!n) break
      Engine.act(trial, 'finish', n.id)
    }
    return { ...result, ops, trial }
  }

  function examples(t) {
    const rows = []
    const nodes = all(t),
      actionable = nodes.filter((n) => n.kind !== 'human')
    const targetName = (n) => {
      const step = t.steps.findIndex((s) => s.nodes.includes(n))
      const duplicate = nodes.filter((v) => clean(n.name) === clean(v.name)).length > 1
      return (duplicate ? '第 ' + (step + 1) + ' 步' : '') + '「' + n.name + '」'
    }
    const development = actionable.filter(dev)
    const clock = development.length ? development : actionable.slice(0, 1)
    if (clock.length) {
      const name = development.length ? '所有开发' : targetName(clock[0])
      const slot = ['21:00-07:00', '20:00-08:00', '19:00-06:00'].find((w) =>
        clock.every((n) => n.window !== w),
      )
      if (slot) rows.push([name + '改为 ' + slot + ' 启动', 'moon'])
    }
    const matt = actionable.find((n) => n.pack === 'mattpocock' && n.matt !== 'gate')
    if (matt) rows.push([targetName(matt) + '详细设计后加人工确认', 'layers'])
    const review = actionable.find((n) => n.ref === 'qa' && !n.peerReview)
    if (review) rows.push([targetName(review) + '开启 AI 复核', 'shield-check'])
    const manual = actionable.find((n) => !n.manual)
    if (manual) rows.push([targetName(manual) + '后加人工确认', 'user-check'])
    const index = t.steps.findIndex((s) => s.type === 'loop')
    if (index >= 0)
      rows.push([
        '第 ' + (index + 1) + ' 步验收循环上限改为 ' + (t.steps[index].limit === 5 ? 3 : 5) + ' 轮',
        'repeat-2',
      ])
    const single = t.steps.find((s) => s.type === 'single' && dev(s.nodes[0]) && s.nodes[0].kind === 'agent')
    if (single) rows.push([targetName(single.nodes[0]) + '拆成三路并行', 'git-fork'])
    const fork = t.steps.findIndex(
      (s) =>
        s.type === 'parallel' &&
        new Set(s.nodes.map((n) => n.window)).size === 1 &&
        !s.nodes.some((n) => n.name === '兼容性检查'),
    )
    if (fork >= 0) rows.push(['第 ' + (fork + 1) + ' 步并行组新增「兼容性检查」分支', 'git-branch-plus'])
    const check = nodes.find((n) => n.ref === 'qa') || nodes.at(-1)
    if (check && !check.rule.includes('须附旧版兼容性记录'))
      rows.push([targetName(check) + '追加验收条件：须附旧版兼容性记录', 'file-check'])
    return rows
  }
  function open(t, apply) {
    const { esc, icon } = Studio
    const samples = examples(t)
    if (!samples.length) return Studio.toast('请先添加步骤，再使用流程助手调整流程。')
    const buttons = `<button class="btn" type="button" data-fe="cancel">取消</button>
      <button class="btn" type="button" data-fe="edit" hidden>继续修改</button>
      <button class="btn primary" type="button" data-fe="preview">${icon('sparkles')} 生成修改建议</button>
      <button class="btn primary" type="button" data-fe="apply" hidden>${icon('check')} 确认应用到个人草稿</button>`
    const dlg = Studio.modal(
      '流程助手 · 调整流程',
      `<section class="fe-panel">
      <header class="between"><b>${esc(t.name)}</b><span class="tag blue">本地模拟</span></header>
      <label class="field">想怎么调整？
        <textarea id="fe-text" maxlength="600" rows="3" placeholder="${esc(samples[0][0])}"></textarea>
      </label>
      <div class="fe-examples">${samples.map(([label, glyph], i) => `<button type="button" data-fe-example="${i}">${icon(glyph, 14)}${esc(label)}</button>`).join('')}</div>
      <small>点击示例追加要求。每行一项，按顺序处理，按 Ctrl + Enter 重新预览。</small>
      <div class="fe-results" aria-live="polite"></div>
    </section>`,
      buttons,
    )
    const by = (name) => dlg.querySelector('[data-fe="' + name + '"]')
    const input = dlg.querySelector('#fe-text'),
      results = dlg.querySelector('.fe-results')
    const fingerprint = JSON.stringify(t)
    let proposed,
      acceptedText = ''
    function clear() {
      results.replaceChildren()
      proposed = undefined
      dlg.querySelector('.fe-panel').classList.remove('is-review')
      by('edit').hidden = true
      by('apply').hidden = true
      by('preview').hidden = false
    }
    function preview() {
      clear()
      try {
        proposed = propose(t, input.value)
        acceptedText = input.value
        const { changes, trial } = proposed
        const waiting = all(trial.template).find((n) => n.status === trial.status)
        const trialResult = trial.hold
          ? '汇合冲突 · ' + trial.hold.key
          : trial.status === 'done'
            ? '已走到交付'
            : trial.status === 'review'
              ? '等待确认 · ' + waiting.name
              : '等待时段 · ' + (waiting?.name || '')
        results.innerHTML = `<div class="fe-request"><small>本次要求</small>${esc(acceptedText)}</div><div class="fe-status">${icon('circle-check', 17)}<div><b>结构检查通过 · ${changes.length} 项修改</b>
          <small>09:00 隔离预演，${esc(trialResult)}。按检查成功模拟，不启动真实任务。</small></div></div>
          ${changes
            .map(
              (c) => `<article><b>${esc(c.label)}</b><div class="fe-diff">
            <div><small>修改前</small>${esc(c.before)}</div>${icon('arrow-right', 16)}<div><small>修改后</small>${esc(c.after)}</div></div>
            <small>${esc(c.impact)}</small></article>`,
            )
            .join('')}
          <small>${t.builtin ? '将创建个人副本，公司模板不变。' : '只写入个人草稿，保存前可撤销。'} 已有运行不受影响。</small>`
        dlg.querySelector('.fe-panel').classList.add('is-review')
        by('edit').hidden = false
        by('preview').hidden = true
        by('apply').hidden = false
        dlg.querySelector('.modal-body').scrollTop = 0
      } catch (error) {
        clear()
        results.textContent = error.message
        results.scrollIntoView({ block: 'nearest' })
      }
    }
    input.oninput = clear
    input.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.isComposing) {
        e.preventDefault()
        preview()
      }
    }
    dlg.querySelectorAll('[data-fe-example]').forEach(
      (b) =>
        (b.onclick = () => {
          clear()
          const add = samples[Number(b.dataset.feExample)][0]
          const lines = input.value.trim().split('\n').filter(Boolean)
          if (!lines.includes(add)) lines.push(add)
          input.value = lines.join('\n')
          input.focus()
          input.setSelectionRange(input.value.length, input.value.length)
        }),
    )
    by('edit').onclick = () => {
      clear()
      input.focus()
      dlg.querySelector('.modal-body').scrollTop = 0
    }
    by('cancel').onclick = () => Studio.close()
    by('preview').onclick = preview
    by('apply').onclick = () => {
      if (!proposed || acceptedText !== input.value) return clear()
      if (JSON.stringify(t) !== fingerprint) {
        clear()
        results.textContent = '草稿已经改变。请关闭窗口并重新生成建议。'
        return
      }
      const next = proposed.template
      proposed = undefined
      Studio.close()
      apply(next)
    }
    input.focus()
  }
  globalThis.FlowEdit = Object.freeze({ open, propose, applyPatch })
})()
