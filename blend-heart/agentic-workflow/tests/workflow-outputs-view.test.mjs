import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createWorkflow} from '../workflow/index.mjs'
import {createDelivery} from '../workflow/delivery.mjs'
import {sha} from '../workflow/data.mjs'
import {createRun,transition} from '../workflow/domain/index.mjs'
import {restart} from '../workflow/domain/snapshot.mjs'

test('outputs view preserves source versions, history and archived evidence without exposing bodies or changing the default',async t=>{
 const root=mkdtempSync(join(tmpdir(),'bh-outputs-view-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const state=join(root,'state'), output=join(root,'artifacts'), runs=join(state,'instances')
 mkdirSync(runs,{recursive:true})
 const app=createWorkflow({state,output})
 const now='2026-12-18T08:00:00.000Z', id='wf-'+'5'.repeat(32)
 const context={now,checks:{}}
 const views={rich:new URLSearchParams(),output:new URLSearchParams({view:'outputs'})}
 const node={id:'api',name:'门店接口',kind:'prompt',systemId:'store',expected:'验证.md',prompt:'控制台摘要不传这条执行指令'}
 const stable='# 固定的相同正文\n\n- 两个执行版本字节相同但身份独立。\n'
 const digest=sha(stable), file={name:'验证.md',digest,size:Buffer.byteLength(stable)}
 const git=[{systemId:'store',branch:'release/inventory',commit:'c'.repeat(40),dirty:true}]
 const make=createDelivery(output)
 let run=createRun({
   id,now,inputs:{requestId:'REQ-STORE',requirement:'甲'.repeat(357)+'见此字'+'不应进入索引',systemIds:['store']},
   template:{id:'archived-store',name:'项目验收',version:'release-test-3',digest:sha('version'),source:'personal',steps:[{nodes:[node]},{nodes:[{id:'sign',kind:'human',name:'人工收件'}]}]}
 })
 const attachment=make.retainAttachment(run,'凭证.pdf',Buffer.from([1,55,34,22]))
 const binary={name:attachment.name,origin:'topic',relativePath:'design-doc/凭证.pdf',digest:attachment.digest,
   size:Buffer.byteLength(attachment.content),byteDigest:attachment.byteDigest,byteSize:attachment.byteSize}
 const folder=join(output,'REQ-STORE','runs',id,'artifacts')
 writeFileSync(join(folder,digest+'.md'),stable)
 writeFileSync(join(folder,binary.digest+'.md'),attachment.content)
 function finish(number,artifacts){
   run=transition(run,{type:'tick'},context)
   const state=run.nodes.api
   state.execution={key:state.binding.key,jobId:'job-'+number,runId:'run-'+number,topicId:'topic-original',branch:'release/inventory',git}
   run=transition(run,{type:'receipt',nodeId:'api',receipt:{binding:state.binding,outcome:'pass',completed:true,
     summary:'专用列表不需要这段详细结果说明',artifacts,branch:'release/inventory',git}},context)
 }
 finish(1,[file])
 restart(run.nodes.api,context,{note:'重复同正文作为审计对照'})
 finish(2,[file,binary])
 run=transition(run,{type:'tick'},context)
 run=transition(run,{type:'approve',nodeId:'sign',checked:[]},context)
 assert.equal(run.status,'done')
 run.delivery={status:'published'}
 make.archive(run)
 const snapshot=join(runs,id+'.json')
 writeFileSync(snapshot,JSON.stringify(run))
 const load=(mode,known)=>app.request('GET','/runs',{},new URLSearchParams({
   ...Object.fromEntries(views[mode]),...(known&&{known})
 }))
 const list=async mode=>(await load(mode)).runs[0]
 const original=await load('output'), baseVersion=original.version
 assert.match(baseVersion,/^[a-f0-9]{64}$/)
 assert.deepEqual(await load('output',baseVersion),{unchanged:true,version:baseVersion})
 const originalRich=await load('rich',baseVersion)
 assert.equal(originalRich.version,undefined)
 const fresh=original.runs[0],rich=originalRich.runs[0]
 assert.equal(fresh.status,'done')
 assert.equal(fresh.template.name,'项目验收')
 assert.equal(fresh.template.version,'release-test-3')
 assert.deepEqual(fresh.inputs, {requestId:'REQ-STORE',requirement:'甲'.repeat(357)+'见此字',systemIds:['store']})
 assert.equal(fresh.template.steps[0].nodes[0].prompt,undefined)
 assert.equal(rich.template.steps[0].nodes[0].prompt,node.prompt)
 assert.equal(fresh.controls,undefined)
 const current=fresh.nodes.api, previous=current.history[0]
 assert.deepEqual([current.attempt,previous.attempt],[2,1])
 assert.equal(current.receipt.artifacts[0].digest,digest)
 assert.equal(previous.receipt.artifacts[0].digest,digest)
 assert.equal(previous.execution.topicId,'topic-original')
 assert.equal(current.receipt.branch,'release/inventory')
 assert.deepEqual(current.receipt.git,[{systemId:'store',branch:'release/inventory',commit:'c'.repeat(40)}])
 assert.deepEqual(current.receipt.artifacts[1],binary)
 assert.equal(current.receipt.summary,undefined)
 assert.equal(current.receipt.artifacts[0].content,undefined)
 assert.equal(rich.nodes.api.history[0].execution.runId,'run-1')
 assert.equal((await app.request('GET','/runs/'+id+'/artifacts/'+digest)).content,stable)
 writeFileSync(join(folder,digest+'.md'),'已变化')
 const damaged=await load('output',baseVersion), blocked=damaged.runs[0],blockedRich=await list('rich')
 assert.notEqual(damaged.version,baseVersion)
 assert.equal(blocked.status,'blocked')
 assert.equal(blocked.nodes.api.status,'unverified')
 assert.deepEqual(blocked.evidenceIssue,blockedRich.evidenceIssue)
 assert.match(blocked.evidenceIssue.message,/摘要发生变化/)
 await assert.rejects(app.request('GET','/runs/'+id+'/artifacts/'+digest),e=>e.status===409)
 writeFileSync(join(folder,digest+'.md'),stable)
 const restored=await load('output',damaged.version)
 assert.deepEqual(restored,original)
 writeFileSync(snapshot,'{broken')
 await assert.rejects(load('rich',baseVersion),e=>e.status===409&&e.code==='unreadable')
 await assert.rejects(app.request('GET','/runs/'+id),e=>e.status===409&&e.code==='unreadable')
 const partial=await load('output',baseVersion)
 assert.deepEqual(partial.runs,[])
 assert.deepEqual(partial.unavailable,[id])
 assert.notEqual(partial.version,baseVersion)
 assert.deepEqual(await load('output',partial.version),{unchanged:true,version:partial.version})
 writeFileSync(snapshot,JSON.stringify({...run,createdAt:null}))
 assert.deepEqual(await load('output',baseVersion),partial)
 for(const corruptState of [
   {...run,nodes:{...run.nodes,api:{...run.nodes.api,history:[null]}}},
   {...run,nodes:{...run.nodes,api:{...run.nodes.api,history:{length:1}}}},
   {...run,nodes:{...run.nodes,api:{...run.nodes.api,phaseSources:{length:1}}}},
   {...run,nodes:{...run.nodes,api:{...run.nodes.api,receipt:{...run.nodes.api.receipt,artifacts:[null]}}}},
   {...run,inputs:{...run.inputs,systemIds:{0:'store'}}}
 ]){
   writeFileSync(snapshot,JSON.stringify(corruptState))
   assert.deepEqual(await load('output',baseVersion),partial)
 }
 writeFileSync(snapshot,JSON.stringify(run))
 assert.deepEqual(await load('output',partial.version),original)
})
