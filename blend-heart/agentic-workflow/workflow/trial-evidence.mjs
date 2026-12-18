import {digest} from './data.mjs'

// For isolated topology exercises only. Never called from execution or delivery.
export function trialEvidence(node){
  const sample={name:node.expected||'样例',digest:digest('isolated'),size:8}
  return {
    ...(node.documentRule&&{program:{status:"passed",rule:node.documentRule,reason:"隔离样本"}}),
    ...(node.minCases&&{program:{status:'passed',minimum:node.minCases,count:node.minCases,reason:'隔离样本'}}),
    ...(node.loop?.judge==='program'&&{loopCheck:{status:'passed',minimum:node.loop.minimum,reason:'隔离试跑'}}),
    artifacts:[sample,...(node.sharedFiles||[]).map(relativePath=>({
      ...sample,origin:'topic',relativePath,name:relativePath
    }))]
  }
}
