import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installConsole, startConsole } from './helpers/isolated-console.mjs'

// Only the disposable console's provider is replaced. The BH adapter still
// dispatches batch runs, builds the real task prompt and checks the receipt.
const controlled = String.raw`
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { patchRun } from '../../../.opencode/lib/bh-batch-runs-lib.js'
import { taskPrompt, parseResult } from './model-contract.mjs'

export function createProvider(root) {
  return {
    name: 'controlled-rollout',
    available: () => true,
    execute(data) {
      const { run, state, runId, job, binding, node } = data
      const prompt = taskPrompt(data, data.systems)
      const sent = { id: run.id, runId, binding: binding.key, attempt: state.attempt, prompt, jobPrompt: job.prompt }
      appendFileSync(join(root, 'dispatch.jsonl'), JSON.stringify(sent) + '\n')
      if (run.inputs.requestId === 'pre-release' && state.attempt === 1) throw Error('核对服务暂时中断')
      const receipt = { bindingKey: binding.key, completed: true, outcome: 'pass', summary: '三笔订单应收金额一致' }
      const evidence = '# 对账结果\n门店 3 笔订单，应收与实收均为 4250 分。依据 ' + node.prompt
      const report = parseResult(evidence + '\nBH_RESULT ' + JSON.stringify(receipt), data)
      patchRun(root, runId, { status: 'success', finishedAt: new Date().toISOString(), workflowReport: report })
    },
  }
}
`

const original = { prompt: '按订单逐笔核对金额', expected: '逐笔对账.md', acceptance: '列出应收实收总额' }
const updated = { prompt: '按门店汇总后核对金额', expected: '门店对账.md', acceptance: '列出门店笔数及汇总金额' }
const ref = 'rollout-check'
const subject = template => template.steps[0].nodes[0]

test('21 · 公共节点发布和回退只影响新实例，等待、重启与失败重试始终使用锁定的实际指令', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'bh-public-version-'))
  let server
  t.after(async () => {
    await server?.stop()
    rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
  })
  const install = installConsole(dir)
  const { root, home } = install
  const reboot = async () => {
    await server?.stop()
    server = await startConsole({ ...install, env: { BH_WORKFLOW_PUBLISH: '1' } })
  }
  const api = (...args) => server.api(...args)
  const catalog = () => api('/catalog')
  const get = async run => (await api('/runs/' + run.id)).run
  const template = async id => (await catalog()).templates.find(item => item.id === id)
  const records = () => readFileSync(join(root, 'dispatch.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))

  writeFileSync(join(root, 'tools/bh-console-api/workflows/provider.mjs'), controlled)
  writeFileSync(join(root, 'dispatch.jsonl'), '')
  const library = join(root, 'agentic-workflow/templates')
  const node = { id: ref, version: '1', name: '核对门店订单', kind: 'prompt', ...original }
  writeFileSync(join(library, 'nodes', ref + '.json'), JSON.stringify(node))
  // Runtime windows are in UTC+8. Start six hours from now, including across midnight.
  const now = Date.now()
  const hour = offset => new Date(now + (8 + offset) * 3600000).toISOString().slice(11, 16)
  const window = hour(6) + '-' + hour(7)
  const team = { id: 'rollout-company', name: '公司对账', version: '1', steps: [{ nodes: [{ id: 'audit', ref, window }] }] }
  const companyFile = join(library, 'missions', team.id + '.json')
  writeFileSync(companyFile, JSON.stringify(team))
  await reboot()

  const baseline = await template(team.id)
  const personal = structuredClone(baseline)
  personal.name = '个人对账'
  subject(personal).autonomous = true
  const { template: mine } = await api('/templates', { template: personal })
  const personalFile = join(home, 'superagent/templates/missions', mine.id + '.json')
  const saved = readFileSync(personalFile, 'utf8')
  const pointer = subject(JSON.parse(saved))
  assert.equal(pointer.ref, ref)
  assert.equal(pointer.prompt, undefined)
  assert.equal(pointer.autonomous, true)
  const fork = structuredClone(baseline)
  subject(fork).prompt = '手工核对指定订单'
  const { template: detached } = await api('/templates', { template: fork })
  assert.equal(subject(detached).ref, undefined)

  async function plan(tpl, key) {
    const body = { source: tpl.source, templateId: tpl.id, digest: tpl.digest, inputs: { requirement: '门店对账', requestId: key } }
    const { token } = await api('/preview', body)
    return { ...body, token, requestKey: key }
  }
  async function start(tpl, key) {
    const { run } = await api('/runs', await plan(tpl, key))
    assert.equal(run.nodes.audit.status, 'waiting')
    assert.equal(run.template.digest, tpl.digest)
    return run
  }
  async function command(run, type, note) {
    return (await api('/runs/' + run.id + '/commands', { type, note, revision: run.revision, nodeId: 'audit' })).run
  }
  async function execute(run, version, rule, failure = false) {
    assert.equal(subject(run.template).version, version)
    const started = await command(run, 'immediate')
    const { run: finished } = await api('/runs/' + started.id + '/tick', {})
    const state = finished.nodes.audit
    assert.equal(state.status, failure ? 'failed' : 'done', state.reason)
    const dispatch = records().filter(r => r.id === run.id && r.attempt === state.attempt)
    assert.equal(dispatch.length, 1)
    const [sent] = dispatch
    assert.equal(sent.runId, state.execution.runId)
    assert.equal(sent.binding, state.binding.key)
    assert.equal(sent.jobPrompt, rule.prompt)
    for (const text of Object.values(rule)) assert.ok(sent.prompt.includes(text), text)
    const { run: batch } = await server.http('/api/v1/batch/runs/' + sent.runId)
    assert.equal(batch.workflow.missionId, run.id)
    assert.equal(batch.workflow.bindingKey, sent.binding)
    assert.equal(batch.status, failure ? 'error' : 'success')
    if (failure) assert.match(state.reason, /核对服务暂时中断/)
    else {
      assert.equal(finished.delivery.status, 'published')
      const [file] = state.receipt.artifacts
      assert.equal(file.name, rule.expected)
      const body = await api('/runs/' + run.id + '/artifacts/' + file.digest)
      assert.ok(body.content.includes(rule.prompt))
    }
    return finished
  }
  async function release(change, version) {
    const request = { id: ref, ...change }
    const checked = await api('/nodes/check', request)
    assert.equal(checked.passed, true)
    assert.deepEqual(checked.affected.map(v => v.source + '/' + v.id).sort(), ['personal/' + mine.id, 'team/' + team.id])
    const result = await api('/nodes/publish', { ...request, token: checked.token })
    assert.equal(result.release.version, version)
    assert.equal(result.release.restore, change.restore)
    assert.equal(readFileSync(companyFile, 'utf8'), JSON.stringify(team))
    assert.equal(readFileSync(personalFile, 'utf8'), saved)
    assert.equal(subject(await template(detached.id)).prompt, '手工核对指定订单')
  }

  const queued = await start(baseline, 'pre-release')
  const stalePreview = await plan(mine, 'stale-plan')
  const invalid = { id: ref, patch: { acceptance: '' } }
  const rejected = await api('/nodes/check', invalid)
  assert.equal(rejected.passed, false)
  await api('/nodes/publish', { ...invalid, token: rejected.token }, 422)
  await release({ patch: updated }, '2')
  await api('/runs', stalePreview, 409)
  await reboot()
  const restored = await get(queued)
  assert.equal(restored.nodes.audit.status, 'waiting')
  assert.equal(restored.nodes.audit.dueAt, queued.nodes.audit.dueAt)
  assert.deepEqual(restored.template, queued.template)
  assert.equal(readFileSync(join(root, 'dispatch.jsonl'), 'utf8'), '')
  const failed = await execute(restored, '1', original, true)
  await reboot()
  const retry = await command(await get(failed), 'retry', '核对服务已恢复，请重试')
  assert.equal(retry.nodes.audit.status, 'waiting')
  const result = await execute(retry, '1', original)
  assert.equal(result.nodes.audit.attempt, 2)
  assert.equal(result.nodes.audit.history[0].execution.runId, failed.nodes.audit.execution.runId)
  assert.notEqual(result.nodes.audit.execution.runId, failed.nodes.audit.execution.runId)
  assert.match(records()[1].prompt, /核对服务已恢复/)

  const teamV2 = await start(await template(team.id), 'company-v2')
  const mineV2 = await start(await template(mine.id), 'personal-v2')
  await execute(teamV2, '2', updated)
  await release({ restore: '1' }, '3')
  await reboot()
  await execute(await get(mineV2), '2', updated)
  for (const id of [team.id, mine.id]) {
    const after = await start(await template(id), 'restored-' + id)
    await execute(after, '3', original)
  }
  const history = (await catalog()).publicNodes.find(n => n.id === ref).releases
  assert.deepEqual(history.map(v => v.version), ['3', '2', '1'])
  assert.equal(history[0].restore, '1')
  assert.equal(records().length, 6)
  assert.deepEqual((await get(result)).template, queued.template)
  assert.deepEqual((await get(teamV2)).template, teamV2.template)
})
