import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const runName='窄屏交接与会话验收'
const synthetic=Array.from({length:42},(_,i)=>({id:'line-'+i,role:i%2?'assistant':'user',text:'合成对话第 '+String(i+1).padStart(2,'0')+' 条，核对同一套研发材料，不包含真实内容。'}))
const goal='# 隔离输入\n\n'+Array.from({length:28},(_,i)=>'合成核对条目 '+(i+1)+'，说明来源和预期。').join('\n\n')
test('a retained handoff selection is re-authorized before it can display after tab return',{timeout:120000},async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'隔离窄屏验收模板',steps:[
  {nodes:[{id:'design',kind:'script',scriptId:'input-index',name:'整理设计交接',expected:'合成契约.md',artifactOutputs:[{key:'design.contract',kind:'report',relativePath:'合成契约.md'}]}]},
  {nodes:[{id:'qa',kind:'script',scriptId:'input-index',name:'业务验收',expected:'合成验收.md',manual:true,checklist:['核对固定输入版本'],
   inputRefs:[{nodeId:'design',key:'design.contract',type:'artifact',kind:'report'}]}]},
 ]}})
 const launch={source:template.source,templateId:template.id,digest:template.digest,inputs:{title:runName,requirement:goal}}
 const {token}=await host.api('/preview',launch)
 let {run}=await host.api('/runs',{...launch,token,requestKey:'narrow-node-walk'})
 for(let i=0;i<6&&run.nodes.qa?.status!=='review';i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.nodes.qa.status,'review',JSON.stringify(run.nodes.qa))
 assert.ok(run.nodes.qa.boundInputs?.some(r=>r.artifacts?.length))
 // The run and its immutable handoff are real isolated Console state. Only a
 // synthetic transcript/session identity stands in for an external model.
 const sessionId='ses_isolated_walk'
 const file=join(host.root,'control/superagent/workflows/instances',run.id+'.json')
 const state=JSON.parse(readFileSync(file,'utf8'))
 state.nodes.qa.execution={...state.nodes.qa.execution,sessionId}
 writeFileSync(file,JSON.stringify(state))
 const path='/flows/instances/'+run.id
 const server=await host.reboot()
 const browser=await chromium.launch({channel:'chrome'}); t.after(()=>browser.close())

 for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:760},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
  page.setDefaultTimeout(9000)
  const blockedDetail=Promise.withResolvers(),heldHandoff=Promise.withResolvers()
  let blockDetails=false,holdRead=false,reads=0,hidden=false
  const isolatedDoc=join(host.dir,'bh-output',run.inputs.requestId,'runs',run.id,'artifacts',run.nodes.design.receipt.artifacts[0].digest+'.md')
  const moved=isolatedDoc+'.isolated'
  const writes=[], errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url())
   if(u.origin!==server.url)return r.abort()
   if(!['GET','HEAD'].includes(req.method()))writes.push(u.pathname)
   if(blockDetails&&u.pathname==='/api/v1/workflows/runs/'+run.id){await blockedDetail.promise;return r.continue()}
   if(u.pathname.includes('/handoff/')){
    reads++
    if(holdRead)await heldHandoff.promise
   }
   if(u.pathname.endsWith('/sessions/qa'))return r.fulfill({json:{messages:synthetic,status:'idle',canSend:false,canOpen:false,
    sessionIdentity:{id:sessionId,title:'合成会话 · 阅读定位',verifiedAt:'2026-12-18T17:00:00Z'}}})
   return r.continue()
  })
  try{
   await page.goto(server.url+path+'?tab=list&node=qa&inspect=io')
   const drawer=page.locator('[data-node-inspector]'), received=drawer.locator('[data-received-handoff]')
   const doc=received.getByRole('heading',{name:'需求资料索引',exact:true})
   const panel=drawer.locator('.inspect-body')
   const req=()=>page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.includes('/handoff/'))
   const first=req()
   await received.getByRole('button',{name:'只读查看 合成契约.md'}).tap()
   assert.equal((await first).status(),200);await doc.waitFor()
   await panel.evaluate(e=>e.scrollTop=390)
   await drawer.getByRole('button',{name:'节点会话',exact:true}).tap()
   await drawer.getByText('合成会话 · 阅读定位',{exact:true}).waitFor()
   const stateBefore=readFileSync(file,'utf8')
   blockDetails=true
   renameSync(isolatedDoc,moved);hidden=true
   holdRead=true
   const returning=page.waitForRequest(r=>r.method()==='GET'&&new URL(r.url()).pathname.includes('/handoff/'),{timeout:3500}).catch(()=>null)
   await drawer.getByRole('button',{name:'输入与产物',exact:true}).tap()
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
   assert.equal(await doc.count(),0,'previously rendered body must not appear before re-authorizing the binding')
   assert.ok(await returning,'return must recheck the immutable source through a real GET')
   await received.getByRole('status').getByText('正在读取绑定版本…',{exact:true}).waitFor()
   const denied=req()
   holdRead=false;heldHandoff.resolve()
   assert.equal((await denied).status(),409)
   await received.getByRole('alert').getByText(/暂时无法读取绑定版本/).waitFor()
   assert.equal(await doc.count(),0)
   assert.equal(await panel.evaluate(e=>e.scrollTop),0)
   assert.equal(readFileSync(file,'utf8'),stateBefore,'run state and binding did not change')
   renameSync(moved,isolatedDoc);hidden=false
   const success=req()
   await received.getByRole('button',{name:'重新读取绑定版本',exact:true}).tap()
   assert.equal((await success).status(),200);await doc.waitFor()
   assert.equal(reads,3)
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
  }finally{
   if(hidden)renameSync(moved,isolatedDoc)
   blockedDetail.resolve();heldHandoff.resolve()
   await page.close()
  }
 }
})
