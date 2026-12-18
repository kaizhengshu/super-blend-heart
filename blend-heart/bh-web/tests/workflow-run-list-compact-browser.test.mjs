import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('workflow run list has one page title and preserves the shell and create action at narrow and desktop widths',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'紧凑界面隔离验收',steps:[{nodes:[{
  id:'doc',kind:'script',scriptId:'input-index',name:'资料核对',expected:'合成资料.md',
 }]}]}})
 const plan={source:template.source,templateId:template.id,digest:template.digest,
  inputs:{title:'紧凑合成实例',requirement:'仅用于隔离页面布局验收'}}
 const {token}=await host.api('/preview',plan)
 let {run}=await host.api('/runs',{...plan,token,requestKey:'compact-list-layout'})
 for(let i=0;i<5&&run.status==='running';i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.status,'done')

 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 for(const width of [320,390,1440]){
  const mobile=width<800
  const page=await browser.newPage({viewport:{width,height:720},hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce'})
  page.setDefaultTimeout(12000)
  const errors=[],writes=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   if(url.origin!==host.url)return r.abort()
   if(!['GET','HEAD'].includes(req.method()))writes.push(url.pathname)
   return r.continue()
  })
  try{
   const location=width===390?'/flows/instances/?filter=finished':'/flows/instances'
   await page.goto(host.url+location,{waitUntil:'domcontentloaded'})
   await page.getByRole('link',{name:/紧凑合成实例/}).first().waitFor()
   const title=page.getByRole('heading',{name:'编排实例',level:1,exact:true})
   assert.equal(await title.count(),1)
   assert.equal(await title.isVisible(),true)
   assert.equal(await page.getByRole('heading',{name:'编排实例',exact:true}).count(),1,'shell must not repeat the visible list title')
   const views=page.getByRole('navigation',{name:'编排实例视图',exact:true})
   const runs=views.getByRole('link',{name:'运行记录',exact:true})
   assert.equal(await runs.getAttribute('aria-current'),'page')
   const output=views.getByRole('link',{name:'产物中心',exact:true})
   assert.equal(await output.isVisible(),true)
   assert.equal(await output.getAttribute('aria-current'),null)
   assert.equal(await page.getByRole('button',{name:'打开消息通知',exact:true}).isVisible(),true)
   const overflow=await page.evaluate(()=>{
    const header=document.querySelector('.header'),main=document.querySelector('.main')
    return Math.max(document.documentElement.scrollWidth-innerWidth,header.scrollWidth-header.clientWidth,main.scrollWidth-main.clientWidth)
   })
   assert.ok(overflow<=1,'no horizontal overflow in document, shell, or list')
   if(mobile){
    const menu=page.getByRole('button',{name:'打开菜单',exact:true})
    const close=page.getByRole('button',{name:'关闭菜单',exact:true})
    await menu.tap()
    await close.waitFor()
    await page.keyboard.press('Escape')
    await close.waitFor({state:'hidden'})
    assert.equal(await menu.isVisible(),true)
   }
   const create=page.getByRole('link',{name:'从模板发起',exact:true})
   assert.equal(await create.isVisible(),true)
   await create.click()
   await page.getByRole('heading',{name:'模板库',level:1,exact:true}).waitFor()
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[])
  }finally{await page.close()}
 }
})
