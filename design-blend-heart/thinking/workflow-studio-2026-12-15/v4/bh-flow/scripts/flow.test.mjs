import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const script = fileURLToPath(new URL('./flow.mjs', import.meta.url))
function invoke(args, input = '', expected = 0) {
  const result = spawnSync(process.execPath, [script, ...args], {
    input,
    encoding: 'utf8',
    windowsHide: true,
  })
  assert.equal(result.status, expected, result.stderr || result.stdout)
  const data = JSON.parse(result.stdout)
  assert.equal(data.ok, expected === 0)
  return data
}
test('只列内置模板和节点', () => {
  const list = invoke(['list']),
    catalog = invoke(['catalog'])
  assert.deepEqual(list.templates, catalog.templates)
  assert.ok(catalog.nodes.some((n) => n.ref === 'qa'))
  assert.ok(list.templates.some((t) => t.id === 'day' && t.nodes === 10))
})
test('中文建议保留原模板，标准输入校验完整补丁', () => {
  const before = invoke(['inspect', 'day'])
  const proposed = invoke(['propose', 'day', '验收循环上限改为5轮，前端开发后加人工确认'])
  assert.deepEqual(proposed.base, before.base)
  assert.equal(proposed.changes.length, 2)
  assert.ok(proposed.trial.simulated)
  const checked = invoke(['check', 'day', '-'], JSON.stringify(proposed))
  assert.equal(checked.verifiedBase, true)
  assert.equal(checked.template.builtin, false)
  assert.equal(checked.template.steps.find((s) => s.type === 'loop').limit, 5)
  assert.deepEqual(invoke(['inspect', 'day']), before)
})
test('裸操作数组显式标记未核对版本', () => {
  const p = invoke(['propose', 'simple', '后端开发拆成三路并行'])
  const checked = invoke(['check', 'simple', JSON.stringify(p.ops)])
  assert.equal(checked.verifiedBase, false)
  assert.ok(checked.template.steps.some((s) => s.type === 'parallel' && s.nodes.length === 3))
})
test('拒绝过期、不同来源或越界的补丁', () => {
  const { base, ops } = invoke(['propose', 'day', '验收循环改为4轮'])
  for (const key of Object.keys(base)) {
    const patch = { base: { ...base, [key]: 'stale' }, ops }
    assert.match(invoke(['check', 'day', '-'], JSON.stringify(patch), 1).error, /变化/)
  }
  invoke(['check', 'day', '[{"id":"verify","op":"limit","value":123}]'], '', 1)
  invoke(['check', 'day', 'not JSON'], '', 1)
})
test('不自动读取网络地址、非 JSON 文件或缺失文件', () => {
  for (const file of [
    'https://example.invalid/data.json',
    '//server/data.json',
    script,
    'absent-template.json',
  ])
    invoke(['inspect', file], '', 1)
})
