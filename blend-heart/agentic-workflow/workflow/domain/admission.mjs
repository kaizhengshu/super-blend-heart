import { event, finish, frontier, restart, setState, terminal, validTime } from './snapshot.mjs'
import { nodeOf } from './template.mjs'

const minute=60_000, day=24*60
const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3,5))

// UTC+8 arithmetic avoids depending on the timezone of a worker or browser.
// A window is a start condition. It never stops an in-flight execution.
export function windowAt(window,time) {
  if(!window)return {open:true}
  const instant=Date.parse(time)
  const now=(Math.floor(instant/minute)+8*60)%day
  const begin=minutes(window.slice(0,5)),end=minutes(window.slice(6))
  const duration=(end-begin+day)%day
  const elapsed=(now-begin+day)%day
  return {
    open:elapsed<duration,
    duration:duration*minute,
    next:new Date((Math.floor(instant/minute)+day-elapsed)*minute).toISOString(),
  }
}

export const available=state=>['pending','waiting','blocked'].includes(state.status)
export function missingCheck(node,ctx) {
  if(node.kind!=='human'&&ctx.adapterReady===false)return '未连接执行器'
  if(ctx.scheduleHolds?.includes(node.id))return '定时任务待核对'
  const checks=ctx.checks?.byNode?.[node.id]||ctx.checks||{}
  if(checks.blocked)return checks.blocked
  const key=node.requires?.find(key=>!Object.hasOwn(checks,key)||checks[key]!==true)
  return key&&(ctx.checks?.labels?.[key]||key)
}

// One writer per system at a time. The host supplies extra held resources
// when independent runs share a workspace. Unspecified writes are exclusive.
export function writeScope(run,id) {
  return scopeFor(run,nodeOf(run,id))
}

function scopeFor(run,node) {
  if(!node.writes||node.kind==='human')return []
  if(node.systemId)return [node.systemId]
  return run.inputs.systemIds?.length?[...new Set(run.inputs.systemIds)]:['*']
}

export function slots(group,run,ctx,exclude) {
  const busy=new Set(ctx.busySystems||[])
  for(const n of group.nodes)if(n.id!==exclude&&run.nodes[n.id].status==='running')
    scopeFor(run,n).forEach(id=>busy.add(id))
  return (node,reserve=true)=>{
    const scope=scopeFor(run,node)
    if(scope.some(id=>busy.has('*')||busy.has(id)||(id==='*'&&busy.size)))return false
    if(reserve)scope.forEach(id=>busy.add(id))
    return true
  }
}

export function outstanding(state) {
  if(state.status!=='running')return false
  const execution=state.execution
  return !!execution?.runId || ['intent','unknown','running'].includes(execution?.stage)
}

export function heldSystems(run){
  const held=new Set()
  for(const state of Object.values(run.nodes)) {
    if(outstanding(state))for(const id of writeScope(run,state.id))held.add(id)
  }
  return [...held]
}

// This is the last check immediately before an adapter records an intent.
// Only a known, unaccepted dispatch may be withdrawn. An uncertain intent
// must be reconciled first, even if its window has already closed.
export function preflight(current,nodeId,ctx){
  validTime(ctx?.now)
  const node=nodeOf(current,nodeId), prior=current.nodes[nodeId]
  const hold=reason=>({run:current,ready:false,reason})
  if(prior.status!=='running'||!prior.binding||terminal(current))return hold('当前节点不可派工')
  if(outstanding(prior))return hold('已有派工意图或跑次，等待核对')
  const group=frontier(current)
  const window=windowAt(node.window,ctx.now)
  const missing=missingCheck(node,ctx)
  let reason,status='blocked'
  if(current.paused){
    reason='已暂停新派工'
    status='pending'
  }else if(current.conflicts.length||!group?.nodes.includes(node)){
    reason='上游尚未就绪'
  }else if(missing){
    reason='缺少运行条件：'+missing
  }else if(!window.open&&!prior.immediate){
    reason='等待启动窗口'
    status='waiting'
  }else if(!slots(group,current,ctx,nodeId)(node)){
    reason='工作区正在写入，等待前一项完成'
  }else return {run:current,ready:true,reason:''}
  const run=structuredClone(current),state=run.nodes[nodeId]
  event(run,ctx,'withdraw',state,reason)
  restart(state,ctx,{note:state.note,continueSession:true})
  setState(state,status,reason)
  if(status==='waiting'){
    state.dueAt=window.next
    event(run,ctx,'missed-window',state,'排队期间已错过启动窗口，等待下一次开放')
  }
  finish(run,ctx)
  return {run,ready:false,reason}
}

export function needsReconciliation(state){
  return state.status==='running'&&(!state.execution?.runId||state.execution?.manualCheck===true)&&['unknown','intent'].includes(state.execution?.stage)
}

export function reconcile(run,state,ctx,reason){
  const priorStage=state.execution.stage
  state.execution.stage='reconciled'
  setState(state,'failed',reason)
  event(run,ctx,'reconciled',state,reason,{priorStage})
}
