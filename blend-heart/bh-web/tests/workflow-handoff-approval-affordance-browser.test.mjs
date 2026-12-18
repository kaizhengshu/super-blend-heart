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
test('approval affordance follows current scoped handoff reads without submitting any command',{timeout:120000},async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'隔离窄屏验收模板',steps:[
  {nodes:[{id:'design',kind:'script',scriptId:'input-index',name:'整理设计交接',expected:'合成契约.md',artifactOutputs:[{key:'design.contract',kind:'report',relativePath:'合成契约.md'}]}]},
  {nodes:[{id:'proof',kind:'script',scriptId:'delivery',name:'整理复核交接',expected:'合成复核.md',artifactOutputs:[{key:'review.contract',kind:'report',relativePath:'合成复核.md'}]}]},
  {nodes:[{id:'qa',kind:'script',scriptId:'input-index',name:'业务验收',expected:'合成验收.md',manual:true,checklist:['核对固定输入版本'],
   inputRefs:[{nodeId:'design',key:'design.contract',type:'artifact',kind:'report'},{nodeId:'proof',key:'review.contract',type:'artifact',kind:'report'}]},
   {id:'other',kind:'human',name:'独立确认',prompt:'只核对合成事项'}]},
 ]}})
 const launch={source:template.source,templateId:template.id,digest:template.digest,inputs:{title:runName,requirement:goal}}
 const {token}=await host.api('/preview',launch)
 let {run}=await host.api('/runs',{...launch,token,requestKey:'narrow-node-walk'})
 for(let i=0;i<8&&(run.nodes.qa?.status!=='review'||run.nodes.other?.status!=='review');i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.nodes.qa.status,'review',JSON.stringify(run.nodes.qa))
 assert.ok(run.nodes.qa.boundInputs?.flatMap(r=>r.artifacts||[]).length>=2)
 assert.equal(run.nodes.other.status,'review')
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
  page.setDefaultTimeout(9500)
  const blockedDetail=Promise.withResolvers()
  let blockDetails=false,hold=null,timedOut=false
  const A=join(host.dir,'bh-output',run.inputs.requestId,'runs',run.id,'artifacts',run.nodes.design.receipt.artifacts[0].digest+'.md')
  const B=join(host.dir,'bh-output',run.inputs.requestId,'runs',run.id,'artifacts',run.nodes.proof.receipt.artifacts[0].digest+'.md')
  assert.notEqual(A,B)
  const missing=new Set(),writes=[],errors=[]
  const hide=p=>{renameSync(p,p+'.isolated');missing.add(p)}
  const restore=p=>{renameSync(p+'.isolated',p);missing.delete(p)}
  const raw=readFileSync(file,'utf8')
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url())
   if(u.origin!==server.url)return r.abort()
   if(!['GET','HEAD'].includes(req.method()))writes.push(u.pathname)
   if(blockDetails&&u.pathname==='/api/v1/workflows/runs/'+run.id){await blockedDetail.promise;return r.continue()}
   if(u.pathname.includes('/handoff/')){
    if(timedOut){timedOut=false;return r.abort('timedout')}
    if(hold)await hold.promise
   }
   if(u.pathname.endsWith('/sessions/qa'))return r.fulfill({json:{messages:synthetic,status:'idle',canSend:false,canOpen:false,
    sessionIdentity:{id:sessionId,title:'合成会话 · 阅读定位',verifiedAt:'2026-12-18T17:00:00Z'}}})
   return r.continue()
  })
  const isRequest=r=>r.method()==='GET'&&new URL(r.url()).pathname.includes('/handoff/')
  const response=()=>page.waitForResponse(r=>isRequest(r.request()))
  const drawer=page.locator('[data-node-inspector]'), received=drawer.locator('[data-received-handoff]')
  const readA=received.getByRole('button',{name:'只读查看 合成契约.md'})
  const readB=received.getByRole('button',{name:'只读查看 合成复核.md'})
  const io=drawer.getByRole('button',{name:'输入与产物',exact:true})
  const task=drawer.getByRole('button',{name:'任务详情',exact:true})
  const session=drawer.getByRole('button',{name:'节点会话',exact:true})
  const approve=drawer.getByRole('button',{name:'确认通过',exact:true})
  const reopen=received.getByRole('button',{name:'重新读取绑定版本',exact:true})
  const warning=received.getByRole('alert').getByText(/暂时无法读取绑定版本/)
  const hiddenDialog=()=>drawer.waitFor({state:'hidden'})
  const assertApproval=async enabled=>{await approve.waitFor();assert.equal(await approve.isEnabled(),enabled)}
  const qa=page.locator('[data-node-row="qa"]')
  try{
   await page.goto(server.url+path+'?tab=list&node=qa&inspect=io')
   await assertApproval(true)
   blockDetails=true
   // An actual interrupted request is not definitive evidence loss.
   timedOut=true
   await readA.tap();await warning.waitFor()
   await assertApproval(true)
   const first=response()
   await reopen.tap()
   assert.equal((await first).status(),200)
   await received.getByRole('heading',{name:'需求资料索引',exact:true}).waitFor()
   await session.tap()
   await drawer.getByText('合成会话 · 阅读定位',{exact:true}).waitFor()
   hide(A);hide(B)

   hold=Promise.withResolvers()
   const began=page.waitForRequest(isRequest), badA=response()
   await io.tap();await began
   await assertApproval(false)
   const waiting=drawer.getByRole('status').getByText('正在核对绑定文件，读取结束前不能确认。',{exact:true})
   await waiting.waitFor()
   const gate=hold;hold=null;gate.resolve()
   assert.equal((await badA).status(),409);await warning.waitFor()
   await assertApproval(false)
   assert.equal(await drawer.getByRole('button',{name:'退回修改',exact:true}).isEnabled(),true)
   const badB=response()
   await readB.tap();assert.equal((await badB).status(),409);await warning.waitFor()
   await assertApproval(false)

   await task.tap();await assertApproval(false)
   await page.keyboard.press('Escape');await hiddenDialog()
   const other=page.locator('[data-node-row="other"]')
   await other.focus();await page.keyboard.press('Enter')
   await assertApproval(true)
   await page.keyboard.press('Escape');await hiddenDialog()
   await qa.focus();await page.keyboard.press('Enter')
   await task.waitFor();await assertApproval(false)
   await io.tap()

   restore(A)
   const recoveredA=response();await readA.tap()
   assert.equal((await recoveredA).status(),200)
   await received.getByRole('heading',{name:'需求资料索引',exact:true}).waitFor()
   await assertApproval(false) // same node still has failed B
   restore(B)
   const recoveredB=response();await readB.tap()
   assert.equal((await recoveredB).status(),200)
   await received.locator('.doc-canvas').waitFor()
   await assertApproval(true)

   // Real server rejects the prior binding while the browser still holds
   // the same visible review, then can verify that exact identity again.
   const revoked=JSON.parse(raw)
   revoked.nodes.qa.binding.key='f'.repeat(64)
   writeFileSync(file,JSON.stringify(revoked))
   const denied=response()
   await readA.tap()
   assert.equal((await denied).status(),404);await warning.waitFor()
   await assertApproval(false)
   timedOut=true
   await reopen.tap()
   await warning.waitFor()
   await assertApproval(false) // a transient retry cannot erase known loss
   writeFileSync(file,raw)
   const verified=response()
   await reopen.tap()
   assert.equal((await verified).status(),200)
   await received.getByRole('heading',{name:'需求资料索引',exact:true}).waitFor()
   await assertApproval(true)
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
  }finally{
   for(const f of missing)restore(f)
   writeFileSync(file,raw);blockedDetail.resolve();hold?.resolve()
   await page.close()
  }
 }
})
