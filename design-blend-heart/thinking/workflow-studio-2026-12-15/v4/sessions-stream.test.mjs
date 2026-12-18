import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const browser = await chromium.launch({ channel: 'chrome' })
const file = process.argv.includes('--offline') ? '../studio-v4-offline.html' : '../studio-v4.html'
try {
  const p = await browser.newPage({ viewport: { width: 1330, height: 900 }, serviceWorkers: 'block' })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue()
    errors.push('Unexpected network access')
    return route.abort()
  })
  p.setDefaultTimeout(4200)
  const chat = (key) =>
    p
      .locator('[data-chat="' + key + '"]')
      .first()
      .click()
  const open = (id) => p.evaluate((k) => Studio.jump('chat:' + k), id)
  const close = () => p.locator('#modal [data-act=close]').click()
  // Compare persisted workflow state across reloads, omitting transient undefined keys.
  const run = () => p.evaluate(() => JSON.stringify(Flow.selected()))
  const reply = (i) => p.locator('.bhx-assistant[data-reply="' + i + '"]')
  const say = async (text, state = 'delivered') => {
    await p.selectOption('.bhx-scenario', state)
    await p.fill('.bhx-compose textarea', text)
    await chat('send')
  }
  await p.goto(new URL(file, import.meta.url).href)
  const before = await run()
  await open('api')
  assert.equal(await reply('brief').count(), 1)
  await say('检查本次验收标准')
  await reply(0).locator('.streaming').waitFor()
  const partial = await reply(0).locator('p').innerText()
  assert.ok(partial.length > 0)
  assert.match(await p.locator('.bhx-receipt').innerText(), /已送达/)
  await reply(0).locator('summary').click()
  await p.waitForFunction(
    (text) => document.querySelector('[data-reply="0"] p').textContent.length > text.length,
    partial,
  )
  assert.equal(await reply(0).locator('details[open]').count(), 1)
  await close()
  await open('ui')
  assert.equal(await p.locator('.bhx-sent').count(), 0)
  await say('前端测试 <b>只显示文本</b>')
  await close()
  await open('api')
  await reply(0).locator('.streaming').waitFor({ state: 'hidden' })
  assert.doesNotMatch(await p.locator('.bhx-log').innerText(), /前端测试/)
  const full = await reply(0).locator('p').innerText()
  assert.ok(full.length > partial.length)
  assert.deepEqual(await run(), before)
  console.log('PASS incremental response, tool disclosure and session isolation')

  await p.reload()
  await open('ui')
  await reply(0).locator('.streaming').waitFor({ state: 'hidden' })
  assert.match(await reply(0).innerText(), /前端测试/)
  assert.equal(await p.locator('.bhx-sent b').count(), 0)
  await close()
  await open('api')
  assert.equal(await reply(0).locator('p').innerText(), full)
  await say('测试失败', 'failed')
  await p.locator('.bhx-receipt.failed').waitFor()
  assert.equal(await reply(1).count(), 0)
  await say('测试超时', 'unknown')
  await p.locator('.bhx-receipt.unknown').waitFor()
  assert.equal(await reply(2).count(), 0)
  await chat('verify')
  await reply(2).locator('.streaming').waitFor()
  assert.equal(await p.locator('.bhx-sent').count(), 3)
  assert.equal(await reply(1).count(), 0)
  await p.setViewportSize({ width: 390, height: 844 })
  assert.ok(
    await p.evaluate(
      () =>
        document.querySelector('.modal-body').scrollWidth <=
        document.querySelector('.modal-body').clientWidth,
    ),
  )
  assert.deepEqual(await run(), before)
  assert.deepEqual(errors, [])
  console.log('PASS reload, late receipt, no output on failure or timeout, mobile and run immutability')
} finally {
  await browser.close()
}
