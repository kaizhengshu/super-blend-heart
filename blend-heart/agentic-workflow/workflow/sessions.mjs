import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {digest,ensure,readJson,required,saveJson,WorkflowError} from './data.mjs'

function page(history,query,readOnly){
  const {messages,...meta}=history
  const before=query.get('before'),after=query.get('after')
  const cursor=messages.findIndex(m=>m.id===(before||after))
  const rows=cursor<0?messages.slice(-100):before?messages.slice(Math.max(0,cursor-100),cursor):messages.slice(cursor)
  return {...meta,messages:rows,reset:!!after&&cursor<0,
    ...readOnly?{canSend:false,canOpen:false,status:'readonly'}:{}}
}

// Conversation operations do not advance the workflow. Message receipts
// use a separate outbox so polling or sending cannot invalidate an approval.
export function createSessions(dir,session){
  async function history(context){
    try{return await session.history(context)}
    catch(e){
      if(e instanceof WorkflowError)throw e
      throw new WorkflowError('暂时无法读取会话，请核对执行器连接',503)
    }
  }
  const unknown={status:'unknown',message:'未核实送达，请刷新会话核对，不会重复发送'}
  async function send(context,body){
    const {nodeId,run,execution}=context
    const key=required(body.requestKey,128,'消息请求标识')
    const text=required(body.text,16000,'消息')
    const signature=digest([execution.sessionId,execution.runId,text])
    const path=join(dir,run.id,digest([nodeId,key])+'.json')
    const prior=readJson(path,null)
    if(prior){
      ensure(prior.signature===signature,'消息请求标识已被使用，请重新核对当前会话',409)
      if(prior.status==='failure')throw new WorkflowError(prior.message,422,'send_rejected')
      if(prior.status!=='delivered'){
        try{
          const logged=await history(context)
          if(logged.messages.some(m=>m.id===prior.id&&m.role==='user')){
            prior.status='delivered'
            prior.message='已送达当前会话'
            saveJson(path,prior)
          }
        }catch{}
      }
      return {id:prior.id,status:prior.status,message:prior.message}
    }
    ensure(session.send,'执行器不支持发送',409)
    const id=session.messageId?.()||randomUUID()
    const intent={signature,id,...unknown,at:new Date().toISOString()}
    saveJson(path,intent)
    let outcome
    try{
      outcome=await session.send({...context,id,text})
      if(!['accepted','delivered','unknown'].includes(outcome?.status))outcome=unknown
    }catch(e){
      if(e instanceof WorkflowError){
        saveJson(path,{...intent,status:'failure',message:e.message})
        throw e
      }
      outcome=unknown
    }
    const answer={id,status:outcome.status,message:outcome.message||unknown.message}
    saveJson(path,{...intent,...answer})
    return answer
  }
  async function invoke(run,nodeId,operation,body,query){
    const state=Object.hasOwn(run.nodes,nodeId)&&run.nodes[nodeId]
    ensure(state,'找不到指定节点',404)
    const attempt=query.get('attempt')
    ensure(attempt===null||(/^[1-9]\d*$/.test(attempt)&&query.getAll('attempt').length===1),'请选择唯一的历史尝试')
    let source=attempt?state.history.find(h=>String(h.attempt)===attempt):state
    // Waiting between phases keeps only the active session + topic. Reuse
    // the matching run for provider verification, never a different attempt.
    const current=source?.execution
    if(!attempt&&current?.sessionId&&!current.runId){
      source=state.history.findLast(h=>h.execution?.sessionId===current.sessionId&&
        h.execution.topicId===current.topicId&&h.execution.runId)
    }
    const execution=source?.execution
    ensure(execution?.sessionId,'本次执行尚无可定位的会话',404)
    const context={run,nodeId,execution,query,attempt:source.attempt}
    const readOnly=!!attempt||run.status==='stopped'
    ensure(session,'当前执行器未提供会话能力',503)
    if(!operation&&query.has('identity')){
      ensure(query.get('identity')==='1'&&query.getAll('identity').length===1,'会话查询模式无效')
      ensure(typeof session.identity==='function','当前执行器不提供会话名称核实',503)
      const identity=await session.identity(context)
      ensure(identity?.id===execution.sessionId,'会话与当前节点不一致',409)
      return {sessionIdentity:identity}
    }
    if(!operation){
      const info=session.history?await history(context):{messages:[],status:'unavailable',historyReason:'当前执行器不提供会话历史'}
      return page({...info,canSend:!!session.send&&info.canSend!==false,canOpen:!!session.open&&info.canOpen!==false},query,readOnly)
    }
    ensure(!readOnly,'历史会话仅供查看',409)
    ensure(body.revision===run.revision,'实例已变化，请重新核对会话',409,'stale')
    if(operation==='send')return send(context,body)
    ensure(operation==='open'&&session.open,'当前会话无法在终端打开',409)
    try{return await session.open(context)}
    catch(e){
      if(e instanceof WorkflowError)throw e
      throw new WorkflowError('启动终端失败，请检查本机 Git Bash',503)
    }
  }
  return {invoke}
}
