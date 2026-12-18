// Reconstruct only the chain of answers and technical retries leading to
// this attempt. A new business round, phase or revised scope starts clean.
export function feedback(state) {
  let current=state
  const answers=[],notes=[]
  for(let i=(state.history||[]).length-1;i>=0;i--){
    const prior=state.history[i]
    if(prior.attempt!==current.attempt-1||prior.round!==state.round||prior.phase!==state.phase)break
    if(current.retryOf===prior.attempt){
      if(current.note)notes.unshift(current.note)
    }else if(current.note&&prior.receipt?.outcome==='question'){
      answers.unshift({attempt:prior.attempt,question:prior.receipt.summary,answer:current.note})
    }else break
    current=prior
  }
  if(current.note)notes.unshift(current.note)
  return {answers,feedback:notes.join('\n')||undefined}
}
