import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { isolatedConsole } from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('再次发起保留来源，更换需求时解除关联，人工合看隔离验收与损坏状态', async t => {
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
  const host = await isolatedConsole(t, { web: !process.env.BH_TEST_DIST })
  if (process.env.BH_TEST_DIST) cpSync(process.env.BH_TEST_DIST, join(host.root, 'bh-web', 'dist'), { recursive: true })
  const template = (await host.api('/catalog')).templates.find(v => v.id === '05-verify-input')
  async function finish(id) {
    const { run } = await host.api('/runs/' + id + '/tick', {})
    assert.equal(run.status, 'done')
    return run
  }
  async function create(requestId, requestKey = requestId) {
    const inputs = { requestId, requirement: '核对门店应付金额' }
    const plan = { inputs, source: template.source, templateId: template.id, digest: template.digest }
    const { token } = await host.api('/preview', plan)
    const { run } = await host.api('/runs', { ...plan, token, requestKey })
    return finish(run.id)
  }
  const initial = await create('R02')
  const peer = await create('R02', 'peer')
  const unrelated = await create('R03')
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, serviceWorkers: 'block', reducedMotion: 'reduce' })
  await page.route('**/*', route => new URL(route.request().url()).origin === host.url ? route.continue() : route.abort())
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const initialUrl = host.url + '/flows/instances/' + initial.id
  await page.goto(initialUrl)
  await page.setViewportSize({ width: 390, height: 820 })
  const mobileMore = button('更多')
  await mobileMore.click()
  const mobileVersions = button('需求与锁定版本')
  await mobileVersions.waitFor()
  assert.equal(await button('需求与版本').count(),0, '旧顶栏跳转不再展示')
  const mobileBox = await mobileVersions.boundingBox()
  assert.ok(mobileBox && mobileBox.x >= 0 && mobileBox.x + mobileBox.width <= 390 && mobileBox.height >= 32,
    '窄屏菜单版本入口可见且不被屏幕裁切')
  await mobileVersions.focus()
  await page.keyboard.press('Escape')
  await mobileVersions.waitFor({ state:'hidden' })
  assert.equal(await mobileMore.evaluate(element => element === document.activeElement), true,
    '键盘关闭窄屏菜单后，焦点回到更多按钮')
  await page.setViewportSize({ width: 1440, height: 940 })
  await button('更多').click()
  await button('基于原需求新发起').click()
  const id = page.getByRole('textbox', { name: '关联需求编号', exact: true })
  assert.equal(await id.inputValue(), 'R02')
  async function preview(value) {
    await id.fill(value)
    const request = page.waitForRequest(r => r.url().endsWith('/workflows/preview'))
    await button('预览计划').click()
    await button('确认发起').waitFor()
    return (await request).postDataJSON().inputs
  }
  const separate = await preview('R02-ALT')
  assert.equal(separate.requestId, 'R02-ALT')
  assert.equal(separate.parentRunId, undefined)
  await page.getByText(/不再关联原实例/).waitFor()
  await button('返回修改').click()
  assert.equal((await preview('')).parentRunId, initial.id)
  await button('确认发起').click()
  await page.waitForURL(url => url.pathname.includes('/instances/wf-') && url.pathname !== new URL(initialUrl).pathname)
  const child = await finish(new URL(page.url()).pathname.split('/').at(-1))
  assert.equal(child.inputs.requestId, 'R02')
  assert.equal(child.inputs.parentRunId, initial.id)
  await button('更多').click()
  await button('需求与锁定版本').click()
  await page.getByRole('link', { name: /查看原实例/ }).click()
  await page.waitForURL(initialUrl)
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })

  const related = [initial, peer, child]
  const manifests = () => related.map(run => readFileSync(join(host.dir, 'bh-output', 'R02', 'runs', run.id, 'manifest.json'), 'utf8'))
  const before = manifests()
  const writes = []
  page.on('request', r => {
    if (r.method() === 'POST' && r.url().includes('/workflows/')) writes.push(r.url())
  })
  await page.goto(host.url + '/flows/instances?tab=outputs')
  const row = run => page.locator('[data-output][data-source-run="' + run.id + '"]')
  const pane = run => page.locator('[data-comparing="' + run.id + '"]')
  await button('选择合看').click()
  await row(initial).click()
  assert.ok(await row(unrelated).isDisabled())
  await row(peer).click()
  await row(child).click()
  await button('合看 3 份').click()
  await pane(peer).getByText(/核对门店应付金额/).waitFor()
  await page.getByRole('button', { name: /第 3 份/ }).click()
  await pane(peer).waitFor({ state: 'detached' })
  for (const run of [initial, child]) {
    await pane(run).getByText('有效', { exact: true }).waitFor()
    await pane(run).getByText(/核对门店应付金额/).waitFor()
  }

  // Alter only one disposable archive after it was opened. A failed body check
  // must immediately remove the old content while the other instance stays valid.
  const digest = initial.nodes.inputs.receipt.artifacts[0].digest
  const file = join(host.dir, 'bh-output', initial.inputs.requestId, 'runs', initial.id, 'artifacts', digest + '.md')
  const old = readFileSync(file)
  try {
    writeFileSync(file, '外部修改')
    await button('重新核对正文', pane(initial)).click()
    await pane(initial).getByText(/产物摘要发生变化/).waitFor()
    await pane(initial).getByText('待核实', { exact: true }).waitFor()
    assert.equal(await pane(initial).getByText(/核对门店应付金额/).count(), 0)
    assert.ok(await pane(child).getByText('有效', { exact: true }).isVisible())
  } finally {
    writeFileSync(file, old)
  }
  await button('重新核对正文', pane(initial)).click()
  await pane(initial).getByText(/核对门店应付金额/).waitFor()
  await page.setViewportSize({ width: 390, height: 820 })
  const tabs = page.getByRole('group', { name: '切换合看文件' })
  await tabs.waitFor()
  assert.ok(await tabs.evaluate(bar => bar.scrollWidth <= bar.clientWidth + 1), '手机同时看清三份同名产物的来源')
  for (const [index, run] of related.entries()) {
    const tab = page.getByRole('button', { name: new RegExp('第 ' + (index + 1) + ' 份') })
    assert.ok((await tab.innerText()).includes(run.id.slice(-8)))
    await tab.click()
    await pane(run).getByText(/核对门店应付金额/).waitFor()
    assert.equal(await page.locator('[data-comparing]').count(), 1)
  }
  assert.ok(await page.locator('dialog[open]').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1))
  // The reader must verify the original again before saving a cached file.
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto(initialUrl + '?tab=outputs')
  const reader = page.locator('article.file')
  assert.equal(await button('下载', reader).count(),0)
  const reveal = button('打开所在文件夹', reader)
  const endpoint='/runs/'+initial.id+'/open-folder'
  await page.route('**'+endpoint, route=>route.fulfill({json:{ok:true}}))
  const opened=page.waitForRequest(r=>r.url().endsWith(endpoint))
  await reveal.click()
  assert.deepEqual((await opened).postDataJSON(),{digest,selection:['inputs',initial.nodes.inputs.attempt,initial.nodes.inputs.phase||'',digest,0].join(':')})
  let unexpected = false
  page.on('download', () => { unexpected = true })
  await page.route('**/runs/' + initial.id + '/artifacts/' + digest, route => route.fulfill({
    status: 404, json: { message: '正文已移除' },
  }))
  await reveal.click()
  await reader.getByText('正文已移除').waitFor()
  await reader.getByText('待核实', { exact: true }).waitFor()
  assert.equal(await reader.getByText(/核对门店应付金额/).count(), 0)
  assert.equal(await reveal.count(), 0)
  assert.equal(unexpected, false)
  assert.deepEqual(manifests(), before)
  assert.equal(writes.length,1)
  assert.ok(writes[0].endsWith(endpoint))
  assert.deepEqual(errors, [])
})
