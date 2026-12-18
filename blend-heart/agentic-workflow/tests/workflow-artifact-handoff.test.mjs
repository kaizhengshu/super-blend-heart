import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRun,validateTemplate,transition,nodeDependencies} from '../workflow/domain/index.mjs'
import {templateFrom} from '../workflow/definition.mjs'
import {createDelivery} from '../workflow/delivery.mjs'
import {sha} from '../workflow/data.mjs'

const now='2026-12-18T09:57:00.000Z'
const slot={key:'design.spec',kind:'topic',phase:'design',relativePath:'draft/spec.md'}
const opts={designGate:true,manual:true,artifactOutputs:[slot]}
const matt=(patch={})=>({id:'matt',name:'Matt',kind:'pack',packId:'mattpocock',...opts,...patch})
const consumer=(patch={})=>({id:'dev',name:'开发',kind:'prompt',inputRefs:[{type:'artifact',nodeId:'matt',key:'design.spec'}],...patch})
const template=(...nodes)=>({id:'handoff',name:'统一交付',version:'1',steps:nodes.map(n=>({nodes:[n]}))})
const make=(...nodes)=>createRun({id:'wf-handoff',template:template(...nodes),inputs:{requestId:'req'},now})
const act=(run,type,fields={})=>transition(run,{type,...fields},{now})
const doc=(name='工作记录.md',digest='a'.repeat(64))=>({name,digest,size:16})
const spec=(digest='b'.repeat(64))=>({...doc(slot.relativePath,digest),origin:'topic',relativePath:slot.relativePath})
const send=(run,id,patch={})=>act(run,'receipt',{nodeId:id,receipt:{
  binding:run.nodes[id].binding,summary:'实际结果',outcome:'pass',artifacts:[doc()],...patch,
}})
const tick=r=>act(r,'tick')
const approval=(r,id='matt')=>act(r,'approve',{nodeId:id})

function acceptedDesign(){
  const initial=tick(make(matt(),consumer()))
  const design=send(initial,'matt',{artifacts:[doc(),spec(),{...spec(),name:'draft/local.sql',relativePath:'draft/local.sql'}]})
  assert.equal(design.nodes.matt.review,'design')
  assert.equal(design.nodes.matt.publishedArtifacts,undefined)
  const implement=tick(approval(design))
  assert.equal(implement.nodes.matt.phase,'implement')
  assert.equal(implement.nodes.dev.status,'pending')
  const internal=implement.nodes.matt.boundInputs[0]
  assert.equal(internal.role,'phase')
  assert.ok(internal.artifacts.some(x=>x.artifactKey===slot.key))
  assert.ok(!internal.artifacts.some(x=>x.name==='draft/local.sql'))
  const testing=tick(send(implement,'matt'))
  assert.equal(testing.nodes.matt.phase,'test')
  return testing
}

test('同一次流程的设计稿未改也能在最终验收后精确交接，附加文件不自动传递',()=>{
  const testing=acceptedDesign()
  const signed=send(testing,'matt',{observedTopicFiles:{[slot.relativePath]:spec().digest}})
  assert.equal(signed.nodes.matt.review,'approval')
  assert.equal(signed.nodes.matt.publishedArtifacts,undefined)
  assert.equal(tick(signed).nodes.dev.status,'pending')
  const released=approval(signed)
  assert.equal(released.nodes.matt.status,'done')
  const [published]=released.nodes.matt.publishedArtifacts
  assert.equal(published.artifactKey,'design.spec')
  assert.equal(published.sourceAttempt,1)
  assert.equal(published.sourcePhase,'design')
  assert.equal(published.sourceApproval.kind,'design')
  assert.equal(published.releaseApproval.attempt,3)
  assert.equal(published.releaseAttempt,3)
  assert.notEqual(published.sourceBindingKey,published.releaseBindingKey)
  const frozen=tick(JSON.parse(JSON.stringify(released)))
  const [input]=frozen.nodes.dev.boundInputs
  assert.equal(input.attempt,1)
  assert.equal(input.phase,'design')
  assert.deepEqual(input.artifacts,[published])
  assert.deepEqual(input,nodesDepsOnly(frozen)[0])
  const changed=structuredClone(frozen)
  changed.nodes.matt.publishedArtifacts[0].digest='c'.repeat(64)
  assert.deepEqual(changed.nodes.dev.boundInputs,frozen.nodes.dev.boundInputs)
})

const nodesDepsOnly=r=>nodeDependencies(r,'dev').filter(d=>d.role==='upstream')

test('请求的报告缺失时不会从实际产物中挑一个不同文件补交',()=>{
  const slot={key:'req.study',kind:'report',relativePath:'需求研究.md'}
  const a={id:'research',name:'需求研究',kind:'prompt',artifactOutputs:[slot]}
  const b=consumer({inputRefs:[{type:'artifact',nodeId:'research',key:slot.key}]})
  const first=tick(make(a,b))
  const missing=send(first,'research',{artifacts:[doc('任意.md')]})
  assert.equal(missing.nodes.research.status,'failed')
  assert.match(missing.nodes.research.reason,/req\.study/)
  assert.equal(tick(missing).nodes.dev.status,'pending')
  const completed=send(first,'research',{artifacts:[doc('任意.md'),doc(slot.relativePath,'d'.repeat(64))]})
  assert.equal(tick(completed).nodes.dev.boundInputs[0].artifacts[0].name,slot.relativePath)
  assert.equal(tick(completed).nodes.dev.boundInputs[0].artifacts.length,1)
})

test('替换、删除、缺少文件观察和被拒绝的设计稿都不会被新跑次发布',()=>{
  const testing=acceptedDesign()
  for(const observedTopicFiles of [{[slot.relativePath]:null},{[slot.relativePath]:'c'.repeat(64)},{}]){
    const stopped=send(testing,'matt',{observedTopicFiles})
    assert.equal(stopped.nodes.matt.status,'failed')
    assert.match(stopped.nodes.matt.reason,/更改、缺失或未能核实/)
    assert.equal(stopped.nodes.matt.publishedArtifacts,undefined)
    assert.equal(tick(stopped).nodes.dev.status,'pending')
  }
  const first=tick(make(matt(),consumer()))
  const presented=send(first,'matt',{artifacts:[doc(),spec()]})
  const rejected=act(presented,'reject',{nodeId:'matt',note:'改关键边界'})
  const next=tick(rejected)
  assert.equal(next.nodes.matt.attempt,2)
  assert.equal(next.nodes.matt.history[0].approval.outcome,'reject')
  assert.equal(send(next,'matt',{artifacts:[doc()]}).nodes.matt.status,'failed')
})

test('撤回已发布节点后，历史快照保留但不会给新下游派工',()=>{
  const testing=acceptedDesign()
  const accepted=approval(send(testing,'matt',{observedTopicFiles:{[slot.relativePath]:spec().digest}}))
  const beforeDigest=accepted.nodes.matt.publishedArtifacts[0].digest
  const rewound=act(accepted,'rewind',{nodeId:'matt',note:'更改了设计边界',review:false})
  assert.equal(rewound.nodes.matt.publishedArtifacts,undefined)
  assert.equal(rewound.nodes.matt.history.at(-1).publishedArtifacts[0].digest,beforeDigest)
  assert.deepEqual(nodesDepsOnly(rewound),[])
  const retry=tick(rewound)
  assert.equal(retry.nodes.matt.phase,'design')
  const newDigest='e'.repeat(64)
  const signed=send(retry,'matt',{artifacts:[doc(),spec(newDigest)]})
  assert.equal(signed.nodes.matt.review,'design','严格协议不自动沿用旧稿的确认')
  assert.equal(tick(signed).nodes.dev.status,'pending')
})

test('严格模板检查来源、产物/阶段、重复、路径与类型；不隐式传给未订阅者',()=>{
  const stored=templateFrom(template(matt(),consumer()),'personal')
  assert.deepEqual(stored.steps[0].nodes[0].artifactOutputs,[slot])
  for(const bad of [
    template(matt(),consumer({inputRefs:[{type:'artifact',nodeId:'matt',key:'missing'}]})),
    template(matt({artifactOutputs:[{...slot,relativePath:'../spec.md'}]}),consumer()),
    template(matt({artifactOutputs:[{...slot,phase:'done'}]}),consumer()),
    template(matt({artifactOutputs:[slot,slot]}),consumer()),
    template(matt(),consumer({inputRefs:[{type:'report',nodeId:'matt',key:'工作记录.md'}]})),
    template(matt(),consumer({inputRefs:[{type:'artifact',kind:'report',nodeId:'matt',key:slot.key}]})),
  ])assert.throws(()=>validateTemplate(bad))
  const testing=acceptedDesign()
  const released=approval(send(testing,'matt',{observedTopicFiles:{[slot.relativePath]:spec().digest}}))
  delete released.template.steps[1].nodes[0].inputRefs
  assert.deepEqual(nodeDependencies(released,'dev'),[])
})

test('实收文件版本从交付适配器进入签名凭据，摘要须合法',()=>{
  const root=mkdtempSync(join(tmpdir(),'bh-protocol-'))
  try{
    const r=tick(make(matt(),consumer()))
    const state=r.nodes.matt
    state.execution={runId:'run-test',jobId:'job-test'}
    const delivery=createDelivery(root,{})
    const content='真实设计稿'
    const upstream={runId:'run-test',jobId:'job-test',report:{bindingKey:state.binding.key,
      outcome:'pass',completed:true,summary:'设计',documents:[{name:'工作记录.md',content:'工作记录足以核对本次结果。'}],
      topicDocuments:[{name:slot.relativePath,content,digest:sha(content)}],
      observedTopicFiles:{[slot.relativePath]:sha(content),ignore:sha('外部文件')}}}
    const receipt=delivery.receive(r,state,upstream)
    assert.deepEqual(receipt.observedTopicFiles,{[slot.relativePath]:sha(content)})
    assert.equal(delivery.read(r,sha(content)),content)
    upstream.report.observedTopicFiles[slot.relativePath]='no'
    assert.throws(()=>delivery.receive(r,state,upstream),/观察摘要/)
  }finally{rmSync(root,{recursive:true,force:true})}
})

test('报告键声明直接决定本阶段实际回复文件名，不依赖旧预期产物名',async()=>{
  const {nativeResult}=await import('../../tools/bh-console-api/workflows/model-contract.mjs')
  const node={expected:'工作记录.md',artifactOutputs:[{kind:'report',phase:'design',key:'design.spec',relativePath:'设计规格.md'}]}
  assert.equal(nativeResult('# 已核对方案\n设计证据',{binding:{key:'a',phase:'design'},node}).documents[0].name,'设计规格.md')
  assert.equal(nativeResult('# 已核对单元测试\n测试证据',{binding:{key:'b',phase:'test'},node}).documents[0].name,'工作记录.md')
})
