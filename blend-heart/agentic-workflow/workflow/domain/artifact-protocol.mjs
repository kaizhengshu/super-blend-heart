// Strict slots are a contract, not a list of all the files the node wrote.
export const artifactKey = value => typeof value==='string' &&
  /^[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*$/.test(value) && value.length<=96 &&
  !value.split('.').some(key=>Object.hasOwn(Object.prototype,key)||key==='prototype')

export const artifactPath = value => typeof value==='string' && value.length<=230 &&
  !/[\\:*?"<>|\x00-\x1f]/.test(value) &&
  value.split('/').every(part=>part.trim()===part&&part&&!part.startsWith('.')&&!part.endsWith('.')) &&
  /\.(md|markdown|txt|csv|json|jsonl|sql|html?|yaml|yml|xml)$/i.test(value)

const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
const one=(files,slot)=>{
  const matches=(files||[]).filter(f=>slot.kind==='topic'?
    f.origin==='topic'&&f.relativePath===slot.relativePath:
    f.origin!=='topic'&&f.name===slot.relativePath)
  const file=matches[0]
  return matches.length===1&&file&&!file.byteDigest&&sha(file.digest)&&Number.isSafeInteger(file.size)&&file.size>0?file:null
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
    if(slot.phase===receipt.binding?.phase&&!one(receipt.artifacts,slot))
      return '缺少约定交接产物「'+slot.key+'」：'+slot.relativePath
  }
  return null
}

export function acceptedPhaseArtifacts(node,row) {
  if(!sameReceipt(row,node)||row.status!=='done'||
    node.designGate&&row.phase==='design'&&!signoff(row.approval,row.attempt))return []
  return (node.artifactOutputs||[]).filter(slot=>row.phase===slot.phase).flatMap(slot=>{
    const file=one(row.receipt.artifacts,slot)
    return file?[{...file,artifactKey:slot.key,sourceAttempt:row.attempt,sourcePhase:row.phase,
      sourceBindingKey:row.binding.key,...(signoff(row.approval,row.attempt)&&{sourceApproval:signoff(row.approval,row.attempt)})}]:[]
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
    const file=one(row?.receipt?.artifacts,slot)
    if(!file||node.designGate&&slot.phase==='design'&&row!==state&&!signoff(row.approval,row.attempt))
      return {issue:'缺少有效阶段交接产物「'+slot.key+'」：'+slot.relativePath}
    if(slot.kind==='topic'){
      const observed=state.receipt?.observedTopicFiles
      if(!observed||!Object.hasOwn(observed,slot.relativePath)||observed[slot.relativePath]!==file.digest)
        return {issue:'交接文件「'+slot.key+'」已更改、缺失或未能核实，请回原阶段重新确认：'+slot.relativePath}
    }
    items.push({...file,artifactKey:slot.key,sourceAttempt:row.attempt,sourceBindingKey:row.binding.key,
      releaseAttempt:state.attempt,releaseBindingKey:state.binding.key,
      ...(row.phase&&{sourcePhase:row.phase}),
      ...(signoff(row.approval,row.attempt)&&{sourceApproval:signoff(row.approval,row.attempt)}),
      ...(signoff(state.approval,state.attempt)&&{releaseApproval:signoff(state.approval,state.attempt)}),
      ...(signoff(state.peer,state.attempt)&&{releasePeer:signoff(state.peer,state.attempt)}),
      ...(state.loopDecision?.passed===true&&{releaseLoopDecision:{by:state.loopDecision.by,at:state.loopDecision.at}})})
  }
  return {items}
}
