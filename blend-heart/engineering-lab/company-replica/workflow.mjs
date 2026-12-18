import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHash,randomUUID} from 'node:crypto'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {verifyLocalQuality} from './quality.mjs'
import {getScenario} from './scenarios.mjs'

const checklists={
  discussion:['产品文档已评审并确认范围'],
  staging:['版本平台已实际部署本轮版本','已确认当前制品可测试'],
  qaSign:['测试同事已复核用例及结果','已确认缺陷关闭'],
  releaseSign:['已人工复核 CRCA、覆盖率和依赖版本','本节点只批准模拟上线，不连接生产']
}
const hash=text=>createHash('sha256').update(text).digest('hex')
const need=({inputs},producer,key)=>inputs.some(x=>x.producer===producer&&x.key===key&&/^[a-f0-9]{64}$/.test(x.digest))
export async function operatorAPI(replica,token,operator){
  return async(role,path,value)=>{
    const response=await fetch(replica[role]+path,{headers:{...(operator?{Cookie:'operator='+operator}:{Authorization:'Bearer '+token}),'Content-Type':'application/json'},
      ...(value!==undefined?{method:'POST',body:JSON.stringify(value)}:{}),signal:AbortSignal.timeout(12000)})
    const data=await response.json()
    return {status:response.status,data}
  }
}
export async function startWorkflowControl({replica,serviceToken,root,probeStale=false,scenario=getScenario('mall')}){
  const api=await operatorAPI(replica,serviceToken)
  const active=new Set(), accepted=new Map(), deploymentProofs=new Map(), responseCache=new Map(), injectedStale=new Set()
  const server=createServer(async(req,res)=>{
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value))}
    if(req.method!=='POST'||req.url!=='/gates'||req.headers.authorization!=='Bearer '+serviceToken)return send(403,{ok:false})
    let locked
    try{
      let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>32768)return send(413,{ok:false})}
      const b=JSON.parse(raw)
      if(b.project!==scenario.systemId||!/^wf-[a-f0-9]{32}$/.test(b.runId)||!Array.isArray(b.inputs)||!Number.isInteger(b.attempt)||b.attempt<1||
        !['replica-spec','replica-release-candidate','replica-deploy-proof','replica-qa','replica-quality'].includes(b.gate))return send(422,{ok:false})
      const key=b.gate+':'+b.runId
      if(active.has(key))return send(409,{ok:false})
      active.add(key);locked=key
      let document,verdict,summary
      const candidate=b.inputs.find(x=>x.producer==='candidate'&&x.key==='build.candidate')
      const proof=b.inputs.find(x=>x.producer==='deploy-proof'&&x.key==='deploy.receipt')
      function receiptForCandidate(){
        const current=replica.snapshot()
        const release=current.active
        if(!candidate||!need(b,'candidate','build.candidate')||!release?.confirmed||release.runId!==b.runId||
          release.attempt!==candidate.attempt||release.commit!==current.pending?.commit||release.attempt!==current.pending?.attempt)
          throw Error('当前候选没有匹配且已确认的部署回执：请到版本平台部署并确认后重试回执核验')
        return release
      }
      if(b.gate==='replica-spec'){
        if(!need(b,'prd','product.prd'))throw Error('缺少确认后的产品文档')
        document=scenario.spec
      }else if(b.gate==='replica-release-candidate'){
        if(!need(b,'design','design.spec'))throw Error('缺少详细设计交接')
        if(b.round===2){
          const last=accepted.get(b.runId)
          if(last?.round!==1)throw Error('未找到本实例第一轮已核对的测试依据')
          const first=replica.snapshot().deployments.find(d=>d.build===last.build&&d.runId===b.runId&&d.attempt===last.candidateAttempt)
          if(!first?.confirmed)throw Error('第一轮确认制品无法核验')
          if(!last||last.pass||last.expectedDiscountCents!==scenario.candidateCap||last.quote?.body.discountCents!==scenario.baselineCap)
            throw Error('预置修复只适用于已证实的旧封顶缺陷')
        }
        if(![1,2].includes(b.round))throw Error('验收样例仅有两个逻辑轮次')
        const v=await replica.publish(scenario.id+'-test-'+b.round,b.round===1?scenario.baselineCap:scenario.candidateCap,b.runId,b.attempt)
        document='# 待测版本已登记\n\n- 版本：'+v.version+'\n- 源版本摘要：'+v.commit+'\n- 需人工在版本平台打包并部署；尚未放行测试。'
      }else if(b.gate==='replica-deploy-proof'){
        const release=receiptForCandidate()
        const frozen={runId:b.runId,round:b.round,build:release.build,candidateAttempt:candidate.attempt,candidateDigest:candidate.digest}
        document='# 部署回执核验\n\n'+JSON.stringify(frozen,null,2)
        deploymentProofs.set(b.runId,{...frozen,receiptDigest:hash(document)})
      }else if(b.gate==='replica-qa'){
        const release=receiptForCandidate()
        const frozen=deploymentProofs.get(b.runId)
        if(!proof||!need(b,'deploy-proof','deploy.receipt')||frozen?.round!==b.round||
          frozen.build!==release.build||frozen.candidateAttempt!==candidate.attempt||frozen.candidateDigest!==candidate.digest||frozen.receiptDigest!==proof.digest)
          throw Error('未锁定本轮确认制品，不能派发测试请求')
        const catalogue=await api('qa','/api/cases')
        const expected=scenario.case
        const designed=catalogue.data.cases?.find(x=>x.id===expected.id)
        if(catalogue.status!==200||designed?.sku!==expected.sku||designed.quantity!==expected.quantity||designed.expectedDiscountCents!==expected.expectedDiscountCents)
          throw Error('请在用例平台按设计登记 '+expected.id+'：'+expected.sku+' × '+expected.quantity+'，预期抵扣 '+expected.expectedDiscountCents+' 分')
        const cacheKey=JSON.stringify([b.runId,b.round,candidate.attempt,frozen.build,designed])
        let q=responseCache.get(cacheKey)
        if(!q){
          const r=await api('qa','/api/run',{id:expected.id,runId:b.runId,attempt:candidate.attempt})
          if(r.status!==200)throw Error('测试未启动：'+r.data.error)
          q=r.data
          if(q.runId!==b.runId||q.candidateAttempt!==candidate.attempt||q.build!==frozen.build)
            throw Error('测试结果与冻结制品不匹配')
          responseCache.set(cacheKey,q)
        }
        // Negative control is explicit and isolated: pair real current responses
        // with the real trace returned for the preceding release, once only.
        const prior=accepted.get(b.runId)
        const useStale=probeStale&&b.round===2&&prior?.round===1&&!injectedStale.has(b.runId)
        if(useStale)injectedStale.add(b.runId)
        const observed=useStale?prior:q
        let log
        try{log=await api('log','/api/logs?'+new URLSearchParams({traceId:observed.traceId,build:observed.build}))}
        catch{log={status:503,data:{}}}
        const events=log.data.events||[]
        const sql=events.filter(e=>e.kind==='sql'),business=events.filter(e=>e.kind==='business')
        const tracePass=log.status===200&&events.every(e=>e.traceId===q.traceId&&e.build===q.build)&&
          sql.filter(e=>e.event==='products.select'&&e.query.includes('?')).length===2&&
          sql.some(e=>e.event==='coupons.select'&&e.query.includes('?'))&&
          business.some(e=>e.event==='products.lookup')&&
          business.some(e=>e.event==='checkout.quote'&&e.discountCents===q.quote?.body.discountCents)
        // Incomplete infrastructure evidence is not a business defect and must not auto-rerun development.
        if(!tracePass){
          const msg='证据待核对：双接口已返回，但 SQL 或业务日志不是本轮制品、缺失或暂不可用。核实后只复查这次请求的日志，不重跑代码或部署。'
          await writeFile(join(root,'evidence-pending-round-'+b.round+'.json'),JSON.stringify({
            runId:b.runId,round:b.round,qaAttempt:b.attempt,requestTrace:q.traceId,build:q.build,
            observedTrace:log.data.traceId||null,observedBuild:log.data.build||null,correctResponse:q.pass,
            outcome:'evidence_pending',published:false
          },null,2)+'\n')
          return send(200,{ok:true,verdict:'evidence_pending',summary:msg,runId:b.runId,attempt:b.attempt,round:b.round})
        }
        verdict=q.pass?'pass':'reject'
        summary=q.pass?'双接口、SQL 与业务日志核对通过':'封顶不符合需求：预期 '+q.expectedDiscountCents+' 分，实际 '+q.quote?.body.discountCents+' 分'
        document='# 接口与日志验证报告\n\n'+summary+'\n\n- 版本：'+q.version+'\n- 制品 SHA-256：'+q.build+'\n- Trace ID：'+q.traceId+
          '\n- 商品查询 HTTP '+q.lookup.status+'；结算接口 HTTP '+q.quote?.status+'\n- SQL 记录 '+sql.length+' 条；业务日志 '+business.length+' 条。\n\n```json\n'+JSON.stringify({responses:{lookup:q.lookup,quote:q.quote},events},null,2)+'\n```\n'
        await writeFile(join(root,'report-round-'+b.round+'-attempt-'+b.attempt+'.md'),document)
        accepted.set(b.runId,{...q,round:b.round,reportDigest:hash(document)})
      }else if(b.gate==='replica-quality'){
        if(!need(b,'qa','qa.verdict'))throw Error('质量门禁不能使用未通过的接口验收报告')
        const q=accepted.get(b.runId)
        if(!q?.pass||!b.inputs.some(x=>x.producer==='qa'&&x.key==='qa.verdict'&&x.digest===q.reportDigest))throw Error('未找到与已交接报告一致的通过制品')
        const source=await replica.testedSource(q.build)
        const result=await verifyLocalQuality({stagingPath:source,scenario})
        document='# 本地代码质量证据\n\n- 实际部署制品：'+q.build+'\n- 通用计算基线（商城 domain）单测：'+result.passed+' 项通过；行 / 分支 / 函数覆盖率：'+result.coverage.join('% / ')+'%。\n- 测试服务语法通过；另有部署服务测试 '+result.stagingPassed+' 项，行 / 分支 / 函数覆盖率 '+result.stagingCoverage.join('% / ')+'%。以上均仅对应列明的文件。\n- Java POM 规则样例验证了拒绝 SNAPSHOT；不是对实际 Java 项目的扫描。\n- 公司 CRCA、空指针风险与异常日志规范保留人工签署；本地未冒充公司扫描器。'
        await writeFile(join(root,'quality.md'),document)
      }
      return send(200,{ok:true,document,verdict,summary,runId:b.runId,attempt:b.attempt,round:b.round})
    }catch(e){return send(200,{ok:false,error:String(e.message).slice(0,350)})}
    finally{if(locked)active.delete(locked)}
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  return {url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(r=>server.close(r))}
}

export async function prepareCompanyTemplate(backend,scenario=getScenario('mall')){
  const wrap=node=>({nodes:[node]})
  const ref=(nodeId,key)=>({type:'artifact',nodeId,key,kind:'report'})
  const script=(id,name,scriptId,key,refs)=>wrap({id,name,kind:'script',scriptId,systemId:scenario.systemId,expected:id+'.md',
    artifactOutputs:[{key,kind:'report',relativePath:id+'.md'}],...(refs?{inputRefs:refs}:{})})
  const human=(id,name)=>wrap({id,name,kind:'human',checklist:checklists[id]})
  const qa=script('qa','双接口、SQL 与业务日志验收','lab-replica-qa','qa.verdict',[ref('candidate','build.candidate'),ref('deploy-proof','deploy.receipt')])
  qa.nodes[0].loop={target:'candidate',mode:'all',limit:2}
  const template={name:(scenario.id==='mall'?'商城':scenario.label)+' · 公司式研发和测试闭环',steps:[
    script('prd','产品文档','input-index','product.prd'),
    human('discussion','产品讨论与范围确认'),
    script('design','详细设计 / Spec','lab-replica-spec','design.spec',[ref('prd','product.prd')]),
    script('candidate','开发完成 · 登记版本','lab-replica-release-candidate','build.candidate',[ref('design','design.spec')]),
    human('staging','人工打包部署并确认可测'),
    script('deploy-proof','核验本轮人工回执','lab-replica-deploy-proof','deploy.receipt',[ref('candidate','build.candidate')]),
    qa,
    script('quality','本地单测、覆盖率与规范证据','lab-replica-quality','quality.evidence',[ref('qa','qa.verdict')]),
    human('qaSign','测试同事确认与验收'),
    human('releaseSign','模拟上线门禁 · 人工确认'),
    wrap({id:'archive',name:'证据归档（不部署生产）',kind:'script',scriptId:'delivery',expected:'交付归档.md',inputRefs:[ref('quality','quality.evidence')]})
  ]}
  const {template:saved}=await backend.api('/templates',{template})
  return saved
}
export async function initiate(backend,scenario=getScenario('mall')){
  const saved=await prepareCompanyTemplate(backend,scenario)
  const start={source:saved.source||'personal',templateId:saved.id,digest:saved.digest,inputs:{systemIds:[scenario.systemId],requirement:scenario.requirement}}
  const {token}=await backend.api('/preview',start)
  return (await backend.api('/runs',{...start,token,requestKey:randomUUID()})).run
}

export async function replay({backend,replica,token,operator,initial,root,probe=false,probeStale=false,restartBackend,scenario=getScenario('mall')}){
  const path='/runs/'+initial.id, api=await operatorAPI(replica,token,operator)
  let run=initial
  const evidence={scenario:scenario.id,probe,probeStale}
  for(const [role,heading] of Object.entries({release:'测试环境发布台',qa:'用例验证平台',log:'日志'})){
    const login=await fetch(replica[role]+'/?operator='+operator,{redirect:'manual'})
    assert.equal(login.status,303)
    assert.match(login.headers.get('set-cookie'),/HttpOnly/)
    const page=await fetch(replica[role]+'/',{headers:{Cookie:login.headers.get('set-cookie').split(';')[0]}})
    assert.equal(page.status,200)
    assert.match(await page.text(),new RegExp(heading))
  }
  evidence.portals=3
  const service=await operatorAPI(replica,token)
  assert.equal((await service('release','/api/versions')).status,401)
  const wait=async(id,predicate)=>{
    for(let i=0;i<125;i++){
      ;({run}=await backend.api(path))
      if(predicate(run.nodes[id]))return
      const failed=Object.values(run.nodes).find(n=>n.status==='failed')
      if(failed)throw Error(failed.id+': '+failed.reason)
      await backend.api(path+'/tick',{})
      await delay(200)
    }
    throw Error('未进入预期状态：'+id+' '+JSON.stringify(Object.values(run.nodes).map(n=>[n.id,n.status,n.reason])))
  }
  const approve=async(id)=>backend.api(path+'/commands',{revision:run.revision,type:'approve',nodeId:id,
    checked:checklists[id],note:'隔离验收脚本模拟操作员操作，不是公司人员签署'})
  await wait('discussion',n=>n.review==='human')
  await approve('discussion')
  let previous
  for(let attempt=1;attempt<=2;attempt++){
    await wait('staging',n=>n.review==='human'&&n.round===attempt)
    assert.equal(run.nodes.candidate.attempt,attempt)
    assert.equal(run.nodes.qa.attempt,attempt-1+(probe&&attempt===2?1:0))
    const pending=replica.snapshot().pending
    assert.equal(pending.attempt,attempt)
    const register=async()=>assert.equal((await api('qa','/api/cases',scenario.case)).status,201)
    if(attempt===1&&!probe)await register()
    if(attempt===1&&probe){
      await approve('staging')
      await wait('deploy-proof',n=>n.status==='failed')
      assert.equal(run.nodes.qa.attempt,0)
      assert.match(run.nodes['deploy-proof'].reason,/没有匹配且已确认的部署回执/)
      evidence.earlySignDidNotDispatchQA=true
    }
    const rejectedOld=await api('release','/api/deploy',{version:attempt===1?'unregistered':previous.version})
    assert.equal(rejectedOld.status,409)
    const pendingQa=await api('qa','/api/cases')
    assert.equal(pendingQa.data.pending.version,pending.version)
    assert.equal(pendingQa.data.readyForTesting,false)
    assert.equal((await api('qa','/api/run',{id:scenario.case.id})).status,409)
    const d=await api('release','/api/deploy',{version:pending.version})
    assert.equal(d.status,201,JSON.stringify(d))
    assert.equal((await api('qa','/api/run',{id:scenario.case.id})).status,409)
    if(previous)assert.equal((await api('release','/api/confirm',{build:previous.build})).status,409)
    assert.equal((await api('release','/api/confirm',{build:d.data.build})).status,200)
    assert.equal((await api('qa','/api/cases')).data.readyForTesting,true)
    if(previous)assert.equal((await api('qa','/api/run',{id:scenario.case.id,expectedBuild:previous.build})).status,409)
    evidence.staleOperatorBuildRejected=!!previous
    evidence['round'+attempt]={deployment:d.data.build,version:d.data.version}
    previous=d.data
    if(attempt===1&&restartBackend){
      const before={revision:run.revision,stagingAttempt:run.nodes.staging.attempt,review:run.nodes.staging.review,
        candidateAttempt:run.nodes.candidate.attempt,qaAttempt:run.nodes.qa.attempt}
      backend=await restartBackend()
      ;({run}=await backend.api(path))
      assert.equal(run.id,initial.id)
      assert.equal(run.revision,before.revision)
      assert.equal(run.nodes.staging.attempt,before.stagingAttempt)
      assert.equal(run.nodes.staging.review,before.review)
      assert.equal(run.nodes.candidate.attempt,before.candidateAttempt)
      assert.equal(run.nodes.qa.attempt,before.qaAttempt)
      assert.equal(replica.snapshot().deployments.length,1)
      assert.equal((await api('qa','/api/cases')).data.reports.length,0)
      evidence.bhRestart={resumedSameApproval:true,externalReceiptPreserved:true,
        deploymentsBeforeApproval:1,qaCallsBeforeApproval:0}
    }
    if(attempt===1&&probe){
      await backend.api(path+'/commands',{revision:run.revision,type:'retry',nodeId:'deploy-proof'})
      await wait('qa',n=>n.status==='failed')
      assert.match(run.nodes.qa.reason,/按设计登记/)
      assert.equal(run.nodes.candidate.attempt,1)
      await register()
      await backend.api(path+'/commands',{revision:run.revision,type:'retry',nodeId:'qa'})
      evidence.qaRetryReusedCandidate=true
    }else await approve('staging')
  }
  if(probeStale){
    await wait('qa',n=>n.review==='question')
    assert.match(run.nodes.qa.reason,/证据待核对/)
    assert.equal(run.nodes.qa.receipt.reasonCode,'evidence_pending')
    assert.equal(run.nodes.qa.round,2)
    assert.equal(run.nodes.qa.publishedArtifacts?.length||0,0)
    assert.equal(run.nodes.quality.attempt,0)
    assert.equal(run.nodes.archive.attempt,0)
    assert.equal(run.nodes.candidate.attempt,2)
    assert.equal(replica.snapshot().deployments.length,2)
    const {data:before}=await api('qa','/api/cases')
    assert.equal(before.reports.length,2)
    assert.equal(before.reports.at(-1).pass,true)
    await backend.api(path+'/commands',{revision:run.revision,type:'answer',nodeId:'qa',note:'核对日志服务后，复查本次 Trace，勿重复请求或部署。'})
    evidence.staleEvidenceHeld=true
  }
  await wait('qaSign',n=>n.review==='human')
  assert.ok(run.nodes.qa.history.some(row=>row.receipt?.outcome==='reject'))
  assert.equal(run.nodes.qa.receipt.outcome,'pass')
  assert.equal(run.nodes.qa.publishedArtifacts[0].sourceAttempt,2+Number(probe)+Number(probeStale))
  assert.equal(run.nodes.archive.attempt,0)
  await approve('qaSign')
  await wait('releaseSign',n=>n.review==='human')
  assert.equal(run.nodes.archive.attempt,0)
  await approve('releaseSign')
  await wait('archive',n=>n.status==='done')
  assert.equal(run.status,'done')
  assert.notEqual(evidence.round1.deployment,evidence.round2.deployment)
  const {data}=await api('qa','/api/cases')
  assert.equal(data.reports.length,2)
  assert.deepEqual(data.reports.map(r=>[r.pass,r.quote.body.discountCents]),[[false,scenario.baselineCap],[true,scenario.candidateCap]])
  evidence.results=data.reports.map(({traceId,quote,pass})=>({traceId,discount:quote.body.discountCents,pass}))
  for(const result of data.reports){
    const wrong=data.reports.find(row=>row.build!==result.build)
    const cross=await api('log','/api/logs?'+new URLSearchParams({traceId:result.traceId,build:wrong.build}))
    assert.equal(cross.status,200)
    assert.deepEqual(cross.data.events,[])
  }
  if(probeStale)evidence.recheckedSameTraceWithoutRerun=true
  evidence.runId=run.id
  evidence.status=run.status
  evidence.quality=run.nodes.quality.status
  evidence.gates=['discussion','staging','qaSign','releaseSign']
  await writeFile(join(root,'replay-evidence.json'),JSON.stringify(evidence,null,2)+'\n')
  return evidence
}
