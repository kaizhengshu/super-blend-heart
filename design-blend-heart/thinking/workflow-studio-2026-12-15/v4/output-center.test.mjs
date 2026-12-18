// Offline, standalone. Optional first argument points to the installed playwright package.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const browser = await chromium.launch({ channel: 'chrome' })
const path = (name) => fileURLToPath(new URL(name, import.meta.url))
try {
  const p = await browser.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (req) => errors.push('Unexpected request ' + req.url()))
  p.setDefaultTimeout(3000)
  await p.setContent(
    '<main id="main"></main><dialog id="modal"></dialog><div id="toast"></div><script>window.Run={stop(){}}</script>',
  )
  for (const name of ['studio', 'artifacts', 'output-center'])
    await p.addStyleTag({ path: path(name + '.css') })
  for (const name of ['icons', 'engine', 'model', 'studio', 'artifacts', 'output-center'])
    await p.addScriptTag({ path: path(name + '.js') })
  const before = await p.evaluate(() => {
    // Verify navigation arguments separately from Studio's selection side effects.
    window.Studio = {
      ...Studio,
      openRun: (...args) => {
        window.located = args
      },
    }
    const template = (id) => Flow.templates().find((t) => t.id === id)
    const create = (t, id, requestId, goal = '库存调整 <tag>') => {
      const r = Engine.create(t, { id, goal, now: 1200 })
      r.requestId = requestId
      return r
    }
    const t = template('fast')
    t.steps[0].nodes[0].agreement = '库存单位=件'
    t.steps[0].nodes[1].agreement = '库存单位=箱'
    const a = create(t, '601', 'R1')
    Engine.act(a, 'finish', 'ui')
    Engine.act(a, 'rewind', 'ui')
    for (const id of ['ui', 'api', 'tests']) Engine.act(a, 'finish', id)
    const b = create(template('simple'), '602', 'R2')
    for (const id of ['req', 'plan']) Engine.act(b, 'finish', id)
    const c = create(template('loop'), '603', 'R1', '库存调整初稿')
    const qa = Flow.all(c)[0]
    Engine.act(c, 'finish', 'qa', { receipt: { ...Engine.sample(c, qa), attempt: 0 } })
    const d = create(template('loop'), '604')
    Engine.act(d, 'finish', 'qa')
    Engine.act(d, 'finish', 'ship')
    Flow.db.runs = [a, b, c, d]
    return JSON.stringify(Flow.db)
  })
  const render = (opts = {}) =>
    p.evaluate((opts) => OutputCenter.render(document.getElementById('main'), opts), opts)
  const select = (name, value) => p.selectOption('[data-oc-filter="' + name + '"]', value)
  const filter = (k) => p.click('[data-oc-filter-state="' + k + '"]')
  const close = () => p.click('#modal [data-act="close"]')
  const fits = async () =>
    assert.ok(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.oc-read,.oc-run,.oc-controls')].every(
            (el) => el.scrollWidth <= el.clientWidth,
          ),
      ),
    )
  for (const width of [390, 1440]) {
    await p.setViewportSize({ width, height: 850 })
    await render()
    await fits()
    assert.equal(await p.locator('[data-oc-request]').count(), 3)
    assert.equal(await p.locator('[data-oc-request="R1"] .oc-run').count(), 2)
    assert.equal(await p.locator('.oc-page tag').count(), 0)
    assert.equal(await p.locator('.oc-extra[open]').count(), 0)
    assert.equal(await p.locator('[data-oc-run="604"] .oc-row').count(), 2)
    assert.equal(await p.locator('[data-oc-state="confirmed"]').count(), 4)
    assert.equal(await p.locator('[data-oc-state="review"]').count(), 1)
    await select('request', 'R1')
    assert.equal(await p.locator('.oc-run').count(), 2)
    await select('type', 'code')
    await filter('conflict')
    assert.equal(await p.locator('.oc-row').count(), 2)
    const branch = await p.evaluate(() => Flow.all(Flow.db.runs[0])[0].receipt.branch)
    await p.fill('[data-oc-filter="search"]', branch)
    assert.equal(await p.locator('.oc-row').count(), 1)
    await fits()
    await p.click('.oc-read')
    assert.match(await p.innerText('.ar-meta'), /尚未计入交付/)
    await close()
    await p.fill('[data-oc-filter="search"]', '')
    await filter('history')
    await p.click('.oc-read')
    assert.match(await p.innerText('.ar-meta'), /历史快照/)
    assert.match(await p.innerText('.ar-origin'), /第 1 次/)
    await close()
    await p.click('.oc-locate')
    assert.deepEqual(await p.evaluate(() => window.located), ['601', 'ui'])
    await p.click('.oc-controls [data-oc-clear]')
    await select('run', '603')
    await filter('rejected')
    await p.click('.oc-read')
    assert.equal(await p.locator('.ar-checks .red').count(), 1)
    await close()
    await render({ runId: '602' })
    assert.equal(await p.locator('.oc-run').count(), 1)
    await filter('expected')
    await p.locator('.oc-read').first().click()
    assert.equal(await p.locator('.ar-paper').count(), 0)
    await close()
    await filter('review')
    await p.click('.oc-read')
    assert.match(await p.innerText('.ar-paper'), /技术方案|处理流程/)
    await close()
    await p.fill('[data-oc-filter="search"]', 'no-such-branch')
    await p.click('.oc-empty [data-oc-clear]')
    assert.equal(await p.locator('.oc-run').count(), 4)
    await render({ runId: 'lost' })
    assert.equal(await p.locator('.oc-run').count(), 0)
  }
  assert.equal(await p.evaluate(() => JSON.stringify(Flow.db)), before)
  assert.deepEqual(errors, [])
  console.log('PASS · 390/1440 跨运行归集、同名隔离、分类、冲突、预期、历史和节点导航')
} finally {
  await browser.close()
}
