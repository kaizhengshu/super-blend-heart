// Run with node artifacts.test.mjs [path-to-playwright]. No local server or real files needed.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const browser = await chromium.launch({ channel: 'chrome' })
const path = (name) => fileURLToPath(new URL(name, import.meta.url))
try {
  const p = await browser.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(3000)
  await p.setContent(
    '<main id="main"></main><dialog id="modal"></dialog><div id="toast"></div><script>window.Run={stop(){}}</script>',
  )
  for (const name of ['studio', 'artifacts']) await p.addStyleTag({ path: path(name + '.css') })
  for (const name of ['icons', 'engine', 'model', 'studio', 'artifacts'])
    await p.addScriptTag({ path: path(name + '.js') })
  const before = await p.evaluate(() => {
    const t = Flow.templates().find((x) => x.id === 'day')
    const r = Engine.create(t, { id: 'reader', goal: '库存扣减 <tag>', now: 1200 })
    for (const id of ['req', 'plan']) Engine.act(r, 'finish', id)
    Engine.act(r, 'approve', 'sign', '同意')
    Engine.act(r, 'finish', 'ui')
    Engine.act(r, 'rewind', 'ui')
    for (const id of ['ui', 'api', 'tests', 'join', 'qa', 'ship']) Engine.act(r, 'finish', id)
    window.demo = r
    Studio.register({
      artifact: (id) =>
        Artifacts.open(
          r,
          Engine.nodes(r.template).find((x) => x.id === id),
        ),
    })
    document.querySelector('#main').innerHTML = Artifacts.summary(r)
    return JSON.stringify(r)
  })
  const fits = async () =>
    assert.equal(
      await p.evaluate(() =>
        ['.ar-summary', '#modal', '.modal-body', '.ar-panel'].every((selector) => {
          const el = document.querySelector(selector)
          return el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth
        }),
      ),
      true,
    )
  assert.deepEqual(await p.locator('.ar-category b').allTextContents(), ['4', '2', '3'])
  for (const width of [390, 1440]) {
    await p.setViewportSize({ width, height: 820 })
    await p.click('[data-act="artifact:req"]')
    assert.match(await p.innerText('.ar-paper'), /库存扣减 <tag>/)
    assert.equal(await p.locator('.ar-paper tag').count(), 0)
    assert.equal(
      await p.evaluate(() =>
        document.querySelector('.ar-paper').innerText.includes(demo.template.steps[0].nodes[0].prompt),
      ),
      false,
    )
    await fits()
    await p.selectOption('[data-ar-source]', '1')
    assert.match(await p.innerText('.ar-paper'), /接口约定/)
    await p.selectOption('[data-ar-source]', '3')
    assert.match(await p.innerText('.ar-diff'), /allowRetry/)
    await fits()
    await p.click('[data-ar-tab="proof"]')
    assert.ok((await p.locator('.ar-checks .green').count()) > 0)
    await fits()
    await p.click('[data-ar-tab="history"]')
    await p.click('[data-ar-try="0"]')
    assert.match(await p.innerText('.ar-meta'), /历史快照 · 不计入交付/)
    assert.match(await p.innerText('.ar-diff'), /allowRetry/)
    await p.click('[data-ar-tab="history"]')
    await p.click('[data-ar-try="-1"]')
    assert.match(await p.innerText('.ar-meta'), /本轮已确认/)
    await p.selectOption('[data-ar-source]', '4')
    assert.match(await p.innerText('.ar-diff'), /applyOnce/)
    await p.selectOption('[data-ar-source]', '7')
    assert.match(await p.innerText('.ar-table'), /重复提交/)
    await fits()
    await p.click('[data-act="close"]')
  }
  assert.equal(await p.evaluate(() => JSON.stringify(demo)), before)
  await p.evaluate(() => {
    const r = Engine.create(
      Flow.templates().find((x) => x.id === 'loop'),
      { id: 'isolated', goal: '库存' },
    )
    const n = Engine.nodes(r.template)[0]
    Engine.act(r, 'finish', n.id, { receipt: { ...Engine.sample(r, n), attempt: 0 } })
    document.querySelector('#main').innerHTML = Artifacts.summary(r)
    Artifacts.open(r, n)
  })
  assert.equal(await p.locator('#modal .tag.red').count(), 1)
  assert.deepEqual(await p.locator('.ar-category b').allTextContents(), ['0', '0', '0'])
  assert.match(await p.innerText('.ar-summary'), /未确认回执 1 份.*预期未交 2 份/)
  await p.click('[data-ar-tab="body"]')
  assert.match(await p.innerText('.ar-panel'), /隐藏正文/)
  assert.deepEqual(errors, [])
  console.log('PASS · 390/1440 阅读、切换、历史隔离、无效回执和只读校验')
} finally {
  await browser.close()
}
