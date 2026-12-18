import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('scheduled transcript and workflow node share real browser message/Markdown/tools UI', async t=>{
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const batchId='run-shared-test-01', flowId='wf-'+'a'.repeat(32)
 const raw='[2026-12-18 20:40:00] [融融] 核对验收\n## 存档验证\n\n**历史原文**\n'
 const sse=[
   {rows:[{id:'question',role:'user',text:'请核对'},{id:'work',role:'agent',tools:'read:running\ninput: private-tool-value'}]},
   {rows:[{id:'work',role:'agent',text:'## 已核对',tools:'read:completed, bash:error\noutput: private-tool-value'}]},
 ].map(payload=>'data: '+JSON.stringify(payload)+'\n\n').join('')+'event: end\ndata: {"status":"success"}\n\n'
 const flow={id:flowId,revision:2,template:{name:'对话联调',steps:[{nodes:[{id:'qa',kind:'prompt',name:'验收'}]}]},
   inputs:{requirement:'对话联调',systemIds:[]},status:'done',nodes:{
    qa:{id:'qa',attempt:1,status:'done',history:[],execution:{sessionId:'ses_workflow'}}
   },controls:{actions:[],nodes:{}},events:[],conflicts:[],schedules:[]}
 const nativeTitle='BH 航旅 · 核对预付行李券抵扣上限和旧接口兼容性并回归历史订单支付退款金额与重复抵扣场景 · 验收 · 第 1 次'
 const sessionIdentity={id:'ses_workflow',title:nativeTitle,verifiedAt:'2026-12-18T08:40:00.000Z'}
 const messages=[{id:'prompt',role:'user',text:'请核对'},{id:'tool',role:'assistant',activity:true,text:'查阅文件完成'},
   {id:'reply',role:'assistant',text:'## 已核对'}]
 for(const width of [1440,390]){
   const running=width===1440
   const page=await browser.newPage({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'})
   page.setDefaultTimeout(6500)
   await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:host.url})
   const errors=[],writes=[]
   page.on('pageerror',error=>errors.push(error.message))
   await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
   await page.route(host.url+'/api/v1/**',route=>{
     const req=route.request()
     if(req.method()!=='GET')writes.push(req.method()+' '+new URL(req.url()).pathname)
     const p=new URL(req.url()).pathname
     if(p.endsWith('/batch/runs/'+batchId))return route.fulfill({json:{run:{id:batchId,status:running?'running':'success',sessionId:'ses_real_batch'},logTail:''}})
     if(p.endsWith('/batch/runs/'+batchId+'/log/stream'))return route.fulfill({contentType:'text/event-stream',body:': fixture\n\n'})
     if(p.endsWith('/agent/reports/'+batchId))return route.fulfill({json:{dialogue:{markdown:raw}}})
     if(p.endsWith('/batch/runs/'+batchId+'/agent-messages'))return route.fulfill({contentType:'text/event-stream',body:sse})
     if(p.endsWith('/workflows/runs/'+flowId))return route.fulfill({json:{run:flow}})
     if(p.endsWith('/workflows/runs/'+flowId+'/sessions/qa'))return route.fulfill({json:{messages,status:'idle',canSend:false,canOpen:false,sessionIdentity}})
     return route.fallback()
   })
   await page.goto(host.url+'/batch/runs/'+batchId)
   const archived=page.locator('[data-conversation-transcript]').first()
   await archived.getByRole('heading',{name:'存档验证'}).waitFor()
   await page.getByText('查看原始存档',{exact:true}).click()
   assert.equal(await page.getByLabel('原始对话存档').textContent(),raw)
   await page.getByRole('button',{name:running?'实时 Agent 回复':'查看 OpenCode 会话'}).click()
   const dialog=page.getByRole('dialog',{name:running?'实时 Agent 回复':'OpenCode 会话记录'})
   const scheduled=dialog.locator('[data-conversation-transcript]')
   await scheduled.getByRole('heading',{name:'已核对'}).waitFor()
   await dialog.getByText('本次读取已结束').waitFor()
   assert.equal(await scheduled.getByRole('heading',{name:'已核对'}).count(),1)
   assert.equal(await scheduled.getByRole('textbox').count(),0)
   const fold=scheduled.locator('summary').filter({hasText:'工具处理记录'})
   assert.equal(await fold.locator('..').getAttribute('open'),null)
   await fold.click()
   await scheduled.getByText('执行命令失败',{exact:true}).waitFor()
   assert.doesNotMatch(await scheduled.textContent(),/private-tool-value/)
   assert.deepEqual(writes,[])
   await page.goto(host.url+'/flows/instances/'+flowId+'?tab=list&node=qa&inspect=session')
   const workflow=page.locator('[data-node-inspector] [data-conversation-transcript]')
   await workflow.getByRole('heading',{name:'已核对'}).waitFor()
   const panel=page.locator('[data-node-inspector]')
   const copy=panel.getByRole('button',{name:'复制会话名'})
   const name=panel.getByText(nativeTitle,{exact:true})
   await name.waitFor()
   assert.equal(await name.getAttribute('title'),nativeTitle)
   if(width===390)assert.ok(await name.evaluate(el=>el.scrollWidth>el.clientWidth),'长标题应截断，不挤掉复制图标')
   const heading=panel.getByRole('heading',{name:'验收',exact:true})
   await heading.focus()
   assert.equal(await heading.evaluate(el=>getComputedStyle(el).outlineStyle),'none')
   assert.equal(await panel.locator('.session-bar').evaluate(el=>getComputedStyle(el).borderBottomWidth),'0px')
   await copy.focus()
   assert.ok(await copy.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none'),'保留键盘焦点')
   await heading.focus()
   if(width===390&&process.env.BH_TEST_SHOTS)await panel.screenshot({path:join(process.env.BH_TEST_SHOTS,'融核-会话名称栏.jpg'),type:'jpeg',quality:84,animations:'disabled'})
   assert.equal(await panel.getByText('ses_workflow',{exact:true}).count(),0)
   assert.ok((await panel.locator('.session-bar').boundingBox()).height<=49)
   await copy.click()
   await panel.getByText('已复制会话名称',{exact:true}).waitFor()
   assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),nativeTitle)
   const more=panel.getByRole('button',{name:'更多会话操作'})
   await more.click()
   await panel.getByText('ses_workflow',{exact:true}).waitFor()
   await panel.getByRole('button',{name:'复制 Session ID'}).click()
   await panel.getByText('已复制Session ID',{exact:true}).waitFor()
   assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'ses_workflow')
   await more.click()
   assert.equal(await panel.getByText('ses_workflow',{exact:true}).count(),0)
   await workflow.locator('summary').filter({hasText:'工具处理记录'}).click()
   await workflow.getByText('查阅文件完成',{exact:true}).waitFor()
   assert.deepEqual(errors,[])
   await page.close()
 }
})
