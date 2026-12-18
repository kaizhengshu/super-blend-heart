// node rework.test.mjs <path-to-playwright> [--offline]
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const url = new URL(process.argv.includes('--offline') ? '../studio-v4-offline.html' : '../studio-v4.html', import.meta.url)
const browser = await chromium.launch({ channel: 'chrome' })
const instruction = '旧接口返回值不变。\n库存不足只标记失败行。'
const keep = '保留单条入口'
const acceptance = '补充 2 行部分成功用例'
const rework = (n) => JSON.parse(n.binding.inputs).find((x) => x?.[0] === 'rework-v1')?.[1]
async function test(name, body, width = 1440) {
  const p = await browser.newPage({ serviceWorkers: 'block', viewport: { width, height: 860 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5500)
  await p.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue()
    errors.push('Unexpected external request')
    return route.abort()
  })
  const act = async (...keys) => {
    for (const key of keys) await p.locator('[data-act="' + key + '"]:visible').first().click()
  }
  const node = (id) => p.evaluate((id) => Flow.all(Flow.selected()).find((n) => n.id === id), id)
  const run = () => p.evaluate(() => Flow.selected())
  const fill = async () => {
    await p.fill('#reason', instruction)
    await p.click('.rw-form summary')
    await p.fill('#rw-keep', keep)
    await p.fill('#rw-acceptance', acceptance)
    const html = await p.innerText('.rw-preview')
    for (const line of [instruction, keep, acceptance, '原验收条件', '演练不向模型发送']) assert.ok(html.includes(line), line)
    assert.equal(await p.locator('#why,#rw-background').count(), 0)
    assert.equal(await p.evaluate(() => document.querySelector('.modal-body').scrollWidth - document.querySelector('.modal-body').clientWidth), 0)
  }
  try {
    await p.goto(url.href)
    await body({ p, act, run, node, fill })
    assert.deepEqual(errors, [])
    console.log('PASS', name)
  } finally {
    await p.close()
  }
}
try {
  await test('paused rewind binds on dispatch, preserves siblings and validates the correction', async ({ p, act, run, node, fill }) => {
    await act('node:api', 'op:pause')
    const original = await run()
    const sibling = await node('ui')
    const api = await node('api')
    await act('confirm:rewind', 'commit:rewind')
    assert.match(await p.innerText('.form-error'), /修改意见/)
    await fill()
    await act('close')
    assert.deepEqual(await run(), original)
    await act('confirm:rewind')
    await fill()
    await act('commit:rewind')
    assert.equal((await node('api')).binding, undefined)
    assert.match(await p.innerText('.rw-record summary'), /等待派工/)
    await act('op:resume')
    const current = await node('api')
    assert.equal(current.attempt, api.attempt + 1)
    assert.equal(current.prompt, api.prompt)
    assert.equal(current.ref, api.ref)
    assert.deepEqual(current.rework, { origin: 'rewind', fromAttempt: api.attempt, instruction, keep, acceptance, rule: api.rule })
    assert.deepEqual(rework(current), current.rework)
    assert.deepEqual(await node('ui'), sibling)
    assert.match(await p.innerText('.rw-record summary'), /已绑定本轮输入/)
    await act('inspect:io')
    assert.match(await p.innerText('.rw-record'), /未向模型发送/)
    assert.ok(await p.evaluate(() => {
      const r = structuredClone(Flow.selected())
      const n = Flow.all(r).find((n) => n.id === 'api')
      n.rework.instruction += '派工后篡改'
      try { Engine.act(r, 'finish', n.id) }
      catch (error) { return /过期|绑定/.test(error.message) }
      return false
    }))
    await act('op:finish', 'node:api', 'inspect:past')
    await p.click('.rw-history summary')
    assert.match(await p.innerText('.rw-history'), /库存不足只标记失败行/)
  })
  await test('retry can add or carry feedback, editing strips transient input and records a diff', async ({ p, act, node, run, fill }) => {
    await act('node:api', 'fault', 'missing', 'op:retry')
    assert.equal(rework(await node('api')), undefined)
    await act('fault', 'missing', 'confirm:retry')
    assert.equal(await p.inputValue('#reason'), '')
    await fill()
    await act('commit:retry')
    const withNote = await node('api')
    assert.equal(rework(withNote).instruction, instruction)
    await act('fault', 'missing', 'op:retry')
    const carried = await node('api')
    assert.equal(rework(carried).instruction, instruction)
    assert.equal(carried.rework.fromAttempt, withNote.attempt)
    await act('adjust')
    assert.equal(await p.locator('#why').count(), 0)
    await p.fill('[data-d-field="prompt"]', '使用最新库存接口')
    await p.click('#apply')
    await p.locator('dialog[open]').waitFor({ state: 'hidden' })
    assert.equal((await node('api')).rework, undefined)
    assert.equal(rework(await node('api')), undefined)
    assert.equal((await run()).reworkNotes.length, 2)
    await p.reload()
    await act('node:api', 'inspect:past')
    await p.click('.rw-edit summary')
    const diff = await p.innerText('.rw-edit')
    assert.ok(diff.includes(withNote.prompt))
    assert.ok(diff.includes('使用最新库存接口'))
    assert.equal(await p.locator('.rw-history .rw-record').count(), 2)
  }, 390)
  await test('review rejection is recorded before retry and reaches only the next attempt', async ({ p, act, node, fill }) => {
    await act('page:templates')
    await p.click('[data-tpl="1"] [data-library="use"]')
    await p.fill('#goal', '校对改动范围')
    await act('start', 'node:req', 'op:finish', 'op:finish')
    assert.equal((await node('plan')).status, 'review')
    await act('confirm:reject')
    await fill()
    await act('commit:reject')
    assert.equal(rework(await node('plan')), undefined)
    assert.match(await p.innerText('.rw-record summary'), /重试时带入/)
    await act('confirm:retry')
    assert.equal(await p.inputValue('#reason'), instruction)
    await act('close', 'op:retry')
    assert.equal(rework(await node('plan')).instruction, instruction)
    assert.equal(rework(await node('plan')).keep, keep)
    await act('op:finish', 'confirm:approve', 'commit:approve')
    assert.equal(rework(await node('api')), undefined)
  })
  await test('human rework has no model input, stale confirmations cannot add records', async ({ p, act, run }) => {
    await act('node:sign', 'confirm:rewind')
    assert.equal(await p.locator('.rw-form').count(), 0)
    assert.match(await p.innerText('#modal'), /人工待办/)
    await act('close', 'node:api', 'confirm:rewind')
    await p.fill('#reason', instruction)
    await p.evaluate(() => Engine.act(Flow.selected(), 'pause'))
    await act('commit:rewind')
    assert.match(await p.innerText('.form-error'), /已有变化/)
    assert.equal((await run()).reworkNotes, undefined)
  })
} finally {
  await browser.close()
}
