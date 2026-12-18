import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 920 }, serviceWorkers: 'block' })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) =>
    route.request().url().startsWith('file:') ? route.continue() : route.abort(),
  )
  p.setDefaultTimeout(4000)
  await p.goto(new URL('../studio-v4.html', import.meta.url).href)
  const click = async (...selectors) => {
    for (const selector of selectors)
      await p
        .locator(selector + ':visible')
        .first()
        .click()
  }
  const render = () => p.evaluate(() => Topics.render(document.getElementById('main')))
  await click('[data-act="page:topics"]')
  assert.equal(await p.locator('.tp-run').count(), 3)
  assert.equal(await p.locator('.tp-node').count(), 23)
  await click('[data-topic=filter2]')
  const unopened = p.locator('[data-run="1048"][data-n="fix"]')
  assert.match(await unopened.innerText(), /已开题 · 未派工/)
  await unopened.click()
  assert.match(await p.locator('.tp-detail').innerText(), /demo-1048-fix-mattpocock/)
  assert.match(await p.locator('.tp-detail').innerText(), /作业编号/)
  assert.doesNotMatch(await p.locator('.tp-detail').innerText(), /执行编号|节点会话/)
  await click('#modal [data-act=close]', '[data-topic=filter3]')
  assert.equal(await p.locator('.tp-node[data-n=join]').count(), 2)
  assert.equal(await p.locator('.tp-node[data-n=api]').count(), 0)
  await click('[data-topic=filter0]')
  await click('[data-n="api"]')
  assert.match(await p.locator('.tp-detail').innerText(), /demo-1048-node-api-a1/)
  assert.equal(await p.locator('.tp-progress li').count(), 3)
  await click('[data-topic="chat"]', '#modal [data-act=close]')
  await click('[data-n="api"]', '[data-topic="batch"]', '#modal [data-act=close]')
  await click('[data-topic=filter1]')
  await p.fill('.tp-tools input', '1046')
  await click('[data-n=qa]')
  await p.selectOption('.tp-detail select', '1')
  assert.match(await p.locator('.tp-detail').innerText(), /demo-1046-node-qa-a1/)
  await click('[data-topic="run"]')
  assert.equal(await p.evaluate(() => Flow.selected().id), '1046')

  // Skipped repairs are registered but never handed to an executor.
  const skipped = await p.evaluate(() => {
    const t = Flow.templates().find((t) => t.id === 'loop')
    const run = Engine.create(t, { id: 'unused', goal: '首轮通过' })
    const fix = Flow.all(run).find((n) => n.id === 'fix')
    const before = Topics.link(run, fix)
    Engine.act(run, 'finish', 'qa')
    Topics.node(run, fix)
    return { before, after: Topics.link(run, fix), status: fix.status }
  })
  assert.equal(skipped.status, 'skipped')
  assert.ok(skipped.before && skipped.before === skipped.after)
  assert.match(await p.locator('.tp-detail').innerText(), /已开题 · 未派工/)
  assert.doesNotMatch(await p.locator('.tp-detail').innerText(), /执行编号|节点会话/)
  await click('#modal [data-act=close]')

  // One task, one session, three milestones. Retiring a run keeps the original progress.
  const tracking = await p.evaluate(() => {
    const t = Flow.templates().find((t) => t.id === 'fast')
    Engine.nodes(t).find((n) => n.id === 'api').matt = 'gate'
    const run = Engine.create(t, { id: 'staged', goal: '题内阶段' })
    const api = Flow.all(run).find((n) => n.id === 'api')
    const key = () => [Topics.link(run, api), api.session, api.attempt].join('/')
    const keys = [key()]
    Engine.act(run, 'milestone', 'api')
    Topics.node(run, api)
    keys.push(key())
    const waiting = document.querySelector('.tp-progress').textContent
    Engine.act(run, 'designPass', 'api', '设计核对完成')
    Engine.act(run, 'milestone', 'api')
    keys.push(key())
    Engine.act(run, 'finish', 'api')
    keys.push(key())
    Engine.act(run, 'rewind', 'api', '需求更新')
    Topics.node(run, api)
    return { keys, waiting, topic: Topics.link(run, api), other: Topics.link(run, { ...api, pack: 'chat' }) }
  })
  assert.equal(new Set(tracking.keys).size, 1)
  assert.match(tracking.waiting, /等待人工审批/)
  assert.notEqual(tracking.topic, tracking.other)
  assert.equal(await p.locator('.tp-progress .tp-passed').count(), 0)
  await p.selectOption('.tp-detail select', '1')
  assert.equal(await p.locator('.tp-progress .tp-passed').count(), 3)
  await click('#modal [data-act=close]')

  // A repeated title is not a requirement identifier.
  await p.evaluate(() => {
    const [a, b, c] = Flow.db.runs
    b.goal = c.goal = a.goal
    b.context = c.context = a.context
    b.requestId = a.id
    a.hold = { items: [{ id: 'req' }] }
  })
  await render()
  assert.equal(await p.locator('.tp-list>section').count(), 2)
  assert.equal(await p.locator('.tp-list>section').first().locator('.tp-run').count(), 2)
  assert.match(await p.locator('[data-run="1048"][data-n="req"]').textContent(), /等待解决冲突/)
  assert.equal(
    await p.evaluate(() =>
      Topics.link(
        Flow.db.runs[0],
        Flow.all(Flow.db.runs[0]).find((n) => n.id === 'sign'),
      ),
    ),
    '',
  )
  for (const width of [1440, 1024, 775, 390]) {
    await p.setViewportSize({ width, height: 844 })
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS registered topics, skipped repairs, staged Matt task, history, batch, sessions, hold and mobile layout',
  )
} finally {
  await browser.close()
}
