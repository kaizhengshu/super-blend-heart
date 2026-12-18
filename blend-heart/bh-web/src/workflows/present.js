const statusMap={
 pending:["待执行","muted"],running:["执行中","primary"],waiting:["等待时段","amber"],
 blocked:["已阻塞","danger"],failed:["失败","danger"],review:["待确认","amber"],
 unverified:["待核实","amber"],skipped:["无需执行","muted"],done:["已完成","green"],
 paused:["已暂停","amber"],stopped:["已终止","muted"],
}
export const phases={design:"详细设计",implement:"代码实现",test:"单元测试"}
// A parallel step is addressed by its first node, but all branches are in scope.
export function loopTargets(template,node){
 return template.steps.find(step=>step.nodes[0]?.id===node.loop?.target)?.nodes||[]
}
export function loopDestination(template,node){
 const targets=loopTargets(template,node)
 const names=targets.map(n=>n.name).join('、')
 return targets.length>1?'并行组「'+names+'」':'「'+names+'」'
}
// While repair or redeployment is running, nextRound is scheduled but
// the QA node has not actually started that round yet.
export function loopProgressLabel(state,node){
 const current=state?.round||1, limit=state?.limit||node?.loop?.limit
 return state?.nextRound>current
  ? '待复验 '+state.nextRound+' / '+limit+' 轮'
  : '验收 '+current+' / '+limit+' 轮'
}
export const loopModes={all:"整段重跑",ai:"AI 判断影响",manual:"人工选择"}
const reviews={human:"待确认",approval:"待验收",peer:"待复核",design:"待确认设计",question:"待回答",limit:"已达上限",selection:"选择返工范围"}
const decisionText={peer:"AI 复核中",approval:"AI 代批中",impact:"AI 判断影响中"}
// Restart archives an attempt before the next dispatch increments its number.
export const hasCurrentAttempt=state=>!!state?.attempt&&!state.history?.some(a=>a.attempt===state.attempt)
export const isClosed=run=>["done","stopped"].includes(run.status)
export const nodesOf=template=>(template?.steps||[]).flatMap(step=>step.nodes)
export const nodeById=(run,id)=>nodesOf(run.template).find(n=>n.id===id)
export const kindOf=n=>n.kind==="pack"&&n.packProfile?.stages?.length?"Pack 分阶段开发":({prompt:"模型任务",pack:"Pack 研发",human:"人工确认",script:"内置工具"})[n.kind]||"任务"
export const sourceOf=template=>template?.source==="team"?"公司模板":"个人模板"
function dispatchLabel(state){
  if(state?.status!=='running')return ''
  const exec=state.execution
  if(exec?.stage==='queued')return '排队中'
  if(exec?.stage==='intent')return '确认受理中'
  if(exec?.stage!=='unknown')return ''
  if(!exec.runId&&!exec.unconfirmedRunId)return '受理待核对'
  // The local observer reports a reason in addition to the common unknown
  // stage. Keep the full text in task details and avoid obscuring a live run.
  const reason=state.reason||''
  if(reason.includes('等待工具授权'))return '等待工具授权'
  if(reason.includes('等待答复'))return '等待答复'
  if(reason.includes('长时间没有进展'))return '长时间无进展'
  if(/连接中断|暂时失联|暂时失去联系/.test(reason))return '暂时失联'
  if(reason.includes('未核实送达')||reason.includes('未核实消息送达'))return '送达待核对'
  return '执行待核对'
}
export function stateText(state,def){
  const dispatch=dispatchLabel(state)
  if(dispatch)return dispatch
  if(state?.status==="review"&&state.review==="question"&&state.receipt?.reasonCode==="evidence_pending")return "证据待核对"
  if(state?.status==="review")return state.decision?decisionText[state.decision.kind]||"复核中":reviews[state.review]||"待确认"
  if(state?.status==="skipped" && def?.repairOnly)return "无需修复"
  if(state?.status==="pending"&&def?.repairOnly)return "按需执行"
  if(state?.status==="running" && state.phase && phases[state.phase])return phases[state.phase]
  return statusMap[state?.status]?.[0]||"待核对"
}
export const toneOf=state=>dispatchLabel(state)?"amber":state?.decision?"primary":statusMap[state?.status]?.[1]||"muted"
export const progress=run=>{
 const nodes=Object.values(run.nodes||{})
 return {total:nodes.length,completed:nodes.filter(n=>["done","skipped"].includes(n.status)).length}
}
export const titleOf=run=>run.title||((run.template?.name||'流程实例')+' · '+(run.inputs?.requestId&&!run.inputs.requestId.startsWith('wf-')?run.inputs.requestId:run.id.slice(-8).toUpperCase()))
export function attention(run){
 return nodesOf(run.template).filter(n=>{
  if(run.controls?.nodes?.[n.id]?.includes('reconcile'))return true
  if(isClosed(run))return false
  if(run.schedules?.some(x=>x.nodeId===n.id&&x.status==='conflict'))return true
  const state=run.nodes[n.id]
  return !state?.decision&&["review","blocked","failed","unverified"].includes(state?.status)
 })
}
export function pendingIssue(run){
 if(run.delivery?.status==='pending')return '交付报告待归档'
 if(run.schedules?.some(s=>s.status==='conflict'))return '定时设置冲突'
 if(run.schedules?.some(s=>s.status==='pending'))return '定时任务待同步'
 if(Object.values(run.controls?.nodes||{}).some(keys=>keys.includes('reconcile')))return '执行结果待核实'
 return ''
}
export function nextStep(run){
 return attention(run)[0]||["running","waiting","pending"].map(s=>nodesOf(run.template).find(n=>run.nodes[n.id]?.status===s)).find(Boolean)
}
const formatter=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"})
export const dateOf=value=>value&&Number.isFinite(Date.parse(value))?formatter.format(new Date(value)):"—"
export const fileSize=n=>n<1024?n+" B":(n/1024).toFixed(1)+" KB"
export const detailPath=id=>"/flows/instances/"+encodeURIComponent(id)
export const topicPath=id=>"/pack/topics/"+encodeURIComponent(id)
export const batchPath=id=>"/batch/runs/"+encodeURIComponent(id)
