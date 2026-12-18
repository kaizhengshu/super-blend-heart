import { digest, ensure, id, required, stringList, text, WorkflowError } from './data.mjs'
import { validateTemplate } from './domain/template.mjs'

export function materials(value, allowMain = true) {
  if (value == null) return []
  ensure(Array.isArray(value) && value.length <= 64, '每组最多 64 份资料')
  const refs = value.map((item) => {
    ensure(
      ['reference', 'instruction', ...(allowMain ? ['requirement'] : [])].includes(item?.role),
      '资料用途无效',
    )
    ensure(
      typeof item.digest === 'string' &&
        /^[0-9a-f]{64}$/.test(item.digest) &&
        Number.isInteger(item.size) &&
        item.size > 0,
      '资料版本无效',
    )
    const name = required(item.name, 240, '资料名称')
    ensure(
      !/[\\:\u0000-\u001f]/.test(name) &&
        name.split('/').every((part) => part && part !== '.' && part !== '..'),
      '请使用相对文件名',
    )
    return { name, role: item.role, digest: item.digest, size: item.size }
  })
  ensure(new Set(refs.map((ref) => ref.name)).size === refs.length, '资料名称重复，请核对输入目录')
  return refs
}

const options = [
  'manual',
  'aiApproval',
  'peerReview',
  'manualTakeover',
  'autonomous',
  'writes',
  'designGate',
  'repairOnly',
]
const nodeFields = [
  'id',
  'name',
  'kind',
  'ref',
  'version',
  'systemId',
  'window',
  'packId',
  'scriptId',
  'prompt',
  'expected',
  'acceptance',
  'sections',
  'documentRule',
  'minCases',
  'repairLimit',
  'sharedFiles',
  'artifactOutputs',
  'inputRefs',
  'checklist',
  'agreements',
  'requires',
  'skillPaths',
  'environmentPrompt',
  'loop',
  'materials',
  ...options,
]

function fields(value, allowed, label) {
  ensure(value && typeof value === 'object' && !Array.isArray(value), label + '格式有误')
  const extra = Object.keys(value).find((key) => !allowed.includes(key))
  ensure(extra === undefined, label + '暂不支持字段 ' + extra)
}

// A generated plan must describe only behavior the runtime can execute.
// Silently dropping a model's "when" or "join" would alter the proposal.
export function validateProposedTemplate(raw) {

  fields(raw, ['name', 'category', 'description', 'steps', 'source', 'version', 'digest', 'id', 'origin'], '模板')
  ensure(Array.isArray(raw.steps), '流程提案缺少步骤')
  for (const [i, step] of raw.steps.entries()) {
    const position = '第 ' + (i + 1) + ' 步'
    fields(step, ['nodes'], position)
    ensure(Array.isArray(step.nodes), position + '缺少节点')
    for (const node of step.nodes) {
      const label = position + '「' + (node?.name || node?.id || '节点') + '」'
      fields(node, nodeFields, label)
      if (node.scriptId) ensure(node.kind === 'script', label + '只有脚本节点可指定脚本')
      if (node.packId) ensure(node.kind === 'pack', label + '只有研发 Pack 节点可指定 Pack')
      if (node.loop != null) fields(node.loop, ['target', 'limit', 'mode','judge','condition','minimum'], label + '循环')
      if (node.materials != null) {
        ensure(Array.isArray(node.materials), label + '的资料列表无效')
        for (const file of node.materials)
          fields(file, ['name', 'role', 'digest', 'size'], label + '资料')
      }
    }
  }
}
export const allNodes = (tpl) => tpl.steps.flatMap((step) => step.nodes)
export const pick = (obj, keys) =>
  Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]))

// A lineage entry uses the source's immutable revision, never the current
// expansion of a previously followed public node.
export function templateIdentity(value) {
  ensure(['team', 'personal'].includes(value?.source), '模板来源无效')
  ensure(typeof value.digest === 'string' && /^[a-f0-9]{64}$/.test(value.digest), '模板来源摘要无效')
  return {
    source: value.source,
    id: id(value.id, '来源模板标识'),
    name: required(value.name, 100, '来源模板名称'),
    version: required(value.version, 48, '来源模板版本'),
    digest: value.digest,
  }
}

// Deliberately rebuild the persisted definition. A copied run may contain attempts, sessions and old reports.
export function definition(n) {
  ensure(n && typeof n === 'object', '节点定义无效')
  const node = {
    id: required(n.id, 96, '节点标识'),
    name: required(n.name, 100, '节点名称'),
    kind: n.kind,
  }
  if (n.kind === 'pack') node.packId = id(n.packId, 'Pack 标识')
  if (n.kind === 'script') node.scriptId = id(n.scriptId, '已登记脚本')
  if(n.inputRefs!=null){
    ensure(Array.isArray(n.inputRefs)&&n.inputRefs.length<=100,'最多指定 100 项上游输入')
    if(n.inputRefs.length)node.inputRefs=n.inputRefs.map(ref=>{
      fields(ref,ref?.type==='artifact'?['nodeId','type','key','kind']:['nodeId','type','key'],'上游输入')
      return {nodeId:required(ref.nodeId,96,'来源节点'),type:ref.type,key:required(ref.key,240,'交接名称'),...(ref.kind!==undefined&&{kind:ref.kind})}
    })
  }
  if(n.artifactOutputs!=null){
    ensure(Array.isArray(n.artifactOutputs)&&n.artifactOutputs.length<=24,'最多声明 24 项交接产物')
    if(n.artifactOutputs.length)node.artifactOutputs=n.artifactOutputs.map(slot=>{
      fields(slot,['key','kind','phase','relativePath','scope','maxFiles'],'交接产物')
      return {key:required(slot.key,96,'交接产物标识'),kind:slot.kind,
        ...(slot.phase!==undefined&&{phase:slot.phase}),
        relativePath:required(slot.relativePath,230,'交接相对路径'),
        ...(slot.scope!==undefined&&{scope:slot.scope}),...(slot.maxFiles!==undefined&&{maxFiles:slot.maxFiles})}
    })
  }
  if (n.sharedFiles?.length) {
    ensure(n.kind==='pack','仅 Pack 可指定交接文件')
    node.sharedFiles=stringList(n.sharedFiles)
    for(const file of node.sharedFiles)
      ensure(file.length<=230 && !file.split('/').some(part=>!part||part.startsWith('.')) &&
        !/[\\:]/.test(file) && /\.(md|markdown|txt|csv|json)$/i.test(file),'请填写题目内的文本文件相对路径')
  }
  if (n.documentRule) {
    ensure(n.kind !== 'human' && !n.minCases && ['json','noDifferences','markdown','sections'].includes(n.documentRule),'交付格式规则无效或与用例数量检查冲突')
    node.documentRule = n.documentRule
    if(n.documentRule==='sections'){
      node.sections=stringList(n.sections,20)
      ensure(node.sections.length&&node.sections.every(x=>x.length<=80&&!/[\r\n]/.test(x)),'请提供章节名称，每项不超过 80 字')
    }
  }
  if (n.minCases != null && n.minCases !== '') {
    ensure(n.kind === 'prompt' && Number.isSafeInteger(n.minCases) && n.minCases >= 1 && n.minCases <= 10000, '模型任务用例数量应为 1 到 10000 的整数')
    node.minCases = n.minCases
  }
  if(n.repairLimit!=null){
      ensure(n.kind==="prompt"&&(node.minCases||node.documentRule&&node.documentRule!=="noDifferences"),"该规则不能自动返工")
      ensure(Number.isSafeInteger(n.repairLimit)&&n.repairLimit>=0&&n.repairLimit<=5,'程序验收返工次数须为 0 至 5 的整数')
      node.repairLimit=n.repairLimit
  }
  if (n.ref) node.ref = id(n.ref, '公共节点标识')
  if (n.version) node.version = text(n.version, 48)
  if (n.systemId) node.systemId = id(n.systemId, '系统 ID')
  if (n.window) node.window = text(n.window, 16)
  for (const flag of options) {
    ensure(n[flag] == null || typeof n[flag] === 'boolean', '节点开关必须为布尔值')
    if (n[flag]) node[flag] = true
  }
  if(!node.peerReview&&!node.aiApproval&&n.loop?.judge!=='ai')delete node.manualTakeover
  for (const key of ['prompt', 'expected', 'acceptance'])
    node[key] = text(n[key], key === 'prompt' ? 16000 : 4000)
  for (const key of ['checklist', 'agreements', 'requires']) {
    const list = stringList(n[key])
    if (list.length) node[key] = list
  }
  const skills = stringList(n.skillPaths)
  if (skills.length || n.environmentPrompt) {
    ensure(['prompt','pack'].includes(n.kind), '环境提示与技能只适用于模型或 Pack 节点')
    if (skills.length) node.skillPaths = skills
    if (n.environmentPrompt) node.environmentPrompt = text(n.environmentPrompt,4000)
  }
  if (node.agreements)
    for (const key of node.agreements) ensure(!Object.hasOwn(Object.prototype, key), '交接字段名不可用')
  if (n.loop != null) {
    ensure(n.loop.limit <= 20, '验收轮次不能超过 20')
    node.loop = { target: n.loop.target, limit: n.loop.limit, mode: n.loop.mode ?? 'all' }
    if(n.loop.judge){
      node.loop.judge=n.loop.judge
      if(n.loop.judge==='program')node.loop.minimum=n.loop.minimum
      else node.loop.condition=required(n.loop.condition,2000,'循环通过条件')
    }
  }
  if (n.materials != null) {
    const refs = materials(n.materials, false)
    if (refs.length) node.materials = refs
  }
  if (n.kind === 'human')
    ensure(
      !node.window &&
        !node.requires &&
        !node.autonomous &&
        !node.writes &&
        !node.agreements &&
        !node.peerReview,
      '人工节点不支持启动条件、写入、交接字段或执行复核',
    )
  if (node.aiApproval)
    ensure(n.kind === 'human' || node.manual || node.designGate, '代批授权需有对应的确认环节')
  if (node.checklist)
    ensure(
      n.kind === 'human' || node.manual || node.designGate || node.peerReview,
      '核对清单需有对应的确认或复核环节',
    )
  if (node.autonomous) ensure(['pack', 'prompt'].includes(n.kind), '自主执行仅适用于模型或 Pack 节点')
  return node
}

export function templateFrom(raw, source, resolveNode = definition) {
  ensure(raw && Array.isArray(raw.steps), '模板步骤格式有误')
  const template = {
    id: id(raw.id, '模板标识'),
    source,
    name: required(raw.name, 100, '模板名称'),
    version: required(raw.version, 48, '模板版本'),
    description: text(raw.description, 1000),
    ...(raw.category && {category: required(raw.category,24,'模板分类')}),
    steps: raw.steps.map((s) => {
      ensure(Array.isArray(s?.nodes), '步骤缺少节点')
      return { nodes: s.nodes.map((n) => resolveNode(n)) }
    }),
  }
  if (source === 'personal' && raw.origin != null) template.origin = templateIdentity(raw.origin)
  ensure(allNodes(template).length <= 100, '一个模板最多 100 个节点')
  try {
    validateTemplate(template)
  } catch (e) {
    throw new WorkflowError(e.message)
  }
  return { ...template, digest: digest(template) }
}
