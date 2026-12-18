// node changes.test.mjs <path-to-playwright> [--offline]
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const demo = new URL(
  process.argv.includes('--offline') ? '../studio-v4-offline.html' : '../studio-v4.html',
  import.meta.url,
)
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
const node = (r, id) => r.template.steps.flatMap((s) => s.nodes).find((n) => n.id === id)
async function test(name, task) {
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' })
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue()
    errors.push('Unexpected external request')
    return route.abort()
  })
  const click = (key) => p.locator('[data-cr="' + key + '"]').click()
  const state = () => p.evaluate(() => Flow.selected())
  const open = async () => {
    await p.click('[data-act="options"]')
    await p.click('#modal [data-act="deviation"]')
  }
  const begin = async (kind = 'drift') => {
    await open()
    await p.selectOption('#cr-kind', kind)
    assert.equal(await p.locator('#cr-cause').count(), 0)
    assert.doesNotMatch(await p.innerText('.cr-layout'), /发生原因|变更原因/)
    await click('sample')
  }
  const approve = async () => {
    await click('review')
    await p.fill('#cr-opinion', '已核对开发分支与外部影响，可继续')
    await p.check('#cr-check')
    await click('approve')
  }
  try {
    await p.goto(demo.href)
    await task({ p, state, click, begin, approve, open })
    assert.deepEqual(errors, [])
    console.log('PASS', name)
  } finally {
    await p.close()
  }
}
try {
  await test('local correction, retained siblings, durable review and old evidence', async ({
    p,
    state,
    click,
    begin,
    open,
  }) => {
    const before = await state()
    await begin()
    await p.fill('#cr-actual', '  ')
    await click('submit')
    assert.match(await p.innerText('.form-error'), /实际表现/)
    assert.equal((await state()).paused, false)
    await p.fill('#cr-actual', '库存不足时整批退回')
    await click('submit')
    const paused = await state()
    assert.equal(paused.paused, true)
    assert.equal(paused.changeRequests[0].status, 'pending')
    assert.match(await p.innerText('.cr-layout'), /库存不足时整批退回/)
    assert.ok(paused.events.some((e) => e.text.includes('库存不足时整批退回')))
    assert.deepEqual(paused.template, before.template)
    await p.reload()
    assert.equal(await p.locator('.run-controls [data-act="op:resume"]').count(), 0)
    await p.click('.run-controls [data-act="deviation"]')
    await click('review')
    await click('approve')
    assert.match(await p.locator('.form-error').innerText(), /意见/)
    await p.fill('#cr-opinion', '已核对外部影响')
    await click('approve')
    assert.match(await p.locator('.form-error').innerText(), /人工核对/)
    await p.check('#cr-check')
    await click('approve')
    const result = await state()
    const q = result.changeRequests[0]
    assert.equal(q.status, 'approved')
    assert.equal(result.paused, false)
    assert.equal(result.template.builtin, false)
    assert.deepEqual(q.before.template, before.template)
    assert.equal(q.before.nodes.find((n) => n.id === 'api').branch, node(before, 'api').binding.branch)
    assert.equal(q.after.runId, result.id)
    assert.equal(q.opinion, '已核对外部影响')
    assert.ok(q.createdAt && q.reviewedAt)
    for (const id of ['ui', 'tests', 'req']) assert.deepEqual(node(before, id), node(result, id))
    assert.equal(node(result, 'api').attempt, 2)
    assert.equal(node(result, 'api').ref, '')
    assert.ok(node(result, 'api').prompt.includes(q.correction))
    assert.equal(result.attempts.find((x) => x.id === 'api').attempt, 1)
    assert.ok(q.affected.includes('qa') && !q.affected.includes('ui'))
    await p.reload()
    await open()
    assert.match(await p.innerText('.cr-layout'), /库存不足时整批退回/)
    await click('0')
    assert.match(await p.locator('.cr-layout').innerText(), /已核对外部影响/)
  })
  await test('unchanged requirements retain the original pause and template', async ({
    p,
    state,
    click,
    begin,
    approve,
  }) => {
    await p.click('[data-act="op:pause"]')
    await begin()
    await p.fill('#cr-correction', '')
    await click('submit')
    await approve()
    const result = await state()
    assert.ok(result.paused && result.template.builtin)
    assert.equal(node(result, 'api').attempt, 2)
    assert.equal(node(result, 'api').status, 'pending')
    assert.equal(result.events.filter((e) => e.text === '暂停运行').length, 1)
  })
  await test('new requirement rebinds every input and links the preserved run', async ({
    p,
    state,
    click,
    begin,
    approve,
    open,
  }) => {
    await p.setViewportSize({ width: 390, height: 844 })
    const old = await state()
    await begin('requirement')
    await p.fill('#cr-requirement', old.context)
    await click('submit')
    assert.match(await p.locator('.form-error').innerText(), /完整需求/)
    const revised = '新需求：逐笔审核，保留完整台账。'
    await p.fill('#cr-requirement', revised)
    await click('submit')
    await approve()
    const next = await state()
    const previous = await p.evaluate(() => Flow.db.runs[1])
    assert.equal(previous.status, 'stopped')
    assert.deepEqual(previous.template, old.template)
    assert.equal(previous.changeRequests[0].targetRunId, next.id)
    assert.equal(next.parentRunId, old.id)
    assert.equal(next.changeSummary.opinion, previous.changeRequests[0].opinion)
    assert.equal(next.requestId, old.id)
    assert.equal(next.requirementVersion, 2)
    assert.equal(next.context, revised)
    assert.equal(next.template.builtin, false)
    assert.equal(next.fullInput, true)
    assert.equal(JSON.parse(node(next, 'req').binding.inputs)[1], revised)
    assert.equal(node(next, 'api').started, null)
    assert.equal(node(next, 'api').session, '')
    assert.equal(node(next, 'api').resolution, undefined)
    assert.equal(node(next, 'api').binding, undefined)
    assert.equal(next.attempts.length, 0)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth === innerWidth))
    await p.reload()
    await open()
    await click('0')
    assert.match(await p.locator('.cr-layout').innerText(), /逐笔审核/)
    await click('source')
    assert.equal((await state()).id, old.id)
  })
  await test('changed baseline refuses stale approval, rejection keeps record', async ({
    p,
    state,
    click,
    begin,
  }) => {
    await begin()
    await click('submit')
    await click('review')
    await p.fill('#cr-opinion', '基线发生变化')
    await p.check('#cr-check')
    await p.evaluate(() => {
      const r = Flow.selected()
      Flow.all(r).find((n) => n.id === 'api').binding.head = 'changed'
    })
    await click('approve')
    assert.match(await p.locator('.form-error').innerText(), /基线已变化/)
    assert.equal((await state()).changeRequests[0].status, 'pending')
    await click('reject')
    const r = await state()
    assert.equal(r.changeRequests[0].status, 'rejected')
    assert.equal(r.changeRequests[0].opinion, '基线发生变化')
    assert.ok(r.paused && r.template.builtin)
    assert.equal(node(r, 'api').attempt, 1)
  })
  await test('a join conflict cannot be bypassed', async ({ p, state, open }) => {
    await p.click('[data-act="policy"]')
    await p.click('[data-act="conflictDemo"]')
    await p.click('#modal [data-act="close"]')
    await open()
    assert.match(await p.locator('.cr-layout').innerText(), /交接差异/)
    assert.equal(await p.locator('[data-cr="submit"]').count(), 0)
    assert.ok((await state()).hold)
  })
} finally {
  await browser.close()
}
