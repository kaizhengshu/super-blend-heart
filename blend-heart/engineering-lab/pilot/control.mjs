import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHash,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdir,readFile,writeFile,rename,lstat,link,unlink} from 'node:fs/promises'
import {join,relative} from 'node:path'
import {pathToFileURL} from 'node:url'
import {checkStorefront} from './check-storefront.mjs'
import {checkRequirements} from './check-requirements.mjs'
import {runP06Supervision} from './p06-supervision.mjs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {cases} from './cases.mjs'

const unpack=bytes=>JSON.parse(gunzipSync(bytes,{maxOutputLength:16*1024*1024}))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const isHash=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value)
const reqId=value=>typeof value==='string'&&/^wf-[a-f0-9]{32}$/.test(value)
const md=(title,result)=>'# '+title+'\n\n\x60\x60\x60json\n'+JSON.stringify(result,null,2)+'\n\x60\x60\x60\n'
const safeGate=/^pilot-(candidate|quality|deploy|qa|release)$/
const mountKey=(runId,round,build)=>runId+':'+round+':'+build
const intentSchema='bh-pilot-deploy-intent/v1'
const unknownDeployment='本轮部署状态未知：已登记原请求但未取得受理回执，不得重新派工；请先核对现场。'

export function deploymentRequestKey({runId,round,build}){
  assert.ok(reqId(runId)&&isHash(build)&&[1,2].includes(round),'无效的部署请求')
  return sha('bh-pilot-deploy/v1:'+runId+':'+round+':'+build)
}

export async function startPilotControl({out,token,platform,sources,verifyQuality,afterDeployAccepted,beforeDeployReceipt,p06Workers=false}){
  await mkdir(out,{recursive:true})
  const names=new Map(Object.entries(cases).map(([id,c])=>['公司研发试点 · '+c.title,id]))
  const active=new Set(), mountedApps=new Map(), mounting=new Map(), deploying=new Map()
  const warehouseKey='commerce-rehearsal/warehouse-promise.mjs'
  function p06Candidate(archive,build){
    const pin=archive.manifest.sources.filter(x=>x.path===warehouseKey)
    const file=archive.files.filter(x=>x.path===warehouseKey)
    assert.ok(pin.length===1&&file.length===1&&typeof file[0].content==='string'&&
      sha(file[0].content)===pin[0].sha256,'P06 区域源码未绑定至冻结制品')
    return {build,warehouseSha256:pin[0].sha256,warehouseSource:file[0].content}
  }
  const validP06=(proof,{runId,attempt,build,warehouseSha256})=>proof?.verdict==='candidate_ready'&&
    proof.parent?.runId===runId&&proof.parent?.nodeId==='qa'&&proof.parent?.attempt===attempt&&
    proof.candidateBuild===build&&proof.sourceDigest===warehouseSha256&&
    proof.approvalGranted===false&&proof.externalGatesChanged===false
  async function bootStorefront(dir,build,bytes,dataKind){
    const bundle=unpack(bytes)
    assert.match(build,/^[a-f0-9]{64}$/)
    const extract=join(dir,'frozen-'+build)
    await mkdir(extract,{recursive:true,mode:0o700})
    assert.ok((await lstat(extract)).isDirectory(),'解包目标不是专用目录')
    assert.match(dataKind||'staging',/^[a-z0-9-]{1,80}$/)
    assert.ok(Array.isArray(bundle.files)&&Array.isArray(bundle.manifest?.sources)&&
      bundle.files.length<=100&&bundle.files.length===bundle.manifest.sources.length&&
      new Set(bundle.files.map(file=>file.path)).size===bundle.files.length&&
      new Set(bundle.manifest.sources.map(file=>file.path)).size===bundle.files.length,'制品成员不唯一或无效')
    const files=['storefront-chain.mjs','storefront-features.mjs','storefront-lab-page.mjs',
      'stock-settlement.mjs','warehouse-promise.mjs','catalog-matrix.mjs','bundle-plan.mjs']
    for(const name of files){
      const key='commerce-rehearsal/'+name
      const exact=bundle.files.find(f=>f.path===key)
      const pinned=bundle.manifest.sources.find(f=>f.path===key)
      assert.ok(exact&&pinned?.sha256===sha(exact.content),'候选缺少可校验的四层应用源码：'+name)
      const path=join(extract,name)
      try{await writeFile(path,exact.content,{mode:0o600,flag:'wx'})}
      catch(e){if(e.code!=='EEXIST')throw e}
      assert.ok((await lstat(path)).isFile(),'解包目标不是普通文件')
      assert.equal(sha(await readFile(path)),pinned.sha256,'部署目录源码版本被篡改')
    }
    const {startStorefrontChain}=await import(pathToFileURL(join(extract,'storefront-chain.mjs')).href)
    // Test and simulated release boot distinct data files from the frozen source.
    return startStorefrontChain({stateFile:join(dir,(dataKind||'staging')+'-'+build+'.sqlite')})
  }
  const read=async(path,fallback)=>readFile(path,'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return fallback;throw e})
  const save=async(path,data)=>{
    await writeFile(path+'.tmp',JSON.stringify(data,null,2)+'\n',{mode:0o600})
    await rename(path+'.tmp',path)
  }
  const input=(b,node,key)=>b.inputs.find(x=>x.producer===node&&x.key===key&&isHash(x.digest))
  const verify=(b,node,key,record)=>assert.equal(input(b,node,key)?.digest,record?.reportDigest||'missing','未绑定本轮准确信据：'+key)
  const stage=(b,round)=>b.round===round
  const file=(dir,key)=>join(dir,key+'.json')
  const report=async(dir,key,result,title)=>{
    const document=md(title,result)
    const info={...result,reportDigest:sha(document)}
    await save(file(dir,key),info)
    return {result:info,document}
  }
  async function readRequest(req){
    const parts=[];let bytes=0
    for await(const part of req){bytes+=part.length;if(bytes>60000)throw Error('请求过大');parts.push(part)}
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  }
  async function deploymentInput({runId,round,build,requestKey=deploymentRequestKey({runId,round,build})}){
    assert.equal(requestKey,deploymentRequestKey({runId,round,build}),'部署请求标识不匹配')
    const dir=join(out,runId),candidate=await read(file(dir,'candidate'),null)
    assert.ok(candidate?.build===build&&candidate.round===round,'版本台不能部署旧制品')
    return {runId,round,build,requestKey,dir,candidate}
  }
  async function acceptedDeployment(scope){
    const {dir,runId,round,build,requestKey}=scope
    const record=await read(file(dir,'stage-'+round),null)
    if(!record)return null
    assert.ok(record.runId===runId&&record.round===round&&record.build===build&&record.confirmed===true&&
      (!record.requestKey||record.requestKey===requestKey),'部署回执与当前候选不匹配')
    return record
  }
  const intentPath=({dir,round})=>file(dir,'deploy-intent-'+round)
  async function readIntent(scope){
    const {runId,round,build,requestKey}=scope
    const intent=await read(intentPath(scope),undefined)
    if(intent===undefined)return null
    assert.ok(intent?.schema===intentSchema&&intent.runId===runId&&intent.round===round&&intent.build===build&&
      intent.requestKey===requestKey,'部署意图和当前候选不匹配，不能重新派工')
    return intent
  }
  async function reserveIntent(scope){
    const {runId,round,build,requestKey}=scope
    const path=intentPath(scope),temp=path+'.'+randomUUID()+'.tmp'
    await writeFile(temp,JSON.stringify({schema:intentSchema,runId,round,build,requestKey})+'\n',{flag:'wx',mode:0o600})
    try{
      // Publish a complete record atomically without overwriting an intent
      // from another controller. No staging effect precedes this link.
      await link(temp,path)
    }catch(error){
      if(error.code!=='EEXIST')throw error
      throw Error(unknownDeployment)
    }finally{await unlink(temp)}
  }
  async function lookupDeployment(request){
    const scope=await deploymentInput(request)
    const receipt=await acceptedDeployment(scope)
    const {requestKey}=scope
    if(receipt)return {status:'accepted',requestKey,receipt,mounted:mountedApps.has(mountKey(scope.runId,scope.round,scope.build))}
    if(deploying.has(requestKey))return {status:'pending',requestKey}
    // Keep the desk from offering a repeat dispatch while preserving the
    // distinction between an actively running request and an orphaned intent.
    try{
      if(await readIntent(scope))return {status:'pending',completion:'unknown',requestKey}
    }catch{
      // An unreadable or inconsistent intent is not affirmative proof that
      // no first dispatch occurred; show pending and forbid a retry.
      return {status:'pending',completion:'unknown',requestKey}
    }
    return {status:'not_found',requestKey}
  }
  async function ensureStaging(scope,bytes){
    const {dir,runId,round,build}=scope
    const key=mountKey(runId,round,build)
    if(mountedApps.has(key))return mountedApps.get(key)
    if(mounting.has(key))return mounting.get(key)
    const task=(async()=>{
      const app=await bootStorefront(dir,build,bytes)
      try{
        const health=await fetch(app.url+'/',{signal:AbortSignal.timeout(5000)})
        assert.ok(health.ok&&/商品|商城/.test(await health.text()),'测试环境商品页未就绪')
        mountedApps.set(key,app)
        return app
      }catch(error){await app.close();throw error}
    })()
    mounting.set(key,task)
    try{return await task}finally{mounting.delete(key)}
  }
  async function endpoint(b){
    const id=names.get(b.template)
    assert.ok(id&&b.project===cases[id].systems[0]&&reqId(b.runId)&&safeGate.test(b.gate),'未知演练任务')
    assert.ok(Array.isArray(b.inputs)&&b.inputs.length<=100&&Number.isSafeInteger(b.attempt)&&b.attempt>=1,'无效执行绑定')
    const dir=join(out,b.runId);await mkdir(dir,{recursive:true})
    const candidatePath=file(dir,'candidate')
    const prev=await read(candidatePath,null)
    if(b.gate==='pilot-candidate'){
      assert.ok(input(b,'design','design.technical')&&input(b,'accept','development.intake'),'技术契约和开发签收均为必需')
      assert.ok(stage(b,1)||id==='coupon-quote'&&stage(b,2),'试点只允许候选轮次')
      if(stage(b,2)){
        const old=await read(file(dir,'qa-1'),null)
        assert.equal(old?.pass,false,'没有首轮的真实失败证据，不允许使用修正版')
      }
      if(prev&&prev.round===b.round){assert.equal(prev.attempt,b.attempt,'本轮候选已固定，请不要重复构建');return {document:md('候选版本已冻结',prev.payload)}}
      const variant=id==='coupon-quote'&&stage(b,1)?'coupon-cap-legacy':'candidate'
      const manifest={schema:'bh-pilot-candidate/v1',id,variant,runId:b.runId,round:b.round,sources:sources.map(f=>({path:f.path,sha256:sha(f.content)}))}
      const bytes=gzipSync(JSON.stringify({manifest,files:sources}))
      const build=sha(bytes)
      const payload={...manifest,build,attempt:b.attempt,notes:['隔离试点的预置修订，不是 AI 自动改写现网代码','候选保留可复现源码快照和精确业务版本']}
      await writeFile(join(dir,'round-'+b.round+'-source.json.gz'),bytes,{flag:'wx',mode:0o600})
      const document=md('候选版本已冻结',payload)
      await save(candidatePath,{...payload,payload,reportDigest:sha(document)})
      return {document}
    }
    assert.ok(prev&&prev.id===id,'找不到当前候选')
    verify(b,'candidate','build.candidate',prev)
    const round=prev.round
    const packageBytes=await readFile(join(dir,'round-'+round+'-source.json.gz'))
    assert.equal(sha(packageBytes),prev.build,'构建字节摘要已变化')
    const archive=unpack(packageBytes),packaged=archive.manifest
    assert.deepEqual([packaged.id,packaged.runId,packaged.round,packaged.variant],[id,b.runId,round,prev.variant],'候选包身份不符')
    if(b.gate==='pilot-quality'){
      const checked=await verifyQuality({build:prev.build,archive})
      assert.ok(checked.ok,'本地 CI 或独立源码检查失败')
      const r=await report(dir,'quality-'+round,{build:prev.build,round,...checked},'独立 CR / CI 和覆盖率')
      return {document:r.document}
    }
    const quality=await read(file(dir,'quality-'+round),null)
    assert.equal(quality?.build,prev.build,'未通过本制品的 CI')
    const deployment={runId:b.runId,round,build:prev.build}
    const deploymentScope={...deployment,dir,requestKey:deploymentRequestKey(deployment)}
    const mounted=await acceptedDeployment(deploymentScope)
    if(!mounted&&await readIntent(deploymentScope))throw Error(unknownDeployment)
    assert.ok(mounted,'版本台尚未部署并确认这个制品')
    if(b.gate==='pilot-deploy'){
      verify(b,'quality','build.quality',quality)
      const r=await report(dir,'deploy-'+round,mounted,'本轮测试环境部署回执')
      return {document:r.document}
    }
    const useP06=id==='multi-warehouse'&&p06Workers
    if(b.gate==='pilot-qa'){
      assert.equal(b.round,round)
      verify(b,'deploy','deploy.receipt',await read(file(dir,'deploy-'+round),null))
      const race=await read(file(dir,'qa-'+round),null)
      if(race&&(!useP06||(race.attempt===b.attempt&&validP06(race.candidateApp?.p06Supervision,{
        runId:b.runId,attempt:b.attempt,...p06Candidate(archive,prev.build)})))){
        const {reportDigest,...payload}=race
        return {runId:b.runId,attempt:b.attempt,round:b.round,verdict:race.pass?'pass':'reject',summary:race.summary,document:md('真实接口与跟踪证据',payload)}
      }
      const stagingApp=await ensureStaging({runId:b.runId,round,build:prev.build,dir},packageBytes)
      const storefront=await checkStorefront(stagingApp.url,{cart:id==='flash-stock'})
      // No release approval before verifying the advanced workflows against
      // this exact staged candidate. The auxiliary service below is separate.
      let featureRequirements
      if(id==='flash-stock'){
        const qaClone=await bootStorefront(dir,prev.build,packageBytes,'qa-'+round+'-'+randomUUID())
        try{featureRequirements=await checkRequirements(qaClone)}finally{await qaClone.close()}
      }
      let p06Supervision
      if(useP06){
        const candidate=p06Candidate(archive,prev.build)
        const {dir:workerDir,report}=await runP06Supervision({out:dir,runId:b.runId,parentNode:'qa',parentAttempt:b.attempt,
          seedReviewRejection:true,frozenCandidate:candidate})
        assert.ok(validP06(report,{runId:b.runId,attempt:b.attempt,...candidate}),'P06 产物来源或跑次不一致')
        p06Supervision={...report,receiptDirectory:relative(dir,workerDir)}
      }
      const suffix=prev.variant==='coupon-cap-legacy'?'?variant=coupon-cap-legacy':''
      const http=await fetch(platform.url+'/v1/scenarios/'+id+'/run'+suffix,{method:'POST',headers:{Authorization:'Bearer '+platform.token},signal:AbortSignal.timeout(25000)})
      assert.ok(http.ok,'用例平台调用失败：'+http.status)
      const response=await http.json()
      assert.equal(response.scenarioId,id)
      assert.ok(response.traceId&&Array.isArray(response.steps)&&response.steps.length>=2&&Array.isArray(response.assertions))
      const trace=await fetch(platform.url+'/v1/traces/'+encodeURIComponent(response.traceId),{headers:{Authorization:'Bearer '+platform.token},signal:AbortSignal.timeout(10000)})
      assert.ok(trace.ok,'不能取得本轮 Trace')
      const log=await trace.json()
      assert.equal(log.traceId,response.traceId,'使用了不同 Trace')
      const pass=['pass','passed'].includes(response.status)
      assert.ok(pass||['fail','failed','reject'].includes(response.status),'未知验收结论')
      const summary=pass?'跨服务实测通过':'本轮实测失败，保留证据并返工'
      const r=await report(dir,'qa-'+round,{runId:b.runId,round,attempt:b.attempt,build:prev.build,pass,summary,
        candidateApp:{build:prev.build,traceIds:storefront.events.map(x=>x.traceId),...(p06Supervision&&{p06Supervision}),...(featureRequirements&&{featureRequirements,bench:'same-package-isolated-qa-data'})},
        auxiliaryPlatform:{buildBinding:'separate-staged-fixture-variant',variant:prev.variant,responseDigest:response.digest},
        response,log,storefront,...(featureRequirements&&{featureRequirements})},'真实接口与跟踪证据')
      return {runId:b.runId,attempt:b.attempt,round:b.round,verdict:pass?'pass':'reject',summary,document:r.document}
    }
    verify(b,'quality','build.quality',quality)
    const qa=await read(file(dir,'qa-'+round),null)
    verify(b,'qa','qa.verdict',qa)
    assert.ok(qa.pass&&qa.build===prev.build,'当前版本没有通过端到端验收')
    if(id==='flash-stock')assert.ok(qa.candidateApp?.featureRequirements?.results?.length>=30&&qa.candidateApp.build===prev.build,
      '未取得同制品进阶四层验收，不允许模拟放行')
    if(useP06)assert.ok(validP06(qa.candidateApp?.p06Supervision,{runId:b.runId,attempt:qa.attempt,...p06Candidate(archive,prev.build)}),
      '未取得同制品、同一 QA 跑次的 P06 候选证据，不允许模拟放行')
    const release=await bootStorefront(dir,prev.build,packageBytes,'release-'+randomUUID())
    let storefront
    let featureRequirements
    try{
      storefront=await checkStorefront(release.url,{cart:id==='flash-stock'})
      if(id==='flash-stock')featureRequirements=await checkRequirements(release)
    }finally{await release.close()}
    const pulse=await fetch(platform.url+'/v1/scenarios',{headers:{Authorization:'Bearer '+platform.token},signal:AbortSignal.timeout(10000)})
    assert.ok(pulse.ok,'模拟上线后健康检查未通过')
    const checks={runId:b.runId,round,build:prev.build,qaTrace:qa.response.traceId,
      target:'isolated-local-release',healthHttp:pulse.status,storefront,...(featureRequirements&&{featureRequirements}),previousArtifact:round>1?'round-1-source.json.gz':null,
      rollback:'候选源码归档可用；本步未演示切换上一活动版本，未连接生产'}
    const r=await report(dir,'release',checks,'模拟上线记录')
    return {document:r.document}
  }
  const server=createServer(async(req,res)=>{
    const send=(status,data)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
    if(req.method!=='POST'||req.url!=='/gates'||req.headers.authorization!=='Bearer '+token)return send(403,{ok:false})
    let owned
    try{
      const b=await readRequest(req)
      if(active.has(b.runId))return send(409,{ok:false})
      owned=b.runId;active.add(owned)
      return send(200,{ok:true,...await endpoint(b)})
    }catch(e){return send(200,{ok:false,error:String(e.message).slice(0,1000)})}
    finally{if(owned)active.delete(owned)}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return {url:'http://127.0.0.1:'+server.address().port,
    lookupDeployment,
    async deploy(request){
      const scope=await deploymentInput(request)
      const {dir,runId,round,build,requestKey,candidate}=scope
      if(deploying.has(requestKey))return deploying.get(requestKey)
      const task=(async()=>{
        // Lookup intention before effects, even after a process restart. A
        // confirmed SQLite staging store can be reopened without accepting a
        // second deployment or producing a second signed receipt.
        const previous=await acceptedDeployment(scope)
        if(previous&&mountedApps.has(mountKey(runId,round,build)))return previous
        if(!previous&&await readIntent(scope))throw Error(unknownDeployment)
        const quality=await read(file(dir,'quality-'+round),null)
        assert.equal(quality?.build,build,'未取得同制品 CI')
        const bytes=await readFile(join(dir,'round-'+round+'-source.json.gz'))
        assert.equal(sha(bytes),build,'构建字节摘要已变化')
        // Re-read the exact candidate after await points, then persist once
        // even if the first mount or the receipt write is interrupted.
        await deploymentInput(scope)
        if(!previous)await reserveIntent(scope)
        await ensureStaging(scope,bytes)
        await deploymentInput(scope)
        if(previous)return previous
        if(beforeDeployReceipt){
          await beforeDeployReceipt({runId,round,build,requestKey})
          await deploymentInput(scope)
        }
        const mounted={runId,round,build,variant:candidate.variant,target:'isolated-staging',
          operator:'测试演练操作者',confirmed:true,requestKey,deploymentId:'stage-'+requestKey}
        await save(file(dir,'stage-'+round),mounted)
        await afterDeployAccepted?.(structuredClone(mounted))
        return mounted
      })()
      deploying.set(requestKey,task)
      try{return await task}finally{deploying.delete(requestKey)}
    },
    preview:(id,round,build)=>mountedApps.get(mountKey(id,round,build))?.url,
    async manageProduct({runId,sku,revision,unitPriceCents}){
      assert.ok(reqId(runId)&&['keyboard','mug'].includes(sku),'无效的演练商品')
      const current=await read(file(join(out,runId),'candidate'),null)
      const app=current&&mountedApps.get(mountKey(runId,current.round,current.build))
      assert.ok(app,'请先部署本轮候选')
      const change=unitPriceCents!==undefined
      if(change)assert.ok(Number.isSafeInteger(revision)&&revision>0&&Number.isSafeInteger(unitPriceCents)&&unitPriceCents>=1&&unitPriceCents<=999999,'请填写正确的版本与金额（分）')
      const response=await fetch(app.url+'/api/products/'+sku,{signal:AbortSignal.timeout(5000),...(change&&{
        method:'PATCH',headers:{'Content-Type':'application/json',Authorization:'Bearer '+app.adminToken},
        body:JSON.stringify({revision,unitPriceCents})
      })})
      const result=await response.json()
      assert.ok(response.ok,response.status===409?'其他操作已修改价格，刷新后再提交':'商品系统没有接受此次操作')
      return result
    },
    async simulateSettlement({runId,type,orderId,mode,stock=false}){
      assert.ok(reqId(runId),'无效的演练批次')
      const current=await read(file(join(out,runId),'candidate'),null)
      const app=current&&mountedApps.get(mountKey(runId,current.round,current.build))
      assert.ok(app,'请先部署本轮候选')
      if(!stock){
        assert.ok(type==='payment'||type==='rule','只允许批准的合成事件')
        if(type==='payment')assert.match(orderId,/^[a-f0-9-]{36}$/,'从商品页复制测试订单号')
        else assert.ok(['reserve-on-order','deduct-on-payment'].includes(mode),'未知测试策略')
      }
      const stamp=Date.now(),event=type==='payment'?
        {type,id:'desk-event-'+orderId,orderId,paymentId:'desk-pay-'+orderId}:
        {type,id:'desk-rule-'+stamp,rule:{version:'desk-rule-'+stamp,mode,ttlMs:120000}}
      const response=await fetch(app.url+'/api/lab/settlement'+(stock?'/stock':''),{signal:AbortSignal.timeout(5000),...(!stock&&{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+app.adminToken},
        body:JSON.stringify(event)
      })})
      const result=await response.json()
      assert.ok(response.ok,'隔离测试事件未受理：'+String(result.code||response.status))
      return result
    },
    close:async()=>{
      await Promise.allSettled([...mountedApps.values()].map(app=>app.close()))
      await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))
    }}
}
