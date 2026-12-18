import { receive } from './receipt.mjs'
import { assert, nonempty } from './template.mjs'
import { confirm, requestDecision } from './review.mjs'
import { resolve } from './join.mjs'
import { extend, select } from './loop.mjs'
import { change, verify } from './changes.mjs'
import { reusable } from './evidence.mjs'
import { needsReconciliation, reconcile } from './admission.mjs'
import { eligible, schedule } from './schedule.mjs'
import { event, frontier, restart, terminal, validTime } from './snapshot.mjs'

export function controls(run,ctx){
  validTime(ctx?.now)
  const actions=[],advance=[]
  const nodes=Object.fromEntries(Object.keys(run.nodes).map(id=>[id,[]]))
  for(const state of Object.values(run.nodes))if(needsReconciliation(state))nodes[state.id].push('reconcile')
  if(terminal(run))return {actions,nodes,advance}
  for(const node of frontier(run)?.nodes||[]){
    const s=run.nodes[node.id]
    if(node.kind==='prompt'&&!node.documentRule&&!node.minCases&&!node.writes&&!node.requires?.length&&!node.agreements?.length&&!node.artifactOutputs?.length&&!node.loop&&
       s.execution?.manualCheck&&s.execution.runId&&s.binding?.key===s.execution.key&&
       (needsReconciliation(s)||(s.status==='failed'&&s.execution.stage==='reconciled')))
      nodes[node.id].push('manualPass')
  }
  actions.push(run.paused?'resume':'pause','stop')
  // A change touches the selected node and later groups, never its siblings.
  let laterBlocked=false
  for(const group of [...run.template.steps].reverse()){
    let blocked=false
    for(const node of group.nodes){
      const state=run.nodes[node.id]
      if(state.status==='running'||['selection','limit'].includes(state.review)){
        blocked=true
      }else if(!laterBlocked){
        nodes[state.id].push('change')
        if(state.attempt)nodes[state.id].push('rewind')
      }
    }
    laterBlocked ||= blocked
  }
  // Pausing means no new dispatch, not that a known question must go unanswered.
  // Accept only the current bound question; all other approval/rewind/retry
  // permissions keep their existing rules. A conflict still gates the group.
  if(run.paused&&!run.conflicts.length){
    for(const node of frontier(run)?.nodes||[]){
      const s=run.nodes[node.id]
      if(s.status==='review'&&s.review==='question'&&!s.decision&&s.receipt?.outcome==='question')nodes[node.id].push('answer')
    }
  }
  if(!run.paused){
    const current=eligible(run,ctx)
    advance.push(...current.advance)
    if(advance.length) actions.push('immediate')
    for(const id of current.individual)nodes[id].push('immediate')
    for(const {entries} of run.conflicts) for(const {nodeId} of entries)
      if(!nodes[nodeId].includes('resolve'))nodes[nodeId].push('resolve')
    if(run.conflicts.length)return {actions,nodes,advance}
    for(const n of frontier(run)?.nodes||[]){
      const state=run.nodes[n.id]
      if(state.status==='failed') nodes[n.id].push('retry')
      if(state.status==='unverified'){
        if(reusable(n,state,ctx))nodes[n.id].push('verify')
        nodes[n.id].push('retry')
      }
      if(state.status==='review'&&!state.decision){
        if(state.review==='question')nodes[n.id].push('answer')
        else if(state.review==='limit')nodes[n.id].push('extend')
        else if(state.review==='selection')nodes[n.id].push('select')
        else if(state.reviewIssue){
          if(state.reviewIssue.verdict==='unknown')nodes[n.id].push('recheck')
          if(state.reviewIssue.takeover)nodes[n.id].push('approve')
          if(state.review!=='loop'||state.reviewIssue.takeover)nodes[n.id].push('reject')
        }else nodes[n.id].push('approve','reject')
      }
    }
  }
  return {actions,nodes,advance}
}

export function act(run,cmd,ctx){
  const {type,nodeId,note,revision}=cmd
  if(revision!==undefined) assert(revision===run.revision,'当前页面版本已过期，请刷新核对')
  assert(nodeId==null||typeof nodeId==='string','节点标识无效')
  assert(note===undefined||typeof note==='string','处理意见格式无效')
  const allowed=controls(run,ctx)
  const list=nodeId!=null?allowed.nodes[nodeId]:allowed.actions
  assert(Array.isArray(list)&&list.includes(type),'当前状态下不能执行该操作')
  const state=run.nodes[nodeId]
  switch(type) {
    case 'pause':
    case 'resume':
      run.paused=type==='pause'
      event(run,ctx,type,null,run.paused?'已暂停新派工':'已恢复派工')
      return
    case 'stop':
      run.paused=false
      run.status='stopped'
      event(run,ctx,type,null,'已终止流程，请核对已发生的外部操作')
      return
    case 'manualPass':
      assert(nonempty(note)&&cmd.receipt?.outcome==='pass','请提交核实说明和产物')
      state.status='running'
      state.execution.stage='manual'
      delete state.execution.manualCheck
      event(run,ctx,'manualPass',state,note)
      receive(run,cmd,ctx)
      assert(state.status!=='running'&&state.status!=='failed','人工补交的回执无效')
      return
    case 'reconcile':
      assert(nonempty(note),'请写明如何核实任务已停止及外部副作用')
      return reconcile(run,state,ctx,note)
    case 'change':
    case 'rewind': return change(run,cmd,ctx)
    case 'verify': return verify(run,state,ctx,note)
    case 'recheck': {
      const {kind}=state.reviewIssue
      delete state.reviewIssue
      return requestDecision(run,state,ctx,kind,'重新验收本次成果')
    }
    case 'approve':
    case 'reject':
      return confirm(run,state,ctx,cmd)
    case 'resolve':return resolve(run,state,ctx,note)
    case 'extend':return extend(run,state,ctx)
    case 'select':return select(run,state,ctx,cmd)
    case 'immediate':
      schedule(run,ctx,nodeId?[nodeId]:(cmd.selected??allowed.advance))
      return
    case 'answer':
      assert(nonempty(note),'请填写答复')
      restart(state,ctx,{note,continueSession:true})
      event(run,ctx,type,state,note)
      return
    case 'retry': {
      const retryOf=state.status==='failed'&&state.attempt
      restart(state,ctx,{note,continueSession:!!state.phase&&state.status==='failed'&&!cmd.newSession,carryApproval:true})
      if(retryOf)state.retryOf=retryOf
      event(run,ctx,type,state,note||'已申请重试')
      return
    }
    default: throw new Error('未知工作流操作')
  }
}
