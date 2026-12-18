import {pick} from './definition.mjs'

// Only fields needed to render/search the overview. Full detail, outputs,
// and scheduled/task tabs continue to use the existing records.
export function listNode(state){
 return {...pick(state,['id','status','dueAt']),...(state.decision&&{decision:true})}
}

export function listRun(run){
 const reconciliations=Object.entries(run.controls.nodes)
   .filter(([,actions])=>actions.includes('reconcile'))
   .map(([id])=>[id,['reconcile']])
 return {
  ...pick(run,['id','title','status','createdAt','updatedAt']),
  template:{name:run.template.name,steps:run.template.steps.map(step=>({nodes:step.nodes.map(node=>pick(node,['id','name']))}))},
  inputs:pick(run.inputs,['requirement','requestId','systemIds']),
  nodes:Object.fromEntries(Object.values(run.nodes).map(node=>[node.id,listNode(node)])),
  ...(run.schedules?.length&&{schedules:run.schedules.filter(row=>['conflict','pending'].includes(row.status))
    .map(row=>pick(row,['nodeId','status']))}),
  ...(run.delivery?.status==='pending'&&{delivery:{status:'pending'}}),
  controls:{nodes:Object.fromEntries(reconciliations)}
 }
}
