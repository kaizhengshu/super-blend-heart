import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('Pack editor accepts a newer mobile file selection while an earlier file is still downloading',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const env={BH_CONFIG_HOME:host.home,BLEND_HEART_USER_CONFIG:host.home}
 const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]))
 let topic
 try{
  Object.assign(process.env,env)
  const api=await import(pathToFileURL(join(host.root,'.opencode/lib/bh-topic-contract-lib.js')))
  topic=api.initTopic(host.root,{pack_id:'mattpocock',topic:'隔离编辑器切换'})
 }finally{
  for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v
 }
 const first='一-合成初始.md', delayed='二-慢读正文.md', latest='三-最新选择.md', missing='四-读取异常.md'
 writeFileSync(join(topic.dir,first),'# 合成初始文档\n刚打开。')
 writeFileSync(join(topic.dir,delayed),'# 慢读合成文档\n较早选择。')
 writeFileSync(join(topic.dir,latest),'# 最新所选文档\n最后选择。')
 const missingPath=join(topic.dir,missing)
 writeFileSync(missingPath,'# 合成待隐藏文件')
 let hidden=false
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:390,height:760},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
 t.after(()=>page.close())
 page.setDefaultTimeout(9000)
 const release=Promise.withResolvers(),pending=Promise.withResolvers(), writes=[],reads=[],err=[]
 const fileUrl=u=>new URL(u).pathname.endsWith('/files/content')
 const want=(u,name)=>fileUrl(u)&&new URL(u).searchParams.get('path')===name
 let hold=true
 page.on('pageerror',e=>err.push(e.message))
 await page.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url())
  if(u.origin!==host.url)return r.abort()
  if(!['GET','HEAD'].includes(req.method()))writes.push(u.pathname)
  if(req.method()==='GET'&&fileUrl(req.url()))reads.push(u.searchParams.get('path'))
  if(hold&&want(req.url(),delayed)){
   pending.resolve()
   await release.promise
  }
  return r.continue()
 })
 async function openDirectory(){
  const button=page.getByRole('button',{name:'文件',exact:true})
  if(await button.getAttribute('aria-pressed')!=='true')await button.tap()
 }
 const select=name=>page.locator('.tme-file-tree').getByText(name,{exact:true}).tap()
 const location=()=>page.evaluate(()=>new URL(window.location.href).searchParams.get('path'))
 const heading=name=>page.getByRole('heading',{name,exact:true})
 try{
  await page.goto(host.url+'/pack/topics/'+encodeURIComponent(topic.task_id)+'/editor?'+new URLSearchParams({path:first,root:'output'}))
  await heading('合成初始文档').waitFor()
  await openDirectory();await select(delayed);await pending.promise
  await openDirectory()
  const newest=page.waitForResponse(r=>r.request().method()==='GET'&&want(r.url(),latest),{timeout:3500}).catch(()=>null)
  await select(latest)
  assert.equal((await newest)?.status(),200,'a newer file choice must start a real GET while the previous one is loading')
  await heading('最新所选文档').waitFor()
  assert.equal(await location(),latest)
  const earlier=page.waitForResponse(r=>r.request().method()==='GET'&&want(r.url(),delayed))
  hold=false;release.resolve()
  const response=await earlier
  assert.equal(response.status(),200);await response.finished()
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await heading('慢读合成文档').count(),0)
  assert.equal(await location(),latest)
  assert.equal(await heading('最新所选文档').isVisible(),true)
  await page.goBack()
  await heading('慢读合成文档').waitFor()
  assert.equal(await location(),delayed)

  await openDirectory();await select(latest)
  await heading('最新所选文档').waitFor()
  await page.getByRole('button',{name:'编辑',exact:true}).tap()
  const editor=page.getByRole('textbox',{name:'研发任务文件正文'})
  const draft='# 应保留的最新草稿'
  await editor.fill(draft)
  await openDirectory();await select(missing)
  const confirm=page.locator('.el-message-box').filter({hasText:'有未保存的修改'})
  await confirm.waitFor()
  await page.keyboard.press('Escape')
  await confirm.waitFor({state:'hidden'})
  assert.equal(await location(),latest)
  assert.equal(await editor.inputValue(),draft)
  assert.equal(reads.filter(x=>x===missing).length,0)

  // Same selection is permitted only after the existing explicit decision.
  renameSync(missingPath,missingPath+'.isolated');hidden=true
  await select(missing)
  await confirm.waitFor()
  const failed=page.waitForResponse(r=>r.request().method()==='GET'&&want(r.url(),missing))
  await confirm.getByRole('button',{name:'放弃修改',exact:true}).tap()
  assert.ok((await failed).status()>=400)
  await page.locator('.el-alert--error').waitFor()
  assert.equal(await location(),missing)
  assert.equal(await heading('最新所选文档').count(),0)
  assert.equal(await heading('合成待隐藏文件').count(),0)
  assert.equal(reads.filter(x=>x===missing).length,1)
  assert.deepEqual(writes,[]);assert.deepEqual(err,[])
 }finally{
  hold=false;release.resolve()
  if(hidden)renameSync(missingPath+'.isolated',missingPath)
 }
})
