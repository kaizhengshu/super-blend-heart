import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

for(const disposition of ['committed','not-received'])test('unknown launch '+disposition+' reuses the exact previous plan',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'发起回执隔离验收',steps:[{nodes:[{
  id:'doc',kind:'script',scriptId:'input-index',name:'资料核对',expected:'合成资料.md'
 }]}]}})
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:390,height:800},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
 page.setDefaultTimeout(12000)
 const posts=[],errors=[]
 let acceptedId
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url())
  if(url.origin!==host.url)return r.abort()
  if(req.method()!=='POST'||url.pathname!=='/api/v1/workflows/runs')return r.continue()
  posts.push(req.postDataJSON())
  if(posts.length!==1)return r.continue()
  if(disposition==='not-received')return r.abort('failed')
  const actual=await r.fetch()
  assert.ok(actual.ok(),'the first request must actually be accepted by BH')
  acceptedId=(await actual.json()).run.id
  assert.match(acceptedId,/^wf-[a-f0-9]{32}$/)
  return r.abort('failed') // Product committed; browser did not see the ACK.
 })
 try{
  const button=name=>page.getByRole('button',{name,exact:true})
  await page.goto(host.url+'/flows/templates',{waitUntil:'domcontentloaded'})
  await page.locator('[data-template="'+template.id+'"]').getByRole('button',{name:'用此模板',exact:true}).tap()
  await page.getByRole('textbox',{name:'需求',exact:true}).fill('核对正常下单时的合成库存更新。')
  await button('预览计划').tap()
  await button('确认发起').tap()
  const plan=page.getByRole('dialog',{name:'核对启动计划',exact:true})
  await plan.getByRole('alert').waitFor()
  const {runs}=await host.api('/runs')
  assert.deepEqual(runs.map(run=>run.id),acceptedId?[acceptedId]:[])
  assert.match(await plan.getByRole('alert').innerText(),/发起结果待核对/)
  assert.equal(await button('返回修改').isEnabled(),false)
  if(disposition==='committed'&&process.env.BH_TEST_SHOTS){
   mkdirSync(process.env.BH_TEST_SHOTS,{recursive:true})
   await plan.screenshot({path:join(process.env.BH_TEST_SHOTS,'发起结果待核对-390.png'),animations:'disabled'})
  }
  await plan.getByRole('button',{name:'关闭',exact:true}).tap()
  const leave=page.getByRole('dialog',{name:'发起结果还未核实',exact:true})
  await leave.waitFor()
  await leave.getByRole('button',{name:'保留此计划',exact:true}).tap()
  await leave.waitFor({state:'hidden'})
  assert.equal(posts.length,1)
  await plan.getByRole('button',{name:'按原计划核对',exact:true}).tap()
  await page.waitForURL('**/flows/instances/wf-*')
  acceptedId??=new URL(page.url()).pathname.split('/').at(-1)
  assert.equal(posts.length,2)
  assert.deepEqual(posts[1],posts[0],'retry must send the exact original request, including its key')
  assert.deepEqual((await host.api('/runs')).runs.map(run=>run.id),[acceptedId])
  assert.ok(page.url().endsWith('/'+acceptedId))
  assert.deepEqual(errors,[])
 }finally{await page.close()}
})
