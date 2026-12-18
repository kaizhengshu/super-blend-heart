import {hash} from './snapshot.mjs'

// A consumer's private, attempt-bound metadata view is deliberately narrower
// than the upstream inventory. Never expose the producer's entire receipt,
// output folder, control manifest, or approval minutes through this projection.
function allowedDocument(file){
  return {
    name:file.name,digest:file.digest,size:file.size,sourceAttempt:file.sourceAttempt,
    ...(file.sourcePhase&&{sourcePhase:file.sourcePhase}),
    ...(file.relativePath&&{relativePath:file.relativePath}),
    ...(file.releaseAttempt&&{releaseAttempt:file.releaseAttempt}),
  }
}

export function buildHandoffSnapshot(node,binding,boundInputs){
  const refs=(node.inputRefs||[]).filter(ref=>ref.type==='artifact')
  if(!refs.length)return undefined
  const upstream=(boundInputs||[]).filter(dep=>dep.role==='upstream')
  const inputs=refs.map(ref=>{
    const items=upstream.filter(dep=>dep.nodeId===ref.nodeId)
    const source=items.find(dep=>dep.artifacts?.some(file=>file.artifactKey===ref.key))
    const files=items.flatMap(dep=>(dep.artifacts||[]).filter(file=>file.artifactKey===ref.key))
    return {nodeId:ref.nodeId,name:source?.name||ref.nodeId,key:ref.key,files:files.map(allowedDocument)}
  })
  return {version:1,bindingKey:binding.key,inputs}
}

// The private binding pins the exact input record, not just the narrower
// presentation. Older attempts have no pin and can only use recorded inputs.
export function validatedHandoffSnapshot(node,state){
  const pin=state.binding?.handoffInputsDigest
  if(pin!==undefined&&(!state.handoffSnapshot||!Array.isArray(state.boundInputs)||hash(state.boundInputs)!==pin))return null
  const view=buildHandoffSnapshot(node,state.binding,state.boundInputs)
  if(state.handoffSnapshot&&(!view||hash(state.handoffSnapshot)!==hash(view)))return null
  return view
}

// Only completed, previously registered and released artifacts belong in the
// publisher's inventory. The wider human archive remains unchanged.
export function registeredArtifacts(state){
  if(state.status!=='done')return []
  return (state.publishedArtifacts||[]).filter(file=>file.artifactKey).map(file=>({
    key:file.artifactKey,...allowedDocument(file),
  }))
}

// Operator-side archival accounting only: enumerate recorded evidence, never
// scan a live Pack directory and never derive receiver permissions from it.
export function operatorArchiveInventory(node,state) {
  if(state.status!=='done')return []
  const accepted=[...(state.phaseSources||[]).map(attempt=>state.history?.find(row=>row.attempt===attempt)),state]
    .filter(row=>row?.status==='done')
  return accepted.flatMap(row=>{
    const source={sourceAttempt:row.attempt,...(row.phase&&{sourcePhase:row.phase})}
    const entries=(row.receipt?.outcome==='pass'?row.receipt.artifacts||[]:[]).map(file=>{
      const keys=(state.publishedArtifacts||[]).filter(released=>
        released.sourceAttempt===row.attempt&&released.sourcePhase===row.phase&&
        released.name===file.name&&released.relativePath===file.relativePath&&released.digest===file.digest)
        .map(released=>released.artifactKey)
      const control=(node.artifactOutputs||[]).some(slot=>slot.kind==='manifest'&&slot.phase===row.phase&&
        file.origin==='topic'&&file.relativePath===slot.relativePath)
      return {...allowedDocument({...file,...source}),
        classification:control?'control-manifest':keys.length?'formal-handoff':'node-only',
        ...(keys.length&&{keys})}
    })
    for(const [role,decision] of [['approval',row.approval],['peer',row.peer]]){
      if(decision?.outcome==='approve'&&decision.minutes)
        entries.push({...allowedDocument({...decision.minutes,...source}),classification:'node-only',sourceType:'approval-minutes',decision:role})
    }
    return entries
  })
}
