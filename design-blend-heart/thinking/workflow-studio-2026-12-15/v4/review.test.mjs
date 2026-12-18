// Run with node review.test.mjs <path-to-playwright> [--offline].
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const { chromium } = createRequire(import.meta.url)(
  process.argv[2] ? resolve(process.argv[2]) : 'playwright',
)
const demo = new URL(
  process.argv.includes('--offline') ? '../studio-v4-offline.html' : '../studio-v4.html',
  import.meta.url,
)
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage({ serviceWorkers: 'block', reducedMotion: 'reduce' })
const issues = [],
  seen = new Set()
let buttons = 0,
  fields = 0,
  rendered = 0
p.setDefaultTimeout(4000)
p.on('pageerror', (e) => issues.push(e.message))
await p.route('**/*', (r) => {
  if (r.request().url().startsWith('file:')) return r.continue()
  issues.push('external request')
  return r.abort()
})
const act = async (...keys) => {
  for (const k of keys)
    await p
      .locator('[data-act="' + k + '"]:visible')
      .first()
      .click()
}
const run = () => p.evaluate(() => Flow.selected())
const audit = ({ where }) => {
  const visible = (x) =>
    x.checkVisibility({ visibilityProperty: true }) &&
    x.getClientRects().length &&
    !x.closest('[inert]')
  const root = document.querySelector('dialog[open]') || document
  const select = (sel) => [...root.querySelectorAll(sel)].filter(visible)
  const problems = []
  if (document.documentElement.scrollWidth > innerWidth + 1)
    problems.push('overflow ' + document.documentElement.scrollWidth)
  const buttons = select('button,a[href],[role="button"]')
  for (const b of buttons)
    if (!(b.innerText.trim() || b.ariaLabel || b.title || b.hasAttribute('aria-labelledby')))
      problems.push('unnamed ' + b.outerHTML.slice(0, 92))
  const fields = select('input,textarea,select')
  for (const el of fields)
    if (
      !(
        el.ariaLabel ||
        el.title ||
        el.hasAttribute('aria-labelledby') ||
        Array.from(el.labels || []).some((x) => x.innerText.trim())
      )
    )
      problems.push('field ' + el.outerHTML.slice(0, 85))
  const actions = select('[data-act]').map((x) => x.dataset.act)
  for (const a of actions) if (!Studio.handles(a)) problems.push('unknown ' + a)
  return {
    where,
    buttons: buttons.length,
    fields: fields.length,
    actions,
    problems: [...new Set(problems)],
  }
}
const check = async (where) => {
  const a = await p.evaluate(audit, { where })
  rendered++
  buttons += a.buttons
  fields += a.fields
  a.actions.forEach((k) => seen.add(k.split(':')[0]))
  if (a.problems.length) issues.push([where, a.problems.slice(0, 4)])
}
try {
  for (const width of [1366, 390, 320]) {
    await p.setViewportSize({ width, height: 840 })
    for (const where of [
      'run/1048',
      'run/1047',
      'runs',
      'templates',
      'batch',
      'topics',
      'outputs',
      'lab',
      'delivery/1046',
      'live',
    ]) {
      await p.goto(demo.href + '#' + where)
      await p.waitForFunction(
        (k) =>
          document.body.dataset.source === (k === 'live' ? 'bh' : 'demo') &&
          (k.includes('/')
            ? String(Flow.selected().id) === k.split('/')[1]
            : !!document.querySelector('#rail .current[data-act="page:' + k + '"]')),
        where,
      )
      await check(width + ' ' + where)
    }
  }
  console.log('layout', JSON.stringify(issues))
  await p.setViewportSize({ width: 1366, height: 840 })
  await p.goto(demo.href + '#run/1048')
  await act('guide')
  await check('scenarios')
  await act('close', 'newRun', 'sample')
  const notes = '请保留兼容性 <接口>，不加新依赖'
  await p.fill('#instructions', notes)
  await check('launch')
  await act('planEdit:req')
  await check('adjust')
  await p.keyboard.press('Escape')
  assert.equal(await p.inputValue('#instructions'), notes)
  await act('planEdit:req')
  await p.fill('#modal [data-d-field=prompt]', '兼容旧参数')
  await p.click('#planApply')
  await p.selectOption('#planTpl', 'loop')
  await p.waitForSelector('#replace-template')
  await act('close')
  assert.equal(await p.inputValue('#instructions'), notes)
  assert.equal(await p.inputValue('#planTpl'), '')
  await act('start')
  await p.waitForSelector('#modal[open]', { state: 'hidden' })
  const r = await run()
  assert.equal(r.instructions, notes)
  assert.equal(r.template.instructions, undefined)
  assert.ok(!(await p.evaluate((notes) => JSON.stringify(Flow.templates()).includes(notes), notes)))
  assert.equal(r.template.builtin, false)
  assert.equal(r.template.steps[0].nodes[0].prompt, '兼容旧参数')
  assert.ok(r.template.steps[0].nodes[0].binding.inputs.includes(notes))
  await act('locate', 'inspect:io')
  assert.ok((await p.innerText('.run-instructions')).includes(notes))
  await check('node inputs')
  console.log(
    'PASS personal draft survives back and switch cancellation, per-run notes stay isolated',
  )
  await act('page:runs', 'filter:todo')
  await p.click('.runrow[data-act^="run:1047:"]')
  assert.equal((await run()).status, 'review')
  assert.ok(!(await p.locator('[data-act="auto"]:visible').count()))
  await check('approval')
  await act('confirm:approve')
  await p.fill('#reason', '核对成功')
  await act('commit:approve')
  assert.equal((await run()).status, 'waiting')
  await check('window')
  await act('op:jump')
  assert.equal(
    (await run()).template.steps.flatMap((s) => s.nodes).filter((n) => n.status === 'running')
      .length,
    3,
  )
  console.log('PASS pending run opens approval, waits for window, dispatches three branches')
  await p.setViewportSize({ width: 320, height: 780 })
  await check('mobile inspector')
  await act('dismissNode', 'view:out')
  await p.click('[data-rd-tab="proof"]')
  await check('proof')
  await p.click('[data-rd-tab="source"]')
  await check('source')
  console.log({ rendered, buttons, fields, actions: seen.size })
  assert.deepEqual(issues, [])
  console.log('PASS names, action registration and page width')
} finally {
  await browser.close()
}
