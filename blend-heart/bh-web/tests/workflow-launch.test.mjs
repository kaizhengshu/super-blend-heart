import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { isolatedConsole } from '../../agentic-workflow/tests/helpers/isolated-console.mjs'
import { loopDestination, loopTargets } from '../src/workflows/present.js'
import { layout } from '../src/workflows/run/layout.js'

const script = (id, name, extra) => ({
  id, name, kind: 'script', scriptId: 'input-index', prompt: '核对账单', ...extra,
})
const branches = [
  script('inventory', '库存服务', { systemId: 'stock-api' }),
  script('gateway', '运营台网关', { systemId: 'store-web' }),
]
const check = script('check', '稽核验收', { loop: { target: 'inventory', limit: 3, mode: 'all' } })
const template = {
  name: '联合盘点',
  steps: [
    { nodes: [{ id: 'gate', name: '会议确认', kind: 'human' }] },
    { nodes: branches },
    { nodes: [script('joint', '跨系统联调')] },
    { nodes: [check] },
  ],
}

test('返工指向并行组标题，显示目标组的所有分支', () => {
  assert.deepEqual(loopTargets(template, check), branches)
  assert.equal(loopDestination(template, check), '并行组「库存服务、运营台网关」')
  for (const width of [290, 690, 1160]) {
    for (const steps of [template.steps, template.steps.slice(1)]) {
      const graph = layout(steps, width)
      const group = graph.bands.find(band => band.mode === 'parallel')
      assert.equal(group.check, check)
      const back = graph.edges.find(edge => edge.repeat && edge.from === check)
      const [x, y] = back.d.split('L').at(-1).split(' ').map(Number)
      assert.ok(x >= group.x + group.w && x < graph.width)
      assert.ok(y > group.y && y < graph.cards.find(card => card.node === branches[1]).y)
    }
  }
})

function register(host, ids) {
  const rows = ids.map(id => {
    const path = join(host.dir, id)
    mkdirSync(path, { recursive: true })
    return '| ' + id + ' | ' + path + ' | - |'
  })
  writeFileSync(join(host.home, 'project_map.md'), ['| 系统 | 路径 | 探索指南 |', '|---|---|---|', ...rows, ''].join('\n'))
}

// Uses a private BH home, disposable system folders and an initial manual gate.
// Optional BH_TEST_DIST and PLAYWRIGHT_PATH work like the notification tests.
test('从模板发起 · 必选系统不可删，允许增加系统，需求编号经预览传入实例', async t => {
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
  const host = await isolatedConsole(t, { web: !process.env.BH_TEST_DIST })
  if (process.env.BH_TEST_DIST) cpSync(process.env.BH_TEST_DIST, join(host.root, 'bh-web', 'dist'), { recursive: true })
  register(host, ['stock-api', 'store-web', 'settlement'])
  const { template: saved } = await host.api('/templates', { template })
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, serviceWorkers: 'block', reducedMotion: 'reduce' })
  page.setDefaultTimeout(9000)
  await page.route('**/*', route => new URL(route.request().url()).origin === host.url ? route.continue() : route.abort())
  const button = name => page.getByRole('button', { name, exact: true })
  async function open() {
    await page.goto(host.url + '/flows/templates', {waitUntil:'domcontentloaded',timeout:25000})
    await page.locator('[data-template="' + saved.id + '"]').getByRole('button', { name: '用此模板' }).click()
    await page.getByRole('textbox', { name: '需求', exact: true }).fill('月末盘点，按箱和件批量调整')
  }
  await open()
  const preview = button('预览计划')
  const id = page.getByRole('textbox', { name: '关联需求编号', exact: true })
  assert.equal(await id.isVisible(), false)
  assert.ok(await preview.isEnabled(), '不填编号仍能发起')
  await page.getByText('关联需求编号（可选）', { exact: true }).click()
  await id.fill('R01/不可用')
  assert.ok(await preview.isDisabled())
  await id.fill(' R01-905_TEST ')
  const extra=page.getByRole('textbox',{name:'本次额外约束'})
  assert.equal(await extra.isVisible(),false,'普通发起不展示可重复的长文本字段')
  await page.getByText('补充执行约束（可选）',{exact:true}).click()
  await extra.fill('保留旧接口兼容')
  await page.getByRole('textbox', { name: '需求标题（可选）' }).fill('月末盘点批量调整')
  const systems = page.getByRole('combobox', { name: '涉及系统' })
  await page.locator('.el-select__wrapper').filter({ has: systems }).click()
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await page.getByRole('option', { name: 'settlement' }).click()
  await page.keyboard.press('Escape')
  await preview.click()
  const plan = page.locator('[data-stage="preview"]')
  await plan.getByText('保留旧接口兼容',{exact:true}).waitFor()
  await plan.getByText('月末盘点批量调整', { exact: true }).waitFor()
  await plan.getByText('R01-905_TEST', { exact: true }).waitFor()
  await plan.getByText('stock-api、store-web、settlement', { exact: true }).waitFor()
  await plan.getByText(/返回并行组「库存服务、运营台网关」/).waitFor()
  await button('确认发起').click()
  await page.waitForURL('**/flows/instances/wf-*')
  const { run } = await host.api('/runs/' + new URL(page.url()).pathname.split('/').at(-1))
  await page.getByRole('heading', { level: 1, name: '月末盘点批量调整' }).waitFor()
  assert.equal(run.title, '月末盘点批量调整')
  assert.equal(run.inputs.instructions,'保留旧接口兼容')
  assert.equal(run.inputs.requestId, 'R01-905_TEST')
  assert.deepEqual(run.inputs.systemIds, ['stock-api', 'store-web', 'settlement'])
  await page.getByText(/回到整组 · 最多 3 轮/).waitFor()
  await page.locator('[data-node-card="check"]').hover()
  assert.deepEqual(await page.locator('[data-return-target=true]').evaluateAll(els => els.map(el => el.dataset.nodeCard)), ['inventory', 'gateway'])
  const canvas = page.locator('.stage').locator(':scope > :first-child')
  const beforeDrawer = (await canvas.boundingBox()).width
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.locator('[data-node-card="gate"]').click()
  const drawer = page.locator('[data-node-inspector]')
  await drawer.waitFor()
  assert.equal((await canvas.boundingBox()).width, beforeDrawer, '打开侧栏不重新压缩画布')
  const drawerMark=await drawer.evaluate(el=>{el.dataset.keepDrawer='yes';return el.dataset.keepDrawer})
  await page.locator('[data-node-card="inventory"]').click()
  await drawer.getByRole('heading',{name:'库存服务'}).waitFor()
  assert.equal(await drawer.getAttribute('data-keep-drawer'),drawerMark,'换节点不卸载侧栏')
  await page.keyboard.press('Escape')
  await drawer.waitFor({state:'detached'})
  assert.equal((await canvas.boundingBox()).width,beforeDrawer)
  await page.setViewportSize({width:390,height:844})
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.locator('[data-node-card="gate"]').click()
  await drawer.waitFor()
  assert.ok(await drawer.evaluate(el=>el.matches(':modal')))
  assert.equal(await drawer.evaluate(el=>getComputedStyle(el).animationName),'none')
  await drawer.getByRole('button',{name:'收起节点详情'}).click()
  await drawer.waitFor({state:'detached'})
  await page.goto(host.url + '/flows/instances')
  await page.getByPlaceholder('查找标题、需求、模板或实例编号').fill('盘点批量调整')
  await page.getByText('月末盘点批量调整', { exact: true }).waitFor()
  await page.getByPlaceholder('查找标题、需求、模板或实例编号').fill('无对应标题')
  await page.getByText('月末盘点批量调整', { exact: true }).waitFor({ state: 'hidden' })
  register(host, ['stock-api', 'settlement'])
  const invalidPage=await browser.newPage({viewport:{width:1440,height:940},serviceWorkers:'block',reducedMotion:'reduce'})
  await invalidPage.goto(host.url+'/flows/templates',{waitUntil:'domcontentloaded'})
  await invalidPage.locator('[data-template="'+saved.id+'"]').getByRole('button',{name:'用此模板'}).click()
  await invalidPage.getByRole('textbox',{name:'需求',exact:true}).fill('月末盘点')
  await invalidPage.getByText(/未登记的系统.*store-web/).waitFor()
  assert.ok(await invalidPage.getByRole('button',{name:'预览计划',exact:true}).isDisabled(),'固定系统缺失不可静默移除')
  await invalidPage.close()
})
