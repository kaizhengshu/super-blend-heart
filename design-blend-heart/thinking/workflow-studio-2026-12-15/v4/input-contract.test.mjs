import test from 'node:test'
import assert from 'node:assert/strict'
import './engine.js'
const n = (id, extra = {}) => ({
  id,
  name: id,
  kind: 'agent',
  pack: 'chat',
  prompt: '完成本步',
  out: '本轮产物',
  rule: '证据完整',
  version: '1.0',
  ...extra,
})
const template = (...nodes) => ({
  name: '资料驱动流程',
  steps: nodes.map((x) => ({ id: 's-' + x.id, type: 'single', nodes: [x] })),
})
const file = (id, role = 'reference', sha256 = 'a'.repeat(64)) => ({
  id,
  name: id + '.md',
  sha256,
  role,
  readable: true,
})
const get = (r, id) => Engine.nodes(r.template).find((x) => x.id === id)
test('运行冻结文件清单，外部资料选择不改变正在执行的输入', () => {
  const refs = [file('req', 'requirement')]
  const r = Engine.create(template(n('a')), { id: 'r1', goal: '文件需求', inputRefs: refs })
  refs[0].sha256 = 'b'.repeat(64)
  assert.equal(r.inputRefs[0].sha256, 'a'.repeat(64))
  assert.match(get(r, 'a').binding.inputs, /file-refs-v1/)
  const old = Engine.sample(r, get(r, 'a'))
  r.inputRefs[0].sha256 = 'c'.repeat(64)
  assert.throws(() => Engine.act(r, 'finish', 'a', { receipt: old }), /派工绑定/)
})
test('节点预设文件参与派工绑定，改执行来源解除公共节点引用', () => {
  const r = Engine.create(template(n('a', { ref: 'shared' })), { id: 'r2', goal: '文件需求' })
  Engine.act(r, 'edit', 'a', {
    instructionRef: file('instructions', 'instruction'),
    materials: [file('context')],
  })
  assert.equal(get(r, 'a').ref, '')
  assert.equal(get(r, 'a').attempt, 2)
  assert.match(get(r, 'a').binding.inputs, /instructions/)
  assert.equal(r.attempts.length, 1)
})
test('脚本标识和参数能修改并正确作废旧尝试', () => {
  const r = Engine.create(
    template(n('a', { kind: 'script', scriptRef: 'unit-test', args: '--fast', ref: 'public' })),
    { id: 'r3', goal: '验证' },
  )
  Engine.act(r, 'edit', 'a', { scriptRef: 'full-test', args: '--full' })
  assert.equal(get(r, 'a').scriptRef, 'full-test')
  assert.equal(get(r, 'a').ref, '')
  assert.equal(get(r, 'a').attempt, 2)
  assert.throws(() => Engine.act(r, 'edit', 'a', { scriptRef: '../unregistered.cmd' }), /登记脚本/)
})
test('人工卡点按清单与凭据放行，不因隐藏的工具环境阻塞', () => {
  const r = Engine.create(
    template(
      n('sign', {
        kind: 'human',
        env: 'work',
        checklist: ['范围已确认', '回退路径已确认'],
        evidenceRequired: true,
      }),
      n('next'),
    ),
    { id: 'r4', goal: '确认', unavailable: ['work'] },
  )
  const h = get(r, 'sign')
  assert.equal(h.status, 'review')
  for (const value of [
    '通过',
    { reason: '通过', checks: '范围已确认回退路径已确认', evidence: '会议记录' },
    { reason: '通过', checks: ['范围已确认'], evidence: '会议记录' },
    { reason: '通过', checks: h.checklist },
  ]) {
    const before = structuredClone(r)
    assert.throws(() => Engine.act(r, 'approve', 'sign', value))
    assert.deepEqual(r, before)
  }
  Engine.act(r, 'approve', 'sign', {
    reason: '负责人已确认',
    checks: [...h.checklist],
    evidence: '评审会议记录 01',
  })
  assert.equal(h.status, 'done')
  assert.equal(get(r, 'next').status, 'running')
})
test('无清单的旧人工节点保留既有通过方式', () => {
  const r = Engine.create(template(n('sign', { kind: 'human' })), { id: 'r5', goal: '兼容' })
  Engine.act(r, 'approve', 'sign', '同意')
  assert.equal(r.status, 'done')
})
test('资料哈希、角色和清单配置错误必须在启动前拒绝', () => {
  assert.throws(
    () => Engine.create(template(n('a')), { id: 'bad', inputRefs: [file('x', 'unsupported')] }),
    /资料引用/,
  )
  for (const extra of [
    { materials: [file('x', 'reference', 'broken')] },
    { instructionRef: file('x', 'unsupported') },
    { checklist: [''] },
    { args: { unsafe: true } },
  ])
    assert.ok(Engine.validate(template(n('a', extra))).length)
})
