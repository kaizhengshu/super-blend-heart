import { kindOf, loopModes } from '../present.js'

const fields = {
  name: '名称',
  kind: '任务类型',
  ref: '公共引用',
  packId: '研发 Pack',
  scriptId: '执行脚本',
  prompt: '节点指令',
  expected: '回执正文名称',
  artifactOutputs: '标准交接产物',
  inputRefs: '接收上游产物',
  acceptance: '验收条件',
  window: '启动时段',
  skillPaths: '追加技能',
  environmentPrompt: '环境检查提示词',
  requires: '必备环境',
  systemId: '业务系统',
  writes: '写入系统',
  autonomous: '自主执行',
  designGate: '设计确认',
  manual: '执行后确认',
  aiApproval: '允许 AI 代批',
  peerReview: '另一位 AI 复核',
  checklist: '核对清单',
  agreements: '并行交接约定',
  materials: '预设资料',
  repairOnly: '专用修复',
  loop: '验收循环',
}
function index(template) {
  const records = new Map()
  template.steps.forEach((step, i) => {
    for (const node of step.nodes)
      records.set(node.id, { node, number: i + 1, parallel: step.nodes.length > 1 })
  })
  return records
}
function display(key, node, map) {
  const value = node[key]
  if (key === 'kind') return kindOf(node)
  if (key === 'ref' && value) return value + ' · v' + node.version
  if (key === 'loop' && value)
    return (
      '返回第 ' +
      map.get(value.target)?.number +
      ' 步 · ' +
      loopModes[value.mode || 'all'] +
      ' · ' +
      value.limit +
      ' 轮'
    )
  if (key === 'artifactOutputs' && value)
    return value.map(x=>[x.relativePath,x.phase,x.kind==='manifest'?'动态文件组 · '+x.scope+' · 上限 '+(x.maxFiles??12):x.kind,x.key].filter(Boolean).join(' · ')).join('、')
  if (key === 'inputRefs' && value)
    return value.map(x=>(map.get(x.nodeId)?.node.name||x.nodeId)+' · '+x.type+' · '+x.key).join('、')
  if (key === 'materials' && value)
    return value
      .map(
        (m) =>
          m.name +
          ' · ' +
          (m.role === 'instruction' ? '执行要求' : '参考资料') +
          ' · ' +
          m.digest?.slice(0, 8),
      )
      .join('、')
  if (Array.isArray(value)) return value.join('、')
  if (typeof value === 'boolean') return value ? '开启' : ''
  return value || ''
}
function position(row) {
  return '第 ' + row.number + ' 步' + (row.parallel ? ' · 并行' : '')
}
export function proposalDiff(draft, candidate) {
  const old = index(draft),
    next = index(candidate)
  const changes = []
  for (const [id, row] of next) {
    const title = position(row) + ' · ' + row.node.name
    const prior = old.get(id)
    if (!prior) {
      changes.push({ id, title: '添加' + title, fields: [] })
      continue
    }
    const values = []
    function compare(label, before, after) {
      if (before === after) return
      const empty = before === '开启' || after === '开启' ? '关闭' : '未设置'
      values.push({ label, before: before || empty, after: after || empty })
    }
    compare('位置', position(prior), position(row))
    for (const [key, label] of Object.entries(fields))
      compare(label, display(key, prior.node, old), display(key, row.node, next))
    if (values.length) changes.push({ id, title, fields: values })
  }
  for (const [id, row] of old) {
    if (!next.has(id))
      changes.push({ id, title: '移除' + position(row) + ' · ' + row.node.name, fields: [] })
  }
  return changes
}
