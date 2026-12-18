import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync,writeFileSync,unlinkSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('损坏实例只影响自身，运行记录提示缺件，修复后刷新即复原',async t=>{
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'隔离归档压力样本',steps:[{nodes:[{id:'gate',name:'内部签字',kind:'human'}]}]}})
 const body={source:template.source,templateId:template.id,digest:template.digest,inputs:{title:'可查看的需求',requirement:'等待隔离签署'}}
 const {token}=await host.api('/preview',body)
 const {run}=await host.api('/runs',{...body,token,requestKey:'unreadable-artifact-overview'})
 assert.equal(run.status,'review')
 const bad=join(host.root,'control/superagent/workflows/instances','wf-'+'f'.repeat(32)+'.json')
 writeFileSync(bad,'{"synthetic fragment":')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:390,height:844}})
 page.setDefaultTimeout(12000)
 const writes=[],errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/v1/workflows')&&r.method()!=='GET')writes.push(r.method())})
 await page.route('**/*',r=>new URL(r.request().url()).origin===host.url?r.continue():r.abort())
 const banner=page.getByRole('status').filter({hasText:'1 条流程记录暂不可读'})
 await page.goto(host.url+'/flows/instances',{waitUntil:'domcontentloaded'})
 await banner.waitFor()
 await page.locator('.run-grid[data-run-id]').getByText('可查看的需求',{exact:true}).waitFor()
 assert.equal(await page.getByText('还没有发起过流程').count(),0)
 assert.equal(await page.getByText('synthetic fragment').count(),0)
 // Isolation owns this disposable fixture. The product does not delete or
 // rewrite a broken file; operator recovery happens outside this read view.
 unlinkSync(bad)
 await page.getByRole('button',{name:'刷新运行记录',exact:true}).click()
 await banner.waitFor({state:'detached'})
 assert.deepEqual(writes,[])
 assert.deepEqual(errors,[])
})
