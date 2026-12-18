// Deterministic, JSON-serializable scheduling model. The caller owns storage and the clock.
;(() => {
  'use strict'
  // The preview binds this versioned policy to an attempt. No model calls.
  const autonomy =
    '在已确认的范围和现有授权内，直接执行到验收完成。先查需求、上游产物和项目约定，能自行判断的细节采用可逆方案并记录假设，不要停下来问是否继续。能修复的问题在本轮预算内修复并复验。缺少必要权限、环境、关键业务决定或必需证据时，保留进度并报告阻塞，不得猜测授权或宣称通过。'
  const clone = (value) => JSON.parse(JSON.stringify(value))
  const nodes = (template) => template.steps.flatMap((step) => step.nodes)
  const present = (s) => typeof s === 'string' && s.trim() !== ''
  const assert = (ok, msg) => {
    if (!ok) throw new Error(msg)
  }
  const validMinute = (t) =>
    Number.isSafeInteger(t) && t >= 0 && t <= Number.MAX_SAFE_INTEGER - 1440
  const minutes = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  const interval = /^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/

  function validRef(m) {
    return (
      m &&
      typeof m.id === 'string' &&
      /^[a-f0-9]{64}$/.test(m.sha256) &&
      ['requirement', 'reference', 'instruction'].includes(m.role) &&
      typeof m.name === 'string'
    )
  }
  function validate(template) {
    const errors = [],
      stepIds = new Set(),
      nodeIds = new Set()
    if (!present(template?.name)) errors.push('请填写模板名称')
    if (!Array.isArray(template?.steps) || !template.steps.length)
      return [...errors, '请至少添加一个步骤']
    template.steps.forEach((step, i) => {
      const at = '第 ' + (i + 1) + ' 步'
      if (!present(step?.id) || stepIds.has(step.id)) errors.push(at + '的步骤编号缺失或重复')
      stepIds.add(step?.id)
      if (!Array.isArray(step?.nodes)) return errors.push(at + '缺少节点')
      const count = step.nodes.length
      switch (step.type) {
        case 'single':
          if (count !== 1) errors.push(at + '应包含一个节点')
          break
        case 'parallel':
          if (count < 2) errors.push(at + '至少需要两条并行分支')
          break
        case 'loop':
          if (count !== 2) errors.push(at + '需要验收和修复两个节点')
          if (!Number.isInteger(step.limit) || step.limit < 1 || step.limit > 9)
            errors.push(at + '的循环上限应为 1 到 9 轮')
          break
        default:
          errors.push(at + '的步骤类型无效')
      }
      for (const n of step.nodes) {
        if (!present(n?.id) || nodeIds.has(n.id)) errors.push(at + '的节点编号缺失或重复')
        nodeIds.add(n?.id)
        if (!n) continue
        const label = at + '「' + (n.name || '未命名') + '」'
        if (!['agent', 'script', 'human'].includes(n.kind)) errors.push(label + '的执行方式无效')
        if (n.agreement && !/^[^=\s]{1,30}=[^=\s]{1,40}$/.test(n.agreement))
          errors.push(label + '的交接约定应为 字段=取值')
        if (
          n.matt &&
          (!['track', 'gate'].includes(n.matt) || n.kind !== 'agent' || n.pack !== 'mattpocock')
        )
          errors.push(label + '的内部阶段需要 Matt Pack')
        if (
          (n.autonomous != null && typeof n.autonomous !== 'boolean') ||
          (n.autonomous && n.kind !== 'agent')
        )
          errors.push(label + '仅模型节点可启用自主执行')
        if (n.peerReview && n.kind === 'human') errors.push(label + '人工步骤不能再交给 AI 复核')
        if (n.materials && (!Array.isArray(n.materials) || !n.materials.every(validRef)))
          errors.push(label + '的资料引用无效')
        if (n.instructionRef && !validRef(n.instructionRef))
          errors.push(label + '的说明文件引用无效')
        if (
          n.checklist &&
          (!Array.isArray(n.checklist) ||
            n.checklist.length > 40 ||
            n.checklist.some((x) => !present(x) || x.length > 300))
        )
          errors.push(label + '的人工核对项无效')
        if (n.assignee && (!present(n.assignee) || n.assignee.length > 80))
          errors.push(label + '的负责人名称过长')
        if (n.scriptRef && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(n.scriptRef))
          errors.push(label + '的登记脚本标识无效')
        if (n.args && typeof n.args !== 'string') errors.push(label + '的脚本参数必须是文本')
        if (n.repo && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/.test(n.repo))
          errors.push(label + '的系统 ID 无效，请勿填写路径')
        if (![n.name, n.prompt, n.out, n.rule].every(present))
          errors.push(label + '须填写名称、要求、产物和验收条件')
        if (n.window && (!interval.test(n.window) || n.window.slice(0, 5) === n.window.slice(6))) {
          errors.push(label + '的时间范围无效，全天请留空')
        }
      }
    })
    return errors
  }

  // Daily windows are half-open and checked only on dispatch, never on completion.
  function nextTime(now, window) {
    if (!window) return now
    const [start, end] = window.split('-').map(minutes),
      t = now % 1440
    const open = start < end ? start <= t && t < end : t >= start || t < end
    return open ? now : now + ((start - t + 1440) % 1440)
  }

  function due(r, target) {
    const id = typeof target === 'string' ? target : target?.id
    const times = nodes(r.template)
      .filter((n) => n.status === 'waiting' && (target == null || n.id === id))
      .map((n) => nextTime(r.now, n.window))
    return times.length && r.status !== 'stopped' ? Math.min(...times) : null
  }

  const record = (r, text, n) => r.events.push({ time: r.now, nodeId: n?.id || '', text })
  const settled = (n) => (n.status === 'done' && n.evidence) || n.status === 'skipped'
  function reset(n, attempt) {
    delete n.receipt
    delete n.binding
    for (const k of [
      'rework',
      'peerPending',
      'peerResult',
      'peerNote',
      'phaseIndex',
      'designRound',
      'designFeedback',
      'designRevision',
      'designWaiting',
      'designAccepted',
      'resolution',
    ])
      delete n[k]
    Object.assign(n, {
      status: 'pending',
      attempt,
      evidence: false,
      reason: '',
      session: '',
      started: null,
    })
  }

  function retire(r, n) {
    const attempted = n.started != null
    if (attempted) r.attempts.push(clone(n))
    reset(n, n.attempt + Number(attempted))
  }

  function restartAttempt(r, n) {
    const resolution = n.resolution
    retire(r, n)
    if (resolution) n.resolution = resolution
  }
  function resetLoop(step) {
    delete step.repairBase
    Object.assign(step, {
      round: 1,
      reports: [],
      escalated: false,
      phase: 'check',
      limit: step.baseLimit,
    })
  }

  function dispatch(r, n) {
    if (!['pending', 'waiting', 'blocked'].includes(n.status)) return
    // Interrupted attempts remain blocked until recovery retires them, even after their window closes.
    if (n.status === 'blocked' && r.unavailable.includes(n.env)) return
    const before = n.status
    if (nextTime(r.now, n.window) > r.now) {
      n.status = 'waiting'
      n.reason = '等待执行时段 ' + n.window
    } else if (n.kind !== 'human' && n.env && r.unavailable.includes(n.env)) {
      n.status = 'blocked'
      n.reason = n.env + ' 不可用'
    } else {
      n.binding = binding(r, n)
      n.started = r.now
      n.status = n.kind === 'human' ? 'review' : 'running'
      n.reason = n.kind === 'human' ? '等待人工确认' : ''
      if (n.kind === 'agent') n.session = 'demo-' + r.id + '-' + n.id + '-' + n.attempt
    }
    if (before !== n.status)
      record(r, n.name + ' · ' + (n.reason || '启动第 ' + n.attempt + ' 次执行'), n)
  }

  // A parallel join compares explicit claims, never arbitrary chat transcripts.
  function mismatch(r, s) {
    const groups = new Map()
    for (const n of s.nodes) {
      const claim = n.receipt?.agreement
      if (!n.agreement || !claim) continue
      const [key, value] = claim.split('=')
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push({ id: n.id, name: n.name, attempt: n.attempt, value, out: n.out })
    }
    for (const [key, items] of groups) {
      if (new Set(items.map((x) => x.value)).size > 1)
        return {
          stepId: s.id,
          key,
          items,
          token: JSON.stringify([r.id, s.id, key, items]),
        }
    }
    return null
  }
  function deliverable(r, n) {
    return (
      n.status === 'done' &&
      n.evidence &&
      (!n.peerReview || n.peerResult === 'pass') &&
      !r.hold?.items.some((x) => x.id === n.id) &&
      inspect(r, n, n.receipt).every(([, ok]) => ok)
    )
  }
  // Start only the first incomplete step. Parallel siblings share a barrier, never a retry.
  function schedule(r) {
    if (r.status === 'stopped') return
    if (r.paused) {
      r.status = 'paused'
      return
    }
    let step
    for (const s of r.template.steps) {
      if (!s.nodes.every(settled)) {
        step = s
        break
      }
      if (s.type !== 'parallel') continue
      const hold = mismatch(r, s)
      if (hold) {
        if (!r.hold) record(r, '汇合暂停 · ' + hold.key + ' 不一致，流程助手整理差异，需人工选择')
        r.hold = hold
        r.status = 'review'
        return
      }
    }
    if (!step) {
      if (r.status !== 'done') record(r, '全部必要节点已通过，可查看本次交付')
      r.status = 'done'
      return
    }
    const group = step.type === 'loop' ? [step.nodes[step.phase === 'check' ? 0 : 1]] : step.nodes
    group.forEach((n) => dispatch(r, n))
    r.status = ['review', 'failed', 'blocked', 'running', 'waiting'].find((status) =>
      group.some((n) => n.status === status),
    )
    assert(r.status, '当前步骤状态异常，请核对运行记录')
  }

  function create(
    template,
    { id, goal, context, instructions, systems, inputRefs = [], now = 540, unavailable = [] } = {},
  ) {
    const errors = validate(template)
    assert(!errors.length, errors.join('。'))
    assert(validMinute(now), '起始时间无效')
    assert(Array.isArray(inputRefs) && inputRefs.every(validRef), '运行资料引用无效')
    const r = {
      id,
      goal,
      ...(present(instructions) ? { instructions: instructions.trim() } : {}),
      ...(inputRefs.length ? { inputRefs: clone(inputRefs) } : {}),
      ...(context != null ? { context, systems: systems || '', fullInput: true } : {}),
      template: clone(template),
      now,
      paused: false,
      status: 'running',
      events: [],
      attempts: [],
      archivedReports: [],
      unavailable: [...new Set(unavailable)],
    }
    for (const step of r.template.steps) {
      if (step.type === 'loop') {
        step.baseLimit = step.limit
        resetLoop(step)
      }
      step.nodes.forEach((n) => reset(n, 1))
    }
    record(r, '运行已创建，锁定模板与节点版本')
    schedule(r)
    capture(r, '启动流程')
    return r
  }

  function complete(r, step, n, reason) {
    Object.assign(n, { status: 'done', evidence: true, reason })
    record(r, n.name + ' · ' + (reason || '已通过验收'), n)
    if (step.type !== 'loop') return
    const [check, fix] = step.nodes
    if (n === check) {
      step.reports.push({
        round: step.round,
        pass: true,
        reason: reason || '本轮验收通过',
      })
      if (fix.status === 'pending')
        Object.assign(fix, { status: 'skipped', reason: '验收通过，无需修复' })
    } else {
      step.phase = 'check'
      step.round++
      record(r, '修复已交回，进入第 ' + step.round + ' 轮验收', check)
    }
  }

  function rejectCheck(r, step, reason) {
    const [check, fix] = step.nodes
    step.reports.push({ round: step.round, pass: false, reason })
    record(r, '第 ' + step.round + ' 轮验收未通过 · ' + reason, check)
    Object.assign(check, { status: 'failed', evidence: false, reason })
    // Keep the last accepted repair as the starting point of the next one.
    if (fix.evidence && fix.receipt?.head)
      step.repairBase = { repo: fix.repo, head: fix.receipt.head }
    retire(r, check)
    retire(r, fix)
    step.phase = 'fix'
    if (step.round >= step.limit) {
      step.escalated = true
      fix.status = 'review'
      fix.reason = '达到循环上限，等待人工决定'
      record(r, fix.reason, fix)
    }
  }

  function affected(r, id) {
    const steps = r.template.steps
    const index = steps.findIndex((step) => step.nodes.some((n) => n.id === id))
    if (index < 0) return []
    const step = steps[index]
    const unusedRepair =
      step.type === 'loop' && step.nodes[1].id === id && !step.reports.some((x) => !x.pass)
    if (unusedRepair) return [id]
    const here = step.type === 'parallel' ? [id] : step.nodes.map((n) => n.id)
    return here.concat(steps.slice(index + 1).flatMap((s) => s.nodes.map((n) => n.id)))
  }

  function rewind(r, step, n, patch, reason) {
    const invalid = new Set(affected(r, n.id))
    const locked = r.template.steps.some((s) => s.escalated && invalid.has(s.nodes[0].id))
    assert(!locked, '达到循环上限，请人工追加一轮或终止')
    if (patch) {
      const allowed = [
        'name',
        'kind',
        'prompt',
        'rule',
        'out',
        'window',
        'env',
        'manual',
        'agreement',
        'peerReview',
        'autonomous',
        'matt',
        'pack',
        'repo',
        'ic',
        'color',
        'materials',
        'instructionRef',
        'assignee',
        'checklist',
        'evidenceRequired',
        'scriptRef',
        'args',
      ]
      const changes = Object.fromEntries(
        allowed.filter((k) => Object.hasOwn(patch, k)).map((k) => [k, patch[k]]),
      )
      const edited = { ...n, ...changes }
      const errors = validate({
        name: r.template.name,
        steps: [{ id: step.id, type: 'single', nodes: [edited] }],
      })
      assert(!errors.length, errors.join('。'))
      if (
        ['kind', 'prompt', 'rule', 'out', 'pack', 'scriptRef', 'args'].some(
          (k) => (edited[k] || '') !== (n[k] || ''),
        ) ||
        JSON.stringify(edited.instructionRef || null) !==
          JSON.stringify(n.instructionRef || null) ||
        JSON.stringify(edited.checklist || []) !== JSON.stringify(n.checklist || []) ||
        Boolean(edited.evidenceRequired) !== Boolean(n.evidenceRequired)
      )
        Object.assign(changes, { ref: '', version: '个人' })
      patch = changes
      if (r.template.builtin) {
        r.template.builtin = false
        r.template.id += '-' + r.id
        r.template.name += ' · 个人副本'
      }
    }
    for (const s of r.template.steps) {
      const targets = s.nodes.filter((x) => invalid.has(x.id))
      if (!targets.length) continue
      if (s.type === 'loop') {
        const repeatFix = s === step && n === s.nodes[1]
        // An unused repair branch has no outputs to invalidate.
        if (repeatFix && targets.length === 1) continue
        const kept = repeatFix ? s.reports.filter((x) => !x.pass) : []
        for (const report of s.reports)
          if (!kept.includes(report)) r.archivedReports.push({ stepId: s.id, ...report })
        const repairBase = s.repairBase
        resetLoop(s)
        if (repeatFix) {
          if (repairBase) s.repairBase = repairBase
          s.reports = kept
          s.phase = 'fix'
          s.round = kept.at(-1).round
          s.limit = Math.max(s.limit, s.round + 1)
        }
      }
      targets.forEach((x) => retire(r, x))
    }
    if (patch) Object.assign(n, patch)
    record(
      r,
      n.name + (patch ? ' · 已应用个人修改' : ' · 回退重跑') + (reason ? ' · ' + reason : ''),
      n,
    )
  }

  // Local fixtures mimic the binding supplied by an execution adapter. Both the
  // release rehearsal and the run view use the same checks for incoming proof.
  // Only fixture identifiers. No working directory, branch or commit is created here.
  function shortId(s) {
    let x = 2166136261
    for (const c of String(s)) x = Math.imul(x ^ c.charCodeAt(0), 16777619)
    return (x >>> 0).toString(16).padStart(8, '0')
  }
  function binding(r, n) {
    const steps = r.template.steps
    const i = steps.findIndex((s) => s.nodes.includes(n))
    const s = steps[i]
    const prior = steps.slice(0, i).flatMap((x) => x.nodes)
    const upstream = steps[i - 1]?.nodes.filter((x) => x.status === 'done') || []
    const refs = upstream.map((x) => [x.id, x.attempt, x.receipt?.head || ''])
    const repair = s?.type === 'loop' && n === s.nodes[1]
    if (s?.type === 'loop') {
      // Recompute a completed repair's input even after the loop moved back to 'check'.
      if (repair) refs.push(['failed-check', s.reports.findLast((x) => !x.pass)?.round ?? s.round])
      else if (s.nodes[1]?.evidence)
        refs.push([s.nodes[1].id, s.nodes[1].attempt, s.nodes[1].receipt?.head || ''])
    }
    const inputs = JSON.stringify([
      r.id,
      r.fullInput ? r.context : r.goal,
      refs,
      ...(r.fullInput ? [r.systems] : []),
      ...(r.instructions ? [['instructions-v1', r.instructions]] : []),
      ...(r.inputRefs?.length || n.materials?.length || n.instructionRef
        ? [['file-refs-v1', r.inputRefs || [], n.materials || [], n.instructionRef || null]]
        : []),
      ...(n.resolution ? [n.resolution] : []),
      ...(n.rework ? [['rework-v1', n.rework]] : []),
      ...(n.autonomous ? [['autonomy-v1', autonomy]] : []),
    ])
    if (!n.repo || n.kind === 'human') return { inputs }
    const last = prior.findLast((x) => x.evidence && x.repo === n.repo && x.receipt?.head)
    const previous = repair ? s.repairBase : s?.type === 'loop' ? s.nodes[1].receipt : null
    const base =
      (previous?.repo === n.repo && previous.head) ||
      last?.receipt.head ||
      shortId(n.repo + ':main')
    const branch = 'bh/' + r.id + '/' + n.id + (n.attempt > 1 ? '-a' + n.attempt : '')
    const head = shortId([n.repo, branch, base, n.version, inputs].join('|'))
    return { inputs, repo: n.repo, branch, base, head, target: 'main' }
  }
  function sample(r, n) {
    return {
      run: r.id,
      id: n.id,
      attempt: n.attempt,
      out: n.out,
      version: n.version,
      valid: true,
      ...(n.agreement ? { agreement: n.resolution || n.agreement } : {}),
      ...(n.matt === 'gate' ? { designRevision: n.designRevision || '' } : {}),
      ...(n.matt ? { stages: ['design', 'implementation', 'unit'] } : {}),
      selfCheck: n.kind === 'agent' ? 'pass' : null,
      ...(n.autonomous
        ? { completion: { completed: true, blocked_reason: null, open_question: null } }
        : {}),
      ...(n.binding || {}),
    }
  }

  function inspect(r, n, receipt) {
    const expected = sample(r, n)
    return [
      [
        '派工绑定完整',
        present(n.binding?.inputs) &&
          (!n.repo ||
            n.kind === 'human' ||
            (n.binding?.repo === n.repo &&
              ['branch', 'base', 'head', 'target'].every((k) => present(n.binding[k])))),
      ],
      ['运行与节点一致', receipt?.run === expected.run && receipt?.id === expected.id],
      ['尝试编号一致', receipt?.attempt === expected.attempt],
      ['节点版本一致', receipt?.version === expected.version],
      ['产物名称符合约定', receipt?.out === expected.out],
      ['本轮证据存在', receipt?.valid === true],
      ...(n.autonomous || receipt?.completion != null
        ? [
            ['已提交完成回执', receipt?.completion?.completed === true],
            ['无未解决的阻塞', receipt?.completion?.blocked_reason === null],
            ['无待回答的问题', receipt?.completion?.open_question === null],
          ]
        : []),
      ...(n.agreement ? [['约定字段与交接值有效', receipt?.agreement === expected.agreement]] : []),
      ...(n.matt
        ? [
            [
              '三个阶段的回执齐全',
              JSON.stringify(receipt?.stages) === JSON.stringify(expected.stages),
            ],
          ]
        : []),
      ...(n.matt === 'gate'
        ? [
            [
              '当前设计稿已经确认',
              n.designAccepted === true &&
                present(n.designRevision) &&
                receipt?.designRevision === n.designRevision,
            ],
          ]
        : []),
      ...(n.binding ? [['输入与本次派工相符', receipt?.inputs === n.binding.inputs]] : []),
      ...(n.kind === 'agent' ? [['节点已回报自检通过', receipt?.selfCheck === 'pass']] : []),
      ...(n.binding?.repo
        ? [
            [
              '仓库与工作分支一致',
              receipt?.repo === n.binding.repo && receipt?.branch === n.binding.branch,
            ],
            [
              '目标分支与基线一致',
              receipt?.target === n.binding.target && receipt?.base === n.binding.base,
            ],
            ['提交与采集结果一致', receipt?.head === n.binding.head],
          ]
        : []),
    ]
  }
  function requireBinding(r, n) {
    const expected = binding(r, n)
    assert(
      n.binding && Object.entries(expected).every(([key, value]) => n.binding[key] === value),
      '「' + n.name + '」派工绑定缺失或已过期，请回退该节点重新执行',
    )
  }

  // Validate before changing the clock, recovering a paused run, or consuming a receipt.
  // Rewinding an invalid node must remain possible even when its receipt was lost.
  function preflight(r, op, step, n) {
    if (op === 'pause' || op === 'stop') return
    const revising = op === 'edit' || op === 'rewind'
    const invalidated = new Set(revising && n ? affected(r, n.id) : [])
    const consuming =
      n &&
      [
        'finish',
        'approve',
        'red',
        'peerPass',
        'peerReject',
        'milestone',
        'designPass',
        'designBack',
      ].includes(op)
    let before = !!consuming
    for (const group of r.template.steps) {
      if (group === step) before = false
      for (const prior of group.nodes) {
        if (invalidated.has(prior.id)) continue
        const skip =
          prior.status === 'skipped' &&
          group.type === 'loop' &&
          group.nodes[1] === prior &&
          group.reports.at(-1)?.pass === true
        if (skip) continue
        const error = '「' + prior.name + '」上游证据缺失或已过期，请回退该节点重新执行'
        if (before || prior.status === 'skipped') assert(prior.status === 'done', error)
        if (prior.status !== 'done') continue
        requireBinding(r, prior)
        assert(
          (!prior.peerReview || prior.peerResult === 'pass') &&
            prior.evidence &&
            inspect(r, prior, prior.receipt).every(([, ok]) => ok),
          error,
        )
      }
    }
    if (consuming) requireBinding(r, n)
  }

  // Asynchronous transport: obsolete or duplicate callbacks must never fail a fresh attempt.
  function receive(r, id, receipt) {
    const n = nodes(r.template).find((x) => x.id === id)
    if (
      !n ||
      n.status !== 'running' ||
      r.paused ||
      ['done', 'stopped'].includes(r.status) ||
      !receipt ||
      receipt.run !== r.id ||
      receipt.id !== id ||
      receipt.attempt !== n.attempt
    )
      return false
    if (n.matt === 'gate' && (!n.designAccepted || receipt.designRevision !== n.designRevision))
      return false
    act(r, 'finish', id, { receipt })
    return true
  }
  // A compact visual history, never consulted by the scheduler.
  function capture(r, action, id) {
    const snapshot = {
      time: r.now,
      status: r.status,
      action,
      id,
      tasks: nodes(r.template).map((n) => [
        n.status,
        n.attempt,
        n.name,
        n.ic,
        n.color,
        n.phaseIndex || 0,
      ]),
      loops: r.template.steps.map((s) => (s.type === 'loop' ? [s.round, s.limit] : null)),
    }
    ;(r.frames ??= []).push(snapshot)
    if (r.frames.length > 120) r.frames.shift()
  }
  function act(r, op, id = '', value) {
    assert(!r.hold || ['align', 'stop'].includes(op), '请先处理交接差异')
    assert(r.status !== 'stopped', '运行已终止')
    assert(!r.paused || ['resume', 'clock', 'stop', 'edit', 'rewind'].includes(op), '请先恢复运行')
    assert(r.status !== 'done' || ['rewind', 'edit'].includes(op), '运行已完成，如需修改请回退')
    const step = r.template.steps.find((s) => s.nodes.some((n) => n.id === id))
    const n = step?.nodes.find((x) => x.id === id)
    const reason =
      typeof value === 'string'
        ? value.trim()
        : typeof value?.reason === 'string'
          ? value.reason.trim()
          : ''
    const requireStatus = (...states) =>
      assert(n && states.includes(n.status), '当前节点状态不允许此操作')
    if (n && op !== 'edit' && value?.attempt != null)
      assert(n.attempt === value.attempt, '尝试已过期，忽略旧结果')
    if (step?.escalated && n === step.nodes[1] && ['approve', 'reject'].includes(op)) {
      throw new Error('达到循环上限，请人工追加一轮或终止')
    }
    if (n?.designWaiting || n?.peerPending)
      assert(!['approve', 'red', 'reject'].includes(op), '请先处理当前审核')
    preflight(r, op, step, n)
    const rework =
      value && typeof value === 'object' && Object.hasOwn(value, 'rework') ? value.rework : null
    if (rework != null) {
      assert(
        ['retry', 'rewind'].includes(op) && n?.kind === 'agent',
        '返工说明只用于模型节点的重试或重跑',
      )
      assert(rework && !Array.isArray(rework) && typeof rework === 'object', '返工说明格式无效')
      const keys = ['origin', 'fromAttempt', 'instruction', 'keep', 'acceptance', 'rule']
      assert(
        Object.keys(rework).every((key) => keys.includes(key)),
        '返工说明包含未声明字段',
      )
      assert(
        rework.origin === op && rework.fromAttempt === n.attempt,
        '返工说明属于旧尝试，请重新核对',
      )
      assert(
        present(rework.instruction) && rework.instruction.length <= 400,
        '请填写不超过400字的修改意见',
      )
      assert(
        ['keep', 'acceptance'].every(
          (key) => typeof rework[key] === 'string' && rework[key].length <= 300,
        ),
        '保留范围或补充验收过长',
      )
      assert(rework.rule === n.rule, '原验收条件已经变化，请重新核对')
    }
    const before = r.events.length
    switch (op) {
      case 'check':
        assert(!r.changeRequests?.some((item) => item.status === 'pending'), '请先审查待决变更')
        record(r, '手动检查本次流程 · 保留原定时计划')
        break
      case 'clock':
        assert(validMinute(value) && value >= r.now, '请指定不早于当前的时刻')
        r.now = value
        record(r, '模拟时钟已推进')
        break
      case 'pause':
        r.paused = true
        record(r, '暂停运行')
        break
      case 'resume':
        assert(r.paused, '当前未暂停')
        r.paused = false
        record(r, '恢复运行')
        break
      case 'stop':
        r.status = 'stopped'
        r.paused = false
        record(r, reason || '已终止，保留历史记录')
        break
      case 'align': {
        const h = r.hold
        assert(
          h && value?.token === h.token && present(value.reason),
          '决策缺少原因或本轮记录已变化',
        )
        const s = r.template.steps.find((x) => x.id === h.stepId)
        assert(
          mismatch(r, s)?.token === h.token && h.items.some((x) => x.value === value.choice),
          '交接记录已变化，请重新核对',
        )
        const decision = h.key + '=' + value.choice
        record(r, '人工裁定 · ' + decision + ' · ' + value.reason)
        for (const item of h.items.filter((x) => x.value !== value.choice)) {
          const target = s.nodes.find((x) => x.id === item.id)
          retire(r, target)
          target.resolution = decision
          record(r, target.name + ' · 只重做不一致的分支，按 ' + decision + ' 重新交付', target)
        }
        delete r.hold
        break
      }
      case 'milestone':
        requireStatus('running')
        assert(n.matt && (n.phaseIndex || 0) < 2, '没有可单独推进的阶段')
        n.phaseIndex = (n.phaseIndex || 0) + 1
        record(
          r,
          n.name + ' · ' + (n.phaseIndex === 1 ? '详细设计' : '实现与逐项测试') + ' 已交回',
          n,
        )
        if (n.matt === 'gate' && n.phaseIndex === 1) {
          n.designRound = (n.designRound || 0) + 1
          record(r, n.name + ' · 设计稿 v' + n.designRound + ' 等待签字', n)
          Object.assign(n, {
            designWaiting: true,
            status: 'review',
            reason: '详细设计待确认，尚未开始实现',
          })
          record(r, n.reason, n)
        }
        break
      case 'designPass':
      case 'designBack': {
        requireStatus('review')
        assert(
          n.designWaiting && n.matt === 'gate' && n.phaseIndex === 1 && reason,
          '需要本轮设计与处理意见',
        )
        const accepted = op === 'designPass'
        if (accepted)
          n.designRevision = [r.id, n.id, n.attempt, 'v' + n.designRound, r.events.length].join('/')
        else n.designFeedback = reason
        Object.assign(n, {
          designWaiting: false,
          designAccepted: accepted,
          status: 'running',
          phaseIndex: accepted ? 1 : 0,
          reason: '',
        })
        record(
          r,
          n.name +
            (accepted ? ' · 设计通过，原会话继续实现 · ' : ' · 退回原会话修订设计 · ') +
            reason,
          n,
        )
        break
      }
      case 'finish':
        requireStatus('running')
        if (n.matt === 'gate' && !n.designAccepted && !(value && Object.hasOwn(value, 'receipt')))
          return act(r, 'milestone', id)
        n.receipt =
          value && Object.hasOwn(value, 'receipt') ? clone(value.receipt ?? null) : sample(r, n)
        if (inspect(r, n, n.receipt).some(([, ok]) => !ok)) {
          const failed = inspect(r, n, n.receipt)
            .filter(([, ok]) => !ok)
            .map(([name]) => name)
          return act(
            r,
            'fail',
            id,
            n.name +
              '核验失败 · 未满足「' +
              failed.join('、') +
              '」' +
              [n.receipt?.completion?.blocked_reason, n.receipt?.completion?.open_question]
                .filter(present)
                .map((x) => ' · ' + x.slice(0, 400))
                .join(''),
          )
        }
        if (n.matt) {
          if (!n.phaseIndex) record(r, n.name + ' · 详细设计已交回', n)
          if ((n.phaseIndex || 0) < 2) record(r, n.name + ' · 实现与逐项测试已交回', n)
          n.phaseIndex = 3
          record(r, n.name + ' · 单测完整套件已交回，核对本轮结果', n)
        }
        if (n.peerReview) {
          Object.assign(n, {
            peerPending: true,
            status: 'review',
            evidence: true,
            reason: 'AI 复核待处理 · 需核对当前证据与验收条件',
          })
          record(r, n.name + ' · ' + n.reason, n)
          break
        }
        if (n.manual) {
          Object.assign(n, {
            status: 'review',
            evidence: true,
            reason: '已交回产物，等待人工确认',
          })
          record(r, n.name + ' · ' + n.reason, n)
        } else complete(r, step, n, reason)
        break
      case 'peerPass':
      case 'peerReject': {
        requireStatus('review')
        assert(n.peerPending && n.peerReview && reason, '缺少 AI 复核结论')
        assert(
          n.evidence && inspect(r, n, n.receipt).every(([, ok]) => ok),
          '当前证据已变化，请重新执行',
        )
        n.peerPending = false
        n.peerNote = reason
        n.peerResult = op === 'peerPass' ? 'pass' : 'reject'
        record(r, n.name + ' · AI 复核' + (op === 'peerPass' ? '通过' : '退回') + ' · ' + reason, n)
        if (op === 'peerReject') {
          if (step.type === 'loop' && step.nodes[0] === n) rejectCheck(r, step, reason)
          else
            Object.assign(n, {
              status: 'failed',
              evidence: false,
              reason: 'AI 复核退回 · ' + reason,
            })
        } else if (n.manual) n.reason = 'AI 复核通过，等待人工确认'
        else complete(r, step, n, 'AI 复核通过')
        break
      }
      case 'approve':
        requireStatus('review')
        assert(!n.peerReview || n.peerResult === 'pass', 'AI 复核尚未通过')
        if (n.kind === 'human') {
          assert(
            !n.checklist?.length ||
              (Array.isArray(value?.checks) &&
                value.checks.length === n.checklist.length &&
                n.checklist.every((x, i) => value.checks[i] === x)),
            '请逐项核对人工确认清单',
          )
          assert(!n.evidenceRequired || present(value?.evidence), '请填写本次办理结果或证据')
        }
        assert(n.kind === 'human' || n.evidence, '「' + n.name + '」缺少本轮证据')
        assert(
          inspect(r, n, n.kind === 'human' ? sample(r, n) : n.receipt).every(([, ok]) => ok),
          '「' + n.name + '」证据已过期，请重新核验',
        )
        if (n.kind === 'human') n.receipt = sample(r, n)
        complete(r, step, n, reason || '人工确认通过')
        break
      case 'red':
        requireStatus('running', 'review')
        assert(step.type === 'loop' && n === step.nodes[0], '只有循环验收节点支持此操作')
        rejectCheck(r, step, reason || '本轮验收未通过')
        break
      case 'reject':
      case 'fail':
        requireStatus(op === 'fail' ? 'running' : 'review')
        Object.assign(n, {
          status: 'failed',
          evidence: false,
          reason: reason || (op === 'fail' ? '执行失败' : '人工退回'),
        })
        record(r, n.name + ' · ' + n.reason, n)
        break
      case 'retry':
        requireStatus('failed')
        restartAttempt(r, n)
        if (rework) n.rework = clone(rework)
        record(r, n.name + ' · 重试' + (reason ? ' · ' + reason : ''), n)
        break
      case 'block':
        requireStatus('running')
        assert(present(n.env), '未指定环境')
        r.unavailable.push(n.env)
        for (const x of step.nodes.filter((x) => x.status === 'running' && x.env === n.env)) {
          Object.assign(x, { status: 'blocked', reason: n.env + ' 运行中断' })
          record(r, x.name + ' · ' + x.reason, x)
        }
        break
      case 'recover':
        requireStatus('blocked')
        r.unavailable = r.unavailable.filter((env) => env !== n.env)
        for (const x of step.nodes.filter((x) => x.status === 'blocked' && x.env === n.env))
          restartAttempt(r, x)
        record(r, n.env + ' 已恢复，重新检查启动条件', n)
        break
      case 'extend':
        assert(step?.escalated && step.nodes[1] === n, '当前无需追加轮次')
        step.limit++
        step.escalated = false
        reset(n, n.attempt)
        record(r, '人工追加一轮' + (reason ? ' · ' + reason : ''), n)
        break
      case 'rewind':
      case 'edit':
        assert(n, '找不到目标节点')
        if (op === 'edit') assert(value && typeof value === 'object', '请填写修改内容')
        else assert(n.started != null, '该节点尚未执行')
        rewind(r, step, n, op === 'edit' ? value : null, reason)
        if (rework) n.rework = clone(rework)
        break
      default:
        throw new Error('未识别的操作')
    }
    schedule(r)
    capture(r, r.events[before]?.text || op, id)
    return r
  }

  globalThis.Engine = Object.freeze({
    autonomy,
    validate,
    nodes,
    create,
    act,
    due,
    affected,
    sample,
    inspect,
    binding,
    receive,
    deliverable,
  })
})()
