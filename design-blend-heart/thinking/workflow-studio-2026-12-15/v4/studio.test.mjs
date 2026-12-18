// Run with Node and an existing Playwright installation. Only local file URLs are allowed.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const url = new URL(
  process.argv.includes('--offline') ? '../studio-v4-offline.html' : '../studio-v4.html',
  import.meta.url,
)
const browser = await chromium.launch({ channel: 'chrome' })

async function scenario(test) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 920 }, serviceWorkers: 'block' })
  const errors = []
  p.setDefaultTimeout(4200)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue()
    errors.push('Unexpected external request')
    return route.abort()
  })
  const attr =
    (name) =>
    async (...values) => {
      for (const value of values)
        await p
          .locator('[data-' + name + '="' + value + '"]:visible')
          .first()
          .click()
    }
  const act = attr('act')
  const state = () => p.evaluate(() => Flow.selected())
  const node = async (id) => (await state()).template.steps.flatMap((s) => s.nodes).find((n) => n.id === id)
  const example = (key) => act('guide', 'example:' + key)
  const confirm = async (key) => {
    await act('confirm:' + key)
    await p.fill('#reason', '已复核当前版本及影响范围')
    await act('commit:' + key)
  }
  try {
    await p.goto(url.href)
    await test({ p, attr, act, node, state, example, confirm })
    assert.deepEqual(errors, [])
    console.log('PASS', test.name)
  } catch (e) {
    console.error('FAIL', test.name, errors, await p.locator('.form-error, #toast').allTextContents())
    throw e
  } finally {
    await p.close()
  }
}

async function panelInteraction({ p, act }) {
  async function overview() {
    assert.equal(await p.locator('.inspector, .node-hit[aria-pressed=true]').count(), 0)
    assert.ok(
      await p.evaluate(() => {
        const stage = document.querySelector('.run-stage')
        return stage.querySelector('.board').offsetWidth >= stage.clientWidth - 2
      }),
    )
  }
  await overview()
  const scale = await p.locator('.scale').innerText()
  await act('node:api')
  assert.ok(await p.locator('.inspector').isVisible())
  await act('node:ui')
  assert.equal(await p.locator('.picked .node-hit').getAttribute('data-act'), 'node:ui')
  await act('node:ui')
  await overview()
  await act('node:api', 'zoom:in', 'dismissNode')
  await overview()
  assert.equal(await p.locator('.scale').innerText(), scale)
  await act('expand', 'node:api', 'adjust')
  await p.keyboard.press('Escape')
  await p.locator('dialog[open]').waitFor({ state: 'hidden' })
  assert.ok(await p.locator('.inspector').isVisible())
  await p.keyboard.press('Escape')
  assert.ok(await p.locator('.run-stage.max.overview').isVisible())
  assert.equal(await p.evaluate(() => document.activeElement.dataset.act), 'node:api')
  await p.keyboard.press('Escape')
  await overview()
  await act('view:out', 'node:api')
  assert.ok(await p.locator('.inspector').isVisible())
  await act('view:log', 'view:graph')
  await overview()
}

async function parallelRework({ p, act, node, state, confirm }) {
  await act('view:list', 'node:api', 'fault', 'missing')
  const failed = await node('api')
  assert.equal(failed.status, 'failed')
  await act('node:ui', 'op:finish', 'node:tests', 'op:finish')
  assert.equal((await node('join')).status, 'pending')
  const ui = await node('ui')
  assert.ok(ui.evidence)
  await act('locate', 'op:retry')
  assert.notEqual((await node('api')).session, failed.session)
  await act('op:finish', 'op:finish')
  assert.equal((await node('qa')).status, 'running')
  await act('node:api', 'adjust')
  await p.fill('#modal [data-d-field="prompt"]', '保留旧接口，批量调整按行返回错误。')
  await p.click('#apply')
  assert.equal((await state()).template.builtin, false)
  assert.equal((await node('api')).attempt, 3)
  assert.equal((await node('api')).ref, '')
  assert.equal((await node('qa')).status, 'pending')
  assert.equal((await node('join')).evidence, false)
  assert.deepEqual(await node('ui'), ui)
  await act('op:finish', 'op:finish', 'node:api')
  await confirm('rewind')
  assert.equal((await node('api')).status, 'running')
  assert.equal((await node('join')).status, 'pending')
  assert.deepEqual(await node('ui'), ui)
  await p.reload()
  assert.equal((await node('api')).attempt, 4)
}

async function boundedLoop({ p, act, example, state, confirm, node }) {
  await example('loop')
  await act('node:qa', 'red', 'op:finish', 'op:finish', 'op:finish', 'view:out')
  assert.equal((await state()).status, 'done')
  assert.deepEqual(
    (await state()).template.steps[0].reports.map((x) => x.pass),
    [false, true],
  )
  await example('loop')
  await act('node:qa', 'red', 'op:finish', 'red', 'op:finish', 'red')
  assert.equal((await state()).status, 'review')
  assert.equal((await node('ship')).status, 'pending')
  await act('confirm:extend', 'commit:extend')
  assert.ok(await p.locator('#reason').isVisible())
  await p.fill('#reason', '修复后允许一次复测')
  await act('commit:extend', 'op:finish', 'op:finish', 'op:finish')
  assert.equal((await state()).template.steps[0].reports.length, 4)
  assert.equal((await state()).status, 'done')
  await example('loop')
  await act('node:qa', 'red', 'op:finish', 'red', 'op:finish', 'red')
  await confirm('stop')
  assert.equal((await state()).status, 'stopped')
  assert.ok(!(await node('ship')).evidence)
}

async function approvalWindow({ act, example, state, confirm, node }) {
  await example('day')
  assert.equal((await state()).status, 'review')
  await act('locate')
  await confirm('approve')
  assert.equal((await state()).status, 'waiting')
  assert.equal((await node('ui')).session, '')
  await act('op:jump')
  assert.equal((await state()).now, 20 * 60)
  assert.equal((await node('ui')).status, 'running')
  await act('fault', 'op:block', 'op:recover')
  assert.equal((await node('ui')).status, 'running')
  await act('op:pause', 'op:resume')
  assert.equal((await state()).status, 'running')
}

async function planCopy({ act, p, state, node }) {
  await act('newRun', 'sample', 'planEdit:req')
  await p.fill('#modal [data-d-field="prompt"]', '核对我的需求变更')
  await p.click('#planApply')
  await act('start')
  const r = await state()
  assert.equal(r.template.builtin, false)
  assert.equal((await node('req')).prompt, '核对我的需求变更')
  assert.equal((await node('req')).ref, '')
  assert.equal((await node('qa')).ref, 'qa')
  assert.ok(await p.evaluate(() => Flow.db.mine.some((x) => x.id === Flow.selected().template.id)))
  assert.notEqual(
    await p.evaluate(() => Flow.templates().find((x) => x.id === 'day').steps[0].nodes[0].prompt),
    '核对我的需求变更',
  )
}

async function designToRun({ p, act, attr, state }) {
  await act('page:templates')
  await attr('library')('create', 'blank')
  const edit = attr('d')
  await p.fill('.ds-title', '并行开发与回归验收')
  await edit('fork', 'branch', 'agent', 'loop')
  await p.selectOption('[data-d-limit]', '2')
  await edit('run')
  await act('sample', 'start')
  const steps = (await state()).template.steps
  assert.deepEqual(
    steps.map((s) => s.type),
    ['parallel', 'loop'],
  )
  assert.equal(steps[0].nodes.length, 3)
  assert.equal(steps[1].limit, 2)
  assert.equal(await p.locator('.inspector').count(), 0)
  await act('locate', 'op:finish', 'op:finish', 'op:finish', 'red', 'op:finish', 'op:finish')
  assert.equal((await state()).status, 'done')
}

async function mockMessages({ p, act, attr, state }) {
  const before = await state()
  await act('chat:api')
  const chat = attr('chat')
  for (const [outcome, action] of [
    ['failed', 'retry'],
    ['unknown', 'verify'],
  ]) {
    await p.selectOption('.bhx-scenario', outcome)
    await p.fill('.bhx-compose textarea', '仅限演练消息 ' + outcome)
    await chat('send', action)
    await p.locator('.bhx-sent').last().locator('.bhx-receipt.delivered').waitFor()
  }
  assert.equal(await p.locator('.bhx-sent').count(), 2)
  await act('close')
  assert.deepEqual(await state(), before)
}

async function publishUpgrade({ p, act, attr, node, example }) {
  const qa = await node('qa')
  await act('page:lab')
  await attr('ref')('qa')
  const lab = attr('quality')
  await lab('sample')
  await p.selectOption('[data-q-field="fault"]', 'stale')
  await lab('test')
  assert.ok(await p.locator('[data-quality="publish"]').isDisabled())
  await p.selectOption('[data-q-field="fault"]', '')
  await lab('test', 'publish', 'commit')
  assert.deepEqual(await node('qa'), qa)
  await example('loop')
  assert.notEqual((await node('qa')).version, qa.version)
  assert.notEqual((await node('qa')).prompt, qa.prompt)
}

async function preflight({ p, act, state, node }) {
  await act('newRun', 'sample')
  await p.locator('#modal .fold summary').click()
  await p.selectOption('#env', '工作区')
  await act('start')
  assert.equal((await state()).status, 'blocked')
  assert.equal((await node('req')).session, '')
  await act('locate', 'op:recover')
  assert.equal((await node('req')).status, 'running')
  assert.ok((await node('req')).session)
}

async function generatedDraft({ p, act, attr, state }) {
  await act('page:templates')
  await attr('library')('create')
  await p.fill('.lib-create textarea', '先分析需求，评审后夜间并行开发，循环验收最多 2 轮。')
  await attr('library')('generate')
  await attr('d')('run')
  await act('sample', 'start')
  const { steps, builtin } = (await state()).template
  assert.equal(builtin, false)
  assert.ok(steps.some((s) => s.nodes.some((n) => n.kind === 'human')))
  assert.equal(steps.find((s) => s.type === 'loop').limit, 2)
  assert.ok(steps.find((s) => s.type === 'parallel').nodes.every((n) => n.window === '20:00-08:00'))
}

async function mobileLayout({ p, act, attr }) {
  await p.setViewportSize({ width: 390, height: 844 })
  async function fits() {
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await fits()
  await act('node:api')
  assert.ok(await p.locator('.ins-backdrop').isVisible())
  await p.mouse.click(50, 40)
  assert.equal(await p.locator('.inspector').count(), 0)
  await act('view:list', 'node:api', 'adjust')
  await fits()
  await act('close', 'dismissNode', 'menu', 'page:templates')
  await fits()
  await attr('library')('create', 'blank')
  await attr('d')('fork', 'loop')
  await fits()
}

async function skillAndReplay({ p, act, state }) {
  await act('assistant')
  await p.fill('#intent', '/bh-flow 循环验收 保留历史接口')
  await p.click('#intent-run')
  await act('start')
  assert.equal((await state()).template.id, 'loop')
  await act('node:qa', 'fault', 'stale', 'inspect:io', 'proof:qa')
  assert.equal(await p.locator('#modal .tag.red').count(), 1)
  await act('close', 'op:retry', 'red', 'op:finish')
  const before = await state()
  await act('replay')
  await p.click('#trace-next')
  await p.click('#trace-play')
  await p.waitForFunction(() => Number(document.querySelector('#trace-range').value) >= 2)
  await act('close')
  assert.deepEqual(await state(), before)
}

async function mattCheckpoint({ act, p, node, confirm, state }) {
  await act('guide', 'packDemo')
  const initial = await node('api')
  const refs = await p.locator('.pk-refs').innerText()
  await act('packAdvance:api')
  assert.equal((await node('api')).designWaiting, true)
  await p.fill('#reason', '需要逐行说明')
  await act('commit:designBack')
  assert.equal((await node('api')).phaseIndex, 0)
  assert.ok(await p.locator('.inspector').isVisible())
  await act('op:finish')
  await p.fill('#reason', '确认新版方案')
  await act('commit:designPass')
  await act('op:milestone', 'phases:api')
  assert.equal(await p.locator('.pk-refs').innerText(), refs)
  assert.equal((await node('ship')).status, 'pending')
  await act('packAdvance:api')
  const result = await node('api')
  assert.equal(result.designRound, 2)
  assert.equal(result.phaseIndex, 3)
  assert.equal(result.session, initial.session)
  assert.equal(result.binding.branch, initial.binding.branch)
  assert.equal((await state()).attempts.length, 0)
  assert.equal((await node('ship')).status, 'running')
}
async function resolveJoin({ act, p, state, node }) {
  await act('policy', 'conflictDemo')
  await p.selectOption('#resolution', '0')
  assert.ok(await p.locator('#resolveConfirm').isDisabled())
  await p.fill('#caseReason', '按单件计')
  await p.click('#resolveConfirm')
  assert.ok(!(await state()).hold)
  assert.equal((await node('ui')).attempt, 1)
  assert.equal((await node('api')).attempt, 2)
  await act('node:api', 'op:finish')
  assert.equal((await node('join')).status, 'running')
}
async function reviewChain({ act, node, confirm }) {
  await act('policy', 'peerDemo')
  await confirm('peerPass')
  assert.equal((await node('api')).status, 'review')
  await confirm('approve')
  assert.equal((await node('ship')).status, 'running')
}
async function aiDraftAndBranch({ act, p, node, state }) {
  await act('assistant', 'ai-run-edit')
  await p.fill('#fe-text', '后端开发详细设计后加人工确认，回归验收开启独立复核')
  await p.click('[data-fe=preview]')
  assert.equal(await p.locator('.fe-results article').count(), 2)
  await p.click('[data-fe=edit]')
  assert.match(await p.inputValue('#fe-text'), /回归验收开启独立复核/)
  await p.click('[data-fe=preview]')
  await p.click('[data-fe=apply]')
  assert.ok(await p.locator('.ds-shell').isVisible())
  await p.locator('[data-d=cancel]').first().click()
  if (await p.locator('#discard').isVisible()) await p.click('#discard')
  await act('run:1048', 'node:api', 'fault', 'wrongBranch')
  assert.equal((await node('api')).status, 'failed')
  assert.equal((await state()).template.builtin, true)
  await act('op:retry', 'fault', 'wrongInput')
  assert.equal((await node('api')).status, 'failed')
}

async function autoFlow({ p, act, state }) {
  await act('node:api', 'auto')
  assert.equal(await p.locator('.inspector').count(), 0)
  await p.waitForFunction(() => Flow.selected().status === 'done', null, { timeout: 30000 })
  assert.equal(await p.locator('.inspector').count(), 0)
  const run = await state()
  const loop = run.template.steps.find((s) => s.type === 'loop')
  assert.deepEqual(
    loop.reports.map((x) => x.pass),
    [false, true],
  )
  await act('view:out')
  assert.equal(await p.locator('.rd-entry[data-rd-state="confirmed"]').count(), 10)
}

try {
  const cases = [
    panelInteraction,
    parallelRework,
    boundedLoop,
    approvalWindow,
    planCopy,
    designToRun,
    mockMessages,
    publishUpgrade,
    generatedDraft,
    mobileLayout,
    preflight,
    skillAndReplay,
    mattCheckpoint,
    resolveJoin,
    reviewChain,
    aiDraftAndBranch,
    autoFlow,
  ]
  const outcomes = await Promise.allSettled(cases.map(scenario))
  const failed = outcomes.filter((o) => o.status === 'rejected')
  if (failed.length)
    throw new AggregateError(
      failed.map((o) => o.reason),
      'Failed UI scenarios',
    )
} finally {
  await browser.close()
}
