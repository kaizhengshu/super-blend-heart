import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

const {BH_OPENUI_QA_DIST,PLAYWRIGHT_PATH,BH_TEST_SHOTS}=process.env
test('full companion chat displays one verified read-only workflow card without changing its Markdown', {skip:!BH_OPENUI_QA_DIST},async t=>{
 const host=await isolatedConsole(t)
 cpSync(BH_OPENUI_QA_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {chromium}=createRequire(import.meta.url)(PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const id='wf-'+'a'.repeat(32)
 const run={id,status:'review',inputs:{title:'跨仓履约 · 确认本轮交接'},nodes:{
   design:{status:'done',publishedArtifacts:[{name:'仅用于计数'}]},
   qa:{status:'review'},
 }}
 for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'})
   page.setDefaultTimeout(7000)
   const tracked=[],errors=[]
   page.on('pageerror',err=>errors.push(err.message))
   await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
   await page.route(host.url+'/api/v1/**',route=>{
     const path=new URL(route.request().url()).pathname
     if(path.endsWith('/agent/chat')&&route.request().method()==='GET')return route.fulfill({json:{busy:false,messages:[
       {id:'ask',role:'user',text:'看看流程交接'},
       {id:'say',role:'assistant',text:'## 原有 Markdown 回复\n\n这是聊天，不是流程数据。'},
     ]}})
     if(path.includes('/workflows/runs/')){
       tracked.push({path,method:route.request().method()})
       return route.fulfill({json:{run}})
     }
     return route.fallback()
   })
   await page.goto(host.url+'/agent/companion')
   await page.getByRole('heading',{name:'原有 Markdown 回复'}).waitFor()
   assert.equal(await page.getByRole('button',{name:/流程状态卡片/}).count(),0)
   await page.goto(host.url+'/agent/companion?openui=qa')
   const toggle=page.getByRole('button',{name:/流程状态卡片/})
   await toggle.click()
   assert.deepEqual(tracked,[])
   await page.getByLabel('流程实例 ID').fill('untrusted?param=')
   await page.getByRole('button',{name:'读取流程'}).click()
   await page.getByText(/请输入有效的流程实例 ID/).waitFor()
   assert.deepEqual(tracked,[])
   await page.getByLabel('流程实例 ID').fill(id)
   await page.getByRole('button',{name:'读取流程'}).click()
   const card=page.locator('[data-openui-renderer]')
   await card.getByText(run.inputs.title,{exact:true}).waitFor()
   await card.getByText(/待确认.*1 \/ 2.*1 份/).waitFor()
   assert.equal(await card.getByRole('link',{name:'查看实例与证据'}).getAttribute('href'),'/flows/instances/'+id+'?tab=outputs')
   await page.getByRole('heading',{name:'原有 Markdown 回复'}).waitFor()
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
   assert.deepEqual(tracked,[{path:'/api/v1/workflows/runs/'+id,method:'GET'}])
   assert.deepEqual(errors,[])
   if(width===390&&BH_TEST_SHOTS)await page.screenshot({path:join(BH_TEST_SHOTS,'融融-只读流程状态试验.png'),animations:'disabled'})
   await page.close()
 }
 const fallback=await browser.newPage({viewport:{width:390,height:900}})
 await fallback.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
 await fallback.route('**/assets/workflowOpenUiRuntime-*.js',route=>route.abort())
 await fallback.route('**/api/v1/workflows/runs/'+id,route=>route.fulfill({json:{run}}))
 await fallback.goto(host.url+'/agent/companion?openui=qa')
 await fallback.getByRole('button',{name:/流程状态卡片/}).click()
 await fallback.getByLabel('流程实例 ID').fill(id)
 await fallback.getByRole('button',{name:'读取流程'}).click()
 await fallback.locator('.verified').getByText(run.inputs.title,{exact:true}).waitFor()
 assert.equal(await fallback.locator('[data-openui-renderer]').count(),0)
 await fallback.close()
})
