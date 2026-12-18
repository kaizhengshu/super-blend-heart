import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync,readFileSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('损坏实例不阻塞其他需求文档，产物中心提示缺件，修复后刷新复原',async t=>{
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const template=(await host.api('/catalog')).templates.find(v=>v.id==='05-verify-input')
 async function finish(requestId,requirement){
  const body={source:template.source,templateId:template.id,digest:template.digest,inputs:{requestId,requirement}}
  const {token}=await host.api('/preview',body)
  const {run}=await host.api('/runs',{...body,token,requestKey:requestId})
  const {run:closed}=await host.api('/runs/'+run.id+'/tick',{})
  assert.equal(closed.delivery.status,'published')
  return closed
 }
 const goodText='可以翻阅的真实隔离归档正文'
 const run=await finish('REQ-OK',goodText), other=await finish('REQ-OTHER','另一条仍有合法产物的需求')
 const material=run.nodes.inputs.receipt.artifacts[0], badId=other.id
 const bad=join(host.root,'control/superagent/workflows/instances',badId+'.json')
 const original=readFileSync(bad)
 const corrupt=()=>writeFileSync(bad,'{"synthetic fragment":')
 const partial=async()=>{
  const outputs=await host.api('/runs?view=outputs')
  assert.deepEqual(outputs.unavailable,[badId])
  assert.deepEqual(outputs.runs.map(x=>x.id),[run.id])
  assert.deepEqual((await host.api('/runs?view=list')).unavailable,[badId])
  await host.api('/runs',null,409)
  await host.api('/runs/'+badId,null,409)
  assert.ok((await host.api('/runs/'+run.id+'/artifacts/'+material.digest)).content.includes(goodText))
 }
 corrupt()
 await partial()
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:390,height:844}})
 page.setDefaultTimeout(12000)
 const writes=[],errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/v1/workflows')&&r.method()!=='GET')writes.push(r.method())})
 await page.route('**/*',r=>new URL(r.request().url()).origin===host.url?r.continue():r.abort())
 const banner=page.getByRole('status').filter({hasText:'1 条流程记录暂不可读，只显示可读取的产物'})
 await page.goto(host.url+'/flows/instances?tab=outputs',{waitUntil:'domcontentloaded'})
 await banner.waitFor()
 const row=id=>page.locator('[data-output][data-source-run="'+id+'"]')
 await row(run.id).waitFor()
 assert.equal(await row(other.id).count(),0)
 const [reader]=await Promise.all([
  page.waitForEvent('popup'),
  row(run.id).locator('..').getByRole('link',{name:'全屏查看 '+material.name,exact:true}).click()
 ])
 t.after(()=>reader.close())
 await reader.getByText(goodText,{exact:false}).first().waitFor()
 assert.equal(await page.getByText('synthetic fragment').count(),0)
 const refresh=async()=> {
  const response=page.waitForResponse(r=>new URL(r.url()).searchParams.get('view')==='outputs'&&
    new URL(r.url()).searchParams.has('known'))
  await page.getByRole('button',{name:'刷新产物',exact:true}).click()
  const result=await (await response).json()
  assert.match(result.version,/^[a-f0-9]{64}$/)
  assert.equal(result.unchanged,undefined)
  return result
 }
 writeFileSync(bad,original)
 const recovered=await refresh()
 assert.equal(recovered.unavailable,undefined)
 assert.equal(recovered.runs.length,2)
 await banner.waitFor({state:'detached'})
 await row(other.id).waitFor()
 corrupt()
 const damaged=await refresh()
 assert.deepEqual(damaged.unavailable,[badId])
 assert.notEqual(damaged.version,recovered.version)
 await banner.waitFor()
 await row(other.id).waitFor({state:'detached'})
 await row(run.id).waitFor()
 await partial()
 assert.deepEqual(writes,[])
 assert.deepEqual(errors,[])
})
