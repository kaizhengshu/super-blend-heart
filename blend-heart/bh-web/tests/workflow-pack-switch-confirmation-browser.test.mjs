import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {appendFileSync,cpSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('moving to a single-stage Pack cannot silently remove mobile node approval settings',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 // Real installed extension metadata in the disposable Console, never a forged catalog response.
 const alternate='isolated-staged-check'
 const local=join(host.root,'packs',alternate)
 mkdirSync(local,{recursive:true})
 writeFileSync(join(local,'workflow.json'),JSON.stringify({version:1,stages:['design','test']}))
 appendFileSync(join(host.root,'registry','packs.yaml'),'\n  '+alternate+':\n    label: 合成双阶段 Pack\n    status: active\n')
 const catalog=await host.api('/catalog')
 const staged=catalog.packs.find(p=>p.id==='mattpocock'&&p.stages.includes('design'))
 const single=catalog.packs.find(p=>p.id==='chat'&&!p.stages.length)
 assert.ok(staged&&single)
 assert.ok(catalog.packs.find(p=>p.id===alternate)?.stages.includes('design'))
 assert.ok(catalog.capabilities.designGate)

 const {template}=await host.api('/templates',{template:{name:'移动节点交接保护',steps:[
  {nodes:[{id:'seed',kind:'prompt',name:'整理需求',prompt:'合成资料',expected:'需求资料.md',
    artifactOutputs:[{key:'requirements',kind:'report',relativePath:'需求资料.md'}]}]},
  {nodes:[{id:'build',kind:'pack',name:'研发方案',prompt:'核对合成资料',expected:'研发报告.md',packId:staged.id,
    inputRefs:[{nodeId:'seed',key:'requirements',type:'artifact',kind:'report'}]}]},
 ]}})

 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:720},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
  page.setDefaultTimeout(9000)
  const writes=[],errors=[]
  await page.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   if(url.origin!==host.url)return r.abort()
   if(!['GET','HEAD'].includes(req.method()))writes.push(url.pathname)
   return r.continue()
  })
  page.on('pageerror',e=>errors.push(e.message))
  const panel=page.locator('.node-settings')
  const picker=panel.getByLabel('研发 Pack',{exact:true})
  const gate=panel.getByRole('checkbox',{name:'详细设计后暂停确认'})
  const list=panel.getByRole('textbox',{name:'核对清单'})
  const ai=panel.getByRole('checkbox',{name:'允许 AI 代批'})
  const confirmation=page.getByRole('dialog',{name:'切换研发 Pack',exact:true})
  const draft='核验原件版本\n人工确认方案'
  const follow=panel.getByRole('region',{name:'输入与资料',exact:true}).getByText(/整理需求 · 需求资料.md/)
  async function preserved(id){
   assert.equal(await picker.inputValue(),id)
   assert.equal(await gate.isChecked(),true)
   assert.equal(await list.inputValue(),draft)
   assert.equal(await ai.isChecked(),true)
   await follow.waitFor()
  }
  try{
   await page.goto(host.url+'/flows/templates')
   await page.locator('[data-template="'+template.id+'"]').getByRole('button',{name:'编辑模板',exact:true}).tap()
   await page.locator('[data-node="build"]').tap()
   await gate.check(); await list.fill(draft);await ai.check()
   await picker.selectOption(single.id)
   assert.equal(await confirmation.count(),1,'cannot silently remove prior Pack approval settings')
   const cancel=confirmation.getByRole('button',{name:'取消',exact:true})
   await cancel.waitFor()
   assert.ok(await cancel.evaluate(e=>document.activeElement===e))
   assert.match(await confirmation.innerText(),/闲聊小改.*详细设计阶段.*详细设计后暂停确认、核对清单、允许 AI 代批/s)
   if(process.env.BH_TEST_SHOTS)await confirmation.screenshot({path:join(process.env.BH_TEST_SHOTS,'确认切换Pack-'+width+'.png')})
   await page.keyboard.press('Escape')
   await confirmation.waitFor({state:'hidden'})
   await preserved(staged.id)
   await picker.selectOption(single.id)
   await confirmation.getByRole('button',{name:'关闭',exact:true}).tap()
   await confirmation.waitFor({state:'hidden'})
   await preserved(staged.id)
   await picker.selectOption(single.id)
   await confirmation.getByRole('button',{name:'取消',exact:true}).tap()
   await confirmation.waitFor({state:'hidden'})
   await preserved(staged.id)
   // Both installed Pack manifests declare design; no settings would be lost.
   await picker.selectOption(alternate)
   assert.equal(await confirmation.count(),0)
   await preserved(alternate)
   await picker.selectOption(staged.id)
   assert.equal(await confirmation.count(),0)
   await preserved(staged.id)
   await picker.selectOption(single.id)
   await confirmation.getByRole('button',{name:'确认切换',exact:true}).tap()
   await confirmation.waitFor({state:'hidden'})
   assert.equal(await picker.inputValue(),single.id)
   assert.equal(await gate.count(),0)
   await follow.waitFor()
   await picker.selectOption(staged.id)
   assert.equal(await confirmation.count(),0)
   assert.equal(await gate.isChecked(),false)
   assert.equal(await list.count(),0)
   assert.equal(await ai.count(),0)

   // Independent end-of-execution approval is not removed by a Pack switch.
   await panel.getByText('复核与确认',{exact:true}).tap()
   const manual=panel.getByRole('checkbox',{name:'执行后需要确认'})
   await manual.check(); await list.fill(draft);await ai.check()
   await picker.selectOption(single.id)
   assert.equal(await confirmation.count(),0)
   assert.equal(await manual.isChecked(),true)
   assert.equal(await list.inputValue(),draft)
   assert.equal(await ai.isChecked(),true)
   await follow.waitFor()
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
  }finally{await page.close()}
 }
})
