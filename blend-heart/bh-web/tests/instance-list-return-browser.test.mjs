import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('instance header returns to local search and status, preserves output view, and handles direct links',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'隔离查找',steps:[{nodes:[{
  id:'doc',kind:'script',scriptId:'input-index',name:'核对研发资料',expected:'隔离正文.md',
 }]}]}})
 const plan={source:template.source,templateId:template.id,digest:template.digest,
  inputs:{title:'专项检索样例',requirement:'日常验收合成资料'}}
 const {token}=await host.api('/preview',plan)
 let {run}=await host.api('/runs',{...plan,token,requestKey:'workflow-return-query-isolated'})
 for(let i=0;i<5&&run.status==='running';i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.status,'done')
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'}); t.after(()=>browser.close())
 const list='/flows/instances', detail=list+'/'+run.id
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:850}})
  const writes=[],errors=[]
  await page.addInitScript(()=>localStorage.setItem('bh.floating-pet.v1','{"visible":false}'))
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   if(url.origin!==host.url)return r.abort()
   if(!['GET','HEAD'].includes(req.method()))writes.push(url.pathname)
   return r.continue()
  })
  const returnLink=(name='运行记录')=>page.locator('.workspace').getByRole('link',{name,exact:true})
  async function openRun(link,label){
   await link.click()
   await returnLink(label).waitFor()
   // Read the live document URL (not Playwright's cached committed URL).
   const actual=await page.evaluate(()=>({path:location.pathname,q:new URLSearchParams(location.search).has('q')}))
   assert.equal(actual.path,detail)
   assert.equal(actual.q,false)
  }
  async function verifyReturn(want){
   const link=returnLink(want.tab==='outputs'?'产物中心':'运行记录')
   const raw=await link.getAttribute('href')
   const target=new URL(raw,host.url)
   assert.equal(target.pathname,list)
   assert.deepEqual(Object.fromEntries(target.searchParams),want)
   await link.click()
   await page.getByRole('heading',{name:'编排实例',exact:true}).waitFor()
   const actual=await page.evaluate(()=>Object.fromEntries(new URLSearchParams(location.search)))
   assert.deepEqual(actual,want)
  }
  try{
   await page.goto(host.url+list,{waitUntil:'domcontentloaded'})
   const search=page.getByRole('searchbox',{name:'查找标题、需求、模板或实例编号'})
   await search.fill('专项')
   await page.waitForFunction(()=>new URLSearchParams(location.search).get('q')==='专项')
   await page.getByRole('button',{name:'已结束',exact:true}).click()
   await page.waitForFunction(()=>new URLSearchParams(location.search).get('filter')==='finished')
   await openRun(page.locator('a.name').filter({hasText:'专项检索样例'}))
   await verifyReturn({q:'专项',filter:'finished'})
   assert.equal(await search.inputValue(),'专项')
   await page.goto(host.url+list+'?tab=outputs&q=隔离正文&state=confirmed',{waitUntil:'domcontentloaded'})
   await openRun(page.locator('a[data-output]').filter({hasText:'隔离正文.md'}),'产物中心')
   await verifyReturn({tab:'outputs',q:'隔离正文',state:'confirmed'})
   await page.goto(host.url+detail,{waitUntil:'domcontentloaded'})
   await returnLink().waitFor()
   await verifyReturn({})
   assert.deepEqual(writes,[])
   assert.deepEqual(errors,[])
  }finally{await page.close()}
 }
})
