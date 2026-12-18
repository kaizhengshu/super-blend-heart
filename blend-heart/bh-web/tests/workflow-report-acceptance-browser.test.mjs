import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('real script report separates completion, proven program acceptance, and independent human sign-off',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const builtin=(await host.api('/catalog')).templates.find(v=>v.id==='05-verify-input')
 assert.ok(builtin)
 const index={id:'inputs',kind:'script',name:'生成资料索引',scriptId:'input-index',expected:'需求资料索引.md'}
 async function install(name,steps){
   return (await host.api('/templates',{template:{name,steps}})).template
 }
 const proved=await install('隔离程序验收证据',[{nodes:[{...index,documentRule:'markdown'}]}])
 const signed=await install('隔离人工确认记录',[{nodes:[index]},{nodes:[{
   id:'sign',kind:'human',name:'人工记录确认',checklist:['确认索引已出'],
 }]}])
 async function launch(template,key){
  const plan={source:template.source,templateId:template.id,digest:template.digest,
    inputs:{title:'隔离资料核对',requirement:'核对资料是否齐全\n- 列出已登记资料'}}
  const {token}=await host.api('/preview',plan)
  let {run}=await host.api('/runs',{...plan,token,requestKey:key})
  if(run.status!=='done')({run}=await host.api('/runs/'+run.id+'/tick',{}))
  if(template.id===signed.id){
    assert.equal(run.nodes.sign.review,'human')
    ;({run}=await host.api('/runs/'+run.id+'/commands',{type:'approve',nodeId:'sign',revision:run.revision,
      checked:['确认索引已出'],note:'仅确认索引留存，不另作业务验收。'}))
  }
  assert.equal(run.status,'done',run.nodes.inputs?.reason||run.nodes.sign?.reason||'流程未完成')
  assert.equal(run.nodes.inputs.receipt.outcome,'pass')
  return run
 }
 const [plain,verified,approved]=await Promise.all([
   launch(builtin,'report-no-gate'),launch(proved,'report-program-gate'),launch(signed,'report-human-record'),
 ])
 assert.equal(plain.nodes.inputs.receipt.program,undefined)
 assert.equal(verified.nodes.inputs.receipt.program?.status,'passed')
 assert.equal(verified.nodes.inputs.receipt.program?.rule,'markdown')
 assert.equal(approved.nodes.sign.approval.outcome,'approve')
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block',reducedMotion:'reduce'})
  page.setDefaultTimeout(10000)
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
  for(const [run,kind] of [[plain,'plain'],[verified,'verified'],[approved,'approval']]){
   await page.goto(host.url+'/flows/instances/'+run.id)
   await page.getByRole('button',{name:'查看流程报告',exact:true}).click()
   const report=page.locator('.run-report')
   await report.getByText('已完成',{exact:true}).waitFor()
   const pass=kind==='verified'
   const label=pass?'验收摘要':'执行摘要'
   const heading=report.getByRole('heading',{name:label,exact:true})
   await heading.waitFor()
   const row=report.locator('.report-block').filter({has:page.getByRole('heading',{name:label,exact:true})})
   assert.equal(await row.evaluate(x=>x.classList.contains('accepted')),pass)
   if(!pass){
    await row.getByText('未配置业务验收',{exact:true}).waitFor()
    assert.equal(await report.getByRole('heading',{name:'验收摘要',exact:true}).count(),0)
   }
   if(kind==='approval'){
    await report.getByRole('heading',{name:'签批与沿用',exact:true}).waitFor()
    await report.getByText('仅确认索引留存，不另作业务验收。',{exact:true}).waitFor()
   }
   assert.ok(await row.evaluate(element=>element.scrollWidth<=element.clientWidth+1))
   if(process.env.BH_TEST_SHOTS){
    const internal=row.getByRole('button').filter({hasText:pass||kind==='approval'?'生成资料索引':'核对需求资料'})
    const filename={plain:'执行摘要-不代表验收',verified:'验收摘要-程序已通过',approval:'人工签批并不替代验收'}[kind]
    await row.screenshot({path:join(process.env.BH_TEST_SHOTS,filename+'-'+width+'.png'),mask:[internal],maskColor:'#e9eef3',animations:'disabled'})
   }
  }
  assert.deepEqual(errors,[])
  await page.close()
 }
})
