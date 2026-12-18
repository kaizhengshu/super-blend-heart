import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync,mkdirSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {createRun} from '../../agentic-workflow/workflow/domain/index.mjs'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('运行记录分页限制可见行，标题搜索仍覆盖所有历史',async t=>{
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const root=join(host.root,'control/superagent/workflows/instances')
 mkdirSync(root,{recursive:true})
 const total=61
 for(let i=1;i<=total;i++){
  const id='wf-'+i.toString(16).padStart(32,'0')
  const timestamp=new Date(Date.UTC(2026,11,18,0,i)).toISOString()
  const run=createRun({id,now:timestamp,inputs:{requestId:id,requirement:'核对环回测试库存',systemIds:[]},
   template:{name:'隔离列表测试',steps:[{nodes:[{id:'hold',kind:'human',name:'确认'}]}]}})
  run.status='stopped'
  run.title=i===1?'最旧的航旅留档':'历史项目 '+i
  writeFileSync(join(root,id+'.json'),JSON.stringify(run))
 }
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:844}})
  const list=[]
  page.on('request',request=>{
   const url=new URL(request.url())
   if(url.pathname==='/api/v1/workflows/runs')list.push(url.search)
  })
  await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
  const row=page.locator('.run-grid[data-run-id]')
  const count=n=>page.waitForFunction(n=>document.querySelectorAll('.run-grid[data-run-id]').length===n,n)
  await page.goto(host.url+'/flows/instances?filter=finished',{waitUntil:'domcontentloaded'})
  await row.first().waitFor()
  assert.equal(await row.count(),30,'older history should not mount all rows')
  assert.match(await row.first().innerText(),/历史项目 61/)
  const paging=page.getByRole('navigation',{name:'运行记录分页'})
  assert.ok(await paging.getByRole('button',{name:'上一页'}).isDisabled())
  await paging.getByRole('combobox',{name:'页码'}).selectOption('3')
  await page.waitForURL(url=>url.searchParams.get('page')==='3')
  await count(1)
  assert.match(await row.first().innerText(),/最旧的航旅留档/)
  assert.ok(await paging.getByRole('button',{name:'下一页'}).isDisabled())
  assert.deepEqual(list,['?view=list'],'pagination never fetches again')
  await row.getByRole('link',{name:/最旧的航旅留档/}).first().click()
  const back=page.locator('.workspace').getByRole('link',{name:'运行记录',exact:true})
  await back.click()
  await page.waitForURL(u=>u.pathname==='/flows/instances'&&u.searchParams.get('page')==='3')
  await count(1)
  assert.match(await row.first().innerText(),/最旧的航旅留档/)
  await paging.getByRole('button',{name:'上一页'}).click()
  await count(30)
  assert.match(await row.first().innerText(),/历史项目 31/)
  const search=page.getByRole('searchbox',{name:'查找标题、需求、模板或实例编号'})
  await search.fill('航旅留档')
  await page.waitForURL(url=>url.searchParams.get('q')==='航旅留档'&&!url.searchParams.has('page'))
  await count(1)
  assert.match(await row.first().innerText(),/最旧的航旅留档/)
  assert.deepEqual(list,['?view=list','?view=list'],'opening list twice, paging and typing never issue extra GETs')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await page.close()
 }
})
