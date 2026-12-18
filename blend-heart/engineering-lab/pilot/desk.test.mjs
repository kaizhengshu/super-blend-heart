import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {startPilotDesk} from './desk.mjs'
test('人工版本台：受保护、旧版本不能伪托、显示轮次和明确状态而不放出操作令牌',async t=>{
  const out=await mkdtemp(join(tmpdir(),'bh-pilot-desk-')), runId='wf-'+'a'.repeat(32), build='b'.repeat(64)
  const dir=join(out,runId);await mkdir(dir)
  await writeFile(join(dir,'candidate.json'),JSON.stringify({round:2,build}))
  const workerProof={candidateBuild:build,parent:{runId,nodeId:'qa',attempt:3},verdict:'candidate_ready',
    approvalGranted:false,externalGatesChanged:false,counters:{reachability:1,split:2,supervisor:2},
    peakWorkers:2,events:[{type:'targeted_rework',role:'split'}]}
  for(const [round,pass,attempt] of [[1,false,1],[2,true,3]])await writeFile(join(dir,'qa-'+round+'.json'),JSON.stringify({
    round,pass,attempt,build,runId,summary:'<测试结果>',candidateApp:{p06Supervision:workerProof},
  }))
  let touched, change, accepts=0
  const backend={url:'http://127.0.0.1:6666',api:async path=>{
    const run={id:runId,status:'running',template:{name:'公司研发试点 · 示例'},inputs:{title:'<示例>'},nodes:{stageSign:{review:'human',status:'review'}}}
    return path==='/runs'?{runs:[run]}:{run}
  }}
  const control={deploy:async body=>{touched=body;if(body.build!==build||body.round!==2)throw Error('旧制品')
      accepts++;throw Error('部署已受理，响应丢失')},
    lookupDeployment:async request=>({status:accepts&&request.build===build&&request.round===2?'accepted':'not_found',mounted:true}),
    manageProduct:async body=>{if(body.unitPriceCents!==undefined)change=body;return {name:'测试品',available:2,revision:1,unitPriceCents:500}},
    preview:()=>null}
  const desk=await startPilotDesk({out,backend,control})
  t.after(async()=>{await desk.close();await rm(out,{recursive:true,force:true})})
  const origin=new URL(desk.url).origin
  assert.equal((await fetch(origin)).status,403)
  const login=await fetch(desk.url,{redirect:'manual'})
  assert.equal(login.status,303)
  const set=login.headers.get('set-cookie')
  assert.match(set,/HttpOnly; SameSite=Strict/)
  const cookie=set.split(';')[0]
  const list=await fetch(origin,{headers:{cookie}}).then(r=>r.text())
  assert.match(list,/&lt;示例&gt;/)
  assert.match(list,/等操作员部署/)
  assert.match(list,new RegExp('<input type="hidden" name="build" value="'+build+'">'),'部署必须使用完整摘要')
  assert.match(list,new RegExp('<details class="build-details"><summary>第 2 轮 · 制品 <code>'+build.slice(0,12)+'…</code></summary>'))
  assert.match(list,new RegExp('完整制品摘要<code>'+build+'</code>'))
  assert.doesNotMatch(list,/<details[^>]*open[^>]*class="build-details"/)
  assert.ok(!list.includes(cookie.split('=')[1]))
  const qa=await fetch(origin+'/evidence?runId='+runId,{headers:{cookie}}).then(r=>r.text())
  assert.match(qa,/第 1 轮 · 失败/)
  assert.match(qa,/第 2 轮 · 通过/)
  assert.ok(qa.indexOf('第 2 轮')<qa.indexOf('第 1 轮'))
  assert.equal(qa.match(/跨仓并行检查/g)?.length,1,'错跑次不得显示为本轮并行检查')
  assert.match(qa,/只重跑该分支/)
  assert.match(qa,/不能替代发布批准/)
  assert.match(qa,/<details><summary>查看原始测试与日志/)
  assert.match(qa,/&lt;测试结果&gt;/)
  assert.match(qa,new RegExp(build),'证据和审核留下完整摘要')
  const empty=await fetch(origin+'/evidence?runId=wf-'+'c'.repeat(32),{headers:{cookie}})
  assert.equal(empty.status,200)
  assert.match(await empty.text(),/尚未生成证据/)
  const submit=(route,fields,site=origin)=>fetch(origin+route,{method:'POST',redirect:'manual',headers:{cookie,origin:site},body:new URLSearchParams({runId,...fields})})
  assert.equal((await submit('/deploy',{round:2,build},'http://external.invalid')).status,403)
  assert.equal(touched,undefined)
  assert.equal((await submit('/deploy',{round:1,build})).status,409)
  const recovered=await submit('/deploy',{round:2,build})
  assert.equal(recovered.status,303)
  assert.equal(recovered.headers.get('location'),'/?deployment=recovered')
  const after=await fetch(origin+recovered.headers.get('location'),{headers:{cookie}}).then(r=>r.text())
  assert.match(after,/已查到原部署回执，没有重复部署/)
  assert.match(after,/本轮已部署/)
  assert.equal(accepts,1)
  assert.deepEqual(touched,{runId,round:2,build})
  assert.equal((await submit('/product',{sku:'mug',revision:1,unitPriceCents:450})).status,303)
  assert.equal(change.unitPriceCents,450)
})

test('版本台区分原请求结果未知、正常处理中与已确认，并不接受旧页面的重复部署按钮',async t=>{
  const out=await mkdtemp(join(tmpdir(),'bh-pilot-desk-unknown-')), runId='wf-'+'d'.repeat(32),build='9'.repeat(64)
  const dir=join(out,runId);await mkdir(dir)
  await writeFile(join(dir,'candidate.json'),JSON.stringify({round:1,build}))
  const run={id:runId,status:'running',template:{name:'公司研发试点 · 隔离仓配'},inputs:{title:'跨仓履约'},
    nodes:{stageSign:{review:'human',status:'review'}}}
  const backend={url:'http://127.0.0.1:6665',api:async path=>path==='/runs'?{runs:[run]}:{run}}
  let current={status:'pending',completion:'unknown'},deploys=0,lookups=0
  const control={preview:()=>null,lookupDeployment:async request=>{
    assert.deepEqual(request,{runId,round:1,build});lookups++;return current
  },deploy:async()=>{deploys++}}
  const desk=await startPilotDesk({out,backend,control})
  t.after(async()=>{await desk.close();await rm(out,{recursive:true,force:true})})
  const origin=new URL(desk.url).origin
  const login=await fetch(desk.url,{redirect:'manual'})
  const cookie=login.headers.get('set-cookie').split(';')[0]
  const load=()=>fetch(origin,{headers:{cookie}}).then(r=>r.text())
  const unknown=await load()
  assert.match(unknown,/badge unknown">结果待核实/)
  assert.match(unknown,new RegExp('<details class="build-details"><summary>第 1 轮 · 制品 <code>'+build.slice(0,12)+'…</code></summary>'))
  assert.match(unknown,new RegExp('完整制品摘要<code>'+build+'</code>'))
  assert.match(unknown,/刷新核对原请求/)
  assert.match(unknown,/看本轮测试\/日志/)
  assert.doesNotMatch(unknown,/等待回执|等操作员部署|action="\/deploy"|恢复本轮测试环境|打开本轮商品页/)
  const staleForm=await fetch(origin+'/deploy',{method:'POST',redirect:'manual',headers:{cookie,origin},
    body:new URLSearchParams({runId,round:1,build})})
  assert.equal(staleForm.status,303)
  assert.equal(staleForm.headers.get('location'),'/')
  assert.equal(deploys,0)
  current={status:'pending'}
  const pending=await load()
  assert.match(pending,/部署处理中，等待回执/)
  assert.doesNotMatch(pending,/结果待核实|action="\/deploy"/)
  current={status:'accepted',mounted:true}
  const accepted=await load()
  assert.match(accepted,/本轮已部署 · 等融核确认/)
  assert.doesNotMatch(accepted,/结果待核实|action="\/deploy"/)
  assert.equal(lookups,4)
})
