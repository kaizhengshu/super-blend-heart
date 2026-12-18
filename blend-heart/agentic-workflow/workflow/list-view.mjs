import {pick} from './definition.mjs'
import {needsReconciliation} from './domain/admission.mjs'

const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
const string=value=>typeof value==='string'
export function canListRun(run,key){
 return record(run)&&run.id===key&&string(run.createdAt)&&string(run.status)&&
  record(run.inputs)&&string(run.inputs.requirement)&&record(run.nodes)&&
  (run.schedules==null||Array.isArray(run.schedules)&&run.schedules.every(record))&&
  record(run.template)&&string(run.template.name)&&Array.isArray(run.template.steps)&&
  run.template.steps.every(step=>Array.isArray(step?.nodes)&&step.nodes.every(node=>string(node?.id)&&
   string(node.name)&&record(run.nodes[node.id])&&run.nodes[node.id].id===node.id))&&
  Object.values(run.nodes).every(node=>record(node)&&string(node.id)&&string(node.status))
}

// Only fields needed to render/search the overview. Full detail, outputs,
// and scheduled/task tabs continue to use the existing records.
export function listNode(state){
 return {...pick(state,['id','status','dueAt']),...(state.decision&&{decision:true})}
}

// The overview exposes one read-side hint, not dispatch permissions.
// Never consult today's environment or a different instance's write state.
export function listControls(run){
 return {actions:[],advance:[],nodes:Object.fromEntries(Object.values(run.nodes)
   .filter(needsReconciliation).map(node=>[node.id,['reconcile']]))}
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
