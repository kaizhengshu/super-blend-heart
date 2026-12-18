import {receive} from '../workflow/domain/receipt.mjs'
import {dispatchBudget} from '../workflow/domain/dispatch-limit.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {checkCases} from '../workflow/program-check.mjs'
import {observeAttempt} from '../../tools/bh-console-api/workflows/execution-observer.mjs'
import {taskPrompt} from '../../tools/bh-console-api/workflows/model-contract.mjs'
import {createDelivery} from '../workflow/delivery.mjs'
import {receiptIssue} from '../workflow/domain/evidence.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
const node={kind:'prompt',id:'cases',name:'生成用例',minCases:10,prompt:'生成用例'}
const run={id:'example',inputs:{requestId:'request',requirement:'退款'},executionPolicy:{outputVersion:2},template:{steps:[{nodes:[node]}]}}
const binding={key:'only-this-run'}
const state={id:node.id,binding,execution:{runId:'run1',jobId:'job1'}}
const data={node,run,binding,state,materials:[],dependencies:[]}
const raw=JSON.stringify(Array.from({length:5},(_,id)=>({id})))
const record={id:'run1',sessionId:'ses',initialMessageId:'msg_1',submittedAt:new Date().toISOString()}
const client={isBusy:async()=>false,messages:async()=>[
  {info:{role:'user',id:'msg_1',time:{created:10}},parts:[]},
  {info:{role:'assistant',id:'msg_2',parentID:'msg_1',finish:'stop',time:{created:11,completed:19}},parts:[{type:'text',text:raw}]}
]}
test('新节点无需尾行，五条执行成功，十条程序验收未过，保留原文',async t=>{
  assert.doesNotMatch(taskPrompt(data,[]),/BH_RESULT/)
  const result=await observeAttempt(record,data,client)
  assert.equal(result.status,'success')
  const dir=mkdtempSync(join(tmpdir(),'bh-native-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const delivery=createDelivery(dir,{})
  const receipt=delivery.receive(run,state,{...state.execution,report:result.workflowReport})
  assert.equal(delivery.read(run,receipt.artifacts[0].digest),raw)
  assert.match(receiptIssue(node,receipt),/补齐 5/)
  assert.equal(receipt.program.status,'rejected')
})
test('待授权、忙和旧协议均不走原文放行',async()=>{
  for(const extra of [{pending:async()=>'wait'},{isBusy:async()=>true}])
    assert.equal((await observeAttempt(record,data,{...client,...extra})).status,'running')
  assert.equal((await observeAttempt(record,{...data,run:{...run,executionPolicy:{}}},client)).status,'format')
})
test('程序检查按唯一编号，拒绝错格式及无效数量',()=>{
  assert.equal(checkCases(raw,5).status,'passed')
  assert.equal(checkCases('[{"id":1},{"id":"1 "}]',2).count,1)
  assert.equal(checkCases('{}',1).status,'rejected')
  assert.throws(()=>checkCases(raw,0))
})

test('程序验收限次返工，保留原证据，重发通知不重复计费',()=>{
  const current={...state,status:'running',attempt:1,history:[]}
  const flow=structuredClone(run)
  flow.nodes={cases:current}
  flow.events=[]
  flow.template.steps[0].nodes[0].repairLimit=1
  flow.executionPolicy.extraDispatchLimit=1
  const cmd={nodeId:'cases',receipt:{binding,summary:'已交',completed:true,outcome:'pass',program:checkCases(raw,10),artifacts:[{digest:'1'}]}}
  receive(flow,cmd,{now:'2026-12-17'})
  receive(flow,cmd,{now:'2026-12-17'})
  assert.equal(current.status,'pending')
  assert.match(current.note,/补齐 5/)
  assert.equal(current.history.length,1)
  assert.equal(dispatchBudget(flow,'cases').allowed,true)
  Object.assign(current,{status:'running',attempt:2,binding,execution:{runId:'run2'}})
  receive(flow,cmd,{now:'2026-12-17'})
  assert.equal(current.status,'failed')
  assert.equal(dispatchBudget(flow,'cases').allowed,false)
  assert.equal(dispatchBudget(flow,'new').allowed,true)
})

test('空回复须正常终止并静默后才允许一次确认，确认中不再重复询问',async()=>{
  const empty=await client.messages()
  empty[1].parts=[]
  const idle={...client,messages:async()=>empty}
  const now=Date.now()+120000
  assert.equal((await observeAttempt(record,data,idle,now)).status,'format')
  assert.equal((await observeAttempt({...record,formatRequest:'q',formatRequestedAt:new Date().toISOString()},data,idle,now)).status,'workflow_unconfirmed')
  assert.equal((await observeAttempt(record,data,{...idle,pending:async()=>true},now)).status,'workflow_unconfirmed')
})

test('设计器结构试跑覆盖程序验收和 Pack 多文件交接',async()=>{
  const {createDesigner}=await import('../workflow/designer.mjs')
  const tpl={...run.template,id:'example',name:'例子',version:'1',source:'personal',steps:[
    {nodes:[{...node,repairLimit:2}]},
    {nodes:[{id:'pack',kind:'pack',packId:'example',name:'产物',prompt:'生成',sharedFiles:['a.md','b.md']}]}
  ]}
  const result=createDesigner({prepare:x=>x},{}).trial(tpl)
  assert.ok(result.checks.every(check=>check.ok))
})
