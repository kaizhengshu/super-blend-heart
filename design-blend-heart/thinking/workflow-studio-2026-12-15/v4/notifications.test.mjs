import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const browser = await chromium.launch({ channel: 'chrome' })
const file = process.argv.includes('--offline') ? '../studio-v4-offline.html' : '../studio-v4.html'
const url = new URL(file, import.meta.url).href
try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 850 }, serviceWorkers: 'block' })
  const errors = []
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
  await ctx.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue()
    errors.push('Unexpected network access')
    return route.abort()
  })
  // No actual OS notifications and no permission prompts during tests.
  await ctx.addInitScript(() => {
    window.testNotices = []
    window.permissionCalls = 0
    window.Notification = class {
      static permission = 'default'
      static async requestPermission() {
        permissionCalls++
        return (this.permission = 'denied')
      }
      constructor(title, options) {
        testNotices.push({ title, options })
      }
    }
  })
  const p = await ctx.newPage()
  p.setDefaultTimeout(3200)
  const inbox = '[data-act="inbox"]'
  const open = () => p.click(inbox)
  const close = () => p.click('#modal [data-act=close]')
  const desktop = () => p.click('[data-nt=desktop]')
  const filter = (name) => p.click('[data-filter=' + name + ']')
  const count = () => p.locator('.nt-item').count()
  const cards = () => p.locator('.nt-float').count()
  const rows = () => p.evaluate(() => Notifications.localAdapter.read().rows)
  const snapshot = () => p.evaluate(() => JSON.stringify(Flow.db.runs))
  const act = (op, reason = '') =>
    p.evaluate(
      ([op, reason]) => {
        Engine.act(Flow.selected(), op, 'api', reason)
        Flow.save()
      },
      [op, reason],
    )

  await p.goto(url)
  await p.waitForSelector('.nt-count')
  assert.equal(await p.evaluate(() => permissionCalls), 0)
  assert.equal(await cards(), 0, 'No backlog popup on first load')
  assert.equal((await rows()).length, 1)
  const initial = await snapshot()
  await open()
  await filter('todo')
  assert.equal(await count(), 1)
  assert.match(await p.innerText('.nt-detail'), /核对范围/)
  await p.click('[data-nt=all]')
  await filter('read')
  assert.equal(await count(), 1)
  await filter('unread')
  assert.equal(await count(), 0)
  assert.equal(await snapshot(), initial)
  await desktop()
  assert.match(await p.innerText('.nt-feedback'), /拒绝/)
  assert.equal(await p.evaluate(() => permissionCalls), 1)
  await p.evaluate(() => {
    Notification.permission = 'granted'
  })
  await desktop()
  assert.match(await p.innerText('.nt-feedback'), /已开启/)
  await p.click('[data-nt=test]')
  assert.equal(await cards(), 1)
  assert.equal(await p.evaluate(() => testNotices.length), 1)
  await p.click('.nt-float .iconbtn')
  assert.equal(await snapshot(), initial)
  await p.reload()
  assert.equal(await cards(), 0)
  assert.equal((await rows())[0].read, true)
  await p.evaluate(() => {
    Notification.permission = 'granted'
  })

  const special = '<img src=x onerror=alert(1)>'
  await act('fail', special)
  assert.equal(await cards(), 1)
  assert.equal(await p.locator('.nt-float img').count(), 0)
  assert.equal(await p.evaluate(() => testNotices.length), 1)
  assert.ok(!JSON.stringify(await p.evaluate(() => testNotices)).includes('img'))
  await p.evaluate(() => {
    Flow.save()
    Studio.shell()
    document.dispatchEvent(new Event('visibilitychange'))
    Notifications.sync()
  })
  assert.equal((await rows()).length, 2)
  assert.equal(await cards(), 1)
  assert.equal(await p.evaluate(() => testNotices.length), 1)
  await p.click('.nt-float .iconbtn')
  assert.equal((await rows())[0].read, false)
  const failed = await snapshot()
  await open()
  await p.click('.nt-new [data-index]')
  assert.equal(await snapshot(), failed)
  assert.equal((await rows())[0].read, true)
  await act('retry')
  await open()
  await filter('todo')
  assert.equal(await count(), 1)
  await filter('read')
  assert.equal(await p.locator('.nt-state.done').count(), 1)
  await close()
  await act('fail', special)
  assert.equal(await cards(), 1, 'A new attempt may encounter the same fault')
  assert.equal((await rows()).length, 3)
  await p.reload()
  assert.equal(await cards(), 0)
  await open()
  await p.setViewportSize({ width: 375, height: 740 })
  assert.ok(
    await p.evaluate(() => {
      const e = document.querySelector('.nt-panel')
      return e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth
    }),
  )
  await p.setViewportSize({ width: 1300, height: 850 })
  await close()

  const second = await ctx.newPage()
  await second.goto(url)
  await second.waitForSelector('.nt-count', { timeout: 2500 })
  await second.click(inbox)
  await second.click('.nt-mark')
  await p.waitForFunction(() => !document.querySelector('.nt-count'))
  assert.equal(await second.locator('.nt-float').count(), 0)
  assert.equal(await cards(), 0)
  await second.close()

  const result = await p.evaluate(() => {
    const run = structuredClone(Flow.selected())
    const [a, b, c, d] = Flow.all(run)
    Object.assign(a, { status: 'review', designWaiting: true, designRound: 1 })
    Object.assign(b, { status: 'review', peerPending: true })
    Object.assign(c, { status: 'blocked' })
    Object.assign(d, { status: 'running', question: { id: 'Q1', status: 'open', text: '请补充需求' } })
    run.changeRequests = [{ source: b.id, status: 'pending', id: 'CR1', cause: '调整范围' }]
    run.hold = { key: 'field', token: 'v1', items: [{ id: c.id }] }
    const first = Notifications.collect([run])
    const again = Notifications.collect([run])
    a.designRound++
    c.reason = '另一个环境不可用'
    d.question.status = 'closed'
    run.hold.token = 'v2'
    const next = Notifications.collect([run])
    const changed = next.filter((x) => !first.some((old) => old.key === x.key))
    run.status = 'stopped'
    run.changeRequests[0].status = 'approved'
    return {
      kinds: first.map((x) => x.kind),
      stable: JSON.stringify(first) === JSON.stringify(again),
      changed: changed.map((x) => x.kind),
      stopped: Notifications.collect([run]),
    }
  })
  assert.equal(result.stable, true)
  for (const kind of ['design', 'peer', 'question', 'hold', 'change', 'blocked'])
    assert.ok(result.kinds.includes(kind))
  assert.deepEqual(result.changed.sort(), ['blocked', 'design', 'hold'])
  assert.deepEqual(result.stopped, [])
  await p.evaluate(() => {
    const r = Flow.selected()
    Flow.all(r)
      .filter((n) => n.status === 'running' || n.status === 'failed')
      .forEach((n) => {
        n.questions = Array.from({ length: 5 }, (_, i) => ({ id: 'Q' + i, status: 'open', text: '等待答复' }))
      })
    Notifications.sync()
  })
  assert.equal(await cards(), 3)
  assert.ok((await rows()).filter((x) => x.kind === 'question').length >= 5)
  // Even at maximum occupancy, new reminders must not intercept the run's action menu.
  await p.locator('[data-act="options"]').click({ trial: true })
  await p.setViewportSize({ width: 375, height: 740 })
  assert.equal(await p.locator('.nt-float:visible').count(), 1)
  await p.locator('[data-act="options"]').click({ trial: true })
  assert.deepEqual(errors, [])
  console.log(
    'PASS · notifications · first load, delivery, permission, filters, retries, two tabs, mobile and revisions',
  )
} finally {
  await browser.close()
}
