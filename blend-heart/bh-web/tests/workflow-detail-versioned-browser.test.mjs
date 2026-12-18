import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync,readFileSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('open workspace keeps an unchanged review and still surfaces archive damage on the next observation',async t=>{
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'详情刷新隔离用例',steps:[{nodes:[
  {id:'index',kind:'script',scriptId:'input-index',name:'需求文件核对',expected:'索引.md'}
 ]}]}})
 const plan={source:template.source,templateId:template.id,digest:template.digest,inputs:{title:'保持打开的验收详情',requirement:'只核对本次隔离需求'}}
 const {token}=await host.api('/preview',plan)
 let {run}=await host.api('/runs',{...plan,token,requestKey:'detail-poll-revalidation'})
 for(let i=0;i<5&&run.status==='running';i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.delivery.status,'published')
 const file=join(host.dir,'bh-output',run.inputs.requestId,'runs',run.id,'artifacts',run.nodes.index.receipt.artifacts[0].digest+'.md')
 const original=readFileSync(file)
 const detail='/api/v1/workflows/runs/'+run.id
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:844}})
  page.setDefaultTimeout(15000)
  const errors=[],writes=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{
   if(new URL(r.url()).pathname.startsWith('/api/v1/workflows')&&r.method()!=='GET')writes.push(r.method())
  })
  await page.route('**/*',r=>new URL(r.request().url()).origin===host.url?r.continue():r.abort())
  const routeIs=(r,known)=>new URL(r.url()).pathname===detail&&(!known||new URL(r.url()).searchParams.get('known')===known)
  await page.clock.install()
  try{
   const [first]=await Promise.all([page.waitForResponse(r=>routeIs(r)),page.goto(host.url+'/flows/instances/'+run.id,{waitUntil:'domcontentloaded'})])
   const initial=await first.json()
   assert.match(initial.version,/^[a-f0-9]{64}$/)
   const header=page.locator('.workspace .identity')
   await header.getByText('已完成',{exact:true}).waitFor()
   const refresh=page.getByRole('button',{name:'刷新流程',exact:true})
   const [steady]=await Promise.all([page.waitForResponse(r=>routeIs(r,initial.version)),page.clock.fastForward(6000)])
   assert.deepEqual(await steady.json(),{unchanged:true,version:initial.version})
   await page.waitForFunction(()=>!document.querySelector('button[aria-label="刷新流程"]')?.disabled)
   writeFileSync(file,'故意改坏的隔离记录')
   const [changed]=await Promise.all([page.waitForResponse(r=>routeIs(r,initial.version)),page.clock.fastForward(6000)])
   const revised=await changed.json()
   assert.notEqual(revised.version,initial.version)
   assert.equal(revised.run.revision,initial.run.revision)
   assert.ok(revised.run.evidenceIssue)
   await header.getByText('已阻塞',{exact:true}).waitFor()
   writeFileSync(file,original)
   const [fixed]=await Promise.all([page.waitForResponse(r=>routeIs(r,revised.version)),refresh.click()])
   assert.equal((await fixed.json()).version,initial.version)
   await header.getByText('已完成',{exact:true}).waitFor()
   assert.deepEqual(writes,[])
   assert.deepEqual(errors,[])
  }finally{
   writeFileSync(file,original)
   await page.close()
  }
 }
})
