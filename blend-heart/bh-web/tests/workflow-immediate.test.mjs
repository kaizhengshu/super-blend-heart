import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceBlocker, immediateReceipt } from '../src/workflows/run/immediate.js'
import { stateText, toneOf } from '../src/workflows/present.js'

function scenario(ids=['api','stock','bill']) {
  const nodes=ids.map(id=>({id,name:'核对 '+id,kind:'prompt',window:'20:00-08:00'}))
  return {
    id:'wf-sample',status:'waiting',
    template:{steps:[{nodes}]},
    controls:{actions:['immediate','pause','stop'],advance:ids},
    nodes:Object.fromEntries(ids.map(id=>[id,{id,status:'waiting',attempt:0}])),
  }
}

test('画布与详情区分派工未知、等待授权、已有执行失联及排队，重连恢复原阶段',()=>{
  const status=(stage,extra={},reason='')=>({status:'running',phase:'test',reason,execution:{stage,...extra}})
  assert.equal(stateText(status('unknown')),'受理待核对')
  assert.equal(stateText(status('queued')),'排队中')
  assert.equal(stateText(status('unknown',{runId:'r1'},'正在等待工具授权')),'等待工具授权')
  assert.equal(stateText(status('unknown',{runId:'r1'},'服务暂时失联')),'暂时失联')
  assert.equal(stateText(status('unknown',{unconfirmedRunId:'r1'})),'执行待核对')
  assert.equal(stateText(status('running',{runId:'r1'})),'单元测试')
  assert.equal(toneOf(status('unknown')),'amber')
  assert.equal(toneOf(status('running')),'primary')
})

test('按点击时的名单依次呈现受理、跳过和待核对，排除稍后才就绪的任务',()=>{
  const before=scenario()
  const after=scenario(['api','stock','bill','late'])
  Object.assign(after.nodes.api,{attempt:1,status:'running',execution:{stage:'running',runId:'r1'}})
  Object.assign(after.nodes.stock,{attempt:1,status:'blocked',reason:'缺少运行条件：库存服务'})
  Object.assign(after.nodes.bill,{attempt:1,status:'running',reason:'未收到派工确认',execution:{stage:'unknown'}})
  const result=immediateReceipt(before,after,{selected:before.controls.advance})
  assert.deepEqual(result.counts,{accepted:1,skipped:1,unknown:1})
  assert.deepEqual(result.rows.map(r=>[r.id,r.kind]),[['api','accepted'],['stock','skipped'],['bill','unknown']])
  assert.equal(result.rows[1].reason,'缺少运行条件：库存服务')
  assert.match(result.rows[2].reason,/未收到派工确认/)
  assert.equal(result.rows[2].name,'核对 bill')
  assert.deepEqual(immediateReceipt(before,after,{nodeId:'bill'}).counts,{unknown:1})
})

test('拒绝、排队、尚未确认的意图和缺失回执不能算新增受理',()=>{
  const before=scenario(['fail','queue','intent','missing','noid','unchanged'])
  const after=structuredClone(before)
  Object.assign(after.nodes.fail,{attempt:1,status:'failed',reason:'执行器拒绝派工',execution:{stage:'failed'}})
  Object.assign(after.nodes.queue,{attempt:1,status:'running',reason:'等待空闲名额',execution:{stage:'queued'}})
  Object.assign(after.nodes.intent,{attempt:1,status:'running',execution:{stage:'intent'}})
  delete after.nodes.missing
  Object.assign(after.nodes.noid,{attempt:1,status:'running'})
  const result=immediateReceipt(before,after,{selected:before.controls.advance})
  assert.deepEqual(result.counts,{failed:1,queued:1,unknown:3,skipped:1})
  assert.equal(result.rows[0].reason,'执行器拒绝派工')
  assert.equal(result.rows[1].reason,'等待空闲名额')
  assert.deepEqual(immediateReceipt(before,null,{nodeId:'fail'}).counts,{unknown:1})
  assert.deepEqual(immediateReceipt(before,{...after,id:'other'},{nodeId:'fail'}).counts,{unknown:1})
})

test('没有可提前项时能定位当前环境阻塞、定时同步冲突和待确认的依赖',()=>{
  const run=scenario(['gate','bill'])
  assert.equal(advanceBlocker(run),null)
  run.controls={actions:['pause','stop'],advance:[]}
  run.nodes.gate={id:'gate',status:'blocked',reason:'缺少运行条件：结算库'}
  assert.equal(advanceBlocker(run).id,'gate')
  assert.match(advanceBlocker(run).reason,/结算库/)
  run.schedules=[{nodeId:'gate',status:'conflict',error:'已在定时页修改时段'}]
  assert.match(advanceBlocker(run).reason,/定时页修改/)
  delete run.schedules
  run.template.steps=[{nodes:[{id:'gate',name:'方案评审',kind:'human'}]},{nodes:[run.template.steps[0].nodes[1]]}]
  run.nodes.gate.status='review'
  run.nodes.bill.status='pending'
  assert.equal(advanceBlocker(run).id,'gate')
  assert.match(advanceBlocker(run).reason,/方案评审.*确认/)
  run.nodes.gate.status='running'
  assert.match(advanceBlocker(run).reason,/方案评审.*执行中/)
  run.nodes.gate.execution={stage:'unknown'}
  assert.match(advanceBlocker(run).reason,/待核对/)
})

test('已结束、已暂停、仅有执行或审批且后续无时段限制时，保持界面简洁',()=>{
  const run=scenario(['api'])
  run.controls={actions:['pause','stop'],advance:[]}
  for(const status of ['running','review','done']){
    run.nodes.api.status=status
    assert.equal(advanceBlocker(run),null)
  }
  run.nodes.api.status='blocked'
  for(const status of ['done','stopped','paused']){
    run.status=status
    assert.equal(advanceBlocker(run),null)
  }
})
