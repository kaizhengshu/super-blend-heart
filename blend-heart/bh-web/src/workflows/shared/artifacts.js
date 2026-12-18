import {readableName} from '../../../../agentic-workflow/workflow/artifact-name.mjs'
import {reactive} from 'vue'
import {nodesOf,phases,stateText,titleOf} from '../present.js'

// A body read may fail before the next run poll. Keep local failures separate
// from the server's decisions. The same digest in another run has its own file.
const unavailable=reactive(new Set())
export function recordBodyCheck(runId,digest,ok){
 const key=runId+'/'+digest
 if(ok)unavailable.delete(key)
 else unavailable.add(key)
}
export const outputIdentity=item=>item.run.id+'/'+item.key
export const requestScope=item=>item.run.inputs?.requestId?'request/'+item.run.inputs.requestId:'run/'+item.run.id

export const groups={
 confirmed:{label:"有效",tone:"green"},
 unverified:{label:"待核实",tone:"amber"},
 review:{label:"待确认",tone:"amber"},
 expected:{label:"待交",tone:"muted"},
 failed:{label:"未通过",tone:"danger"},
 history:{label:"历史",tone:"muted"},
}
export function outputsOf(run){
 const output=[]
 for(const n of nodesOf(run.template)){
   const state=run.nodes[n.id]
   if(!state)continue
   for(const attempt of [state,...(state.history||[]).slice().reverse()]){
     const historical=attempt!==state&&!state.phaseSources?.includes(attempt.attempt)
     const artifacts=attempt.receipt?.artifacts||[]
     if(attempt!==state&&!artifacts.length)continue
     if(!artifacts.length&&(!n.expected||n.kind==="human"||state.status==="skipped"))continue
     const initialGroup=historical?'history':state.status==='unverified'?'unverified':!artifacts.length?'expected':
       attempt.receipt?.outcome!=='pass'||attempt.status==='failed'?'failed':state.status==='done'||attempt!==state?'confirmed':'review'
     for(const [index,file] of (artifacts.length?artifacts:[null]).entries()){
       const name=file?.relativePath||readableName(n,file?.name||n.expected)
       const key=[n.id,attempt.attempt||0,attempt.phase||'',file?.digest||'none',index].join(':')
       const missing=!!file&&unavailable.has(run.id+'/'+file.digest)
       const group=missing?'unverified':initialGroup
       const label=group==='confirmed'&&state.reuse?state.reuse.by==='human'?'人工确认沿用':'AI 判断沿用':groups[group].label
       const details=[n.name,phases[attempt.phase],attempt.receipt?.branch||attempt.execution?.branch].filter(Boolean)
       output.push({run,node:n,state,attempt,file,name,key,group,label,details,historical,missing})
     }
   }
 }
 return output
}
export function filterOutput(item,q){
 return !q||[item.name,item.file?.name,item.node.expected,item.node.systemId,item.node.packId,item.node.kind,item.label,item.file?.digest,item.attempt.execution?.topicId,...(item.attempt.receipt?.git||item.attempt.execution?.git||[]).map(v=>[v.systemId,v.branch,v.commit].join(' ')),...item.details].join(' ').toLowerCase().includes(q)
}
export function matchRun(run,q){
 return !q||[run.id,titleOf(run),run.template?.name,run.inputs?.requirement,...(run.inputs?.systemIds||[]),run.inputs?.requestId,stateText(run)].join(' ').toLowerCase().includes(q)
}

// The run retains several receipts with identical names, or even identical
// bytes. A handoff points to its source attempt and phase, never a nearby file.
export function handoffSource(outputs,nodeId,artifact,attempt,phase){
 const sourceAttempt=artifact.sourceAttempt??attempt
 const sourcePhase=artifact.sourcePhase??phase
 return outputs.find(item=>item.file&&item.node.id===nodeId&&
   item.attempt.attempt===sourceAttempt&&
   (!artifact.artifactKey||item.attempt.phase===sourcePhase)&&
   item.file.digest===artifact.digest&&item.file.name===artifact.name&&
   (!artifact.artifactKey||(item.file.origin===artifact.origin&&item.file.relativePath===artifact.relativePath)))
}

export function publishedHandoffs(run,outputs=outputsOf(run)){
 const nodes=nodesOf(run.template)
 return nodes.flatMap(node=>{
   const state=run.nodes[node.id]
   if(!state)return []
   return (node.artifactOutputs||[]).map(slot=>{
     const ref=state.status==='done'&&state.publishedArtifacts?.find(item=>item.artifactKey===slot.key)
     const source=ref?handoffSource(outputs,node.id,ref):null
     const consumers=nodes.filter(item=>item.inputRefs?.some(dep=>dep.type==='artifact'&&dep.nodeId===node.id&&dep.key===slot.key))
     const label=ref?(source&&!source.missing?'已发布':'版本不可读取'):
       state.status==='failed'?'交付未通过':state.status==='review'?'等待验收':state.status==='skipped'?'未执行':'尚未发布'
     const recipients=consumers.map(consumer=>{
       const delivered=run.nodes[consumer.id]?.boundInputs?.filter(dep=>dep.nodeId===node.id&&dep.role==='upstream')
         .flatMap(dep=>dep.artifacts||[]).find(file=>file.artifactKey===slot.key)
       const current=ref&&delivered?.digest===ref.digest&&delivered?.sourceAttempt===ref.sourceAttempt&&
         delivered?.sourceBindingKey===ref.sourceBindingKey
       return {id:consumer.id,name:consumer.name,status:delivered?(current?'已绑定':'已绑定其他版本'):'未绑定'}
     })
     const issue=state.status==='failed'&&state.reason?.includes(slot.key)?state.reason:''
     return {node,slot,ref,source,consumers,recipients,label,issue}
   })
 })
}
