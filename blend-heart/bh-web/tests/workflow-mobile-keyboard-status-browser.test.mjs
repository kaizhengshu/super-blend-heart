import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

const title='合成移动键盘核对'
const filename='隔离原件.md'
const list='/flows/instances'
const widths=[320,390]
async function fixture(t){
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'隔离移动核对',steps:[{nodes:[{
  id:'doc',kind:'script',scriptId:'input-index',name:'核对研发资料',expected:filename,
 }]}]}})
 const input={source:template.source,templateId:template.id,digest:template.digest,inputs:{title,requirement:'仅供验证的合成需求'}}
 const {token}=await host.api('/preview',input)
 let {run}=await host.api('/runs',{...input,token,requestKey:'mobile-keyboard-status'})
 for(let i=0;i<5&&run.status==='running';i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.status,'done')
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 const page=async width=>{
  const p=await browser.newPage({viewport:{width,height:720},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
  p.setDefaultTimeout(12000)
  const writes=[],errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   if(url.origin!==host.url)return r.abort()
   if(!['GET','HEAD'].includes(req.method()))writes.push(url.pathname)
   return r.continue()
  })
  return {p,writes,errors}
 }
 return {host,run,page}
}

test('mobile run search announces no matches without moving keyboard focus or repeating on identical refresh',async t=>{
 const {host,page}=await fixture(t)
 for(const width of widths){
  const {p,writes,errors}=await page(width)
  try{
   await p.clock.install()
   await p.goto(host.url+list,{waitUntil:'domcontentloaded'})
   const input=p.getByRole('searchbox',{name:'查找标题、需求、模板或实例编号'})
   const live=p.locator('.filter-status[role="status"]')
   await p.locator('a.name').filter({hasText:title}).waitFor()
   assert.equal(await live.count(),1,'run history search has one persistent status live region')
   const persistent=await live.elementHandle()
   assert.equal(await persistent.textContent(),'')
   await live.evaluate(el=>{
    window.testSearchStatusChangeCount=0
    new MutationObserver(()=>window.testSearchStatusChangeCount++).observe(el,{childList:true,characterData:true,subtree:true})
   })
   await input.focus()
   await p.keyboard.insertText('不存在的移动测试词')
   await p.getByText('没有匹配的流程',{exact:true}).last().waitFor()
   assert.equal(await persistent.textContent(),'没有匹配的流程')
   assert.ok(await input.evaluate(el=>document.activeElement===el))
   const snapshot=await live.ariaSnapshot({mode:'default'})
   assert.match(snapshot,/status.*没有匹配的流程/s)
   assert.equal(await p.evaluate(()=>window.testSearchStatusChangeCount),1)
   const res=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/workflows/runs')
   await p.clock.fastForward(16000)
   assert.ok([200,304].includes((await res).status()))
   await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)))
   assert.equal(await p.evaluate(()=>window.testSearchStatusChangeCount),1)
   assert.ok(await input.evaluate(el=>document.activeElement===el))
   await input.fill('')
   await p.locator('a.name').filter({hasText:title}).waitFor()
   assert.equal(await persistent.textContent(),'')
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
  }finally{await p.close()}
 }
})

test('mobile original reread retains the current focus, guards duplicate GET and keeps recovery read only',async t=>{
 const {host,run,page}=await fixture(t)
 const node=run.nodes.doc, ref=node.receipt.artifacts[0]
 const path='/api/v1/workflows/runs/'+run.id+'/artifacts/'+ref.digest
 const original=join(host.dir,'bh-output',run.inputs.requestId,'runs',run.id,'artifacts',ref.digest+'.md')
 const saved=original+'.fixture-hidden'
 for(const width of widths){
  const {p,writes,errors}=await page(width)
  const heading=p.getByRole('heading',{name:'需求资料索引',exact:true})
  const reload=p.getByRole('button',{name:'重新读取原件',exact:true})
  const read=()=>p.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path)
  let calls=0,activeGate,hidden=false
  try{
   await p.route(host.url+path,async r=>{
    calls++
    if(activeGate)await activeGate.promise
    await r.continue()
   })
   const selection=['doc',node.attempt,node.phase||'',ref.digest,0].join(':')
   const browse=list+'/'+run.id+'?'+new URLSearchParams({tab:'outputs',file:selection})
   await p.goto(host.url+browse,{waitUntil:'domcontentloaded'})
   const href=await p.getByRole('link',{name:'全屏查看 '+filename,exact:true}).first().getAttribute('href')
   await p.goto(host.url+href,{waitUntil:'domcontentloaded'})
   await heading.waitFor()
   const startCount=calls
   const controlled=Promise.withResolvers()
   activeGate=controlled
   await reload.focus()
   const ok=read()
   await p.keyboard.press('Enter')
   await p.waitForFunction(()=>{
    const button=document.querySelector('[aria-label="重新读取原件"]')
    return button.disabled||button.getAttribute('aria-disabled')==='true'
   })
   assert.ok(await reload.evaluate(el=>document.activeElement===el),'reread must not discard focus while loading')
   assert.equal(await reload.getAttribute('aria-disabled'),'true')
   await p.keyboard.press('Enter')
   await p.keyboard.press('Space')
   assert.equal(calls,startCount+1)
   activeGate=null;controlled.resolve()
   assert.equal((await ok).status(),200)
   await p.waitForFunction(()=>document.querySelector('[aria-label="重新读取原件"]').getAttribute('aria-disabled')==='false')
   assert.ok(await reload.evaluate(el=>document.activeElement===el))
   const another=p.getByRole('button',{name:'查看编辑稿',exact:true})
   const pointerGate=Promise.withResolvers()
   activeGate=pointerGate
   const fromPointer=read()
   await reload.tap()
   await another.focus()
   activeGate=null;pointerGate.resolve()
   assert.equal((await fromPointer).status(),200)
   assert.ok(await another.evaluate(el=>document.activeElement===el))
   renameSync(original,saved);hidden=true
   await reload.focus()
   const failed=read()
   await p.keyboard.press('Enter')
   assert.equal((await failed).status(),409)
   const error=p.getByRole('alert').filter({hasText:'产物缺失或暂时不可读'})
   await error.waitFor()
   assert.ok(await reload.evaluate(el=>document.activeElement===el))
   renameSync(saved,original);hidden=false
   const recovered=read()
   await error.getByRole('button',{name:'重新读取',exact:true}).tap()
   assert.equal((await recovered).status(),200)
   await heading.waitFor()
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
  }finally{
   activeGate?.resolve()
   if(hidden)renameSync(saved,original)
   await p.close()
  }
 }
})
