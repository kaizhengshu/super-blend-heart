import test from 'node:test'
import assert from 'node:assert/strict'
import { parseResult, taskPrompt } from '../../tools/bh-console-api/workflows/model-contract.mjs'
const binding={key:'only-this-attempt',inputDigest:'v1'}
const node={name:'核对交易单',expected:'验证记录.md',prompt:'验证状态',acceptance:'验收条件',agreements:['unit']}
const data={run:{id:'sample',inputs:{requirement:'统计',instructions:'只读',systemIds:[]}},node,binding,materials:[],dependencies:[],state:{note:'按件处理'}}
const body={outcome:'pass',completed:true,bindingKey:binding.key,summary:'成交8件',fields:{unit:'件'}}
const make=(obj=body,text='共8件')=>text+'\nBH_RESULT '+JSON.stringify(obj)
test('模型的空闲、错误绑定、旧文本和自报通过均不构成交付，严格解析本轮交付',()=>{
  const lines=taskPrompt(data,[])
  for(const part of [binding.key,'统计','只读','验证状态','验收条件','按件处理','unit'])assert.ok(lines.includes(part),part)
  const report=parseResult(make(),data)
  assert.equal(report.documents[0].name,'验证记录.md')
  assert.equal(report.documents[0].content,'共8件')
  assert.throws(()=>parseResult(make({...body,bindingKey:'earlier'}),data),/尝试/)
  assert.throws(()=>parseResult(make()+'\n还要确认业务',data),/回执/)
  assert.throws(()=>parseResult('已完成',data),/回执/)
  assert.throws(()=>parseResult(make(body,''),data),/正文/)
  assert.equal(parseResult(make({...body,completed:false,outcome:'question',summary:'精度？'},''),data).outcome,'question')
})


test('AI 复核必须来自隔离的新会话并能定位有效证据，代批覆盖作者清单',async()=>{
  const {reviewPrompt,decisionOf,proposalOf}=await import('../../tools/bh-console-api/workflows/adviser.mjs')
  const decision={key:'review-key',kind:'approval'}
  const sample={...data,node:{...node,checklist:['核实金额']},state:{...data.state,execution:{sessionId:'worker'}},decision,
    dependencies:[{nodeId:'api',artifacts:[{name:'原始记录',digest:'d1'}]}],read:()=> '真实证据-42'}
  assert.match(reviewPrompt(sample),/真实证据-42/)
  const answer={outcome:'pass',checked:['核实金额'],key:decision.key,sourceDigests:['d1'],note:'依据'}
  for(const bad of [{sourceDigests:[]},{checked:[]},{key:'stale'},{note:''}]){
    assert.throws(()=>decisionOf({...answer,...bad},sample,'review-session'))
  }
  assert.throws(()=>decisionOf(answer,sample,'worker'))
  const result=decisionOf(answer,sample,'review-session')
  assert.equal(result.outcome,'pass')
  assert.ok(result.by.includes('review-session'))
  assert.throws(()=>proposalOf({name:'非法',steps:[{nodes:[{kind:'script',scriptId:'never'}]}]},[]))
  assert.equal(proposalOf({name:'手工',steps:[{nodes:[{id:'a',name:'确认',kind:'human'}]}]},[]).name,'手工')
})


test('03 · 换行、标题和完整的回执仍不能把一句完成宣言当交付正文',()=>{
  for(const claim of ['已完成。','全部通过！','## 验收结论\n\n任务已完成。','Done','测试通过，没有问题。']){
    assert.throws(()=>parseResult(make(body,claim),data),/依据|正文/)
  }
  assert.equal(parseResult(make(body,'盘点后共计 8 件。'),data).documents.length,1)
})

test('12 · 作者清单是精确选项，引文或另一任务的条目不能混入',async()=>{
  const {reviewPrompt,decisionOf}=await import('../../tools/bh-console-api/workflows/adviser.mjs')
  const sample={...data,node:{...node,checklist:['核实金额']},decision:{key:'fact',kind:'approval'},
    dependencies:[{nodeId:'n',artifacts:[{name:'原始记录',digest:'x'}]}],read:()=> '1001分退333分'}
  const prompt=reviewPrompt(sample)
  assert.match(prompt,/逐字/)
  assert.match(prompt,/引文/)
  const value={outcome:'pass',key:'fact',checked:['核实金额','1001分退333分'],note:'精确到分',sourceDigests:['x']}
  assert.throws(()=>decisionOf(value,sample,'agent-2'),/清单/)
})

test('03 · 模型交接只采纳明确声明的键，额外对象不进入业务字段，必填错误则补问格式',()=>{
 const extra={...body,fields:{unit:'件',expected:{one:333,two:667},tests:5}}
 assert.deepEqual(parseResult(make(extra),data).fields,{unit:'件'})
 assert.deepEqual(parseResult(make(extra),{...data,node:{...node,agreements:[]}}).fields,{})
 for(const fields of [{},{unit:3},{unit:['件']},{unit:' '}])assert.throws(()=>parseResult(make({...body,fields}),data),/unit/)
 assert.deepEqual(parseResult(make({...body,fields:{}}),{...data,state:{phase:'design'}}).fields,{})
})

test('10/12 · 财务回答与技术重试意见传给执行和复核，新需求不会继承旧答复',async()=>{
 const {createRun,transition}=await import('../workflow/domain/index.mjs')
 const {reviewPrompt}=await import('../../tools/bh-console-api/workflows/adviser.mjs')
 const ctx={now:'2026-12-16T12:00:00Z'}
 const n={...node,id:'account',kind:'prompt'}
 let r=createRun({id:'trial',template:{steps:[{nodes:[n]}]},inputs:{requirement:'试算',materials:[]},now:ctx.now})
 const act=(type,args={})=>{r=transition(r,{type,nodeId:n.id,...args},ctx)}
 const result=(outcome,summary)=>act('receipt',{receipt:{binding:r.nodes.account.binding,outcome,summary}})
 act('tick')
 result('question','退两件是多少？')
 act('answer',{note:'财务确定退 667 分'})
 act('tick')
 result('fail','工具暂时出错')
 act('retry',{note:'重做用例'})
 act('tick')
 const state=r.nodes.account
 const packet={...data,run:r,node:n,state:{...state,receipt:{artifacts:[{name:'试算',digest:'d'}]}},decision:{kind:'peer'},read:()=> '报告内容'}
 for(const prompt of [taskPrompt(packet,[]),reviewPrompt(packet)]){
   assert.match(prompt,/退两件是多少/)
   assert.match(prompt,/退 667 分/)
   assert.match(prompt,/重做用例/)
 }
 result('fail','会话中断')
 act('change',{patch:{prompt:'核实退两件改为三件'},selected:['account']})
 act('tick')
 assert.doesNotMatch(taskPrompt({...packet,state:r.nodes.account},[]),/退 667 分/)
})

test('被授权的正文和版本仍可读，执行提示不暴露清单路径、审批人或内部定位',()=>{
 const prompt=taskPrompt({...data,node:{...node,inputRefs:[{nodeId:'source',type:'artifact',key:'design.bundle'}]},
   read:d=>d==='sealed-file'?'本轮验收文档正文':assert.fail('不得读取未绑定内容'),
   dependencies:[{role:'upstream',nodeId:'source',name:'设计',attempt:1,artifacts:[{artifactKey:'design.bundle',
     origin:'topic',name:'接口.md',relativePath:'shared/接口.md',digest:'sealed-file',sourceAttempt:1,
     sourceBindingKey:'binding-1',sourcePhase:'design',manifestDigest:'manifest-only-proof',
     manifestPath:'internal/design-list.json',sourceApproval:{by:'internal-approver'},localLocator:'internal/private-path'}]}]},[])
 assert.match(prompt,/shared\/接口\.md/)
 assert.match(prompt,/manifest-only-proof/)
 assert.match(prompt,/本轮验收文档正文/)
 assert.doesNotMatch(prompt,/internal\/|sourceApproval|manifestPath|localLocator/)
})
