import {workspaceWait} from './workspaceWait.js'
import {attention,dateOf,isClosed,nodeById,nodesOf,stateText} from '../present.js'
import {advanceBlocker} from './immediate.js'

const labels={
 answer:'等待你的答复',resolve:'并行分支意见不一致',reconcile:'执行结果待核实',
 approve:'等待确认',recheck:'验收结果待核查',retry:'节点执行未通过',
 verify:'需要核对当前版本',extend:'返工次数已用完',select:'需要确定返工范围',
}
const nextHint={
 reconcile:'先查原跑次或部署单。未确认已停止前，不要重新派工。',
 recheck:'只核对本轮成果，不重新执行节点。',
 verify:'先核对当前输入和证据版本，再确认是否沿用。',
 approve:'先看本轮的确认依据，再决定通过或退回。',
 retry:'先看失败记录，再决定是否重跑。',
}
const nodeButtons={
 answer:'填写答复',reconcile:'查看执行现场',resolve:'查看交接差异',
 approve:'查看确认事项',recheck:'查看验收情况',retry:'排查节点',
 verify:'核对原成果',extend:'查看返工记录',select:'查看返工范围',
}

export function nextActions(run,{showAdvanceBlocker=true}={}){
 if(!run)return []
 const closed=isClosed(run), paused=run.paused||run.status==='paused'
 const queue=[]
 const add=(key,title,detail,button,action,id)=>queue.push({key,title,detail,button,action,id,node:nodeById(run,id)?.name})
 const schedules=(run.schedules||[]).filter(s=>['conflict','pending'].includes(s.status))
 const conflicts=new Set((run.conflicts||[]).flatMap(x=>x.entries.map(e=>e.nodeId)))
 if(run.delivery?.status==='pending')add('delivery','交付报告待归档',run.delivery.error||'节点已执行，报告还未写入。','重试归档','tick')
 if(run.evidenceIssue){
   add('evidence','产物需要重新核对',run.evidenceIssue.message,'查看受影响节点','node',run.evidenceIssue.nodeId)
   queue.at(-1).secondary={button:'重新核对',action:'tick'}
 }
 const pending=new Set(attention(run).map(n=>n.id))
 // In an open run, every concurrent branch that can be handled remains
 // visible. Never turn a hidden/paused operation into an enabled button.
 for(const n of nodesOf(run.template)){
   const s=run.nodes[n.id]
   if(!s)continue
   const keys=run.controls?.nodes?.[n.id]||[]
   const action=['reconcile','resolve','answer','select','extend','recheck','verify','approve','retry'].find(k=>keys.includes(k))
   const question=s.status==='review'&&s.review==='question'&&!s.decision
   const checkingEvidence=question&&s.receipt?.reasonCode==='evidence_pending'
   const competing=conflicts.has(n.id)
   // An unconfirmed dispatch stays visible even when server policy doesn't
   // offer operator reconciliation. Opening its record does not dispatch.
   const uncertain=s.execution?.stage==='unknown'&&s.status==='running'
   if(!action&&!competing&&!pending.has(n.id)&&!uncertain)continue
   if(!action&&!question&&!competing&&!uncertain&&schedules.some(v=>v.nodeId===n.id)&&!['blocked','failed','unverified','review'].includes(s.status))continue
   if(action==='answer'){
     add('node:'+n.id,checkingEvidence?'证据待核对':labels.answer,s.receipt?.summary||s.reason,checkingEvidence?'复查日志证据':'填写答复','answer',n.id)
     continue
   }
   const kind=action||(uncertain?'reconcile':competing?'resolve':question?'answer':undefined)
   const display=checkingEvidence?'证据待核对':kind?labels[kind]:stateText(s,n)
   const reason=question?(s.receipt?.summary||s.reason):s.reason
   add('node:'+n.id,display,reason||(paused?'当前已暂停派工。':'请查看节点详情和当前运行记录。'),
     checkingEvidence?'查看待核对证据':question?'查看问题':nodeButtons[kind]||'查看节点','node',n.id)
   const item=queue.at(-1)
   if(nextHint[kind])item.hint=nextHint[kind]
   if(workspaceWait(s))item.secondary={button:'只刷新状态',action:'refresh'}
   if(kind==='reconcile'){
     item.level='uncertain'
     item.secondary={button:'刷新状态',action:'refresh'}
   }
 }
 // Keep global evidence/archival alerts first and make it easier to see an
 // unconfirmed external operation before ordinary node issues.
 const priority=item=>!item.key.startsWith('node:')?0:item.level==='uncertain'?1:2
 queue.sort((a,b)=>priority(a)-priority(b))
 for(const s of schedules){
   if(workspaceWait(run.nodes[s.nodeId])==='unknown')continue
   add('schedule:'+s.nodeId,s.status==='pending'?'定时任务待同步':'两处启动时段不一致',
     s.error||(s.status==='pending'?'流程时段已记录，定时任务尚未同步。':'流程和定时任务的配置不同，确认后再启动。'),
     s.status==='pending'?'重试同步':'核对两处时段',s.status==='pending'?'tick':'sync',s.nodeId)
 }
 if(queue.length)return queue
 if(closed)return []
 if(paused)return [{key:'paused',title:'已暂停新派工',detail:'已启动的节点仍可能继续。准备好后可恢复派工。'}]
 const blocker=showAdvanceBlocker?advanceBlocker(run):null
 if(blocker&&!blocker.schedule)add('advance:'+blocker.id,'暂不能提前',blocker.reason,'查看启动条件','node',blocker.id)
 if(!queue.length){
   const waiting=nodesOf(run.template).find(n=>run.nodes[n.id]?.status==='waiting')
   if(waiting){
     const state=run.nodes[waiting.id]
     add('window:'+waiting.id,'等待启动时段',state.dueAt?'下次可启动：'+dateOf(state.dueAt):state.reason||waiting.window,'查看时段','node',waiting.id)
   }
 }
 return queue
}

// Recovery never transfers text to a new question or changes whether the next
// explicit submission can dispatch. Both attempts must carry the same binding.
export function sameQuestion(original,updated,id){
 const prev=original.nodes[id], next=updated.nodes[id]
 return original.id===updated.id && !!original.paused===!!updated.paused &&
    !!prev?.binding?.key && prev.binding.key===next?.binding?.key &&
    prev.attempt===next.attempt && prev.receipt?.summary===next.receipt?.summary &&
    updated.controls?.nodes?.[id]?.includes('answer')===true
}
