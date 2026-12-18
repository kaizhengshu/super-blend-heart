import { nodeOf } from './template.mjs'
import { rejectedCheck } from './loop.mjs'
import { event, setState, restart } from './snapshot.mjs'
import { acceptResult } from './review.mjs'
import {markUnverified} from './changes.mjs'
import { matches, receiptIssue, inputBasis } from './evidence.mjs'
import { reconcile } from './admission.mjs'

export function receive(run,{nodeId,receipt},ctx) {
  const state=run.nodes[nodeId]
  if(!matches(state,receipt))return
  if(run.status==='stopped'){
    if(state.execution?.runId){
      state.lateReceipt=structuredClone(receipt)
      reconcile(run,state,ctx,'流程终止后已核对在途跑次，保留记录，不再推进')
    }
    return
  }
  const node=nodeOf(run,nodeId)
  if(receipt.program)event(run,ctx,'program',state,receipt.program.reason,{program:receipt.program})
  const issue=receiptIssue(node,receipt,state)
  state.receipt=structuredClone(receipt)
  if(!issue&&receipt.outcome==='question'){
    state.review='question'
    setState(state,'review',receipt.summary)
    event(run,ctx,'question',state,receipt.summary)
    return
  }
  if(!issue&&receipt.outcome==='reject'&&node.loop&&!node.loop.judge)return rejectedCheck(run,state,ctx)
  if(issue || receipt.outcome!=='pass') {
    setState(state,'failed',issue||receipt.summary)
    event(run,ctx,'failure',state,state.reason)
    const repairable=node.minCases?receipt.program?.minimum===node.minCases:
      node.documentRule&&node.documentRule!=='noDifferences'&&receipt.program?.rule===node.documentRule
    if(repairable&&receipt.outcome==='pass'&&receipt.program?.status==='rejected'&&
       !receipt.verificationIssue&&receipt.completed===true&&
       !receipt.blockedReason&&!receipt.openQuestion&&receipt.artifacts?.length){
      const used=state.history.filter(row=>row.round===state.round&&row.autoRepair).length
      if(used<node.repairLimit){
        state.autoRepair=true
        event(run,ctx,'repair',state,'程序验收返工 '+(used+1)+' / '+node.repairLimit)
        restart(state,ctx,{note:'上次程序验收未通过，按原要求重新提交完整结果。'+receipt.program.reason})
      }
    }
    return
  }
  if(state.inputBasis&&state.boundInputs&&state.inputBasis!==inputBasis(run,node)){
    state.lateInputChange=true
    markUnverified(state,ctx,'执行期间上游依据发生变化，核对本次输入后再验收或补跑')
    event(run,ctx,'input-change',state,state.reason)
    return
  }
  acceptResult(run,state,ctx)
}
