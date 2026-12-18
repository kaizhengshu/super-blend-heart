import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('real Pack detail gives owned topics only the owning workflow route; ordinary Pack keeps scheduling',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const {template}=await host.api('/templates',{template:{name:'隔离归属验证',steps:[
   {nodes:[{id:'gate',kind:'human',name:'等待人工确认'}]},
   {nodes:[{id:'dev',kind:'pack',packId:'mattpocock',name:'Pack 研发',prompt:'隔离验证'}]},
 ]}})
 const launch={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'隔离验证 Pack 页面'}}
 const {token}=await host.api('/preview',launch)
 const {run}=await host.api('/runs',{...launch,token,requestKey:'isolated-ownership-smoke'})
 assert.equal(run.nodes.gate.review,'human')
 const homeEnv={BH_CONFIG_HOME:host.home,BLEND_HEART_USER_CONFIG:host.home}
 const previous=Object.fromEntries(Object.keys(homeEnv).map(key=>[key,process.env[key]]))
 let owned,plain,partial
 try{
   Object.assign(process.env,homeEnv)
   const topics=await import(pathToFileURL(join(host.root,'.opencode/lib/bh-topic-contract-lib.js')))
   const init=(topic,workflow)=>topics.initTopic(host.root,{pack_id:'mattpocock',topic,workflow})
   owned=init('流程归属示例',{missionId:run.id,nodeId:'dev'})
   plain=init('普通研发示例')
   partial=init('待核对归属示例',{missionId:run.id})
 }finally{
   for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value}
 }
 const url=(topic)=>'/pack/topics/'+encodeURIComponent(topic.task_id)
 const getTopic=(topic)=>host.http('/api/v1'+url(topic))
 assert.deepEqual((await getTopic(owned)).workflow,{missionId:run.id,nodeId:'dev'})
 assert.equal((await getTopic(plain)).workflow,undefined)
 const unresolved=await getTopic(partial)
 assert.equal(unresolved.workflow,undefined)
 assert.equal(unresolved.contract.workflow_id,run.id)
 const {createRunRecord}=await import(pathToFileURL(join(host.root,'.opencode/lib/bh-batch-runs-lib.js')))
 const blockedReason='该研发题由流程编排管理，请从所属流程处理，不允许用普通定时续跑。'
 const blocked=createRunRecord(host.root,{jobId:'legacy-owned-cron',topicId:owned.task_id,kind:'workflow',
   trigger:'cron',status:'workflow_owned',message:blockedReason})
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block',reducedMotion:'reduce'})
  page.setDefaultTimeout(12000)
  const errors=[],writes=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',req=>{if(['POST','PUT','PATCH','DELETE'].includes(req.method()))writes.push(new URL(req.url()).pathname)})
  await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
  await page.goto(host.url+url(owned))
  await page.getByText('流程管理',{exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:/加入定时|查看定时/}).count(),0)
  const link=page.getByRole('link',{name:'查看所属实例',exact:true})
  const target='/flows/instances/'+run.id+'?tab=list&node=dev'
  assert.equal(await link.getAttribute('href'),target)
  const actions=page.locator('.topic-hero-actions')
  assert.ok(await actions.evaluate(x=>x.scrollWidth<=x.clientWidth+1))
  if(process.env.BH_TEST_SHOTS)await actions.screenshot({path:join(process.env.BH_TEST_SHOTS,'Pack流程归属-'+width+'.png'),animations:'disabled'})
  await link.focus()
  await page.keyboard.press('Enter')
  await page.waitForURL(host.url+target)
  await page.goto(host.url+url(partial))
  await page.getByText('归属待核实',{exact:true}).waitFor()
  assert.equal(await page.getByRole('link',{name:'查看所属实例'}).count(),0)
  assert.equal(await page.getByRole('button',{name:/加入定时|查看定时/}).count(),0)
  await page.goto(host.url+url(plain))
  await page.getByRole('button',{name:'加入定时',exact:true}).click()
  await page.waitForURL(u=>u.pathname==='/batch/jobs/new'&&u.searchParams.get('enrollTopic')===plain.task_id)
  assert.equal(await page.getByText('流程管理',{exact:true}).count(),0)
  await page.goto(host.url+'/batch/runs/'+blocked.id)
  await page.getByText('已拦截（未派工）',{exact:true}).waitFor()
  const explanation=page.getByRole('alert').filter({hasText:blockedReason})
  await explanation.waitFor()
  assert.equal(await explanation.getByRole('link',{name:'查看研发任务',exact:true}).getAttribute('href'),url(owned))
  assert.deepEqual(errors,[])
  assert.deepEqual(writes,[])
  await page.close()
 }
})
