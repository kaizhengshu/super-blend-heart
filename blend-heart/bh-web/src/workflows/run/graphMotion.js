// A dispatcher intent, queue entry or unknown receipt can all carry the
// outer "running" status. Only animate a confirmed, bound execution.
export function graphRunning(run,node,stale=false){
 const state=run.nodes?.[node?.id]
 const execution=state?.execution
 return !stale&&run.status!=='done'&&run.status!=='stopped'&&
   state?.status==='running'&&execution?.stage==='running'&&!!execution.runId&&!execution.manualCheck
}

// Motion leads into the node that has started; it must not suggest that
// an executing node has already sent a result on to its successors.
export function graphEdgeTone(run,edge,stale=false){
 if(edge.repeat)return 'back'
 const finished=n=>['done','skipped'].includes(run.nodes?.[n?.id]?.status)
 const ready=edge.join?edge.join.every(finished):finished(edge.from)
 if(!ready)return ''
 if((edge.destinations||[edge.to]).some(n=>graphRunning(run,n,stale)))return 'live'
 return 'ok'
}
