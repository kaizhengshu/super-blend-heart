import {rejectedCheck} from './loop.mjs'
import { assert, nodeOf, nonempty, stepOf } from './template.mjs'
import { complete, event, hash, restart, setState } from './snapshot.mjs'

const labels={ human:'等待本人确认', approval:'请核对本次交付', design:'请确认详细设计', peer:'请人工复核' }

// A request carries a one-use, revision-specific key. The adapter obtains
// an independent response. A request alone never allows a node to pass.
export function requestDecision(run,state,ctx,kind,message) {
  const key=hash({mission:run.id,id:state.id,kind,attempt:state.attempt,revision:run.revision,sequence:run.events.length})
  state.decision={key,kind}
  setState(state,'review',message)
  event(run,ctx,'decision',state,message,{kind})
}

export function requestReview(run,state,ctx,kind) {
  state.review=kind
  const node=nodeOf(run,state.id)
  if(kind==='peer')return requestDecision(run,state,ctx,'peer','等待另一位 AI 复核')
  if(node.aiApproval&&!run.inputs.manualApprovals?.includes(node.id))
    return requestDecision(run,state,ctx,'approval','等待授权 AI 代批')
  setState(state,'review',labels[kind])
  event(run,ctx,'review',state,state.reason,{kind})
}

function advancePhase(run,state,ctx) {
  state.phaseSources=[...(state.phaseSources||[]),state.attempt]
  setState(state,'done')
  restart(state,ctx,{continueSession:true})
  const stages=nodeOf(run,state.id).packProfile?.stages||['design','implement','test']
  state.phase=stages[stages.indexOf(state.phase)+1]
  event(run,ctx,'phase',state,'上一阶段已交回，等待'+(nodeOf(run,state.id).packProfile?.details?.[state.phase]?.label||(state.phase==='implement'?'实现':'测试')))
}

function resolveLoop(run,state,ctx,passed,note,by){
  state.loopDecision={passed,note,by,at:ctx.now}
  delete state.review
  delete state.reviewIssue
  event(run,ctx,'loopDecision',state,note,{by,passed})
  if(passed)return complete(run,ctx,state)
  state.receipt={...state.receipt,originalSummary:state.receipt.summary,summary:note,outcome:'reject'}
  return rejectedCheck(run,state,ctx)
}

function finishAccepted(run,state,ctx){
  const loop=nodeOf(run,state.id).loop
  if(!loop?.judge)return complete(run,ctx,state)
  if(loop.judge==='program'){
    const check=state.receipt?.loopCheck
    if(check?.minimum!==loop.minimum||!['passed','rejected'].includes(check.status)){
      setState(state,'failed','缺少循环判断依据')
      return event(run,ctx,'failure',state,state.reason)
    }
    return resolveLoop(run,state,ctx,check.status==='passed',check.reason,'program')
  }
  state.review='loop'
  if(loop.judge==='ai')return requestDecision(run,state,ctx,'loop','等待 AI 判断循环条件')
  setState(state,'review','确认是否符合循环通过条件 · '+loop.condition)
  event(run,ctx,'review',state,state.reason,{kind:'loop'})
}

function afterPeer(run,state,ctx){
  if(state.keepApproval&&!nodeOf(run,state.id).artifactOutputs?.length)state.approval=state.keepApproval
  else if(nodeOf(run,state.id).manual)return requestReview(run,state,ctx,'approval')
  finishAccepted(run,state,ctx)
}

export function acceptResult(run,state,ctx) {
  const node=nodeOf(run,state.id)
  if(state.phase==='design'&&node.designGate){
    if(!state.keepDesign||node.artifactOutputs?.length)return requestReview(run,state,ctx,'design')
    state.approval=state.keepDesign
  }
  if(state.phase&&state.phase!=='test')return advancePhase(run,state,ctx)
  if(node.peerReview)return requestReview(run,state,ctx,'peer')
  afterPeer(run,state,ctx)
}

function sendBack(run,state,ctx,note) {
  const i=stepOf(run,state.id), steps=run.template.steps
  if(state.review==='human'){
    if(i===0||steps[i].nodes.length>1){
      setState(state,'failed',note)
      delete state.review
      return
    }
    for(const prev of steps[i-1].nodes)restart(run.nodes[prev.id],ctx,{note})
  }
  restart(state,ctx,{note,continueSession:!!state.phase})
}

function checkedAll(node,checked) {
  return Array.isArray(checked)&&checked.every(nonempty)&&(node.checklist||[]).every(item=>checked.includes(item))
}

function decide(run,state,ctx,{type,note='',checked=[],minutes},actor) {
  const kind=state.review
  const record={
    kind,attempt:state.attempt,revision:run.revision,at:ctx.now,
    ...(minutes&&{minutes:structuredClone(minutes)}),
    by:actor||'human',via:actor?'ai':'human',outcome:type,note,checked:[...checked],
  }
  delete state.reviewIssue
  if(kind==='peer')state.peer=record
  else state.approval=record
  event(run,ctx,type==='approve'?'approval':'reject',state,note||(type==='approve'?'已确认':'已退回'),{decision:record})
  if(type==='reject')return sendBack(run,state,ctx,note)
  delete state.review
  if(kind==='peer')return afterPeer(run,state,ctx)
  if(kind==='design')return advancePhase(run,state,ctx)
  finishAccepted(run,state,ctx)
}

export function confirm(run,state,ctx,cmd) {
  const node=nodeOf(run,state.id)
  if(state.review==='loop'){
    assert(cmd.type==='approve'||nonempty(cmd.note),'请说明返工原因')
    return resolveLoop(run,state,ctx,cmd.type==='approve',cmd.note||'人工确认通过','human')
  }
  if(cmd.type==='approve') {
    assert(checkedAll(node,cmd.checked??[]),'请逐项核对审批清单')
  }else assert(nonempty(cmd.note),'请说明退回意见')
  decide(run,state,ctx,{...cmd,checked:cmd.type==='approve'?cmd.checked:[]})
}

export function receiveDecision(run,cmd,ctx) {
  const state=run.nodes[cmd.nodeId]
  if(!state?.decision||state.status!=='review'||state.decision.key!==cmd.key)return
  const node=nodeOf(run,state.id)
  const kind=state.decision.kind
  delete state.decision
  const hasEvidence=nonempty(cmd.by)&&cmd.by!=='human'&&nonempty(cmd.note)
  if(kind==='loop'&&hasEvidence&&['pass','reject'].includes(cmd.outcome))
    return resolveLoop(run,state,ctx,cmd.outcome==='pass',cmd.note,cmd.by)
  const passed=hasEvidence&&cmd.outcome==='pass'
  if(passed&&(kind==='peer'||checkedAll(node,cmd.checked??[]))) {
    return decide(run,state,ctx,{type:'approve',note:cmd.note,checked:kind==='peer'?[]:cmd.checked},cmd.by)
  }
  if(run.executionPolicy?.outputVersion===2){
    const rejected=hasEvidence&&cmd.outcome==='reject'
    state.reviewIssue={kind,key:cmd.key,verdict:rejected?'rejected':'unknown',takeover:!rejected&&node.manualTakeover===true}
    state.reason=(rejected?'AI 验收未通过，请退回修改':state.reviewIssue.takeover?'AI 未得出结论，可重新验收或人工核对':'AI 未得出结论，请重新验收')+
      (nonempty(cmd.note)?'：'+cmd.note:'')
    event(run,ctx,'review',state,state.reason,{...state.reviewIssue,by:cmd.by||'ai'})
    return
  }
  // Hold disputed or inconclusive work for the operator. An unattended
  // reviewer must not be able to create an unbounded automatic redo cycle.
  const fallback=hasEvidence&&cmd.outcome==='reject'?'AI 提出异议':'AI 依据不足'
  state.reason=fallback+'，请人工核对'+(nonempty(cmd.note)?'：'+cmd.note:'')
  event(run,ctx,'review',state,state.reason,{kind,by:cmd.by||'ai'})
}
