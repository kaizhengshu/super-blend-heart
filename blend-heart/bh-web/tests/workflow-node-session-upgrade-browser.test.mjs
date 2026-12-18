import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
const key='wf-'+'b'.repeat(32), url='/api/v1/workflows/runs/'+key
const token='ses_synthetic_current'
const run={id:key,revision:5,status:'running',title:'隔离节点会话验收',inputs:{requirement:'合成会话资料',systemIds:[]},
 template:{name:'隔离升级核对',steps:[{nodes:[{id:'qa',name:'验收',kind:'prompt'}]}]},
 nodes:{qa:{id:'qa',status:'running',attempt:2,history:[{id:'qa',status:'done',attempt:1,execution:{sessionId:'ses_synthetic_historical'}}],execution:{sessionId:token}}},
 controls:{actions:[],nodes:{}},events:[],conflicts:[],schedules:[]}
const phrase='隔离发送文本：请核对合成材料。'
const receiptId='accepted-id'
test('automatic version refresh protects drafts and unreconciled receipts in a visible node conversation',{timeout:180000},async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 for(const scenario of ['draft','confirmation','pending','accepted','unknown','delivered','idle','history']){
  const width=['accepted','unknown','history'].includes(scenario)?390:320
  const page=await browser.newPage({viewport:{width,height:760},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
  page.setDefaultTimeout(9000)
  const scenarioDraft=phrase+' '+scenario
  let version=1, echoed=false
  const postGate=Promise.withResolvers(), requests=[],errors=[]
  let beforeCheck=0
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===host.url?r.continue():r.abort())
  await page.route(host.url+'/api/v1/**',async r=>{
   const request=r.request(),u=new URL(request.url()),p=u.pathname
   if(p==='/api/v1/base-update/status'){
    beforeCheck++
    return r.fulfill({json:{currentVersion:'v'+version,installedVersion:'v'+version}})
   }
   if(p===url)return r.fulfill({json:{run}})
   if(p===url+'/sessions/qa'){
    const old=u.searchParams.has('attempt')
    const messages=echoed?[{id:echoed==='wrong'?'unrelated-message-id':receiptId,role:'user',text:scenarioDraft},{id:'answer',role:'assistant',text:'已核对隔离送达'}]:[]
    return r.fulfill({json:{status:'idle',canSend:!old,canOpen:false,messages,
     sessionIdentity:{id:old?'ses_synthetic_historical':token,title:old?'合成历史记录':'隔离验收会话',verifiedAt:'2026-12-18T17:00:00Z'}}})
   }
   if(p===url+'/sessions/qa/send'){
    requests.push(request.postDataJSON())
    if(scenario==='pending')await postGate.promise
    const status=scenario==='unknown'?'unknown':'accepted'
    try{return await r.fulfill({json:{id:receiptId,status,message:status==='unknown'?'合成回执待核对':''}})}catch(e){
     // The red build can navigate away with a request still in flight.
     if(scenario!=='pending')throw e
     return
    }
   }
   if(request.method()!=='GET')requests.push({unexpected:p})
   return r.fallback()
  })
  await page.clock.install()
  const target='/flows/instances/'+key+'?tab=list&node=qa&inspect=session'+(scenario==='history'?'&attempt=1':'')
  const panel=page.locator('[data-node-inspector]'), input=panel.getByRole('textbox',{name:'发送到节点会话'})
  const confirm=page.getByRole('dialog',{name:'发送到节点会话',exact:true})
  const notice=page.locator('.bh-upgrade-notice')
  const accepted=panel.getByText('已受理，送达待核对',{exact:true})
  const unknown=panel.getByText('结果待核对，请勿重复操作',{exact:true})
  const delivered=panel.getByText('已送达',{exact:true})
  const actual=()=>page.evaluate(()=>location.search)
  async function waitReload(){await page.waitForURL(u=>u.searchParams.has('_t')); assert.ok((await actual()).includes('inspect=session'))}
  async function waitBoth(){
   return Promise.race([
    page.waitForURL(u=>u.searchParams.has('_t')).then(()=> 'reload'),
    notice.waitFor().then(()=> 'defer'),
   ])
  }
  try{
   await page.goto(host.url+target,{waitUntil:'domcontentloaded'})
   await panel.getByText(scenario==='history'?'合成历史记录':'隔离验收会话',{exact:true}).waitFor()
   assert.ok(beforeCheck>=1)
   if(scenario==='history')assert.equal(await input.count(),0)
   else await input.waitFor()
   if(!['idle','history'].includes(scenario))await input.fill(scenarioDraft)
   if(!['idle','history','draft'].includes(scenario)){
    await input.focus()
    await page.keyboard.press('Control+Enter')
    const send=confirm.getByRole('button',{name:'确认发送',exact:true})
    await send.waitFor()
    if(scenario!=='confirmation'){
     const req=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/send'))
     await send.click(); await req; await confirm.waitFor({state:'hidden'})
     if(scenario==='pending')assert.equal(await input.getAttribute('readonly'),'')
     else if(scenario==='unknown')await unknown.waitFor()
     else{
      await accepted.waitFor()
      if(scenario==='delivered'){echoed=true;await page.clock.fastForward(2000);await delivered.waitFor()}
     }
    }
   }
   const guarded=['draft','confirmation','pending','accepted','unknown'].includes(scenario)
   const next=waitBoth()
   version=2
   await page.clock.fastForward(22000)
   const observed=await next
   assert.equal(observed,guarded?'defer':'reload',scenario+': guard only unfinished work and unverified receipts')
   if(observed==='reload'){
    await waitReload()
    if(scenario!=='history'){
     await input.waitFor()
     assert.equal(await input.inputValue(),'')
    }
    assert.equal(await confirm.count(),0)
    assert.equal(await accepted.count(),0)
    assert.equal(await unknown.count(),0)
   }else{
    assert.ok(!(await actual()).includes('_t='))
    if(['draft','confirmation','pending','unknown'].includes(scenario))assert.equal(await input.inputValue(),scenarioDraft)
    if(scenario==='confirmation'){
     assert.ok(await confirm.isVisible())
     await confirm.getByRole('button',{name:'取消',exact:true}).click()
     // Dismissing confirmation does not clear the draft or permit automatic reload.
     assert.ok(!(await actual()).includes('_t='))
     await input.fill('')
    }
    if(scenario==='draft')await input.fill('')
    if(scenario==='pending'){postGate.resolve();await accepted.waitFor()}
    if(scenario==='accepted'){
     await accepted.waitFor()
     // The same text under a previous/unrelated message id is not a delivery receipt.
     echoed='wrong'
     await page.clock.fastForward(22000)
     assert.ok(!(await actual()).includes('_t='))
     await accepted.waitFor()
    }
    if(scenario==='unknown'){
     await unknown.waitFor()
     assert.equal(await panel.getByRole('button',{name:'发送消息',exact:true}).isDisabled(),true)
    }
    if(['pending','accepted','unknown'].includes(scenario)){
     echoed=true;await page.clock.fastForward(2000);await delivered.waitFor()
    }
    const nav=waitReload()
    await page.clock.fastForward(22000)
    await nav
   }
   const expectedPosts=['pending','accepted','unknown','delivered'].includes(scenario)?1:0
   assert.equal(requests.length,expectedPosts)
   if(expectedPosts)assert.equal(requests[0].text,scenarioDraft)
   assert.deepEqual(errors,[])

  }finally{postGate.resolve();await page.close()}
 }
})
