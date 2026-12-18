import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('automatic base-version refresh keeps the exact document, attempt, filters and fragment',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const {template}=await host.api('/templates',{template:{name:'升级刷新隔离验收',steps:[{nodes:[{
   id:'doc',kind:'script',scriptId:'input-index',name:'资料核对',expected:'验收正文.md'
 }]}]}})
 const launch={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'核对固定的隔离研发文档'}}
 const {token}=await host.api('/preview',launch)
 let {run}=await host.api('/runs',{...launch,token,requestKey:'stay-on-same-document'})
 for(let i=0;i<4&&run.status==='running';i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.status,'done')
 const state=run.nodes.doc, f=state.receipt.artifacts[0]
 const selection=['doc',state.attempt,state.phase||'',f.digest,0].join(':')
 const page=await browser.newPage({viewport:{width:390,height:850}})
 page.setDefaultTimeout(14000)
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 await page.route('**/*',r=>new URL(r.request().url()).origin===host.url?r.continue():r.abort())
 let version='v1', versionChecks=0
 await page.route('**/api/v1/base-update/status',route=>{
  versionChecks++
  return route.fulfill({json:{currentVersion:version,installedVersion:version}})
 })
 await page.clock.install()
 const start=host.url+'/flows/instances/'+run.id+'?'+new URLSearchParams({tab:'outputs',file:selection})
 await page.goto(start,{waitUntil:'domcontentloaded'})
 const href=await page.getByRole('link',{name:'全屏查看 验收正文.md',exact:true}).first().getAttribute('href')
 const requested=new URL(href,host.url)
 requested.searchParams.append('compare','甲')
 requested.searchParams.append('compare','乙')
 requested.hash='文档章节'
 const initial=versionChecks
 await page.goto(requested.href,{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'需求资料索引',exact:true}).waitFor()
 assert.ok(versionChecks>initial)
 // The operator is in the middle of writing when a new base becomes visible.
 // No browser unload prompt should interrupt or discard this draft.
 await page.getByRole('button',{name:'编辑',exact:true}).click()
 const editor=page.getByRole('textbox',{name:'产物编辑稿正文'})
 const editing=(await editor.inputValue())+'\n\n隔离验收待保存'
 await editor.fill(editing)
 let ask
 const unload=new Promise(resolve=>{ask=resolve})
 let dialogs=0
 page.on('dialog',async dialog=>{
  if(dialog.type()==='beforeunload'){dialogs++;ask('unload dialog')}
  await dialog.dismiss()
 })
 version='v2'
 const deferred=page.getByText('新版已就绪，当前编辑保留；保存后将自动刷新。',{exact:true})
 const update=Promise.race([unload,deferred.waitFor().then(()=> 'deferred')])
 await page.clock.fastForward(21000)
 assert.equal(await update,'deferred','automatic updates must wait, not show a beforeunload prompt')
 assert.equal(await editor.inputValue(),editing)
 assert.equal(new URL(page.url()).searchParams.has('_t'),false)
 await page.getByRole('button',{name:'保存编辑稿',exact:true}).click()
 await page.getByText('编辑稿已保存，验收原件未改动。',{exact:true}).waitFor()
 const reloaded=page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame()&&frame.url().includes('_t=')})
 await page.clock.fastForward(21000)
 const final=new URL((await reloaded).url())
 assert.equal(final.pathname,requested.pathname,'base upgrade must not turn a query into part of the path')
 assert.equal(final.hash,requested.hash)
 for(const key of new Set(requested.searchParams.keys()))assert.deepEqual(final.searchParams.getAll(key),requested.searchParams.getAll(key),key+' was lost')
 assert.match(final.searchParams.get('_t')||'',/^\d+$/)
 await page.getByRole('heading',{name:'验收正文.md',exact:true}).waitFor()
 await page.getByRole('heading',{name:'需求资料索引',exact:true}).waitFor()
 await page.getByRole('button',{name:'查看编辑稿',exact:true}).click()
 await page.getByText('隔离验收待保存',{exact:true}).waitFor()
 assert.equal(dialogs,0)
 assert.deepEqual(errors,[])
})

test('automatic refresh waits for a Pack editor to finish writing its actual source file',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const keys={BH_CONFIG_HOME:host.home,BLEND_HEART_USER_CONFIG:host.home}
 const previous=Object.fromEntries(Object.keys(keys).map(k=>[k,process.env[k]]))
 let topic
 try{
  Object.assign(process.env,keys)
  const lib=await import(pathToFileURL(join(host.root,'.opencode/lib/bh-topic-contract-lib.js')))
  topic=lib.initTopic(host.root,{pack_id:'mattpocock',topic:'隔离更新中的文档'})
 }finally{
  for(const [key,value] of Object.entries(previous)){
   if(value===undefined)delete process.env[key]
   else process.env[key]=value
  }
 }
 const filename='更新期间编辑.md', source=join(topic.dir,filename)
 writeFileSync(source,'# Pack 合成原件\n')
 const page=await browser.newPage({viewport:{width:1440,height:850}})
 page.setDefaultTimeout(14000)
 await page.route('**/*',r=>new URL(r.request().url()).origin===host.url?r.continue():r.abort())
 let version='v1', beforeUnload=0
 page.on('dialog',async d=>{if(d.type()==='beforeunload')beforeUnload++;await d.dismiss()})
 await page.route('**/api/v1/base-update/status',r=>r.fulfill({json:{currentVersion:version,installedVersion:version}}))
 await page.clock.install()
 const path='/pack/topics/'+encodeURIComponent(topic.task_id)+'/editor'
 await page.goto(host.url+path+'?'+new URLSearchParams({path:filename,root:'output'}),{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'Pack 合成原件',exact:true}).waitFor()
 await page.getByRole('button',{name:'编辑',exact:true}).click()
 const content=page.getByRole('textbox',{name:'研发任务文件正文'})
 const edited='# Pack 保存后的正文\n'
 await content.fill(edited)
 version='v2'
 await page.clock.fastForward(21000)
 await page.getByText('新版已就绪，当前编辑保留；保存后将自动刷新。',{exact:true}).waitFor()
 assert.equal(await content.inputValue(),edited)
 assert.equal(readFileSync(source,'utf8'),'# Pack 合成原件\n')
 await page.getByRole('button',{name:'保存到源文件',exact:true}).click()
 await page.locator('.tme-save-status.good').waitFor()
 const after=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()&&f.url().includes('_t=')})
 await page.clock.fastForward(21000)
 const refreshed=new URL((await after).url())
 assert.equal(refreshed.pathname,path)
 assert.equal(refreshed.searchParams.get('path'),filename)
 assert.equal(refreshed.searchParams.get('root'),'output')
 await page.getByRole('heading',{name:'Pack 保存后的正文',exact:true}).waitFor()
 assert.equal(readFileSync(source,'utf8'),edited)
 assert.equal(beforeUnload,0)
})
