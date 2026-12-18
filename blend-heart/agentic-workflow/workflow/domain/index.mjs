// The workflow domain owns no clock, job, file or model. The host persists the returned snapshot.
import { assert, validateTemplate, safeId, stagedPack } from './template.mjs'
import { terminal, finish, validTime } from './snapshot.mjs'
import { schedule } from './schedule.mjs'
import { setupLoops,receiveImpact } from './loop.mjs'
import { refreshConflicts } from './join.mjs'
import { receive } from './receipt.mjs'
import { receiveDecision } from './review.mjs'

import { act, controls } from './actions.mjs'
export { validateTemplate, controls }
export { nodeDependencies } from './dependencies.mjs'
export { affected } from './changes.mjs'
export { writeScope, heldSystems, preflight, workspaceLeaseOf } from './admission.mjs'

export function createRun({id,template,inputs,now}) {
  assert(safeId(id),'流程实例标识无效')
  validTime(now)
  validateTemplate(template,{runtime:true})
  const run=structuredClone({
    id,template,inputs,revision:1,status:'pending',createdAt:now,updatedAt:now,
    paused:false,events:[],conflicts:[],
    nodes:Object.fromEntries(template.steps.flatMap(s=>s.nodes).map(n=>[n.id,{
      id:n.id,status:'pending',attempt:0,history:[],...(stagedPack(n)&&{phase:'design'}),
    }])),
  })
  setupLoops(run)
  return run
}

export function transition(previous,command,ctx) {
  validTime(ctx?.now)
  const run=structuredClone(previous)
  const {type}=command
  const before=run.events.length
  if(type==='tick'){
    if(!terminal(run))schedule(run,ctx)
  }else if(type==='receipt'){
    if(run.status!=='done')receive(run,command,ctx)
  }else if(type==='decision'){
    if(terminal(run))return run
    if(run.nodes[command.nodeId]?.decision?.kind==='impact')receiveImpact(run,command,ctx)
    else receiveDecision(run,command,ctx)
  }else act(run,command,ctx)
  if(run.events.length!==before){
    refreshConflicts(run,ctx)
    finish(run,ctx)
  }
  return run
}
