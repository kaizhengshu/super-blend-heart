import test from 'node:test'
import assert from 'node:assert/strict'
import {appendFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {installConsole,startConsole} from './helpers/isolated-console.mjs'

const stub = String.raw`
import {appendFileSync,readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {patchRun} from '../../../.opencode/lib/bh-batch-runs-lib.js'
export function createProvider(root){
 const spool=join(root,'synthetic-worker')
 const dispatch=join(spool,'dispatch.jsonl')
 return {name:'isolated-deterministic-worker',available:()=>true,
   execute({runId,node,binding,dependencies,systems}){
     appendFileSync(dispatch,JSON.stringify({id:runId,nodeId:node.id,attempt:binding.attempt,
       bindingKey:binding.key,dependencies:dependencies.map(({nodeId,role,artifacts})=>({nodeId,role,
         artifacts:artifacts?.map(({name,digest})=>({name,digest}))})),
       worktrees:systems.map(({id})=>id)})+'\n')
   },
   probe(record,{binding}){
     const file=join(spool,record.id+'.worker.json')
     if(!existsSync(file))return
     const result=JSON.parse(readFileSync(file,'utf8'))
     if(record.id!==result.runId||binding.key!==result.bindingKey||record.workflow.bindingKey!==binding.key)return
     appendFileSync(join(spool,'receipt-consumed.jsonl'),JSON.stringify({runId:record.id,source:result.summary})+'\n')
     patchRun(root,record.id,{status:'success',outputText:result.documents[0].content,finishedAt:new Date().toISOString(),workflowReport:{
       bindingKey:result.bindingKey,completed:true,outcome:result.outcome,summary:result.summary,documents:result.documents
     }})
   }
 }
}
`
const json=path=>JSON.parse(readFileSync(path,'utf8'))
const log=x=>console.log(JSON.stringify(x))
const artifact=(r,id)=>r.nodes[id].receipt.artifacts[0].digest
const attempt=(r,id)=>r.nodes[id].attempt
const bodyFor=label=>'# '+label+'\n\n- Synthetic order, frozen per runner attempt.\n'
const work=(id,props={})=>({id,name:id,kind:'prompt',prompt:'隔离库存验收 '+id,expected:id+'.md',...props})
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'bh-cross-system-restart-'))
 const installed=installConsole(dir),{root,home}=installed
 const spool=join(root,'synthetic-worker'), execDir=join(dir,'fake-opener')
 mkdirSync(spool); mkdirSync(execDir)
 for(const f of ['dispatch.jsonl','receipt-consumed.jsonl'])writeFileSync(join(spool,f),'')
 const opened=join(dir,'opened-folders.txt')
 writeFileSync(join(execDir,'xdg-open'),'#!/bin/sh\nprintf "%s\\n" "$1" >> "$BH_FIXTURE_OPENED"\n', {mode:0o700})
 writeFileSync(join(root,'tools/bh-console-api/workflows/provider.mjs'),stub)
 // Bind the test copy to loopback only; all API/router/runtime/adapter modules are real.
 const entry=join(root,'tools/bh-console-api/index.mjs'), code=readFileSync(entry,'utf8')
 assert.ok(code.includes('server.listen(PORT, async'))
 writeFileSync(entry,code.replace('server.listen(PORT, async','server.listen(PORT,"127.0.0.1", async'))
 const env={PATH:execDir+':'+process.env.PATH,HOME:home,USERPROFILE:home,BH_CONFIG_HOME:home,BLEND_HEART_USER_CONFIG:home,
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',BH_FIXTURE_OPENED:opened,BH_BATCH_STUB:'1',
  BH_WORKFLOW_OUTPUT:join(dir,'output'),SUPERAGENT_STATE_DIR:join(root,'control/superagent'),BH_WORKFLOW_PUBLISH:'0'}
 let server
 t.after(async()=>{await server?.stop();rmSync(dir,{recursive:true,force:true,maxRetries:3})})
 const boot=async()=>{await server?.stop();server=await startConsole({...installed,env});return server.url}
 await boot()
 for(const id of ['inventory-api','store-web']){
  const repo=join(dir,id);mkdirSync(repo)
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{env,stdio:'pipe'})
  git('init','-qb','main');git('-c','user.email=fixture@example.invalid','-c','user.name=Fixture','commit','--allow-empty','-qm','synthetic')
  const r=await server.http('/api/v1/config/systems',{id,path:repo,guide:'只用合成工作树'})
  assert.equal(r.ok,true)
 }
 const workflowPath=id=>'/runs/'+id
 const get=async id=>(await server.api(workflowPath(id))).run
 const runTick=async id=>(await server.api(workflowPath(id)+'/tick',{})).run
 const until=async(id,predicate,msg)=>{
  let r
  for(let n=0;n<18;n++){
   r=await runTick(id)
   if(predicate(r))return r
   await delay(30)
  }
  assert.fail(msg+' '+JSON.stringify(Object.fromEntries(Object.entries(r.nodes).map(([k,v])=>[k,[v.status,v.review,v.reason]]))))
 }
 const command=async(id,type,nodeId,fields={},expected=200)=>{
  const r=await get(id)
  return (await server.api(workflowPath(id)+'/commands',{type,nodeId,revision:r.revision,...fields},expected))
 }
 const submit=async()=>{
  const {template}=await server.api('/templates',{template:{name:'跨系统库存返工验收',steps:[
   {nodes:[work('api',{writes:true,systemId:'inventory-api',requires:['git','projects']}),
     work('web',{writes:true,systemId:'store-web',requires:['git','projects'],manual:true})]},
   {nodes:[work('merge')]},{nodes:[work('qa',{loop:{target:'api',limit:3,mode:'manual'}})]},{nodes:[work('ship')]}
  ]}})
  const params={source:template.source,templateId:template.id,digest:template.digest,
   inputs:{requirement:'合成商城库存合同：接口延迟时不影响可用前端',systemIds:['inventory-api','store-web']}}
  const {token}=await server.api('/preview',params)
  const {run}=await server.api('/runs',{...params,token,requestKey:'real-console-cross-rework-one'})
  return run.id
 }
 const lines=f=>readFileSync(join(spool,f),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
 const tasks=id=>lines('dispatch.jsonl').filter(d=>d.nodeId===id)
 const worker=(row,label,outcome='pass')=>{
  assert.ok(row)
  const dest=join(spool,row.id+'.worker.json')
  writeFileSync(dest+'.tmp',JSON.stringify({runId:row.id,bindingKey:row.bindingKey,outcome,summary:label,
    documents:[{name:row.nodeId+'.md',content:bodyFor(label)}]}))
  renameSync(dest+'.tmp',dest)
 }
 const original=id=>join(root,'control','batch','runs',id+'.json')
 const minutes=async(label)=>(await server.api('/materials',{name:label+'.md',content:bodyFor(label),role:'reference'})).material
 const read=async(id,digest)=>(await server.api(workflowPath(id)+'/artifacts/'+digest)).content
 const locate=(id,nodeId,digest,index)=>server.api(workflowPath(id)+'/open-folder',{digest,
   ...(nodeId&&{selection:[nodeId,index,'',digest,0].join(':')})})
 const reportDir=r=>join(dir,'output',r.inputs.requestId,'runs',r.id)
 return {boot,submit,until,command,get,tasks,worker,original,minutes,read,locate,reportDir,opened,
   material:digest=>join(root,'control/superagent/workflows/materials',digest+'.txt'),
   consumed:()=>lines('receipt-consumed.jsonl'),raw:(...args)=>server.api(...args)}
}
test('真实控制台跨系统：QA选择性退回后重开，旧回执不替换，合并等待同阶段旁支核实与坏分支新跑次',async t=>{
 const f=await fixture(t),id=await f.submit()
 await f.until(id,r=>r.nodes.api.status==='running'&&r.nodes.web.status==='running','两个独立工作树没有并行派工')
 const api1=f.tasks('api')[0],web1=f.tasks('web')[0]
 assert.deepEqual(api1.worktrees,['inventory-api']);assert.deepEqual(web1.worktrees,['store-web'])
 f.worker(api1,'API 初版有缺陷但已返回')
 f.worker(web1,'Web 初版业务通过且正文固定')
 let r=await f.until(id,r=>r.nodes.api.status==='done'&&r.nodes.web.status==='review','首轮未收到独立回执')
 const firstApi=artifact(r,'api'),savedWeb=artifact(r,'web')
 const minutes1=await f.minutes('Web 首轮审批纪要')
 r=(await f.command(id,'approve','web',{checked:[],minutes:minutes1,note:'前端初步确认'})).run
 r=await f.until(id,r=>f.tasks('merge').length===1,'初轮没有进入合并')
 const merge1=f.tasks('merge')[0]
 assert.deepEqual(merge1.dependencies.filter(d=>d.role==='upstream').map(d=>d.nodeId),['api','web'])
 f.worker(merge1,'首轮两边已汇总')
 r=await f.until(id,r=>f.tasks('qa').length===1,'初轮没有到 QA')
 const qa1=f.tasks('qa')[0]
 f.worker(qa1,'QA 驳回：接口库存预占应对重复请求幂等','reject')
 r=await f.until(id,r=>r.nodes.qa.review==='selection','QA 未停在选择性返工')
 const qaRejected=artifact(r,'qa')
 assert.equal(f.tasks('ship').length,0)
 r=(await f.command(id,'select','qa',{selected:['api','merge'],note:'修 API 和合并，Web 原件核实后沿用'})).run
 r=await f.until(id,r=>f.tasks('api').length===2&&r.nodes.web.status==='unverified','未能定向返工或遗漏 Web 再核实')
 const api2=f.tasks('api')[1]
 assert.equal(artifact(r,'web'),savedWeb)
 assert.equal(attempt(r,'web'),1)
 assert.notEqual(api1.id,api2.id);assert.notEqual(api1.bindingKey,api2.bindingKey)
 const apiOldBytes=readFileSync(f.original(api1.id)),webBytes=readFileSync(f.original(web1.id)),qaBytes=readFileSync(f.original(qa1.id))
 const restartUrl=await f.boot()
 assert.match(restartUrl,/^http:\/\/127\.0\.0\.1:/)
 let reread=await f.get(id)
 assert.equal(reread.nodes.api.execution.runId,api2.id)
 // Late worker receipts enter only the old worker inbox. The real controller
 // chooses which recorded run to probe; we do not alter task/runner JSON.
 f.worker(api1,'迟到的 API1 完成回执不得被采信')
 f.worker(qa1,'迟到的 QA1 改成通过不得被采信')
 await f.until(id,r=>r.nodes.api.status==='running','重启后丢了原返工跑次')
 assert.deepEqual(f.tasks('api').map(d=>d.id),[api1.id,api2.id])
 assert.equal(f.tasks('merge').length,1);assert.equal(f.tasks('qa').length,1);assert.equal(f.tasks('ship').length,0)
 r=(await f.command(id,'verify','web',{note:'相同接口契约，沿用原 Web 正文'})).run
 assert.equal(r.nodes.web.status,'review')
 assert.equal(artifact(r,'web'),savedWeb)
 const minutes2=await f.minutes('Web 沿用原件复签纪要')
 r=(await f.command(id,'approve','web',{checked:[],minutes:minutes2,note:'复签原成果，不新派'})).run
 assert.equal(r.nodes.web.status,'done')
 assert.equal(artifact(r,'web'),savedWeb)
 assert.equal(f.tasks('web').length,1)
 assert.equal(f.tasks('merge').length,1)
 f.worker(api2,'API 第二次确实修复幂等')
 r=await f.until(id,r=>f.tasks('merge').length===2,'两条依赖都完成仍未解除合并门禁')
 const nextApi=artifact(r,'api'), merge2=f.tasks('merge')[1]
 const dependencies=Object.fromEntries(merge2.dependencies.filter(d=>d.role==='upstream').map(d=>[d.nodeId,d.artifacts[0].digest]))
 assert.deepEqual(dependencies,{api:nextApi,web:savedWeb})
 assert.notEqual(nextApi,firstApi)
 assert.equal(f.tasks('qa').length,1)
 f.worker(merge2,'第二次合并新 API 与同一 Web')
 r=await f.until(id,r=>f.tasks('qa').length===2,'二次合并未触发复验')
 const qa2=f.tasks('qa')[1]
 assert.notEqual(qa2.id,qa1.id);assert.equal(f.tasks('ship').length,0)
 f.worker(qa2,'第二轮 QA 真实复验通过')
 r=await f.until(id,r=>f.tasks('ship').length===1,'复验通过后未进入交付')
 const historyMaterial=f.material(minutes1.digest)
 const damage=process.env.BH_REWORK_TAMPER_MINUTES
 if(damage==='corrupt')writeFileSync(historyMaterial,'合成损坏证据（非授权原件）')
 if(damage==='missing')rmSync(historyMaterial)
 f.worker(f.tasks('ship')[0],'交付新 API 和已复签原 Web')
 if(damage==='corrupt'||damage==='missing'){
  r=await f.until(id,r=>r.delivery?.status==='pending','历史纪要损坏却未拦截最终归档')
  assert.equal(existsSync(join(f.reportDir(r),'manifest.json')),false)
  assert.equal(f.tasks('ship').length,1)
  await f.raw('/runs/'+id+'/open-folder',{digest:minutes1.digest},409)
  writeFileSync(historyMaterial,bodyFor('Web 首轮审批纪要'))
  log({case:'damaged-old-minutes',damage,archive:'blocked until exact original restored',runnerReplay:false})
 }
 r=await f.until(id,r=>r.status==='done'&&r.delivery.status==='published','没有正式归档')
 assert.equal(r.nodes.qa.round,2)
 assert.deepEqual(readFileSync(f.original(api1.id)),apiOldBytes)
 assert.deepEqual(readFileSync(f.original(web1.id)),webBytes)
 assert.deepEqual(readFileSync(f.original(qa1.id)),qaBytes)
 assert.equal(f.consumed().filter(d=>d.runId===api1.id).length,1)
 assert.equal(f.consumed().filter(d=>d.runId===qa1.id).length,1)
 for(const [dig,label] of [[firstApi,'API 初版有缺陷但已返回'],[nextApi,'API 第二次确实修复幂等'],[savedWeb,'Web 初版业务通过且正文固定'],[qaRejected,'QA 驳回：接口库存预占应对重复请求幂等']])
  assert.equal(await f.read(id,dig),bodyFor(label))
 await f.locate(id,'api',firstApi,1);await f.locate(id,'api',nextApi,2);await f.locate(id,'web',savedWeb,1)
 const outputs=join(f.reportDir(r),'产物')
 for(const [match,label] of [[/api · 第1次/,'API 初版有缺陷但已返回'],[/api · 第2次/,'API 第二次确实修复幂等'],[/web · 第1次/,'Web 初版业务通过且正文固定']]){
  const found=readdirSync(outputs).find(f=>match.test(f));assert.ok(found);assert.equal(readFileSync(join(outputs,found),'utf8'),bodyFor(label))
 }
 const opened=()=>existsSync(f.opened)?readFileSync(f.opened,'utf8').trim().split('\n').filter(Boolean):[]
 // Reveal acknowledges process spawn; the inert opener can finish afterwards.
 for(let n=0;n<60&&opened().length<3;n++)await delay(10)
 assert.deepEqual(opened(),[outputs,outputs,outputs])
 const manifest=json(join(f.reportDir(r),'manifest.json')), snapshot=json(join(f.reportDir(r),'snapshot.json'))
 assert.deepEqual(manifest.nodes.find(n=>n.id==='api').attempts.map(a=>a.runId),[api1.id,api2.id])
 assert.equal(manifest.nodes.find(n=>n.id==='web').attempts.length,1)
 const eventDigests=snapshot.events.filter(e=>e.nodeId==='web'&&e.type==='approval').map(e=>e.decision?.minutes?.digest)
 assert.deepEqual(eventDigests,[minutes1.digest,minutes2.digest])
 log({case:'process-reboot-targeted-cross-system-rework',apiAttempts:2,webAttempts:1,qaAttempts:2,mergeAttempts:2,shipAttempts:1,
  preservedOldRunnerFiles:true,lateCallbacksIgnored:true,mergeReadsNewApiAndExactOriginalWeb:true,documentsLocated:3,
  approvalEventsWithMinutes:eventDigests.length,manifestApprovalRecords:manifest.nodes.find(n=>n.id==='web').decisions.length,
  oldMinutesArchived:existsSync(join(f.reportDir(r),'artifacts',minutes1.digest+'.md')),
  newMinutesArchived:existsSync(join(f.reportDir(r),'artifacts',minutes2.digest+'.md'))})
 // Adjacent custody contract: re-signing the same attempt should not leave
 // the previous signed minutes dangling in the final archived approval audit.
 if(process.env.BH_REWORK_OBSERVE_ONLY!=='1'){
  assert.ok(existsSync(join(f.reportDir(r),'artifacts',minutes1.digest+'.md')),'原 Web 审批纪要仍被流程事件引用，却未归到归档原件')
  assert.equal(await f.read(id,minutes1.digest),bodyFor('Web 首轮审批纪要'))
  const web=manifest.nodes.find(n=>n.id==='web')
  assert.equal(web.decisions.length,1,'原 decisions 输出仍表示当次最终决议')
  assert.equal(web.approval.minutes.digest,minutes2.digest)
  assert.deepEqual(web.approvalHistory.map(row=>[row.nodeId,row.attempt,row.currentForAttempt,row.decision.minutes.digest]),[
    ['web',1,false,minutes1.digest],['web',1,true,minutes2.digest]
  ])
  for(const row of web.approvalHistory){
    await f.raw('/runs/'+id+'/open-folder',{digest:row.decision.minutes.digest,selection:row.selection})
  }
  await f.raw('/runs/'+id+'/open-folder',{digest:minutes2.digest,selection:web.approvalHistory[0].selection},404)
  await f.raw('/runs/'+id+'/open-folder',{digest:minutes1.digest,selection:web.approvalHistory[0].selection.replace('approval:web:1:','approval:api:1:')},404)
  await f.raw('/runs/'+id+'/open-folder',{digest:minutes1.digest,selection:web.approvalHistory[0].selection.replace('approval:web:1:','approval:web:2:')},404)
  assert.equal(manifest.nodes.find(n=>n.id==='api').approvalHistory,undefined)
  assert.match(readFileSync(join(f.reportDir(r),'overview.md'),'utf8'),/历史确认（本次已复签）/)
 }
})
