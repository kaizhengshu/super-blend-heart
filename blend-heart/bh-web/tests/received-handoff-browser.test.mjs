import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

const {BH_HANDOFF_DIST,BH_TEST_SHOTS,PLAYWRIGHT_PATH}=process.env
test('current receiver has one or three bound files, no producer drafts, and opens only exact digest', {skip:!BH_HANDOFF_DIST},async t=>{
 const host=await isolatedConsole(t)
 cpSync(BH_HANDOFF_DIST,join(host.root,'bh-web','dist'),{recursive:true})
 const {chromium}=createRequire(import.meta.url)(PLAYWRIGHT_PATH||'playwright')
 const browser=await chromium.launch({channel:'chrome'})
 t.after(()=>browser.close())
 const id='wf-'+'a'.repeat(32)
 const file=(name,n,artifactKey='design.handoff')=>({name,digest:String(n).repeat(64),origin:'topic',size:102,
   relativePath:'交接/'+name,artifactKey,sourceAttempt:1,sourcePhase:'design'})
 const [spec,warehouses,checks]=[file('接口契约.md',1),file('仓配约束.md',2),file('复验清单.md',3)]
 const unshared=file('内部人审稿-不可传.md',4,'design.restricted')
 const forged=file('未声明文档-不可传.md',5,'unknown.key')
 const candidates=file('最新未绑定文档-不可传.md',6)
 const binding='b'.repeat(64)
 const consumer={id:'dev',kind:'prompt',name:'开发签收',inputRefs:[{type:'artifact',nodeId:'design',key:'design.handoff',kind:'manifest'}]}
 const source={id:'design',kind:'pack',name:'详细设计',artifactOutputs:[{key:'design.handoff',kind:'manifest',relativePath:'manifest.json'}]}
 for(const count of [1,3]){
  const files=[spec,warehouses,checks].slice(0,count)
  const deps=(artifacts,name='详细设计')=>[{role:'upstream',nodeId:'design',name,attempt:1,phase:'design',artifacts}]
  const run={id,revision:5,status:'running',inputs:{requirement:'核验按钮只显示实际传入的文档。',systemIds:[]},
    controls:{actions:[],nodes:{}},events:[],conflicts:[],schedules:[],template:{name:'跨仓交接核验',steps:[{nodes:[source]},{nodes:[consumer]}]},
    nodes:{
      design:{attempt:2,phase:'test',status:'done',receipt:{outcome:'pass',artifacts:[unshared,candidates]},publishedArtifacts:[candidates],
        history:[{attempt:1,phase:'design',receipt:{outcome:'pass',artifacts:[...files,unshared]}}]},
      dev:{attempt:2,binding:{attempt:2,key:binding},status:'running',boundInputs:deps([...files,forged]),dependencies:deps([unshared],'错误摘要-不可传')},
    }}
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:'block'})
  page.setDefaultTimeout(6500)
  const requests=[],errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
  await page.route(host.url+'/api/v1/workflows/**',route=>{
    const path=new URL(route.request().url()).pathname
    if(path.endsWith('/runs/'+id))return route.fulfill({json:{run}})
    if(path.includes('/nodes/dev/handoff/')){
     requests.push({method:route.request().method(),digest:path.split('/').at(-1),binding:new URL(route.request().url()).searchParams.get('binding')})
     return route.fulfill({json:{content:'# 本次绑定的接口契约\n\n按原仓库释放。'}})
    }
    return route.fallback()
  })
  await page.goto(host.url+'/flows/instances/'+id+'?tab=list&node=dev&inspect=io')
  const inspector=page.locator('[data-node-inspector]')
  const handoff=inspector.locator('[data-received-handoff]')
  await handoff.getByText('已绑定 · '+count+' 份',{exact:true}).waitFor().catch(async error=>{throw Error(error.message+'\n'+JSON.stringify({errors,body:await page.locator('body').innerText()}))})
  assert.match(await handoff.textContent(),/本节点第 2 次执行/)
  const buttons=handoff.getByRole('button',{name:/只读查看/})
  assert.equal(await buttons.count(),count)
  assert.doesNotMatch(await inspector.textContent(),/不可传/)
  assert.deepEqual(requests,[])
  if(BH_TEST_SHOTS)await handoff.screenshot({path:join(BH_TEST_SHOTS,'自动接收交接-'+count+'份.png')})
  await buttons.first().click()
  await handoff.getByRole('heading',{name:'本次绑定的接口契约'}).waitFor()
  assert.deepEqual(requests,[{method:'GET',digest:spec.digest,binding}])
  assert.equal(await handoff.getByRole('button',{name:/编辑|保存/}).count(),0)
  await buttons.first().click()
  assert.equal(await handoff.getByRole('heading',{name:'本次绑定的接口契约'}).count(),0)
  assert.deepEqual(errors,[])
  await page.close()
 }
})
