import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {mkdtemp,mkdir,writeFile,readdir,readFile,rm,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {recoverEvidence} from './recover-evidence.mjs'
import {getScenario} from './scenarios.mjs'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const id='wf-'+'a'.repeat(32)
const first='6d1e50c3-b436-4aa5-8e05-af718ab6f76b'
const second='89dafb39-d99c-4dab-a8d0-227c11ff1ed6'
const deployedAt='2026-12-18T12:00:00.000Z'
const confirmedAt='2026-12-18T12:00:01.000Z'
const at='2026-12-18T12:00:02.000Z'
async function fixture(t,scenario=getScenario('mall')){
  const cases=[scenario.case]
  const root=await mkdtemp(join(tmpdir(),'bh-recover-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const put=(file,data)=>writeFile(join(root,file),JSON.stringify(data)+'\n')
  const log=events=>writeFile(join(root,'trace-events.jsonl'),events.map(x=>JSON.stringify(x)+'\n').join(''))
  await mkdir(join(root,'artifacts'))
  const mk=async(round,traceId,cap)=>{
    const candidate={version:scenario.id+'-test-'+round,runId:id,attempt:round}
    const payload=JSON.stringify({version:candidate.version,cap,code:'// Not executed by recovery',...scenario.id==='mall'?{}:{pricing:{products:scenario.products,coupon:scenario.coupon,minimumCents:scenario.minimumCents,percentOff:scenario.percentOff}}})
    candidate.commit=sha(payload)
    const packageBytes=gzipSync(payload)
    const build=sha(packageBytes)
    const archive=join(root,'artifacts',build+'.json.gz')
    await writeFile(archive,packageBytes)
    const receipt={...candidate,build,environment:'lab-staging',deployedAt,confirmed:true,confirmedAt}
    const product={sku:scenario.case.sku,unitPriceCents:scenario.products[0][1]}
    const subtotalCents=product.unitPriceCents*scenario.case.quantity
    const quote={subtotalCents,discountCents:cap,totalCents:subtotalCents-cap}
    const result={id:cases[0].id,build,version:candidate.version,runId:id,candidateAttempt:round,traceId,
      lookup:{status:200,body:product},quote:{status:200,body:quote},expectedDiscountCents:scenario.candidateCap,pass:cap===scenario.candidateCap}
    const event=(kind,event,detail)=>({kind,event,build,requestBuild:build,traceId,at,...detail})
    const sql={query:'select where id = ?'}
    const events=[
      event('sql','products.select',sql),
      event('business','products.lookup',{status:200,...product}),
      event('sql','products.select',sql),
      event('sql','coupons.select',sql),
      event('business','checkout.quote',{status:200,sku:scenario.case.sku,quantity:scenario.case.quantity,...quote})
    ]
    await put('results-'+traceId+'.json',result)
    return {candidate,receipt,result,events,archive}
  }
  const rounds=[await mk(1,first,scenario.baselineCap),await mk(2,second,scenario.candidateCap)]
  const events=rounds.flatMap(r=>r.events)
  await log(events)
  await put('deployments.json',rounds.map(x=>x.receipt))
  await put('expected-deployment.json',rounds[1].candidate)
  await put('cases.json',cases)
  return {root,rounds,events,put,log}
}
test('read-only restores exact historical build and trace pairs, not permission or runtime',async t=>{
  const {root,rounds,events,put}=await fixture(t)
  await put('trace-events.json',events)
  // Recovery must not expose or consume the operator links or unexpected keys.
  await put('local-access.json',{operator:'should-never-leak'})
  await put('expected-deployment.json',{...rounds[1].candidate,secret:'should-never-leak'})
  const before=await readdir(root)
  const logBefore=await readFile(join(root,'trace-events.jsonl'),'utf8')
  const r=await recoverEvidence(root)
  assert.equal(r.historicalState,'evidence_found')
  assert.equal(r.operationalState,'needs_new_manual_confirmation')
  assert.equal(r.runtimeResumed,false)
  assert.deepEqual(r.traces.map(x=>[x.build,x.traceId,x.status]),[
    [rounds[0].receipt.build,first,'historical_reject'],[rounds[1].receipt.build,second,'historical_pass']])
  assert.deepEqual(await readdir(root),before)
  assert.equal(await readFile(join(root,'trace-events.jsonl'),'utf8'),logBefore)
  assert.doesNotMatch(JSON.stringify(r),/should-never-leak/)
})
test('interrupted run reports unknown; no prior trace can fill the missing log',async t=>{
  const {root,rounds,events,log}=await fixture(t)
  await log(events.slice(0,-1))
  let r=await recoverEvidence(root)
  assert.equal(r.traces[1].status,'unknown')
  assert.equal(r.historicalState,'unknown')
  assert.equal(r.currentCandidate.historicalBuild,rounds[1].receipt.build)
  await rm(join(root,'results-'+second+'.json'))
  await writeFile(join(root,'trace-events.jsonl'),events.slice(0,-1).map(e=>JSON.stringify(e)+'\n').join('')+'{"unflushed"')
  r=await recoverEvidence(root)
  assert.equal(r.interruptedTraceAppend,true)
  assert.equal(r.traces[1].status,'unknown')
  assert.equal(r.traces[1].result,null)
})
test('corrupt package and wrong source receipt fail closed',async t=>{
  const {root,rounds,put}=await fixture(t)
  await put('deployments.json',[rounds[0].receipt,{...rounds[1].receipt,commit:'f'.repeat(64)}])
  await assert.rejects(recoverEvidence(root),/源版本 SHA-256 不匹配/)
  await put('deployments.json',rounds.map(x=>x.receipt))
  await writeFile(rounds[1].archive,'different bytes')
  await assert.rejects(recoverEvidence(root),/制品 SHA-256 不匹配/)
})
test('mixed build/trace and misbound candidate receipts are not silently re-associated',async t=>{
  const {root,rounds,events,put,log}=await fixture(t)
  await put('results-'+second+'.json',{...rounds[1].result,candidateAttempt:1})
  await assert.rejects(recoverEvidence(root),/没有唯一已确认/)
  await put('results-'+second+'.json',rounds[1].result)
  await log([...events,{...events.at(-1),build:rounds[0].receipt.build}])
  await assert.rejects(recoverEvidence(root),/Trace 被绑定到不同制品/)
})
test('false verdict and replaced trace archive cannot be approved',async t=>{
  const {root,rounds,events,put}=await fixture(t)
  await put('results-'+first+'.json',{...rounds[0].result,pass:true})
  await assert.rejects(recoverEvidence(root),/通过结论与响应、用例不一致/)
  await put('results-'+first+'.json',rounds[0].result)
  await put('trace-events.json',[{...events[0],query:'unrelated'}])
  await assert.rejects(recoverEvidence(root),/日志快照与追加记录冲突/)
})
test('empty evidence is unknown; links are not followed',async t=>{
  const root=await mkdtemp(join(tmpdir(),'bh-recover-empty-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const r=await recoverEvidence(root)
  assert.equal(r.currentCandidate,null)
  assert.equal(r.historicalState,'unknown')
  assert.equal(r.runtimeResumed,false)
  if(process.platform!=='win32'){
    await symlink('never-present',join(root,'expected-deployment.json'))
    await assert.rejects(recoverEvidence(root),/不是独立普通文件或目录/)
  }
})

test('travel pricing is verified as its own scenario and versions, without resuming it',async t=>{
 const {root}=await fixture(t,getScenario('travel'))
 const recovered=await recoverEvidence(root)
 assert.equal(recovered.historicalState,'evidence_found')
 assert.equal(recovered.runtimeResumed,false)
 assert.deepEqual(recovered.traces.map(x=>[x.version,x.status]),[['travel-test-1','historical_reject'],['travel-test-2','historical_pass']])
})
