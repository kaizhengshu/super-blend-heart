import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {cpSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'

test('instance opens each actual dynamic handoff file by its exact producer version', async t=>{
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright')
  const host=await isolatedConsole(t,{web:!process.env.BH_TEST_DIST})
  if(process.env.BH_TEST_DIST)cpSync(process.env.BH_TEST_DIST,join(host.root,'bh-web','dist'),{recursive:true})
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const id='wf-'+'c'.repeat(32)
  const file=(name,digit)=>({name,relativePath:'设计/share/'+name,digest:digit.repeat(64),size:32,origin:'topic'})
  const docs=[file('方案.md','a'),file('接口.md','b')]
  const control=file('生成清单.json','c')
  const slot={key:'design.files',kind:'manifest',phase:'design',relativePath:control.relativePath,scope:'设计/share',maxFiles:2}
  const refs=docs.map(entry=>({...entry,artifactKey:slot.key,sourceAttempt:2,sourcePhase:'design',
    manifestPath:control.relativePath,manifestDigest:control.digest}))
  const run={id,revision:2,status:'done',controls:{actions:[],nodes:{}},events:[],conflicts:[],schedules:[],
    inputs:{requirement:'需求交接',systemIds:[]},template:{name:'动态交接',steps:[
      {nodes:[{id:'design',kind:'pack',name:'详细设计',artifactOutputs:[slot]}]},
      {nodes:[{id:'impl',kind:'prompt',name:'开发',inputRefs:[{nodeId:'design',key:slot.key,type:'artifact',kind:'manifest'}]}]},
    ]},nodes:{design:{attempt:3,phase:'test',status:'done',history:[
      {attempt:2,phase:'design',receipt:{outcome:'pass',artifacts:[...docs,control]}},
    ],phaseSources:[2],publishedArtifacts:refs},
    impl:{status:'done',attempt:1,boundInputs:[{nodeId:'design',role:'upstream',artifacts:refs}]}}}
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:880},serviceWorkers:'block'})
    page.setDefaultTimeout(6500)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',route=>new URL(route.request().url()).origin===host.url?route.continue():route.abort())
    await page.route(host.url+'/api/v1/workflows/**', route=>{
      const path=new URL(route.request().url()).pathname
      if(path.endsWith('/runs/'+id))return route.fulfill({json:{run}})
      if(path.includes('/artifacts/'))return route.fulfill({json:{text:'测试正文'}})
      return route.fallback()
    })
    await page.goto(host.url+'/flows/instances/'+id+'?tab=outputs')
    await page.getByRole('button',{name:'机器交接 · 1'}).click()
    const group=page.locator('.handoff-entry')
    await group.getByText('设计/share / 文件组 · 2 份',{exact:true}).waitFor()
    await group.getByText('接收：开发（已绑定）',{exact:true}).waitFor()
    assert.doesNotMatch(await group.textContent(),/生成清单|design\.files/)
    await group.getByRole('button',{name:/接口\.md/}).click()
    await page.waitForURL(url=>url.searchParams.get('file')?.startsWith('design:2:design:'+docs[1].digest))
    if(width===390)await page.getByRole("button",{name:"返回产物目录"}).click()
    await group.getByRole("button",{name:/方案\.md/}).click()
    await page.waitForURL(url=>url.searchParams.get("file")?.startsWith("design:2:design:"+docs[0].digest))
    assert.deepEqual(errors,[])
    await page.close()
  }
})
