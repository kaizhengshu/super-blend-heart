import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('document-only workbench does not load the floating chat; workflow pages honor visible and hidden preferences',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const {template}=await host.api('/templates',{template:{name:'隔离阅读模式',steps:[{nodes:[{
  id:'doc',kind:'script',scriptId:'input-index',name:'资料核对',expected:'样例文件.md'
 }]}]}})
 const launch={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'仅隔离合成阅读样例'}}
 const {token}=await host.api('/preview',launch)
 let {run}=await host.api('/runs',{...launch,token,requestKey:'pet-route-lazy'})
 for(let i=0;i<5&&run.status==='running';i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.status,'done')
 const url=host.url+'/flows/instances/'+run.id, doc=run.nodes.doc
 const selection=['doc',doc.attempt,doc.phase||'',doc.receipt.artifacts[0].digest,0].join(':')
 const setup=async width=>{
   const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'})
   const files=[], writes=[], errors=[]
   page.on('request',req=>{
     const path=new URL(req.url()).pathname
     if(/^\/assets\/RongrongFab-/.test(path))files.push(path)
     if(!['GET','HEAD'].includes(req.method()))writes.push(path)
   })
   page.on('pageerror',error=>errors.push(error.message))
   await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
   return {page,files,writes,errors}
 }
 const done=async ({page,writes,errors})=>{
  assert.deepEqual(writes,[])
  assert.deepEqual(errors,[])
  await page.close()
 }
 for(const width of [390,1440]){
   const visible=await setup(width)
   const pet=visible.page.getByRole('button',{name:'打开融融',exact:true})
   await visible.page.goto(url+'?'+new URLSearchParams({tab:'outputs',file:selection}),{waitUntil:'domcontentloaded'})
   const documentLink=await visible.page.getByRole('link',{name:'全屏查看 样例文件.md',exact:true}).first().getAttribute('href')
   await pet.click()
   await visible.page.getByRole('button',{name:'关闭融融对话',exact:true}).click()
   assert.ok(visible.files.some(p=>p.endsWith('.js')),'the ordinary workflow still mounts the async workbench chat')
   await done(visible)

   const workbench=await setup(width)
   await workbench.page.goto(new URL(documentLink,host.url).href,{waitUntil:'domcontentloaded'})
   await workbench.page.getByRole('heading',{name:'需求资料索引',exact:true}).waitFor()
   await workbench.page.getByRole('button',{name:'全屏',exact:true}).click()
   await workbench.page.getByRole('button',{name:'退出全屏',exact:true}).click()
   assert.equal(await workbench.page.getByRole('button',{name:'打开融融',exact:true}).count(),0)
   assert.deepEqual(workbench.files,[])
   await done(workbench)

   const hidden=await setup(width)
   await hidden.page.addInitScript(()=>localStorage.setItem('bh.floating-pet.v1',JSON.stringify({visible:false})))
   await hidden.page.goto(url,{waitUntil:'domcontentloaded'})
   await hidden.page.getByRole('navigation',{name:'流程视图',exact:true}).waitFor()
   assert.equal(await hidden.page.getByRole('button',{name:'打开融融',exact:true}).count(),0)
   assert.deepEqual(hidden.files,[])
   await done(hidden)
 }
})
