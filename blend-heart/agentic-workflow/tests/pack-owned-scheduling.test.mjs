import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {installConsole,startConsole} from './helpers/isolated-console.mjs'
const fixtureProvider=String.raw`
import {patchRun} from '../../../.opencode/lib/bh-batch-runs-lib.js'
export function createProvider(root){
 return {name:'topic-gate-local-fixture',available:()=>true,designGate:true,execute({runId,binding}){
  const report={bindingKey:binding.key,completed:true,outcome:'pass',summary:'独立隔离验收，先等设计批准',
    documents:[{name:'设计.md',content:'# 配送方案\n\n- 只使用合成输入，待审批。'}]}
  patchRun(root,runId,{status:'success',finishedAt:new Date().toISOString(),workflowReport:report})
 }}
}`
test('编排自有 Pack 题只允许所属流程派工，独立定时仍可继续',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'bh-pack-owned-'))
 const config=installConsole(directory)
 const {root,home}=config
 const entry=join(root,'tools/bh-console-api/index.mjs')
 const text=readFileSync(entry,'utf8')
 assert.ok(text.includes('server.listen(PORT, async'))
 writeFileSync(entry,text.replace('server.listen(PORT, async','server.listen(PORT,"127.0.0.1", async'))
 writeFileSync(join(root,'tools/bh-console-api/workflows/provider.mjs'),fixtureProvider)
 const keep=['PATH','Path','SystemRoot','SYSTEMROOT','TEMP','TMP','TMPDIR']
 const cleared=Object.fromEntries(Object.keys(process.env).filter(x=>!keep.includes(x)).map(k=>[k,undefined]))
 const env={...cleared,BH_BATCH_STUB:'1',SUPERAGENT_ENABLED:'1',BH_CONFIG_HOME:home,BLEND_HEART_USER_CONFIG:home,HOME:home,
   USERPROFILE:home,XDG_CONFIG_HOME:join(home,'config'),SUPERAGENT_STATE_DIR:join(root,'control','superagent'),BH_WORKFLOW_OUTPUT:join(directory,'output')}
 let server
 t.after(async()=>{await server?.stop();rmSync(directory,{recursive:true,force:true})})
 const boot=async()=>{await server?.stop();server=await startConsole({...config,env})}
 await boot()
 const clock=offset=>new Date(Date.now()+8*3600000+offset*60000).toISOString().slice(11,16)
 const window=clock(-3)+'-'+clock(20)
 const writer={id:'designer',name:'配送方案设计',kind:'pack',packId:'mattpocock',prompt:'只产生隔离设计草稿。',
  expected:'设计.md',designGate:true,window}
 const {template}=await server.api('/templates',{template:{name:'隔离 Pack 定时交叉试验',steps:[{nodes:[writer]}]}})
 const body={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'合成城市方案，设计未签署禁止执行后续。'}}
 const {token}=await server.api('/preview',body)
 const {run}=await server.api('/runs',{...body,token,requestKey:'owned-pack-enrollment-isolated-fixture'})
 const get=async()=>(await server.api('/runs/'+run.id)).run
 for(let n=0;n<5&&(await get()).nodes.designer.status!=='review';n++)await server.api('/runs/'+run.id+'/tick',{})
 const state=await get(), node=state.nodes.designer
 assert.equal(state.status,'review')
 assert.equal(node.status,'review')
 assert.equal(node.review,'design')
 assert.equal(node.phase,'design')
 const topicId=node.execution.topicId
 assert.ok(topicId)
 const actual=await server.http('/api/v1/pack/topics/'+encodeURIComponent(topicId))
 const topics=await server.http('/api/v1/pack/topics')
 assert.ok([actual.workflow,topics.topics?.find(x=>(x.id||x.task_id)===topicId)?.workflow].some(x=>x?.missionId===run.id&&x.nodeId==='designer'),JSON.stringify(actual))
 const fetchPath=(path,init)=>fetch(server.url+path,{...init,signal:AbortSignal.timeout(6000)})
 const enrollment=()=>server.http('/api/v1/pack/topics/'+encodeURIComponent(topicId)+'/enrollment')
 assert.equal((await enrollment()).enrolled,false)
 const date=new Date(Date.now()+8*3600000+4*3600000)
 const candidate={kind:'workflow',continue:true,topicId,packId:'mattpocock',name:'隔离题长期跟进',
   schedule:date.getUTCMinutes()+' '+date.getUTCHours()+' * * *',sessionMode:'new',exec:'agent',
   enabled:true,prompt:'隔离夹具，不读取业务仓、不写真实修改。'}
 const response=await fetchPath('/api/v1/batch/jobs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(candidate)})
 const job=await response.json()
 assert.ok([409,422].includes(response.status),'编排自有题在待签署中不应允许普通定时创建并独立执行')
 assert.equal(job.error,'workflow_owned')
 const owned=actual.workflow
 assert.deepEqual(job.details[0].workflow,owned)
 const metadata=await enrollment()
 assert.deepEqual(metadata.workflow,owned)
 assert.equal(metadata.canEnroll,false)
 const payload=(path,body,method='POST')=>fetchPath('/api/v1'+path,{method,
   headers:{'content-type':'application/json'},body:JSON.stringify(body)})
 const stand=await payload('/batch/jobs',{...candidate,topicId:undefined,name:'普通合成题',workflow:{
   missionId:run.id,nodeId:'designer',bindingKey:node.binding.key}})
 assert.equal(stand.status,201)
 const independent=await stand.json(), normalId=independent.topicId
 assert.ok(normalId&&normalId!==topicId)
 assert.equal(independent.workflow,undefined)
 assert.equal((await payload('/batch/jobs',{...candidate,enabled:false,workflow:{...owned,bindingKey:node.binding.key}})).status,422)
 assert.equal((await payload('/batch/jobs/'+independent.id,{topicId},'PATCH')).status,422)
 const jobs=await import(pathToFileURL(join(root,'.opencode/lib/bh-batch-jobs-lib.js')))
 const handoff=await import(pathToFileURL(join(root,'.opencode/lib/bh-batch-trigger-lib.js')))
 const batch=await import(pathToFileURL(join(root,'.opencode/lib/bh-batch-runs-lib.js')))
 const scheduler=await import(pathToFileURL(join(root,'.opencode/lib/bh-batch-scheduler-lib.js')))
 const before=handoff.listTriggers(root).length
 for(const [path,mixed] of [['/batch/jobs/'+independent.id+'/run',{topicIds:[normalId,topicId]}],
    ['/batch/run',{jobId:independent.id,topicIds:[normalId,topicId]}]]){
  const reject=await payload(path,mixed)
  assert.equal(reject.status,409)
  assert.equal((await reject.json()).error,'workflow_owned')
 }
 assert.equal(handoff.listTriggers(root).length,before)
 assert.equal(batch.listRuns(root,{jobId:independent.id}).length,0)
 const configFile=jobs.readJobsDoc(root), legacy={...candidate,id:'job-legacy-owned-fixture',name:'遗留普通跟进'}
 await server.stop()
 jobs.writeJobsDoc(root,{...configFile,jobs:[...configFile.jobs,legacy]})
 const pending=handoff.enqueueTrigger(root,{jobId:legacy.id,topicIds:[topicId],trigger:'manual'})
 await boot()
 const normal=await payload('/batch/jobs/'+independent.id+'/run',{})
 assert.equal(normal.status,202)
 const admission=await normal.json()
 assert.ok(admission.triggerBlocks?.some(x=>x.jobId===legacy.id&&x.reason==='workflow_owned'&&x.workflow?.missionId===run.id),JSON.stringify(admission))
 assert.ok(batch.listRuns(root,{jobId:independent.id}).some(row=>row.status==='success'))
 assert.ok(existsSync(pending.path))
 assert.equal(batch.listRuns(root,{jobId:legacy.id}).length,0)
 await server.stop()
 const already=handoff.enqueueTrigger(root,{jobId:legacy.id,topicIds:[topicId],trigger:'manual'})
 const acceptedId=handoff.QUEUE_ITEM_PREFIX+createHash('sha256').update(JSON.stringify([already.file,0])).digest('hex')
 const priorRecord=batch.createRunRecord(root,{jobId:legacy.id,topicId,status:'success',trigger:'manual',triggerId:acceptedId})
 handoff.writeTriggerDispatch(root,priorRecord)
 const cronDoc=jobs.readJobsDoc(root)
 jobs.writeJobsDoc(root,{...cronDoc,jobs:cronDoc.jobs.map(j=>j.id===legacy.id?{...j,schedule:'* * * * *'}:j)})
 const stub=process.env.BH_BATCH_STUB
 process.env.BH_BATCH_STUB='1'
 let cron
 const runnerStarts=[]
 try{
  cron=await scheduler.schedulerTick(root,{now:new Date(Date.now()+60000),
    executeRunner:async row=>runnerStarts.push(row.id)})
 }finally{if(stub===undefined)delete process.env.BH_BATCH_STUB;else process.env.BH_BATCH_STUB=stub}
 assert.deepEqual(runnerStarts,[])
 assert.ok(cron.skippedRuns.some(r=>r.jobId===legacy.id&&r.status==='workflow_owned'))
 assert.equal(batch.readRun(root,priorRecord.id).status,'success')
 assert.equal(existsSync(already.path),false,'只对账已接受旧队列，不取消既有 history')
 assert.equal(existsSync(pending.path),true)
 jobs.writeJobsDoc(root,cronDoc)
 await boot()
 const normalSaved=await server.http('/api/v1/pack/topics/'+encodeURIComponent(normalId)+'/enrollment')
 assert.equal(normalSaved.canEnroll,true)
 assert.equal((await payload('/batch/jobs/'+legacy.id,{schedule:'0 8 * * *'},'PATCH')).status,422)
 assert.equal((await payload('/batch/jobs/'+legacy.id+'/run',{})).status,409)
 assert.equal((await payload('/batch/jobs/'+legacy.id,{enabled:false},'PATCH')).status,200)
 const afterDisable=await payload('/batch/jobs/'+independent.id+'/run',{})
 assert.equal(afterDisable.status,202)
 assert.ok(existsSync(pending.path),'停用旧任务也不得静默移除既有受阻排队记录')
 assert.equal((await payload('/batch/jobs/'+legacy.id,{enabled:true},'PATCH')).status,422)
 assert.equal((await payload('/batch/jobs/'+legacy.id,{topicId:normalId,continue:false,enabled:true},'PATCH')).status,200)
 const current=(await get()).nodes.designer
 assert.equal(current.status,'review')
 const flow=await get()
 const signed=await server.api('/runs/'+run.id+'/commands',{type:'approve',nodeId:'designer',
   note:'隔离验证签署',checked:[],revision:flow.revision})
 assert.ok(['implement','test'].includes(signed.run.nodes.designer.phase),'原流程确认后仍继续下一阶段')
 for(let n=0;n<10&&(await get()).status!=='done';n++)await server.api('/runs/'+run.id+'/tick',{})
 assert.equal((await get()).status,'done')
 const ownedRuns=batch.listRuns(root,{topicId}).filter(r=>r.jobId.startsWith('wf-task-'))
 assert.equal(ownedRuns.length,3)
 assert.ok(ownedRuns.every(r=>r.workflow?.missionId===run.id))
 const blocked=cron.skippedRuns.find(r=>r.jobId===legacy.id&&r.status==='workflow_owned')
 assert.ok(blocked.occurrence)
 const replay=scheduler.attemptStartRun(root,{...legacy,occurrence:blocked.occurrence},topicId,'cron',{})
 assert.equal(replay.started,false)
 assert.equal(replay.run,undefined)
 assert.equal(batch.listRuns(root,{jobId:legacy.id}).filter(r=>r.status==='workflow_owned').length,1)
 const topicLib=await import(pathToFileURL(join(root,'.opencode/lib/bh-batch-topic-lib.js')))
 const normalContext=topicLib.resolveTopicContext(root,{topicId:normalId,packId:'mattpocock'})
 const normalContract=readFileSync(normalContext.taskTopicPath,'utf8')
 writeFileSync(normalContext.taskTopicPath,normalContract.replace(/^---\r?\n/,'---\nworkflow_node: design\n'))
 const pendingOwner=await server.http('/api/v1/pack/topics/'+encodeURIComponent(normalId)+'/enrollment')
 assert.equal(pendingOwner.canEnroll,false)
 assert.equal(pendingOwner.workflow,undefined)
 assert.match(pendingOwner.message,/归属待核实/)
 for(const [path,body,status] of [
  ['/batch/jobs',{...candidate,topicId:normalId},422],
  ['/batch/jobs/'+independent.id+'/run',{},409],
 ]){
  const denied=await payload(path,body)
  assert.equal(denied.status,status)
  const detail=await denied.json()
  const err=detail.details?.[0] || detail
  assert.match(err.message,/归属待核实/)
  assert.equal(err.workflow,undefined)
 }
 // An invalid node marker is not a clickable owner and is not a standalone topic.
 writeFileSync(normalContext.taskTopicPath,normalContract.replace(/^---\r?\n/,
   '---\nworkflow_id: '+run.id+'\nworkflow_node: prototype\n'))
 const invalidOwner=await server.http('/api/v1/pack/topics/'+encodeURIComponent(normalId)+'/enrollment')
 assert.equal(invalidOwner.canEnroll,false)
 assert.equal(invalidOwner.workflow,undefined)
 assert.match(invalidOwner.message,/归属待核实/)
})
