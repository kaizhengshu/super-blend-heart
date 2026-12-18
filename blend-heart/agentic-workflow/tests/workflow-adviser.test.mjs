import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate} from 'node:timers/promises'
import {sha} from '../workflow/data.mjs'
import {createRun,transition,nodeDependencies} from '../workflow/domain/index.mjs'
import {createAdviser,decisionOf,reviewPrompt} from '../../tools/bh-console-api/workflows/adviser.mjs'

// Synthetic, bound inputs only. This fixture never contacts a provider or a business repository.
function example(){
  const bodies=new Map(),reads=[]
  function file(name,content,role){
    const digest=sha(content)
    bodies.set(digest,content)
    return {name,digest,size:Buffer.byteLength(content),...(role&&{role})}
  }
  const request=file('需求.md','财务核对门店退款','requirement')
  const standard=file('取整约定.md','先汇总、后取整','instruction')
  const source=file('接口验收.md','订单样例 10.235 元。')
  const report=file('实现说明.md','提交方说明已调整舍入模式。')
  const tests=file('回归记录.md','用例 C17，输入 10.235，预期 10.24，实际 10.24。')
  const upstream={id:'contract',kind:'prompt',name:'接口设计',agreements:['unit'],systemId:'orders'}
  const node={id:'finance',kind:'prompt',name:'财务处理',prompt:'落实本次退款规则',expected:'实现说明.md',
    acceptance:'边界金额相符',agreements:['rounding'],materials:[standard],writes:true}
  const before={systemId:'ledger',branch:'fix/rounding',commit:'a312b',dirty:true,changes:[' M prior.md']}
  const after={...before,changes:[' M prior.md',' M ledger.js','?? rounding.test.js'],path:'不得携带本机路径'}
  const receipt={summary:'完成退款计算',outcome:'pass',fields:{rounding:'HALF_UP',other:'非约定字段'},
    git:[after],branch:after.branch,commit:after.commit,artifacts:[report,tests]}
  const state={id:node.id,attempt:3,history:[
    {attempt:1,execution:{sessionId:'older'},receipt:{outcome:'fail',summary:'废弃尝试的无关正文'}},
    {attempt:2,note:'返工时保留原流水号',receipt:{outcome:'question',summary:'金额尾数如何处理？'}},
  ],execution:{sessionId:'worker',git:[before]},note:'财务答复：按分四舍五入。',receipt}
  const dep={nodeId:upstream.id,attempt:1,role:'upstream',summary:'门店接口已确认',fields:{unit:'元'},artifacts:[source]}
  const run={id:'demo',inputs:{requirement:'按退款口径核算',instructions:'保留两位小数',systemIds:['orders','ledger'],
    materials:[request]},template:{steps:[{nodes:[upstream]},{nodes:[node]}]},nodes:{
    finance:state,contract:{id:'contract',attempt:1,execution:{sessionId:'writer'},receipt:{...dep,
      git:[{systemId:'orders',branch:'feat/orders',dirty:false,changes:[]}]},note:'接口沿用原流水号'},
    sibling:{execution:{sessionId:'other'},note:'旁路敏感内容',receipt:{artifacts:[{digest:'unrelated'}]}}
  }}
  const materials=[request,standard].map(ref=>({...ref,content:bodies.get(ref.digest)}))
  const decision={key:sha('review'),kind:'peer'}
  const data={run,node,state,decision,dependencies:[dep],materials,read:d=>{reads.push(d);return bodies.get(d)}}
  const answer={key:decision.key,outcome:'pass',note:'已对照财务答复和 C17 记录核实金额',sourceDigests:[...bodies.keys()]}
  return {data,bodies,reads,answer,request,standard,source,report,tests}
}

test('复核接收实际需求、问题与答复、来源限定的正文以及本次各系统前后快照',()=>{
  const {data,reads,report,tests,source}=example()
  data.materials.push({name:'旁路记录',digest:'n/a',content:'旁路敏感内容'})
  const prompt=reviewPrompt(data)
  for(const value of ['按退款口径核算','保留两位小数','财务核对门店退款','先汇总、后取整','返工时保留原流水号',
    '金额尾数如何处理？','财务答复：按分四舍五入。','边界金额相符','订单样例 10.235 元','提交方说明已调整',
    '用例 C17','HALF_UP','orders','ledger','fix/rounding','feat/orders',' M prior.md','?? rounding.test.js','a312b'])
    assert.ok(prompt.includes(value),value)
  for(const secret of ['非约定字段','旁路敏感内容','不得携带本机路径','废弃尝试的无关正文','worker','writer'])
    assert.ok(!prompt.includes(secret),secret)
  assert.deepEqual(new Set(reads),new Set([source.digest,report.digest,tests.digest]))
})

test('版本锁定的资料、纪要及产物需要全部引用，正文缺失、变更和预算溢出不作通过',()=>{
  const {data,answer,bodies,tests,standard}=example()
  const text='会议记录，保留原流水号。'
  const minutes={digest:sha(text),name:'纪要.md',size:Buffer.byteLength(text)}
  bodies.set(minutes.digest,text)
  data.dependencies[0].approval={outcome:'approve',minutes,via:'human',by:'不应复制的会话'}
  const prompt=reviewPrompt(data)
  assert.ok(prompt.includes(text))
  assert.ok(!prompt.includes('不应复制的会话'))
  assert.throws(()=>decisionOf(answer,data,'reviewer'))
  answer.sourceDigests.push(minutes.digest)
  assert.equal(decisionOf(answer,data,'reviewer').outcome,'pass')
  for(const omit of [standard.digest,tests.digest]){
    assert.throws(()=>decisionOf({...answer,sourceDigests:answer.sourceDigests.filter(x=>x!==omit)},data,'reviewer'))
  }
  data.materials[0].content='已替换'
  assert.throws(()=>reviewPrompt(data))
  data.materials.shift()
  assert.throws(()=>reviewPrompt(data))
  const missing=example()
  missing.bodies.delete(missing.tests.digest)
  assert.throws(()=>reviewPrompt(missing.data))
  const huge=example()
  huge.data.run.inputs.requirement='重要条件'.repeat(15000)
  assert.throws(()=>reviewPrompt(huge.data),/过长|上限/)
})

test('同摘要资料不能代替丢失的交付正文，前置产物也不能替代当前提交',()=>{
  const {data,bodies,tests,reads}=example()
  const ref={...tests,role:'reference'}
  data.run.inputs.materials.push(ref)
  data.materials.push({...ref,content:bodies.get(ref.digest)})
  assert.equal(reviewPrompt(data).split('用例 C17').length,2)
  assert.ok(reads.includes(tests.digest))
  bodies.delete(tests.digest)
  assert.throws(()=>reviewPrompt(data),/缺失|不可读/)
  data.state.receipt.artifacts=[]
  assert.throws(()=>reviewPrompt(data),/本次|当前/)
})

function sandbox(t){
  const dir=mkdtempSync(join(tmpdir(),'bh-review-test-'))
  const original=process.env.SUPERAGENT_STATE_DIR
  process.env.SUPERAGENT_STATE_DIR=dir
  t.after(()=>{
    if(original===undefined)delete process.env.SUPERAGENT_STATE_DIR
    else process.env.SUPERAGENT_STATE_DIR=original
    rmSync(dir,{recursive:true,force:true})
  })
}

function fake(answer,{sid='reviewer',extra=[],reverse=false,occupied=false}={}){
  const calls=[],messages=occupied?[{info:{id:'existing',role:'user'}}]:[]
  const client={
    async start(opts){assert.equal(opts.sessionId,undefined);return sid},
    messageId(){return 'request-review'},
    async prompt(sessionId,opts){
      calls.push({sessionId,...opts})
      messages.push({info:{id:opts.id,role:'user',time:{created:10}}},...extra,
        {info:{id:'reply',role:'assistant',parentID:opts.id,time:{created:20,completed:30}},parts:[{type:'text',text:JSON.stringify(answer)}]})
      return {status:'accepted',id:opts.id}
    },
    async messages(){return reverse?[...messages].reverse():messages}
  }
  const provider={available:()=>true,client}
  return {provider,calls}
}

test('流程助手只读请求装配动态资源与局部修改规则',async()=>{
  const {provider,calls}=fake({patch:{name:'新版'}})
  const adviser=createAdviser(provider,()=>({scripts:[],taskTemplates:[]}))
  const result=await adviser.propose({instruction:'改名',template:{steps:[{nodes:[]}]},library:[],personal:[]})
  assert.deepEqual(result.template,{patch:{name:'新版'}})
  assert.equal(calls[0].readOnly,true)
  assert.equal(calls[0].freshToolFree,true)
  assert.match(calls[0].system,/禁止调用工具/)
  assert.match(calls[0].text,/局部|只列出发生变化/)
  assert.equal(JSON.parse(calls[0].text.split('\n').at(-1)).request,'改名')
})

async function poll(adviser,data){
  for(let i=0;i<15;i++){
    await setImmediate()
    const value=adviser.decide({...data,first:false})
    if(!value?.pending)return value
  }
  assert.fail('未收到确认或转人工结论')
}

test('新只读会话可倒序取回同一轮结果；重启复用绑定记录，原文变化不能重放结论',async t=>{
  sandbox(t)
  const {data,answer}=example(),{provider,calls}=fake(answer,{reverse:true})
  const adviser=createAdviser(provider)
  assert.ok(adviser.decide({...data,first:true}).pending)
  await setImmediate()
  const restarted=createAdviser(provider)
  assert.equal((await poll(restarted,data)).outcome,'pass')
  assert.equal(calls.length,1)
  assert.equal(calls[0].readOnly,true)
  assert.equal(calls[0].freshToolFree,true)
  assert.equal(calls[0].agentId,'plan')
  data.state.note='财务修订为向下取整'
  assert.equal((await poll(restarted,data))?.outcome,'unknown')
  assert.equal(calls.length,1)
})

test('工作会话、前置会话、混入其他轮次、工具调用或不充分证据都转给人处理',async t=>{
  sandbox(t)
  for(const options of [{sid:'worker'},{sid:'writer'},{sid:'older'},{occupied:true},
    {extra:[{info:{id:'another-request',role:'user',time:{created:15}}}]},
    {extra:[{info:{role:'assistant'},parts:[{type:'tool'}]}]},
    {missing:true},{insufficient:true}]){
    const {data,answer}=example()
    answer.key=data.decision.key=sha(JSON.stringify(options))
    if(options.missing)answer.sourceDigests=[]
    if(options.insufficient)answer.outcome='unknown'
    const {provider,calls}=fake(answer,options)
    const adviser=createAdviser(provider)
    adviser.decide({...data,first:true})
    assert.equal((await poll(adviser,data))?.outcome,'unknown',JSON.stringify(options))
    if(options.sid||options.occupied)assert.equal(calls.length,0)
  }
})

test('模型仍在思考时轮询不反复读取正文，材料变化后不能应用旧请求的通过结果',async t=>{
  sandbox(t)
  const {data,reads,answer}=example(),{provider}=fake(answer)
  const actual=provider.client.messages
  let waiting=true
  provider.client.messages=async()=>waiting?[]:actual()
  const adviser=createAdviser(provider)
  assert.ok(adviser.decide({...data,first:true}).pending)
  await setImmediate()
  const initialReads=reads.length
  for(let i=0;i<4;i++){
    assert.ok(adviser.decide({...data,first:false}).pending)
    await setImmediate()
  }
  assert.equal(reads.length,initialReads)
  data.run.inputs.instructions='汇总前先取整'
  waiting=false
  assert.equal((await poll(adviser,data)).outcome,'unknown')
})

test('真实领域的两次财务问答交给复核，复核通过仍停在未授权的人工节点',()=>{
  const now='2026-12-16T12:00:00.000Z'
  const node={id:'settle',kind:'prompt',name:'退款结算',prompt:'完成门店结算',
    expected:'回归依据.md',acceptance:'核对尾数和跨日退款边界',manual:true,peerReview:true,checklist:['财务已签字']}
  const template={id:'demo',source:'personal',name:'退款',steps:[{nodes:[node]}]}
  let run=createRun({id:'wf-demo',template,inputs:{requirement:'对账',instructions:'结算金额保留两位'},now})
  const apply=(type,details={})=>{run=transition(run,{type,nodeId:node.id,...details},{now})}
  const submit=receipt=>apply('receipt',{receipt:{binding:run.nodes.settle.binding,...receipt}})
  for(const [question,note] of [['何时取整？','汇总后取整。'],['跨日怎么算？','按实际入账日。']]){
    apply('tick')
    submit({outcome:'question',summary:question})
    apply('answer',{note})
  }
  const content='C17 预期和实测均为 10.24 元，C18 于实际到账日入账。'
  const file={name:node.expected,digest:sha(content),size:Buffer.byteLength(content)}
  apply('tick')
  submit({outcome:'pass',summary:'已提交',artifacts:[file]})
  const state=run.nodes.settle
  const data={run,node,state,decision:state.decision,dependencies:nodeDependencies(run,node.id),read:()=>content}
  const prompt=reviewPrompt(data)
  for(const text of ['何时取整？','汇总后取整。','跨日怎么算？','按实际入账日。',content])assert.ok(prompt.includes(text),text)
  const result=decisionOf({outcome:'pass',key:state.decision.key,note:'C17 和 C18 有记录',sourceDigests:[file.digest]},data,'reviewer')
  apply('decision',result)
  assert.equal(run.nodes.settle.peer.via,'ai')
  assert.equal(run.nodes.settle.review,'approval')
  assert.equal(run.nodes.settle.decision,undefined)
  assert.equal(run.nodes.settle.approval,undefined)
})

test('资料超预算或已丢失时明确交给人，不发送截断的请求',async t=>{
  sandbox(t)
  for(const missing of [false,true]){
    const {data,answer,bodies,tests}=example()
    data.decision.key=sha(String(missing))
    if(missing)bodies.delete(tests.digest)
    else data.run.inputs.instructions='大'.repeat(61000)
    const {provider,calls}=fake(answer)
    const adviser=createAdviser(provider)
    adviser.decide({...data,first:true})
    const outcome=await poll(adviser,data)
    assert.equal(outcome.outcome,'unknown')
    assert.match(outcome.note,missing?/不可读|缺失/:/过长/)
    assert.equal(calls.length,0)
  }
})

test('需求拟题使用独立只读模型会话，只取绑定到请求的 JSON 回复',async()=>{
  const {provider,calls}=fake({title:'提高预付行李券抵扣上限'})
  const adviser=createAdviser(provider)
  const input={requirement:'要求修改商城行李券折扣上限',template:'航旅研发'}
  assert.equal(await adviser.suggestRunTitle(input),'提高预付行李券抵扣上限')
  assert.deepEqual(JSON.parse(calls[0].text),input)
  assert.equal(calls[0].readOnly,true)
  assert.equal(calls[0].agentId,'plan')
  assert.equal(await createAdviser({available:()=>false}).suggestRunTitle(input),'')
})
