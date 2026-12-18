import {existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {ensure,id,readJson,saveJson} from './data.mjs'
import {heldSystems} from './domain/index.mjs'

// The console owns all mutations. Pages, local skills and callbacks go through it.
// Within one run the next command cannot pass a pending save of a dispatch intent.
export function createRepository(state,onSaved,claimLocal,{physicalWriteLeases=false}={}){
  const root=join(state,'instances')
  const pending=new Map()
  const leases=new Map()
  let initialized=false
  function remember(run){
    const held=heldSystems(run,{physicalWriteLeases})
    if(held.length)leases.set(run.id,held)
    else leases.delete(run.id)
  }
  function busy(key){
    if(!initialized){
      for(const id of keys())remember(load(id))
      initialized=true
    }
    return [...leases].filter(([id])=>id!==key).flatMap(([,ids])=>ids)
  }
  const file=key=>join(root,id(key,'实例标识')+'.json')
  function load(key,optional=false){
    const run=readJson(file(key),null)
    ensure(optional||run,'未找到工作流实例',404,'missing_run')
    return run
  }
  let owner
  function assertOwner(){owner?.assertCurrent?.()}
  function save(run){assertOwner();saveJson(file(run.id),run);remember(run);onSaved?.(run)}
  function exclusive(key,fn){
    const prev=pending.get(key)||Promise.resolve()
    const task=prev.catch(()=>{}).then(async()=>{
      if(!claimLocal)return fn()
      const release=claimLocal(join(root,'.admission-owner'))
      ensure(release,'另一个控制台正在处理流程，请稍后刷新',409,'busy')
      try{
        // Other console processes can change the set of held workspaces.
        owner=release
        initialized=false
        leases.clear()
        return await fn()
      }finally{owner=undefined;release()}
    })
    pending.set(key,task)
    return task.finally(()=>{if(pending.get(key)===task)pending.delete(key)})
  }
  function keys(){
    if(!existsSync(root))return []
    return readdirSync(root).filter(x=>/^wf-[0-9a-f]{32}\.json$/.test(x)).map(x=>x.slice(0,-5))
  }
  // Short state transactions share one admission queue, including concurrent
  // launches. Network requests for chat and AI drafting happen outside it.
  return {keys,load,save,busy,assertOwner,exclusive:(_key,fn)=>exclusive('admission',fn)}
}
