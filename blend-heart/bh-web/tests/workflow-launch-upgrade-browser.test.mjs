import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('automatic upgrade waits for new-flow inputs, file selection and reviewed plan but not an empty form',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'发起草稿升级隔离验收',steps:[{nodes:[{
  id:'doc',kind:'script',scriptId:'input-index',name:'资料核对',expected:'验收正文.md'
 }]}]}})
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:390,height:800},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
 page.setDefaultTimeout(12000)
 const writes=[],errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 page.on('dialog',async d=>{errors.push('browser dialog: '+d.type());await d.dismiss()})
 await page.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url())
  if(url.origin!==host.url)return route.abort()
  if(!['GET','HEAD'].includes(req.method()))writes.push(url.pathname)
  return route.continue()
 })
 let version='v1',versionsSeen=0
 await page.route('**/api/v1/base-update/status',route=>{
  versionsSeen++
  return route.fulfill({json:{currentVersion:version,installedVersion:version}})
 })
 await page.clock.install()
 const path='/flows/templates?scope=mine#launch'
 await page.goto(host.url+path,{waitUntil:'domcontentloaded'})
 const use=page.locator('[data-template="'+template.id+'"]').getByRole('button',{name:'用此模板',exact:true})
 const field=page.getByRole('textbox',{name:'需求',exact:true})
 const launch=page.getByRole('dialog',{name:'从模板发起',exact:true})
 const draftTitle='保留升级前整理的需求'
 const notice=page.locator('.bh-upgrade-notice')
 async function open(){
  await use.tap();await field.waitFor()
 }
 async function release(versionTo) {
  const before=new URL(page.url()).searchParams.get('_t')
  const after=page.waitForEvent('framenavigated',{predicate:f=>{
   if(f!==page.mainFrame())return false
   const u=new URL(f.url());return u.searchParams.has('_t')&&u.searchParams.get('_t')!==before
  }})
  if(versionTo)version=versionTo
  await page.clock.fastForward(21000)
  const actual=new URL((await after).url())
  assert.equal(actual.pathname,'/flows/templates')
  assert.equal(actual.hash,'#launch')
  assert.equal(actual.searchParams.get('scope'),'mine')
  await use.waitFor()
 }
 async function attempt(versionTo) {
  const old=new URL(page.url()).searchParams.get('_t')
  const result=new Promise(resolve=>{
   const receive=f=>{if(f===page.mainFrame()&&new URL(f.url()).searchParams.get('_t')!==old){page.off('framenavigated',receive);resolve(false)}}
   page.on('framenavigated',receive)
   notice.waitFor({state:'attached'}).then(()=>resolve(true),()=>resolve(false)).finally(()=>page.off('framenavigated',receive))
  })
  version=versionTo
  await page.clock.fastForward(21000)
  return result
 }
 try{
  await open()
  assert.equal(await field.inputValue(),'')
  await release('v2')
  assert.equal(await launch.count(),0,'empty untouched form should not veto update')
  await open()
  const firstDraft='正在输入的库存修正需求'
  await field.fill(firstDraft)
  assert.equal(await attempt('v3'),true,'upgrade must keep unsent requirement text')
  assert.equal(await field.inputValue(),firstDraft)
  await field.fill('')
  await release()
  await open()
  await launch.getByLabel('添加文件',{exact:true}).setInputFiles({
   name:'合成主需求.md',mimeType:'text/markdown',buffer:Buffer.from('# 合成主需求原件\n按原商品库存更新。\n')
  })
  const loadingFile=page.getByRole('dialog',{name:'选择要导入的资料',exact:true})
  await loadingFile.waitFor()
  await loadingFile.getByRole('combobox',{name:'文件用途 合成主需求.md',exact:true}).selectOption('requirement')
  assert.equal(await attempt('v4'),true,'upgrade must leave the selected requirement in the import dialog')
  await loadingFile.getByRole('button',{name:'导入选中资料',exact:true}).tap()
  await loadingFile.waitFor({state:'hidden'})
  await launch.getByRole('button',{name:'合成主需求.md',exact:true}).waitFor()
  await launch.getByRole('textbox',{name:'需求标题（可选）'}).fill(draftTitle)
  const detailed='只修改已登记的测试库存流程，保留原 API。'
  await field.fill(detailed)
  await launch.getByRole('button',{name:'预览计划',exact:true}).tap()
  const checked=page.getByRole('dialog',{name:'核对启动计划',exact:true})
  await checked.getByText(draftTitle,{exact:true}).waitFor()
  await checked.getByText(detailed,{exact:true}).waitFor()
  // A newer base during the checked plan must not auto-submit or erase it.
  version='v5';await page.clock.fastForward(21000)
  await notice.waitFor({state:'attached'})
  await checked.getByText(detailed,{exact:true}).waitFor()
  await checked.getByRole('button',{name:'返回修改',exact:true}).tap()
  assert.equal(await field.inputValue(),detailed)
  await launch.getByRole('button',{name:'取消',exact:true}).tap()
  await release()
  assert.ok(writes.some(path=>path.endsWith('/preview')))
  assert.ok(!writes.some(path=>path.endsWith('/runs')),'version notice and review never launch')
  assert.ok(versionsSeen>=5)
  assert.deepEqual(errors,[])
 }finally{await page.close()}
})
