import test from 'node:test'
import assert from 'node:assert/strict'
import { createRun, transition } from '../workflow/domain/index.mjs'
import { inputBasis } from '../workflow/domain/evidence.mjs'

const dev = { id: 'dev', kind: 'prompt', name: '批量入库' }
const check = { id: 'accept', kind: 'prompt', name: '集成验收', loop: { target: 'gate', mode: 'ai', limit: 3 } }
const minutes = { name: '会议纪要.md', digest: 'a'.repeat(64), size: 24, role: 'reference' }

// Redo the upstream decision after the AI predicted that the implementation
// could be reused. The decision must be checked against the new inputs.
function repeat({ human = true, nextMinutes = minutes, nextNote = '按会议纪要执行' } = {}) {
  const gate = { id: 'gate', kind: human ? 'human' : 'prompt', name: '口径确认', manual: !human }
  const ctx = { now: '2026-12-16T00:00:00Z' }
  let run = createRun({
    id: 'inventory',
    template: { steps: [gate, dev, check].map(node => ({ nodes: [node] })) },
    inputs: { requirement: '门店库存舍入精度' },
    now: ctx.now,
  })
  const act = command => { run = transition(run, command, ctx) }
  const tick = () => act({ type: 'tick' })
  function submit(nodeId, outcome = 'pass') {
    act({ type: 'receipt', nodeId, receipt: {
      binding: run.nodes[nodeId].binding, completed: true, outcome, summary: '核验记录',
      artifacts: [{ name: nodeId + '.md', digest: 'f'.repeat(64), size: 30 }],
    } })
  }
  function approve(file, note) {
    if (!human) submit('gate')
    act({ type: 'approve', nodeId: 'gate', note, checked: [], minutes: file })
  }
  tick()
  approve(minutes, '按会议纪要执行')
  tick()
  submit('dev')
  tick()
  submit('accept', 'reject')
  act({
    type: 'decision', nodeId: 'accept', key: run.nodes.accept.decision.key,
    by: 'quality-review', outcome: 'pass', note: '仅上游重新确认', selected: ['gate'],
  })
  ctx.now = '2026-12-16T10:30:00Z'
  tick()
  approve(nextMinutes, nextNote)
  tick()
  return run
}

test('关联审批的纪要内容变化，即使文件名、字节数和审批意见相同也要核实旧结果', () => {
  const run = repeat({ nextMinutes: { ...minutes, digest: 'b'.repeat(64) } })
  assert.equal(run.nodes.dev.status, 'unverified')
  assert.equal(run.nodes.dev.reuse, undefined)
  assert.equal(run.nodes.accept.status, 'pending')
  assert.equal(run.nodes.accept.attempt, 1)
})

test('上游任务报告相同，附加的审批意见改变也不能直接沿用', () => {
  const run = repeat({ human: false, nextNote: '改为先汇总再舍入' })
  assert.equal(run.nodes.dev.status, 'unverified')
  assert.equal(run.nodes.accept.status, 'pending')
})

test('仅上游审批时间、轮次和尝试号变化时，仍可按原依据沿用', () => {
  const run = repeat()
  assert.equal(run.nodes.gate.attempt, 2)
  assert.notEqual(run.nodes.gate.history[0].approval.at, run.nodes.gate.approval.at)
  assert.equal(run.nodes.dev.reuse.by, 'ai')
  assert.equal(run.nodes.dev.attempt, 1)
  assert.equal(run.nodes.accept.status, 'running')
  assert.equal(run.nodes.accept.round, 2)
})

test('输入比对包含人工沿用意见、审批核对项和文件摘要，排除核实时间、修订与重试计数', () => {
  const run = repeat({ human: false })
  const gate = run.nodes.gate
  gate.reuse = { by: 'human', note: '金额按元', at: '2026-12-16T12:00:00Z', attempt: 2, revision: 4, round: 2 }
  const original = inputBasis(run, dev)
  Object.assign(gate.reuse, { at: '2026-12-18T08:00:00Z', attempt: 9, revision: 32, round: 5 })
  assert.equal(inputBasis(run, dev), original)
  gate.reuse.note = '金额按分'
  assert.notEqual(inputBasis(run, dev), original)
  gate.reuse.note = '金额按元'
  gate.approval.checked = ['含税']
  assert.notEqual(inputBasis(run, dev), original)
  gate.approval.checked = []
  gate.receipt.artifacts[0].digest = 'd'.repeat(64)
  assert.notEqual(inputBasis(run, dev), original)
})
