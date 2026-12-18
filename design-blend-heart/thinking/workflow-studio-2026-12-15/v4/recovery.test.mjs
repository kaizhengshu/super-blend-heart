// Standalone browser test. Pass an optional path to an installed Playwright package.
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
  p.on('request', (req) => errors.push('Unexpected request ' + req.url()))
  p.setDefaultTimeout(3000)
  await p.setContent(
    '<dialog id="modal"></dialog><div id="toast"></div><script>window.Run={stop(){}}</script>',
  )
  for (const name of ['studio', 'recovery']) await p.addStyleTag({ path: path(name + '.css') })
  for (const name of ['icons', 'engine', 'model', 'studio', 'recovery'])
    await p.addScriptTag({ path: path(name + '.js') })
  const before = await p.evaluate(() => JSON.stringify(Flow.db))
  assert.equal(
    await p.evaluate(() => {
      const { initial, reduce } = Recovery
      const lost = initial('lost'),
        unknown = reduce(lost, 'inspect'),
        stream = initial('stream')
      const question = initial('question'),
        review = reduce(initial('drift'), 'report')
      return (
        reduce(lost, 'migrate') === lost &&
        reduce(unknown, 'migrate') === unknown &&
        reduce(unknown, 'preview') === unknown &&
        reduce(stream, 'retry') === stream &&
        reduce(review, 'approve') === review &&
        reduce(question, 'answer', '   ') === question
      )
    }),
    true,
  )
  const op = (name) => p.locator('[data-rc-op="' + name + '"]')
  const scene = (name) => p.click('[data-rc-case="' + name + '"]')
  const packet = () => p.locator('.rc-json pre').textContent().then(JSON.parse)
  const fits = async () =>
    assert.ok(
      await p.evaluate(() =>
        ['.modal-body', '.rc-demo'].every((sel) => {
          const el = document.querySelector(sel)
          return el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth
        }),
      ),
    )
  for (const width of [390, 1440]) {
    await p.setViewportSize({ width, height: 820 })
    await p.evaluate(() => Studio.jump('recovery'))
    assert.equal(await p.locator('.rc-json').getAttribute('open'), null)
    assert.match(await p.innerText('.rc-state'), /running/)
    await op('reconnect').click()
    const live = await packet()
    assert.deepEqual([live.attempt, live.epoch, live.lastEventSeq], [1, 4, 211])
    await fits()

    await scene('question')
    assert.ok(await op('answer').isDisabled())
    await p.fill('[data-rc-answer]', '其余行继续 <tag>')
    await scene('stream')
    assert.equal((await packet()).lastEventSeq, 211)
    await scene('question')
    await op('undelivered').click()
    assert.equal(await p.inputValue('[data-rc-answer]'), '其余行继续 <tag>')
    assert.equal((await packet()).type, 'answer.rejected')
    await op('answer').click()
    assert.match(await p.innerText('.rc-action'), /发送成功.*验收尚未通过/)
    assert.match(await p.innerText('.rc-history'), /其余行继续 <tag>/)
    assert.equal(await p.locator('.rc-history tag').count(), 0)
    assert.equal((await packet()).questionId, 'Q-17')
    await fits()

    await scene('failure')
    for (const attempt of [2, 3]) {
      await op('retry').click()
      assert.equal((await packet()).attempt, attempt)
      await op('crash').click()
    }
    assert.ok(await op('retry').isDisabled())
    await scene('drift')
    await op('report').click()
    assert.match(await p.innerText('.rc-state'), /paused/)
    assert.equal((await packet()).type, 'change.requested')

    await scene('lost')
    await op('inspect').click()
    assert.ok(await op('preview').isDisabled())
    await op('reconcile').click()
    await op('preview').click()
    assert.match(await p.innerText('.rc-manifest'), /隔离恢复/)
    assert.equal((await packet()).sessionId, 'ses_7A')
    await fits()
    await op('migrate').click()
    const current = await packet()
    assert.deepEqual([current.attempt, current.epoch, current.sessionId], [2, 5, 'ses_8B'])
    await op('late').click()
    const old = await packet()
    assert.deepEqual([old.type, old.epoch, old.sessionId], ['receipt.quarantined', 4, 'ses_7A'])
    assert.match(await p.innerText('.rc-binding'), /ses_8B.*epoch 5/)
    assert.match(await p.innerText('.rc-state'), /running/)
    await p.click('.rc-json summary')
    await fits()
    await op('reset').click()
    assert.equal((await packet()).type, 'session.unrecoverable')
    await p.click('[data-act="close"]')
  }
  assert.equal(await p.evaluate(() => JSON.stringify(Flow.db)), before)
  assert.deepEqual(errors, [])
  console.log('PASS · 390/1440 五类恢复、隔离、迁移前置条件、旧回执、无外发与运行只读')
} finally {
  await browser.close()
}
