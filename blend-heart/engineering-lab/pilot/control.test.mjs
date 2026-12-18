import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {startCommercePlatform} from '../commerce-rehearsal/platform.mjs'
import {startPilotControl,deploymentRequestKey} from './control.mjs'
import {cases} from './cases.mjs'

const sha=data=>createHash('sha256').update(data).digest('hex')
test('冻结候选、部署受理回执丢失按请求键恢复、真失败返工、新版本才允隔离上线',async t=>{
  const out=await mkdtemp(join(tmpdir(),'bh-pilot-gate-'))
  const token=randomBytes(32).toString('hex')
  const files=['storefront-chain.mjs','storefront-features.mjs','storefront-lab-page.mjs','stock-settlement.mjs',
    'warehouse-promise.mjs','catalog-matrix.mjs','bundle-plan.mjs']
  const sources=await Promise.all(files.map(async name=>({path:'commerce-rehearsal/'+name,content:await readFile(new URL('../commerce-rehearsal/'+name,import.meta.url),'utf8')})))
  const platform=await startCommercePlatform({evidenceDir:join(out,'traces'),enableLegacyCoupon:true})
  let accepts=0
  const setup={out,token,platform,sources,
    verifyQuality:()=>({ok:true,testsPassed:1,coverage:{lines:100},testOnlyStub:true}),
    afterDeployAccepted:()=>{
      accepts++
      if(accepts===1)throw Error('模拟丢失已受理的部署响应')
    }}
  let c=await startPilotControl(setup)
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
  const requested={runId,round:1,build:build1}
  const requestKey=deploymentRequestKey(requested)
  assert.equal((await c.lookupDeployment(requested)).status,'not_found')
  await assert.rejects(c.deploy({...requested,requestKey}),/模拟丢失.*部署响应/)
  const accepted=await c.lookupDeployment(requested)
  assert.equal(accepted.status,'accepted')
  assert.equal(accepted.receipt.requestKey,requestKey)
  assert.equal(accepted.mounted,true)
  const firstUrl=c.preview(runId,1,build1)
  await assert.rejects(c.lookupDeployment({...requested,requestKey:'f'.repeat(64)}),/标识不匹配/)
  const stagePath=join(out,runId,'stage-1.json')
  const stageBytes=await readFile(stagePath)
  assert.deepEqual(await c.deploy(requested),accepted.receipt)
  assert.equal(c.preview(runId,1,build1),firstUrl)
  const candidatePath=join(out,runId,'candidate.json')
  const candidateBytes=await readFile(candidatePath)
  const otherBuild='f'.repeat(64)
  assert.equal(c.preview(runId,1,otherBuild),undefined)
  await writeFile(candidatePath,JSON.stringify({...JSON.parse(candidateBytes),build:otherBuild}))
  await assert.rejects(c.lookupDeployment({...requested,build:otherBuild}),/回执与当前候选不匹配/)
  await assert.rejects(c.deploy({...requested,build:otherBuild}),/回执与当前候选不匹配/)
  assert.equal(c.preview(runId,1,otherBuild),undefined)
  await writeFile(candidatePath,candidateBytes)
  assert.equal(accepts,1)
  assert.deepEqual(await readFile(stagePath),stageBytes)
  await c.close()
  c=await startPilotControl(setup)
  assert.deepEqual(await c.lookupDeployment(requested),{...accepted,mounted:false})
  assert.equal(c.preview(runId,1,build1),undefined)
  assert.deepEqual(await c.deploy(requested),accepted.receipt)
  assert.deepEqual(await readFile(stagePath),stageBytes)
  assert.equal(accepts,1)
  const d1=await call('deploy',[source1,quality1])
  const qaInputs=[source1,input('deploy','deploy.receipt',d1.document)]
  await writeFile(stagePath,JSON.stringify({...accepted.receipt,confirmed:false}))
  assert.match((await call('qa',qaInputs)).error,/回执与当前候选不匹配/)
  await writeFile(stagePath,stageBytes)
  const bad=await call('qa',qaInputs)
  assert.equal(bad.verdict,'reject')
  assert.equal((await call('release',[source1,quality1,input('qa','qa.verdict',bad.document)])).ok,false)
  const second=await call('candidate',prereqs,2)
  const build2=(await readFile(join(out,runId,'candidate.json'),'utf8').then(JSON.parse)).build
  assert.notEqual(build1,build2)
  const source2=input('candidate','build.candidate',second.document)
  const q2=await call('quality',[source2],2)
  const quality2=input('quality','build.quality',q2.document)
  await assert.rejects(c.deploy({runId,round:1,build:build1}),/旧制品/)
  const nextRequest={runId,round:2,build:build2}
  const [left,right]=await Promise.all([c.deploy(nextRequest),c.deploy(nextRequest)])
  assert.deepEqual(left,right)
  assert.notEqual(left.requestKey,requestKey)
  assert.equal(accepts,2)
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

test('重启后精确部署意图有记录但缺签收，查单不可降成未派工或重派',async t=>{
  const out=await mkdtemp(join(tmpdir(),'bh-pilot-deploy-unknown-'))
  const token=randomBytes(32).toString('hex')
  const runId='wf-'+randomBytes(16).toString('hex')
  const build='b'.repeat(64),round=1
  const request={runId,round,build},requestKey=deploymentRequestKey(request)
  const dir=join(out,runId)
  await mkdir(dir)
  const intent={schema:'bh-pilot-deploy-intent/v1',runId,round,build,requestKey}
  const intentPath=join(dir,'deploy-intent-1.json')
  // A controller that dies after starting the deployment but before its
  // receipt rename leaves just this persisted exact intent.
  await writeFile(join(dir,'candidate.json'),JSON.stringify({build,round}))
  await writeFile(intentPath,JSON.stringify(intent))
  const c=await startPilotControl({out,token,platform:null,sources:[],verifyQuality:()=>{throw Error('不得重新执行 CI')}})
  t.after(async()=>{await c.close();await rm(out,{recursive:true,force:true})})
  const before=await readFile(intentPath)
  const view=await c.lookupDeployment(request)
  assert.deepEqual(view,{status:'pending',completion:'unknown',requestKey})
  await assert.rejects(c.deploy(request),/状态未知.*不得重新派工/)
  assert.equal(c.preview(runId,round,build),undefined)
  await assert.rejects(readFile(join(dir,'stage-1.json')),e=>e.code==='ENOENT')
  assert.deepEqual(await readFile(intentPath),before)
  await writeFile(intentPath,'null')
  assert.deepEqual(await c.lookupDeployment(request),view)
  await assert.rejects(c.deploy(request),/意图和当前候选不匹配/)
})

test('真实隔离进程已启动却丢终态写入，控制器重启后只读查单且不重派',async t=>{
  const out=await mkdtemp(join(tmpdir(),'bh-pilot-deploy-after-start-'))
  const token=randomBytes(32).toString('hex')
  const files=['storefront-chain.mjs','storefront-features.mjs','storefront-lab-page.mjs',
    'stock-settlement.mjs','warehouse-promise.mjs','catalog-matrix.mjs','bundle-plan.mjs']
  const sources=await Promise.all(files.map(async name=>({path:'commerce-rehearsal/'+name,
    content:await readFile(new URL('../commerce-rehearsal/'+name,import.meta.url),'utf8')})))
  let started=0,accepted=0
  const setup={out,token,platform:null,sources,verifyQuality:()=>({ok:true,testOnlyStub:true}),
    beforeDeployReceipt:()=>{started++;throw Error('模拟启动后、回执写入前断电')},
    afterDeployAccepted:()=>{accepted++}}
  let c=await startPilotControl(setup)
  t.after(async()=>{await c.close();await rm(out,{recursive:true,force:true})})
  const runId='wf-'+randomBytes(16).toString('hex')
  const scenario=cases['multi-warehouse']
  const input=(producer,key,text)=>({producer,key,digest:sha(text)})
  const api=async(gate,inputs)=>{
    const r=await fetch(c.url+'/gates',{method:'POST',headers:{authorization:'Bearer '+token},
      body:JSON.stringify({gate:'pilot-'+gate,runId,round:1,attempt:1,
        template:'公司研发试点 · '+scenario.title,project:scenario.systems[0],inputs})})
    return r.json()
  }
  const candidate=await api('candidate',[input('design','design.technical','设计'),input('accept','development.intake','签收')])
  assert.equal(candidate.ok,true,candidate.error)
  const pinned=input('candidate','build.candidate',candidate.document)
  const quality=await api('quality',[pinned])
  assert.equal(quality.ok,true,quality.error)
  const dir=join(out,runId)
  const {build}=JSON.parse(await readFile(join(dir,'candidate.json'),'utf8'))
  const request={runId,round:1,build}, requestKey=deploymentRequestKey(request)
  assert.equal((await c.lookupDeployment(request)).status,'not_found')
  await assert.rejects(c.deploy(request),/启动后、回执写入前断电/)
  assert.equal(started,1)
  assert.equal(accepted,0)
  const live=c.preview(runId,1,build)
  assert.equal((await fetch(live)).status,200)
  const intentPath=join(dir,'deploy-intent-1.json')
  const intentBytes=await readFile(intentPath)
  assert.equal(JSON.parse(intentBytes).requestKey,requestKey)
  await c.close()
  c=await startPilotControl(setup)
  assert.equal(c.preview(runId,1,build),undefined)
  assert.deepEqual(await c.lookupDeployment(request),{status:'pending',completion:'unknown',requestKey})
  const deployEvidence=await api('deploy',[pinned,input('quality','build.quality',quality.document)])
  assert.equal(deployEvidence.ok,false)
  assert.match(deployEvidence.error,/部署状态未知/)
  const replay=await Promise.allSettled([c.deploy(request),c.deploy(request)])
  assert.ok(replay.every(r=>r.status==='rejected'&&/不得重新派工/.test(r.reason.message)))
  assert.equal(c.preview(runId,1,build),undefined)
  assert.equal(started,1)
  assert.equal(accepted,0)
  assert.deepEqual(await readFile(intentPath),intentBytes)
  await assert.rejects(readFile(join(dir,'stage-1.json')),e=>e.code==='ENOENT')
})
