import {join} from 'node:path'
import {readJson,saveJson,digest,ensure} from '../../../agentic-workflow/workflow/data.mjs'
import {nextCheck} from '../../../agentic-workflow/workflow/scheduling.mjs'

// A batch wake contains no prompt, credentials or executable. A stale wake
// can only ask the workflow service to re-read the latest version.
export function syncBatchWake(root,run,rows,resolution){
  const file=join(root,'control/batch/workflow-wakes',run.id+'.json')
  const current=readJson(file,null)
  const last=new Map((run.schedules||[]).map(s=>[s.nodeId,s]))
  const next=rows.map(row=>{
    const prior=last.get(row.nodeId)
    const actual=current?.jobs?.find(j=>j.nodeId===row.nodeId)
    const mapped={...row,id:'wake-'+digest([run.id,row.nodeId]).slice(0,28)}
    if(prior&&actual&&actual.window!==row.window&&
        (prior.status==='conflict'||actual.window!==prior.window)){
      const overwrite=resolution?.nodeId===row.nodeId&&resolution.resolve==='restore'&&
        resolution.externalWindow===actual.window
      if(!overwrite)return {...mapped,status:'conflict',externalWindow:actual.window,error:'定时侧时段已变更，请采纳或恢复流程设置'}
    }
    return {...mapped,status:'synced'}
  })
  const jobs=next.map(row=>({id:row.id,nodeId:row.nodeId,window:row.externalWindow??row.window,
    ...(row.status==='synced'&&row.dueAt&&{runAt:row.dueAt})}))
  const data={source:'workflow',runId:run.id,jobs}
  if(digest(current)!==digest(data)){
    saveJson(file,data)
    ensure(digest(readJson(file))===digest(data),'定时任务回读不一致')
  }
  return next
}

// The regular BH scheduler calls wake() as a fallback. A single short-lived
// timer also handles off-cycle due times and polls only in-flight executions.
export function createWakeQueue(log){
  const active=new Map()
  const checking=new Set()
  let timer,next=Infinity,tick
  function arm(){
    let due=Infinity
    for(const [id,entry] of active)if(!checking.has(id))due=Math.min(due,entry.at)
    if(next===due)return
    next=due
    clearTimeout(timer)
    if(!Number.isFinite(due))return
    timer=setTimeout(()=>{next=Infinity;void wake(false)},Math.max(5,Math.min(2147483647,due-Date.now())))
    timer.unref()
  }
  function observe(run){
    if(!tick)return
    const at=nextCheck(run,Date.now())
    if(Number.isFinite(at)||run.schedules?.length)active.set(run.id,{at})
    else active.delete(run.id)
    arm()
  }
  async function check(id){
    if(checking.has(id))return
    checking.add(id)
    active.delete(id)
    try{observe(await tick(id))}
    catch(e){log('error','workflow',id+' · '+e.message);active.set(id,{at:Date.now()+30000})}
    finally{checking.delete(id);arm()}
  }
  async function wake(all=true){
    const now=Date.now()
    // A concurrent wake may already have consumed or replaced this entry
    // while an earlier check was awaited. Only act on the same observation.
    for(const [key,entry] of [...active])if((all||entry.at<=now)&&active.get(key)===entry)await check(key)
    arm()
  }
  async function start(service){
    tick=service.tick
    for(const run of service.recover())if(run.status!=='done'||run.delivery?.status!=='published'||run.schedules?.length){
      active.set(run.id,{at:Date.now()})
    }
    arm()
  }
  return {start,observe,wake}
}
