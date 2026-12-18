import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('automatic base-version refresh keeps the exact document, attempt, filters and fragment',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const {template}=await host.api('/templates',{template:{name:'升级刷新隔离验收',steps:[{nodes:[{
   id:'doc',kind:'script',scriptId:'input-index',name:'资料核对',expected:'验收正文.md'
 }]}]}})
 const launch={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'核对固定的隔离研发文档'}}
 const {token}=await host.api('/preview',launch)
 let {run}=await host.api('/runs',{...launch,token,requestKey:'stay-on-same-document'})
 for(let i=0;i<4&&run.status==='running';i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.status,'done')
 const state=run.nodes.doc, f=state.receipt.artifacts[0]
 const selection=['doc',state.attempt,state.phase||'',f.digest,0].join(':')
 const page=await browser.newPage({viewport:{width:390,height:850}})
 page.setDefaultTimeout(14000)
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 await page.route('**/*',r=>new URL(r.request().url()).origin===host.url?r.continue():r.abort())
 let version='v1', versionChecks=0
 await page.route('**/api/v1/base-update/status',route=>{
  versionChecks++
  return route.fulfill({json:{currentVersion:version,installedVersion:version}})
 })
 await page.clock.install()
 const start=host.url+'/flows/instances/'+run.id+'?'+new URLSearchParams({tab:'outputs',file:selection})
 await page.goto(start,{waitUntil:'domcontentloaded'})
 const href=await page.getByRole('link',{name:'全屏查看 验收正文.md',exact:true}).first().getAttribute('href')
 const requested=new URL(href,host.url)
 requested.searchParams.append('compare','甲')
 requested.searchParams.append('compare','乙')
 requested.hash='文档章节'
 const initial=versionChecks
 await page.goto(requested.href,{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'需求资料索引',exact:true}).waitFor()
 assert.ok(versionChecks>initial)
 version='v2'
 const reloaded=page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame()&&frame.url().includes('_t=')})
 await page.clock.fastForward(21000)
 const final=new URL((await reloaded).url())
 assert.equal(final.pathname,requested.pathname,'base upgrade must not turn a query into part of the path')
 assert.equal(final.hash,requested.hash)
 for(const key of new Set(requested.searchParams.keys()))assert.deepEqual(final.searchParams.getAll(key),requested.searchParams.getAll(key),key+' was lost')
 assert.match(final.searchParams.get('_t')||'',/^\d+$/)
 await page.getByRole('heading',{name:'验收正文.md',exact:true}).waitFor()
 await page.getByRole('heading',{name:'需求资料索引',exact:true}).waitFor()
 assert.deepEqual(errors,[])
})
