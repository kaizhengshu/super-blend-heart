import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'
import {handToWorkflow,takeWorkflowRequest} from '../src/workflows/handoff.js'

test('融融只转交本条用户要求，消费一次，导航失败清空',async()=>{
  const history=[{role:'user',text:'第一条'},{role:'user',text:'第二条'},{role:'assistant',text:'不转发'}]
  const router={push:path=>assert.equal(path,'/flows/templates')}
  await handToWorkflow(router,'',history)
  assert.equal(takeWorkflowRequest(),'第二条')
  assert.equal(takeWorkflowRequest(),'')
  await assert.rejects(handToWorkflow({push:()=>true},'本次输入',history))
  assert.equal(takeWorkflowRequest(),'')
})

test('融融交接到公司模板提案，放弃不派工、不保存、不携带聊天上下文',async t=>{
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
  const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
  if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage({serviceWorkers:'block'})
  page.setDefaultTimeout(6500)
  const input='给此模板增加接口复核'
  const base={id:'handoff',source:'team',digest:'a'.repeat(64),name:'门店交付',version:3,
    steps:[{nodes:[{id:'plan',kind:'human',name:'方案确认'}]}]}
  const catalog=await host.api('/catalog')
  const writes=[]
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==host.url)return route.abort()
    if(url.pathname==='/api/v1/workflows/catalog')return route.fulfill({json:{...catalog,templates:[base],capabilities:{aiPropose:true}}})
    if(req.method()==='POST'&&url.pathname.startsWith('/api/v1/workflows/')){
      writes.push({path:url.pathname,body:req.postDataJSON()})
      if(!url.pathname.endsWith('/templates/propose'))return route.abort()
      return route.fulfill({json:{template:{...base,steps:[...base.steps,{nodes:[{id:'review',name:'接口复核',kind:'human'}]}]},
        changes:[],checks:[{ok:true,name:'结构校验'}],proposal:{id:'stub',trialToken:'stub',baseDigest:base.digest}}})
    }
    return route.continue()
  })
  const btn=name=>page.getByRole('button',{name,exact:true})
  await page.goto(host.url+'/agent/companion')
  await page.locator('.personal-composer textarea').fill(input)
  await btn('交给智能编排').click()
  await page.getByLabel('基于哪个模板').selectOption({index:1})
  assert.equal(page.url(),host.url+'/flows/templates')
  await btn('核对要求').click()
  assert.equal(await page.getByLabel('修改要求').inputValue(),input)
  assert.equal(writes.length,0)
  await btn('生成提案').click()
  await btn('覆盖当前草稿').waitFor()
  assert.equal(writes[0].body.instruction,input)
  for(const key of ['id','source','digest'])assert.equal(writes[0].body.template[key],base[key])
  if(process.env.BH_TEST_SHOTS)await page.screenshot({path:join(process.env.BH_TEST_SHOTS,'proposal.png')})
  await btn('稍后处理').click()
  await page.reload()
  await btn('新建个人模板').waitFor()
  assert.equal(await page.getByLabel('修改要求').count(),0)
  assert.deepEqual(writes.map(w=>w.path),['/api/v1/workflows/templates/propose'])
  assert.equal((await host.api('/runs')).runs.length,0)
})
