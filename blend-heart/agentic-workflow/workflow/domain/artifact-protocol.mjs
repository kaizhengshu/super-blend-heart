// Strict slots are a contract, not a list of all the files the node wrote.
export const artifactKey = value => typeof value==='string' &&
  /^[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*$/.test(value) && value.length<=96 &&
  !value.split('.').some(key=>Object.hasOwn(Object.prototype,key)||key==='prototype')

const safeParts = value => typeof value==='string' && value.length<=230 &&
  !/[\\:*?"<>|\x00-\x1f]/.test(value) &&
  value.split('/').every(part=>part.trim()===part&&part&&!part.startsWith('.')&&!part.endsWith('.'))

export const artifactPath = value => safeParts(value) &&
  /\.(md|markdown|txt|csv|json|jsonl|sql|html?|yaml|yml|xml)$/i.test(value)
export const artifactScope = value => safeParts(value)&&value.length<=210&&value.split('/').every(part=>!part.startsWith('@artifact'))
export const manifestLimit = slot=>slot.maxFiles??12

const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
const one=(files,slot)=>{
  const matches=(files||[]).filter(f=>slot.kind==='topic'?
    f.origin==='topic'&&f.relativePath===slot.relativePath:
    f.origin!=='topic'&&f.name===slot.relativePath)
  const file=matches[0]
  return matches.length===1&&file&&!file.byteDigest&&sha(file.digest)&&Number.isSafeInteger(file.size)&&file.size>0?file:null
}

function manifestFiles(node,slot,artifacts,paths) {
  const control=one(artifacts,{...slot,kind:'topic'})
  const prefix=slot.scope+'/'
  const forbidden=new Set((node.artifactOutputs||[]).filter(o=>o.kind==='manifest').map(o=>o.relativePath.toLowerCase()))
  const failure=message=>({issue:'交接清单「'+slot.key+'」：'+message})
  if(!control)return failure('没有本阶段采集到的清单文件：'+slot.relativePath)
  if(!Array.isArray(paths)||paths.length<1||paths.length>manifestLimit(slot))
    return failure('请提交 1–'+manifestLimit(slot)+' 个文件路径')
  const seen=new Set(),files=[]
  for(const path of paths){
    if(!artifactPath(path)||!path.startsWith(prefix)||forbidden.has(path.toLowerCase()))
      return failure('只允许已授权目录内的文本文件；清单文件本身不能交接')
    const key=path.toLowerCase()
    if(seen.has(key))return failure('文件路径重复：'+path)
    seen.add(key)
    const file=one(artifacts,{kind:'topic',relativePath:path})
    if(!file)return failure('未在本阶段采集到有效交接文件：'+path)
    files.push({...file,manifestPath:slot.relativePath,manifestDigest:control.digest})
  }
  return {files,control}
}

export function parseArtifactManifest(node,slot,artifacts,read) {
  const control=one(artifacts,{...slot,kind:'topic'})
  if(!control)return manifestFiles(node,slot,artifacts).issue
  if(control.size>16384)return '交接清单「'+slot.key+'」超过 16 KiB'
  let value
  try{value=JSON.parse(read(control.digest))}catch{return '交接清单「'+slot.key+'」不是可读取的 JSON'}
  if(!value||Array.isArray(value)||typeof value!=='object'||Object.keys(value).length!==1||!Object.hasOwn(value,'files'))
    return '交接清单「'+slot.key+'」只允许 files 字段，不允许指定收件人、摘要或其他权限'
  return manifestFiles(node,slot,artifacts,value.files).issue||value.files
}

function slotFiles(node,slot,receipt){
  if(slot.kind==='manifest')return manifestFiles(node,slot,receipt?.artifacts,receipt?.manifestSelections?.[slot.key])
  const file=one(receipt?.artifacts,slot)
  return file?{files:[file]}:{issue:'缺少约定交接产物「'+slot.key+'」：'+slot.relativePath}
}

// Collect final comparisons for exact selections from accepted phase history.
// New files in the current phase are observed by the collector at the same time
// it takes their immutable snapshots; no directory-wide digests are transferred.
export function priorManifestPaths(node,state){
  if(!node.artifactOutputs?.some(o=>o.kind==='manifest'))return []
  return (state.phaseSources||[]).flatMap(attempt=>{
    const row=state.history?.find(h=>h.attempt===attempt)
    if(!row||row.status!=='done'||!sameReceipt(row,node))return []
    return node.artifactOutputs.filter(o=>o.kind==='manifest'&&o.phase===row.phase)
      .flatMap(slot=>slotFiles(node,slot,row.receipt).files?.map(f=>f.relativePath)||[])
  })
}

function sameReceipt(row,node) {
  const {binding,receipt}=row||{}
  const signed=receipt?.binding
  return receipt?.outcome==='pass'&&binding?.key&&signed?.key===binding.key&&
    binding.nodeId===node.id&&signed.nodeId===node.id&&
    binding.attempt===row.attempt&&signed.attempt===row.attempt&&binding.phase===row.phase&&signed.phase===row.phase&&
    binding.missionId===signed.missionId&&binding.inputDigest===signed.inputDigest
}

const signoff=(value,attempt)=>value?.outcome==='approve'&&value.attempt===attempt?
  {kind:value.kind,attempt:value.attempt,revision:value.revision,by:value.by,at:value.at}:null

// Validate at the declaring stage, then check the complete accepted lineage
// against the final on-disk topic observations without demanding another write.
export function localArtifactIssue(node,receipt) {
  for(const slot of node.artifactOutputs||[]) {
    if(slot.phase!==receipt.binding?.phase)continue
    const {issue}=slotFiles(node,slot,receipt)
    if(issue)return issue
  }
  return null
}

export function acceptedPhaseArtifacts(node,row) {
  if(!sameReceipt(row,node)||row.status!=='done'||
    node.designGate&&row.phase==='design'&&!signoff(row.approval,row.attempt))return []
  return (node.artifactOutputs||[]).filter(slot=>row.phase===slot.phase).flatMap(slot=>{
    const {files=[]}=slotFiles(node,slot,row.receipt)
    return files.map(file=>({...file,artifactKey:slot.key,sourceAttempt:row.attempt,sourcePhase:row.phase,
      sourceBindingKey:row.binding.key,...(signoff(row.approval,row.attempt)&&{sourceApproval:signoff(row.approval,row.attempt)})}))
  })
}
export function buildArtifactPublication(node,state) {
  const outputs=node?.artifactOutputs||[]
  if(!outputs.length)return {items:[]}
  const attempts=(state.phaseSources||[]).map(a=>(state.history||[]).find(row=>row.attempt===a))
  const candidates=[...attempts.filter(row=>row?.status==='done'),state]
  const items=[]
  for(const slot of outputs){
    const rows=candidates.filter(r=>r.phase===slot.phase&&sameReceipt(r,node))
    const row=rows.length===1?rows[0]:null
    const selected=slotFiles(node,slot,row?.receipt)
    if(!row||selected.issue||node.designGate&&slot.phase==='design'&&row!==state&&!signoff(row.approval,row.attempt))
      return {issue:slot.kind==='manifest'&&selected.issue||'缺少有效阶段交接产物「'+slot.key+'」：'+slot.relativePath}
    if(slot.kind!=='report'){
      const observed=state.receipt?.observedTopicFiles
      for(const file of [...selected.files,...(selected.control?[selected.control]:[])]){
        if(!observed||!Object.hasOwn(observed,file.relativePath)||observed[file.relativePath]!==file.digest)
          return {issue:'交接文件「'+slot.key+'」已更改、缺失或未能核实，请回原阶段重新确认：'+file.relativePath}
      }
    }
    for(const file of selected.files)items.push({...file,artifactKey:slot.key,sourceAttempt:row.attempt,sourceBindingKey:row.binding.key,
      releaseAttempt:state.attempt,releaseBindingKey:state.binding.key,
      ...(row.phase&&{sourcePhase:row.phase}),
      ...(signoff(row.approval,row.attempt)&&{sourceApproval:signoff(row.approval,row.attempt)}),
      ...(signoff(state.approval,state.attempt)&&{releaseApproval:signoff(state.approval,state.attempt)}),
      ...(signoff(state.peer,state.attempt)&&{releasePeer:signoff(state.peer,state.attempt)}),
      ...(state.loopDecision?.passed===true&&{releaseLoopDecision:{by:state.loopDecision.by,at:state.loopDecision.at}})})
  }
  return {items}
}
