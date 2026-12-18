import {selectedInputs} from './dependencies.mjs'
import { bind } from './evidence.mjs'
import { requestReview } from './review.mjs'
import { inspectReuse } from './loop.mjs'
import { event, frontier, setState } from './snapshot.mjs'
import { assert } from './template.mjs'
import { available, missingCheck, slots, windowAt } from './admission.mjs'

export function eligible(run,ctx) {
  const group=frontier(run)
  if(!group||run.paused||run.conflicts.length)return {individual:[],advance:[]}
  const claim=slots(group,run,ctx)
  // Before dispatch the operator may choose either writer. A single batch
  // takes at most one of them, in template order.
  const candidates=group.nodes.filter(n=>n.kind!=='human'&&available(run.nodes[n.id])
    &&!selectedInputs(run,n).issue&&!missingCheck(n,ctx)&&claim(n,false))
  return {individual:candidates.map(n=>n.id),advance:candidates.filter(n=>claim(n)).map(n=>n.id)}
}

function hold(run,ctx,state,status,reason,due) {
  if(state.status===status && state.reason===reason && state.dueAt===due)return
  setState(state,status,reason)
  if(due)state.dueAt=due
  event(run,ctx,status,state,reason)
}

function start(run,ctx,node,state) {
  state.attempt++
  if(state.nextRound){
    state.round=state.nextRound
    delete state.nextRound
  }
  setState(state,'running')
  bind(run,node,state)
  event(run,ctx,'dispatch',state,'等待派工')
}

export function schedule(run,ctx,selected) {
  if(!run.paused&&!run.conflicts.length&&!selected)inspectReuse(run,ctx)
  const group=frontier(run)
  if(!group || run.paused||run.conflicts.length)return
  const claim=slots(group,run,ctx)
  if(selected)assert(Array.isArray(selected)&&selected.length>0&&
    selected.every(id=>group.nodes.some(n=>n.id===id)),'立即执行名单已变化，请刷新后重试')
  for(const node of group.nodes) {
    const state=run.nodes[node.id]
    if(!available(state)||selected&&!selected.includes(node.id)) continue
    if(node.kind==='human'){
      if(!selected) {
        state.attempt++
        requestReview(run,state,ctx,'human')
      }
      continue
    }
    const missing=selectedInputs(run,node).issue||missingCheck(node,ctx)
    if(missing){
      hold(run,ctx,state,'blocked','缺少运行条件：'+missing)
      continue
    }
    const window=windowAt(node.window,ctx.now)
    if(state.dueAt && Date.parse(ctx.now)>=Date.parse(state.dueAt)+window.duration)
      event(run,ctx,'missed-window',state,'已错过启动窗口，等待下一次开放',{dueAt:state.dueAt})
    if(!selected && !window.open){
      hold(run,ctx,state,'waiting','等待启动窗口',window.next)
      continue
    }
    if(!claim(node)){
      hold(run,ctx,state,'blocked','工作区正在写入，等待前一项完成')
      continue
    }
    if(selected){
      state.immediate=true
      event(run,ctx,'immediate',state,'本次立即执行，原计划保留')
    }
    start(run,ctx,node,state)
  }
}
