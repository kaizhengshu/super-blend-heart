import test from 'node:test'
import assert from 'node:assert/strict'
import * as domain from '../workflow/domain/index.mjs'

const { createRun, validateTemplate, transition, controls, nodeDependencies, affected }=domain

const now = '2026-12-16T06:00:00.000Z'
const node = (id, properties={}) => ({
  id, name: id, kind:'prompt', prompt:'核查剩余库存', expected:'库存变动报告', acceptance:'单位正确', ...properties,
})
const template = (...groups)=>({id:'day',name:'日夜交接',source:'team',version:'1',digest:'a'.repeat(64),
  steps:groups.map(g=>({nodes:[g].flat()}))})
const launch = (...groups)=>createRun({id:'wf-test',template:template(...groups),inputs:{requirement:'库存调整'},now})

test('发起时锁定输入和模板，等待首次推进前不产生派工或修改原数据',()=>{
  const config=template(node('req'))
  const inputs={requirement:'门店库存',instructions:'复用原接口',systemIds:['store']}
  const r=createRun({id:'wf-start',template:config,inputs,now})
  config.steps[0].nodes[0].version='2'
  inputs.systemIds.push('other')
  assert.equal(r.template.steps[0].nodes[0].version,undefined)
  assert.deepEqual(r.inputs.systemIds,['store'])
  assert.equal(r.nodes.req.status,'pending')
  assert.equal(r.nodes.req.binding,undefined)
  assert.equal(r.status,'pending')
  assert.equal(r.createdAt,now)
  assert.deepEqual(JSON.parse(JSON.stringify(r)),r)
})

test('拒绝重复节点、无效时段、类型错配与无效循环，允许不相交返工及整组并行',()=>{
  const check=(id,target,limit=3)=>node(id,{loop:{target,limit,mode:'all'}})
  const bad=[
    [[],/步骤/],[[[]],/步骤/],
    [[node('x'),node('x')],/重复/],
    [[node('__proto__')],/标识/],
    [[node('x',{window:'20:00-27:00'})],/时间|窗口/],
    [[node('x',{window:'08:00-08:00'})],/时间|窗口/],
    [[node('x',{kind:'script'})],/脚本/],
    [[node('x',{kind:'pack'})],/Pack/],
    [[node('x',{designGate:true})],/设计/],
    [[node('x',{repairOnly:true})],/修复/],
    [[node('x'),check('y','x',0)],/轮/],
    [[check('x','x')],/返回/],
    [[node('x'),[check('y','x'),node('z')]],/验收/],
    [[[node('p'),node('q')],check('x','q')],/并行/],
    [[node('x'),node('y'),check('z','y'),check('a','x')],/重叠|嵌套|交叉/],
    [[node('x'),node('y'),check('z','x'),check('a','y')],/重叠|嵌套|交叉/],
  ]
  for (const [groups,message] of bad) {
    assert.throws(()=>validateTemplate(template(...groups)),message)
    assert.throws(()=>launch(...groups),message)
  }
  assert.doesNotThrow(()=>launch(node('design'),[node('p'),node('q')],check('qa','design'),node('fix',{repairOnly:true}),check('check','fix')))
})

const step=(run,type,fields={},context={})=>transition(run,{type,...fields},{now,checks:{},...context})
const tick=(run,context)=>step(run,'tick',{},context)
const output=(name='report.md',ch='a')=>({name,digest:ch.repeat(64),size:15})
const receipt=(r,nodeId,override={})=>({
  binding:r.nodes[nodeId].binding,outcome:'pass',summary:nodeId+' 已交付',artifacts:[output()],...override,
})
const submit=(r,id,override={},ctx)=>step(r,'receipt',{nodeId:id,receipt:receipt(r,id,override)},ctx)

test('单节点派工快照在重启后可恢复，空 tick、错误或重复回执不改变状态',()=>{
  const launchRun=launch(node('work'))
  const pristine=structuredClone(launchRun)
  const r=tick(launchRun)
  assert.deepEqual(launchRun,pristine)
  assert.equal(r.status,'running')
  const {binding}=r.nodes.work
  assert.equal(binding.missionId,'wf-test')
  assert.equal(binding.nodeId,'work')
  assert.equal(binding.attempt,1)
  assert.ok(binding.key)
  assert.match(binding.inputDigest,/^[0-9a-f]{64}$/)
  assert.deepEqual(tick(JSON.parse(JSON.stringify(r)),{now:'2026-12-16T07:03:00.000Z'}),r)
  for(const key of Object.keys(binding)) {
    assert.deepEqual(submit(r,'work',{binding:{...binding,[key]:'wrong'}}),r)
  }
  const done=submit(r,'work')
  assert.equal(done.status,'done')
  assert.equal(done.nodes.work.receipt.summary,'work 已交付')
  assert.equal(done.revision,r.revision+1)
  assert.deepEqual(tick(done),done)
  assert.deepEqual(submit(done,'work'),done)
  assert.deepEqual(JSON.parse(JSON.stringify(done)),done)
})

test('会话空闲、自报完成、证据残缺与未决问题都不能放行',()=>{
  const r=tick(launch(node('billing')))
  for(const bad of [
    {outcome:'idle'}, {outcome:'fail'}, {outcome:'reject'}, {artifacts:[]},
    {artifacts:[{...output(),digest:'broken'}]}, {artifacts:[{...output(),size:0}]},
    {artifacts:[{...output(),name:' '}]}, {artifacts:[null]}, {summary:' '},
    {completed:false},{blockedReason:'待处理'}, {openQuestion:'精度？'},
  ]){
    const result=submit(r,'billing',bad)
    assert.equal(result.status,'failed',JSON.stringify(bad))
    assert.ok(result.nodes.billing.reason)
  }
  const handoff=tick(launch(node('bill',{agreements:['unit']})))
  assert.equal(submit(handoff,'bill').status,'failed')
  assert.equal(submit(handoff,'bill',{fields:{unit:'件'}}).status,'done')
})

const act=(r,type,nodeId,fields={},ctx)=>step(r,type,{nodeId,revision:r.revision,...fields},ctx)
const can=(r,context={})=>controls(r,{now,checks:{},...context})

test('失败重试保留历史，拒绝已过期的审批和历史尝试回调',()=>{
  const first=tick(launch(node('req')))
  first.nodes.req.execution={jobId:'j1',runId:'run1',sessionId:'s1'}
  const failed=submit(first,'req',{outcome:'fail',summary:'连接失败',artifacts:[]})
  assert.ok(can(failed).nodes.req.includes('retry'))
  assert.throws(()=>act(failed,'retry','req',{revision:first.revision}),/版本|过期/)
  const retry=tick(act(failed,'retry','req',{note:'请用已有连接'}))
  assert.equal(retry.nodes.req.execution,undefined)
  assert.equal(retry.nodes.req.attempt,2)
  assert.equal(retry.nodes.req.note,'请用已有连接')
  assert.ok(retry.nodes.req.history.some(h=>h.execution?.runId==='run1'&&h.receipt?.summary==='连接失败'))
  assert.notEqual(retry.nodes.req.binding.inputDigest,first.nodes.req.binding.inputDigest)
  assert.deepEqual(step(retry,'receipt',{nodeId:'req',receipt:receipt(first,'req')}),retry)
  assert.equal(submit(retry,'req').status,'done')
  assert.throws(()=>act(first,'retry','req'))
})

test('暂停允许在途结果回收但不继续派工，终止后旧事件失效',()=>{
  const first=tick(launch(node('a'),node('b')))
  const paused=step(first,'pause')
  assert.equal(paused.status,'paused')
  const collected=tick(submit(paused,'a'))
  assert.equal(collected.nodes.a.status,'done')
  assert.equal(collected.nodes.b.status,'pending')
  assert.equal(collected.status,'paused')
  const active=tick(step(collected,'resume'))
  assert.equal(active.nodes.b.status,'running')
  const stopped=step(active,'stop')
  assert.equal(stopped.status,'stopped')
  assert.deepEqual(submit(stopped,'b'),stopped)
  assert.throws(()=>step(stopped,'resume'))
})

const held= {window:'20:00-08:00'}
const at=now=>({now})
test('北京时间窗口左闭右开，错过整窗提醒一次，跨窗执行可继续',()=>{
  const start=launch(node('w',held))
  const before=tick(start,at('2026-12-16T11:59:59Z'))
  assert.equal(before.status,'waiting')
  assert.equal(before.nodes.w.dueAt,'2026-12-16T12:00:00.000Z')
  assert.equal(tick(before,at('2026-12-16T12:00:00Z')).status,'running')
  assert.equal(tick(before,at('2026-12-16T23:59:59Z')).status,'running')
  const missed=tick(before,at('2026-12-17T00:00:00Z'))
  assert.equal(missed.status,'waiting')
  assert.equal(missed.nodes.w.dueAt,'2026-12-17T12:00:00.000Z')
  assert.equal(missed.events.filter(e=>e.type==='missed-window').length,1)
  assert.deepEqual(tick(missed,at('2026-12-17T01:00:00Z')),missed)
  const running=tick(missed,at('2026-12-17T14:30:00Z'))
  assert.equal(tick(running,at('2026-12-18T00:01:00Z')).nodes.w.status,'running')
})

test('单次提前只覆盖时段，名单固化且派工前重查环境，不污染后续节点',()=>{
  const online={checks:{jdk:true,db:true}}
  const r=tick(launch([
    node('a',held),node('b',{...held,requires:['jdk']}),node('c',{...held,requires:['db']}),
  ],node('next',held)),{checks:{jdk:true}})
  const first=can(r,{checks:{jdk:true}})
  assert.deepEqual(first.advance,['a','b'])
  assert.equal(r.nodes.c.status,'blocked')
  assert.match(r.nodes.c.reason,/db/)
  assert.throws(()=>act(r,'immediate','b'))
  const single=act(r,'immediate','a',{},online)
  assert.equal(single.nodes.a.status,'running')
  assert.equal(single.nodes.b.status,'waiting')
  assert.equal(single.template.steps[0].nodes[0].window,'20:00-08:00')
  const started=step(r,'immediate',{selected:first.advance},{checks:{db:true}})
  assert.equal(started.nodes.a.status,'running')
  assert.equal(started.nodes.b.status,'blocked')
  assert.notEqual(started.nodes.c.status,'running')
  const launched=step(started,'immediate',{},online)
  let finished=launched
  for(const id of ['a','b','c']) finished=submit(finished,id)
  const next=tick(finished,online)
  assert.equal(next.nodes.next.status,'waiting')
  assert.deepEqual(can(next,online).advance,['next'])
  assert.deepEqual(can(step(next,'pause'),online).advance,[])
})

test('只交接本次有效凭据和约定字段，不能提前取得未结束并行组的部分输出',()=>{
  const first=tick(launch([node('a',{agreements:['unit']}),node('b')],node('check')))
  const ready=submit(first,'a',{fields:{unit:'件',privateNotes:'内部讨论'}})
  assert.deepEqual(nodeDependencies(ready,'check'),[])
  const both=submit(ready,'b')
  const deps=nodeDependencies(both,'check')
  assert.deepEqual(deps.map(x=>x.nodeId),['a','b'])
  assert.deepEqual(deps[0].fields,{unit:'件'})
  assert.equal(deps[0].role,'upstream')
  deps[0].artifacts[0].name='无效'
  assert.equal(both.nodes.a.receipt.artifacts[0].name,'report.md')
  const other=submit(ready,'b',{artifacts:[output('report.md','b')]})
  assert.notEqual(tick(both).nodes.check.binding.inputDigest,tick(other).nodes.check.binding.inputDigest)
})

const gate=(id='sign',properties={})=>node(id,{kind:'human',...properties})
test('本地确认绑定本次审批，清单不齐、重复审批、聊天和自动模式都不能越过关口',()=>{
  const passed=submit(tick(launch(node('plan'),gate('sign',{checklist:['合同','用量']}),node('work'))),'plan')
  const waiting=tick(passed)
  assert.equal(waiting.status,'review')
  assert.equal(waiting.nodes.sign.review,'human')
  assert.equal(waiting.nodes.sign.binding,undefined)
  assert.equal(waiting.nodes.sign.decision,undefined)
  assert.deepEqual(can(waiting).advance,[])
  assert.ok(can(waiting).nodes.sign.includes('approve'))
  assert.throws(()=>act(waiting,'immediate','sign'))
  assert.throws(()=>act(waiting,'approve','sign',{checked:['用量']}))
  assert.throws(()=>act(waiting,'answer','sign',{note:'同意'}))
  const accepted=act(waiting,'approve','sign',{checked:['合同','用量'],note:'会议同意'})
  assert.throws(()=>act(accepted,'approve','sign',{revision:waiting.revision}))
  assert.equal(accepted.nodes.sign.approval.by,'human')
  const downstream=tick(accepted)
  assert.equal(downstream.nodes.work.status,'running')
  const deps=nodeDependencies(downstream,'work')
  assert.deepEqual(deps.map(d=>d.nodeId),['plan','sign'])
  assert.equal(deps.at(-1).approval.note,'会议同意')
})

test('审批驳回须说明意见，纯人工退回前一步，执行后审批只重做该目标',()=>{
  const first=tick(submit(tick(launch(node('plan'),gate())),'plan'))
  assert.throws(()=>act(first,'reject','sign',{note:' '}))
  const redo=tick(act(first,'reject','sign',{note:'补退款规则'}))
  assert.equal(redo.nodes.plan.attempt,2)
  assert.equal(redo.nodes.plan.note,'补退款规则')
  assert.equal(redo.nodes.sign.status,'pending')
  const review=tick(submit(redo,'plan'))
  assert.equal(review.nodes.sign.attempt,2)
  const q=submit(tick(launch(node('api',{manual:true}))),'api')
  assert.equal(q.nodes.api.review,'approval')
  const qa=tick(act(q,'reject','api',{note:'金额保留两位'}))
  assert.equal(qa.nodes.api.note,'金额保留两位')
  assert.equal(qa.nodes.api.attempt,2)
  assert.equal(act(submit(qa,'api'),'approve','api').status,'done')
})

test('业务问题只挂起相关分支，答复带到原会话且旧问题不可重答',()=>{
  const first=tick(launch([node('front'),node('bill',{autonomous:true})],node('qa')))
  first.nodes.bill.execution={jobId:'j1',runId:'x1',topicId:'t1',sessionId:'s1'}
  const ask=submit(first,'bill',{outcome:'question',summary:'退款如何取整？',artifacts:[]})
  assert.equal(ask.nodes.bill.review,'question')
  assert.equal(ask.nodes.front.status,'running')
  const ready=tick(submit(ask,'front'))
  assert.equal(ready.nodes.qa.status,'pending')
  assert.ok(can(ready).nodes.bill.includes('answer'))
  assert.throws(()=>act(ready,'approve','bill'))
  assert.throws(()=>act(ready,'answer','bill',{note:' '}))
  const answered=tick(act(ready,'answer','bill',{note:'分以下四舍五入'}))
  assert.equal(answered.nodes.bill.note,'分以下四舍五入')
  assert.deepEqual(answered.nodes.bill.execution,{topicId:'t1',sessionId:'s1'})
  assert.notEqual(answered.nodes.bill.binding.key,first.nodes.bill.binding.key)
  assert.throws(()=>act(answered,'answer','bill',{note:'改为截断'}))
  assert.equal(tick(submit(answered,'bill')).nodes.qa.status,'running')
})

test('Matt 同题同会话执行三个阶段，退回设计后只接纳新设计，单测交回前不交付',()=>{
  const design=tick(launch(node('api',{kind:'pack',packId:'mattpocock',designGate:true})))
  const continuity={branch:'feature/stock',sessionId:'s1',topicId:'t1'}
  design.nodes.api.execution={...continuity,jobId:'j1',runId:'initial'}
  assert.equal(design.nodes.api.binding.phase,'design')
  const firstReview=submit(design,'api')
  assert.equal(firstReview.nodes.api.review,'design')
  const rework=tick(act(firstReview,'reject','api',{note:'补充回滚细节'}))
  assert.deepEqual(rework.nodes.api.execution,continuity)
  assert.equal(rework.nodes.api.phase,'design')
  assert.deepEqual(step(rework,'receipt',{nodeId:'api',receipt:receipt(design,'api')}),rework)
  const secondReview=submit(rework,'api',{summary:'设计 v2'})
  const implement=tick(act(secondReview,'approve','api'))
  assert.equal(implement.nodes.api.phase,'implement')
  assert.deepEqual(implement.nodes.api.execution,continuity)
  const check=tick(submit(implement,'api',{summary:'实现 v2'}))
  assert.equal(check.nodes.api.phase,'test')
  assert.deepEqual(nodeDependencies(check,'api').map(d=>[d.role,d.summary]),[['phase','设计 v2'],['phase','实现 v2']])
  const done=submit(check,'api',{summary:'单测报告'})
  assert.equal(done.status,'done')
  assert.equal(done.nodes.api.history.length,3)
  assert.deepEqual(done.nodes.api.execution,continuity)
})

const decide=(r,id,fields={})=>step(r,'decision',{
  nodeId:id,key:r.nodes[id].decision.key,outcome:'pass',by:'另一个代理',note:'已核实本次交付',...fields,
})
test('AI 复核与授权代批相互独立，只有作者授权且本次未改人工时才发起代批',()=>{
  const state=submit(tick(launch(node('n',{manual:true,peerReview:true,aiApproval:true}))),'n')
  assert.equal(state.nodes.n.decision.kind,'peer')
  const approval=decide(state,'n')
  assert.equal(approval.nodes.n.decision.kind,'approval')
  assert.notEqual(approval.nodes.n.decision.key,state.nodes.n.decision.key)
  assert.equal(approval.nodes.n.status,'review')
  assert.deepEqual(decide(approval,'n',{key:state.nodes.n.decision.key}),approval)
  const done=decide(approval,'n')
  assert.equal(done.nodes.n.approval.by,'另一个代理')
  assert.equal(done.status,'done')
  const forced=createRun({id:'wf-manual',template:template(gate('g',{aiApproval:true})),inputs:{manualApprovals:['g']},now})
  const held=tick(forced)
  assert.equal(held.nodes.g.decision,undefined)
  assert.ok(can(held).nodes.g.includes('approve'))
  const noAuth=tick(launch(gate()))
  assert.deepEqual(step(noAuth,'decision',{nodeId:'sign',outcome:'pass'}),noAuth)
})

test('复核意见不能替代人工确认，授权 AI 无依据或未知时转人工',()=>{
  const review=submit(tick(launch(node('api',{manual:true,peerReview:true}))),'api')
  const manual=decide(review,'api')
  assert.equal(manual.nodes.api.review,'approval')
  assert.equal(manual.nodes.api.decision,undefined)
  assert.equal(manual.nodes.api.status,'review')
  const auto=tick(launch(gate('sign',{aiApproval:true})))
  for(const fields of [{outcome:'unknown'},{note:' '},{by:''}]) {
    const held=decide(auto,'sign',fields)
    assert.equal(held.nodes.sign.decision,undefined)
    assert.ok(can(held).nodes.sign.includes('approve'))
    assert.equal(act(held,'approve','sign').status,'done')
  }
})

test('同一工作区写操作串行，独立分支可与第一路并行',()=>{
  const edit={systemId:'ledger',writes:true}
  const q=launch([node('api',edit),node('migrate',edit),node('catalog',{systemId:'inventory',writes:true})])
  assert.deepEqual(can(q).advance,['api','catalog'])
  const r=tick(q)
  assert.equal(r.nodes.api.status,'running')
  assert.equal(r.nodes.migrate.status,'blocked')
  assert.match(r.nodes.migrate.reason,/工作区/)
  assert.equal(r.nodes.catalog.status,'running')
  assert.throws(()=>act(r,'immediate','migrate'))
  const unlock=tick(submit(r,'api'))
  assert.equal(unlock.nodes.migrate.status,'running')
})

test('多路汇合发现同名约定冲突需人为裁定，只重做冲突分支',()=>{
  const coupled={agreements:['unit']}
  const a=tick(launch([node('front',coupled),node('api',coupled),node('template')],node('qa')))
  const front=submit(a,'front',{fields:{unit:'件'}})
  const api=submit(front,'api',{fields:{unit:'箱'}})
  const conflict=tick(submit(api,'template',{fields:{unit:'千克'}}))
  assert.equal(conflict.status,'review')
  assert.equal(conflict.nodes.qa.status,'pending')
  assert.deepEqual(conflict.conflicts,[{key:'unit',entries:[{nodeId:'front',value:'件'},{nodeId:'api',value:'箱'}]}])
  assert.deepEqual(can(conflict).advance,[])
  assert.deepEqual(nodeDependencies(conflict,'qa'),[])
  assert.throws(()=>act(conflict,'resolve','template',{note:'无效'}))
  assert.throws(()=>act(conflict,'resolve','front',{note:''}))
  const rework=tick(act(conflict,'resolve','front',{note:'按业务合同以件交接'}))
  assert.equal(rework.nodes.api.attempt,2)
  assert.match(rework.nodes.api.note,/按业务合同以件交接/)
  assert.deepEqual(rework.nodes.front,conflict.nodes.front)
  assert.deepEqual(rework.nodes.template,conflict.nodes.template)
  const joined=tick(submit(rework,'api',{fields:{unit:'件'}}))
  assert.equal(joined.conflicts.length,0)
  assert.equal(joined.nodes.qa.status,'running')
})

const check=(target='repair',mode='all',limit=3,id='qa')=>node(id,{loop:{target,mode,limit}})
const red=(r,summary='接口金额不一致')=>submit(r,'qa',{outcome:'reject',summary,artifacts:[output('failed.md','f')]})
const two=limit=>launch(node('build'),node('repair',{repairOnly:true}),check('repair','all',limit),node('ship'))

test('双节点循环先验后修，首轮通过不执行修复，首轮失败携带原报告与输入后复验',()=>{
  const r=tick(submit(tick(two(3)),'build'))
  assert.equal(r.nodes.repair.status,'skipped')
  assert.equal(r.nodes.repair.attempt,0)
  assert.equal(r.nodes.qa.status,'running')
  assert.equal(r.nodes.qa.round,1)
  assert.deepEqual(nodeDependencies(r,'qa').map(d=>d.nodeId),['build'])
  assert.equal(tick(submit(r,'qa')).nodes.ship.status,'running')
  const fix=tick(red(r))
  assert.equal(fix.nodes.repair.status,'running')
  assert.equal(fix.nodes.ship.status,'pending')
  assert.match(fix.nodes.repair.note,/金额/)
  assert.deepEqual(nodeDependencies(fix,'repair').map(d=>d.role),['upstream','rework'])
  const again=tick(submit(fix,'repair'))
  assert.equal(again.nodes.qa.round,2)
  assert.equal(again.nodes.qa.attempt,2)
  assert.equal(again.nodes.qa.history[0].receipt.outcome,'reject')
  assert.deepEqual(step(again,'receipt',{nodeId:'qa',receipt:receipt(r,'qa')}),again)
  assert.equal(tick(submit(again,'qa')).nodes.ship.status,'running')
})

test('验收上限包含首次，技术重试与重启不扣轮次，超限前不派发多余修复',()=>{
  const first=tick(submit(tick(two(1)),'build'))
  const tech=tick(act(submit(first,'qa',{outcome:'fail'}),'retry','qa'))
  assert.equal(tech.nodes.qa.round,1)
  assert.equal(tech.nodes.repair.attempt,0)
  const held=tick(red(tech))
  assert.equal(held.nodes.qa.review,'limit')
  assert.equal(held.nodes.repair.attempt,0)
  assert.ok(can(held).nodes.qa.includes('extend'))
  assert.throws(()=>act(held,'approve','qa'))
  const extra=tick(act(held,'extend','qa'))
  assert.equal(extra.nodes.qa.limit,2)
  assert.equal(extra.nodes.repair.attempt,1)
  const resumed=tick(JSON.parse(JSON.stringify(extra)))
  assert.deepEqual(resumed,extra)
  const next=tick(submit(resumed,'repair'))
  assert.equal(next.nodes.qa.round,2)
  const blocked=tick(red(next))
  assert.equal(blocked.nodes.qa.review,'limit')
  assert.equal(blocked.nodes.repair.attempt,1)
})

const editable=()=>{
  const scope=tick(launch(node('design',{ref:'design-v1',version:'1.2'}),gate(),[node('api'),node('web')],node('qa'),node('ship')))
  const approval=tick(submit(scope,'design'))
  const edit=tick(act(approval,'approve','sign',{note:'方案通过'}))
  const checks=tick(submit(submit(edit,'api'),'web'))
  return submit(checks,'qa')
}

test('调整执行正文形成个人快照，审批与重跑选择独立，未核实结果阻止交付',()=>{
  const done=editable()
  assert.deepEqual(affected(done,'api'),['api','qa','ship'])
  assert.deepEqual(affected(done,'design',{window:'20:00-08:00'}),[])
  const changed=act(done,'change','design',{
    patch:{prompt:'新增四舍五入规则'},note:'按新精度执行',review:false,selected:['api'],
  })
  assert.equal(changed.template.source,'personal')
  assert.equal(changed.origin.source,'team')
  assert.ok(!changed.template.steps[0].nodes[0].ref)
  assert.notEqual(changed.template.digest,done.template.digest)
  assert.equal(changed.nodes.sign.status,'done')
  assert.equal(changed.nodes.qa.status,'unverified')
  assert.equal(changed.nodes.web.status,'unverified')
  assert.throws(()=>act(changed,'verify','qa'))
  const work=tick(changed)
  assert.equal(work.nodes.design.note,'按新精度执行')
  const dev=tick(submit(work,'design'))
  assert.equal(dev.nodes.api.status,'running')
  assert.equal(dev.nodes.web.status,'unverified')
  const confirmed=act(dev,'verify','web',{note:'确认展示单位无变化'})
  assert.equal(confirmed.nodes.web.reuse.by,'human')
  const held=tick(submit(confirmed,'api'))
  assert.equal(held.nodes.ship.status,'pending')
  assert.ok(can(held).nodes.qa.includes('verify'))
  const retry=tick(act(held,'retry','qa'))
  assert.equal(retry.nodes.qa.attempt,2)
  const finish=tick(submit(retry,'qa'))
  assert.equal(finish.nodes.ship.status,'running')
})

test('窗口调整保留公共引用和确认，重审需新决定，拒绝在途影响与越权修改',()=>{
  const old=editable()
  const changed=act(old,'change','design',{patch:{window:'02:00-04:00'}})
  assert.equal(changed.nodes.sign.approval.note,'方案通过')
  assert.equal(changed.template.steps[0].nodes[0].ref,'design-v1')
  const reviewing=act(changed,'rewind','design',{review:true})
  const early=act(reviewing,'immediate','design')
  assert.equal(tick(submit(early,'design')).nodes.sign.review,'human')
  assert.throws(()=>act(early,'change','design',{patch:{prompt:'不能更改执行中工作'}}))
  assert.throws(()=>act(old,'change','design',{patch:{aiApproval:true}}))
  assert.throws(()=>act(tick(old),'rewind','design'))
})

test('显式系统写锁、实例全量写锁与跨实例互斥，非写入节点不申请锁',()=>{
  const edit=launch([node('all',{writes:true}),node('read'),node('specific',{writes:true,systemId:'web'})])
  assert.deepEqual(domain.writeScope(edit,'all'),['*'])
  assert.deepEqual(domain.writeScope(edit,'read'),[])
  assert.deepEqual(domain.writeScope(edit,'specific'),['web'])
  const before=createRun({id:'wf-roles',template:edit.template,inputs:{systemIds:['store','ledger']},now})
  assert.deepEqual(domain.writeScope(before,'all'),['store','ledger'])
  assert.deepEqual(can(before,{busySystems:['ledger']}).advance,['read','specific'])
  const held=tick(before,{busySystems:['web']})
  assert.equal(held.nodes.all.status,'running')
  assert.equal(held.nodes.specific.status,'blocked')
  assert.deepEqual(can(edit,{busySystems:['*']}).advance,['read'])
})

test('等待中改时使旧窗口失效，暂停到新窗口截止后只报一次错过',()=>{
  const old=tick(launch(node('w',held)))
  const changed=tick(act(old,'change','w',{patch:{window:'21:00-05:00'}}))
  assert.equal(changed.nodes.w.dueAt,'2026-12-16T13:00:00.000Z')
  const stale=tick(changed,at('2026-12-16T12:02:00Z'))
  assert.equal(stale.nodes.w.status,'waiting')
  const paused=step(stale,'pause')
  const after=at('2026-12-16T21:00:00Z')
  const resumed=tick(step(paused,'resume',{},after),after)
  assert.equal(resumed.nodes.w.dueAt,'2026-12-17T13:00:00.000Z')
  assert.equal(resumed.events.filter(e=>e.type==='missed-window').length,1)
})

const checkout=(mode,limit=3)=>{
  const r=tick(launch(node('design'),[node('front'),node('api')],check('design',mode,limit),node('ship')))
  const parallel=tick(submit(r,'design'))
  const before=tick(submit(submit(parallel,'front'),'api'))
  assert.equal(before.nodes.qa.status,'running')
  return before
}

test('整段循环按原顺序返回，包含完整并行组，检查前后均可恢复',()=>{
  const first=checkout('all')
  const returned=tick(red(first))
  assert.equal(returned.nodes.design.attempt,2)
  assert.equal(returned.nodes.front.status,'pending')
  assert.equal(returned.nodes.api.status,'pending')
  assert.equal(returned.nodes.qa.status,'pending')
  assert.equal(returned.nodes.ship.status,'pending')
  const parallel=tick(submit(returned,'design'))
  assert.equal(parallel.nodes.api.attempt,2)
  assert.equal(parallel.nodes.front.attempt,2)
  const resumed=tick(JSON.parse(JSON.stringify(submit(parallel,'api'))))
  assert.equal(resumed.nodes.qa.status,'pending')
  const checkAgain=tick(submit(resumed,'front'))
  assert.equal(checkAgain.nodes.qa.round,2)
  assert.deepEqual(nodeDependencies(checkAgain,'qa').map(d=>d.role),['upstream','upstream','rework'])
  assert.deepEqual(step(checkAgain,'receipt',{nodeId:'qa',receipt:receipt(first,'qa')}),checkAgain)
  assert.equal(tick(submit(checkAgain,'qa')).nodes.ship.status,'running')
})

test('人工选择仅重做部分分支，旧结果必须核实，未选验收也要重做',()=>{
  const held=red(checkout('manual'))
  assert.equal(held.nodes.qa.review,'selection')
  assert.deepEqual(held.nodes.qa.candidates,['design','front','api'])
  assert.ok(can(held).nodes.qa.includes('select'))
  assert.throws(()=>act(held,'select','qa',{selected:['ship']}))
  const redo=tick(act(held,'select','qa',{selected:['design','api'],note:'保留前端展示'}))
  const parallel=tick(submit(redo,'design'))
  assert.equal(parallel.nodes.api.attempt,2)
  assert.equal(parallel.nodes.front.status,'unverified')
  const awaiting=tick(submit(parallel,'api'))
  assert.equal(awaiting.nodes.qa.status,'pending')
  const again=tick(act(awaiting,'verify','front',{note:'已核实数值字段未发生改变'}))
  assert.equal(again.nodes.qa.status,'running')
  assert.equal(again.nodes.front.attempt,1)
  assert.equal(again.nodes.front.reuse.by,'human')
  assert.equal(again.nodes.qa.round,2)
})

test('AI 提案受新输入约束，只有上游内容保持不变方可沿用',()=>{
  const held=red(checkout('ai'))
  assert.equal(held.nodes.qa.decision.kind,'impact')
  const failedDecision=decide(held,'qa',{outcome:'unknown'})
  assert.equal(failedDecision.nodes.qa.review,'selection')
  assert.ok(can(failedDecision).nodes.qa.includes('select'))
  const choices={selected:['design','api'],note:'前端展示入参未变'}
  const redo=tick(decide(held,'qa',choices))
  const unchanged=tick(submit(redo,'design'))
  assert.equal(unchanged.nodes.front.status,'done')
  assert.equal(unchanged.nodes.front.reuse.by,'ai')
  assert.equal(unchanged.nodes.front.attempt,1)
  assert.equal(unchanged.nodes.api.attempt,2)
  const changed=tick(submit(redo,'design',{artifacts:[output('report.md','c')]}))
  assert.equal(changed.nodes.front.status,'unverified')
  assert.ok(can(changed).nodes.front.includes('verify'))
  const incomplete=decide(held,'qa',{selected:['unknown']})
  assert.equal(incomplete.nodes.qa.review,'selection')
  assert.ok(can(incomplete).nodes.qa.includes('select'))
})

const queued=(run,id,stage='queued',extra={})=>{
  const r=structuredClone(run)
  const state=r.nodes[id]
  state.execution={...state.execution,key:state.binding.key,stage,...extra}
  return r
}
const dayShift=at('2026-12-17T00:01:00Z')
const night=at('2026-12-16T12:00:00Z')
test('排队未受理跨过窗口时撤销旧绑定再等，派发前重检环境和写锁',()=>{
  const n=node('api',{...held,writes:true,systemId:'ledger',requires:['jdk']})
  const accepted={...night,checks:{jdk:true}}
  const original=tick(launch(n),accepted)
  const r=queued(original,'api')
  assert.ok(domain.preflight(original,'api',accepted).ready)
  assert.ok(domain.preflight(r,'api',accepted).ready)
  const after={...dayShift,checks:{jdk:true}}
  const revoked=domain.preflight(r,'api',after)
  assert.equal(revoked.ready,false)
  assert.equal(revoked.run.nodes.api.status,'waiting')
  assert.equal(revoked.run.nodes.api.dueAt,'2026-12-17T12:00:00.000Z')
  assert.equal(revoked.run.nodes.api.binding,undefined)
  assert.equal(revoked.run.events.filter(e=>e.type==='missed-window').length,1)
  assert.deepEqual(domain.preflight(revoked.run,'api',after).run,revoked.run)
  assert.equal(r.nodes.api.status,'running')
  const next=tick(revoked.run,{...accepted,now:'2026-12-17T12:30:00Z'})
  assert.notEqual(next.nodes.api.binding.key,r.nodes.api.binding.key)
  assert.deepEqual(step(next,'receipt',{nodeId:'api',receipt:receipt(r,'api')}),next)
  for(const ctx of [night,{...accepted,busySystems:['ledger']}]){
    const denied=domain.preflight(r,'api',ctx)
    assert.equal(denied.ready,false)
    assert.equal(denied.run.nodes.api.status,'blocked')
    assert.match(denied.reason,/jdk|工作区/)
    assert.equal(tick(denied.run,accepted).nodes.api.status,'running')
  }
})

test('立即执行免除本次排队的时间限制，不能免除环境检查或传递给下一次重试',()=>{
  const n=node('api',{...held,requires:['db']})
  const ok={now,checks:{db:true}}
  const r=queued(act(launch(n),'immediate','api',{},ok),'api')
  assert.ok(domain.preflight(r,'api',ok).ready)
  assert.equal(domain.preflight(r,'api',{now}).ready,false)
  const retry=tick(act(submit(r,'api',{outcome:'fail'}),'retry','api'),ok)
  assert.equal(retry.nodes.api.status,'waiting')
  assert.equal(retry.nodes.api.binding,undefined)
})

test('意图不明时保持同仓锁，仅在确认未绑定且填写核实意见后允许重试',()=>{
  const r=tick(launch(node('api',{writes:true,systemId:'ledger'}),node('ship')))
  for(const stage of ['intent','unknown']){
    const unresolved=queued(r,'api',stage)
    assert.equal(domain.preflight(unresolved,'api',dayShift).ready,false)
    assert.deepEqual(domain.heldSystems(unresolved),['ledger'])
    assert.ok(can(unresolved).nodes.api.includes('reconcile'))
    assert.throws(()=>act(unresolved,'retry','api'))
    assert.throws(()=>act(unresolved,'reconcile','api',{note:'  '}))
    const note='已核对任务队列中无在途执行，残留改动已人工审查'
    const reconciled=act(unresolved,'reconcile','api',{note})
    assert.equal(reconciled.nodes.api.status,'failed')
    assert.equal(reconciled.nodes.api.reason,note)
    assert.deepEqual(domain.heldSystems(reconciled),[])
    const next=tick(act(reconciled,'retry','api'))
    assert.notEqual(next.nodes.api.binding.key,r.nodes.api.binding.key)
    assert.deepEqual(step(next,'receipt',{nodeId:'api',receipt:receipt(r,'api')}),next)
    for(const action of ['pause','stop']){
      const held=step(unresolved,action)
      assert.deepEqual(domain.heldSystems(held),['ledger'])
      const cleared=act(held,'reconcile','api',{note})
      assert.equal(cleared.status,held.status)
      assert.deepEqual(domain.heldSystems(cleared),[])
    }
  }
})

test('暂停与终止保留在途写锁，只有匹配的最终回执才会释放，终止后禁止放行',()=>{
  const r=tick(launch(node('api',{writes:true,systemId:'ledger',...held}),node('ship')),night)
  const active=queued(r,'api','running',{jobId:'develop',runId:'build'})
  for(const action of ['pause','stop']){
    const paused=step(active,action)
    assert.equal(domain.preflight(paused,'api',dayShift).ready,false)
    assert.ok(!can(paused).nodes.api.includes('reconcile'))
    assert.deepEqual(domain.heldSystems(paused),['ledger'])
    const mismatch=submit(paused,'api',{binding:{...active.nodes.api.binding,attempt:0}})
    assert.deepEqual(mismatch,paused)
    const settled=tick(submit(paused,'api'))
    assert.equal(settled.status,paused.status)
    assert.equal(settled.nodes.ship.status,'pending')
    assert.deepEqual(domain.heldSystems(settled),[])
    assert.deepEqual(submit(settled,'api'),settled)
    if(action==='stop'){
      assert.notEqual(settled.nodes.api.status,'done')
      assert.equal(settled.events.at(-1).type,'reconciled')
    }
  }
  const paused=step(queued(r,'api'),'pause')
  const denied=domain.preflight(paused,'api',night)
  assert.equal(denied.ready,false)
  assert.equal(denied.run.nodes.api.status,'pending')
  assert.deepEqual(domain.heldSystems(denied.run),[])
})

test('批准与退回均记录本次纪要快照，审批历史独立于客户端后续编辑',()=>{
  const review=tick(launch(gate(),node('deploy')))
  for(const type of ['approve','reject']){
    const minutes={...output('评审纪要.md'),role:'reference'}
    const r=act(review,type,'sign',{minutes,note:'本次会议已讨论库存锁定'})
    const decision=r.nodes.sign.approval
    assert.deepEqual(decision.minutes,minutes)
    minutes.name='随后改名.md'
    assert.equal(decision.minutes.name,'评审纪要.md')
    assert.deepEqual(r.events.find(e=>e.decision).decision.minutes,decision.minutes)
  }
})

test('再次改动不擅自重做未核实结果，实例状态显示当前受影响步骤',()=>{
  const update=prompt=>({patch:{prompt},selected:[],review:false})
  const once=act(editable(),'change','design',update('加入币种'))
  const twice=act(once,'change','design',update('另加汇率'))
  assert.equal(twice.nodes.front,undefined)
  assert.equal(twice.nodes.web.status,'unverified')
  const r=tick(twice)
  assert.equal(r.status,'running')
  assert.equal(can(r).nodes.web.includes('verify'),false)
  const held=tick(submit(r,'design'))
  assert.equal(held.status,'review')
  assert.ok(can(held).nodes.web.includes('verify'))
})

test('丢失或变更的旧证据不得自动或手工沿用，补跑会带上此前验收意见',()=>{
  const held=red(checkout('ai'))
  const redo=tick(decide(held,'qa',{selected:['design','api'],note:'保留现有前端'}))
  const before=submit(redo,'design')
  for(const invalidEvidence of [['front'],new Set(['front'])]){
    const ctx={invalidEvidence}
    const review=tick(before,ctx)
    assert.equal(review.nodes.front.status,'unverified')
    assert.equal(can(review,ctx).nodes.front.includes('verify'),false)
    assert.throws(()=>act(review,'verify','front',{},ctx))
    const again=tick(act(review,'retry','front',{},ctx),ctx)
    assert.equal(again.nodes.front.attempt,2)
    assert.ok(nodeDependencies(again,'front').some(d=>d.role==='rework'&&d.summary==='接口金额不一致'))
  }
})

test('授权新一轮后调整返工内容，保留待验轮次，达到上限必须停下',()=>{
  const planned=red(checkout('all',2))
  const updated=act(planned,'change','design',{patch:{expected:'分币报告'}})
  const doing=tick(updated)
  const parallel=tick(submit(doing,'design'))
  const check=tick(submit(submit(parallel,'front'),'api'))
  assert.equal(check.nodes.qa.round,2)
  const held=red(check)
  assert.equal(held.nodes.qa.review,'limit')
  assert.throws(()=>act(held,'rewind','design'))
})

const matt=props=>node('api',{kind:'pack',packId:'mattpocock',packProfile:{stages:['design','implement','test']},...props})
const mattEnd=r=>submit(tick(submit(tick(submit(r,'api')),'api')),'api')
test('拒绝阶段外的交付和并行冲突都会从 Matt 设计重做，不可用孤立单测放行',()=>{
  const review=tick(mattEnd(tick(launch(matt(),gate()))))
  const back=tick(act(review,'reject','sign',{note:'缺少接口适配'}))
  assert.equal(back.nodes.api.phase,'design')
  assert.equal(back.nodes.api.phaseSources,undefined)
  const accepted=submit(tick(launch([matt({agreements:['unit']}),node('web',{agreements:['unit']})],gate())),'web',{fields:{unit:'元'}})
  const test=tick(submit(tick(submit(accepted,'api')),'api'))
  const conflict=submit(test,'api',{fields:{unit:'分'}})
  const redo=tick(act(conflict,'resolve','web',{note:'按协议交接'}))
  assert.equal(redo.nodes.api.phase,'design')
  assert.equal(redo.nodes.api.phaseSources,undefined)
})

test('保留已批准内容的选择能跨技术失败和问答，要求重审时不沿用',()=>{
  const work=tick(launch(node('api',{manual:true}),node('ship')))
  const done=act(submit(work,'api'),'approve','api',{note:'会议决议'})
  const changed=act(done,'rewind','api',{review:false})
  const retry=tick(act(submit(tick(changed),'api',{outcome:'fail'}),'retry','api'))
  const asked=submit(retry,'api',{outcome:'question'})
  const resolved=tick(act(asked,'answer','api',{note:'使用旧协议'}))
  const again=submit(resolved,'api')
  assert.equal(again.nodes.api.status,'done')
  assert.equal(again.nodes.api.approval.note,'会议决议')
  const reviewed=submit(tick(act(again,'rewind','api',{review:true})),'api')
  assert.equal(reviewed.nodes.api.review,'approval')
})

test('Matt 设计确认与最终确认分开沿用，避免重试或阶段交接后丢失用户选择',()=>{
  const design=tick(launch(matt({designGate:true,manual:true}),node('ship')))
  const implement=tick(act(submit(design,'api'),'approve','api',{note:'设计确认'}))
  const test=tick(submit(implement,'api'))
  const prior=act(submit(test,'api'),'approve','api',{note:'交付确认'})
  const redo=tick(act(prior,'rewind','api',{review:false}))
  assert.equal(redo.nodes.api.phase,'design')
  const done=mattEnd(redo)
  assert.equal(done.nodes.api.status,'done')
  assert.equal(done.nodes.api.approval.note,'交付确认')
  const latest=done.nodes.api.history.find(s=>s.attempt===done.nodes.api.phaseSources[0])
  assert.equal(latest.approval.note,'设计确认')
  assert.equal(submit(tick(act(done,'rewind','api',{review:true})),'api').nodes.api.review,'design')
})

test('定时任务未同步时禁止定时派工、立即执行和未受理的旧排队，修复后恢复',()=>{
  const waiting=tick(launch(node('api',held)))
  const queuedBefore=queued(tick(waiting,night),'api')
  const blockedCtx={...night,scheduleHolds:['api']}
  const blocked=tick(waiting,blockedCtx)
  assert.equal(blocked.nodes.api.status,'blocked')
  assert.match(blocked.nodes.api.reason,/定时任务待核对/)
  assert.deepEqual(can(blocked,blockedCtx).advance,[])
  assert.throws(()=>act(blocked,'immediate','api',{},blockedCtx))
  assert.equal(domain.preflight(queuedBefore,'api',blockedCtx).ready,false)
  assert.equal(tick(blocked,night).nodes.api.status,'running')
})

test('未核实分支选择补跑时进入目标轮次，人工沿用保留原始轮次和本次沿用依据',()=>{
  const held=red(checkout('manual'))
  const next=tick(act(held,'select','qa',{selected:['design']}))
  const choice=tick(submit(next,'design'))
  const again=tick(act(choice,'retry','front'))
  assert.equal(again.nodes.front.round,2)
  assert.equal(again.nodes.front.history[0].round,1)
  const approved=act(again,'verify','api',{note:'接口未改'})
  assert.equal(approved.nodes.api.reuse.round,2)
  assert.equal(approved.nodes.api.round,1)
  assert.equal(approved.nodes.api.nextRound,undefined)
})

test('同一时段的同仓兄弟尚未派工时可以指定其一提前，流程级只占一个写锁',()=>{
  const exclusive={...held,systemId:'stock-api',writes:true}
  const waiting=tick(launch([node('audit',exclusive),node('repair',exclusive)]))
  assert.deepEqual(can(waiting).advance,['audit'])
  assert.ok(can(waiting).nodes.repair.includes('immediate'))
  const early=act(waiting,'immediate','repair')
  assert.equal(early.nodes.repair.status,'running')
  assert.equal(early.nodes.audit.status,'waiting')
  assert.ok(!can(early).nodes.audit.includes('immediate'))
})

test('全新 Pack 使用两阶段声明，首阶段完成后直接进入测试',()=>{
  const spec=node('custom',{kind:'pack',packId:'new-plugin',packProfile:{stages:['design','test']}})
  const design=tick(launch(spec))
  assert.equal(design.nodes.custom.phase,'design')
  spec.packProfile.stages.splice(1,0,'implement')
  const check=tick(submit(design,'custom'))
  assert.equal(check.nodes.custom.phase,'test')
  assert.equal(submit(check,'custom').nodes.custom.status,'done')
})

test('新版 AI 无结论只允许授权接管，重新验收保持同一份成果并拒绝迟到结论',()=>{
  for(const manualTakeover of [false,true]){
    const r=launch(node('n',{peerReview:true,manualTakeover}))
    r.executionPolicy={outputVersion:2}
    const initial=submit(tick(r),'n')
    const held=decide(initial,'n',{outcome:'unknown'})
    const actions=controls(held,{now}).nodes.n
    assert.equal(actions.includes('approve'),manualTakeover)
    assert.ok(actions.includes('recheck'))
    const again=act(held,'recheck','n')
    assert.equal(again.nodes.n.attempt,initial.nodes.n.attempt)
    assert.deepEqual(again.nodes.n.receipt,initial.nodes.n.receipt)
    assert.deepEqual(decide(again,'n',{key:initial.nodes.n.decision.key}),again)
    const rejected=decide(again,'n',{outcome:'reject'})
    assert.equal(controls(rejected,{now}).nodes.n.includes('approve'),false)
  }
})

test('程序、AI、人工均可独立判断是否返回多步之前',()=>{
  for(const judge of ['program','ai','manual']){
    const r=launch(node('a'),node('b'),node('end',{loop:{target:'a',limit:3,judge,minimum:10,condition:'无缺陷'}}))
    const started=tick(submit(tick(submit(tick(r),'a')),'b'))
    const submitted=submit(started,'end',{loopCheck:{minimum:10,status:'rejected',reason:'需补五条'}})
    const next=judge==='manual'?act(submitted,'reject','end',{note:'退回修复'}):
      judge==='ai'?decide(submitted,'end',{outcome:'reject',note:'退回修复'}):submitted
    assert.equal(next.nodes.a.round,2)
    assert.equal(next.nodes.b.round,2)
    assert.equal(next.nodes.end.nextRound,2)
    assert.equal(next.nodes.end.history[0].loopDecision.passed,false)
  }
})

test('三道验收开关共八种组合，依次按程序、AI、人工推进',()=>{
  for(let mask=0;mask<8;mask++){
    const manual=!!(mask&4),peerReview=!!(mask&2),program=!!(mask&1)
    const r=tick(launch(node('n',{manual,peerReview,...program&&{minCases:10}})))
    if(program){
      const fail=submit(r,'n',{program:{minimum:10,status:'rejected',reason:'不足'}})
      assert.equal(fail.nodes.n.status,'failed')
      assert.equal(fail.nodes.n.decision,undefined)
      assert.equal(fail.nodes.n.review,undefined)
    }
    let next=submit(r,'n',program?{program:{minimum:10,status:'passed',reason:'齐全'}}:{})
    if(peerReview){
      assert.equal(next.nodes.n.decision.kind,'peer')
      assert.equal(next.nodes.n.approval,undefined)
      next=decide(next,'n')
    }
    if(manual){
      assert.equal(next.nodes.n.review,'approval')
      next=act(next,'approve','n')
    }
    assert.equal(next.nodes.n.status,'done')
  }
})

test('QA 跨步骤读取指定设计稿和字段，绑定后不随上游替换，移除来源阻止发起',()=>{
  const source=node('design',{agreements:['unit']})
  const qa=node('qa',{inputRefs:[{nodeId:'design',type:'report',key:source.expected},{nodeId:'design',type:'field',key:'unit'}]})
  const designed=submit(tick(launch(source,node('integration'),qa)),'design',{fields:{unit:'元'},artifacts:[output(source.expected),output('private.md','b')]})
  const ready=submit(tick(designed),'integration')
  const run=tick(ready)
  const refs=run.nodes.qa.boundInputs.filter(x=>x.nodeId==='design')
  assert.deepEqual(refs.flatMap(x=>x.artifacts),[output(source.expected)])
  assert.equal(refs[1].fields.unit,'元')
  run.nodes.design.receipt.artifacts[0].digest='c'.repeat(64)
  assert.equal(refs[0].artifacts[0].digest,'a'.repeat(64))
  delete ready.nodes.design.receipt.fields.unit
  assert.equal(tick(ready).nodes.qa.status,'blocked')
  assert.throws(()=>launch(node('integration'),qa),/来源/)
  assert.throws(()=>launch([source,qa]),/来源/)
})

test('显式选择上一节点的字段，不再重复携带整份正文和附件',()=>{
  const source=node('design',{agreements:['unit']})
  const qa=node('qa',{inputRefs:[{nodeId:'design',type:'field',key:'unit'}]})
  const ready=submit(tick(launch(source,qa)),'design',{fields:{unit:'元'},artifacts:[output(source.expected),output('secret.md','b')]})
  const [item]=tick(ready).nodes.qa.boundInputs
  assert.equal(item.fields.unit,'元')
  assert.deepEqual(item.artifacts,[])
})

test('上游已替换时旧版在途结果待核实，确认依据后仍须独立复核',()=>{
 const started=tick(submit(tick(launch(node('design'),node('qa',{peerReview:true}))),'design'))
 const original=started.nodes.qa.boundInputs[0].artifacts[0].digest
 started.nodes.design.receipt.artifacts[0].digest='c'.repeat(64)
 const result=submit(started,'qa')
 assert.equal(result.nodes.qa.status,'unverified')
 assert.equal(result.nodes.qa.boundInputs[0].artifacts[0].digest,original)
 assert.throws(()=>act(result,'verify','qa'),/依据/)
 assert.equal(act(result,'verify','qa',{note:'对照两版，接口未变'}).nodes.qa.review,'peer')
})
