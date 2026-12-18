import { event, restart, settled } from './snapshot.mjs'
import { assert, nonempty } from './template.mjs'

function compare(run,group) {
  const byKey=new Map()
  for(const node of group.nodes) {
    const state=run.nodes[node.id]
    if(state.status!=='done')continue
    for(const key of node.agreements||[]){
      const entries=byKey.get(key)||[]
      entries.push({nodeId:node.id,value:state.receipt?.fields?.[key]})
      byKey.set(key,entries)
    }
  }
  return Array.from(byKey,([key,entries])=>({key,entries}))
    .filter(({entries})=>entries.some(e=>e.value!==entries[0].value))
}

export function refreshConflicts(run,ctx) {
  for(const group of run.template.steps){
    if(!group.nodes.every(n=>settled(run.nodes[n.id])))break
    if(group.nodes.length<2)continue
    const conflicts=compare(run,group)
    if(conflicts.length) {
      if(!run.conflicts.length) event(run,ctx,'conflict',null,'并行交接不一致，请核对各分支依据',{conflicts})
      run.conflicts=conflicts
      return
    }
  }
  run.conflicts=[]
}

export function resolve(run,state,ctx,note) {
  assert(nonempty(note),'请说明采用这份结果的依据')
  const redo=new Set()
  const agreements=[]
  for(const {key,entries} of run.conflicts) {
    const chosen=entries.find(entry=>entry.nodeId===state.id)
    if(!chosen)continue
    agreements.push(key+' = '+chosen.value)
    for(const e of entries)if(e.value!==chosen.value)redo.add(e.nodeId)
  }
  const instruction=note+'。交接约定：'+agreements.join('，')
  for(const id of redo)restart(run.nodes[id],ctx,{note:instruction})
  event(run,ctx,'resolve',state,instruction,{selected:[...redo]})
}
