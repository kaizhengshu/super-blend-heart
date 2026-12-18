// Count only distinct accepted dispatches. Each planned phase gets its own
// initial execution. Polls, evidence checks and transport retries cost nothing.
export function dispatchBudget(run,nodeId) {
  const limit=run.executionPolicy?.extraDispatchLimit
  if(!Number.isSafeInteger(limit))return {allowed:true}
  let used=0,repeated=false
  for(const state of Object.values(run.nodes)){
    const phases=new Set(),runs=new Set()
    for(const row of [...state.history,state]){
      const id=row.execution?.runId||row.execution?.unconfirmedRunId
      if(!id||runs.has(id))continue
      runs.add(id)
      if(phases.has(row.phase))used++
      phases.add(row.phase)
    }
    if(state.id===nodeId)repeated=phases.has(state.phase)
  }
  return {limit,used,allowed:!repeated||used<limit}
}
