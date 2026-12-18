import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { installConsole, startConsole } from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

// Run the real console, scheduler, adapter, receipt validator and archive.
// The only substitution in the disposable checkout is the model provider.
function controlled(root, patchRun) {
  return {
    name: 'controlled',
    available: () => true,
    execute({ node, state, runId, binding, materials, dependencies }) {
      const rejected = node.loop && binding.attempt === 1
      const summary = rejected ? '库存接口遗漏退货流水' : node.name + '核对了两箱共 24 件的调拨记录'
      const content = [
        summary,
        '执行次数 ' + binding.attempt,
        state.note,
        ...materials.map((m) => m.content),
        ...dependencies.map((d) => d.nodeId),
      ]
        .filter(Boolean)
        .join('\n')
      const report = {
        bindingKey: binding.key,
        outcome: rejected ? 'reject' : 'pass',
        completed: true,
        summary,
        documents: [{ name: node.expected, content }],
      }
      patchRun(root, runId, {
        status: 'success',
        finishedAt: new Date().toISOString(),
        workflowReport: report,
        outputText: summary,
      })
    },
  }
}

async function consoleFor(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bh-designer-'))
  let host
  t.after(async () => {
    await host?.stop()
    rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
  })
  const { root, home } = installConsole(dir, { web: !process.env.BH_TEST_DIST })
  if (process.env.BH_TEST_DIST)
    cpSync(process.env.BH_TEST_DIST, join(root, 'bh-web/dist'), { recursive: true })
  const rows = ['stock-api', 'store-web'].map((id) => {
    const path = join(dir, id)
    mkdirSync(path)
    return '| ' + id + ' | ' + path + ' | - |'
  })
  writeFileSync(
    join(home, 'project_map.md'),
    ['| 系统 | 路径 | 探索指南 |', '|---|---|---|', ...rows, ''].join('\n'),
  )
  writeFileSync(
    join(root, 'tools/bh-console-api/workflows/provider.mjs'),
    "import {patchRun} from '../../../.opencode/lib/bh-batch-runs-lib.js'\nexport const createProvider=root=>(" +
      controlled.toString() +
      ')(root,patchRun)\n',
  )
  host = await startConsole({ root, home })
  return { ...host, dir }
}

const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const shots = process.env.BH_TEST_SHOTS
const checklist = ['已复核退货流水', '已核对箱件换算']
const redo = '只调整库存接口，随后重新联调'
const reuse = '门店界面字段未变，核对原报告后沿用'
const approved = '两箱调拨和退货流水复验通过，同意交付'

async function exercise(page, host, width) {
  const name = '门店调拨与退货 · ' + width
  const errors = [],
    log = []
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const label = (name, scope = page) => scope.getByLabel(name, { exact: true })
  const dialog = page.locator('dialog.wf-dialog').last()
  const inspector = page.locator('[data-node-inspector]')
  const nodeSettings = page.locator('.node-settings')
  const settingsBlock = (name) => nodeSettings.getByRole('region', { name, exact: true })
  const section = (text) => nodeSettings.locator('summary').filter({ hasText: text }).click()
  const shot = async (key) => {
    if (shots)
      await page.screenshot({
        path: join(shots, 'lifecycle-' + key + '-' + width + '.png'),
        animations: 'disabled',
      })
    if (key !== 'error')
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        '横向溢出 ' + key,
      )
  }
  async function add(name, instruction, action = '后面加一步', systemId) {
    await button(action).click()
    await dialog.getByRole('button', { name: instruction ? /模型任务/ : /人工确认/ }).click()
    await label('节点名称', settingsBlock('执行方式')).fill(name)
    if (!instruction) {
      assert.equal(await settingsBlock('输入与资料').count(), 0)
      assert.equal(await settingsBlock('产出与交接').count(), 0)
      return
    }
    await label('节点指令', settingsBlock('执行方式')).fill(instruction)
    await label('预期产物', settingsBlock('产出与交接')).fill(name + '.md')
    assert.equal(await settingsBlock('验收与确认').getByLabel('验收条件').count(), 1)
    if (systemId) {
      await section('启动条件')
      await label('业务系统',settingsBlock('运行条件')).selectOption(systemId)
    }
  }
  async function attach(scope, name, content) {
    const choose = page.waitForEvent('filechooser')
    await button('添加文件', scope).click()
    await (await choose).setFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(content) })
    await button('导入选中资料', dialog).click()
    await button(name, scope).waitFor()
  }
  async function command(title, configure) {
    await button(title, inspector).click()
    if (configure) await configure(dialog)
    await button(title, dialog).click()
    await page.locator('dialog.wf-dialog').waitFor({ state: 'detached' })
  }
  let path, last
  async function waitRun(accept) {
    const end = Date.now() + 25000
    do {
      last = (await host.api(path)).run
      if (accept(last)) return last
      if (last.status === 'failed' || Date.now() > end) throw Error('流程未进入预期状态')
      await delay(280)
    } while (true)
  }
  async function openNode(id) {
    await button('刷新流程').click()
    await page.locator('[data-node-card="' + id + '"]').click()
    await inspector.waitFor()
  }
  async function closeNode() {
    await button('收起节点详情').click()
    await inspector.waitFor({ state: 'detached' })
  }
  page.setDefaultTimeout(9000)
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === host.url ? route.continue() : route.abort(),
  )
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (res) => {
    const pathname = new URL(res.url()).pathname
    if (!pathname.startsWith('/api/v1/workflows/')) return
    if (!res.ok()) errors.push([res.status(), pathname])
    if (res.request().method() === 'POST')
      log.push([pathname, res.request().postDataJSON()?.type, res.status()])
  })
  try {
    await page.goto(host.url + '/flows/templates')
    await button('新建个人模板').click()
    await label('模板名称').fill(name)
    await add('库存接口', '校验出库与退货流水', '添加步骤', 'stock-api')
    await section('预设资料')
    await attach(settingsBlock('输入与资料'), '单位换算.md', '合同规定每箱十二件')
    await settingsBlock('输入与资料').getByText('1 份资料', {exact:true}).waitFor()
    await add('门店界面', '保留门店仓库选择器', '增加并行分支', 'store-web')
    await add('跨系统联调', '核对库存调整后的门店流水')
    await add('业务复验', '校验整箱调拨与退货记录')
    await section('验收循环')
    await page.getByLabel(/验收不通过时返回/).check()
    await label('返回步骤').selectOption({ index: 0 })
    await label('重跑方式').selectOption('manual')
    await label('最多验收轮数').fill('1')
    await nodeSettings.getByText(/并行.*库存接口.*门店界面/).waitFor()
    await shot('loop')
    await add('交付确认')
    await label('确认事项').fill('确认调拨与退货的验收结论')
    await label('核对清单',settingsBlock('验收与确认')).fill(checklist.join('\n'))
    await label('允许 AI 代批').check()
    await button('关闭节点设置').click()
    await button('校验').click()
    await page.getByText('模板校验通过', { exact: true }).waitFor()
    await button('返回草稿').click()
    await button('保存').click()
    await page.getByText(name, { exact: true }).first().waitFor()
    await page.reload()
    const template = (await host.api('/catalog')).templates.find((t) => t.name === name)
    assert.equal(template.source, 'personal')
    assert.deepEqual(
      template.steps.map((s) => s.nodes.length),
      [2, 1, 1, 1],
    )
    const [stock, web, joint, qa, sign] = template.steps.flatMap((s) => s.nodes)
    assert.deepEqual(qa.loop, { target: stock.id, mode: 'manual', limit: 1 })
    assert.equal(stock.materials[0].name, '单位换算.md')
    assert.equal(sign.aiApproval, true)
    await button('用此模板', page.locator('[data-template="' + template.id + '"]')).click()
    const inputs = page.locator('[data-stage=inputs]')
    await label('需求').fill('核查门店整箱调拨及退货')
    await inputs.getByText('补充执行约束（可选）',{exact:true}).click()
    await label('本次额外约束').fill('保留原流水并核对件数')
    await attach(inputs, '调拨需求.md', '调拨两箱，共二十四件。')
    const manual = inputs.getByRole('checkbox', { name: /交付确认.*改为我来确认/ })
    assert.equal(await manual.isChecked(), false)
    await manual.check()
    await button('预览计划').click()
    const preview = page.locator('[data-stage=preview]')
    await preview.getByText(/交付确认 · 我来确认/).waitFor()
    await preview.getByText(/返回并行组.*库存接口.*门店界面.*最多 1 轮/).waitFor()
    await shot('preview')
    await button('确认发起').click()
    await page.waitForURL('**/flows/instances/wf-*')
    path = '/runs/' + new URL(page.url()).pathname.split('/').at(-1)
    const limit = await waitRun((r) => r.nodes[qa.id].review === 'limit')
    assert.equal(limit.template.digest, template.digest)
    assert.deepEqual(limit.inputs.manualApprovals, [sign.id])
    assert.deepEqual(limit.inputs.systemIds, ['stock-api', 'store-web'])
    assert.equal(limit.nodes[qa.id].round, 1)
    assert.equal(limit.nodes[qa.id].limit, 1)
    assert.equal(limit.nodes[sign.id].approval, undefined)
    await openNode(qa.id)
    await button('追加一轮', inspector).waitFor()
    await shot('limit')
    await command('追加一轮')
    await command('选择返工范围', async (box) => {
      await box.getByRole('checkbox', { name: '门店界面' }).uncheck()
      await label('返工意见', box).fill(redo)
      await shot('selection')
    })
    await closeNode()
    const pending = await waitRun(
      (r) => r.nodes[stock.id].status === 'done' && r.nodes[web.id].status === 'unverified',
    )
    assert.equal(pending.nodes[stock.id].attempt, 2)
    assert.equal(pending.nodes[web.id].attempt, 1)
    assert.equal(pending.nodes[joint.id].attempt, 1)
    await openNode(web.id)
    await command('确认沿用', async (box) => {
      await label('沿用依据', box).fill(reuse)
      await box.getByRole('checkbox', { name: /已核对输入/ }).check()
    })
    await closeNode()
    const ready = await waitRun((r) => r.nodes[sign.id].review === 'human')
    assert.equal(ready.nodes[sign.id].decision, undefined)
    assert.equal(ready.nodes[qa.id].round, 2)
    assert.equal(ready.nodes[qa.id].limit, 2)
    assert.equal(ready.nodes[qa.id].history[0].receipt.outcome, 'reject')
    await openNode(sign.id)
    await command('确认通过', async (box) => {
      assert.ok(await button('确认通过', box).isDisabled())
      for (const item of checklist) await box.getByRole('checkbox', { name: item }).check()
      await label('确认意见', box).fill(approved)
      await attach(box, '会议纪要.md', approved)
      await shot('review')
    })
    // Final approval closes the completed inspector to reveal the next action.
    await inspector.waitFor({ state: 'detached' })
    const done = await waitRun((r) => r.status === 'done' && r.delivery?.status === 'published')
    await button('查看流程报告').click()
    await dialog.locator('.run-report').waitFor()
    await shot('report')
    const folder = join(host.dir, 'bh-output', done.inputs.requestId, 'runs', done.id)
    const manifest = read(join(folder, 'manifest.json'))
    const snapshot = read(join(folder, 'snapshot.json'))
    assert.deepEqual(snapshot.template.steps, template.steps)
    assert.equal(snapshot.inputs.materials[0].name, '调拨需求.md')
    assert.equal(snapshot.events.filter((e) => e.type === 'extend').length, 1)
    const loop = snapshot.events.find((e) => e.type === 'loop')
    assert.deepEqual(loop.selected, [stock.id, joint.id, qa.id])
    assert.match(loop.note, /只调整库存接口/)
    const [a, b, c, d, e] = manifest.nodes
    assert.deepEqual(
      [a, b, c, d].map((n) => n.attempt),
      [2, 1, 2, 2],
    )
    assert.equal(b.reuse.note, reuse)
    assert.equal(e.approval.via, 'human')
    assert.equal(e.approval.minutes.name, '会议纪要.md')
    assert.deepEqual(e.approval.checked, checklist)
    const delivered = readFileSync(join(folder, 'artifacts', a.artifacts[0].digest + '.md'), 'utf8')
    for (const expected of [
      redo,
      '库存接口遗漏退货流水',
      '合同规定每箱十二件',
      '调拨两箱，共二十四件。',
    ])
      assert.ok(delivered.includes(expected), expected)
    assert.deepEqual(errors, [])
    if (shots)
      writeFileSync(
        join(shots, 'lifecycle-' + width + '.json'),
        JSON.stringify({ width, log, errors, manifest, snapshot }, null, 2),
      )
  } catch (e) {
    await shot('error')
    console.error(
      width,
      errors,
      log.slice(-5),
      await page
        .locator('body')
        .innerText()
        .then((s) => s.slice(-840)),
      last && Object.values(last.nodes).map((s) => [s.status, s.reason, s.review]),
      host.log().slice(-320),
    )
    throw e
  }
}

for (const width of [1440, 390])
  test('个人模板从编辑到交付 · 并行返工、追加一轮、人工确认及归档 ' + width, async (t) => {
    const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
    const host = await consoleFor(t)
    const browser = await chromium.launch({ channel: 'chrome' })
    t.after(() => browser.close())
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 940 },
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    await exercise(page, host, width)
  })
