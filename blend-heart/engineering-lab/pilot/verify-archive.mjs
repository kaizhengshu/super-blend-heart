// Independent, offline check of a completed six-scenario pilot. This does not
// import the code under test, start a service, or execute anything in the archive.
import {createHash} from 'node:crypto'
import {readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'

const baseCases=['coupon-quote','cross-border','flash-stock','merchant-settlement','multi-warehouse','return-refund']
const dynamicExtras={'flash-stock':3,'coupon-quote':1,'multi-warehouse':2}
const gates=['designReview','discovery','qaSign','releaseSign','stageSign']
const sha=value=>createHash('sha256').update(value).digest('hex')
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const idPattern=/^wf-[0-9a-f]{32}$/
const digestPattern=/^[0-9a-f]{64}$/
const compare=(a,b)=>String(a).localeCompare(String(b),'en')
const sorted=items=>[...items].sort(compare)
const tuples=rows=>sorted(rows.map(row=>JSON.stringify(row)))
const artifact=(root,d,label)=>{
  assert.match(d,digestPattern,label)
  assert.equal(sha(readFileSync(join(root,'artifacts',d+'.md'))),d,label)
}

function verifyCiLog(evidence,quality,id){
  const label=id+' · CI 原始日志没有证明所报告的测试和覆盖率'
  const file='node-ci-'+quality.sourceFingerprint+'.txt'
  // Recognize only the pilot's two filenames, never a path supplied by a report.
  const legacy=quality.log==='/quality/node-ci-coverage.txt'
  assert.ok(legacy||quality.log==='/quality/'+file,label)
  const log=readFileSync(join(evidence,'quality',legacy?'node-ci-coverage.txt':file),'utf8')
  assert.equal(sha(log),quality.sha256,label)
  assert.ok(digestPattern.test(quality.sha256),label)
  const count=name=>Number(log.match(new RegExp('^(?:#|ℹ) '+name+' (\\d+)\\s*$','m'))?.[1]??NaN)
  const row=log.match(/^(?:#|ℹ)\s+all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/m)
  assert.ok(count('pass')===quality.testsPassed&&count('fail')===0&&count('skipped')===0&&row,label)
  assert.deepEqual(row.slice(1,4).map(Number),['lines','branches','functions'].map(key=>quality.coverage?.[key]),label)
}

export function verifyArchive(root,{dynamic=false,includeQuality=false}={}){
  const evidence=join(root,'evidence')
  assert.ok(!existsSync(join(evidence,'pilot-failure.json')),'试点已有失败记录')
  const m=read(join(evidence,'pilot-evidence.json'))
  assert.match(m.openCodeVersion,/^1\.\d+\.\d+(?:[-+][\w.-]+)?$/,'需要记录实际 OpenCode v1 版本')
  assert.deepEqual(sorted(m.imported),['catalog','gateway','inventory','storefront'],'四层登记项目不符')
  assert.deepEqual(sorted(m.cases.map(c=>c.id)),baseCases,'场景有遗漏或重复')
  assert.equal(new Set(m.cases.map(c=>c.runId)).size,baseCases.length,'重复使用同一实例')
  let frozenPackages=0
  const qualityBySource=new Map()
  const cases=[...m.cases].sort((a,b)=>compare(a.id,b.id)).map(c=>{
    const {id,runId,rounds}=c
    const need=(condition,label)=>assert.ok(condition,id+' · '+label)
    assert.match(runId,idPattern)
    const dir=join(evidence,runId)
    const json=name=>read(join(dir,name+'.json'))
    const {id:recordId,status,inputs,nodes}=json('last-run')
    need(status==='done'&&recordId===runId&&Object.values(nodes).every(n=>n.status==='done'),'实例未完整完成')
    assert.match(inputs.requestId,idPattern)
    const delivery=join(root,'workflow-output',inputs.requestId,'runs',runId)
    const archive=read(join(delivery,'manifest.json'))
    const design=archive.nodes.find(n=>n.id==='design'),accept=archive.nodes.find(n=>n.id==='accept')
    const bound=nodes.accept.handoffSnapshot
    need(archive.id===runId&&bound?.inputs?.length&&accept,'缺少本实例交接档案')
    assert.deepEqual(accept.handoffSnapshot,bound,id+' · B 的在线记录与档案绑定不符')
    const files=bound.inputs.flatMap(x=>x.files.map(f=>[x.key,f.name,f.digest]))
    const optionalCount=dynamic?dynamicExtras[id]||0:0
    const expected=1+optionalCount
    need(files.length===expected&&files.filter(([key])=>key==='design.technical').length===1&&
      tuples(files).length===new Set(tuples(files)).size,id+' · 正式交接文件数不符')
    need(files.filter(([key])=>key==='design.bundle').length===optionalCount,'扩展交接标识不符')
    assert.deepEqual(tuples(files),tuples(c.handoff.map(f=>[f.key,f.file,f.sha256])),id+' · B 的绑定与摘要不符')
    assert.deepEqual(tuples(files),tuples(design.registeredArtifacts.map(f=>[f.key,f.name,f.digest])),id+' · 送达与设计发布不符')
    const drafts=design.operatorArchiveInventory.filter(f=>f.name==='review-draft.md')
    need(drafts.length&&drafts.every(f=>f.classification==='node-only')&&
      files.every(([,name])=>name!=='review-draft.md'),'评审稿未留档或未隔离')
    for(const [,,digest] of files)artifact(delivery,digest,id+' · B 接收正文摘要不符')
    const signed=Object.keys(nodes).filter(k=>nodes[k].approval?.outcome==='approve')
    assert.deepEqual(sorted(signed),gates,id+' · 外层人工节点数不符')
    need(signed.every(k=>nodes[k].approval.via==='human'&&
      nodes[k].approval.note?.includes('自动验收程序模拟操作者')),'模拟签字未标明')
    need(rounds===(id==='coupon-quote'?2:1),'QA 轮次不符')
    frozenPackages+=rounds
    const builds=[]
    let qa
    for(let round=1;round<=rounds;round++){
      const bytes=readFileSync(join(dir,'round-'+round+'-source.json.gz'))
      const build=sha(bytes)
      builds.push(build)
      const {manifest,files:sourceFiles}=JSON.parse(gunzipSync(bytes,{maxOutputLength:32*1024*1024}))
      need(manifest.id===id&&manifest.runId===runId&&manifest.round===round,'冻结源包身份不符')
      const sourcePaths=manifest.sources.map(s=>s.path)
      need(sourcePaths.length>0&&sourcePaths.length===new Set(sourcePaths).size,'源码清单重复或为空')
      assert.deepEqual(tuples(manifest.sources.map(s=>[s.path,s.sha256])),
        tuples(sourceFiles.map(s=>[s.path,sha(s.content)])),id+' · 冻结源文件摘要不符')
      const intent=json('deploy-intent-'+round),stage=json('stage-'+round),deploy=json('deploy-'+round),quality=json('quality-'+round)
      qa=json('qa-'+round)
      need([intent,stage,deploy,quality,qa].every(r=>r.build===build&&r.round===round),'冻结源包摘要或轮次不符')
      need([intent,stage,deploy,qa].every(r=>r.runId===runId),'回执属于其他实例')
      need(digestPattern.test(intent.requestKey)&&intent.requestKey===stage.requestKey&&intent.requestKey===deploy.requestKey&&
        stage.deploymentId===deploy.deploymentId&&!!deploy.deploymentId&&deploy.target==='isolated-staging','部署意图与版本台回执不符')
      need(quality.ok===true&&quality.testsPassed>0&&quality.sourceFingerprint===sha(JSON.stringify(manifest.sources)),'CI 未绑定冻结源码')
      verifyCiLog(evidence,quality,id)
      if(includeQuality){
        const {testsPassed,coverage,sourceFingerprint}=quality
        const verified={testsPassed,coverage:Object.fromEntries(['lines','branches','functions'].map(k=>[k,coverage[k]]))}
        const previous=qualityBySource.get(sourceFingerprint)
        if(previous){
          assert.deepEqual(previous.verified,verified,id+' · 同一份源码的 CI 指标不一致')
          previous.packages++
        }else qualityBySource.set(sourceFingerprint,{verified,packages:1})
      }
      need(qa.pass===(round===rounds)&&qa.candidateApp.build===build&&qa.response.traceId&&qa.response.traceId===qa.log.traceId,'QA 结论或 Trace 不符')
      for(const evidence of [deploy,quality,qa])artifact(delivery,evidence.reportDigest,id+' · QA/部署/CI 的档案正文不符')
    }
    const latest=json('candidate'),release=json('release')
    need(new Set(builds).size===rounds&&latest.build===builds.at(-1)&&release.build===latest.build&&
      release.qaTrace===qa.response.traceId&&release.round===rounds&&release.runId===runId&&
      release.target==='isolated-local-release'&&release.healthHttp===200,'模拟上线没有绑定最终制品及 QA')
    artifact(delivery,release.reportDigest,id+' · 模拟上线的档案正文不符')
    return {id,filesAtB:expected,qaRounds:rounds,simulatedGates:signed.length}
  })
  return {mode:dynamic?'dynamic':'fixed',openCode:m.openCodeVersion,frozenPackages,cases,
    ...(includeQuality&&{qualitySources:[...qualityBySource.values()].map(({verified,packages})=>({...verified,packages}))}),
    scope:'隔离真实制品和证据；模型与外层签字为替身，不作为公司生产验收。'}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [root,mode,...extra]=process.argv.slice(2)
  try{
    assert.ok(root&&['fixed','dynamic'].includes(mode)&&!extra.length,'用法: node verify-archive.mjs <已结束的试点运行目录> fixed|dynamic')
    console.log(JSON.stringify(verifyArchive(root,{dynamic:mode==='dynamic'}),null,2))
  }catch(error){console.error('试点档案核对失败：'+error.message);process.exitCode=1}
}
