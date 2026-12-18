import {allNodes} from './definition.mjs'
import {ensure,digest} from './data.mjs'
import {record} from './effects.mjs'
import {frontier} from './domain/snapshot.mjs'

// A workflow owns its windows. The BH schedule is a derived wakeup, never
// permission to dispatch. Detect external edits before touching the projection.
export function syncSchedules(run,adapter,ctx,resolve){
  if(!adapter.syncSchedules)return
  const terminal=['done','stopped'].includes(run.status)
  const rows=terminal?[]:allNodes(run.template).flatMap(node=>{
    const s=run.nodes[node.id]
    if(!node.window||['done','skipped'].includes(s.status))return []
    return [{nodeId:s.id,window:node.window,dueAt:run.paused?undefined:s.dueAt}]
  })
  if(!rows.length&&!run.schedules?.length)return
  let next
  try{
    next=adapter.syncSchedules(run,rows,resolve)
  }catch{
    next=(rows.length?rows:run.schedules).map(row=>({...row,status:'pending',error:'定时任务待同步，请检查目录后重试'}))
  }
  if(digest(run.schedules||[])!==digest(next)){
    run.schedules=next
    record(run,ctx,null,'schedule',next.some(r=>r.status!=='synced')?'定时任务需要核对':'已同步定时任务')
  }
  run.nextWakeAt=next.filter(r=>r.status==='synced'&&r.dueAt).map(r=>r.dueAt).sort()[0]
}

export function reschedule(run,body){
  const {nodeId,resolve,externalWindow}=body
  const conflict=run.schedules?.find(s=>s.nodeId===nodeId&&s.status==='conflict')
  if(resolve||conflict){
    ensure(conflict&&conflict.externalWindow===externalWindow&&['restore','adopt'].includes(resolve),
      '定时侧设置已变化，请选择采纳或恢复',409)
    if(resolve==='restore')return null
  }
  const window=resolve==='adopt'?externalWindow:body.window
  ensure(typeof window==='string','请指定时间段或清除时段')
  return {type:'change',nodeId,patch:{window}}
}

export function nextCheck(run,now){
  const states=Object.values(run.nodes)
  const active=!['stopped','done'].includes(run.status)
  const running=states.some(s=>s.status==='running'&&(s.execution?.runId||active)||s.decision&&active&&!run.paused)
  if(running)return now+1500
  if(run.delivery?.status==='pending'||run.notificationError||run.schedules?.some(s=>s.status==='pending'))return now+15000
  if(['done','stopped'].includes(run.status)||run.paused)return Infinity
  const current=frontier(run)
  if(!run.conflicts.length&&current?.nodes.some(n=>['pending','blocked'].includes(run.nodes[n.id].status)))return now+4000
  return run.nextWakeAt?Math.max(now+1000,Date.parse(run.nextWakeAt)):Infinity
}
