import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync} from 'node:fs'
import {createRequire} from 'node:module'
import {basename,join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'
import {createWorkflow} from '../../agentic-workflow/workflow/index.mjs'

// Exercise the BH shell on its private port. Bind only the instance requests
// to a second, clock-controlled workflow service with a disposable repository.
async function launch(dir,mode='mixed') {
  const started=[],commands=[]
  const adapter={
    checks:()=>({projects:!started.length,labels:{projects:'库存测试环境'}}),
    start({node}){
      started.push(node.id)
      if(node.id==='bill')throw Error('未收到回执')
      return {jobId:'job-'+node.id,runId:'run-'+node.id}
    },
    inspect:()=>({status:'running'}),
    syncSchedules:(_run,rows)=>rows.map(row=>mode==='sync'
      ? {...row,status:'conflict',externalWindow:'22:00-07:00',error:'定时设置与当前计划不一致'}
      : {...row,status:'synced'}),
  }
  const app=createWorkflow({state:join(dir,'state'),personal:join(dir,'personal'),team:join(dir,'team'),
    nodesDir:join(dir,'nodes'),output:join(dir,'output'),clock:()=>'2026-12-16T07:00:00.000Z',adapter})
  const task=(id,name)=>({id,name,kind:'prompt',prompt:'核对账单',window:'20:00-08:00'})
  const nodes=[task('api','订单核对'),{...task('stock','库存盘点'),requires:['projects']},task('bill','财务结算')]
  const steps=[{nodes},{nodes:[task('end','交付核验')]}]
  if(mode==='review')steps.unshift({nodes:[{id:'review',kind:'human',name:'方案评审'}]})
  const {template}=await app.request('POST','/templates',{template:{name:'日终对账',steps}})
  const body={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'核对三方账单差异'}}
  const {token}=await app.request('POST','/preview',body)
  // BH derives the instance ID from this key. If scenarios share it, their
  // browser route handlers overlap and an older poll can impersonate a fixture.
  const {run}=await app.request('POST','/runs',{...body,token,requestKey:'advance-'+basename(dir)})
  const path='/runs/'+run.id
  async function handle(route) {
    const req=route.request(),method=req.method()
    const body=method==='POST'?req.postDataJSON():{}
    if(method==='POST')commands.push(body)
    const target=new URL(req.url()).pathname.slice('/api/v1/workflows'.length)
    const result=await app.request(method,target,body)
    return route.fulfill({json:result})
  }
  return {path,id:run.id,handle,started,commands}
}

test('立即执行 · 三路受理、失去环境和回执未知，可逐项回到节点核实',async t=>{
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
  const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
  if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  for(const width of [1440,390]){
    const f=await launch(join(host.dir,'clock-'+width))
    const page=await browser.newPage({viewport:{width,height:width===390?844:940},serviceWorkers:'block',reducedMotion:'reduce'})
    page.setDefaultTimeout(10000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
    await page.route(host.url+'/api/v1/workflows'+f.path+'**',f.handle)
    const enter=id=>page.goto(host.url+'/flows/instances/'+id,{waitUntil:'domcontentloaded',timeout:20000})
    await enter(f.id)
    const btn=name=>page.getByRole('button',{name,exact:true})
    const shot=async key=>{
      if(process.env.BH_TEST_SHOTS)await page.screenshot({path:join(process.env.BH_TEST_SHOTS,key+'-'+width+'.png')})
    }
    await btn('立即执行 3 个节点').click()
    await page.getByText(/未收到派工确认/).first().waitFor()
    await shot('receipt')
    const receipt=page.getByRole('region',{name:'本次立即执行结果'})
    const text=await receipt.innerText()
    for(const pattern of [/新增受理\s*1/,/跳过\s*1/,/待核对\s*1/,/缺少运行条件：库存测试环境/,/未收到派工确认/])assert.match(text,pattern)
    assert.doesNotMatch(text,/交付核验/)
    assert.deepEqual(f.commands.map(c=>c.selected),[['api','stock','bill']])
    assert.deepEqual(f.started,['api','bill'])
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    for(const [id,name] of [['bill','财务结算'],['stock','库存盘点'],['api','订单核对']]){
      const row=receipt.getByRole('button',{name:new RegExp(name)})
      await row.focus()
      await row.press('Enter')
      await page.waitForURL(url=>url.searchParams.get('node')===id)
      await btn('收起节点详情').click()
      await page.waitForURL(url=>!url.searchParams.has('node'))
    }
    await btn('关闭执行结果').click()
    await receipt.waitFor({state:'detached'})
    const nextActions=page.getByRole('region',{name:'下一步处理'})
    await nextActions.getByText('执行结果待核实',{exact:true}).waitFor()
    assert.match(await nextActions.innerText(),/先查原跑次或部署单/)
    const resultCheck=nextActions.getByRole('button',{name:'刷新状态',exact:true})
    await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(f.path)&&r.request().method()==='GET'),resultCheck.click()])
    assert.equal(f.commands.length,1)
    await shot('待核实')
    await nextActions.getByRole('button',{name:/全部待处理/}).click()
    await nextActions.getByText(/库存测试环境/).waitFor()
    await shot('zero')
    await nextActions.getByRole('button',{name:/查看节点|暂不能提前.*库存测试环境/}).click()
    await page.waitForURL(url=>url.searchParams.get('node')==='stock')
    assert.equal(f.commands.length,1)
    const seen=new Set([f.id])
    const visit=async mode=>{
      const next=await launch(join(host.dir,mode+'-'+width),mode)
      assert.ok(!seen.has(next.id),'browser fixtures must use distinct BH instance IDs')
      seen.add(next.id)
      await page.route(host.url+'/api/v1/workflows'+next.path+'**',next.handle)
      await enter(next.id)
      return next
    }
    await visit('review')
    await nextActions.getByRole('button',{name:/查看确认事项|查看节点|暂不能提前.*方案评审.*确认/}).click()
    await page.waitForURL(url=>url.searchParams.get('node')==='review')
    await visit('sync')
    await nextActions.waitFor()
    const compareWindows=nextActions.getByRole('button',{name:'核对两处时段',exact:true}).first()
    const more=nextActions.getByRole('button',{name:/全部待处理/})
    // The primary node can repeat the conflict reason while the schedule
    // action belongs to a different, initially collapsed row.
    await compareWindows.or(more).first().waitFor()
    if(!await compareWindows.isVisible())await more.click()
    await nextActions.getByText('定时设置与当前计划不一致',{exact:false}).first().waitFor()
    assert.ok(await compareWindows.isEnabled())
    const single=await visit('single')
    await page.locator('[data-node-card="api"]').click()
    await btn('立即执行').click()
    await page.locator('[aria-label="本次立即执行结果"]').waitFor()
    if(width===390){
      await page.locator('dialog:modal').waitFor({state:'detached'})
      await receipt.locator('button:focus').waitFor()
    }else assert.ok(await btn('收起节点详情').isVisible())
    await shot('single-summary')
    assert.match(await receipt.innerText(),/新增受理\s*1/)
    await receipt.getByRole('button',{name:/本次立即执行/}).click()
    assert.match(await receipt.innerText(),/订单核对/)
    assert.doesNotMatch(await receipt.innerText(),/财务结算|库存盘点/)
    assert.equal(single.commands.length,1)
    assert.equal(single.commands[0].nodeId,'api')
    assert.deepEqual(single.started,['api'])
    await shot('single')
    assert.deepEqual(errors,[])
    await page.close()
  }
})
