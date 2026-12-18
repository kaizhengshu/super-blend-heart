import { allNodes } from './definition.mjs'
import { digest } from './data.mjs'
import { isWorkspaceWriteWait, windowAt } from './domain/admission.mjs'

export function record(run,ctx,nodeId,type,message){
  run.revision++
  run.updatedAt=ctx.now
  run.events.push({at:ctx.now,type,message,...(nodeId&&{nodeId})})
}

// The cursor acknowledges delivery, not resolution. Rebuild the outstanding
// wait from the append-only log so old instances and restarts use the same
// message key. A preflight miss has no old dueAt, unlike a scheduler miss.
function missedWindows(run,waiting){
  const reminders=[]
  for(let i=run.events.length-1;i>=0&&waiting.size;i--){
    const event=run.events[i],node=waiting.get(event.nodeId)
    if(!node)continue
    if(event.type==='blocked'||event.type==='dispatch'||event.changes?.window){
      waiting.delete(node.id)
      continue
    }
    if(event.type!=='missed-window')continue
    waiting.delete(node.id)
    const state=run.nodes[node.id]
    if(event.attempt!==state.attempt||!Number.isFinite(Date.parse(event.at)))continue
    if(windowAt(node.window,event.at).next!==state.dueAt)continue
    reminders.push({title:'错过启动窗口',nodeId:event.nodeId,reason:event.message,identity:i,
      missedWindow:{nodeName:node.name,dueAt:state.dueAt}})
  }
  return reminders.reverse()
}

function notices(run){
  const tasks=[]
  if(run.status!=='stopped'){
    const waiting=new Map()
    for(const node of allNodes(run.template)){
      const s=run.nodes[node.id]
      if(s.status==='waiting'&&s.dueAt&&node.window)waiting.set(node.id,node)
      const pending=s.execution?.stage==='unknown'||['review','blocked','failed','unverified'].includes(s.status)
      if(!pending||s.decision||isWorkspaceWriteWait(s.reason))continue
      tasks.push({nodeId:s.id,attempt:s.attempt,reason:s.reason||'等待处理',review:s.review,title:node.name})
    }
    for(const conflict of run.conflicts){
      tasks.push({title:'请核对交接差异',nodeId:conflict.entries[0].nodeId,
        reason:'并行节点对「'+conflict.key+'」给出了不同结果',identity:digest(conflict)})
    }
    if(run.delivery?.status==='incomplete')tasks.push({title:'请核对交付依据',nodeId:run.delivery.nodeId,reason:run.delivery.error})
    if(run.delivery?.status==='pending')tasks.push({title:'交付归档未完成',reason:run.delivery.error})
    for(const task of run.schedules||[])if(task.status!=='synced'){
      tasks.push({title:'请核对执行时间',nodeId:task.nodeId,reason:task.error})
    }
    tasks.push(...missedWindows(run,waiting))
  }
  return tasks
}

export function publishNotices(run,adapter){
  if(!adapter.notify)return
  const previous=new Set(run.notified||[])
  const keys=[]
  let error
  for(const item of notices(run)){
    // Keep display details out of the original key used by older BH messages.
    const {missedWindow,...task}=item
    const key=digest([run.id,task])
    // Older snapshots may have cleared run.notified on the following tick
    // despite a successful write. Restore the association without resending.
    const delivered=missedWindow&&task.identity<(run.noticeCursor||0)
    if(!previous.has(key)&&!delivered)try{
      adapter.notify({...item,key,runId:run.id,revision:run.revision,template:run.template.name})
    }catch(e){error=e.message;continue}
    keys.push(key)
  }
  run.notified=keys
  if(error)run.notificationError=error
  else {
    delete run.notificationError
    run.noticeCursor=run.events.length
  }
}

// The manifest is the commit marker. A failed publication can be retried after
// a restart without launching any more nodes or requesting another approval.
export function publishDelivery(run,ctx,delivery){
  if(run.paused||run.status==='stopped')return
  if(run.status!=='done'&&!['pending','incomplete'].includes(run.delivery?.status))return
  if(run.delivery?.status==='published')return
  const ready=structuredClone(run)
  ready.status='done'
  ready.delivery={status:'published',at:ctx.now}
  record(ready,ctx,null,'delivered','交付资料已归档')
  try{
    delivery.archive(ready)
    Object.assign(run,ready)
  }catch(e){
    if(e.code==='evidence_invalid'){
      const changed=run.delivery?.error!==e.message
      run.status='blocked'
      run.delivery={status:'incomplete',nodeId:e.nodeId,error:e.message}
      if(changed)record(run,ctx,e.nodeId,'evidence-invalid',e.message)
      return
    }
    const error=e.code&&e.name!=='WorkflowError'?'无法写入交付目录，请检查可用空间及写入权限':e.message
    const changed=run.delivery?.error!==error
    run.status='blocked'
    run.delivery={status:'pending',error}
    if(changed)record(run,ctx,null,'archive-failed',error)
  }
}
