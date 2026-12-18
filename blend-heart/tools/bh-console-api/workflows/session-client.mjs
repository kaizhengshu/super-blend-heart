import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {createSession,resolveOpencodeBase} from '../../bh-batch-runner/opencode.mjs'
import {assistantReplyText,isAssistantRole,messageCompletedTime,messageFinish,messageRole,messageTime} from '../../bh-batch-runner/opencode-message-lib.mjs'
import {opencodeAuthHeaders} from '../../bh-batch-runner/opencode-probe-lib.mjs'
import {bootstrapRoutedSession} from '../../../.opencode/lib/bh-batch-session-bootstrap-lib.js'
import {ensure,WorkflowError} from '../../../agentic-workflow/workflow/data.mjs'
import {verifiedSessionIdentity} from './session-identity.mjs'

function terminal(){
  if(process.platform!=='win32')return null
  const paths=[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'Programs')]
  return paths.filter(Boolean).map(dir=>join(dir,'Git','git-bash.exe')).find(f=>existsSync(f))
}

function progress(parts){
  const labels={read:'查阅文件',list:'查看目录',glob:'查找文件',grep:'检索内容',write:'写入文件',edit:'编辑文件',
    patch:'修改文件',apply_patch:'修改文件',bash:'执行命令',task:'协作任务',question:'等待答复',todowrite:'更新计划'}
  const groups=new Map()
  for(const part of parts||[]){
    if(part?.type!=='tool'||!part?.state)continue
    const name=Object.hasOwn(labels,part.tool)?labels[part.tool]:'使用工具'
    const failed=part.state.status==='error'||(part.tool==='bash'&&Number.isInteger(part.state.metadata?.exit)&&part.state.metadata.exit!==0)
    const label=name+(failed?'失败':part.state.status==='completed'?'完成':'中')
    groups.set(label,(groups.get(label)||0)+1)
  }
  return [...groups].map(([text,n])=>n>1?text+' × '+n:text).join(' · ')
}

export function publicMessages(messages){
  return messages.flatMap(m=>{
    const role=messageRole(m)
    if(role!=='user'&&!isAssistantRole(role))return []
    const id=m.info?.id||m.id
    let text=assistantReplyText(m)
    if(!id)return []
    let action=''
    if(role==='user'&&text.includes('【BH 节点任务】')){
      const title=text.match(/【BH 节点任务】([^\n]*)/)?.[1]||'已派工'
      text='启动节点 · '+title.replace(/ · wf-[0-9a-f]+$/,'')
    }else if(role==='user'&&text.startsWith('请只整理刚才的结果，不要重复执行，也不要调用工具。')&&text.includes('BH_RESULT')){
      return []
    }else if(role!=='user'){
      text=String(text||'').replace(/(?:^|\n)(?:\x60{3}(?:json)?\s*)?BH_RESULT\b[\s\S]*$/i,'').trim()
      action=progress(m.parts)
    }
    if(!text?.trim()&&!action)return []
    return [{id,...action&&!text&&{activity:true},role:role==='user'?'user':'assistant',text:text||action,at:new Date(messageTime(m)).toISOString(),
      streaming:role!=='user'&&!messageCompletedTime(m)&&messageFinish(m)!=='error'}]
  })
}

export function sessionClient(root){
  const running=new Map(),bash=terminal()
  async function base(){
    const url=await resolveOpencodeBase(root)
    ensure(/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+$/i.test(url),'本机执行器尚未连接',503)
    return url
  }
  async function get(path){
    const link=await base()
    try{
      const response=await fetch(link+path,{headers:opencodeAuthHeaders(link),signal:AbortSignal.timeout(6500)})
      ensure(response.ok,response.status===404?'原会话不存在':'无法读取会话状态',response.status===404?404:503,'session_unavailable')
      const data=await response.json()
      return data?.data??data
    }catch(e){
      if(e instanceof WorkflowError)throw e
      throw new WorkflowError('连接中断，请稍后核对会话',503,'session_unavailable')
    }
  }
  const route=sid=>{
    ensure(/^ses_[\w-]+$/.test(sid),'会话标识无效')
    return '/session/'+sid
  }
  async function verify(sid){
    const row=await get(route(sid))
    ensure(row?.id===sid,'会话与当前节点不一致',409)
    return row
  }
  async function messages(sid,limit){
    const path=route(sid)+'/message'+(limit?'?limit='+limit:'')
    if(!running.has(path)){
      const task=get(path).then(data=>{
        ensure(Array.isArray(data),'无法读取会话历史',503)
        return data
      }).finally(()=>running.delete(path))
      running.set(path,task)
    }
    return running.get(path)
  }
  async function start({sessionId,title,agentId='build',packId,topicDir,skillPaths,skillPins,withIdentity=false}){
    const bound=sessionId?await verify(sessionId):null
    const id=sessionId||await createSession(await base(),{title})
    route(id)
    bootstrapRoutedSession(root,id,{agentId,packId,topicDir,skillPaths,skillPins})
    if(!withIdentity)return id
    let sessionIdentity=null
    try{sessionIdentity=verifiedSessionIdentity(id,bound||await verify(id))}catch{}
    return {id,sessionIdentity}
  }
  function messageId(){
    // Provider IDs carry a time prefix. Persist this ID before sending so
    // delivery is a positive match, even for two identical messages.
    const time=(BigInt(Date.now())<<12n)|BigInt(randomBytes(2).readUInt16BE(0)%4096)
    return 'msg_'+time.toString(16).padStart(12,'0')+randomBytes(8).toString('hex')
  }
  async function prompt(sid,{agentId='build',text,system,id=messageId(),readOnly=false,workflow=false,analysisOnly=false,freshToolFree=false}){
    // v1 can persist a wildcard tool deny on a session. Only the disposable
    // adviser can opt into it; never apply it to an existing execution turn.
    if(freshToolFree)ensure(readOnly&&agentId==='plan'&&!workflow&&!analysisOnly&&
      (await messages(sid)).length===0,'只读建议必须使用空白的独立会话',409)
    const link=await base()
    const path=route(sid)+'/prompt_async'
    const body={agent:agentId,parts:[{type:'text',text}],messageID:id,system}
    if(workflow)body.tools={question:false}
    if(analysisOnly)body.tools={...body.tools,edit:false,write:false,patch:false,apply_patch:false,task:false}
    if(readOnly)body.tools=Object.fromEntries(['bash','edit','write','patch','apply_patch','task','question','webfetch','websearch','skill','read','grep','glob','list','todowrite'].map(k=>[k,false]))
    if(freshToolFree)body.tools={'*':false,...body.tools}
    let response
    try{
      response=await fetch(link+path,{method:'POST',headers:{...opencodeAuthHeaders(link),'Content-Type':'application/json'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(12000)})
    }catch{return {status:'unknown',id,message:'发送回执中断，请核对会话，未自动重发'}}
    if(!response.ok){
      if(response.status>=500)return {status:'unknown',id,message:'执行器暂未确认，请核对会话'}
      throw new WorkflowError('会话未受理消息（'+response.status+'）',422,'send_rejected')
    }
    await response.body?.cancel()
    return {status:'accepted',id,message:'消息已受理，等待送达'}
  }
  async function isBusy(sid){
    const states=await get('/session/status')
    return !!states?.[sid]&&states[sid].type!=='idle'
  }
  async function pending(sid){
    route(sid)
    // Optional host capabilities. Older executors need not implement them.
    const queries=await Promise.allSettled([get('/question'),get('/permission')])
    const matching=queries.map(item=>item.status==='fulfilled'&&Array.isArray(item.value)&&item.value.some(row=>row?.sessionID===sid))
    return matching[1]?'等待工具授权，请在原终端核对':matching[0]?'执行器等待答复，请打开原会话处理':''
  }
  async function send({execution,text,id}){
    const sid=execution.sessionId
    await verify(sid)
    const answer=await prompt(sid,{text,id,agentId:execution.agentId})
    try{
      await delay(170)
      if((await messages(sid,12)).some(m=>(m.info?.id||m.id)===id&&messageRole(m)==='user')){
        return {id,status:'delivered',message:'已送达当前会话'}
      }
    }catch{}
    return answer
  }
  async function open({execution}){
    const sid=execution.sessionId
    await verify(sid)
    ensure(bash,'未发现 Git Bash，请安装后重试')
    const child=spawn(bash,['-c','exec opencode attach "$BH_FLOW_URL" --session "$BH_FLOW_SESSION"'],
      {cwd:root,detached:true,stdio:'ignore',env:{...process.env,BH_FLOW_URL:await base(),BH_FLOW_SESSION:sid}})
    await once(child,'spawn')
    child.unref()
    return {status:'opened',message:'已请求 Git Bash 打开当前会话'}
  }
  async function identity({execution}){
    const id=execution.sessionId
    return verifiedSessionIdentity(id,await verify(id))
  }
  async function history({execution,query}){
    const sid=execution.sessionId
    const sessionIdentity=await identity({execution})
    const before=query.get('before'),after=query.get('after')
    let list=publicMessages(await messages(sid,before?undefined:150))
    if(!before&&list.length<100&&after&&!list.some(m=>m.id===after))list=publicMessages(await messages(sid))
    const busy=await isBusy(sid)
    return {messages:list,sessionIdentity,status:busy?'streaming':'idle',canSend:true,canOpen:!!bash,openReason:bash?'':'本机未安装 Git Bash'}
  }
  return {start,messages,prompt,get,isBusy,pending,messageId,history,identity,send,open,verify}
}
