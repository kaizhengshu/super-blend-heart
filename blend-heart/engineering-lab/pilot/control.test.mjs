import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {startCommercePlatform} from '../commerce-rehearsal/platform.mjs'
import {startPilotControl} from './control.mjs'
import {cases} from './cases.mjs'

const sha=data=>createHash('sha256').update(data).digest('hex')
test('冻结候选、签署前阻断、旧部署不放行、真失败返工、新版本才允隔离上线',async t=>{
  const out=await mkdtemp(join(tmpdir(),'bh-pilot-gate-'))
  const token=randomBytes(32).toString('hex')
  const files=['storefront-chain.mjs','storefront-features.mjs','storefront-lab-page.mjs','stock-settlement.mjs',
    'warehouse-promise.mjs','catalog-matrix.mjs','bundle-plan.mjs']
  const sources=await Promise.all(files.map(async name=>({path:'commerce-rehearsal/'+name,content:await readFile(new URL('../commerce-rehearsal/'+name,import.meta.url),'utf8')})))
  const platform=await startCommercePlatform({evidenceDir:join(out,'traces'),enableLegacyCoupon:true})
  const c=await startPilotControl({out,token,platform,sources,
    verifyQuality:()=>({ok:true,testsPassed:1,coverage:{lines:100},testOnlyStub:true})})
  t.after(async()=>{await c.close();await platform.close();await rm(out,{recursive:true,force:true})})
  const runId='wf-'+randomBytes(16).toString('hex')
  const project=cases['coupon-quote'].systems[0],template='公司研发试点 · '+cases['coupon-quote'].title
  const input=(producer,key,evidence)=>({producer,key,digest:sha(evidence)})
  const call=async(id,inputs,round=1,auth=true)=>{
    const r=await fetch(c.url+'/gates',{method:'POST',headers:auth?{authorization:'Bearer '+token}:{},
      body:JSON.stringify({gate:'pilot-'+id,runId,project,template,attempt:round,round,inputs})})
    return {status:r.status,...await r.json()}
  }
  const prereqs=[input('design','design.technical','design'),input('accept','development.intake','intake')]
  assert.equal((await call('candidate',prereqs,1,false)).status,403)
  assert.equal((await call('candidate',[],1)).ok,false)
  const first=await call('candidate',prereqs)
  const build1=(await readFile(join(out,runId,'candidate.json'),'utf8').then(JSON.parse)).build
  const source1=input('candidate','build.candidate',first.document)
  assert.equal((await call('candidate',prereqs)).document,first.document)
  assert.equal((await call('candidate',prereqs,2)).ok,false)
  const q1=await call('quality',[source1])
  const quality1=input('quality','build.quality',q1.document)
  assert.match((await call('deploy',[source1,quality1])).error,/尚未部署/)
  await c.deploy({runId,round:1,build:build1})
  const d1=await call('deploy',[source1,quality1])
  const bad=await call('qa',[source1,input('deploy','deploy.receipt',d1.document)])
  assert.equal(bad.verdict,'reject')
  assert.equal((await call('release',[source1,quality1,input('qa','qa.verdict',bad.document)])).ok,false)
  const second=await call('candidate',prereqs,2)
  const build2=(await readFile(join(out,runId,'candidate.json'),'utf8').then(JSON.parse)).build
  assert.notEqual(build1,build2)
  const source2=input('candidate','build.candidate',second.document)
  const q2=await call('quality',[source2],2)
  const quality2=input('quality','build.quality',q2.document)
  await assert.rejects(c.deploy({runId,round:1,build:build1}),/旧制品/)
  await c.deploy({runId,round:2,build:build2})
  const d2=await call('deploy',[source2,quality2],2)
  assert.match((await call('qa',[source2,input('deploy','deploy.receipt',d1.document)],2)).error,/未绑定/)
  const good=await call('qa',[source2,input('deploy','deploy.receipt',d2.document)],2)
  assert.equal(good.verdict,'pass')
  const same=await call('qa',[source2,input('deploy','deploy.receipt',d2.document)],2)
  assert.equal(same.document,good.document)
  const released=await call('release',[source2,quality2,input('qa','qa.verdict',good.document)],2)
  assert.equal(released.ok,true,released.error)
  const evidence=JSON.parse(await readFile(join(out,runId,'release.json'),'utf8'))
  assert.equal(evidence.healthHttp,200)
  assert.equal(evidence.storefront.events.length,5)
})
