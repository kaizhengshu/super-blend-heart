import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('node conversation keeps keyboard composer focus while sending and after receipt',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 const id='wf-'+'c'.repeat(32), sessionId='ses_keyboard_fixture'
 const draft='请继续核对隔离的研发资料'
 const run={id,revision:3,status:'running',title:'合成节点会话',inputs:{requirement:'合成资料',systemIds:[]},
  template:{name:'隔离对话验证',steps:[{nodes:[{id:'qa',name:'验收',kind:'prompt'}]}]},
  nodes:{qa:{id:'qa',status:'running',attempt:1,history:[],execution:{sessionId}}},
  controls:{actions:[],nodes:{}},events:[],conflicts:[],schedules:[]}
 const url='/api/v1/workflows/runs/'+id
 for(const width of [320,390,1440]){
  const page=await browser.newPage({viewport:{width,height:720},reducedMotion:'reduce',isMobile:width<800,hasTouch:width<800})
  page.setDefaultTimeout(10000)
  let delivered=false
  const gate=Promise.withResolvers(), requests=[],errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>new URL(r.request().url()).origin===host.url?r.continue():r.abort())
  await page.route(host.url+url+'**',async r=>{
   const req=r.request(), path=new URL(req.url()).pathname
   if(path===url)return r.fulfill({json:{run}})
   if(path===url+'/sessions/qa')return r.fulfill({json:{status:'idle',canSend:true,canOpen:false,
    sessionIdentity:{id:sessionId,title:'隔离会话 · 验收 · 第 1 次',verifiedAt:'2026-12-18T17:00:00Z'},
    messages:delivered?[{id:'sent',role:'user',text:draft},{id:'reply',role:'assistant',text:'## 补充材料已核对'}]:[],
   }})
   if(path===url+'/sessions/qa/send'){
    requests.push(req.postDataJSON())
    await gate.promise
    delivered=true
    return r.fulfill({json:{id:'sent',status:'accepted'}})
   }
   return r.fallback()
  })
  try{
   await page.goto(host.url+'/flows/instances/'+id+'?tab=list&node=qa&inspect=session')
   const input=page.getByRole('textbox',{name:'发送到节点会话'})
   const modal=page.getByRole('dialog',{name:'发送到节点会话',exact:true})
   await input.fill(draft)
   await input.focus()
   await page.keyboard.press('Control+Enter')
   await modal.waitFor()
   await page.keyboard.press('Escape')
   await modal.waitFor({state:'hidden'})
   assert.equal(await input.inputValue(),draft)
   assert.ok(await input.evaluate(e=>e===document.activeElement))
   assert.deepEqual(requests,[])
   await page.keyboard.press('Control+Enter')
   const submit=modal.getByRole('button',{name:'确认发送',exact:true})
   await submit.focus()
   const outgoing=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/send'))
   await page.keyboard.press('Enter')
   await outgoing
   await modal.waitFor({state:'hidden'})
   assert.ok(await input.evaluate(e=>e===document.activeElement),'keyboard confirmation must return focus to the composer')
   assert.equal(await input.getAttribute('readonly'),'')
   await page.keyboard.insertText('不应放入正在提交的草稿')
   assert.equal(await input.inputValue(),draft)
   await page.keyboard.press('Control+Enter')
   assert.equal(await modal.count(),0)
   assert.equal(requests.length,1)
   assert.equal(requests[0].text,draft)
   assert.equal(requests[0].revision,3)
   assert.ok(requests[0].requestKey)
   gate.resolve()
   await page.getByText('已送达',{exact:true}).waitFor()
   await page.getByRole('heading',{name:'补充材料已核对',exact:true}).waitFor()
   assert.ok(await input.evaluate(e=>e===document.activeElement&&!e.readOnly),'receipt should leave the composer ready for the next message')
   assert.equal(await input.inputValue(),'')
   assert.deepEqual(errors,[])
  }finally{gate.resolve();await page.close()}
 }
})
