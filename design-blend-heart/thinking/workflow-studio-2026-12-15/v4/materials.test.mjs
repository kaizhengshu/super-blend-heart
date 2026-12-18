// Run with node materials.test.mjs [path-to-playwright]. All files are temporary fixtures.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, unlink, rmdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const browser = await chromium.launch({ channel: 'chrome' })
const marker = 'FIXTURE-634a92-正文仅在文件库'
const body = Buffer.from(
  '# ' +
    marker +
    '\n\n库存扣减规范 <tag>\n' +
    '并发提交时只扣减一次，逐行核对错误。\n'.repeat(6500) +
    '正文结束',
)
const sha = createHash('sha256').update(body).digest('hex')
const filename = '库存调整长需求.md'
async function verify(width) {
  const p = await browser.newPage({ viewport: { width, height: 860 }, serviceWorkers: 'block' })
  const errors = []
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    if (route.request().url().startsWith('file:')) return route.continue()
    errors.push('Unexpected request ' + route.request().url())
    return route.abort()
  })
  const dir = await mkdtemp(join(tmpdir(), 'bh-materials-'))
  const files = []
  const add = async (name, content) => {
    const file = join(dir, name)
    await writeFile(file, content)
    files.push(file)
  }
  const fits = async () => {
    const wide = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          '#modal,.modal-body,.mi-picker,.mi-files,.mi-row,.mi-preview,.mi-preview pre,.mi-entry',
        ),
      ]
        .filter((x) => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > innerWidth + 1)
        .map((x) => [x.className, x.clientWidth, x.scrollWidth]),
    )
    assert.deepEqual(wide, [], '宽度 ' + width + ' 溢出 ' + JSON.stringify(wide))
  }
  const action = (k) => p.click('#modal [data-act="' + k + '"]')
  const checkParams = async () =>
    assert.deepEqual(
      await p.evaluate(() => ['goal', 'systems', 'at', 'env'].map((id) => document.getElementById(id).value)),
      ['库存批量修改', 'stock-api', '20:35', '开发工具链'],
    )
  try {
    await mkdir(join(dir, 'node_modules'))
    await add('执行约束.md', '只改库存接口，不变更已有契约。')
    await add('接口旧版.pdf', '%PDF-demo')
    await add('.draft.md', 'hidden')
    await add('node_modules/dependency.md', 'dependency')
    await p.goto(new URL('../studio-v4.html', import.meta.url).href)
    const initial = await p.evaluate(() => Flow.db.runs.length)
    await p.evaluate(() => Studio.jump('newRun'))
    await p.fill('#goal', '库存批量修改')
    await p.fill('#systems', 'stock-api')
    await p.fill('#at', '20:35')
    await p.click('#modal .fold summary')
    await p.selectOption('#env', '开发工具链')
    await fits()
    await action('planMaterials')
    assert.ok(await p.locator('[data-mi-folder]').evaluate((el) => el.webkitdirectory))
    assert.equal(await p.locator('.mi-row').count(), 0)
    await p.setInputFiles('[data-mi-files]', { name: filename, mimeType: 'text/markdown', buffer: body })
    await p.waitForSelector('.mi-row')
    await p.setInputFiles('[data-mi-folder]', dir)
    await p.waitForFunction(
      () =>
        Flow.db.resources?.some((x) => x.name === '接口旧版.pdf') &&
        document.querySelectorAll('.mi-row').length >= 3,
    )
    const ids = await p.evaluate(() => Object.fromEntries(Flow.db.resources.map((x) => [x.name, x.id])))
    assert.deepEqual(Object.keys(ids).sort(), [filename, '接口旧版.pdf', '执行约束.md'].sort())
    const mainId = ids[filename]
    const role = (name) => p.locator('[data-mi-role="' + ids[name] + '"]')
    for (const name of Object.keys(ids)) assert.equal(await role(name).inputValue(), 'reference')
    await p.click('[data-mi-apply]')
    await checkParams()
    assert.match(await p.innerText('.mi-entry'), /上方正文/)
    await action('planMaterials')
    for (const name of Object.keys(ids)) assert.equal(await role(name).inputValue(), 'reference')
    await role(filename).selectOption('requirement')
    await role('执行约束.md').selectOption('instruction')
    assert.ok(await role('接口旧版.pdf').locator('[value="instruction"]').isDisabled())
    assert.equal(await role('接口旧版.pdf').inputValue(), 'reference')
    await fits()
    await p.click('[data-mi-preview="' + mainId + '"]')
    await p.waitForSelector('.mi-preview pre')
    assert.equal(await p.textContent('.mi-preview pre'), body.toString())
    assert.equal(await p.locator('.mi-preview tag').count(), 0)
    await fits()
    await p.click('.mi-preview button')
    assert.equal(await role(filename).inputValue(), 'requirement')
    await p.click('[data-mi-apply]')
    await checkParams()
    await fits()
    await action('planMaterials')
    await role(filename).selectOption('reference')
    await action('backPlan')
    await checkParams()
    await action('planMaterials')
    assert.equal(await role(filename).inputValue(), 'requirement')
    await action('backPlan')
    await action('start')
    await p.waitForFunction(
      (n) => Flow.db.runs.length > n || document.querySelector('.form-error')?.textContent,
      initial,
    )
    assert.equal(
      await p.evaluate(() => Flow.db.runs.length),
      initial + 1,
      await p.evaluate(() => document.querySelector('.form-error')?.textContent),
    )
    const refs = await p.evaluate(() => Flow.selected().inputRefs)
    assert.equal(refs.length, 3)
    assert.deepEqual(Object.fromEntries(refs.map((x) => [x.name, x.role])), {
      [filename]: 'requirement',
      '执行约束.md': 'instruction',
      '接口旧版.pdf': 'reference',
    })
    assert.equal(refs.find((x) => x.id === mainId).sha256, sha)
    assert.ok(refs.every((x) => !('body' in x || 'blob' in x) && /^[a-f0-9]{64}$/.test(x.sha256)))
    assert.ok(
      await p.evaluate(
        (s) => !JSON.stringify(localStorage).includes(s) && !JSON.stringify(Flow.db).includes(s),
        marker,
      ),
    )

    await add('后加的文件.md', '没有显式选择')
    await p.reload()
    assert.equal(await p.evaluate(() => Flow.db.resources.length), 3)
    const revision = await p.evaluate(
      async ({ filename, mainId, refs }) => {
        const result = await Materials.importFiles([
          new File(['第二版'], filename),
          new File(['隐藏'], '.internal.md'),
        ])
        await Materials.validate(refs)
        const prior = await Materials.read(mainId)
        return {
          result,
          oldBody: prior.body.endsWith('正文结束'),
          refs: Flow.selected().inputRefs,
          newRef: Materials.ref(result.ids[0], 'requirement'),
        }
      },
      { filename, mainId, refs },
    )
    assert.equal(revision.result.ids.length, 1)
    assert.deepEqual(revision.result.skipped, ['.internal.md'])
    assert.equal(revision.oldBody, true)
    assert.notEqual(revision.newRef.sha256, sha)
    assert.deepEqual(revision.refs, refs)
    await assert.rejects(
      p.evaluate(() => Materials.read('outside-library')),
      /不在当前资料库/,
    )
    await assert.rejects(
      p.evaluate((refs) => Materials.validate([{ ...refs[0], sha256: '0'.repeat(64) }]), refs),
      /资料版本/,
    )

    // Tamper with this fresh browser context's fixture, then remove it. Neither case may start a run.
    const changeFixture = (remove) =>
      p.evaluate(
        ({ mainId, remove }) =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open('bh-workflow-inputs')
            open.onerror = () => reject(open.error)
            open.onsuccess = () => {
              const db = open.result,
                tx = db.transaction('files', 'readwrite')
              const store = tx.objectStore('files')
              if (remove) store.delete(mainId)
              else store.put({ id: mainId, body: '内容不符', blob: new Blob(['changed']) })
              tx.oncomplete = () => {
                db.close()
                resolve()
              }
              tx.onerror = () => reject(tx.error)
            }
          }),
        { mainId, remove },
      )
    for (const [remove, message] of [
      [false, /校验未通过/],
      [true, /正文已不可用/],
    ]) {
      await changeFixture(remove)
      await assert.rejects(
        p.evaluate((refs) => Materials.validate(refs), refs),
        message,
      )
      await p.evaluate(
        (inputRefs) => Studio.plan(Flow.templates()[0], { goal: '重新验证资料', inputRefs }),
        refs,
      )
      await action('start')
      await p.waitForSelector('#modal .form-error:not(:empty)')
      assert.match(await p.innerText('#modal .form-error'), message)
      assert.equal(await p.evaluate(() => Flow.db.runs.length), initial + 1)
    }
    // Reimporting the exact bytes repairs the old blob without adopting the newer same-name file.
    await action('planMaterials')
    await p.setInputFiles('[data-mi-files]', { name: filename, mimeType: 'text/markdown', buffer: body })
    await p.waitForSelector('.mi-notice')
    assert.equal(await p.locator('.mi-row').count(), 4)
    assert.equal(await role(filename).inputValue(), 'requirement')
    const restored = await p.evaluate(
      async ({ mainId, refs, newRef }) => {
        await Materials.validate([...refs, newRef])
        return {
          old: Materials.ref(mainId, 'requirement'),
          recentBody: (await Materials.read(newRef.id)).body,
          originalRefs: Flow.selected().inputRefs,
        }
      },
      { mainId, refs, newRef: revision.newRef },
    )
    assert.deepEqual(
      restored.old,
      refs.find((x) => x.id === mainId),
    )
    assert.deepEqual(restored.originalRefs, refs)
    assert.equal(restored.recentBody, '第二版')
    await p.click('[data-mi-apply]')
    await action('start')
    await p.waitForFunction((n) => Flow.db.runs.length === n, initial + 2)
    assert.deepEqual(await p.evaluate(() => Flow.selected().inputRefs), refs)
    assert.deepEqual(errors, [])
  } finally {
    await p.close()
    for (const file of files) await unlink(file)
    await rmdir(join(dir, 'node_modules'))
    await rmdir(dir)
  }
}
try {
  for (const width of [390, 1440]) await verify(width)
  console.log('PASS · 390/1440 长文、文件夹、角色、预览取消、版本锁定、损坏拦截与原件恢复')
} finally {
  await browser.close()
}
