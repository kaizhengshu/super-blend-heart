import {manifestLimit} from './domain/artifact-protocol.mjs'
import {digest} from './data.mjs'

// For isolated topology exercises only. Never called from execution or delivery.
export function trialEvidence(node,phase){
  const slots=node.artifactOutputs||[]
  const stageSlots=slots.filter(slot=>slot.phase===phase)
  const report=stageSlots.find(slot=>slot.kind==='report')
  const sample={name:report?.relativePath||node.expected||'样例',digest:digest('isolated'),size:8}
  const topicSample=path=>({...sample,digest:digest(['isolated-topic',path]),origin:'topic',relativePath:path,name:path})
  const syntheticFiles=slot=>slot.kind==='manifest'?Array.from({length:Math.min(manifestLimit(slot),2)},
    (_,index)=>slot.scope+'/结构样例-'+slots.indexOf(slot)+'-'+index+'.md'):[]
  const topicPaths=values=>values.filter(slot=>slot.kind!=='report').flatMap(slot=>[slot.relativePath,...syntheticFiles(slot)])
  const manifestSelections=Object.fromEntries(stageSlots.filter(s=>s.kind==='manifest').map(s=>[s.key,syntheticFiles(s)]))
  const observedTopicFiles=Object.fromEntries(topicPaths(slots).map(path=>[path,topicSample(path).digest]))
  return {
    ...(node.documentRule&&{program:{status:"passed",rule:node.documentRule,reason:"隔离样本"}}),
    ...(node.minCases&&{program:{status:'passed',minimum:node.minCases,count:node.minCases,reason:'隔离样本'}}),
    ...(node.loop?.judge==='program'&&{loopCheck:{status:'passed',minimum:node.loop.minimum,reason:'隔离试跑'}}),
    ...(Object.keys(observedTopicFiles).length&&{observedTopicFiles}),
    ...(Object.keys(manifestSelections).length&&{manifestSelections}),
    artifacts:[sample,...(node.sharedFiles||[]).map(topicSample),
      ...[...new Set(topicPaths(stageSlots))].map(topicSample)]
  }
}
