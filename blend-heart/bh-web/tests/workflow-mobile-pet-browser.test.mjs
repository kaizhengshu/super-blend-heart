import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('mobile workflow rows do not lose their touch target to floating chat; menu and desktop entry remain',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {template}=await host.api('/templates',{template:{name:'移动触区隔离模板',steps:[{nodes:[{id:'doc',kind:'script',scriptId:'input-index',name:'资料核对',expected:'合成资料.md'}]}]}})
 for(let i=1;i<=6;i++){
  const plan={source:template.source,templateId:template.id,digest:template.digest,inputs:{title:'触区合成实例 '+i,requirement:'仅用作手机按钮位置验证'}}
  const {token}=await host.api('/preview',plan)
  let {run}=await host.api('/runs',{...plan,token,requestKey:'mobile-pet-target-'+i})
  for(let j=0;j<5&&run.status==='running';j++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
  assert.equal(run.status,'done')
 }
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 const photo=process.env.BH_TOUCH_EVIDENCE
 if(photo) mkdirSync(photo,{recursive:true})
 for(const width of [320,390,1440]){
  const mobile=width<900,path='/flows/instances/'
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce'})
  page.setDefaultTimeout(12000)
  await page.route('**/*',r=>new URL(r.request().url()).origin===host.url?r.continue():r.abort())
  try{
   await page.goto(host.url+path,{waitUntil:'domcontentloaded'})
   const pet=page.getByRole('button',{name:'打开融融',exact:true})
   const output=page.getByRole('link',{name:/触区合成实例 \d+ · 流程产物/}).nth(3)
   await output.waitFor()
   if(!mobile){
    await pet.waitFor()
    await page.setViewportSize({width:900,height:900});await pet.waitFor({state:'hidden'})
    await page.setViewportSize({width:901,height:900});await pet.waitFor()
    continue
   }
   // Put a real row control at the usual lower-right thumb position, rather
   // than counting screenshot pixels or simulating the underlying link.
   const b=await output.boundingBox()
   assert.ok(b);await page.setViewportSize({width,height:Math.round(b.y+b.height/2+49)})
   await page.waitForLoadState('networkidle')
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())))
   const aim=await output.evaluate(el=>{
    const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2
    const hit=document.elementFromPoint(x,y)
    return {x,y,activation:hit?.closest('a,button')===el,blocker:hit?.closest('button')?.getAttribute('aria-label')}
   })
   if(photo)await page.screenshot({path:join(photo,width+'.png'),animations:'disabled'})
   assert.equal(aim.activation,true,width+'px row opens the requested artifact, not '+aim.blocker)
   const expected=new URL(await output.getAttribute('href'),host.url)
   assert.equal(expected.searchParams.get('tab'),'outputs')
   await page.touchscreen.tap(aim.x,aim.y)
   await page.waitForFunction(pathname=>location.pathname===pathname&&new URLSearchParams(location.search).get('tab')==='outputs',expected.pathname)
   // This change is limited to the mobile list; other pages keep the chat.
   await pet.waitFor()
   await page.goto(host.url+path)
   await output.waitFor()
   assert.equal(await pet.count(),0)
   assert.equal(await page.evaluate(()=>localStorage.getItem('bh.floating-pet.v1')),null)
   await page.getByRole('button',{name:'打开菜单',exact:true}).tap()
   await page.getByRole('menuitem',{name:'融融',exact:true}).tap()
   await page.waitForFunction(()=>location.pathname==='/agent/companion')
  }finally{await page.close()}
 }
})
