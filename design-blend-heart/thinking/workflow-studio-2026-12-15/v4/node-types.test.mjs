// node node-types.test.mjs <path-to-playwright> [--offline]
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const demo = new URL(
  process.argv.includes('--offline') ? '../studio-v4-offline.html' : '../studio-v4.html',
  import.meta.url,
)
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage({ viewport: { width: 1440, height: 920 }, serviceWorkers: 'block' })
const errors = []
p.setDefaultTimeout(4500)
p.on('pageerror', (e) => errors.push(e.message))
await p.route('**/*', (route) => {
  if (route.request().url().startsWith('file:')) return route.continue()
  errors.push('Unexpected external request')
  return route.abort()
})
const click =
  (name) =>
  async (...keys) => {
    for (const key of keys)
      await p
        .locator('[data-' + name + '="' + key + '"]:visible')
        .first()
        .click()
  }
const act = click('act')
const edit = click('d')
const field = (name) => p.locator('[data-d-field="' + name + '"]:visible')
const state = () => p.evaluate(() => Flow.selected())
const nodes = () => p.evaluate(() => Flow.all(Flow.selected()))
const panel = p.locator('.inspector')
const visible = async (show, hide) => {
  for (const name of show) assert.ok(await field(name).isVisible(), name + ' missing')
  for (const name of hide) assert.equal(await field(name).count(), 0, name + ' unexpected')
}
const human = ['assignee', 'checklist', 'evidenceRequired']
const script = ['scriptRef', 'args']
const automatic = ['env', 'peerReview', 'manual', 'repo']
try {
  await p.goto(demo.href)
  await act('page:templates')
  await click('library')('create', 'blank')
  await p.fill('.ds-title', '供货变更 · 人工评审与脚本回归')
  await edit('add', 'agent')
  await visible(['pack', ...automatic], [...human, ...script])
  await field('autonomous').check()
  await field('name').fill('整理变更')
  await field('out').fill('变更说明')
  await edit('add', 'human')
  await visible(human, ['autonomous', 'pack', ...script, ...automatic])
  await field('assignee').fill('业务负责人')
  await field('checklist').fill('核对明细\n\n确认回退方案')
  await field('evidenceRequired').check()
  await field('timed').check()
  await field('from').fill('08:00')
  await field('to').fill('18:00')
  await edit('add', 'script')
  await visible([...script, 'env'], ['autonomous', 'pack', ...human])
  await field('scriptRef').fill('inventory-check')
  await field('args').fill('--scope inventory <demo>')
  await edit('run')
  await act('sample', 'start')
  const [agent, gate, job] = await nodes()
  assert.equal(agent.kind, 'agent')
  assert.equal(agent.autonomous,true)
  assert.ok(!gate.autonomous && !job.autonomous)
  assert.equal(gate.kind, 'human')
  assert.equal(gate.assignee, '业务负责人')
  assert.deepEqual(gate.checklist, ['核对明细', '确认回退方案'])
  assert.equal(gate.window, '08:00-18:00')
  assert.equal(job.kind, 'script')
  assert.equal(job.scriptRef, 'inventory-check')
  assert.equal(job.args, '--scope inventory <demo>')
  console.log('PASS all three designer forms persist into the run')

  await act('locate')
  assert.ok(await panel.locator('[data-act^="chat:"]').isVisible())
  await act('op:finish')
  assert.equal((await state()).status, 'review')
  assert.equal((await nodes())[1].session, '')
  assert.match(await panel.innerText(), /业务负责人/)
  assert.doesNotMatch(await panel.innerText(), /Pack|运行环境|代码仓库|会话|独立复核/)
  await act('proof:' + agent.id)
  assert.match(await p.locator('#modal').innerText(), /变更说明/)
  await act('close', 'confirm:reject', 'commit:reject')
  assert.match(await p.locator('.form-error').innerText(), /退回原因/)
  await p.fill('#reason', '请补充回退方案')
  await act('commit:reject')
  assert.equal((await nodes())[1].status, 'failed')
  assert.match(await panel.innerText(), /请补充回退方案/)
  await act('op:retry')
  assert.equal((await nodes())[1].attempt, 2)
  await panel.locator('[data-human-check]').first().check()
  await act('confirm:approve')
  assert.equal(await p.locator('#modal [data-human-check]:checked').count(), 1)
  await act('commit:approve')
  assert.match(await p.locator('.form-error').innerText(), /逐项/)
  await p.locator('#modal [data-human-check]').last().check()
  await act('commit:approve')
  assert.match(await p.locator('.form-error').innerText(), /凭据/)
  await p.fill('#human-evidence', 'R-102')
  await p.fill('#reason', '评审纪要 R-102 已核对')
  await act('commit:approve')
  const approved = await state()
  assert.deepEqual(
    approved.humanDecisions.map((x) => x.decision),
    ['reject', 'approve'],
  )
  assert.deepEqual(approved.humanDecisions[1].checklist, gate.checklist)
  assert.equal(approved.humanDecisions[1].evidence, 'R-102')
  assert.equal((await nodes())[2].status, 'running')
  console.log('PASS human rejection, retry, checklist, evidence and decisions')

  assert.match(await panel.innerText(), /inventory-check/)
  assert.match(await panel.innerText(), /--scope inventory <demo>/)
  assert.doesNotMatch(await panel.innerText(), /Pack|会话/)
  await act('adjust')
  await visible([...script, 'env'], ['autonomous', 'pack', ...human])
  await field('scriptRef').fill('invalid ref')
  await p.click('#apply')
  assert.match(await p.locator('.form-error').innerText(), /登记脚本/)
  await field('scriptRef').fill('inventory-check-v2')
  await p.click('#apply')
  assert.equal((await nodes())[2].scriptRef, 'inventory-check-v2')
  assert.equal((await nodes())[2].attempt, 2)
  assert.equal((await nodes())[2].session, '')
  await act('op:finish')
  assert.equal((await state()).status, 'done')
  await p.reload()
  await act('node:' + gate.id)
  assert.match(await panel.innerText(), /评审纪要 R-102/)
  assert.doesNotMatch(await panel.innerText(), /待AI执行|待人工确认/)
  await act('inspect:past')
  assert.equal(await panel.locator('.human-record').count(), 2)
  assert.match(await panel.innerText(), /请补充回退方案/)
  console.log('PASS script reference validation, local rework and audit after reload')

  await act('newRun', 'sample', 'planEdit:api')
  await p.click('#modal .mi-node summary')
  await p.setInputFiles('[data-material="files"]', {
    name: 'review.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('核对审批资料'),
  })
  await p.locator('[data-material="resources"] option').first().waitFor({ state: 'attached' })
  const mid = await p.locator('[data-material="resources"] option').first().getAttribute('value')
  await p.selectOption('[data-material="resources"]', [mid])
  await p.selectOption('[data-material="preset"]', mid)
  await field('kind').selectOption('human')
  await visible(human, [...script, ...automatic, 'pack'])
  await field('assignee').fill('交付负责人')
  await field('kind').selectOption('script')
  await visible(script, [...human, 'pack'])
  await field('kind').selectOption('human')
  assert.equal(await field('assignee').inputValue(), '交付负责人')
  assert.equal(await p.locator('[data-material="resources"]').inputValue(), mid)
  assert.equal(await p.locator('[data-material="preset"]').inputValue(), mid)
  await p.setViewportSize({ width: 390, height: 844 })
  assert.ok(
    await p.evaluate(
      () =>
        document.querySelector('.modal-body').scrollWidth <=
        document.querySelector('.modal-body').clientWidth + 1,
    ),
  )
  await p.click('#planApply')
  await act('start')
  await p.locator('dialog[open]').waitFor({ state: 'hidden' })
  const converted = (await nodes()).find((n) => n.id === 'api')
  assert.equal(converted.kind, 'human')
  assert.equal(converted.ref, '')
  assert.equal(converted.repo, '')
  assert.equal(converted.env, '')
  assert.equal(converted.assignee, '交付负责人')
  assert.equal(converted.matt, '')
  assert.equal(converted.materials[0].id, mid)
  assert.equal(converted.instructionRef.id, mid)
  await act('node:api', 'inspect:io')
  assert.match(await panel.innerText(), /锁定的输入文件/)
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth === innerWidth))
  assert.deepEqual(errors, [])
  console.log('PASS type switching, hidden fields, narrow layout and personal copy')
} finally {
  await browser.close()
}
