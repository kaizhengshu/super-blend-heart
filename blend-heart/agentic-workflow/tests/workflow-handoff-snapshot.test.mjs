import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRun,transition} from '../workflow/domain/index.mjs'
import {createDelivery} from '../workflow/delivery.mjs'
import {createRuntime} from '../workflow/runtime.mjs'
import {sha} from '../workflow/data.mjs'
import {taskPrompt} from '../../tools/bh-console-api/workflows/model-contract.mjs'

const now='2026-12-18T11:05:00.000Z'
const reportName='唯一正式报告.md'
const scope='handoff/share', manifest='handoff/private-selection.json', draft='design-draft.md'
const bundle=['a.md','b.md','c.md'].map(x=>scope+'/'+x)
const memoName='私密人工纪要.md', memoBody='不应注入 Strict 消费者的审批纪要', humanNote='私有审批理由，不属于自动交接'
const memo={name:memoName,digest:sha(memoBody),size:Buffer.byteLength(memoBody)}
const producer={id:'p',name:'设计',kind:'pack',packId:'mattpocock',artifactOutputs:[
  {key:'design.spec',kind:'report',relativePath:reportName},
  {key:'design.bundle',kind:'manifest',relativePath:manifest,scope}]}
const ref=key=>({nodeId:'p',type:'artifact',key})
const consumer=(id,key)=>({id,name:id,kind:'prompt',prompt:'只使用已绑定的技术资料',inputRefs:[ref(key)]})
const one=consumer('one','design.spec'), three=consumer('three','design.bundle')
const review={id:'approval',name:'独立确认',kind:'human'}
const template={id:'test',name:'隔离交接快照',steps:[{nodes:[producer]},{nodes:[review]},{nodes:[one,three]}]}
const ctx={now,checks:{}}
const act=(run,type,data={})=>transition(run,{type,...data},ctx)
const tick=r=>act(r,'tick')
const topic=(name,content)=>({name,content,digest:sha(content)})
const allTopic=[...bundle.map((name,i)=>topic(name,'已授权附件 '+(i+1))),
  topic(manifest,JSON.stringify({files:bundle})),topic(draft,'只给人看，不应注入模型')]
const files={read:(digest,size)=>{
  assert.equal(digest,memo.digest)
  assert.equal(size,memo.size)
  return memoBody
}}

function start(t){
  const root=mkdtempSync(join(tmpdir(),'bh-handoff-snapshot-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const delivery=createDelivery(root,files)
  const from=(run,nodeId,report,topicDocuments=[],observedTopicFiles={})=>{
    const state=run.nodes[nodeId]
    state.execution??={runId:'test-'+nodeId,jobId:'job-'+nodeId}
    const receipt=delivery.receive(run,state,{...state.execution,report:{
      bindingKey:state.binding.key,summary:'已编写含明确技术结论的报告',completed:true,outcome:'pass',
      documents:[report],topicDocuments,observedTopicFiles}})
    return act(run,'receipt',{nodeId,receipt})
  }
  const run=tick(createRun({id:'run-handoff',template,inputs:{requestId:'req',requirement:'转交审核过的正式资料',materials:[]},now}))
  const delivered=from(run,'p',{name:reportName,content:'明确的技术规范与验收结论'},allTopic,
    {[manifest]:allTopic.find(t=>t.name===manifest).digest})
  assert.equal(delivered.nodes.p.status,'done')
  const approving=tick(delivered)
  const ready=act(approving,'approve',{nodeId:'approval',note:humanNote,minutes:memo})
  return {root,delivery,run:tick(ready),from}
}

test('不同接收节点分别冻结一份和三份：不暴露其他项、控制清单或人工纪要',async t=>{
  const {root,delivery,run,from}=start(t)
  assert.deepEqual(run.nodes.one.handoffSnapshot.inputs.map(x=>[x.key,x.files.map(f=>f.name)]),[['design.spec',[reportName]]])
  assert.deepEqual(run.nodes.three.handoffSnapshot.inputs.map(x=>[x.key,x.files.map(f=>f.name)]),[['design.bundle',bundle]])
  const original=structuredClone(run.nodes.one.handoffSnapshot)
  // The provider's current publication entry may later be superseded. The
  // consumer uses its original input binding, never a fresh inventory search.
  const staged=structuredClone(run)
  staged.nodes.p.publishedArtifacts[0].digest='d'.repeat(64)
  const prompts={}
  const runtime=createRuntime({delivery,files,clock:()=>now,repo:{busy:()=>[],save:()=>{}},
    adapter:{start:async payload=>{
      prompts[payload.node.id]=taskPrompt(payload,[])
      return {jobId:'job-'+payload.node.id,runId:'actual-'+payload.node.id}
    }}})
  const progressed=await runtime.advance(staged,{...ctx,checks:{}})
  assert.deepEqual(progressed.nodes.one.handoffSnapshot,original)
  assert.match(prompts.one,/明确的技术规范与验收结论/)
  assert.doesNotMatch(prompts.one,/handoff\/share|已授权附件/)
  for(const [i,name] of bundle.entries()){
    assert.ok(prompts.three.includes(name))
    assert.ok(prompts.three.includes('已授权附件 '+(i+1)))
  }
  for(const prompt of Object.values(prompts)){
    assert.ok(!prompt.includes(draft))
    assert.ok(!prompt.includes(memoName)&&!prompt.includes(memoBody)&&!prompt.includes(humanNote))
  }
  for(const key of ['one','three']){
    const table=JSON.stringify(progressed.nodes[key].handoffSnapshot)
    for(const hidden of [draft,manifest,humanNote,memoName])assert.ok(!table.includes(hidden))
  }
  let complete=from(run,'one',{name:'done-one.md',content:'具体的研发结果与依据'})
  complete=from(complete,'three',{name:'done-three.md',content:'匹配输入后取得的结果'})
  delivery.archive(complete)
  const archived=JSON.parse(readFileSync(join(root,'req','runs','run-handoff','manifest.json'),'utf8'))
  const source=archived.nodes.find(n=>n.id==='p')
  assert.deepEqual(source.registeredArtifacts.map(x=>x.name),[reportName,...bundle])
  assert.ok(source.artifacts.some(f=>f.name===draft),'全量人审档案仍保留')
  const inventory=source.operatorArchiveInventory
  assert.deepEqual(inventory.filter(f=>f.classification==='formal-handoff').map(f=>f.name),[reportName,...bundle])
  assert.equal(inventory.find(f=>f.name===draft).classification,'node-only')
  assert.equal(inventory.find(f=>f.name===manifest).classification,'control-manifest')
  assert.ok(inventory.every(f=>f.sourceAttempt===1&&f.digest.length===64))
  const signed=archived.nodes.find(n=>n.id==='approval').operatorArchiveInventory
  assert.equal(signed[0].name,memoName)
  assert.equal(signed[0].digest,memo.digest)
  assert.equal(signed[0].classification,'node-only')
  assert.equal(signed[0].sourceType,'approval-minutes')
  const archivedConsumer=archived.nodes.find(n=>n.id==='one')
  assert.deepEqual(archivedConsumer.handoffSnapshot,original)
  assert.deepEqual(archivedConsumer.attempts[0].handoffSnapshot,original)
})

test('快照或绑定出现超范围项时停止派工，不接受未授权摘要与人工纪要',async t=>{
  const {delivery,run}=start(t)
  const unexpected={name:draft,digest:allTopic.find(f=>f.name===draft).digest,size:9}
  for(const alter of [
    state=>state.handoffSnapshot.inputs[0].files.push(unexpected),
    state=>state.boundInputs[0].artifacts.push({...unexpected,artifactKey:'design.private'}),
    state=>state.boundInputs[0].approval={note:humanNote,minutes:memo},
    state=>{delete state.handoffSnapshot},
    state=>{
      Object.assign(state.boundInputs[0].artifacts[0],unexpected)
      Object.assign(state.handoffSnapshot.inputs[0].files[0],unexpected)
    },
    state=>{state.boundInputs[0].artifacts[0].sourceBindingKey='f'.repeat(64)},
  ]){
    const changed=structuredClone(run)
    alter(changed.nodes.one)
    const calls=[]
    const runtime=createRuntime({delivery,files,clock:()=>now,repo:{busy:()=>[],save:()=>{}},
      adapter:{start:async ({node})=>{calls.push(node.id);return {runId:'run-'+node.id,jobId:'job-'+node.id}}}})
    const updated=await runtime.advance(changed,{...ctx,checks:{}})
    assert.equal(updated.nodes.one.status,'failed')
    assert.match(updated.nodes.one.reason,/交接快照与已绑定文件不一致/)
    assert.deepEqual(calls,['three'])
  }
})
