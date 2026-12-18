import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewEvidence,createReviewArtifactReader} from '../src/workflows/run/reviewEvidence.js'

const document=(name,digest)=>({name,digest:digest.repeat(64),size:60})
const quality={id:'quality',name:'质量核对',kind:'script'}
const qa={id:'qa',name:'接口、SQL 和日志',kind:'script'}
const review={id:'sign',name:'测试签核',kind:'human'}
const report=document('qa.md','a'), checked=document('quality.md','b')
const qaRef={...report,artifactKey:'qa.verdict',sourceAttempt:5}
const qualityRef={...checked,artifactKey:'quality.evidence',sourceAttempt:6}
function fixture(){
 return {id:'wf-review',revision:23,template:{steps:[{nodes:[qa]},{nodes:[quality]},{nodes:[review]}]},nodes:{
   qa:{id:'qa',status:'done',round:2,attempt:5,receipt:{outcome:'pass',artifacts:[report]},
     history:[{attempt:3,receipt:{outcome:'pass',artifacts:[report]}}]},
   quality:{id:'quality',status:'done',attempt:6,receipt:{outcome:'pass',artifacts:[checked]},
     publishedArtifacts:[qualityRef],boundInputs:[{nodeId:'qa',role:'upstream',attempt:5,artifacts:[qaRef]}]},
   sign:{id:'sign',status:'review',attempt:1,dependencies:[]},
 }}
}

test('human review opens exact latest quality publication and its explicit QA evidence, not same bytes from prior round',()=>{
 const run=fixture()
 const rows=reviewEvidence(run,review).records
 assert.deepEqual(rows.map(x=>[x.scope,x.item?.node.id,x.item?.attempt.attempt]),[
   ['前序已发布材料','quality',6],['前序材料引用','qa',5]])
 assert.equal(rows[1].slot,'qa.verdict')
})

test('model or script review uses frozen actual input, not live dependency view',()=>{
 const run=fixture(), state=run.nodes.quality
 state.status='review'
 state.dependencies=[{nodeId:'qa',role:'upstream',attempt:3,artifacts:[{...qaRef,sourceAttempt:3}]}]
 assert.deepEqual(reviewEvidence(run,quality).records.map(row=>[row.scope,row.item?.attempt.attempt]),[
   ['本次回执',6],['实际输入',5]])
})

test('evidence pending does not promote a previous QA report even if a document has the same title',()=>{
 const run=fixture()
 run.nodes.qa={...run.nodes.qa,attempt:7,round:3,status:'review',receipt:{outcome:'question',reasonCode:'evidence_pending'},
   history:[...run.nodes.qa.history,{attempt:5,receipt:run.nodes.qa.receipt}]}
 const evidence=reviewEvidence(run,qa)
 assert.equal(evidence.round,3)
 assert.equal(evidence.attempt,7)
 assert.equal(evidence.waiting,true)
 assert.equal(evidence.hasReport,false)
 assert.deepEqual(evidence.records,[])
})

test('frozen dependency with unresolved source is marked unavailable; no substitute is chosen',()=>{
 const run=fixture()
 run.nodes.quality.boundInputs[0].artifacts[0]={...qaRef,sourceAttempt:999}
 const rows=reviewEvidence(run,quality).records
 assert.equal(rows[1].attempt,999)
 assert.equal(rows[1].item,undefined)
})

test('opening a different file cancels the exact previous read and ignores its late response',async()=>{
 const run=fixture()
 const items=reviewEvidence(run,review).records
 const calls=[], events=[]
 const reader=createReviewArtifactReader((id,digest,signal)=>{
   const defer=Promise.withResolvers()
   calls.push({id,digest,signal,defer})
   return defer.promise
 },value=>events.push(value))
 const older=reader.open(items[0],run.id)
 const newest=reader.open(items[1],run.id)
 assert.equal(calls[0].signal.aborted,true)
 assert.deepEqual(calls.map(c=>[c.id,c.digest]),[[run.id,checked.digest],[run.id,report.digest]])
 calls[1].defer.resolve({content:'当前 Trace 和日志'})
 await newest
 calls[0].defer.resolve({content:'旧响应不可覆盖'})
 await older
 assert.deepEqual(events.at(-1),{key:items[1].key,content:'当前 Trace 和日志'})
})

test('actual approval and QA recheck dialogs render exact evidence and keep checklists and answers in place',async()=>{
 const [{createServer},{renderToString},{createSSRApp,h},{createRouter,createMemoryHistory},
        {fileURLToPath},{mkdtemp,rm},{tmpdir},{join}]=await Promise.all([
   import('vite'),import('vue/server-renderer'),import('vue'),import('vue-router'),
   import('node:url'),import('node:fs/promises'),import('node:os'),import('node:path')
 ])
 const root=fileURLToPath(new URL('../',import.meta.url))
 const cacheDir=await mkdtemp(join(tmpdir(),'bh-review-evidence-vite-'))
 const vite=await createServer({root,cacheDir,optimizeDeps:{noDiscovery:true,include:[]},
   server:{middlewareMode:true,hmr:false},appType:'custom'})
 try{
   const {default:Dialog}=await vite.ssrLoadModule('/src/workflows/run/CommandDialog.vue')
   async function render(run,node,type){
     const router=createRouter({history:createMemoryHistory(),routes:[
       {path:'/entry',component:{render:()=>null}},
       {path:'/flows/instances/:id/document',name:'workflow-document',component:{render:()=>null}}
     ]})
     const app=createSSRApp({render:()=>h(Dialog,{run,node,type})}).use(router)
     await router.push('/entry')
     await router.isReady()
     return (await renderToString(app)).replace(/<!--[^]*?-->/g,'')
   }
   const run=fixture(), node={...review,checklist:['核对本轮日志']}
   const approval=await render(run,node,'approve')
   assert.match(approval,/本次核对依据/)
   assert.match(approval,/查看正文 qa.md/)
   assert.match(approval,/前序材料引用 · 接口、SQL 和日志 · 第 5 次/)
   assert.match(approval,/逐项核对/)
   assert.match(approval,/核对本轮日志/)
   assert.doesNotMatch(approval,/前序材料引用 · 接口、SQL 和日志 · 第 3 次/)
   run.nodes.qa={...run.nodes.qa,status:'review',review:'question',round:3,attempt:7,
     receipt:{reasonCode:'evidence_pending',summary:'只复查本次请求的日志。'}}
   const QA=await render(run,qa,'answer')
   assert.match(QA,/本轮没有可读取的日志报告/)
   assert.match(QA,/日志核对说明/)
   assert.doesNotMatch(QA,/查看正文 qa.md/)
 }finally{
   await vite.close()
   await rm(cacheDir,{recursive:true,force:true})
 }
})
