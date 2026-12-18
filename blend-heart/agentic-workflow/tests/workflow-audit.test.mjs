import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorkflow } from '../workflow/index.mjs'
import { nextCheck } from '../workflow/scheduling.mjs'

const task = (id, options = {}) => ({
  id, name: id, kind: 'prompt', prompt: '核对门店账单', expected: id + '.md', ...options,
})
const gate = task('gate', { kind: 'human' })
const matt = (options = {}) => task('dev', {
  kind: 'pack', packId: 'mattpocock', designGate: true, ...options,
})
const evidenceError = /依据|产物|材料/

// Drive the same API and persisted files as the console. Only time and the
// executor are controlled. Each reply identifies its actual dispatch.
async function fixture(t, steps, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bh-workflow-audit-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }))
  let now = Date.parse(options.now || '2026-12-16T01:00:00Z')
  const clock = () => new Date(now).toISOString()
  const starts = []
  const adapter = {
    start({ node, state }) {
      const id = node.id + '-' + state.attempt
      starts.push({ nodeId: node.id, phase: state.phase, at: clock() })
      if (starts.length === 1) now += options.firstStartMs || 0
      return { jobId: 'job-' + id, runId: 'run-' + id, sessionId: 'session-' + node.id }
    },
    inspect({ execution, binding, node }) {
      return {
        status: 'complete',
        jobId: execution.jobId,
        runId: execution.runId,
        sessionId: execution.sessionId,
        report: {
          bindingKey: binding.key, outcome: 'pass', completed: true, summary: '逐项核对通过',
          documents: [{ name: node.id + '.md', content: '本次核对结果 ' + execution.runId }],
        },
      }
    },
    decide({ decision }) {
      return { key: decision.key, by: 'independent-review', outcome: 'pass', note: '依据完整', checked: [] }
    },
    syncSchedules: (_run, rows) => rows.map(row => ({ ...row, status: 'synced' })),
  }
  const output = join(root, 'output')
  const boot = () => createWorkflow({
    clock, adapter, output, state: join(root, 'state'), personal: join(root, 'personal'),
    team: join(root, 'team'), nodesDir: join(root, 'nodes'),
  })
  let app = boot()
  const post = (path, body) => app.request('POST', path, body)
  const { template } = await post('/templates', {
    template: { name: '门店对账', steps: steps.map(nodes => ({ nodes })) },
  })
  const plan = {
    source: template.source, templateId: template.id, digest: template.digest, inputs: { requirement: '核对金额' },
  }
  const { token } = await post('/preview', plan)
  const { run } = await post('/runs', { ...plan, token, requestKey: 'audit-1' })
  const dir = join(output, run.inputs.requestId, 'runs', run.id)
  const path = '/runs/' + run.id
  const read = async () => (await app.request('GET', path)).run
  const command = async body => (await post(path + '/commands', { ...body, revision: (await read()).revision })).run
  return {
    run, read, starts, post, command,
    approve: (nodeId, minutes) => command({ nodeId, type: 'approve', checked: [], note: '会议确认', minutes }),
    reboot() { app = boot() },
    tick: async () => { await app.tick(run.id); return read() },
    now: () => now,
    advanceTo: value => { now = Date.parse(value) },
    manifest: join(dir, 'manifest.json'),
    artifact: digest => join(dir, 'artifacts', digest + '.md'),
  }
}

test('派工边界 · 并行首项跨过窗口结束时刻，后项等到下个窗口', async t => {
  const f = await fixture(t, [[task('first'), task('night', { window: '20:00-08:00' })]], {
    now: '2026-12-15T23:59:59.500Z', firstStartMs: 2000,
  })
  assert.deepEqual(f.starts.map(s => s.nodeId), ['first'])
  assert.equal(f.run.nodes.night.status, 'waiting')
  assert.equal(f.run.nodes.night.dueAt, '2026-12-16T12:00:00.000Z')
  assert.ok(f.run.events.some(e => e.type === 'missed-window' && e.nodeId === 'night'))
  f.advanceTo(f.run.nodes.night.dueAt)
  await f.tick()
  assert.deepEqual(f.starts.map(s => s.nodeId), ['first', 'night'])
})

test('并行审批 · Matt 设计获批后继续实现，另一分支等人不应挂起本分支', async t => {
  const f = await fixture(t, [[gate, matt({ aiApproval: true })]])
  let run = await f.tick()
  assert.equal(run.nodes.gate.status, 'review')
  if (run.nodes.dev.status === 'pending') {
    const due = nextCheck(run, f.now())
    assert.ok(Number.isFinite(due), '获批分支仍需自动唤醒')
    f.advanceTo(new Date(due).toISOString())
    run = await f.tick()
  }
  assert.equal(run.nodes.dev.status, 'running')
  assert.equal(run.nodes.dev.phase, 'implement')
  assert.equal(run.nodes.gate.status, 'review')
  assert.deepEqual(f.starts.map(s => s.phase), ['design', 'implement'])
})

function corrupt(f, run) {
  const file = f.artifact(run.nodes.source.receipt.artifacts[0].digest)
  assert.ok(existsSync(file))
  writeFileSync(file, '模拟交付前内容发生变化')
}

async function recoverSource(f, needsApproval) {
  f.reboot()
  const saved = await f.read()
  assert.ok(saved.controls.nodes.source.includes('rewind'), '重启后受损节点应可重跑')
  assert.equal(existsSync(f.manifest), false, '旧证据不得生成交付清单')
  await f.command({ type: 'rewind', nodeId: 'source', note: '重新生成正确依据' })
  let run = await f.tick()
  if (needsApproval) {
    assert.equal(run.nodes.gate.status, 'review')
    run = await f.approve('gate')
  } else {
    run = await f.tick()
  }
  assert.equal(run.nodes.source.attempt, 2)
  assert.equal(run.delivery?.status, 'published')
  assert.equal(existsSync(f.manifest), true)
}

test('人工审批 · 上游证据损坏不能批准，修复后可再次确认和归档', async t => {
  const f = await fixture(t, [[task('source')], [gate]])
  const pending = await f.tick()
  assert.equal(pending.nodes.gate.status, 'review')
  corrupt(f, pending)
  await assert.rejects(f.approve('gate'), evidenceError)
  const run = await f.read()
  assert.notEqual(run.nodes.gate.status, 'done')
  assert.ok(!run.events.some(e => e.type === 'approval' && e.nodeId === 'gate'))
  await recoverSource(f, true)
})

test('交付归档 · 最后一步执行期间旧产物损坏，明确指出依据问题并允许重跑', async t => {
  const f = await fixture(t, [[task('source')], [task('deliver')]])
  const pending = await f.tick()
  assert.equal(pending.nodes.deliver.status, 'running')
  corrupt(f, pending)
  const run = await f.tick()
  assert.notEqual(run.delivery?.status, 'published')
  const reasons = [run.delivery?.error, run.nodes.source.reason, ...run.events.slice(pending.events.length).map(e => e.message)]
  assert.ok(reasons.some(message => evidenceError.test(message)), '应区分产物损坏和目录写入失败')
  await recoverSource(f, false)
})

test('交付清单 · Matt 的设计审批与会议纪要在实现和测试完成后仍可独立查阅', async t => {
  const f = await fixture(t, [[matt()]])
  const pending = await f.tick()
  assert.equal(pending.nodes.dev.review, 'design')
  const content = '本次会议限定在门店小票，保留收据编号。'
  const { material } = await f.post('/materials', { name: '设计会议纪要.md', role: 'reference', content })
  await f.approve('dev', material)
  await f.tick()
  const run = await f.tick()
  assert.equal(run.delivery?.status, 'published')
  const manifest = JSON.parse(readFileSync(f.manifest, 'utf8'))
  const node = manifest.nodes.find(n => n.id === 'dev')
  const design = node.decisions?.find(d => d.phase === 'design' && d.attempt === 1)
  assert.equal(design?.approval?.outcome, 'approve')
  assert.equal(design.approval.note, '会议确认')
  assert.equal(design.approval.minutes.digest, material.digest)
  assert.equal(readFileSync(f.artifact(material.digest), 'utf8'), content)
})
