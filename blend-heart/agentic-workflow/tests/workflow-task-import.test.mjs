import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isolatedConsole } from './helpers/isolated-console.mjs'

test('21 · 任务模板转换按实际执行定义判断兼容性，显示损失且不改变原任务', async (t) => {
  const { root, api, http } = await isolatedConsole(t)
  const create = (id, changes = {}) =>
    http(
      '/api/v1/batch/templates/custom',
      {
        id,
        name: '验收记录',
        kind: 'prompt',
        agentId: 'build',
        prompt: '核对业务字段。',
        ...changes,
      },
      201,
    )
  const convert = (taskId, status = 200) => api('/templates/from-task', { taskId }, status)
  const content = '一、订单版本与单据核对\n二、期限与金额\n三、单位  核实'
  const boundary = 'b'.repeat(91)
  await create('routine', {
    prompt: content,
    schedule: '0 10 * * 1',
    supervisor: { enabled: true },
    maxRetries: 2,
    timeoutMs: 180000,
    notification: { enabled: true },
  })
  await create('same-name', { prompt: '核对来源不同的同名项' })
  await create(boundary, { name: '核'.repeat(100), prompt: '查'.repeat(16000) })
  const incompatible = [
    ['role', { agentId: 'plan' }, /角色/],
    ['dependency', { skillPaths: ['skills/global/bh-workflow'] }, /技能/],
    ['bound', { sessionMode: 'bind', sessionId: 'example-history' }, /会话/],
    ['ongoing', { continue: true }, /跟进/],
    ['too-long', { prompt: '核'.repeat(16001) }, /16000/],
    ['title', { name: '核'.repeat(101) }, /100/],
    ['a'.repeat(92), {}, /96/],
  ]
  for (const [id, patch] of incompatible) await create(id, patch)
  const file = join(root, 'control/batch/templates.yaml')
  const before = readFileSync(file, 'utf8')
  const catalog = await api('/catalog')
  const row = (id) => catalog.taskTemplates.find((r) => r.id === 'custom-' + id)
  assert.equal(JSON.stringify(catalog.taskTemplates).includes('example-history'), false)

  await t.test('普通提示词复制保持换行和来源，不夹带调度、历史或监看设置', async () => {
    const task = row('routine')
    assert.equal(task.compatible, true)
    assert.equal(task.raw, undefined)
    assert.equal(task.prompt, undefined)
    const { node, changes } = await convert(task.id)
    assert.equal(node.prompt, content)
    assert.equal(node.name, task.name)
    assert.equal(node.kind, 'prompt')
    assert.deepEqual(Object.keys(node).sort(), [
      'acceptance',
      'expected',
      'id',
      'kind',
      'name',
      'prompt',
    ])
    assert.match(changes.join(' '), /时间/)
    assert.match(changes.join(' '), /监看/)
    assert.match(changes.join(' '), /重试/)
    assert.match(changes.join(' '), /超时/)
    const other = await convert(row('same-name').id)
    assert.equal(other.node.name, node.name)
    assert.equal(other.node.prompt, '核对来源不同的同名项')
    const { node: limit } = await convert(row(boundary).id)
    assert.equal(limit.prompt.length, 16000)
    const trial = await api('/templates/validate', {
      template: { name: '新草稿', steps: [{ nodes: [node, limit] }] },
    })
    assert.ok(trial.checks.every((check) => check.ok))
    assert.equal(readFileSync(file, 'utf8'), before)
    assert.deepEqual((await api('/runs')).runs, [])
  })
  for (const [id, , expected] of incompatible)
    await t.test('不可复制时目录和提交返回相同原因 · ' + id.slice(0, 12), async () => {
      const item = row(id)
      assert.equal(item.compatible, false)
      assert.match(item.reason, expected)
      assert.equal((await convert(item.id, 422)).message, item.reason)
    })
  await t.test('目录打开后若原任务改为指定角色，提交重新核实', async () => {
    await create('routine', { agentId: 'plan' })
    assert.match((await convert(row('routine').id, 422)).message, /角色/)
  })
  await t.test('单个旧任务格式异常不影响工作流目录，维护类继续隐藏', async () => {
    appendFileSync(
      join(root, 'control/batch/platform-templates.yaml'),
      [
        '',
        '  - id: old-number',
        '    kind: prompt',
        '    name: 旧模板',
        '    prompt: 123',
        '  - id: duplicated',
        '    kind: prompt',
        '    name: 来源甲',
        '    prompt: 针对 A',
        '  - id: duplicated',
        '    kind: prompt',
        '    name: 来源乙',
        '    prompt: 针对 B',
        '  - id: archive',
        '    kind: script',
        '    name: 日常归档',
        '  - id: development',
        '    kind: workflow',
        '    name: 通用开发',
        '  - id: internal',
        '    kind: prompt',
        '    visibility: maintenance',
        '    prompt: 系统维护',
        '',
      ].join('\n'),
    )
    const next = await api('/catalog')
    assert.ok(next.templates.some((item) => item.source === 'team'))
    assert.equal(
      next.taskTemplates.some((item) => item.id === 'platform-internal'),
      false,
    )
    for (const id of ['old-number', 'duplicated', 'archive', 'development']) {
      const entries = next.taskTemplates.filter((item) => item.id === 'platform-' + id)
      assert.equal(entries.length, 1)
      const [entry] = entries
      assert.equal(entry.compatible, false)
      assert.equal((await convert(entry.id, 422)).message, entry.reason)
    }
  })
})
