// node v4/manual-check.test.mjs <local Playwright package path> [--offline]
// Exercise the scheduling dialog in an isolated file: context. Nothing may contact a real service.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const source = process.argv.includes('--offline') ? '../studio-v4-offline.html' : '../studio-v4.html'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const context = await browser.newContext({
    viewport: { width: 1380, height: 970 },
    serviceWorkers: 'block',
  })
  const errors = []
  context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)))
  await context.route('**/*', (route) => {
    const req = route.request()
    if (req.method() === 'GET' && req.url().startsWith('file:')) return route.continue()
    errors.push('Non-local or non-GET request')
    return route.abort()
  })
  const p = await context.newPage()
  p.setDefaultTimeout(4400)
  const run = (id) => p.evaluate((id) => Flow.db.runs.find((r) => r.id === id), id)
  const group = (id) => p.locator('.bt-group[data-run="' + id + '"]')
  const branch = (r) => r.template.steps.find((step) => step.type === 'parallel').nodes
  const confirm = p.locator('#modal [data-bt=now-confirm]')
  const close = () => p.click('#modal [data-bt=now-close]')
  const refresh = () => p.evaluate(() => Studio.jump('page:batch'))
  async function expand(id) {
    if ((await group(id).getAttribute('open')) === null) await group(id).locator('summary').click()
  }
  async function inspect(id) {
    await expand(id)
    await group(id).locator('[data-bt=now]').click()
    await p.waitForSelector('#modal[open] .bt-now-list')
    assert.match(await p.innerText('#modal'), new RegExp('#' + id))
  }
  async function entry(id) {
    await expand(id)
    await group(id).locator('[data-bt=entry]').click()
    const data = JSON.parse(await p.textContent('#modal .bt-src pre'))
    await p.click('#modal [data-act=close]')
    return data.projected
  }
  async function commit(id, expected) {
    const before = await run(id)
    await confirm.dblclick()
    assert.ok(await confirm.isDisabled())
    assert.match(await p.innerText('.bt-now-receipt'), new RegExp('新增派工 ' + expected.length + ' 个节点'))
    const after = await run(id)
    assert.equal(after.id, before.id)
    assert.equal(after.now, before.now)
    assert.deepEqual(after.manualChecks, [
      ...(before.manualChecks || []),
      { source: 'manual', time: before.now, started: expected },
    ])
    const newEvents = after.events.slice(before.events.length)
    assert.equal(newEvents.filter((x) => x.text.includes('手动检查')).length, 1)
    assert.deepEqual(after.attempts, before.attempts)
    return after
  }
  async function blocked(id, reason) {
    const unchanged = await run(id)
    await inspect(id)
    assert.equal(await confirm.count(), 0)
    assert.match(await p.innerText('#modal .bt-conflict'), reason)
    assert.ok(await p.locator('[data-bt=now-run]').isVisible())
    await close()
    assert.deepEqual(await run(id), unchanged)
  }
  const fits = async () => {
    const overflow = await p.evaluate(() => {
      const result = document.documentElement.scrollWidth > innerWidth ? ['document'] : []
      for (const el of document.querySelectorAll(
        '#modal,.modal-body,.modal-foot,.bt-panel,.bt-now-list,.bt-now-row',
      )) {
        const rect = el.getBoundingClientRect()
        if (rect.left < -1 || rect.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1)
          result.push(el.className || el.id)
      }
      return result
    })
    assert.deepEqual(overflow, [])
  }
  await p.goto(new URL(source + '#batch', import.meta.url).href)
  const live = '1048',
    day = '1047'
  const other = await run(day)
  const initial = await run(live)
  const schedule = await entry(live)
  assert.equal(schedule.schedule, '0 21 * * *')
  assert.equal(await group('1046').locator('[data-bt=now]').count(), 0)
  await inspect(live)
  assert.ok(branch(initial).every((n) => n.status === 'running'))
  assert.equal(await p.locator('.bt-now-row .state.running').count(), 3)
  assert.deepEqual(await run(live), initial, 'Opening a preview must be read-only')
  const checked = await commit(live, [])
  assert.deepEqual(checked.template, initial.template)
  assert.deepEqual(await run(day), other)
  await close()
  assert.deepEqual(await entry(live), schedule)
  console.log('PASS manual · no duplicate dispatch on a running branch or repeated confirmation')

  await inspect(day)
  assert.match(await p.innerText('.bt-now-list'), /等待人工处理/)
  const reviewed = await commit(day, [])
  assert.equal(reviewed.status, 'review')
  assert.deepEqual(reviewed.template, other.template)
  await close()
  // Use the real approval transition. Do not synthesize any receipts or accepted states.
  await p.evaluate((id) => {
    Engine.act(
      Flow.db.runs.find((x) => x.id === id),
      'approve',
      'sign',
      '按已评审方案实施',
    )
    Flow.save()
  }, day)
  await refresh()
  const beforeWindow = await run(day)
  const daySchedule = await entry(day)
  assert.ok(beforeWindow.now < 1200 && beforeWindow.status === 'waiting')
  await p.setViewportSize({ width: 390, height: 844 })
  await inspect(day)
  await fits()
  assert.match(await p.innerText('.bt-now-list'), /20:00/)
  const stillWaiting = await commit(day, [])
  await fits()
  assert.equal(stillWaiting.status, 'waiting')
  assert.ok(branch(stillWaiting).every((n) => n.status === 'waiting' && n.started == null && !n.session))
  assert.deepEqual(stillWaiting.template, beforeWindow.template)
  await close()
  console.log('PASS manual · 390px preview, approval and start windows remain binding')

  // A wake-up reached the service after 20:00. Advance only the clock, deliberately leaving
  // dispatch to the UI's manual action (Engine.act(clock) would dispatch by itself).
  await p.setViewportSize({ width: 1380, height: 970 })
  await p.evaluate((id) => {
    Flow.db.runs.find((x) => x.id === id).now = 1215
  }, day)
  await refresh()
  const late = await run(day)
  await inspect(day)
  assert.match(await p.innerText('#modal'), /3 个节点可新增派工/)
  assert.deepEqual(await run(day), late)
  const started = await commit(day, ['ui', 'api', 'tests'])
  const agents = branch(started).filter((n) => n.kind === 'agent')
  assert.ok(agents.length > 0 && agents.every((n) => n.session))
  assert.equal(new Set(agents.map((n) => n.session)).size, agents.length)
  assert.ok(
    branch(started).every(
      (n) => n.status === 'running' && n.started === 1215 && n.attempt === 1 && n.window === '20:00-08:00',
    ),
  )
  assert.equal(await p.locator('.bt-now-row').filter({ hasText: '本次检查已启动' }).count(), 3)
  await close()
  assert.deepEqual(await entry(day), daySchedule)
  assert.deepEqual(await run(live), checked)
  await p.reload()
  assert.deepEqual((await run(day)).manualChecks, started.manualChecks)
  await inspect(day)
  const again = await commit(day, [])
  assert.deepEqual(branch(again), branch(started))
  await close()
  console.log('PASS manual · delayed wake starts exactly the three eligible nodes on the original run')

  await inspect(live)
  await p.evaluate(() => {
    Engine.act(Flow.selected(), 'pause')
    Flow.save()
  })
  const paused = await run(live)
  assert.ok(paused.paused)
  await confirm.click()
  assert.match(await p.innerText('#modal .form-error'), /运行已变化/)
  assert.deepEqual(await run(live), paused)
  await close()
  await refresh()
  await blocked(live, /恢复运行/)
  // Isolate the pending-review guard from the separate pause guard, adding only a blocker.
  await p.evaluate((id) => {
    const r = Flow.db.runs.find((x) => x.id === id)
    r.changeRequests = [{ id: 'CR-test', status: 'pending', source: 'api', cause: '待审变更' }]
  }, day)
  await blocked(day, /审查/)
  await p.evaluate(() => Studio.jump('conflictDemo'))
  await p.click('#modal [data-act=close]')
  const conflict = await p.evaluate(() => Flow.selected())
  assert.ok(conflict.hold)
  await refresh()
  await blocked(conflict.id, /交接差异/)
  assert.deepEqual(errors, [])
  console.log('PASS manual · stale preview, pause, pending change and unresolved join cannot advance work')
} finally {
  await browser.close()
}
