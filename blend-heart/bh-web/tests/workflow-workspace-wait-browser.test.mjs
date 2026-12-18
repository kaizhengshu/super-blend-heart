import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('blocked node distinguishes GET refresh from POST retry; uncertain historical range exposes no write CTA',async t=>{
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const known='工作区正在写入，等待前一项完成'
 const unknown='历史写入范围待核实，暂停新写入；读取不受影响'
 for(const width of [1440,390]){
  let reason=known
  const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'})
  page.setDefaultTimeout(9000)
  const reqs=[],errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const id='wf-'+'b'.repeat(32)
  const run=()=>({id,status:'running',revision:1,inputs:{title:'隔离验收',requirement:'核对读与写入口',systemIds:[]},
    template:{name:'写入等待',steps:[{nodes:[{id:'dev',kind:'prompt',name:'开发试验'}]}]},
    nodes:{dev:{id:'dev',attempt:1,status:'blocked',reason}},controls:{actions:[],nodes:{dev:['change']}},
    events:[],conflicts:[],schedules:[{nodeId:'dev',status:'pending'}]})
  await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
  await page.route(host.url+'/api/v1/workflows/**',route=>{
   const req=route.request()
   const path=new URL(req.url()).pathname
   if(path.endsWith('/runs/'+id)||path.endsWith('/runs/'+id+'/tick')){
    reqs.push([req.method(),path])
    return route.fulfill({json:{run:run()}})
   }
   return route.fallback()
  })
  await page.goto(host.url+'/flows/instances/'+id+'?tab=list&node=dev')
  const dialog=page.locator('[data-node-inspector]')
  const refresh=dialog.getByRole('button',{name:'只刷新状态',exact:true})
  const tick=dialog.getByRole('button',{name:'重新检查并尝试启动',exact:true})
  await dialog.getByText(known,{exact:true}).waitFor()
  await refresh.waitFor()
  await tick.waitFor()
  const post=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/tick'))
  await tick.click()
  await post
  assert.equal(reqs.filter(([method])=>method==='POST').length,1)
  reason=unknown
  const read=page.waitForRequest(r=>{
   const url=new URL(r.url())
   return r.method()==='GET'&&url.origin===host.url&&url.pathname==='/api/v1/workflows/runs/'+id&&
    url.searchParams.get('view')==='detail'
  })
  await refresh.click()
  await read
  await dialog.getByText(unknown,{exact:true}).waitFor()
  assert.deepEqual(await dialog.locator('footer').getByRole('button').allTextContents(),['只刷新状态'])
  assert.equal(await tick.count(),0)
  assert.equal(await dialog.getByRole('button',{name:'重试同步',exact:true}).count(),0)
  assert.equal(reqs.filter(([method])=>method==='POST').length,1)
  assert.doesNotMatch(await dialog.innerText(),/\/workspace\/|worktree:v[0-9]|[a-f0-9]{64}/)
  assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1))
  assert.deepEqual(errors,[])
  if(width===390&&process.env.BH_TEST_SHOTS){
   const shots=process.env.BH_TEST_SHOTS
   await dialog.getByText(unknown,{exact:true}).screenshot({path:join(shots,'历史写入范围待核实-390.png')})
   await dialog.locator('footer').screenshot({path:join(shots,'只刷新历史范围状态-390.png')})
  }
  await page.close()
 }
})
