import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('流程实例画布的可见动效与执行证据对应，并尊重减少动态设置',async t=>{
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const steps=['接收需求','执行研发','发布交付'].map((name,i)=>({nodes:[{id:'n'+i,name,kind:'prompt',prompt:name}]}))
 const {template}=await host.api('/templates',{template:{name:'研发流程',steps}})
 const body={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'实现报表导出'}}
 const {token}=await host.api('/preview',body)
 const {run}=await host.api('/runs',{...body,token,requestKey:'graph-motion'})
 for(const [reducedMotion,width] of [['no-preference',1440],['reduce',390]]){
  const page=await browser.newPage({viewport:{width,height:width===390?844:940},reducedMotion,serviceWorkers:'block'})
  page.setDefaultTimeout(6000)
  const errs=[]
  page.on('pageerror',e=>errs.push(e.message))
  const snapshot=structuredClone(run)
  snapshot.status='running'
  snapshot.nodes.n0.status='done'
  const setActive=(status,stage)=>{snapshot.nodes.n1={...snapshot.nodes.n1,status,execution:{stage,runId:'confirmed-run'},...(status==='review'&&{review:'human'})}}
  setActive('running','running')
  snapshot.nodes.n2.status='pending'
  const url=host.url+'/flows/instances/'+run.id
  await page.route(url=>url.origin===host.url&&url.pathname==='/api/v1/workflows/runs/'+run.id,route=>route.fulfill({json:{run:snapshot}}))
  await page.goto(url)
  const node=id=>page.locator('[data-node-card="'+id+'"]')
  const edge=id=>page.locator('path[data-edge-to="'+id+'"]')
  const css=(locator,p)=>locator.evaluate((el,key)=>getComputedStyle(el)[key],p)
  const beacon=node('n1').locator('.run-beacon')
  await beacon.waitFor()
  assert.equal(await node('n2').locator('.run-beacon').count(),0)
  assert.equal(await edge('n1').getAttribute('class'),'live')
  assert.notEqual(await edge('n2').getAttribute('class'),'live')
  const reduce=reducedMotion==='reduce'
  assert.equal(await css(beacon,'animationName')==='none',reduce)
  assert.equal(await css(edge('n1'),'animationName')==='none',reduce)
  assert.equal(await css(node('n1'),'transitionProperty')==='none',reduce)
  if(!reduce)assert.equal(await css(edge('n1'),'animationIterationCount'),'2')
  if(process.env.BH_TEST_SHOTS)await page.screenshot({path:join(process.env.BH_TEST_SHOTS,'graph-running-'+width+'.png')})
  // Normal poll updates the mounted graph in place, without reloading the document.
  setActive('running','queued')
  await beacon.waitFor({state:'detached',timeout:8000})
  assert.notEqual(await edge('n1').getAttribute('class'),'live')
  setActive('review','running')
  await node('n1').getByText('待确认',{exact:true}).waitFor({timeout:8000})
  assert.equal(await node('n1').locator('.run-beacon').count(),0)
  assert.notEqual(await edge('n1').getAttribute('class'),'live')
  if(process.env.BH_TEST_SHOTS)await page.screenshot({path:join(process.env.BH_TEST_SHOTS,'graph-review-'+width+'.png')})
  assert.deepEqual(errs,[])
  await page.close()
 }
})
