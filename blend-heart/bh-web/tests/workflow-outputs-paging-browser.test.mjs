import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {cpSync,mkdirSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {createRun} from '../../agentic-workflow/workflow/domain/index.mjs'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('artifact center pages do not hide older results, change file identity, or clear cross-page comparison',async t=>{
 const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
 if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const state=join(host.root,'control/superagent/workflows/instances')
 const output=resolve(host.root,'../bh-output')
 const requestId='Compare-Synthetic-Request'
 const first='wf-'+(61).toString(16).padStart(32,'0')
 const oldest='wf-'+(1).toString(16).padStart(32,'0')
 mkdirSync(state,{recursive:true})
 for(let i=1;i<=61;i++){
  const id='wf-'+i.toString(16).padStart(32,'0')
  const now=new Date(Date.UTC(2026,11,18,0,i)).toISOString()
  const run=createRun({id,now,inputs:{requestId,requirement:'合成库存的同一需求',systemIds:[]},
   template:{name:'产物分页隔离对照',version:1,steps:[{nodes:[{id:'result',kind:'script',scriptId:'input-index',name:'交付原件',expected:'产物.md'}]}]}})
  const name=i===1?'最旧的验收原件.md':i===61?'最新的验收原件.md':'隔离原件 '+i+'.md'
  const body='# 独立原件 '+i+'\n'
  const digest=createHash('sha256').update(body).digest('hex')
  run.status='done'
  run.title='合成演练 '+i
  run.nodes.result={...run.nodes.result,status:'done',attempt:1,at:now,
   receipt:{outcome:'pass',summary:'隔离证据',artifacts:[{name,digest,size:Buffer.byteLength(body)}]}}
  const docFolder=join(output,requestId,'runs',id,'artifacts')
  mkdirSync(docFolder,{recursive:true})
  writeFileSync(join(docFolder,digest+'.md'),body)
  writeFileSync(join(state,id+'.json'),JSON.stringify(run))
 }
 const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:390,height:800},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
 const lists=[],writes=[]
 page.setDefaultTimeout(12500)
 await page.route('**/*',r=>{
  const req=r.request(),url=new URL(req.url())
  if(url.origin!==host.url)return r.abort()
  if(url.pathname==='/api/v1/workflows/runs'&&req.method()==='GET')lists.push(url.href)
  if(!['GET','HEAD'].includes(req.method()))writes.push(url.pathname)
  return r.continue()
 })
 await page.goto(host.url+'/flows/instances?tab=outputs',{waitUntil:'domcontentloaded'})
 const rows=page.locator('.output-row')
 await rows.first().waitFor()
 assert.equal(await rows.count(),30,'rendering every artifact at once mounts more rows than the operator can see')
 const pager=page.getByRole('navigation',{name:'产物列表分页',exact:true})
 await page.setViewportSize({width:320,height:700})
 const geometry=await pager.evaluate(el=>({
  width:document.documentElement.clientWidth,
  content:document.documentElement.scrollWidth,
  controls:[...el.querySelectorAll('button,select')].map(node=>{
   const {x,y,width,height}=node.getBoundingClientRect()
   return {x,y,width,height}
  })
 }))
 assert.equal(geometry.width,320)
 assert.equal(geometry.content,320)
 assert.equal(geometry.controls.length,3)
 assert.ok(geometry.controls.every(control=>control.x>=0&&control.x+control.width<=320&&control.width>=24&&control.height>=24))
 assert.ok(Math.max(...geometry.controls.map(x=>x.y))-Math.min(...geometry.controls.map(x=>x.y))<5,'controls stay together at 320 CSS pixels')
 await page.setViewportSize({width:390,height:800})
 const pages=pager.getByRole('combobox',{name:'产物页码',exact:true})
 await page.getByRole('button',{name:'选择合看',exact:true}).tap()
 await rows.locator('[data-source-run="'+first+'"]').tap()
 await pages.selectOption('3')
 await page.waitForURL(url=>url.searchParams.get('outputPage')==='3')
 assert.equal(await rows.count(),1)
 await rows.locator('[data-source-run="'+oldest+'"]').tap()
 assert.equal(lists.length,1,'changing page or selecting files does not refetch the list')
 await page.getByRole('button',{name:'合看 2 份',exact:true}).tap()
 const compare=page.getByRole('dialog',{name:'合看产物',exact:true})
 await compare.getByRole('heading',{name:'独立原件 61',exact:true}).waitFor()
 await compare.getByRole('button',{name:/^第 2 份 · 最旧的验收原件/}).tap()
 await compare.getByRole('heading',{name:'独立原件 1',exact:true}).waitFor()
 await compare.getByRole('button',{name:'关闭',exact:true}).tap()
 await page.getByRole('button',{name:'取消合看',exact:true}).tap()
 await rows.locator('[data-source-run="'+oldest+'"]').tap()
 const back=page.locator('.workspace').getByRole('link',{name:'产物中心',exact:true})
 await back.tap()
 await page.waitForURL(u=>u.pathname==='/flows/instances'&&u.searchParams.get('outputPage')==='3')
 await rows.getByText('最旧的验收原件.md',{exact:true}).waitFor()
 await page.getByRole('searchbox',{name:'查找需求、文件、节点或分支'}).fill('最旧的验收原件')
 await page.waitForURL(u=>u.searchParams.get('q')==='最旧的验收原件'&&!u.searchParams.has('outputPage'))
 assert.equal(await rows.count(),1)
 assert.equal(lists.length,2,'one GET per arrival on the list; search and paging use all known metadata')
 assert.deepEqual(writes,[])
 await page.close()
})
