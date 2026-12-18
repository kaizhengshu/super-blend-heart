import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {installConsole} from './helpers/isolated-console.mjs'
import {evaluate} from '../../tools/bh-batch-runner/acceptance.mjs'
import {decideBatch} from '../../tools/bh-batch-runner/acceptance-command.mjs'
import {createRunRecord,patchRun,readRun,listRuns} from '../../.opencode/lib/bh-batch-runs-lib.js'
import {writeJobsDoc} from '../../.opencode/lib/bh-batch-jobs-lib.js'

const note=(x)=>console.log(JSON.stringify(x))
const body='{"checked":true}'
const reportBody='# 验收说明\n\n- 相同正文：库存口径已核对，单位为件。'
const simple=(id, extra={})=>({id,name:id,kind:'prompt',prompt:'按隔离样例核对库存',expected:'核对报告.md',...extra})
const control=(app,r,type,nodeId,more={})=>app.request('POST','/runs/'+r.id+'/commands',{
 type,nodeId,revision:r.revision,...more})
async function setup(t,decide){
 const dir=mkdtempSync(join(tmpdir(),'bh-identity-audit-'))
 const {root,home}=installConsole(dir)
 const env={BH_CONFIG_HOME:home,BLEND_HEART_USER_CONFIG:home,SUPERAGENT_STATE_DIR:join(root,'control/superagent'),BH_BATCH_STUB:'1'}
 const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]))
 Object.assign(process.env,env)
 t.after(()=>{for(const [k,v] of Object.entries(saved))if(v===undefined)delete process.env[k];else process.env[k]=v;rmSync(dir,{recursive:true,force:true,maxRetries:3})})
 const load=p=>import(pathToFileURL(join(root,p)).href)
 const {createBhAdapter}=await load('tools/bh-console-api/workflows/adapter.mjs')
 const {createWorkflow}=await load('agentic-workflow/workflow/index.mjs')
 const sent=[]
 const provider={available:()=>true,execute:data=>{sent.push(data)},name:'synthetic-local',designGate:true}
 const built=createBhAdapter(root,provider)
 const make=()=>createWorkflow({state:join(dir,'state'),personal:join(dir,'mine'),output:join(dir,'out'),adapter:{...built,...(decide&&{decide})}})
 const app=make()
 const launch=async(groups,key='audit')=>{
  const {template}=await app.request('POST','/templates',{template:{name:'隔离原跑次核验',steps:groups.map(nodes=>({nodes}))}})
  const params={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'合成库存口径要求'}}
  const {token}=await app.request('POST','/preview',params)
  return (await app.request('POST','/runs',{...params,token,requestKey:key})).run
 }
 const tick=async(r,instance=app)=>(await instance.request('POST','/runs/'+r.id+'/tick',{})).run
 const send=(id)=>sent.findLast(x=>x.node.id===id)
 const finish=(x,override={})=>{
  const docs=[{name:'核对报告.md',content:reportBody}]
  const report={bindingKey:x.binding.key,outcome:'pass',summary:'同正文不同来源',completed:true,documents:docs,...override}
  return patchRun(root,x.runId,{status:'success',finishedAt:new Date().toISOString(),workflowReport:report})
 }
 return {dir,root,app,make,launch,tick,send,finish,sent,built}
}

test('定时任务：同正文两跑次的人工令牌不可互用，重查只检查原文且重复 ACK 不发工',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'bh-timed-identity-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const job={id:'inventory',name:'核对库存',kind:'prompt',prompt:'run fixture',acceptCriteria:'核对库存单位',acceptManual:true,
  delivery:{type:'file',file:{path:'out/latest.json'}}}
 writeJobsDoc(dir,{jobs:[job]})
 const first=createRunRecord(dir,{jobId:job.id,status:'needs_user'})
 const second=createRunRecord(dir,{jobId:job.id,status:'needs_user'})
 const set=async(r)=>patchRun(dir,r.id,{acceptance:await evaluate(job,body,async()=>{throw Error('模拟验收连接不可用')}),acceptanceJob:job,outputText:body,technicalStatus:'success'})
 const a=await set(first),b=await set(second)
 assert.equal(a.acceptance.status,'unknown')
 assert.equal(b.acceptance.status,'unknown')
 assert.equal(existsSync(join(dir,'out/latest.json')),false)
 await assert.rejects(decideBatch(dir,b.id,{action:'recheck',token:a.acceptance.token}),/状态已改变/)
 let reviewed=0
 const recheck=await decideBatch(dir,a.id,{action:'recheck',token:a.acceptance.token},async(_root,criteria,text)=>{
   reviewed++;assert.equal(text,body);return {status:'passed',reason:'正确'}
 })
 assert.equal(reviewed,1);assert.equal(recheck.id,a.id);assert.equal(recheck.status,'needs_user')
 assert.equal(recheck.acceptance.status,'manual')
 assert.equal(readRun(dir,b.id).acceptance.token,b.acceptance.token)
 const approve={action:'approve',token:recheck.acceptance.token}
 await assert.rejects(decideBatch(dir,b.id,approve),/状态已改变/)
 const done=await decideBatch(dir,a.id,approve)
 assert.equal(done.status,'success')
 await assert.rejects(decideBatch(dir,a.id,approve),/状态已改变/)
 assert.equal(listRuns(dir).length,2)
 assert.equal(readRun(dir,b.id).status,'needs_user')
 note({test:'batch-distinct-token',sourceRun:a.id,otherRun:b.id,judgeCalls:reviewed,noNewRun:true})
})

test('编排：同正文但错误节点回执不推进，旧跑次成功不替代新跑次，人工 ACK 不重放',async t=>{
 const h=await setup(t)
 let run=await h.launch([[simple('left',{manual:true}),simple('right',{manual:true})],[simple('next')]])
 const A=h.send('left'), B=h.send('right')
 assert.ok(A&&B&&A.runId!==B.runId&&A.binding.key!==B.binding.key)
 h.finish(A)
 h.finish(B,{bindingKey:A.binding.key})
 run=await h.tick(run)
 assert.equal(run.nodes.left.status,'review')
 assert.equal(run.nodes.right.status,'failed')
 assert.match(run.nodes.right.reason,/不属于当前节点/)
 assert.equal(h.send('next'),undefined)
 run=(await control(h.app,run,'retry','right')).run
 const retry=h.send('right')
 assert.notEqual(retry.runId,B.runId)
 assert.notEqual(retry.binding.key,B.binding.key)
 h.finish(B)
 run=await h.tick(run,h.make())
 assert.equal(run.nodes.right.status,'running')
 assert.equal(run.nodes.right.execution.runId,retry.runId)
 h.finish(retry)
 run=await h.tick(run)
 assert.equal(run.nodes.left.receipt.artifacts[0].digest,run.nodes.right.receipt.artifacts[0].digest)
 assert.equal(run.nodes.left.status,'review')
 assert.equal(run.nodes.right.status,'review')
 const previous=run
 run=(await control(h.app,run,'approve','right',{checked:[]})).run
 assert.equal(run.nodes.left.status,'review')
 assert.equal(run.nodes.right.status,'done')
 await assert.rejects(control(h.app,previous,'approve','right',{checked:[]}),/版本|变化/)
 assert.equal(h.send('next'),undefined)
 run=(await control(h.app,run,'approve','left',{checked:[]})).run
 assert.ok(h.send('next'))
 note({test:'workflow-same-body-distinct-binding',old:B.runId,current:retry.runId,neverUsedOld:true,nextAfterBoth:true})
})

test('编排：执行已成功，外层判定不明仍等待；重查同一次原件只换判定键，不另派工',async t=>{
 const decisions=[]
 const h=await setup(t,data=>{
   decisions.push({key:data.decision.key,runId:data.state.execution.runId,digest:data.state.receipt.artifacts[0].digest})
   return decisions.length===1 ? {key:data.decision.key,by:'synthetic-reviewer',outcome:'unknown',note:'需独立核对'}:
     {key:data.decision.key,by:'synthetic-reviewer',outcome:'pass',note:'核对同一原件通过',checked:[]}
 })
 let run=await h.launch([[simple('gate',{manual:true,aiApproval:true})],[simple('next')]])
 const first=h.send('gate')
 h.finish(first)
 run=await h.tick(run)
 assert.equal(readRun(h.root,first.runId).status,'success')
 assert.equal(run.nodes.gate.status,'review')
 assert.equal(run.nodes.gate.reviewIssue.verdict,'unknown')
 assert.equal(h.send('next'),undefined)
 run=(await control(h.app,run,'recheck','gate')).run
 assert.equal(decisions.length,2)
 assert.notEqual(decisions[0].key,decisions[1].key)
 assert.equal(decisions[0].runId,decisions[1].runId)
 assert.equal(decisions[0].digest,decisions[1].digest)
 assert.equal(h.sent.filter(x=>x.node.id==='gate').length,1)
 assert.equal(run.nodes.gate.status,'done')
 run=await h.tick(run)
 assert.ok(h.send('next'))
 note({test:'workflow-recheck-same-receipt',sameRun:true,sameDigest:true,reviewAttempts:2,dispatchesForNode:1})
})

test('合成矛盾恢复记录：保留本跑次键但记录明确宣称属于另一节点，应拒绝签收',async t=>{
 const h=await setup(t)
 let run=await h.launch([[simple('left',{manual:true}),simple('right',{manual:true})]])
 const a=h.send('left'), b=h.send('right')
 h.finish(a);const correct=h.finish(b)
 assert.equal(correct.workflow.nodeId,'right')
 // Contradictory stored records only, not a claim that a normal user action creates this state.
 patchRun(h.root,b.runId,{workflow:{...correct.workflow,nodeId:'left'}})
 const file=join(h.root,'control/batch/runs',b.runId+'.json')
 const original=readFileSync(file)
 run=await h.tick(run,h.make())
 assert.deepEqual(readFileSync(file),original,'核对不修改恢复原件')
 assert.equal(h.sent.filter(x=>x.node.id==='right').length,1)
 note({test:'conflicting-node-label-in-stored-record',node:run.nodes.right.status,receiptAccepted:!!run.nodes.right.receipt,stage:run.nodes.right.execution.stage})
 assert.equal(run.nodes.right.receipt,undefined)
 assert.equal(run.nodes.right.execution.stage,'unknown')
 assert.equal(run.nodes.left.status,'review')
 // Start-of-recovery cannot bind a contradictory candidate either.
 assert.throws(()=>h.built.lookup({...b,execution:undefined}),/派工记录不一致/)
 patchRun(h.root,b.runId,{workflow:correct.workflow})
 run=await h.tick(run,h.make())
 assert.equal(run.nodes.right.status,'review')
 assert.equal(run.nodes.right.execution.runId,b.runId)
 assert.equal(h.sent.filter(x=>x.node.id==='right').length,1)
 for(const [field,value] of [['missionId','wf-'+'f'.repeat(32)],['attempt',75],['phase','wrong-phase'],['inputDigest','f'.repeat(64)]]){
  patchRun(h.root,b.runId,{workflow:{...correct.workflow,[field]:value}})
  assert.throws(()=>h.built.lookup({...b,execution:undefined}),/派工记录不一致/)
  assert.equal(h.built.inspect({...b,execution:{runId:b.runId}}).status,'unknown',field)
 }
})

test('Pack：相同设计正文与显示名不能串题，批准一个节点只续其原题下个阶段',async t=>{
 const h=await setup(t)
 const pack=id=>({id,name:'库存同名题',kind:'pack',packId:'mattpocock',prompt:'仅交付隔离设计',expected:'核对报告.md',designGate:true})
 let r=await h.launch([[pack('p'),pack('q')],[simple('next')]])
 const p=h.send('p'),q=h.send('q')
 assert.ok(p&&q)
 assert.notEqual(p.job.topicId,q.job.topicId)
 assert.notEqual(p.runId,q.runId)
 const pp=h.finish(p),qq=h.finish(q)
 assert.equal(pp.workflow.nodeId,'p')
 assert.equal(qq.workflow.nodeId,'q')
 r=await h.tick(r)
 assert.equal(r.nodes.p.review,'design')
 assert.equal(r.nodes.q.review,'design')
 assert.equal(r.nodes.p.receipt.artifacts[0].digest,r.nodes.q.receipt.artifacts[0].digest)
 assert.equal(h.send('next'),undefined)
 const before=r
 r=(await control(h.app,r,'approve','p',{checked:[]})).run
 if(h.send('p').runId===p.runId)r=await h.tick(r)
 const pp2=h.send('p')
 assert.notEqual(pp2.runId,p.runId)
 assert.equal(pp2.job.topicId,p.job.topicId)
 assert.equal(pp2.binding.phase,'implement')
 assert.deepEqual([r.nodes.q.review,r.nodes.q.execution.runId],[ 'design',q.runId ])
 await assert.rejects(control(h.app,before,'approve','p',{checked:[]}),/版本|变化/)
 assert.equal(h.send('next'),undefined)
 note({test:'pack-same-design-distinct-owner',sameDigest:true,differentTopics:true,approvedNextPhase:pp2.binding.phase,otherStillAwaitingDesign:true})
})

test('旧记录只缺重复归属字段仍收本跑次；缺关键输入摘要只可找回，不作为完成证据',async t=>{
 const h=await setup(t)
 let run=await h.launch([[simple('legacy',{manual:true})]])
 const own=h.send('legacy'), current=h.finish(own)
 const {bindingKey,inputDigest}=current.workflow
 patchRun(h.root,own.runId,{workflow:{bindingKey}})
 assert.equal(h.built.lookup({...own,execution:undefined}).runId,own.runId)
 assert.equal(h.built.inspect({...own,execution:{runId:own.runId}}).status,'unknown')
 patchRun(h.root,own.runId,{workflow:{bindingKey,inputDigest,phase:null}})
 assert.equal(h.built.lookup({...own,execution:undefined}).runId,own.runId)
 run=await h.tick(run,h.make())
 assert.equal(run.nodes.legacy.status,'review')
 assert.equal(run.nodes.legacy.execution.runId,own.runId)
 assert.equal(h.sent.length,1)
 note({test:'legacy-explicit-field-absence',lookupWithoutInput:true,acceptWithoutInput:false,sameOriginalRun:true})
})
