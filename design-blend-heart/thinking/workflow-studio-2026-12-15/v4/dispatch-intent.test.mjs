import test from 'node:test'
import assert from 'node:assert/strict'
import './engine.js'

const node = (id, extra = {}) => ({
  id,
  name: id,
  kind: 'agent',
  pack: 'chat',
  prompt: '完成当前任务',
  rule: '通过原验收',
  out: '报告',
  version: '1.0',
  ...extra,
})
const template = (...list) => ({
  id: 'standard',
  name: '标准流程',
  builtin: true,
  steps: list.map((n) => ({ id: 's-' + n.id, type: 'single', nodes: [n] })),
})
const get = (r, id = 'a') => Engine.nodes(r.template).find((n) => n.id === id)
const draft = (n, origin = 'retry') => ({
  origin,
  fromAttempt: n.attempt,
  instruction: '只修复失败行',
  keep: '保留旧接口',
  acceptance: '增加部分成功测试',
  rule: n.rule,
})

test('立即检查只推进指定流程，不跳审批、窗口或环境，不重复已有尝试', () => {
  const r = Engine.create(
    template(
      node('sign', { kind: 'human' }),
      node('a', { window: '20:00-08:00', env: '测试环境' }),
    ),
    { id: 'one', goal: '需求', now: 540 },
  )
  const other = Engine.create(template(node('b')), {
    id: 'other',
    goal: '另一个需求',
  })
  const untouched = JSON.stringify(other)
  Engine.act(r, 'check')
  assert.equal(get(r, 'sign').status, 'review')
  assert.equal(get(r).started, null)
  Engine.act(r, 'approve', 'sign', '确认')
  Engine.act(r, 'check')
  assert.equal(get(r).status, 'waiting')
  assert.equal(r.now, 540)
  // The wakeup arrived late. Checking now must still recheck the environment.
  r.now = 1200
  r.unavailable = ['测试环境']
  Engine.act(r, 'check')
  assert.equal(get(r).status, 'blocked')
  assert.equal(get(r).session, '')
  Engine.act(r, 'recover', 'a')
  const running = structuredClone(get(r))
  Engine.act(r, 'check')
  Engine.act(r, 'check')
  assert.deepEqual(get(r), running)
  assert.equal(get(r).window, '20:00-08:00')
  assert.equal(r.template.builtin, true)
  assert.equal(JSON.stringify(other), untouched)
})

test('手动检查不会恢复暂停、处理交接冲突、跳过待审变更或重开终态', () => {
  const r = Engine.create(template(node('a')), { id: 'one', goal: '需求' })
  Engine.act(r, 'pause')
  let saved = JSON.stringify(r)
  assert.throws(() => Engine.act(r, 'check'), /恢复运行/)
  assert.equal(JSON.stringify(r), saved)
  Engine.act(r, 'resume')
  r.hold = { token: 'conflict' }
  saved = JSON.stringify(r)
  assert.throws(() => Engine.act(r, 'check'), /交接差异/)
  assert.equal(JSON.stringify(r), saved)
  delete r.hold
  r.changeRequests = [{ status: 'pending' }]
  saved = JSON.stringify(r)
  assert.throws(() => Engine.act(r, 'check'), /审查/)
  assert.equal(JSON.stringify(r), saved)
  r.changeRequests = []
  Engine.act(r, 'finish', 'a')
  saved = JSON.stringify(r)
  assert.throws(() => Engine.act(r, 'check'), /已完成/)
  assert.equal(JSON.stringify(r), saved)
})

test('返工说明在派工前锁定为本轮输入，保留原要求与原验收，隔离旧回执', () => {
  const t = template(node('a'))
  const original = structuredClone(t)
  const r = Engine.create(t, { id: 'one', goal: '需求' })
  const old = Engine.sample(r, get(r))
  Engine.act(r, 'fail', 'a', '失败')
  const input = draft(get(r))
  Engine.act(r, 'retry', 'a', { reason: input.instruction, rework: input })
  const n = get(r)
  assert.equal(n.attempt, 2)
  assert.deepEqual(n.rework, input)
  assert.match(n.binding.inputs, /rework-v1/)
  assert.match(n.binding.inputs, /只修复失败行/)
  assert.equal(n.prompt, original.steps[0].nodes[0].prompt)
  assert.equal(n.rule, original.steps[0].nodes[0].rule)
  input.instruction = '外部修改'
  assert.equal(n.rework.instruction, '只修复失败行')
  assert.equal(Engine.receive(r, 'a', old), false)
  assert.deepEqual(t, original)
  Engine.act(r, 'finish', 'a')
  const next = draft(n, 'rewind')
  next.instruction = '修复后重新核对接口兼容'
  Engine.act(r, 'rewind', 'a', { reason: next.instruction, rework: next })
  assert.equal(n.attempt, 3)
  assert.equal(n.rework.instruction, next.instruction)
  assert.match(n.binding.inputs, /修复后重新核对接口兼容/)
  assert.equal(r.attempts.at(-1).rework.instruction, '只修复失败行')
})

test('返工说明拒绝旧尝试、伪造验收、错误操作及越界字段且不改变现场', () => {
  const r = Engine.create(template(node('a')), { id: 'one', goal: '需求' })
  Engine.act(r, 'fail', 'a', '失败')
  const valid = draft(get(r))
  for (const patch of [
    { fromAttempt: 9 },
    { rule: '替换原验收' },
    { instruction: '' },
    { instruction: 'x'.repeat(401) },
    { origin: 'rewind' },
    { unknown: true },
  ]) {
    const saved = JSON.stringify(r)
    assert.throws(() =>
      Engine.act(r, 'retry', 'a', { rework: { ...valid, ...patch } }),
    )
    assert.equal(JSON.stringify(r), saved)
  }
  Engine.act(r, 'retry', 'a', { rework: valid })
  const saved = JSON.stringify(r)
  assert.throws(
    () => Engine.act(r, 'finish', 'a', { rework: draft(get(r)) }),
    /返工说明只用于/,
  )
  assert.equal(JSON.stringify(r), saved)
  Engine.act(r, 'fail', 'a', '故障')
  Engine.act(r, 'retry', 'a')
  assert.equal(get(r).rework, undefined)
  assert.doesNotMatch(get(r).binding.inputs, /rework-v1/)
})

test('自主执行锁定到尝试，未完成、待答和缺环境都不能放行，重试后保留复核与人工确认', () => {
  const tpl=template(node('a',{autonomous:true, peerReview:true,manual:true}),node('b'))
  const r=Engine.create(tpl,{id:'night',goal:'已确认方案'})
  assert.match(get(r).binding.inputs,/autonomy-v1/)
  for(const patch of [{completed:false},{open_question:'选哪个系统'},{blocked_reason:'缺少测试环境'},null]){
    const receipt=Engine.sample(r,get(r))
    if(patch) Object.assign(receipt.completion,patch)
    else delete receipt.completion
    Engine.receive(r,'a',receipt)
    assert.equal(get(r).status,'failed')
    assert.equal(get(r,'b').started,null)
    Engine.act(r,'retry','a')
    assert.equal(Engine.receive(r,'a',receipt),false)
  }
  Engine.act(r,'finish','a')
  assert.ok(get(r).peerPending)
  Engine.act(r,'peerPass','a','核对通过')
  assert.equal(get(r).status,'review')
  assert.equal(get(r,'b').started,null)
  Engine.act(r,'approve','a','同意')
  assert.equal(get(r,'b').status,'running')
})
test('自主执行仅对模型有效，改设置会重跑并拒绝原回执',()=>{
  const t=template(node('a'))
  const r=Engine.create(t,{id:'day',goal:'先确认方案'})
  const first=Engine.sample(r,get(r))
  Engine.act(r,'edit','a',{autonomous:true})
  assert.equal(get(r).autonomous,true)
  assert.equal(r.template.builtin,false)
  assert.equal(Engine.receive(r,'a',first),false)
  assert.ok(Engine.validate(template(node('a',{kind:'human',autonomous:true}))).length)
  assert.ok(Engine.validate(template(node('a',{kind:'script',autonomous:true}))).length)
})

