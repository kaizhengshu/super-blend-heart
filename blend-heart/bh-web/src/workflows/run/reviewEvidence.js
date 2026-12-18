import {handoffSource,outputsOf} from '../shared/artifacts.js'
import {hasCurrentAttempt,nodeById,phases} from '../present.js'

function phaseName(node,phase){
 return phase?(node?.packProfile?.details?.[phase]?.label||phases[phase]||phase):''
}

export function reviewEvidence(run,node){
 if(!run||!node)return null
 const state=run.nodes?.[node.id]
 if(!state)return null
 const outputs=outputsOf(run)
 const records=[]
 const dedupe=new Set()
 function record(scope,item,source){
   const key=[scope,item?.key||source.key].join(':')
   if(dedupe.has(key))return
   dedupe.add(key)
   records.push({key,scope,item,...source})
 }
 const current=hasCurrentAttempt(state)
 const validReceipt=!state.receipt?.binding||
   (state.receipt.binding.attempt===state.attempt&&state.receipt.binding.phase===state.phase)
 for(const item of outputs){
   if(!item.file||item.node.id!==node.id)continue
   const live=current&&validReceipt&&item.attempt===state
   const phase=!item.historical&&item.attempt!==state&&state.phaseSources?.includes(item.attempt.attempt)
   if(!live&&!phase)continue
   record(live?'本次回执':'已交回的前序阶段',item,{
     name:item.name,producer:node.name,attempt:item.attempt.attempt,phase:phaseName(node,item.attempt.phase)
   })
 }
 // Model execution records actually bind these inputs. A human gate uses the
 // dependencies projected by its reviewed run revision, not a frozen worker input.
 const frozen=Array.isArray(state.boundInputs)
 const sources=frozen?state.boundInputs:node.kind==='human'?state.dependencies||[]:[]
 for(const dep of sources){
   if(dep.role!=='upstream')continue
   for(const file of dep.artifacts||[]){
     const producer=nodeById(run,dep.nodeId)
     const item=handoffSource(outputs,dep.nodeId,file,dep.attempt,dep.phase)
     if(item&&records.some(row=>row.item?.key===item.key&&row.slot===file.artifactKey))continue
     dependency(frozen?'实际输入':'本修订上游依据',dep,file,item,producer)
   }
 }
 // A manual gate is not a worker, so strict publication is not implicitly
 // passed to it. Show the nearest completed work's *declared and published*
 // evidence for review, without labelling it as a bound input. One explicit
 // reference level explains exactly which QA/build evidence that work used.
 if(node.kind==='human'&&!frozen){
   const steps=run.template.steps
   const stage=steps.findIndex(step=>step.nodes.some(n=>n.id===node.id))
   for(let i=stage-1;i>=0;i--){
     const states=steps[i].nodes.map(n=>({node:n,state:run.nodes[n.id]}))
     if(states.some(({state})=>!['done','skipped'].includes(state?.status)))break
     const preceding=states.filter(row=>row.node.kind!=='human'&&row.state.status==='done')
     if(!preceding.length)continue
     for(const entry of preceding){
       for(const file of entry.state.publishedArtifacts||[]){
         const dep={nodeId:entry.node.id}
         const item=handoffSource(outputs,dep.nodeId,file)
         if(!records.some(row=>item&&row.item?.key===item.key&&row.slot===file.artifactKey))
           dependency('前序已发布材料',dep,file,item,entry.node)
       }
       for(const dep of entry.state.boundInputs||[]){
         if(dep.role!=='upstream')continue
         for(const file of dep.artifacts||[]){
           const item=handoffSource(outputs,dep.nodeId,file,dep.attempt,dep.phase)
           if(!item||records.some(row=>row.item?.key===item.key&&row.slot===file.artifactKey))continue
           dependency('前序材料引用',dep,file,item,nodeById(run,dep.nodeId))
         }
       }
     }
     break
   }
 }
 function dependency(scope,dep,file,item,producer){
   record(scope,item,{
     key:[dep.nodeId,file.sourceAttempt??dep.attempt,file.sourcePhase??dep.phase,file.digest,file.artifactKey||file.name].join(':'),
     name:file.relativePath||file.name||file.artifactKey||'产物',
     producer:producer?.name||dep.name||dep.nodeId,
     attempt:file.sourceAttempt??dep.attempt,
     phase:phaseName(producer,file.sourcePhase??dep.phase),slot:file.artifactKey
   })
 }
 return {
   round:Number.isInteger(state.round)&&state.round>0?state.round:null,
   attempt:current?state.attempt:null,
   phase:current?phaseName(node,state.phase):'',
   waiting:state.receipt?.reasonCode==='evidence_pending',
   hasReport:records.some(row=>row.scope==='本次回执'&&row.item&&!row.item.missing),
   records,
 }
}

export function createReviewArtifactReader(load,update){
 let active
 function cancel(){
   if(active){active.abort();active=null}
 }
 async function open(row,runId){
   cancel()
   if(!row.item?.file||row.item.missing||row.item.file.byteDigest)return
   const request=new AbortController()
   active=request
   update({key:row.key,loading:true})
   try{
     const value=await load(runId,row.item.file.digest,request.signal)
     if(active!==request)return
     if(typeof value?.content!=='string')throw Error('该产物未返回可读的正文。')
     update({key:row.key,content:value.content})
   }catch(error){
     if(active===request)update({key:row.key,error})
   }finally{if(active===request)active=null}
 }
 return {open,cancel}
}
