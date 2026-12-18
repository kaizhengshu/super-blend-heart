import test from 'node:test'
import assert from 'node:assert/strict'
import './engine.js'

const { create, act, nodes, sample } = globalThis.Engine
const task = (id, attrs = {}) => ({
  id,
  name: id,
  kind: 'agent',
  prompt: '检查库存调整',
  rule: '核对本次结果',
  out: id + '产物',
  window: '',
  version: '1.0',
  env: '本机',
  ...attrs,
})
const single = (id, attrs) => ({ id, type: 'single', nodes: [task(id, attrs)] })
const start = (...steps) => create({ name: '库存调整', steps }, { id: 'run-1', goal: '批量调整库存' })
const get = (r, id) => nodes(r.template).find((n) => n.id === id)
const restore = (r) => JSON.parse(JSON.stringify(r))

// A rejected action may throw, or move the run to a recoverable failure state.
// In either case the dependent job must remain unstarted.
function mustHold(r, fn) {
  try {
    fn()
  } catch (err) {
    assert.equal(err.constructor, Error, '应返回可解释的业务错误')
  }
  assert.equal(get(r, 'ship').status, 'pending', '不得提前启动交付节点')
  assert.equal(get(r, 'ship').session, '')
}

test('显式交回空回执不能被补写为正常演练证据', () => {
  const r = start(single('qa'), single('ship'))
  mustHold(r, () => act(r, 'finish', 'qa', { receipt: null }))
  assert.equal(get(r, 'qa').evidence, false)
})

test('恢复旧快照后，绑定缺失的执行节点不得以残缺回执通过', () => {
  const r = restore(start(single('api', { repo: 'service' }), single('ship')))
  const n = get(r, 'api')
  const receipt = sample(r, n)
  for (const key of ['selfCheck', 'inputs', 'repo', 'branch', 'base', 'target', 'head']) delete receipt[key]
  delete n.binding
  mustHold(r, () => act(r, 'finish', 'api', { receipt }))
})

test('恢复旧快照后，待签字节点缺失派工绑定时，人工批准不能跳过证据检查', () => {
  const live = start(single('api', { manual: true, repo: 'service' }), single('ship'))
  act(live, 'finish', 'api')
  const r = restore(live)
  const n = get(r, 'api')
  delete n.binding
  n.receipt.head = 'other-revision'
  mustHold(r, () => act(r, 'approve', 'api'))
})

test('汇合后暂停再恢复，一支上游的已验收证据缺失时不允许下游代签', () => {
  const live = start(
    { id: 'dev', type: 'parallel', nodes: [task('api', { repo: 'service' }), task('ui', { repo: 'web' })] },
    single('accept', { kind: 'human' }),
    single('ship'),
  )
  act(live, 'finish', 'ui')
  act(live, 'finish', 'api')
  act(live, 'pause')
  const r = restore(live)
  delete get(r, 'api').receipt
  mustHold(r, () => {
    act(r, 'resume')
    act(r, 'approve', 'accept')
  })
})

test('连续两轮修复应从上一轮同仓修复提交继续，不能丢失已经修复的问题', () => {
  const r = start(
    single('api', { repo: 'service' }),
    { id: 'loop', type: 'loop', nodes: [task('qa'), task('fix', { repo: 'service' })], limit: 3 },
    single('ship'),
  )
  act(r, 'finish', 'api')
  act(r, 'red', 'qa', '缺少并发检查')
  const fix = get(r, 'fix')
  assert.equal(fix.binding.base, get(r, 'api').receipt.head)
  act(r, 'finish', 'fix')
  const fixed = fix.receipt.head
  act(r, 'red', 'qa', '还需识别重复提交')
  assert.equal(fix.binding.base, fixed, '第二轮修复应建立在首轮已验收的修改之上')
  act(r, 'rewind', 'api')
  act(r, 'finish', 'api')
  act(r, 'red', 'qa')
  assert.equal(fix.binding.base, get(r, 'api').receipt.head, '回退到上游后不得复用旧修复')
  assert.notEqual(fix.binding.base, fixed)
})
