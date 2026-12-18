// Requires the V4 static preview on 127.0.0.1:18877. The browser can fetch only its static
// assets. Every data request below is fulfilled by a synthetic response or rejected.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const origin = 'http://127.0.0.1:18877'
const stamp = '2026-12-15T01:23:45.000Z'
const topic = {
  id: '[分组] 核对，1',
  title: '夹具研发题目',
  packLabel: '任务包',
  packId: 'fixture',
  systemIds: ['sample'],
  contractOk: true,
}
const job = {
  id: 'job-1',
  name: '夹具作业',
  kind: 'workflow',
  enabled: true,
  scope: 'user',
  schedule: '0 22 * * *',
}
const run = {
  id: 'history-1',
  jobName: '夹具执行记录',
  jobId: job.id,
  startedAt: stamp,
  status: 'running',
}
const template = {
  id: 'tpl-1',
  source: 'team',
  name: '夹具真实模板',
  version: '2.1',
  nodesCount: 2,
}
const itemPath = '验收记录/结果 #1 & 证据.html'
const listing = ['topic', 'output'].map((root) => ({
  root,
  name: '同名文件.html',
  relativePath: itemPath,
  ext: '.html',
  size: 100,
}))
const body =
  '<h1>仅作文本</h1><img src="not-an-asset" onerror="window.injected=1"><script>window.injected=1</script>'
const valid = (items, total = items.length) => ({
  available: true,
  state: 'ready',
  reason: '',
  items,
  total,
})
const disabled = {
  available: false,
  state: 'disabled',
  reason: '接口未启用（HTTP 404）',
  items: [],
  total: 0,
}
function snapshot(enabled) {
  return {
    checkedAt: stamp,
    connected: true,
    workspace: 'fixture-BH',
    readOnly: true,
    capabilities: {
      console: true,
      managed: true,
      superagent: enabled,
      jobs: true,
      topics: true,
      runs: true,
      missions: enabled,
      templates: enabled,
    },
    sections: {
      missions: enabled ? valid([]) : disabled,
      templates: enabled ? valid([template]) : disabled,
      topics: valid([topic]),
      jobs: valid([job, { id: 'job-2', name: '第二条记录', enabled: false, scope: 'base' }]),
      runs: valid([run, { ...run, id: 'history-2', status: 'success' }], 321),
    },
  }
}
const staleGate = Promise.withResolvers()
const delayedList = Promise.withResolvers()
let delayList = false
const errors = [],
  fileRequests = []
let enabled = false,
  failRefresh = false,
  failDetail = false,
  count = 0
async function intercept(route) {
  const req = route.request()
  const { origin: host, pathname, searchParams: q } = new URL(req.url())
  const deny = () => {
    errors.push(req.method() + ' ' + host + pathname)
    return route.abort()
  }
  if (req.method() !== 'GET' || host !== origin) return deny()
  if (pathname === '/' || /^\/v4\/[\w-]+\.(?:js|css)$/.test(pathname)) return route.continue()
  const reply = (json, status = 200) => route.fulfill({ status, json })
  if (pathname === '/api/bh/snapshot') {
    count++
    if (delayList) await delayedList.promise
    if (failRefresh) return reply({ error: '夹具网络中断' }, 503)
    return reply(snapshot(enabled))
  }
  const kind = q.get('kind'),
    id = q.get('id')
  if (pathname === '/api/bh/detail') {
    if (kind === 'topics' && id === topic.id) return reply({ ...topic, summary: '检查题内产物' })
    if (kind === 'jobs' && id === job.id) {
      if (failDetail) return reply({ error: '暂时不可读' }, 503)
      return reply({ ...job, brief: '夜间执行' })
    }
    if (kind === 'jobs' && id === 'job-2') {
      await staleGate.promise
      return reply({ id, name: '已关闭的慢请求' })
    }
    if (kind === 'templates' && id === template.id)
      return reply({
        ...template,
        nodes: [
          { id: 'plan', name: '设计' },
          {
            id: 'verify',
            name: '验证',
            depends: ['plan'],
            windowLabel: '每天 22:00–08:00',
            acceptance: ['所有检查通过'],
          },
        ],
      })
    if (kind === 'runs' && id === run.id) return reply({ ...run, attempt: 3, hasSession: true })
  }
  if (pathname === '/api/bh/files' && q.get('topic') === topic.id)
    return reply({ items: listing, total: listing.length })
  if (pathname === '/api/bh/file' && q.get('topic') === topic.id) {
    const root = q.get('root')
    if (!listing.some((f) => f.root === root && f.relativePath === q.get('path'))) return deny()
    fileRequests.push(Object.fromEntries(q))
    return reply({
      root,
      relativePath: itemPath,
      content: root + ' · ' + body,
      redacted: root === 'output',
    })
  }
  return deny()
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 820 },
    serviceWorkers: 'block',
  })
  await ctx.route('**/*', intercept)
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
  const p = await ctx.newPage()
  p.setDefaultTimeout(4500)
  const tab = (name) => p.click('.lb-tabs [data-lb-kind="' + name + '"]')
  const item = (id) => p.click('[data-lb-item="' + id + '"]')
  const close = () => p.click('#modal [data-act=close]')
  const nativeLink = () => p.locator('#modal .modal-foot a').getAttribute('href')
  const matches = {}
  async function searchStatus(label) {
    await p.fill('[data-lb-search]', label)
    matches[label] = await p
      .locator('[data-lb-item]')
      .evaluateAll((rows) => rows.map((el) => el.dataset.lbItem))
    await p.fill('[data-lb-search]', '')
  }
  const pageFits = async () => {
    const overflow = await p.evaluate(() => {
      const doc = document.documentElement
      const failed = doc.scrollWidth > innerWidth ? ['document'] : []
      for (const element of document.querySelectorAll(
        '.lb-page, dialog[open], dialog[open] .modal-body, .lb-file-view',
      )) {
        const rect = element.getBoundingClientRect()
        if (
          rect.left < -1 ||
          rect.right > innerWidth + 1 ||
          element.scrollWidth > element.clientWidth + 1
        )
          failed.push(element.className || element.tagName)
      }
      return failed
    })
    assert.deepEqual(
      overflow,
      [],
      'The workbench or dialog exceeds the viewport: ' + overflow.join(', '),
    )
  }
  await p.goto(origin + '/')
  await p.waitForSelector('[data-lb-item]')
  assert.equal(await p.getAttribute('body', 'data-source'), 'bh')
  assert.match(await p.innerText('.source-mode.live'), /BH/)
  assert.equal(await p.innerText('.lb-page h1'), 'BH 工作台')
  assert.match(await p.innerText('.lb-body'), /夹具研发题目/)
  assert.equal(await p.locator('[data-act=inbox],.nt-float').count(), 0)
  assert.equal(await p.locator('.lb-tabs [data-lb-kind=topics].on').count(), 1)
  assert.equal(new URL(p.url()).hash, '#live')
  await searchStatus('契约已登记')
  const initial = await p.evaluate(() => JSON.stringify(Flow.db))
  await tab('missions')
  assert.match(await p.innerText('.lb-body'), /未启用|未提供/)
  assert.match(await p.innerText('.lb-body'), /404/)
  assert.equal(await p.locator('[data-lb-item]').count(), 0)
  assert.doesNotMatch(
    await p.innerText('.lb-body'),
    /商品库存批量调整|订单导出增加门店筛选|客户列表分页回归/,
  )
  await tab('templates')
  assert.match(await p.innerText('.lb-body'), /未启用|未提供/)
  assert.equal(await p.locator('[data-lb-item]').count(), 0)
  await p.click('.lb-tabs [data-lb-readiness]')
  assert.match(await p.innerText('.lb-readiness'), /未提供/)
  console.log('PASS workbench · default BH topics, unavailable orchestration and no synthetic rows')

  await tab('jobs')
  await p.keyboard.press('Control+k')
  assert.equal(await p.locator('[data-lb-search]:focus').count(), 1)
  assert.equal(await p.locator('#finder').count(), 0)
  await p.fill('[data-lb-search]', 'job-1')
  assert.equal(await p.locator('.lb-row').count(), 1)
  await p.fill('[data-lb-search]', '')
  await searchStatus('已停用')
  failDetail = true
  await item(job.id)
  await p.waitForSelector('.lb-detail .lb-error')
  assert.match(await p.innerText('.lb-detail'), /暂时不可读/)
  await close()
  failDetail = false
  const pending = p.waitForRequest((req) => new URL(req.url()).searchParams.get('id') === 'job-2')
  await item('job-2')
  await pending
  await close()
  await item(job.id)
  await p.waitForSelector('.lb-fields')
  assert.equal(await nativeLink(), 'http://127.0.0.1:8787/batch/jobs/job-1/edit')
  const stale = p.waitForResponse((res) => new URL(res.url()).searchParams.get('id') === 'job-2')
  staleGate.resolve()
  await (await stale).finished()
  await p.evaluate(
    () => new Promise((finish) => requestAnimationFrame(() => requestAnimationFrame(finish))),
  )
  assert.match(await p.innerText('.lb-detail'), /夹具作业/)
  assert.doesNotMatch(await p.innerText('.lb-detail'), /已关闭的慢请求/)
  await close()
  await tab('runs')
  await searchStatus('执行成功')
  assert.match(await p.innerText('.lb-list-top'), /321/)
  await item(run.id)
  await p.waitForSelector('.lb-fields')
  assert.match(await p.innerText('.lb-detail'), /夹具执行记录/)
  await close()
  console.log('PASS workbench · filters, failed detail recovery, late responses and history totals')

  failRefresh = true
  await p.click('[data-lb-refresh]')
  await p.waitForSelector('.lb-page > .lb-error:not(:empty)')
  assert.match(await p.innerText('.lb-page'), /夹具网络中断/)
  assert.match(await p.innerText('.lb-body'), /夹具执行记录/)
  enabled = true
  failRefresh = false
  await p.click('[data-lb-refresh]')
  await p.waitForSelector('[data-lb-refresh]:enabled')
  assert.equal(count, 3)
  assert.doesNotMatch(await p.innerText('.lb-page'), /夹具网络中断/)
  await tab('missions')
  assert.equal(await p.locator('.lb-empty, [data-lb-item]').count(), 0)
  assert.doesNotMatch(await p.innerText('.lb-body'), /未提供|未启用/)
  await p.click('.lb-tabs [data-lb-readiness]')
  assert.doesNotMatch(await p.innerText('.lb-readiness'), /当前服务未提供编排接口/)
  await tab('templates')
  await item(template.id)
  await p.waitForSelector('.lb-nodes')
  assert.equal(await nativeLink(), 'http://127.0.0.1:8787/flows/templates')
  assert.match(await p.innerText('.lb-nodes'), /依赖.*plan/)
  assert.match(await p.innerText('.lb-nodes'), /22:00/)
  await close()
  console.log(
    'PASS workbench · snapshot retry, enabled but empty, native template link and node metadata',
  )

  await p.setViewportSize({ width: 390, height: 844 })
  await tab('topics')
  await pageFits()
  await item(topic.id)
  await p.waitForSelector('[data-lb-file]')
  assert.equal(
    await nativeLink(),
    'http://127.0.0.1:8787/pack/topics/' + encodeURIComponent(topic.id),
  )
  assert.equal(await p.locator('[data-lb-file]').count(), 2)
  assert.match(await p.innerText('.lb-files'), /输出目录/)
  assert.match(await p.innerText('.lb-files'), /题目录/)
  await pageFits()
  for (const [i, entry] of listing.entries()) {
    await p.click('[data-lb-file="' + i + '"]')
    await p.waitForSelector('.lb-file-view pre')
    assert.equal(await p.textContent('.lb-file-view pre'), entry.root + ' · ' + body)
    assert.equal(await p.locator('.lb-file-view :is(h1,script,img)').count(), 0)
    assert.equal(await p.evaluate(() => window.injected), undefined)
    assert.equal(await p.locator('.lb-file-view .note').count(), i)
    assert.deepEqual(fileRequests[i], {
      topic: topic.id,
      root: entry.root,
      path: entry.relativePath,
    })
    await pageFits()
    await p.click('#lb-back-files')
    await p.waitForSelector('[data-lb-file]')
  }
  await close()
  await tab('jobs')
  await pageFits()
  assert.equal(await p.evaluate(() => JSON.stringify(Flow.db)), initial)
  assert.equal(fileRequests.length, 2)
  await tab('topics')
  await p.check('[data-choose-topic]')
  delayList = true
  await p.click('[data-lb-refresh]')
  await p.click('[data-merge-files]')
  await p.waitForSelector('[data-collection-file]')
  const refreshed = p.waitForResponse((res) => res.url().includes('/api/bh/snapshot'))
  delayedList.resolve()
  await (await refreshed).finished()
  await p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
      ),
  )
  assert.ok(await p.isVisible('[data-collection-file]'))
  await p.click('[data-files-back]')
  await p.waitForSelector('[data-lb-refresh]:enabled')
  assert.ok(await p.isChecked('[data-choose-topic]'))
  console.log('PASS workbench · late list refresh preserves the reader and topic selection')
  // A clean page has no prior successful snapshot to keep on screen.
  failRefresh = true
  await p.reload()
  await p.waitForSelector('.lb-page > .lb-error:not(:empty)')
  assert.equal(await p.locator('[data-lb-item]').count(), 0)
  await pageFits()
  failRefresh = false
  await p.click('[data-lb-refresh]')
  await p.waitForSelector('[data-lb-item]')
  assert.match(await p.innerText('.lb-body'), /夹具研发题目/)
  await pageFits()
  await p.setViewportSize({ width: 1366, height: 820 })
  await p.click('#rail [data-act="page:templates"]')
  assert.equal(new URL(p.url()).hash, '#templates')
  await p.reload()
  assert.equal(await p.getAttribute('body', 'data-source'), 'demo')
  assert.equal(await p.locator('#rail [data-act="page:templates"].current').count(), 1)
  await p.click('#rail [data-act="page:live"]')
  assert.equal(new URL(p.url()).hash, '#live')
  await p.reload()
  await p.waitForSelector('[data-lb-item]')
  assert.equal(await p.getAttribute('body', 'data-source'), 'bh')
  assert.deepEqual(matches, { 契约已登记: [topic.id], 已停用: ['job-2'], 执行成功: ['history-2'] })
  console.log(
    'PASS workbench · 390px layout, distinct file roots, text-only preview and GET-only isolation',
  )

  // Changing only the fragment must route without a reload or silently discarding edits.
  const fragment = (key) =>
    p.evaluate((name) => {
      location.hash = name
    }, key)
  const firstRead = count
  await p.evaluate(() => {
    window.sameDocument = true
  })
  await fragment('run')
  await p.waitForSelector('.board')
  assert.equal(await p.getAttribute('body', 'data-source'), 'demo')
  await fragment('live')
  await p.waitForSelector('.lb-page [data-lb-refresh]:enabled')
  assert.equal(count, firstRead + 1)
  assert.equal(await p.getAttribute('body', 'data-source'), 'bh')
  assert.equal(await p.locator('.board').count(), 0)
  await fragment('templates')
  await p.click('[data-library="create"]')
  await p.click('[data-library="blank"]')
  await p.fill('.ds-title', '尚未保存的本地修改')
  await fragment('live')
  await p.waitForSelector('#discard')
  await p.click('#modal .modal-foot [data-act="close"]')
  assert.equal(new URL(p.url()).hash, '#edit')
  assert.equal(await p.inputValue('.ds-title'), '尚未保存的本地修改')
  assert.equal(await p.getAttribute('body', 'data-source'), 'demo')
  assert.equal(count, firstRead + 1)
  await fragment('live')
  await p.click('#discard')
  await p.waitForSelector('.lb-page [data-lb-refresh]:enabled')
  assert.equal(new URL(p.url()).hash, '#live')
  assert.equal(await p.getAttribute('body', 'data-source'), 'bh')
  assert.equal(count, firstRead + 2)
  assert.ok(await p.evaluate(() => window.sameDocument && Flow.db.mine.length === 0))
  assert.deepEqual(errors, [])
  console.log('PASS workbench · same-tab fragments, keep editing and discard without saving')
} finally {
  staleGate.resolve()
  delayedList.resolve()
  await browser.close()
}
