const digestId=/^[a-f0-9]{64}$/
const attemptOf=value=>Number.isSafeInteger(value)&&value>0?value:null
const labelOf=value=>typeof value==='string'&&value.trim()?value.trim():''

export const hasMachineHandoff=node=>node?.inputRefs?.some(input=>input.type==='artifact')===true

export function receivedHandoff(node,state){
 const attempt=attemptOf(state?.attempt)
 const checksPhase=ref=>{
  const scoped=(node?.packProfile?.values||[]).filter(v=>v.source==='file'&&v.value?.nodeId===ref.nodeId&&v.value?.key===ref.key)
  return !scoped.length||scoped.some(v=>!v.stage||v.stage===state?.binding?.phase)
 }
 const declared=new Set((node?.inputRefs||[]).filter(ref=>ref.type==='artifact'&&checksPhase(ref))
  .map(ref=>JSON.stringify([ref.nodeId,ref.key])))
 // Never derive received files from a producer's latest outputs, candidate
 // dependencies, conversation, or a previous execution's saved binding.
 if(!attempt||state?.binding&&state.binding.attempt!==attempt||
    !Array.isArray(state?.boundInputs))return {attempt,phase:state?.phase,recorded:false,files:[]}
 const bindingKey=digestId.test(state.binding?.key)?state.binding.key:null
 const snapshot=state.handoffSnapshot
 if(snapshot&&(snapshot.version!==1||!bindingKey||snapshot.bindingKey!==bindingKey||!Array.isArray(snapshot.inputs)))
  return {attempt,phase:state.phase,recorded:false,files:[]}
 const signature=([nodeId,key,file])=>JSON.stringify([nodeId,key,file?.name,file?.relativePath,file?.digest,file?.sourceAttempt,file?.sourcePhase])
 const bound=state.boundInputs.filter(dep=>dep?.role==='upstream')
  .flatMap(dep=>(dep.artifacts||[]).filter(file=>file&&declared.has(JSON.stringify([dep.nodeId,file.artifactKey])))
    .map(file=>signature([dep.nodeId,file.artifactKey,file])))
 if(snapshot){
  const observed=snapshot.inputs.filter(input=>input&&declared.has(JSON.stringify([input.nodeId,input.key])))
   .flatMap(input=>(Array.isArray(input.files)?input.files:[]).map(file=>signature([input.nodeId,input.key,file])))
  if(JSON.stringify(observed.sort())!==JSON.stringify(bound.sort()))return {attempt,phase:state.phase,recorded:false,files:[]}
 }
 const dependencies=state.boundInputs
 const selected=new Map()
 for(const dep of dependencies){
  if(dep?.role!=='upstream'||!Array.isArray(dep.artifacts))continue
  for(const file of dep.artifacts){
   if(!file||!declared.has(JSON.stringify([dep.nodeId,file.artifactKey]))||
      !digestId.test(file.digest)||file.manifestPath&&file.relativePath===file.manifestPath)continue
   const name=labelOf(file.relativePath)||labelOf(file.name)
   if(!name)continue
   const sourceAttempt=attemptOf(file.sourceAttempt)??attemptOf(dep.attempt)
   if(!sourceAttempt)continue
   const sourcePhase=labelOf(file.sourcePhase)||labelOf(dep.phase)
   const id=JSON.stringify([dep.nodeId,file.artifactKey,sourceAttempt,sourcePhase,name,file.digest])
   selected.set(id,{id,name,digest:file.digest,source:labelOf(dep.name)||'上游节点',
    sourceAttempt,sourcePhase,binary:Boolean(file.byteDigest)})
  }
 }
 return {attempt,phase:state.phase,bindingKey,recorded:true,files:[...selected.values()]}
}
