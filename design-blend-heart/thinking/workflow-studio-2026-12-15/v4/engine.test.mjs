import test from 'node:test'
import assert from 'node:assert/strict'
import './engine.js'

const { create, act, nodes, validate, due, affected } = globalThis.Engine
const node = (id, attrs) => ({
  id,
  name: id,
  prompt: '核对需求',
  out: '本轮产物',
  rule: '必须有证据',
  window: '',
  kind: 'agent',
  manual: false,
  env: '工作区',
  ref: id,
  version: '1.0',
  ...attrs,
})
const single = (id, attrs) => ({ id, type: 'single', nodes: [node(id, attrs)] })
const branches = () => ({
  id: 'dev',
  type: 'parallel',
  nodes: [node('ui'), node('api', { env: '测试环境' }), node('cases')],
})
const loop = (limit = 3) => ({ id: 'qa', type: 'loop', nodes: [node('check'), node('fix')], limit })
const template = (...steps) => ({ id: 'test', name: '标准流程', builtin: true, version: '1.0', steps })
const start = (steps, opts) => create(template(...steps), { id: 'r1', goal: '演示', ...opts })
const get = (r, id) => nodes(r.template).find((n) => n.id === id)
const finish = (r, ...ids) => ids.forEach((id) => act(r, 'finish', id))

test('拒绝空流程、重复节点、无效并行和循环、异常时段', () => {
  for (const t of [
    template(),
    template(single('x'), single('x')),
    template({ ...single('x'), type: 'parallel' }),
    template(loop(0)),
    template(loop(10)),
    template(single('x', { window: '12:00-12:00' })),
    template(single('x', { window: '12:00-24:00' })),
    template(single('x', { rule: ' ' })),
  ]) {
    assert.ok(validate(t).length)
    assert.throws(() => create(t, {}))
  }
})

test('人工签字与启动时段分开检查，夜间到点启动，跨日重新检查', () => {
  const r = start([
    single('plan', { manual: true }),
    single('dev', { window: '20:00-08:00' }),
    single('end', { kind: 'human', window: '09:00-17:00' }),
  ])
  finish(r, 'plan')
  assert.equal(r.status, 'review')
  act(r, 'clock', '', 19 * 60)
  assert.equal(due(r), null)
  act(r, 'approve', 'plan', '会议通过')
  assert.equal(r.status, 'waiting')
  assert.equal(due(r), 1200)
  act(r, 'clock', '', 1200)
  assert.equal(r.status, 'running')
  act(r, 'clock', '', 1440 + 480)
  assert.equal(r.status, 'running')
  act(r, 'fail', 'dev')
  act(r, 'retry', 'dev')
  assert.equal(due(r), 1440 + 1200)
  act(r, 'clock', '', 1440 * 2 + 20)
  assert.equal(r.status, 'running')
  finish(r, 'dev')
  assert.equal(due(r), 1440 * 2 + 540)
  act(r, 'clock', '', due(r))
  assert.equal(get(r, 'end').session, '')
  act(r, 'approve', 'end')
  assert.equal(r.status, 'done')
})

test('预检失败没有会话，执行中断在恢复后更换尝试', () => {
  const r = start([branches(), single('end')], { unavailable: ['测试环境'] })
  const api = get(r, 'api')
  assert.equal(api.status, 'blocked')
  assert.equal(api.session, '')
  finish(r, 'ui')
  act(r, 'recover', 'api')
  assert.equal(api.attempt, 1)
  const old = api.session
  act(r, 'block', 'api')
  finish(r, 'cases')
  assert.equal(get(r, 'end').status, 'pending')
  act(r, 'recover', 'api')
  assert.notEqual(api.session, old)
  assert.equal(api.attempt, 2)
  assert.throws(() => act(r, 'finish', 'api', { attempt: 1 }), /已过期/)
  finish(r, 'api', 'end')
  assert.equal(r.status, 'done')
})

test('回退并行分支时保留同组已完成证据，冻结旧版本，作废所有受影响输出', () => {
  const t = template(branches(), loop(), single('end'))
  const r = create(t, { id: 'r2', goal: '改动' })
  t.steps[0].nodes[0].version = '1.1'
  finish(r, 'ui', 'cases')
  const ui = structuredClone(get(r, 'ui'))
  assert.equal(ui.version, '1.0')
  act(r, 'fail', 'api')
  assert.equal(get(r, 'check').status, 'pending')
  act(r, 'retry', 'api')
  finish(r, 'api', 'check', 'end')
  assert.equal(get(r, 'fix').status, 'skipped')
  const snapshot = JSON.stringify(r)
  assert.throws(() => act(r, 'edit', 'api', { rule: '' }))
  assert.equal(JSON.stringify(r), snapshot)
  assert.deepEqual(affected(r, 'api'), ['api', 'check', 'fix', 'end'])
  assert.deepEqual(affected(r, 'fix'), ['fix'])
  act(r, 'edit', 'api', { rule: '兼容旧接口', status: 'done', evidence: true })
  assert.ok(r.attempts.some((n) => n.id === 'api' && n.evidence && n.rule === '必须有证据'))
  assert.ok(r.attempts.some((n) => n.id === 'end' && n.evidence))
  assert.equal(r.template.builtin, false)
  assert.equal(t.builtin, true)
  assert.equal(t.steps[0].nodes[1].rule, '必须有证据')
  assert.deepEqual(get(r, 'ui'), ui)
  assert.equal(get(r, 'api').ref, '')
  assert.equal(get(r, 'api').status, 'running')
  assert.equal(get(r, 'api').evidence, false)
  assert.equal(get(r, 'end').evidence, false)
  assert.equal(r.archivedReports.length, 1)
  assert.equal(r.template.steps[1].reports.length, 0)
  finish(r, 'api', 'check', 'end')
  assert.equal(r.status, 'done')
})

test('业务失败才消耗循环轮数，上限需人工处理，可序列化恢复运行', () => {
  let r = start([loop(2), single('end')])
  act(r, 'fail', 'check')
  act(r, 'retry', 'check')
  assert.equal(r.template.steps[0].round, 1)
  act(r, 'red', 'check', '兼容性问题')
  finish(r, 'fix')
  act(r, 'red', 'check')
  r = JSON.parse(JSON.stringify(r))
  const step = r.template.steps[0]
  assert.equal(r.status, 'review')
  assert.equal(step.escalated, true)
  assert.equal(get(r, 'fix').session, '')
  assert.throws(() => act(r, 'approve', 'fix'))
  assert.throws(() => act(r, 'finish', 'end'))
  act(r, 'extend', 'fix', '已确认新测试范围')
  finish(r, 'fix', 'check', 'end')
  assert.equal(r.status, 'done')
  assert.deepEqual(
    step.reports.map((x) => x.pass),
    [false, false, true],
  )
  act(r, 'rewind', 'check')
  assert.equal(step.limit, 2)
  assert.equal(step.round, 1)
  assert.equal(get(r, 'end').status, 'pending')
})

test('人工退回不会形成可交付结果，失败后可以定向重试', () => {
  const r = start([single('doc', { manual: true }), single('release', { kind: 'script' })])
  finish(r, 'doc')
  act(r, 'reject', 'doc', '缺少回退说明')
  assert.equal(get(r, 'doc').evidence, false)
  assert.equal(get(r, 'release').status, 'pending')
  act(r, 'retry', 'doc')
  finish(r, 'doc')
  act(r, 'approve', 'doc')
  assert.equal(get(r, 'release').session, '')
  finish(r, 'release')
  assert.equal(r.status, 'done')
})

test('暂停期间时间继续流逝但不派工，停止后不能恢复', () => {
  const r = start([single('n', { window: '10:00-12:00' })])
  act(r, 'pause')
  act(r, 'clock', '', 630)
  assert.equal(get(r, 'n').session, '')
  assert.throws(() => finish(r, 'n'))
  act(r, 'resume')
  assert.equal(r.status, 'running')
  act(r, 'stop')
  assert.throws(() => act(r, 'resume'))
  assert.throws(() => finish(r, 'n'))
})

test('达到上限后禁止通过回退或修改上游绕过人工授权', () => {
  const r = start([single('plan'), loop(1), single('end')])
  finish(r, 'plan')
  act(r, 'red', 'check')
  const locked = JSON.stringify(r)
  for (const id of ['plan', 'fix', 'check']) {
    assert.throws(() => act(r, 'edit', id, { rule: '新条件' }), /人工追加/)
    assert.throws(() => act(r, 'rewind', id))
  }
  assert.throws(() => act(r, 'reject', 'fix'))
  assert.equal(JSON.stringify(r), locked)
  act(r, 'edit', 'end', { prompt: '记录追加授权' })
  assert.equal(r.status, 'review')
  act(r, 'extend', 'fix')
  finish(r, 'fix', 'check', 'end')
  assert.equal(r.status, 'done')
})

test('夜间运行中断后次日恢复，复检时间窗，不延用前一会话', () => {
  const r = start([single('job', { window: '20:00-08:00' })], { now: 1320 })
  act(r, 'block', 'job')
  act(r, 'clock', '', 1440 + 600)
  assert.equal(r.status, 'blocked')
  act(r, 'recover', 'job')
  assert.equal(due(r), 1440 + 1200)
  assert.equal(get(r, 'job').session, '')
  act(r, 'clock', '', due(r))
  assert.equal(get(r, 'job').attempt, 2)
})

test('运行与实验室共用证据核验，不接受过期或冒用的产物', () => {
  const r = start([single('n'), single('end')])
  for (const error of [
    { run: 'r0' },
    { id: 'end' },
    { version: '0' },
    { attempt: 0 },
    { valid: false },
    { out: '其他' },
  ]) {
    const receipt = { ...Engine.sample(r, get(r, 'n')), ...error }
    act(r, 'finish', 'n', { receipt })
    assert.equal(get(r, 'n').status, 'failed')
    assert.equal(get(r, 'end').status, 'pending')
    act(r, 'retry', 'n')
    assert.equal(get(r, 'n').receipt, undefined)
  }
  finish(r, 'n', 'end')
  assert.equal(r.status, 'done')
  assert.equal(r.attempts.length, 6)
})

test('调整执行 Pack 转成个人节点，同组任务保留版本', () => {
  const r = start([branches()])
  finish(r, 'ui')
  const before = structuredClone(get(r, 'ui'))
  act(r, 'edit', 'api', { pack: 'superpowers' })
  assert.equal(get(r, 'api').ref, '')
  assert.equal(get(r, 'api').pack, 'superpowers')
  assert.deepEqual(get(r, 'ui'), before)
})
