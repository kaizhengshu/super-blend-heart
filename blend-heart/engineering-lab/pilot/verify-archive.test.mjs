import {test} from 'node:test'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {reportArchive} from './report-archive.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {gzipSync,gunzipSync} from 'node:zlib'
import {verifyArchive} from './verify-archive.mjs'

const hash=x=>createHash('sha256').update(x).digest('hex')
const json=(path,value)=>put(path,JSON.stringify(value))
const put=(path,value)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,value)}
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const output='ℹ pass 52\nℹ fail 0\nℹ skipped 0\nℹ all files | 98.06 | 87.39 | 99.03 |\n'
function fixture(t,{dynamic=false}={}){
 const root=mkdtempSync(join(tmpdir(),'bh-archive-test-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const ids=['coupon-quote','cross-border','flash-stock','merchant-settlement','multi-warehouse','return-refund']
 const evidence=join(root,'evidence'), locations={}
 const cases=ids.map((id,i)=>{
  const runId='wf-'+String(i+1).padStart(32,'0'), rounds=id==='coupon-quote'?2:1
  const dir=locations[id]=join(evidence,runId)
  const delivery=join(root,'workflow-output',runId,'runs',runId)
  const text=label=>{const digest=hash(label);put(join(delivery,'artifacts',digest+'.md'),label);return digest}
  const technical={key:'design.technical',name:'contract.md',digest:text(id+' contract')}
  const count=dynamic?({'coupon-quote':1,'flash-stock':3,'multi-warehouse':2}[id]||0):0
  const dynamicFiles=Array.from({length:count},(_,i)=>({key:'design.bundle',name:'option-'+i+'.md',digest:text(id+' option '+i)}))
  const registered=[technical,...dynamicFiles]
  const view={inputs:[{key:technical.key,files:[{name:technical.name,digest:technical.digest}]},
    ...count?[{key:'design.bundle',files:dynamicFiles}]:[]]}
  const gates=Object.fromEntries(['designReview','discovery','qaSign','releaseSign','stageSign'].map(k=>[k,
    {status:'done',approval:{outcome:'approve',via:'human',note:'自动验收程序模拟操作者'}}]))
  json(join(dir,'last-run.json'),{id:runId,status:'done',inputs:{requestId:runId},nodes:{...gates,accept:{status:'done',handoffSnapshot:view}}})
  json(join(delivery,'manifest.json'),{id:runId,nodes:[{id:'accept',handoffSnapshot:view},
    {id:'design',registeredArtifacts:registered,operatorArchiveInventory:[{name:'review-draft.md',classification:'node-only'}]}]})
  let build,traceId
  for(let round=1;round<=rounds;round++){
   const files=[{path:'sample.mjs',content:'export const round='+round}],sources=files.map(f=>({path:f.path,sha256:hash(f.content)}))
   const packed=gzipSync(JSON.stringify({manifest:{id,runId,round,sources},files}))
   build=hash(packed)
   const shared={build,runId,round}, requestKey=hash(id+round), delegation={...shared,requestKey,deploymentId:'stage-'+requestKey}
   traceId=id+'-QA-'+round
   put(join(dir,'round-'+round+'-source.json.gz'),packed)
   json(join(dir,'deploy-intent-'+round+'.json'),{...shared,requestKey})
   json(join(dir,'stage-'+round+'.json'),delegation)
   json(join(dir,'deploy-'+round+'.json'),{...delegation,target:'isolated-staging',reportDigest:text(id+' deployed '+round)})
   const sourceFingerprint=hash(JSON.stringify(sources)), log='node-ci-'+sourceFingerprint+'.txt'
   put(join(evidence,'quality',log),output)
   json(join(dir,'quality-'+round+'.json'),{...shared,ok:true,testsPassed:52,sourceFingerprint,
     reportDigest:text(id+' quality '+round),log:'/quality/'+log,sha256:hash(output),coverage:{lines:98.06,branches:87.39,functions:99.03}})
   json(join(dir,'qa-'+round+'.json'),{...shared,candidateApp:{build},response:{traceId},log:{traceId},pass:round===rounds,
     reportDigest:text(id+' QA '+round)})
  }
  json(join(dir,'candidate.json'),{build})
  json(join(dir,'release.json'),{build,runId,round:rounds,target:'isolated-local-release',healthHttp:200,qaTrace:traceId,reportDigest:text(id+' released')})
  return {id,runId,rounds,handoff:registered.map(({key,name,digest})=>({key,file:name,sha256:digest}))}
 })
 json(join(evidence,'pilot-evidence.json'),{cases,imported:['catalog','gateway','inventory','storefront'],openCodeVersion:'1.18.19'})
 return {root,dir:locations['multi-warehouse']}
}

test('offline archive verifier rehashes seven packages, validates six cases and all fixed handoffs',t=>{
 const {root}=fixture(t)
 const r=verifyArchive(root)
 assert.equal(r.frozenPackages,7)
 assert.equal(r.cases.length,6)
 assert.ok(r.cases.every(c=>c.simulatedGates===5&&c.filesAtB===1))
 assert.throws(()=>verifyArchive(root,{dynamic:true}),/交接文件数不符/)
})

test('rejects mismatched snapshots, deploy intent, QA Trace, final release and original package bytes',t=>{
 const {root,dir}=fixture(t)
 for(const [file,mutate,error] of [
  ['last-run',x=>x.nodes.accept.handoffSnapshot.inputs[0].files.pop(),/档案绑定不符/],
  ['deploy-1',x=>x.requestKey='0'.repeat(64),/部署意图与版本台回执不符/],
  ['qa-1',x=>x.log.traceId='elsewhere',/QA 结论或 Trace 不符/],
  ['release',x=>x.build='0'.repeat(64),/模拟上线没有绑定/],
 ]){
  const path=join(dir,file+'.json'),original=readFileSync(path),modified=read(path)
  mutate(modified);json(path,modified)
  assert.throws(()=>verifyArchive(root),error)
  put(path,original)
 }
 const path=join(dir,'round-1-source.json.gz'),original=readFileSync(path),modified=Buffer.from(original)
 modified[4]^=1 // gzip modification time; source still decompresses identically.
 assert.deepEqual(gunzipSync(modified),gunzipSync(original))
 put(path,modified)
 assert.throws(()=>verifyArchive(root),/冻结源包摘要或轮次不符/)
 put(path,original)
 assert.equal(verifyArchive(root).frozenPackages,7)
})

test('rejects swapped CI stdout, a fabricated percentage, and unexpected logfile paths',t=>{
 const {root,dir}=fixture(t), qualityPath=join(dir,'quality-1.json')
 const original=read(qualityPath), path=join(root,'evidence','quality','node-ci-'+original.sourceFingerprint+'.txt')
 put(path,output.replace('pass 52','pass 51'))
 assert.throws(()=>verifyArchive(root),/CI 原始日志/)
 put(path,output)
 original.coverage.lines=100
 json(qualityPath,original)
 assert.throws(()=>verifyArchive(root),/CI 原始日志/)
 original.coverage.lines=98.06
 original.log='/quality/old-test.txt'
 json(qualityPath,original)
 assert.throws(()=>verifyArchive(root),/CI 原始日志/)
})

test('Chinese Markdown shows explicit modes, per-case counts and deduplicated CI',t=>{
 const fixed=fixture(t), dynamic=fixture(t,{dynamic:true})
 const a=reportArchive(fixed.root,'fixed'), b=reportArchive(dynamic.root,'dynamic')
 assert.match(a,/仅固定必交件/)
 assert.match(a,/秒杀库存 \| 1 \| 1 \| 5/)
 assert.match(b,/固定必交件＋按场景动态附件/)
 assert.match(b,/秒杀库存 \| 4 \| 1 \| 5/)
 assert.match(b,/优惠报价 \| 2 \| 2 \| 5/)
 assert.match(b,/2 组/)
 assert.match(b,/\| 1 \| 6 \| 52 \| 98.06%/)
 assert.match(b,/\| 2 \| 1 \| 52 \| 98.06%/)
 assert.ok(!b.includes(dynamic.root)&&!b.includes('contract.md')&&!b.includes('wf-'))
 assert.match(b,/不代表真实员工签字/)
})

test('report CLI emits no Markdown or internal paths on malformed, mismatched or unverified archives',t=>{
 const {root,dir}=fixture(t)
 const cli=fileURLToPath(new URL('report-archive.mjs',import.meta.url))
 const run=mode=>spawnSync(process.execPath,[cli,root,mode],{encoding:'utf8'})
 const valid=run('fixed')
 assert.equal(valid.status,0)
 assert.match(valid.stdout,/离线核验通过/)
 const assureFailure=result=>{
  assert.equal(result.status,1)
  assert.equal(result.stdout,'')
  assert.match(result.stderr,/未生成汇报/)
  assert.ok(!result.stderr.includes(root)&&!result.stderr.includes('wf-'))
 }
 assureFailure(run('dynamic'))
 const quality=read(join(dir,'quality-1.json'))
 put(join(root,'evidence','quality','node-ci-'+quality.sourceFingerprint+'.txt'),output.replace('pass 52','pass 51'))
 assureFailure(run('fixed'))
})

test('report refuses matching records if the optional handoff uses an undeclared key',t=>{
 const {root}=fixture(t,{dynamic:true})
 const evidencePath=join(root,'evidence','pilot-evidence.json')
 const evidence=read(evidencePath)
 const scenario=evidence.cases.find(c=>c.id==='flash-stock')
 for(const f of scenario.handoff)if(f.key==='design.bundle')f.key='design.unapproved'
 json(evidencePath,evidence)
 const statePath=join(root,'evidence',scenario.runId,'last-run.json')
 const state=read(statePath)
 state.nodes.accept.handoffSnapshot.inputs[1].key='design.unapproved'
 json(statePath,state)
 const archivePath=join(root,'workflow-output',scenario.runId,'runs',scenario.runId,'manifest.json')
 const archive=read(archivePath)
 archive.nodes.find(n=>n.id==='accept').handoffSnapshot=state.nodes.accept.handoffSnapshot
 for(const f of archive.nodes.find(n=>n.id==='design').registeredArtifacts)if(f.key==='design.bundle')f.key='design.unapproved'
 json(archivePath,archive)
 assert.throws(()=>reportArchive(root,'dynamic'),/扩展交接标识不符/)
})
