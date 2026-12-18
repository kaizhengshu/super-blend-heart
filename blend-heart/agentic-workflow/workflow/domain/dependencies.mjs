import { acceptedPhaseArtifacts } from './artifact-protocol.mjs'
import { stepOf, nodeOf } from './template.mjs'
import { settled } from './snapshot.mjs'

// A handoff is an explicit value object. It excludes execution handles, prompts,
// private model context and any fields not declared by the producing node.
function handoff(node,state,role) {
  const receipt=state.receipt
  const fields=Object.fromEntries((node.agreements||[])
    .filter(key=>Object.hasOwn(receipt?.fields||{},key))
    .map(key=>[key,receipt.fields[key]]))
  const result={
    role,nodeId:node.id,name:node.name,attempt:state.attempt,
    summary:receipt?.summary||state.approval?.note||'已确认',
    fields,artifacts:(receipt?.artifacts||[]).filter(file=>file.origin!=='topic'||node.sharedFiles?.includes(file.relativePath)),
  }
  if(role==='phase'&&node.artifactOutputs?.length){
    const slots=acceptedPhaseArtifacts(node,state)
    result.artifacts=[...result.artifacts.filter(file=>!slots.some(slot=>slot.digest===file.digest&&slot.name===file.name)),...slots]
  }
  for(const key of ['branch','commit']) if(receipt?.[key])result[key]=receipt[key]
  for(const key of ['phase','round','approval','reuse'])if(state[key])result[key]=state[key]
  return result
}

export function selectedInputs(run,node){
  const items=[]
  for(const ref of node.inputRefs||[]){
    const state=run.nodes[ref.nodeId],source=nodeOf(run,ref.nodeId)
    const missing={issue:'等待「'+source.name+'」交付 '+ref.key}
    if(state?.status!=='done')return missing
    if(ref.type==='artifact'){
      const files=state.publishedArtifacts?.filter(f=>f.artifactKey===ref.key)||[]
      const file=files[0]
      const slot=source.artifactOutputs?.find(o=>o.key===ref.key)
      if(!slot||!file||slot.kind!=='manifest'&&files.length!==1||
         slot.kind==='manifest'&&(files.length>(slot.maxFiles??12)||!file.manifestDigest)||
         !files.every(f=>f.digest&&f.sourceAttempt===file.sourceAttempt&&f.sourcePhase===file.sourcePhase&&
           f.sourceBindingKey===file.sourceBindingKey&&f.manifestDigest===file.manifestDigest))return missing
      items.push({role:'upstream',nodeId:source.id,name:source.name,attempt:file.sourceAttempt,
        ...(file.sourcePhase&&{phase:file.sourcePhase}),fields:{},artifacts:files})
      continue
    }
    const files=state.receipt?.artifacts||[]
    const item={role:'upstream',nodeId:source.id,name:source.name,attempt:state.attempt,fields:{},artifacts:[]}
    if(ref.type==='field'){
      const value=state.receipt?.fields?.[ref.key]
      if(typeof value!=='string'||!value.trim())return missing
      item.fields[ref.key]=value
    }else{
      const file=ref.type==='file'?files.find(f=>f.origin==='topic'&&f.relativePath===ref.key):
        files.find(f=>f.origin!=='topic'&&f.name===ref.key)||files.find(f=>f.origin!=='topic')
      if(!file?.digest)return missing
      item.artifacts.push(file)
    }
    items.push(item)
  }
  return {items}
}

export function nodeDependencies(run,nodeId) {
  const index=stepOf(run,nodeId)
  const deps=[]
  const sink=nodeOf(run,nodeId)
  const strict=sink.inputRefs?.some(ref=>ref.type==='artifact')
  for(let i=index-1;i>=0;i--) {
    const previous=run.template.steps[i].nodes
    if(run.conflicts.some(c=>c.entries.some(e=>previous.some(n=>n.id===e.nodeId))))return []
    if(!previous.every(n=>settled(run.nodes[n.id])))return []
    const active=previous.filter(n=>run.nodes[n.id].status==='done')
    if(!strict)deps.unshift(...active.filter(n=>!n.artifactOutputs?.length).map(n=>handoff(n,run.nodes[n.id],'upstream')))
    // A confirmation or an inactive conditional repair does not replace an input.
    if(active.some(n=>n.kind!=='human')) break
  }
  const current=run.nodes[nodeId]
  const extra=selectedInputs(run,sink)
  if(extra.issue)return []
  // An explicit selection narrows even the immediately preceding handoff.
  const selected=new Set(extra.items.map(d=>d.nodeId))
  for(let i=deps.length-1;i>=0;i--)if(selected.has(deps[i].nodeId))deps.splice(i,1)
  deps.push(...extra.items)
  if(current.rework){
    const previous=current.rework
    const prior=run.nodes[previous.nodeId].history.find(h=>h.attempt===previous.attempt)
    if(prior?.receipt?.outcome==='reject')deps.push(handoff(nodeOf(run,previous.nodeId),prior,'rework'))
  }
  for(const source of current.phaseSources||[]) {
    const prior=current.history.find(h=>h.attempt===source)
    const node=run.template.steps[index].nodes.find(n=>n.id===nodeId)
    if(prior?.receipt)deps.push(handoff(node,prior,'phase'))
  }
  return structuredClone(deps)
}
