import {latestCompletedAssistantTurn,hasInFlightAssistant,messageRole,messageTime} from '../../bh-batch-runner/opencode-message-lib.mjs'
import {attemptMessages,executionEvidence,messageKey} from './execution-evidence.mjs'
import {parseResult,usesNativeOutput,nativeResult} from './model-contract.mjs'

const waiting=(probeError=null,sendStatus)=>({status:'running',probeError,sendStatus})
const uncertain=error=>({status:'workflow_unconfirmed',error})
const failed=error=>({status:'error',error})
const contains=(messages,id)=>messages.some(m=>messageRole(m)==='user'&&messageKey(m)===id)

// Read-only, no side effects. The caller persists its formatting request ID
// before sending so that a crash cannot turn one repair into a retry loop.
export async function observeAttempt(record,data,client,now=Date.now()){
  const {sessionId:sid,initialMessageId,formatRequest}=record
  if(!sid||!initialMessageId){
    return now-Date.parse(record.startedAt)>90000?failed('派工前会话未能建立，请确认执行器状态'):waiting()
  }
  const age=now-Date.parse(record.submittedAt)
  const busy=await client.isBusy(sid)
  const tail=await client.messages(sid,24)
  const delivered=record.sendStatus==='delivered'||contains(tail,initialMessageId)
  if(busy){
    const updated=Math.max(...tail.map(messageTime),Date.parse(record.submittedAt))
    const pending=age>8000?await client.pending?.(sid):''
    const quiet=now-updated>15*60*1000?'会话长时间没有进展，请打开原会话核对，任务未重复派发':''
    return waiting(pending||quiet||null,delivered?'delivered':record.sendStatus)
  }

  const messages=contains(tail,initialMessageId)?tail:await client.messages(sid)
  if(!contains(messages,initialMessageId)){
    return age>60000?uncertain('未核实消息送达，请确认会话与工作现场后继续'):waiting()
  }
  if(formatRequest&&!contains(messages,formatRequest)){
    const elapsed=now-Date.parse(record.formatRequestedAt||record.submittedAt)
    return elapsed>90000?uncertain('整理回执请求未核实送达，请打开原会话核对，未重复发送'):waiting(null,'delivered')
  }
  // The original execution can use tools. Its text-only follow-up cannot
  // turn a tool-bearing reply into a signed result, even with valid JSON.
  if(formatRequest&&attemptMessages(messages,{initialMessageId:formatRequest}).some(m=>
    m.parts?.some(p=>p.type==='tool'))){
    return uncertain('只读整理出现工具调用，未签收结果；请核对原会话和产物，不会自动重发')
  }
  const turns=attemptMessages(messages,record)
  let reply=latestCompletedAssistantTurn(turns)
  let continuation
  // OpenCode aborts the original turn when a user interrupts. Only the
  // immediate follow-up may finish it, with explicit provenance and a valid receipt.
  const last=turns.at(-1)
  if(!formatRequest && last?.info?.error?.name==='MessageAbortedError' &&
      last.info.parentID===initialMessageId && !hasInFlightAssistant(turns)){
    const rest=messages.slice(messages.lastIndexOf(last)+1)
    const id=messageKey(rest[0]||{})
    if(id && messageRole(rest[0])==='user' && messageTime(rest[0])>=reply.completed &&
       rest.length>1 && rest.slice(1).every(m=>messageRole(m)==='assistant' && m.info?.parentID===id) &&
       !hasInFlightAssistant(rest)){
      const candidate=latestCompletedAssistantTurn(rest)
      if(candidate.finish==='stop' && !candidate.error && candidate.completed>=candidate.userCreated){
        try{
          parseResult(candidate.text,data)
          reply=candidate
          continuation=id
          turns.push(...rest)
        }catch{ /* Ordinary chat and stale receipts cannot complete a node. */ }
      }
    }
    if(!continuation && now-Math.max(...messages.map(messageTime),reply.completed)>90000)
      return uncertain('原派工被中断，未核实后续回复的本轮回执，请查看节点会话和实际产物')
  }
  if(reply.error)return failed('执行器返回错误，请核对模型和会话状态')
  if(hasInFlightAssistant(turns)||!reply.completed||reply.completed<reply.userCreated||!reply.text){
    const updated=Math.max(...turns.map(messageTime),reply.completed||0,Date.parse(record.formatRequestedAt||record.submittedAt))
    if(now-updated>90000&&!formatRequest&&!data.run.paused&&data.run.status!=='stopped'&&
       data.run.executionPolicy?.outputVersion===2&&busy===false&&!hasInFlightAssistant(turns)&&
       reply.completed>=reply.userCreated&&reply.finish==='stop'&&!reply.text&&
       last?.info?.parentID===initialMessageId&&messages.at(-1)===last&&!await client.pending?.(sid)){
      return {status:'format',silentStop:true,reason:'未收到最终正文。仅根据本轮已有证据确认是否完成，无法确认时明确提出问题。'}
    }
    return now-updated>90000?uncertain('会话已空闲但未交回本轮结果，请核对工作区后重新派工'):waiting(null,'delivered')
  }
  let report
  const native=usesNativeOutput(data)&&!continuation&&!formatRequest&&!/^BH_RESULT /m.test(reply.text)
  if(formatRequest&&data.run.executionPolicy?.outputVersion===2){
    if(last?.info?.parentID!==formatRequest||reply.finish!=='stop'||busy!==false||await client.pending?.(sid))
      return now-Date.parse(record.formatRequestedAt)>90000?uncertain('只读确认无有效结论，请核对原会话'):waiting()
  }
  if(native){
    if(reply.finish!=='stop'||busy!==false||turns.at(-1)?.info?.parentID!==initialMessageId)
      return age>90000?uncertain('尚未确认本轮正常结束'):waiting()
    if(await client.pending?.(sid))return waiting('等待答复或授权')
  }
  try{report=native?nativeResult(reply.text,data):parseResult(reply.text,data)}
  catch(e){
    if(formatRequest)return failed(e.message)
    if(data.run.status==='stopped')return failed('流程已终止，未取得有效回执')
    if(data.run.paused)return waiting(null,'delivered')
    return {status:'format',reason:e.message}
  }
  const proof=report.documents&&executionEvidence(turns,record,continuation)
  if(proof){
    if(report.documents.some(doc=>doc.name===proof.document.name))proof.document.name='执行器验证记录（系统）.md'
    report.documents.push(proof.document)
    if(proof.unresolved&&report.outcome==='pass')report.verificationIssue='测试工具仍有失败记录，未找到同一命令成功复跑的记录。请核对验证记录后重试'
  }
  return {status:'success',...(continuation?{continuationMessageId:continuation}:{}),workflowReport:report,outputText:native?reply.text:report.summary}
}
