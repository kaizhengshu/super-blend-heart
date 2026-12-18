// Transport-level backoff is handled by the provider. This guard concerns a
// second dispatch of the entire job, which can repeat external side effects.
export function canRedispatch(run,job){
  if(!job||job.enabled===false||run.workflow||run.cancelRequestedAt||run.retried)return false
  if(!['error','failed','timeout','orphan_failed','opencode_disconnected'].includes(run.status))return false
  if(run.sessionId||run.executionResult||run.effectBoundary)return false
  // Legacy tasks have no durable pre-dispatch evidence.
  return run.dispatchPolicy===2
}
