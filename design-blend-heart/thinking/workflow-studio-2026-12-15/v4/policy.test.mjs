import test from 'node:test'
import assert from 'node:assert/strict'
import './engine.js'

const { create, act, nodes, validate, deliverable, receive, due, sample } = globalThis.Engine
const task = (id, config = {}) => ({
  id,
  name: id,
  kind: 'agent',
  pack: 'mattpocock',
  version: '1.1',
  prompt: '核对批量库存调整',
  out: id + '产物',
  rule: '提供本轮证据',
  env: '开发环境',
  window: '',
  ...config,
})
const one = (id, config) => ({ id, type: 'single', nodes: [task(id, config)] })
const group = (...branches) => ({ id: 'dev', type: 'parallel', nodes: branches })
const plan = (...steps) => ({ name: '库存调整', steps: [...steps, one('release')] })
const start = (...steps) => create(plan(...steps), { id: 'p1', goal: '批量调整库存', now: 540 })
const node = (r, id) => nodes(r.template).find((x) => x.id === id)
const reload = (r) => JSON.parse(JSON.stringify(r))
const finish = (r, ...ids) => ids.forEach((id) => act(r, 'finish', id))
function unchanged(r, operation) {
  const prior = structuredClone(r)
  operation()
  assert.deepEqual(r, prior)
}
function reject(r, ...args) {
  unchanged(r, () => assert.throws(() => act(r, ...args), Error))
}
function ignore(r, id, receipt) {
  unchanged(r, () => assert.equal(receive(r, id, receipt), false))
}
const split = () =>
  group(
    task('ui', { agreement: '库存单位=件' }),
    task('api', { agreement: '库存单位=箱', repo: 'service' }),
    task('tests', { agreement: '外部接口=兼容' }),
  )
const align = (r, choice, token = r.hold.token, reason = '已核对商品主数据') =>
  act(r, 'align', '', { token, choice, reason })

test('交接合流只比对同名字段，拒绝过期或未说明原因的人工决定', () => {
  const r = start(split())
  finish(r, 'api', 'ui')
  assert.ok(!r.hold)
  finish(r, 'tests')
  assert.equal(r.status, 'review')
  assert.equal(r.hold.key, '库存单位')
  assert.deepEqual(
    r.hold.items.map((x) => x.id),
    ['ui', 'api'],
  )
  assert.equal(deliverable(r, node(r, 'ui')), false)
  assert.equal(deliverable(r, node(r, 'api')), false)
  assert.equal(deliverable(r, node(r, 'tests')), true)
  assert.equal(node(r, 'release').status, 'pending')
  const token = r.hold.token
  unchanged(r, () => assert.throws(() => align(r, '件', '过期')))
  unchanged(r, () => assert.throws(() => align(r, '件', token, ' ')))
  unchanged(r, () => assert.throws(() => align(r, '吨')))
  reject(r, 'approve', 'ui')
  align(r, '件')
  finish(r, 'api')
  assert.equal(node(r, 'release').status, 'running')
  act(r, 'rewind', 'api')
  finish(r, 'api')
  assert.notEqual(r.hold.token, token)
  unchanged(r, () => assert.throws(() => align(r, '箱', token)))
  assert.equal(node(r, 'release').status, 'pending')
})

test('只重做冲突分支，重试和环境恢复不丢失裁定，旧产物不得混入合流', () => {
  let r = start(split())
  finish(r, 'api', 'ui', 'tests')
  r = reload(r)
  const ui = structuredClone(node(r, 'ui'))
  const tests = structuredClone(node(r, 'tests'))
  const api = node(r, 'api')
  const old = api.receipt
  align(r, '件')
  assert.ok(!r.hold)
  assert.equal(api.attempt, 2)
  assert.equal(api.resolution, '库存单位=件')
  assert.notEqual(api.binding.inputs, old.inputs)
  ignore(r, 'api', old)
  const wrong = { ...sample(r, api), agreement: old.agreement }
  act(r, 'finish', 'api', { receipt: wrong })
  assert.equal(api.status, 'failed')
  act(r, 'retry', 'api')
  act(r, 'block', 'api')
  act(r, 'recover', 'api')
  assert.equal(api.resolution, '库存单位=件')
  assert.equal(api.attempt, 4)
  finish(r, 'api')
  assert.equal(api.receipt.agreement, '库存单位=件')
  assert.deepEqual(node(r, 'ui'), ui)
  assert.deepEqual(node(r, 'tests'), tests)
  assert.equal(node(r, 'release').status, 'running')
  finish(r, 'release')
  assert.equal(r.status, 'done')
})

test('多个不一致字段逐一解决，第二项未确认时仍不允许汇合', () => {
  const r = start(
    group(
      task('ui', { agreement: '单位=件' }),
      task('api', { agreement: '单位=箱' }),
      task('import', { agreement: '冲突策略=单行' }),
      task('export', { agreement: '冲突策略=整单' }),
    ),
  )
  finish(r, 'ui', 'api', 'import', 'export')
  align(r, '件')
  finish(r, 'api')
  assert.equal(r.hold.key, '冲突策略')
  assert.equal(node(r, 'release').status, 'pending')
  align(r, '单行')
  finish(r, 'export', 'release')
  assert.equal(r.status, 'done')
})

test('先独立复核、后人工确认，重试后两种授权都须重取', () => {
  const r = start(one('api', { peerReview: true, manual: true }))
  const api = node(r, 'api')
  finish(r, 'api')
  assert.equal(api.peerPending, true)
  assert.equal(deliverable(r, api), false)
  reject(r, 'approve', 'api')
  reject(r, 'peerPass', 'api', '  ')
  act(r, 'peerPass', 'api', '本轮证据完整')
  assert.equal(api.status, 'review')
  assert.equal(api.peerResult, 'pass')
  assert.equal(node(r, 'release').status, 'pending')
  act(r, 'reject', 'api', '补齐兼容约定')
  act(r, 'retry', 'api')
  assert.ok(!api.peerResult)
  finish(r, 'api')
  reject(r, 'approve', 'api')
  act(r, 'peerPass', 'api', '兼容旧版')
  act(r, 'approve', 'api')
  assert.equal(deliverable(r, api), true)
  assert.equal(node(r, 'release').status, 'running')
})

test('复核退回循环时计入失败轮次，超限只能追加或终止', () => {
  const r = start({
    id: 'cycle',
    type: 'loop',
    limit: 1,
    nodes: [task('qa', { peerReview: true }), task('fix')],
  })
  finish(r, 'qa')
  reject(r, 'red', 'qa')
  act(r, 'peerReject', 'qa', '库存不足未按行返回')
  assert.equal(r.template.steps[0].escalated, true)
  reject(r, 'approve', 'fix')
  act(r, 'extend', 'fix', '再给一次机会')
  finish(r, 'fix', 'qa')
  act(r, 'peerPass', 'qa', '错误已定位到行')
  assert.deepEqual(
    r.template.steps[0].reports.map((x) => x.pass),
    [false, true],
  )
  assert.equal(node(r, 'release').status, 'running')
})

test('Matt 三阶段共用同一会话和尝试，只有完整回执可交付', () => {
  const r = start(one('dev', { matt: 'track', repo: 'service' }))
  const dev = node(r, 'dev')
  const session = dev.session
  assert.ok(session)
  for (let phase = 1; phase <= 2; phase++) {
    act(r, 'milestone', 'dev')
    assert.equal(dev.phaseIndex, phase)
    assert.equal(dev.session, session)
    assert.equal(dev.evidence, false)
    assert.equal(node(r, 'release').status, 'pending')
  }
  reject(r, 'milestone', 'dev')
  finish(r, 'dev')
  assert.equal(dev.phaseIndex, 3)
  assert.equal(dev.attempt, 1)
  assert.equal(dev.session, session)
  assert.deepEqual(dev.receipt.stages, ['design', 'implementation', 'unit'])
  assert.equal(node(r, 'release').status, 'running')
})

test('Matt 详细设计退回仍在本会话修订，设计确认不能取代最终复核和签字', () => {
  const r = start(one('dev', { matt: 'gate', peerReview: true, manual: true }))
  const dev = node(r, 'dev')
  const session = dev.session
  finish(r, 'dev')
  assert.equal(dev.designWaiting, true)
  reject(r, 'approve', 'dev')
  reject(r, 'designPass', 'dev', '')
  ignore(r, 'dev', sample(r, dev))
  act(r, 'designBack', 'dev', '新增并发用例')
  assert.equal(dev.phaseIndex, 0)
  act(r, 'milestone', 'dev')
  act(r, 'designPass', 'dev', '已确认边界')
  assert.equal(dev.designAccepted, true)
  act(r, 'milestone', 'dev')
  finish(r, 'dev')
  assert.equal(dev.session, session)
  assert.equal(dev.peerPending, true)
  reject(r, 'approve', 'dev')
  act(r, 'peerPass', 'dev', '复核已通过')
  act(r, 'approve', 'dev')
  assert.equal(node(r, 'release').status, 'running')
})

test('缺失、乱序与未签字的 Matt 结束回执都必须阻断', () => {
  for (const [matt, stages] of [
    ['track', []],
    ['track', ['unit', 'implementation', 'design']],
    ['gate', ['design', 'implementation', 'unit']],
  ]) {
    const r = start(one('dev', { matt }))
    const dev = node(r, 'dev')
    act(r, 'finish', 'dev', { receipt: { ...sample(r, dev), stages } })
    assert.equal(dev.status, 'failed')
    assert.equal(node(r, 'release').status, 'pending')
    act(r, 'retry', 'dev')
    assert.ok(!dev.designAccepted)
    assert.ok(!dev.phaseIndex)
  }
})

test('异步回执只消费当前运行、节点和尝试，重复和暂停时不改变任何状态', () => {
  const r = start(one('api', { repo: 'service' }))
  const api = node(r, 'api')
  const stale = sample(r, api)
  act(r, 'fail', 'api')
  act(r, 'retry', 'api')
  const fresh = sample(r, api)
  ignore(r, 'api', stale)
  ignore(r, 'api', { ...fresh, run: 'another-run' })
  ignore(r, 'api', { ...fresh, id: 'ui' })
  act(r, 'pause')
  ignore(r, 'api', fresh)
  act(r, 'resume')
  assert.equal(receive(r, 'api', fresh), true)
  ignore(r, 'api', fresh)
  assert.equal(node(r, 'release').status, 'running')
})

test('并行各自等待时间窗，指定节点与最早全局时刻独立计算', () => {
  const r = start(group(task('early', { window: '13:00-15:00' }), task('late', { window: '21:00-08:00' })))
  const late = node(r, 'late')
  assert.equal(due(r), 780)
  assert.equal(due(r, late), 1260)
  assert.equal(due(r, 'late'), 1260)
  assert.equal(due(r, 'none'), null)
  act(r, 'clock', '', due(r, late))
  assert.equal(late.status, 'running')
  assert.equal(due(r, late), null)
  assert.equal(due(r), 1440 + 780)
  assert.equal(node(r, 'early').session, '')
})

test('旧复核与 Git 证据不可用于当前人工决定，拒绝时保留证据与现场', () => {
  const r = start(one('api', { peerReview: true, manual: true, repo: 'service' }))
  finish(r, 'api')
  const api = node(r, 'api')
  const old = api.receipt
  act(r, 'peerReject', 'api', '需完善校验')
  act(r, 'retry', 'api')
  finish(r, 'api')
  const fresh = api.receipt
  api.receipt = old
  reject(r, 'peerPass', 'api', '尝试使用旧证据')
  api.receipt = fresh
  act(r, 'peerPass', 'api', '当前尝试已通过复核')
  api.receipt = { ...fresh, head: 'stale' }
  reject(r, 'approve', 'api')
  assert.equal(node(r, 'release').status, 'pending')
})

test('不适用的 Matt 配置、交接字段与人工自复核在启动前被拒绝', () => {
  for (const attrs of [
    { matt: 'gate', kind: 'script' },
    { matt: 'track', pack: 'chat' },
    { matt: 'unknown' },
    { agreement: '单位' },
    { agreement: '库存 单位=件' },
    { kind: 'human', peerReview: true },
  ])
    assert.ok(validate(plan(one('bad', attrs))).length)
})
test('设计退回前的旧回复不能跨修订交付，尝试与会话不变', () => {
  const r = start(one('dev', { matt: 'gate' })),
    n = node(r, 'dev')
  finish(r, 'dev')
  const receipt = sample(r, n)
  act(r, 'designBack', 'dev', '逐项核对重复提交')
  finish(r, 'dev')
  act(r, 'designPass', 'dev', '已确认修订版')
  assert.equal(n.designRound, 2)
  assert.notEqual(receipt.designRevision, n.designRevision)
  ignore(r, 'dev', receipt)
  assert.equal(receive(r, 'dev', sample(r, n)), true)
  assert.equal(n.status, 'done')
})
test('缺少独立复核记录时报告也不能将产物列为有效', () => {
  const r = start(one('api', { peerReview: true })),
    n = node(r, 'api')
  finish(r, 'api')
  act(r, 'peerPass', 'api', '已通过独立检查')
  delete n.peerResult
  assert.equal(deliverable(r, n), false)
  reject(r, 'finish', 'release')
})
test('完整需求和系统参数在首次派工前即锁定，标题相同也不可串用', () => {
  const r = create(plan(one('dev')), { id: 'req', goal: '标题', context: '标题\n背景 A', systems: 'web' })
  const dev = node(r, 'dev')
  assert.match(dev.binding.inputs, /背景 A/)
  r.context = '标题\n背景 B'
  reject(r, 'finish', 'dev')
  r.context = '标题\n背景 A'
  r.systems = 'other'
  reject(r, 'finish', 'dev')
})
