// Draft values stay separate from the original source. Only a saved personal
// template can supply an update identity, never an assistant or copied proposal.
export const clone = (value) => JSON.parse(JSON.stringify(value))
export const kinds = { prompt: '模型任务', human: '人工确认', pack: 'Pack 研发', script: '内置工具' }
export const contentKeys = ['prompt', 'expected', 'acceptance']
export const referenced = ['kind', 'packId', 'scriptId', 'materials', ...contentKeys]
function freshId() {
  if (crypto.randomUUID) return 'n-' + crypto.randomUUID()
  return (
    'n-' +
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
      '',
    )
  )
}

export function draftOf(source) {
  return {
    name: source?.name || '',
    description: source?.description || '',
    ...(source?.category && {category:source.category}),
    steps: clone(source?.steps || []),
  }
}

export function makeNode(kind, base) {
  const id = freshId()
  if (base) {
    const { versions, releases, history, ...node } = clone(base)
    return { ...node, id, ref: base.id }
  }
  return { id, kind, name: kinds[kind], prompt: '', expected: '', acceptance: '' }
}

export function detached(node, base) {
  if (!base || !node.ref || base.id !== node.ref || String(node.version) !== String(base.version))
    return false
  return referenced.some(
    (k) =>
      JSON.stringify(k === 'materials' ? node[k] || [] : node[k]) !==
      JSON.stringify(k === 'materials' ? base[k] || [] : base[k]),
  )
}

export function originOf(source, copy = false) {
  if (
    source?.id &&
    source.digest &&
    (source.source === 'team' || (copy && source.source === 'personal'))
  ) {
    const { id, name, version, digest } = source
    return { source: source.source, id, name, version, digest }
  }
  return source?.origin ? clone(source.origin) : null
}

export function commitBody(draft, source, library = [], copy = false) {
  const template = draftOf(draft)
  const origin = originOf(source, copy)
  if (origin) template.origin = origin
  for (const node of template.steps.flatMap((s) => s.nodes)) {
    if (
      detached(
        node,
        library.find((x) => x.id === node.ref),
      )
    ) {
      delete node.ref
      delete node.version
    }
  }
  if (!copy && source?.source === 'personal' && source.id) {
    if (!source.digest) throw Error('缺少原模板版本，请返回模板库重新打开。')
    return {
      template: { ...template, source: 'personal', id: source.id, version: source.version },
      baseDigest: source.digest,
    }
  }
  return { template }
}

// A two-node repair-only loop is an atomic block for moving, inserting and deleting.
export function repairPair(library = []) {
  const shared = (id) => library.find((item) => item.id === id && item.kind === 'prompt')
  const fix = { ...makeNode('prompt', shared('repair')), name: '定向修复', repairOnly: true }
  const check = {
    ...makeNode('prompt', shared('qa')),
    name: '回归验收',
    loop: { target: fix.id, limit: 3, mode: 'all' },
  }
  return [{ nodes: [fix] }, { nodes: [check] }]
}

export const stepName = (step) => step.nodes.map((n) => n.name || '未命名').join('、')

export function loopSpans(steps) {
  return steps.flatMap((s, end) =>
    s.nodes
      .filter((n) => n.loop)
      .map((n) => ({
        start: steps.findIndex((g) => g.nodes[0]?.id === n.loop.target),
        end,
        id: n.id,
        ...n.loop,
      })),
  )
}

export function returnSteps(steps, end) {
  const ranges = loopSpans(steps).filter((x) => x.end !== end)
  return steps.slice(0, end).flatMap((s, i) => {
    if (ranges.some((r) => i <= r.end && end >= r.start)) return []
    if (s.nodes[0]?.repairOnly && i !== end - 1) return []
    return [{ id: s.nodes[0].id, index: i, label: stepName(s) }]
  })
}

// These checks give immediate feedback while editing. The server validates again
// before accepting a draft, including scripts, files and the actual runtime.
export function structureIssue(steps) {
  let previous = -1
  const seen = new Set()
  for (const [i, s] of steps.entries()) {
    if (!s.nodes?.length) return '步骤不能为空'
    for (const n of s.nodes) {
      if (!n.id || seen.has(n.id)) return '节点标识缺失或重复，请重新添加该节点'
      seen.add(n.id)
      if (n.repairOnly && (s.nodes.length !== 1 || steps[i + 1]?.nodes[0]?.loop?.target !== n.id))
        return '专用修复必须紧邻对应的验收节点'
      if (!n.loop) continue
      if (s.nodes.length !== 1 || n.kind === 'human') return '循环验收必须是独立的执行节点'
      const { target, limit, mode = 'all' } = n.loop
      if (Array.isArray(target) || typeof target !== 'string') return '每处验收只能选一个返回点'
      const start = steps.findIndex((g) => g.nodes.some((x) => x.id === target))
      if (start < 0 || start >= i) return '循环返回点必须位于验收之前，请先调整返回点'
      if (steps[start].nodes[0]?.id !== target) return '返回点必须包含完整并行组'
      if (start <= previous) return '循环不能重叠、嵌套或交叉'
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) return '验收轮数应为 1 到 20 的整数'
      if (!['all', 'manual', 'ai'].includes(mode)) return '请重新选择重跑方式'
      previous = i
    }
  }
  return seen.size > 100 ? '模板最多包含 100 个节点' : ''
}

export function cloneSteps(steps) {
  const next = clone(steps)
  const nodes = next.flatMap((s) => s.nodes)
  const ids = new Map(nodes.map((n) => [n.id, freshId()]))
  for (const n of nodes) {
    n.id = ids.get(n.id)
    for(const ref of n.inputRefs||[])ref.nodeId=ids.get(ref.nodeId)||ref.nodeId
    if (n.loop) n.loop.target = ids.get(n.loop.target) || n.loop.target
  }
  return next
}

export function position(steps, id) {
  const index = steps.findIndex((s) => s.nodes.some((n) => n.id === id))
  if (index < 0) return null
  const step = steps[index],
    node = step.nodes.find((n) => n.id === id)
  const before = node.loop && steps[index - 1]?.nodes[0]?.repairOnly
  return {
    node,
    step,
    index,
    start: before ? index - 1 : index,
    end: node.repairOnly ? index + 1 : index,
    pair: Boolean(before || node.repairOnly),
  }
}

export function editStructure(source, id, operation, insert) {
  const steps = clone(source)
  const pos = position(steps, id)
  const at = pos ? pos.end + 1 : steps.length
  let selected = id
  if (operation === 'insert') {
    steps.splice(at, 0, ...insert)
    selected = insert[0].nodes[0].id
  } else {
    if (!pos) throw Error('请先选择节点')
    const { step, node, index, start, end, pair } = pos
    const group = step.nodes
    const count = end - start + 1
    if (operation === 'branch') {
      if (node.loop || pair) throw Error('此步骤必须独立执行，不能添加并行分支')
      group.push(insert)
      selected = insert.id
    } else if (operation === 'up' || operation === 'down') {
      const neighbor = steps[operation === 'up' ? start - 1 : end + 1]
      if (!neighbor) throw Error('已到达边界')
      const other = position(steps, neighbor.nodes[0].id)
      const dest = operation === 'up' ? other.start : other.end + 1 - count
      const moved = steps.splice(start, count)
      steps.splice(dest, 0, ...moved)
    } else if (operation === 'duplicate') {
      const duplicate = cloneSteps(steps.slice(start, end + 1))
      if (duplicate.length === 1) for (const copy of duplicate[0].nodes) delete copy.loop
      steps.splice(at, 0, ...duplicate)
      selected = duplicate[0].nodes[0].id
    } else if (operation === 'delete' || operation === 'split') {
      if (group.length > 1) {
        group.splice(group.indexOf(node), 1)
        for (const n of steps.flatMap((s) => s.nodes)) {
          if (n.loop?.target === id) n.loop.target = group[0].id
        }
        if (operation === 'split') steps.splice(index + 1, 0, { nodes: [node] })
        else selected = group[0].id
      } else if (operation === 'delete') {
        steps.splice(start, count)
        selected = steps[Math.min(start, steps.length - 1)]?.nodes[0].id || ''
      } else throw Error('仅并行分支可拆出')
    } else throw Error('无法处理该操作')
  }
  const issue = structureIssue(steps)
  if (issue) throw Error(issue)
  return { steps, selected }
}
