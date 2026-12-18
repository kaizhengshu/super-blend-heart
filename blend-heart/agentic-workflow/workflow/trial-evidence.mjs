import {digest} from './data.mjs'

// For isolated topology exercises only. Never called from execution or delivery.
export function trialEvidence(node,phase){
  const slots=node.artifactOutputs||[]
  const stageSlots=slots.filter(slot=>slot.phase===phase)
  const report=stageSlots.find(slot=>slot.kind==='report')
  const sample={name:report?.relativePath||node.expected||'样例',digest:digest('isolated'),size:8}
  const topicSample=path=>({...sample,digest:digest(['isolated-topic',path]),origin:'topic',relativePath:path,name:path})
  const observedTopicFiles=Object.fromEntries(slots.filter(slot=>slot.kind==='topic')
    .map(slot=>[slot.relativePath,topicSample(slot.relativePath).digest]))
  return {
    ...(node.documentRule&&{program:{status:"passed",rule:node.documentRule,reason:"隔离样本"}}),
    ...(node.minCases&&{program:{status:'passed',minimum:node.minCases,count:node.minCases,reason:'隔离样本'}}),
    ...(node.loop?.judge==='program'&&{loopCheck:{status:'passed',minimum:node.loop.minimum,reason:'隔离试跑'}}),
    ...(Object.keys(observedTopicFiles).length&&{observedTopicFiles}),
    artifacts:[sample,...(node.sharedFiles||[]).map(topicSample),
      ...[...new Set(stageSlots.filter(slot=>slot.kind==='topic').map(slot=>slot.relativePath))].map(topicSample)]
  }
}
