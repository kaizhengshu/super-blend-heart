// Offline-only command tests. No filesystem access beyond the bundled modules.
import { test } from 'node:test'
import assert from 'node:assert/strict'

Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true })
await import('./engine.js')
await import('./model.js')
await import('./assistant-edit.js')

const { propose, applyPatch } = FlowEdit
const get = (id) => Flow.templates().find((t) => t.id === id)
const node = (t, ref) => Engine.nodes(t).find((n) => n.ref === ref)

test('隔离预演不改变公司模板、已启动运行或个人模板', () => {
  const t = get('day'),
    before = structuredClone(t),
    db = structuredClone(Flow.db)
  const { trial, template } = propose(
    t,
    '把开发时间改为21:30至次日07:00，给方案设计加人工确认；验收循环上限改成五轮',
  )
  assert.equal(trial.status, 'review')
  assert.equal(node(trial.template, 'plan').status, 'review')
  assert.equal(template.builtin, false)
  assert.notEqual(template.id, t.id)
  assert.equal(template.steps.find((s) => s.type === 'loop').limit, 5)
  for (const ref of ['api', 'ui']) assert.equal(node(template, ref).window, '21:30-07:00')
  assert.deepEqual(t, before)
  assert.deepEqual(Flow.db, db)
})

test('先拆分后设置全体开发节点的启动时段，回放覆盖新旧节点', () => {
  const t = get('simple')
  const result = propose(t, '后端开发拆成三路并行\n所有开发改为21:00-07:00\n给前端开发加人工确认')
  const replay = applyPatch(t, result.ops)
  assert.deepEqual(replay.steps, result.template.steps)
  for (const ref of ['ui', 'api']) assert.equal(node(replay, ref).window, '21:00-07:00')
  assert.equal(node(replay, 'ui').manual, true)
  assert.equal(node(replay, 'tests').window, '')
})

test('可继续指向刚新增的分支，保存重载后名称、规则和确认条件不丢失', () => {
  const t = get('fast')
  const { ops, template } = propose(
    t,
    '并行组新增「核对文档」分支，给核对文档加人工确认，核对文档追加验收条件：文档已通过检查',
  )
  const replay = applyPatch(t, JSON.parse(JSON.stringify(ops)))
  assert.deepEqual(replay.steps, template.steps)
  const n = Engine.nodes(replay).find((n) => n.name === '核对文档')
  assert.equal(n.manual, true)
  assert.ok(n.rule.endsWith('文档已通过检查'))
  assert.equal(n.ref, '')
  assert.deepEqual(Flow.resolve(replay), replay)
})

test('追加标准解除单个引用，其他公共节点继续跟随发布', () => {
  const { template } = propose(get('day'), '回归验收追加验收条件：兼容旧客户端')
  const edited = Engine.nodes(template).find((n) => n.id === 'qa')
  assert.equal(edited.ref, '')
  assert.ok(edited.rule.endsWith('兼容旧客户端'))
  assert.equal(node(template, 'fix').ref, 'fix')
})

test('危险的歧义不得变成有效命令', () => {
  const t = get('day'),
    before = structuredClone(t)
  for (const text of [
    '并行组加一支',
    '并行组添加人工确认',
    '并行组新增分支',
    '所有开发改为20:00-20:00',
    '给后端开发加人工确认，删除方案设计',
    '验收循环最大轮次10轮',
    '验收循环上限改为4轮，验收循环上限改为5轮',
  ]) {
    assert.throws(() => propose(t, text), undefined, text)
  }
  assert.throws(() => propose(get('simple'), '前后端开发改为21:00-07:00'))
  assert.deepEqual(t, before)
})

test('重复目标须带步骤编号，缺少编号不应只改其中一个', () => {
  const t = get('simple')
  t.steps.push({ type: 'single', id: 'copy', nodes: [{ ...node(t, 'api'), id: 'a2' }] })
  assert.throws(() => propose(t, '后端开发加人工确认'), /多个/)
  const { template } = propose(t, '第6步后端开发加人工确认')
  assert.equal(template.steps.at(-1).nodes[0].manual, true)
  assert.equal(node(template, 'api').manual, false)
})

test('拒绝未声明操作、越界配置和混入未知字段的补丁', () => {
  const t = get('day')
  for (const item of [
    { op: 'delete', id: 'req' },
    { op: 'manual', id: 'req', value: true, extra: 'x' },
    { op: 'manual', id: 'sign', value: false },
    { op: 'limit', id: 'verify', value: 100 },
    { op: 'split', id: 'qa' },
    { op: 'window', id: 'api', value: '22:30-29:00' },
  ]) {
    assert.throws(() => applyPatch(t, [item]))
  }
})
test('流程助手区分 Matt 阶段确认、独立复核与节点完成签字', () => {
  const t = get('day')
  const { ops, template } = propose(t, '后端开发详细设计后加人工确认，回归验收开启独立复核')
  assert.equal(node(template, 'api').matt, 'gate')
  assert.equal(node(template, 'api').manual, false)
  assert.equal(node(template, 'qa').peerReview, true)
  assert.equal(Engine.nodes(template).length, 10)
  assert.equal(node(applyPatch(t, ops), 'api').matt, 'gate')
  assert.equal(node(t, 'api').matt, 'track')
  assert.throws(() => propose(t, '回归验收详细设计后加人工确认'))
})

test('助手开启自主执行时不取消原有审批，也不改写内置模板',()=>{
  const t=get('simple')
  const {template}=propose(t,'方案设计开启自主执行')
  assert.equal(node(template,'plan').autonomous,true)
  assert.equal(node(template,'plan').manual,true)
  assert.ok(!node(t,'plan').autonomous)
})

