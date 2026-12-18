import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('keyboard selects Pack fixed contract and progress documents and opens the correct workbench',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const vars={BH_CONFIG_HOME:host.home,BLEND_HEART_USER_CONFIG:host.home}
 const previous=Object.fromEntries(Object.keys(vars).map(v=>[v,process.env[v]]))
 let topic
 try{
   Object.assign(process.env,vars)
   const {initTopic}=await import(pathToFileURL(join(host.root,'.opencode/lib/bh-topic-contract-lib.js')))
   topic=initTopic(host.root,{pack_id:'mattpocock',topic:'隔离键盘验收'})
 }finally{for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v}}
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const url=host.url+'/pack/topics/'+encodeURIComponent(topic.task_id)
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'})
  page.setDefaultTimeout(9000)
  const errors=[],writes=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',req=>{if(['POST','PUT','PATCH','DELETE'].includes(req.method()))writes.push(req.method())})
  await page.goto(url)
  const list=page.locator('.topic-seed-list')
  const progress=list.getByRole('button',{name:'topic-progress.md',exact:true})
  const contract=list.getByRole('button',{name:'task-topic.md',exact:true})
  await progress.focus()
  await page.keyboard.press('Tab')
  assert.ok(await contract.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none'))
  await page.keyboard.press('Enter')
  assert.equal(await contract.getAttribute('aria-pressed'),'true')
  assert.equal(await progress.getAttribute('aria-pressed'),'false')
  const link=page.getByRole('link',{name:'大窗查看编辑',exact:true})
  await link.waitFor()
  assert.equal(new URL(await link.getAttribute('href'),host.url).searchParams.get('path'),'task-topic.md')
  if(process.env.BH_TEST_SHOTS)await list.screenshot({path:join(process.env.BH_TEST_SHOTS,'Pack键盘已选契约-'+width+'.png'),animations:'disabled'})
  await link.focus()
  const opened=page.waitForEvent('popup')
  await page.keyboard.press('Enter')
  const doc=await opened
  await doc.getByRole('heading',{name:'task-topic.md',exact:true}).waitFor()
  await doc.close()
  await progress.focus()
  await page.keyboard.press('Space')
  assert.equal(await progress.getAttribute('aria-pressed'),'true')
  assert.equal(await contract.getAttribute('aria-pressed'),'false')
  await page.waitForFunction(()=>{const current=document.querySelector('.preview-actions a');return current&&new URL(current.href).searchParams.get('path')==='topic-progress.md'})
  assert.deepEqual(writes,[])
  assert.deepEqual(errors,[])
  await page.close()
 }
})
