// Run with node continuity.test.mjs <path-to-playwright> [--offline].
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const { chromium } = createRequire(import.meta.url)(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const demo = new URL(
  process.argv.includes('--offline') ? '../studio-v4-offline.html' : '../studio-v4.html',
  import.meta.url,
)
const browser = await chromium.launch({ channel: 'chrome' })
async function test(name, scenario) {
  const p = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1366, height: 840 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(4500)
  await p.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue()
    errors.push('Unexpected external request')
    return route.abort()
  })
  const act = async (...keys) => {
    for (const k of keys) await p.locator('[data-act="' + k + '"]:visible').first().click()
  }
  const run = () => p.evaluate(() => Flow.selected())
  try {
    await p.goto(demo.href)
    await scenario({ p, act, run })
    assert.deepEqual(errors, [])
    console.log('PASS', name)
  } finally {
    await p.close()
  }
}
try {
  await test('adjust matched template, keep entered goal and original run', async ({ p, act, run }) => {
    const initial = await run()
    const goal = '修复选择器\n兼容原筛选条件'
    await act('assistant')
    await p.fill('#intent', '/bh-flow 循环验收 ' + goal)
    await p.click('[data-prompt^="/bh-flow 并行开发"]')
    assert.equal(await p.inputValue('#intent'), '/bh-flow 并行开发 ' + goal)
    await p.click('[data-prompt^="/bh-flow 循环验收"]')
    assert.match(await p.innerText('#match'), /循环验收.*3 个节点/)
    await p.click('#intent-adjust')
    assert.equal(await p.innerText('.fe-panel header b'), '循环验收')
    await p.click('[data-fe="cancel"]')
    await act('assistant')
    assert.equal(await p.inputValue('#intent'), '/bh-flow 循环验收 ' + goal)
    await p.click('#intent-adjust')
    await p.fill('#fe-text', '验收循环上限改为5轮')
    await p.click('[data-fe="preview"]')
    await p.click('[data-fe="apply"]')
    assert.equal(await p.inputValue('#goal'), goal)
    assert.equal(await p.locator('.preview-step [data-act^="planEdit:"]').count(), 3)
    assert.deepEqual(await run(), initial)
    await act('start')
    await p.locator('#modal[open]').waitFor({ state: 'hidden' })
    const changed = await run()
    assert.equal(changed.context, goal)
    assert.equal(changed.template.builtin, false)
    assert.equal(changed.template.steps[0].limit, 5)
    assert.deepEqual(await p.evaluate(() => Flow.db.runs.find((r) => r.id === '1048')), initial)
    assert.equal(await p.evaluate(() => Flow.templates().find((t) => t.id === 'loop').steps[0].limit), 3)
    await act('assistant')
    await p.fill('#intent', '/bh-flow ' + changed.template.id + ' 复验')
    await p.click('#intent-adjust')
    await p.fill('#fe-text', '验收循环上限改为4轮')
    await p.click('[data-fe="preview"]')
    await p.click('[data-fe="apply"]')
    await act('start')
    await p.locator('#modal[open]').waitFor({ state: 'hidden' })
    const personal = await run()
    assert.notEqual(personal.template.id, changed.template.id)
    assert.equal(personal.template.steps[0].limit, 4)
    assert.equal(await p.evaluate((id) => Flow.db.mine.find((t) => t.id === id).steps[0].limit, changed.template.id), 5)
  })

  await test('imports stay references until the user explicitly upgrades a file', async ({ p, act, run }) => {
    const upload = (selector, name, text) =>
      p.setInputFiles(selector, { name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
    await act('newRun', 'planMaterials')
    await upload('[data-mi-files]', '执行要求.md', '仅供参考的现状记录')
    await p.locator('.mi-row').waitFor()
    const first = await p.locator('[data-mi-select]').first().getAttribute('data-mi-select')
    await p.click('[data-mi-apply]')
    assert.match(await p.innerText('.form-error'), /主需求/)
    await p.click('[data-mi-sample]')
    await p.waitForFunction(() => document.querySelectorAll('.mi-row').length === 4)
    assert.equal(await p.inputValue('[data-mi-role="' + first + '"]'), 'reference')
    await act('backPlan')
    await p.fill('#goal', '保留查询权限')
    await act('planMaterials')
    await p.check('[data-mi-select="' + first + '"]')
    await p.click('[data-mi-apply]')
    await act('planEdit:api')
    await p.click('.mi-node summary')
    await upload('[data-material="files"]', '节点参考.md', '背景资料')
    await p.waitForFunction(() => document.querySelector('[data-material="resources"]').selectedOptions.length === 1)
    assert.equal(await p.inputValue('[data-material="preset"]'), '')
    await p.click('#planApply')
    await act('start')
    await p.locator('#modal[open]').waitFor({ state: 'hidden' })
    const current = await run()
    assert.equal(current.context, '保留查询权限')
    assert.deepEqual(current.inputRefs.map((x) => x.role), ['reference'])
    const api = current.template.steps.flatMap((s) => s.nodes).find((n) => n.id === 'api')
    assert.equal(api.ref, 'api')
    assert.equal(api.materials[0].role, 'reference')
    assert.ok(!api.instructionRef)
    await act('node:api', 'adjust')
    await p.selectOption('[data-material="preset"]', api.materials[0].id)
    await p.click('#apply')
    await p.locator('#modal[open]').waitFor({ state: 'hidden' })
    const updated = (await run()).template.steps.flatMap((s) => s.nodes).find((n) => n.id === 'api')
    assert.equal(updated.ref, '')
    assert.equal(updated.instructionRef.role, 'instruction')
  })

  await test('an explicit primary document can replace a typed goal, blank documents cannot', async ({ p, act, run }) => {
    await act('newRun', 'planMaterials')
    await p.setInputFiles('[data-mi-files]', [
      { name: '空白.md', mimeType: 'text/markdown', buffer: Buffer.from('   \n') },
      { name: '主需求.md', mimeType: 'text/markdown', buffer: Buffer.from('# 批量导出') },
    ])
    await p.waitForFunction(() => document.querySelectorAll('.mi-row').length === 2)
    const blank = p.getByLabel('空白.md用途')
    const valid = p.getByLabel('主需求.md用途')
    assert.ok(await blank.locator('option[value="requirement"]').isDisabled())
    assert.equal(await valid.inputValue(), 'reference')
    await valid.selectOption('requirement')
    await p.click('[data-mi-apply]')
    await act('start')
    await p.locator('#modal[open]').waitFor({ state: 'hidden' })
    const r = await run()
    assert.match(r.context, /主需求\.md/)
    assert.deepEqual(r.inputRefs.map((x) => x.role).sort(), ['reference', 'requirement'])
  })

  await test('paused change review is actionable in assistant, personal assistant and run list', async ({ p, act }) => {
    await act('options', 'deviation')
    await p.click('[data-cr="sample"]')
    await p.click('[data-cr="submit"]')
    await act('close', 'assistant')
    assert.match(await p.innerText('#modal'), /等待审查/)
    await p.click('#modal [data-act="deviation"]')
    assert.ok(await p.locator('[data-cr="review"]').isVisible())
    await act('close', 'personal')
    assert.match(await p.innerText('#modal'), /待审查偏差/)
    await act('close', 'page:runs', 'filter:todo')
    assert.ok(await p.locator('#matches [data-act^="run:1048"]').isVisible())
  })

  await test('question links to its own node and expires when answered', async ({ p, act }) => {
    const inspect = await p.evaluate(() => {
      const r = Flow.selected()
      const q = { id: 'Q7', status: 'open', text: '是否包含历史数据？' }
      Flow.all(r).find((n) => n.id === 'tests').questions = [q]
      const open = Flow.needsAttention(r)
      q.status = 'answered'
      const closed = Flow.needsAttention(r)
      q.status = 'open'
      return { open, closed }
    })
    assert.deepEqual(inspect, { open: true, closed: false })
    await act('assistant')
    assert.match(await p.innerText('#modal'), /是否包含历史数据/)
    await p.click('#modal [data-act="run:1048:tests"]')
    assert.match(await p.innerText('.inspector'), /用例设计/)
  })

  await test('offline BH workspace keeps local runs and templates visibly separate', async ({ p, act }) => {
    await act('page:live')
    assert.equal(await p.getAttribute('body', 'data-source'), 'bh')
    assert.equal(await p.locator('.lb-row').count(), 0)
    assert.match(await p.innerText('#main'), /离线/)
    await act('assistant')
    assert.match(await p.innerText('#modal-title'), /本地演练/)
    assert.match(await p.innerText('#match'), /内置示例/)
    await act('close', 'personal')
    assert.match(await p.innerText('#modal'), /演练待办/)
    await act('close', 'newRun', 'planMaterials')
    assert.match(await p.innerText('#modal-title'), /本地演练/)
    await act('close', 'page:templates')
    assert.equal(await p.getAttribute('body', 'data-source'), 'demo')
    assert.match(await p.innerText('.lib header'), /个人副本/)
    await p.locator('[data-library="preview"]').first().click()
    assert.match(await p.innerText('#modal-title'), /内置示例/)
  })
} finally {
  await browser.close()
}
