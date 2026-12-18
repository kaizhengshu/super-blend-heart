import { assert, nodeOf, nonempty, stepOf } from './template.mjs'
import { event, frontier, restart, setState } from './snapshot.mjs'
import { inputBasis, reusable } from './evidence.mjs'
import { refreshConflicts } from './join.mjs'
import { markUnverified, verify } from './changes.mjs'
import { requestDecision } from './review.mjs'

export function setupLoops(run) {
  for (const [end,group] of run.template.steps.entries()) {
    const check=group.nodes[0]
    if(!check.loop)continue
    const start=stepOf(run,check.loop.target)
    run.nodes[check.id].limit=check.loop.limit
    for(const {nodes} of run.template.steps.slice(start,end+1)) {
      for(const node of nodes) {
        const state=run.nodes[node.id]
        state.round=1
        if(node.repairOnly)setState(state,'skipped','初验通过时无需修复')
      }
    }
  }
}

// A business failure advances an entire interval, never a dependency back-edge.
// The next check enters its next round only after the selected work completes.
function startRound(run,check,ctx,selection) {
  const target=nodeOf(run,check.id).loop.target
  const start=stepOf(run,target), end=stepOf(run,check.id)
  const round=check.round+1
  const previous={nodeId:check.id,attempt:check.attempt}
  const note=[check.receipt.summary,selection?.note].filter(nonempty).join('\n')
  const selected=[],decisions=[]
  const by=selection?.by||(selection?'human':'template')
  for(const group of run.template.steps.slice(start,end+1)){
    for(const n of group.nodes){
      const state=run.nodes[n.id]
      const hold=selection&&state!==check&&!selection.selected.includes(n.id)
        && n.kind!=='human'&&state.status==='done'&&state.receipt?.outcome==='pass'
      const individual=selection?.reasons?.[n.id]
      const reason=state===check?'每轮必须复验':individual||selection?.note||check.receipt.summary
      decisions.push({nodeId:n.id,attempt:state.attempt,action:hold?'verify':'redo',by,reason,
        inputDigest:state.binding?.inputDigest??null,artifacts:state.receipt?.artifacts?.map(f=>f.digest)||[]})
      if(hold){
        markUnverified(state,ctx)
        state.rework=previous
        state.nextRound=round
        if(selection.by&&(!selection.reasons||individual))state.pendingReuse={by:selection.by,note:reason,round}
        continue
      }
      restart(state,ctx,{note:individual?note+'\n'+individual:note})
      state.rework=previous
      if(state===check)state.nextRound=round
      else state.round=round
      selected.push(state.id)
    }
  }
  event(run,ctx,'loop',check,'已安排第 '+round+' 轮返工与复验',{round,selected,note,by,decisions})
}

export function rejectedCheck(run,check,ctx) {
  setState(check,'failed',check.receipt.summary)
  event(run,ctx,'reject',check,check.receipt.summary,{round:check.round})
  if(check.round>=check.limit){
    setState(check,'review','已达验收上限，等待追加或终止')
    check.review='limit'
    event(run,ctx,'review',check,check.reason,{kind:'limit'})
    return
  }
  choose(run,check,ctx)
}

export function extend(run,check,ctx) {
  check.limit++
  event(run,ctx,'extend',check,'已人工追加一轮验收',{limit:check.limit})
  choose(run,check,ctx)
}

function choose(run,check,ctx){
  const {target,mode='all'}=nodeOf(run,check.id).loop
  if(mode==='all')return startRound(run,check,ctx)
  check.candidates=run.template.steps.slice(stepOf(run,target),stepOf(run,check.id)).flatMap(g=>g.nodes.map(n=>n.id))
  check.review='selection'
  if(mode==='ai')return requestDecision(run,check,ctx,'impact','等待 AI 判断返工范围')
  setState(check,'review','请选择要重做的节点')
  event(run,ctx,'review',check,check.reason,{kind:'selection'})
}

function validSelection(check,selected,reasons){
  if(reasons!=null&&(typeof reasons!=='object'||Array.isArray(reasons)||Object.entries(reasons).some(([k,v])=>!check.candidates.includes(k)||!nonempty(v)||v.length>800)))return false
  return Array.isArray(selected)&&selected.every(id=>check.candidates.includes(id))
}

export function select(run,check,ctx,{selected,note,reasons}) {
  assert(validSelection(check,selected,reasons),'选择超出本次返工范围')
  startRound(run,check,ctx,{selected,note,reasons})
}

export function receiveImpact(run,cmd,ctx){
  const state=run.nodes[cmd.nodeId]
  if(state?.decision?.kind!=='impact'||state.decision.key!==cmd.key)return
  delete state.decision
  if(cmd.outcome==='pass'&&nonempty(cmd.by)&&nonempty(cmd.note)&&validSelection(state,cmd.selected,cmd.reasons)){
    startRound(run,state,ctx,cmd)
    return
  }
  setState(state,'review','判断依据不足，请人工选择返工范围')
  event(run,ctx,'review',state,state.reason,{kind:'selection'})
}

// Evaluate reuse at the instant its new upstream results are available, not
// when the reviewer predicts the impact of work that has not happened yet.
export function inspectReuse(run,ctx){
  let current
  while((current=frontier(run))){
    for(const node of current.nodes){
      const state=run.nodes[node.id]
      const choice=state.pendingReuse
      if(!choice)continue
      delete state.pendingReuse
      if(reusable(node,state,ctx)&&state.inputBasis===inputBasis(run,node)){
        verify(run,state,ctx,choice.note,'ai')
        Object.assign(state.reuse,{reviewer:choice.by,round:choice.round})
      }else{
        state.reason='上游内容已变或依据不足，请核实旧结果或补跑'
        event(run,ctx,'review',state,state.reason,{kind:'verification'})
      }
    }
    if(frontier(run)===current)return
    refreshConflicts(run,ctx)
    if(run.conflicts.length)return
  }
}
