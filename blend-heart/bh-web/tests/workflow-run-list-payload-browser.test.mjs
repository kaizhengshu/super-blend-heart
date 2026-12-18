import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('运行和产物使用专用投影，任务页继续请求富包，切回不误用旧数据',async t=>{
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'合成跨仓盘点',steps:[{nodes:[
  {id:'sign',kind:'human',name:'盘点确认',prompt:'临时测试备注不应随列表传输',checklist:['仓库数量一致']}
 ]}]}})
 const body={source:template.source,templateId:template.id,digest:template.digest,inputs:{title:'华北仓专项复核',requirement:'检查库存汇总与流水'}}
 const {token}=await host.api('/preview',body)
 const {run}=await host.api('/runs',{...body,token,requestKey:'browser-list-payload'})
 const {material}=await host.api('/materials',{name:'盘点纪要.md',content:'核对测试仓合计一百二十件，实际账与表相符。',role:'reference'})
 const {run:closed}=await host.api('/runs/'+run.id+'/commands',{type:'approve',nodeId:'sign',revision:run.revision,checked:['仓库数量一致'],minutes:material})
 assert.equal(closed.delivery.status,'published')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:844}})
  page.setDefaultTimeout(12000)
  const errors=[],writes=[],listRequests=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',r=>{
   const url=new URL(r.url())
   if(url.pathname==='/api/v1/workflows/runs')listRequests.push(url.search)
   if(url.pathname.startsWith('/api/v1/workflows')&&r.method()!=='GET')writes.push(url.pathname)
  })
  await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
  const isList=(r,search)=>new URL(r.url()).pathname==='/api/v1/workflows/runs'&&new URL(r.url()).search===search
  const [thin]=await Promise.all([page.waitForResponse(r=>isList(r,'?view=list')),page.goto(host.url+'/flows/instances',{waitUntil:'domcontentloaded'})])
  assert.equal(thin.status(),200)
  const {runs,version}=await thin.json()
  assert.match(version,/^[a-f0-9]{64}$/)
  assert.equal(runs.length,1)
  assert.equal(runs[0].nodes.sign.status,'done')
  assert.equal(runs[0].nodes.sign.approval,undefined)
  const row=page.locator('.run-grid[data-run-id]')
  await row.getByRole('link',{name:/华北仓专项复核/}).first().waitFor()
  const query=page.getByRole('searchbox',{name:'查找标题、需求、模板或实例编号'})
  await query.fill('华北仓')
  await page.waitForURL(u=>u.searchParams.get('q')==='华北仓')
  assert.equal(await row.count(),1)
  assert.deepEqual(listRequests,['?view=list'])
  const [outputs]=await Promise.all([page.waitForResponse(r=>isList(r,'?view=outputs')),page.getByRole('link',{name:'产物中心',exact:true}).click()])
  const projection=await outputs.json()
  assert.equal(projection.runs[0].nodes.sign.status,'done')
  assert.equal(projection.runs[0].nodes.sign.approval,undefined)
  assert.match(projection.version,/^[a-f0-9]{64}$/)
  const knownOutputs='?view=outputs&known='+projection.version
  const [sameOutputs]=await Promise.all([page.waitForResponse(r=>isList(r,knownOutputs)),page.getByRole('button',{name:'刷新运行记录',exact:true}).click()])
  assert.deepEqual(await sameOutputs.json(),{version:projection.version,unchanged:true})
  const [full]=await Promise.all([page.waitForResponse(r=>isList(r,'')),page.getByRole('link',{name:'定时任务',exact:true}).click()])
  const detail=await full.json()
  assert.equal(detail.runs[0].nodes.sign.approval.minutes.digest,material.digest)
  const queryWithoutChange='?view=list&known='+version
  const [unchanged]=await Promise.all([page.waitForResponse(r=>isList(r,queryWithoutChange)),page.getByRole('link',{name:'运行记录',exact:true}).click()])
  assert.deepEqual(await unchanged.json(),{version,unchanged:true})
  await row.waitFor()
  assert.equal(await query.inputValue(),'华北仓')
  assert.deepEqual(listRequests,['?view=list','?view=outputs',knownOutputs,'',queryWithoutChange])
  assert.deepEqual(errors,[])
  assert.deepEqual(writes,[])
  await page.close()
 }
})
