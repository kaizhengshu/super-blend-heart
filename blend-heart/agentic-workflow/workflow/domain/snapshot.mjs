import { buildArtifactPublication } from './artifact-protocol.mjs'
import { createHash } from 'node:crypto'
import { assert, nodeOf } from './template.mjs'

// Sort object keys, preserving array order. A host may reserialize a snapshot
// through another store without preserving property insertion order.
export function hash(value) {
  const stable = JSON.stringify(value,(_,x) => x && typeof x==='object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map(key=>[key,x[key]]))
    : x)
  return createHash('sha256').update(stable).digest('hex')
}

export function validTime(now) {
  assert(typeof now==='string'&&Number.isFinite(Date.parse(now)),'缺少有效的当前时间')
  return now
}

export const settled = s => s.status==='done'||s.status==='skipped'
export const terminal = run => run.status==='stopped'||run.status==='done'
export const frontier = run => run.template.steps.find(group=>group.nodes.some(n=>!settled(run.nodes[n.id])))

export function statusOf(run) {
  if(run.status==='stopped') return 'stopped'
  if(run.paused) return 'paused'
  if(run.conflicts.length)return 'review'
  const current=frontier(run)
  if(!current)return 'done'
  const statuses = new Set(current.nodes.map(n=>run.nodes[n.id].status))
  if(statuses.has('unverified')) return 'review'
  return ['review','failed','blocked','running','waiting','pending'].find(s=>statuses.has(s))
}

export function event(run,ctx,type,state,message,details={}) {
  run.events.push({at:ctx.now,type,...(state?{nodeId:state.id,attempt:state.attempt}:{}),message,...details})
}

export function setState(state,status,reason='') {
  state.status=status
  if(reason)state.reason=reason
  else delete state.reason
  delete state.dueAt
}

export function complete(run,ctx,state) {
  const node=nodeOf(run,state.id)
  if(node?.artifactOutputs?.length){
    const result=buildArtifactPublication(node,state)
    delete state.publishedArtifacts
    if(result.issue){
      setState(state,'failed',result.issue)
      event(run,ctx,'failure',state,state.reason)
      return
    }
    state.publishedArtifacts=result.items
    event(run,ctx,'artifact-publication',state,'已发布 '+result.items.length+' 项交接产物',{keys:result.items.map(x=>x.artifactKey)})
  }
  setState(state,'done')
  const unchecked=node?.kind!=='human'&&!node?.manual&&!node?.documentRule&&!node?.minCases&&!node?.peerReview&&!node?.loop
  event(run,ctx,'complete',state,unchecked?'执行完成，未开启业务验收':'已通过')
}

// Attempts are append-only. Never carry a previous runnable binding or job id
// over a reset. The adapter may resume a conversation only on a continuation.
export function restart(state,ctx,{note,continueSession=false,carryApproval=continueSession}={}) {
  const {id,attempt,history,round,limit,phase,...record}=state
  if(record.binding || record.receipt || record.approval){
    history.push({attempt,...(phase&&{phase}),...(round&&{round}),...record,at:ctx.now})
  }
  for(const key of Object.keys(record)) delete state[key]
  state.status='pending'
  if(note)state.note=note
  if(record.rework)state.rework=record.rework
  if(record.nextRound)state.nextRound=record.nextRound
  if(phase&&!continueSession)state.phase='design'
  if(carryApproval&&record.keepDesign)state.keepDesign=record.keepDesign
  if(carryApproval&&record.keepApproval)state.keepApproval=record.keepApproval
  if(continueSession&&record.phaseSources)state.phaseSources=record.phaseSources
  if(continueSession&&record.execution){
    const inherited=Object.fromEntries(['sessionId','sessionIdentity','topicId','branch','git','commit'].filter(k=>record.execution[k]).map(k=>[k,record.execution[k]]))
    if(Object.keys(inherited).length)state.execution=inherited
  }
}

export function finish(run,ctx) {
  run.status=statusOf(run)
  run.updatedAt=ctx.now
  run.revision++
}
