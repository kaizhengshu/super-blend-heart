import test from 'node:test'
import assert from 'node:assert/strict'
import {publicMessages} from '../../tools/bh-console-api/workflows/session-client.mjs'
import {attemptMessages,executionEvidence} from '../../tools/bh-console-api/workflows/execution-evidence.mjs'
import {createSessions} from '../workflow/sessions.mjs'

const record={initialMessageId:'msg_01',formatRequest:'msg_03',id:'run-order-1'}
const user=(id,text)=>({info:{role:'user',id,time:{created:10}},parts:[{type:'text',text}]})
const assistant=(id,parentID,...parts)=>({info:{role:'assistant',id,parentID,time:{created:11,completed:19}},parts})
const tool=(command,exit=0,count=17)=>({type:'tool',tool:'bash',state:{status:'completed',metadata:{exit},input:{command,workdir:'private-dir'},output:'private trace\nℹ tests '+count+'\nℹ pass '+(count-exit)+'\nℹ fail '+exit+'\nℹ skipped 0\n'}})
const receipt={type:'text',text:'盘点依据共 17 项。\nBH_RESULT {"bindingKey":"internal-key"}'}
const messages=[
  user('old','前一轮'),assistant('a0','old',tool('node --test',0,98)),
  user('msg_01','【BH 节点任务】核实库存 · wf-1\ninternal-key'),
  assistant('a1','msg_01',tool('node --test',1),{type:'reasoning',text:'private trace'}),
  assistant('a2','msg_01',tool('node --test'),tool('node --test test/added.mjs',0,8)),
  user('msg_02','请解释本次改动'),assistant('a3','msg_02',tool('node --test',0,99),{type:'text',text:'补充沟通'}),
  user('msg_03','请只整理刚才的结果，不要重复执行，也不要调用工具。缺少回执\nBH_RESULT {"bindingKey":"internal-key"}'),
  assistant('a4','msg_03',receipt),
]
test('14 · 会话展示可读正文和工具进度，去掉回执、内部指令和工具参数',()=>{
 const rows=publicMessages(messages)
 const toolRow=rows.find(x=>x.id==='a1')
 assert.match(toolRow.text,/执行命令/)
 assert.match(toolRow.text,/失败|异常/)
 assert.equal(rows.at(-1).text,'盘点依据共 17 项。')
 assert.equal(rows.find(x=>x.id==='msg_02').text,'请解释本次改动')
 assert.doesNotMatch(JSON.stringify(rows),/private|internal-key|BH_RESULT|added\.mjs|请只整理/)
 assert.equal(publicMessages([assistant('a5','msg_03',{type:'text',text:'已验证 17 项。\nBH_RESULT {"bindingKey":"incomplete'})])[0].text,'已验证 17 项。')
})
test('03/15 · 执行器计数只取绑定请求，排除另一轮与用户聊天，保留先失败后成功且不重复累计',()=>{
 const turns=attemptMessages(messages,record)
 assert.deepEqual(turns.map(m=>m.info.id),['msg_01','a1','a2','msg_03','a4'])
 const proof=executionEvidence(turns,record)
 assert.equal(proof.unresolved,false)
 assert.deepEqual(proof.checks.map(x=>[x.total,x.passed,x.failed,x.exit]),[[17,16,1,1],[17,17,0,0],[8,8,0,0]])
 assert.match(proof.document.content,/run-order-1/)
 assert.doesNotMatch(JSON.stringify(proof),/private|internal-key|added\.mjs|99|98/)
 assert.equal(executionEvidence(turns.slice(0,2),record).unresolved,true)
})
test('03 · 不识别拼接命令、不从输出片段推算通过、未核实退出码不得报成功',()=>{
 const check=part=>executionEvidence([messages[2],assistant('a1','msg_01',part)],record)
 assert.equal(check(tool('echo node --test')),null)
 assert.equal(check(tool('node --test && echo fabricated')),null)
 const incomplete=tool('node --test')
 delete incomplete.state.metadata.exit
 incomplete.state.metadata.truncated=true
 const proof=check(incomplete)
 assert.equal(proof.checks[0].exit,null)
 assert.equal(proof.checks[0].total,undefined)
 assert.match(proof.document.content,/未知|未记录/)
})
test('14 · 仅提供终端的执行器也能定位当前会话，历史只读',async()=>{
 const service=createSessions('unused',{open:({execution})=>({id:execution.sessionId})})
 const run={status:'running',revision:7,nodes:{api:{execution:{sessionId:'s1',runId:'r1'},history:[]}}}
 const query=new URLSearchParams()
 const meta=await service.invoke(run,'api',null,{},query)
 assert.equal(meta.canOpen,true)
 assert.equal(meta.canSend,false)
 assert.deepEqual(meta.messages,[])
 assert.deepEqual(await service.invoke(run,'api','open',{revision:7},query),{id:'s1'})
 await assert.rejects(service.invoke({...run,status:'stopped'},'api','open',{revision:7},query),/仅供查看/)
})

test('03/10 · 忙时提示本会话卡点，格式补问只发一次，普通聊天不能交回结果',async()=>{
 const {observeAttempt}=await import('../../tools/bh-console-api/workflows/execution-observer.mjs')
 const now=Date.parse('2026-01-01T00:05:00Z')
 const input={binding:{key:'ref'},node:{expected:'报告.md'},run:{status:'running'}}
 const item={...record,sessionId:'ses_one',submittedAt:'2026-01-01T00:01:00Z',formatRequestedAt:'2026-01-01T00:02:00Z'}
 let events=messages.slice(0,7)
 const client={isBusy:async()=>true,pending:async()=> '等待工具授权',messages:async()=>events}
 const busy=await observeAttempt(item,input,client,now)
 assert.match(busy.probeError,/授权/)
 assert.equal(busy.status,'running')
 client.isBusy=async()=>false
 const formatted={type:'text',text:'盘点记录，库存共 17 件。\nBH_RESULT '+JSON.stringify({bindingKey:'ref',outcome:'pass',completed:true,summary:'17 件'})}
 events=[messages[2],assistant('a1','msg_01',{type:'text',text:'未交回回执'}),messages[5],assistant('a2','msg_02',formatted)]
 const missing=await observeAttempt({...item,formatRequest:null},input,client,now)
 assert.equal(missing.status,'format')
 const lost=await observeAttempt(item,input,client,now)
 assert.equal(lost.status,'workflow_unconfirmed')
 events.push(messages[7],assistant('a3','msg_03',formatted))
 const ok=await observeAttempt(item,input,client,now)
 assert.equal(ok.status,'success')
 assert.equal(ok.workflowReport.summary,'17 件')
 assert.equal(ok.workflowReport.documents.length,1)
 events.splice(1,0,messages[3])
 const bad=await observeAttempt(item,input,client,now)
 assert.match(bad.workflowReport.verificationIssue,/失败/)
 assert.equal(bad.workflowReport.documents.length,2)
 events.splice(2,0,messages[4])
 const fixed=await observeAttempt(item,input,client,now)
 assert.equal(fixed.workflowReport.verificationIssue,undefined)
 assert.equal(fixed.workflowReport.documents.length,2)
 // Even a valid-looking final reply cannot sign off a formatter that
 // called an undeclared tool. Tools in the original run are not affected.
 events.splice(-1,0,assistant('format-tool','msg_03',{type:'tool',tool:'fixture_read',state:{status:'completed'}}))
 const changed=await observeAttempt(item,input,client,now)
 assert.equal(changed.status,'workflow_unconfirmed')
 assert.match(changed.error,/整理.*工具/)
 assert.equal(changed.workflowReport,undefined)
})

test('原派工被打断后只接收紧邻补充轮次的有效同绑定回执',async()=>{
  const {observeAttempt}=await import('../../tools/bh-console-api/workflows/execution-observer.mjs')
  const input={binding:{key:'ref'},node:{expected:'报告.md'},run:{status:'running'}}
  const item={...record,formatRequest:null,sessionId:'ses_one',submittedAt:new Date(1).toISOString()}
  const interrupted=assistant('a','msg_01')
  interrupted.info.error={name:'MessageAbortedError'}
  const extra=user('follow','简短一点')
  extra.info.time.created=20
  const part={type:'text',text:'验收证据正文\nBH_RESULT {"bindingKey":"ref","outcome":"pass","completed":true,"summary":"已核对"}'}
  const end=assistant('b','follow',tool('node --test',1),part)
  Object.assign(end.info,{finish:'stop',time:{created:21,completed:22}})
  const events=[messages[2],interrupted,extra,end]
  const observe=()=>observeAttempt(item,input,{isBusy:async()=>false,messages:async()=>events},120000)
  const result=await observe()
  assert.equal(result.status,'success')
  assert.equal(result.continuationMessageId,'follow')
  assert.match(result.workflowReport.verificationIssue,/失败/)
  end.info.parentID='elsewhere'
  assert.equal((await observe()).status,'workflow_unconfirmed')
  end.info.parentID='follow'
  part.text=part.text.replace('ref','stale')
  assert.equal((await observe()).status,'workflow_unconfirmed')
  part.text='普通聊天'
  assert.equal((await observe()).status,'workflow_unconfirmed')
})
