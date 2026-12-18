import { buildHandoffSnapshot } from './handoff-snapshot.mjs'
import { buildArtifactPublication, localArtifactIssue } from './artifact-protocol.mjs'
import { feedback } from './feedback.mjs'
import { hash } from './snapshot.mjs'
import { nodeDependencies } from './dependencies.mjs'
import { nonempty } from './template.mjs'

// Used only for conservative AI reuse. Attempt numbers and run ids may
// change on an identical redo. The actual consumed content must not change.
export function inputBasis(run,node){
  const file=({name,digest,size,role,artifactKey,manifestPath,manifestDigest,sourceAttempt,sourcePhase,sourceBindingKey,sourceApproval,releaseAttempt,releaseBindingKey,releaseApproval,releasePeer,releaseLoopDecision})=>({
    name,digest,size,role,...(artifactKey&&{artifactKey,manifestPath,manifestDigest,sourceAttempt,sourcePhase,sourceBindingKey,sourceApproval,releaseAttempt,releaseBindingKey,releaseApproval,releasePeer,releaseLoopDecision})
  })
  const upstream=nodeDependencies(run,node.id)
    .filter(d=>d.role==='upstream')
    .map(({nodeId,summary,fields,artifacts,branch,commit,approval,reuse})=>({
      nodeId,summary,fields,branch,commit,
      files:artifacts.map(file),
      // A receipt summary can mask a different approval note. Compare the
      // actual handoff, without volatile reviewer session IDs or timestamps.
      decision:approval&&{
        kind:approval.kind,via:approval.via,outcome:approval.outcome,
        note:approval.note,checked:approval.checked,
        minutes:approval.minutes&&file(approval.minutes),
      },
      // A person's verification may amend the business interpretation.
      // Automatic reuse is a consequence of the comparison, not a new input.
      verification:reuse?.by==='human'?reuse.note:undefined,
    }))
  return hash({node,inputs:run.inputs,upstream})
}

export function bind(run,node,state) {
  state.inputBasis=inputBasis(run,node)
  const dependencies=nodeDependencies(run,node.id)
  const strict=node.inputRefs?.some(r=>r.type==='artifact')
  if(dependencies.length||strict)state.boundInputs=structuredClone(dependencies)
  const inputDigest=hash({node,phase:state.phase,inputs:run.inputs,...feedback(state),dependencies})
  const identity={missionId:run.id,nodeId:node.id,attempt:state.attempt,inputDigest,
    ...(strict&&{handoffInputsDigest:hash(state.boundInputs)}),...(state.phase&&{phase:state.phase})}
  state.binding={...identity,key:hash({...identity,revision:run.revision})}
  const handoffSnapshot=buildHandoffSnapshot(node,state.binding,state.boundInputs)
  if(handoffSnapshot)state.handoffSnapshot=handoffSnapshot
}

export function matches(state,receipt) {
  return state?.status==='running'&&matchesBinding(state,receipt)
}

function matchesBinding(state,receipt){
  const b=state?.binding
  return !!b && !!receipt?.binding &&
    Object.keys(b).every(k=>receipt.binding[k]===b[k]) && receipt.binding.phase===b.phase
}

// The adapter has checked the files and linked the actual job/run. We still
// check the signed task outcome and require proof even for business rejection.
export function receiptIssue(node,receipt,state) {
  if(!nonempty(receipt.summary)) return '执行器未提交本次结果说明'
  if(node.documentRule&&receipt.outcome==='pass'&&
    (receipt.program?.rule!==node.documentRule||receipt.program.status!=='passed'))
    return receipt.program?.reason||'缺少交付格式检查依据'
  if(node.minCases&&receipt.outcome==='pass'&&
    (receipt.program?.minimum!==node.minCases||receipt.program.status!=='passed'))
    return receipt.program?.reason||'程序验收缺少本次检查依据'
  if(receipt.verificationIssue)return receipt.verificationIssue
  if(receipt.outcome==='fail') return receipt.summary
  if(receipt.outcome==='question') return null
  if(!['pass','reject'].includes(receipt.outcome)) return '未收到明确的验收结论'
  if(receipt.completed===false || receipt.blockedReason||receipt.openQuestion)
    return '存在未解决的问题或阻塞'
  const files=receipt.artifacts
  if(!Array.isArray(files)||!files.length||files.some(f=>
    !nonempty(f?.name)||!Number.isSafeInteger(f.size)||f.size<=0||
    typeof f.digest!=='string'||!/^[\da-f]{64}$/i.test(f.digest)
  )) return '未收到具有有效摘要和内容的产物凭据'
  if(receipt.outcome==='pass'&&node.artifactOutputs?.length){
    const local=localArtifactIssue(node,receipt)
    if(local)return local
    const last=!receipt.binding.phase||
      receipt.binding.phase===(node.packProfile?.stages||['design','implement','test']).at(-1)
    if(last&&state){
      const result=buildArtifactPublication(node,{...state,receipt})
      if(result.issue)return result.issue
    }
  }
  if(receipt.outcome==='pass'&&(!receipt.binding.phase||receipt.binding.phase==='test')){
    const absent=node.sharedFiles?.filter(path=>!files.some(f=>f.origin==='topic'&&f.relativePath===path))
    if(absent?.length)return '缺少本轮 Pack 文件：'+absent.join('、')
    const missing=node.agreements?.find(k=>!Object.hasOwn(receipt.fields||{},k)||!nonempty(receipt.fields[k]))
    if(missing)return '缺少约定的交接字段：'+missing
  }
  return null
}

export function reusable(node,state,ctx) {
  const invalid=ctx.invalidEvidence
  const missing=invalid instanceof Set?invalid.has(node.id):invalid?.includes(node.id)
  return !missing&&state.receipt?.outcome==='pass'&&matchesBinding(state, state.receipt)
    &&!receiptIssue(node,state.receipt,state)
}
