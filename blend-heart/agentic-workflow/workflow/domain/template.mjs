import { artifactKey, artifactPath, artifactScope, manifestLimit } from './artifact-protocol.mjs'

// Each step contains exactly one task or the full set of parallel siblings.
// Return edges are evaluated between rounds; the dependency order itself stays acyclic.
export const nodesOf = template => template.steps.flatMap(step => step.nodes)
// Pre-profile snapshots retain the original three-stage behavior.
export const stagedPack = node => node.kind === 'pack' &&
  (node.packProfile ? node.packProfile.stages.length>0 : node.designGate===true)
export const nonempty = value => typeof value === 'string' && value.trim().length > 0
export const safeId = id => typeof id === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(id) &&
  !Object.hasOwn(Object.prototype,id) && id !== 'prototype'

export function assert(condition,message) {
  if (!condition) throw new Error(message)
}

export function stepOf(run,id) {
  const index=run.template.steps.findIndex(step=>step.nodes.some(n=>n.id===id))
  assert(index>=0,'找不到指定节点')
  return index
}

export function nodeOf(run,id) {
  return run.template.steps[stepOf(run,id)].nodes.find(n=>n.id===id)
}

function validateNode(n,runtime) {
  assert(safeId(n?.id),'节点标识无效')
  assert(nonempty(n.name)&&n.name.length<=100,'节点名称应为 1–100 个字符')
  for(const key of ['prompt','expected','acceptance'])if(n[key]!=null)
    assert(typeof n[key]==='string'&&n[key].length<=(key==='prompt'?16000:4000),'节点内容格式错误或超出长度限制')
  assert(['prompt','pack','script','human'].includes(n.kind),'未知节点类型')
  if(n.documentRule==="sections")assert(Array.isArray(n.sections)&&n.sections.length&&n.sections.every(nonempty),"请提供章节名称")
  if(n.repairLimit!=null)assert(n.kind==="prompt"&&(n.minCases||n.documentRule&&n.documentRule!=="noDifferences")&&Number.isSafeInteger(n.repairLimit)&&n.repairLimit>=0&&n.repairLimit<=5,'返工上限无效')
  if(n.documentRule)assert(n.kind!=="human"&&!n.minCases&&["json","noDifferences","markdown","sections"].includes(n.documentRule),"交付格式检查配置无效")
  if(n.minCases!=null)assert(n.kind==='prompt'&&Number.isSafeInteger(n.minCases)&&n.minCases>=1&&n.minCases<=10000,'用例数量无效')
  if(n.kind==='script') assert(nonempty(n.scriptId),'脚本节点必须选择已登记脚本')
  if(n.kind==='pack') assert(nonempty(n.packId),'请指定有效的 Pack')
  if(n.designGate) assert(stagedPack(n),'分阶段设计确认只适用于声明设计阶段的 Pack')
  if(n.artifactOutputs!==undefined){
    const outputs=n.artifactOutputs
    assert(n.kind!=='human'&&!n.repairOnly&&Array.isArray(outputs)&&outputs.length>0&&outputs.length<=24,'仅执行节点可声明 1 至 24 项交接产物')
    assert(!n.sharedFiles?.length,'新交接协议不能与旧交接文件清单并用')
    const stages=n.packProfile?.stages||(n.designGate?['design','implement','test']:null)
    const outputKeys=new Set(),reportStages=new Set()
    for(const slot of outputs){
      assert(slot&&Object.keys(slot).every(k=>['key','kind','phase','relativePath','scope','maxFiles'].includes(k))&&
        artifactKey(slot.key)&&!outputKeys.has(slot.key),'交接产物标识无效或重复')
      outputKeys.add(slot.key)
      assert(['report','topic','manifest'].includes(slot.kind)&&artifactPath(slot.relativePath)&&
        (slot.kind!=='report'?n.kind==='pack':!slot.relativePath.includes('/')),'交接产物类型或来源路径无效')
      if(slot.kind==='manifest')assert(slot.relativePath.endsWith('.json')&&artifactScope(slot.scope)&&
        (slot.maxFiles===undefined||Number.isInteger(slot.maxFiles))&&manifestLimit(slot)>=1&&manifestLimit(slot)<=12,
      '动态清单需声明 JSON 文件、专用题内目录和 1 至 12 项上限')
      else assert(slot.scope===undefined&&slot.maxFiles===undefined,'只有动态清单可声明授权目录和数量上限')
      const phase=slot.phase
      if(slot.kind==='report'){
        assert(!reportStages.has(phase),'每个阶段只能把一份节点正文声明为报告交接产物')
        reportStages.add(phase)
      }
      if(stages?.length)assert(stages.includes(phase),'交接产物「'+slot.key+'」必须绑定 Pack 的工作阶段')
      else if(n.kind!=='pack'||stages||runtime)assert(phase===undefined,'单阶段节点无需指定交接产物阶段')
      else assert(phase===undefined||typeof phase==='string'&&/^(design|implement|test|stage-(?:[1-9]|10))$/.test(phase),'无效的交接阶段')
    }
  }

  if(n.window!=null && n.window!=='') {
    const valid=/^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/
    assert(typeof n.window==='string'&&valid.test(n.window)&&n.window.slice(0,5)!==n.window.slice(6),'请设置有效的启动窗口，例如 20:00-08:00')
  }
  for(const key of ['manual','writes','autonomous','peerReview','manualTakeover','designGate','aiApproval','repairOnly']) {
    if(n[key]!==undefined) assert(typeof n[key]==='boolean',n.name+' 开关值无效')
  }
  for(const key of ['requires','agreements','checklist']) {
    const list=n[key]
    if(list!==undefined) assert(Array.isArray(list)&&list.every(nonempty)&&list.length===new Set(list).size,
      n.name+' 的环境、交接字段与清单应为非空且不重复的文字')
  }
}

export function validateTemplate(template,{runtime=false}={}) {
  const steps=template?.steps
  assert(Array.isArray(steps)&&steps.length,'模板至少需要一个步骤')
  const positions=new Map()
  for(const [index,step] of steps.entries()) {
    assert(Array.isArray(step?.nodes)&&step.nodes.length,'流程步骤不能为空')
    for(const n of step.nodes) {
      validateNode(n,runtime)
      assert(!positions.has(n.id),'节点标识重复：'+n.id)
      positions.set(n.id,index)
    }
  }
  let lastEnd=-1
  for(const [index,step] of steps.entries()) {
    for(const n of step.nodes) {
      const strict=n.inputRefs?.some(ref=>ref?.type==='artifact')
      if(strict)assert(n.inputRefs.every(ref=>ref?.type==='artifact'),'新版交接引用不能与旧引用混用')
      const seenRefs=new Set()
      for(const ref of n.inputRefs||[]){
        const i=positions.get(ref.nodeId)
        assert(i<index&&(['prompt','pack'].includes(n.kind)||ref.type==='artifact'&&n.kind==='script'),'输入来源须为前面的步骤，请核对「'+n.name+'」')
        const from=steps[i].nodes.find(x=>x.id===ref.nodeId)
        if(ref.type==='artifact'){
          const slot=from.artifactOutputs?.find(slot=>slot.key===ref.key)
          assert(slot&&!from.repairOnly,'来源「'+from.name+'」未声明交接产物 '+ref.key)
          assert(ref.kind===undefined||ref.kind===slot.kind,'交接产物类型不匹配：'+ref.key)
          const identity=ref.nodeId+'\n'+ref.key
          assert(!seenRefs.has(identity),'上游交接产物引用重复：'+ref.key)
          seenRefs.add(identity)
          continue
        }
        assert(!from.artifactOutputs?.length,'来源「'+from.name+'」已使用标准交接，请按产物标识引用')
        const keys=ref.type==='file'?from.sharedFiles:ref.type==='field'?from.agreements:
          ref.type==='report'&&from.kind!=='human'?[from.expected||'工作记录.md']:[]
        assert(!from.repairOnly&&keys?.includes(ref.key),'来源「'+from.name+'」未提供 '+ref.key)
      }
      if(n.repairOnly) {
        const next=steps[index+1]?.nodes
        assert(step.nodes.length===1 && next?.length===1 && next[0].loop?.target===n.id,
          '专用修复节点必须单独放在对应的验收节点前')
      }
      if(n.loop==null)continue
      const {target,limit,mode='all'}=n.loop
      assert(step.nodes.length===1 && n.kind!=='human','循环验收需要一个独立的执行节点')
      assert(Number.isInteger(limit)&&limit>=1,'验收轮数必须是正整数')
      assert(['all','manual','ai'].includes(mode),'重跑方式无效')
      if(n.loop.judge!=null){
        assert(['program','manual','ai'].includes(n.loop.judge),'循环判断方式无效')
        if(n.loop.judge==='program')assert(n.kind==='prompt'&&Number.isSafeInteger(n.loop.minimum)&&n.loop.minimum>=1&&n.loop.minimum<=10000,'请为模型任务设置循环通过用例数')
        else assert(nonempty(n.loop.condition),'请填写循环通过条件')
      }
      const start=positions.get(target)
      assert(start!==undefined&&start<index,'返回点必须是前面的步骤')
      assert(steps[start].nodes[0].id===target,'返回点必须包含完整并行组')
      assert(start>lastEnd,'循环范围不能重叠、嵌套或交叉')
      lastEnd=index
    }
  }
  return true
}
