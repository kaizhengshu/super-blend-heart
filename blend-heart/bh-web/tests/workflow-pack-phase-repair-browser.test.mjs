import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {appendFileSync,cpSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
test('390px: repair old output phase on a linked producer without replacing the subscription',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const alternate='isolated-implementation-pack'
 const reg=join(host.root,'packs',alternate)
 mkdirSync(reg,{recursive:true})
 writeFileSync(join(reg,'workflow.json'),JSON.stringify({version:1,stages:['design','test']}))
 appendFileSync(join(host.root,'registry','packs.yaml'),'\n  '+alternate+':\n    label: 合成实现测试 Pack\n    status: active\n')
 const catalog=await host.api('/catalog')
 const matt=catalog.packs.find(p=>p.id==='mattpocock'&&p.stages.includes('design'))
 const chat=catalog.packs.find(p=>p.id==='chat'&&p.stages.length===0)||catalog.packs.find(p=>p.stages.length===0)
 assert.ok(matt&&chat)
 assert.deepEqual(catalog.packs.find(p=>p.id===alternate)?.stages,['design','test'])
 const link={nodeId:'design',key:'design.spec',type:'artifact',kind:'topic'}
 const contract={key:link.key,kind:link.kind,relativePath:'design/contract.md'}
 const scenario=(pack,phase,name)=>({name,steps:[
  {nodes:[{id:'design',name:'方案节点',kind:'pack',packId:pack.id,prompt:'只用合成材料，按约定产物。',expected:'方案报告.md',artifactOutputs:[{...contract,...phase&&{phase}}]}]},
  {nodes:[{id:'accept',name:'订阅节点',kind:'prompt',prompt:'核对合成资料',expected:'签收.md',inputRefs:[link]}]},
 ]})
 const baseTemplate=scenario(matt,'design','移动端 Pack 阶段待修合成案例')
 const validated=await host.api('/templates/validate',{template:baseTemplate})
 assert.ok(validated.checks?.length&&validated.checks.every(c=>c.ok===true),JSON.stringify(validated.checks))
 const {template}=await host.api('/templates',{template:baseTemplate})
 const {template:stageTransfer}=await host.api('/templates',{template:scenario(matt,'implement','切其他多阶段 Pack 合成兼容')})
 const {template:single}=await host.api('/templates',{template:scenario(chat,undefined,'原本单阶段合成兼容')})
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 const errors=[],writes=[]
 const page=await browser.newPage({viewport:{width:390,height:780},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
 page.setDefaultTimeout(12000)
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',r=>{
  const req=r.request(),u=new URL(req.url())
  if(u.origin!==host.url)return r.abort()
  if(!['GET','HEAD'].includes(req.method()))writes.push(u.pathname)
  return r.continue()
 })
 const panel=page.locator('.node-settings')
 const output=panel.getByRole('region',{name:'产出与交接',exact:true})
 const pick=panel.getByLabel('研发 Pack',{exact:true})
 const phase=output.locator('label').filter({hasText:'产出阶段'}).locator('select')
 const close=line=>line.getByRole('button',{name:'关闭节点设置'})
 const open=async record=>{
  await page.goto(host.url+'/flows/templates')
  await page.locator('[data-template="'+record.id+'"]').getByRole('button',{name:'编辑模板',exact:true}).tap()
  if(!await panel.isVisible()) await page.locator('[data-node="design"]').tap()
 }
 async function validate(){
   const outcome=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/templates/validate')&&r.request().method()==='POST')
   await page.getByRole('button',{name:'校验',exact:true}).tap()
   const response=await outcome
   const draft=response.request().postDataJSON().template
   const source=draft.steps[0].nodes[0]
   assert.deepEqual(draft.steps[1].nodes[0].inputRefs,[link])
   const {phase:boundPhase,...rest}=source.artifactOutputs[0]
   assert.deepEqual(rest,contract)
   const result=await response.json()
   const info={status:response.status(),phase:boundPhase??null,ownPhase:Object.hasOwn(source.artifactOutputs[0],'phase'),checks:result.checks,error:result.message||result.error,passed:result.checks?.every(c=>c.ok===true)??false}
   return info
 }
 await open(template)
 assert.equal(await pick.inputValue(),matt.id)
 await phase.waitFor()
 await pick.selectOption(chat.id)
 assert.equal(await pick.inputValue(),chat.id)
 assert.equal(await output.getByRole('button',{name:'移除此交接项'}).isDisabled(),true)
 assert.equal(await phase.locator('option:checked').textContent(),'详细设计（当前不可用）')
 assert.equal(await phase.getByRole('option',{name:'节点完成时',exact:true}).count(),1)
 await close(panel).tap()
 await page.getByRole('button',{name:'校验',exact:true}).tap()
 await page.getByRole('alert').filter({hasText:'选择有效的产出阶段'}).waitFor()
 assert.deepEqual(writes,[],'invalid draft is blocked by frontend, independently check server')
 const rejectedByServer=await host.api('/templates/validate',{template:scenario(chat,'design',baseTemplate.name)},422)
 assert.match(JSON.stringify(rejectedByServer),/阶段不在已登记 Pack 流程内/)
 {
  if(!await panel.isVisible()) await page.locator('[data-node="design"]').tap()
  await output.getByText(/接收节点与交接标识保持不变/).waitFor()
  await phase.selectOption({label:'节点完成时'})
  await output.getByText('产出阶段：节点完成时',{exact:true}).waitFor()
  assert.equal(await output.getByRole('button',{name:'移除此交接项'}).isDisabled(),true)
  await close(panel).tap()
  const passed=await validate()
  assert.equal(passed.passed,true)
  assert.equal(passed.ownPhase,false)
  await page.getByText('隔离检查不派工，不会修改模板或启动流程。',{exact:true}).waitFor()
  await page.getByRole('button',{name:'返回草稿',exact:true}).tap()
 }
 await open(single)
 assert.equal(await pick.inputValue(),chat.id)
 assert.equal(await phase.count(),0)
 await close(panel).tap()
 const compat=await validate()
 assert.equal(compat.passed,true)
 assert.equal(compat.ownPhase,false)
 await page.getByRole('button',{name:'返回草稿',exact:true}).tap()
 await open(stageTransfer)
 await pick.selectOption(alternate)
 await phase.waitFor()
 assert.equal(await phase.locator('option:checked').textContent(),'代码实现（当前不可用）')
 assert.equal(await phase.getByRole('option',{name:'节点完成时',exact:true}).count(),0)
 await phase.selectOption('test')
 await close(panel).tap()
 const alternateResult=await validate()
 assert.equal(alternateResult.passed,true)
 assert.equal(alternateResult.phase,'test')
 assert.ok(writes.length>0&&writes.every(x=>x.endsWith('/templates/validate')))
 assert.deepEqual(errors,[])
 const runs=await host.api('/runs')
 assert.deepEqual(runs.runs,[])
})
