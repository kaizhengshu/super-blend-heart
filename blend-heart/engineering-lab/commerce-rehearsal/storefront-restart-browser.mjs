import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {startStorefrontChain} from './storefront-chain.mjs'

const {values}=parseArgs({options:{playwright:{type:'string'},out:{type:'string'}}})
assert.ok(values.playwright&&values.out,'--playwright <adapter> --out <evidence directory>')
const {chromium}=createRequire(import.meta.url)(values.playwright)
const root=await mkdtemp(join(tmpdir(),'bh-browser-restart-'))
const out=resolve(values.out);await mkdir(out,{recursive:true})
const versionPath=join(root,'demo.sqlite')
let browser,app
try{
  app=await startStorefrontChain({stateFile:versionPath})
  const oldOrigin=app.url,port=Number(new URL(oldOrigin).port)
  browser=await chromium.launch({headless:true})
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  const b=name=>page.getByRole('button',{name,exact:true})
  await page.goto(oldOrigin)
  await b('提交订单').click()
  await page.locator('#result').getByText(/已预占/).waitFor()
  const before=await page.locator('#result').innerText()
  const traceBefore=await page.locator('#trace').getAttribute('href')
  assert.match(await page.locator('#stock').innerText(),/2/)
  await app.close()
  app=await startStorefrontChain({stateFile:versionPath,port})
  assert.equal(app.url,oldOrigin)
  await page.reload()
  await page.getByText('已找回上次订单入口，请查询本轮状态。').waitFor()
  await b('查询订单状态').click()
  await page.locator('#result').getByText(/已预占/).waitFor()
  assert.equal(await page.locator('#result').innerText(),before)
  assert.match(await page.locator('#stock').innerText(),/2/)
  await page.screenshot({path:join(out,'重启后找回订单.png'),fullPage:true})
  await b('取消并释放库存').click()
  await page.locator('#result').getByText(/已释放/).waitFor()
  assert.match(await page.locator('#stock').innerText(),/3/)
  const traceAfter=await page.locator('#trace').getAttribute('href')
  const record=await fetch(app.url+traceAfter).then(r=>r.json())
  assert.equal(record.events.length,4)
  assert.deepEqual(errors,[])
  await writeFile(join(out,'restart-browser.json'),JSON.stringify({width:390,serviceRestart:true,
    beforeTrace:traceBefore.split('/').at(-1),afterTrace:traceAfter.split('/').at(-1),afterEvents:record.events,
    sameOrder:true,beforeAvailable:2,afterReleaseAvailable:3,pageErrors:errors},null,2)+'\n')
  console.log('P03 real Chromium stop/reopen/reload/recover/release passed')
}finally{await browser?.close();await app?.close();await rm(root,{recursive:true,force:true})}
