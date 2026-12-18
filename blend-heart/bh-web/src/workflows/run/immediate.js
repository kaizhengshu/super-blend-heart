import {isClosed,nodeById,nodesOf,stateText} from '../present.js'

export const resultLabels={accepted:'新增受理',skipped:'跳过',unknown:'待核对',queued:'排队中',failed:'派工失败'}

function outcome(before,state) {
  if(!state)return 'unknown'
  const stage=state.execution?.stage
  if(stage==='unknown'||stage==='intent')return 'unknown'
  if(stage==='failed'||state.status==='failed')return 'failed'
  if(stage==='queued')return 'queued'
  // Preflight may withdraw an attempt after the counter has advanced.
  if(['pending','waiting','blocked','skipped'].includes(state.status)||state.attempt===before?.attempt)return 'skipped'
  return state.attempt>before?.attempt&&state.execution?.runId?'accepted':'unknown'
}

const explanation={
  accepted:'已绑定执行记录',skipped:'启动条件已变化',unknown:'尚未确认受理，请核对执行现场',
  queued:'等待执行名额',failed:'执行器未接受任务',
}

// This receipt belongs to the command response, not to a later poll. A later
// wake or a newly approved task must never inflate the submitted selection.
export function immediateReceipt(before,after,command) {
  const selected=command.nodeId?[command.nodeId]:command.selected
  const counts={}
  const rows=selected.map(id=>{
    const state=after?.id===before.id?after.nodes?.[id]:null
    const kind=outcome(before.nodes[id],state)
    counts[kind]=(counts[kind]||0)+1
    const reason=kind==='accepted'?explanation.accepted:state?.reason||explanation[kind]
    return {id,name:nodeById(before,id)?.name||id,kind,reason}
  })
  return {rows,counts}
}

// Controls stay authoritative. Explain the first active dependency only when
// a task could need early execution, keeping ordinary runs and approvals quiet.
export function advanceBlocker(run) {
  if(!run||run.paused||run.status==='paused'||isClosed(run)||run.delivery?.status||run.controls?.advance?.length)return null
  const open=n=>!['done','skipped'].includes(run.nodes[n.id]?.status)
  const group=run.template.steps.find(step=>step.nodes.some(open))
  if(!group)return null
  const active=group.nodes.filter(open)
  for(const node of active){
    const id=node.id
    const schedule=run.schedules?.find(s=>s.nodeId===id&&['conflict','pending'].includes(s.status))
    if(schedule)return {id,reason:schedule.error||'定时设置待同步',schedule:true}
    const state=run.nodes[id]
    if(state.status==='blocked')return {id,reason:state.reason||node.name+' 未满足启动条件'}
  }
  if(!nodesOf(run.template).some(n=>open(n)&&n.window&&['pending','waiting'].includes(run.nodes[n.id].status)))return null
  const conflict=run.conflicts?.[0]?.entries?.[0]?.nodeId
  if(conflict)return {id:conflict,reason:'请先核对并行交接差异'}
  const node=active.find(n=>run.nodes[n.id].status!=='running')||active[0]
  const state=run.nodes[node.id]
  const reason=['waiting','pending'].includes(state.status)?'启动条件待核对':stateText(state,node)
  return {id:node.id,reason:node.name+' '+reason}
}
