import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {createRun,validateTemplate,transition,nodeDependencies} from '../workflow/domain/index.mjs'
import {priorManifestPaths} from '../workflow/domain/artifact-protocol.mjs'
import {templateFrom} from '../workflow/definition.mjs'
import {createDelivery} from '../workflow/delivery.mjs'
import {sha} from '../workflow/data.mjs'
import {collectText} from '../../tools/bh-console-api/workflows/topic-evidence.mjs'

const ctx={now:'2026-12-18T11:05:00.000Z'}
const control='handoff/design-list.json', a='handoff/share/a.md', b='handoff/share/b.md', extra='handoff/share/review-draft.md'
const config={key:'design.bundle',kind:'manifest',phase:'design',relativePath:control,scope:'handoff/share',maxFiles:2}
const report={key:'design.technical',kind:'report',phase:'design',relativePath:'设计工作记录.md'}
const producer={id:'p',name:'设计',kind:'pack',packId:'mattpocock',designGate:true,artifactOutputs:[config,report]}
const subscriber={id:'c',name:'执行',kind:'prompt',inputRefs:[{nodeId:'p',type:'artifact',kind:'manifest',key:config.key}]}
const noSubscriber={id:'n',name:'其他节点',kind:'prompt'}
const modelReport={name:report.relativePath,content:'# 设计记录\n\n具体验收依据。'}
const file=(name,content='实际正文 '+name)=>({name,content,digest:sha(content)})
const contents=[file(a),file(b),file(extra),file('handoff/other/private.md')]
const paths=value=>file(control,JSON.stringify(value))
const spec=(p=producer)=>({id:'flow',name:'动态交接',version:'1',steps:[{nodes:[p]},{nodes:[subscriber,noSubscriber]}]})
const core=(template=spec())=>createRun({id:'wf-lab',template,inputs:{requestId:'request'},now:ctx.now})
const act=(r,type,props={})=>transition(r,{type,...props},ctx)
const tick=r=>act(r,'tick')
const put=(run,delivery,files,observedTopicFiles)=>{
  const node=run.nodes.p
  node.execution={runId:'fixture-run',jobId:'fixture-job'}
  const result={...node.execution,report:{bindingKey:node.binding.key,summary:'待验收的设计',completed:true,outcome:'pass',
    documents:[modelReport],topicDocuments:files,observedTopicFiles}}
  const receipt=delivery.receive(run,node,result)
  return act(run,'receipt',{nodeId:'p',receipt})
}
function withDelivery(t){
  const root=mkdtempSync(join(tmpdir(),'bh-manifest-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return {root,delivery:createDelivery(root,{})}
}
function buildTree(root,files){
  const tree=[]
  for(const f of files){
    const abs=join(root,f.name)
    mkdirSync(dirname(abs),{recursive:true})
    writeFileSync(abs,f.content)
    tree.push({absolutePath:abs,path:f.name})
  }
  return {ok:true,topicRoot:{abs:root},outputTree:tree}
}

test('阶段级动态清单：只传列明的多份真实快照，固定报告与额外原件仍独立',t=>{
  const {root,delivery}=withDelivery(t)
  const files=[...contents,paths({files:[b,a]})]
  const index=buildTree(join(root,'topic'),files)
  const scan=collectText(index,{},undefined,[control])
  const design=put(tick(core()),delivery,scan.entries,scan.observed)
  assert.equal(design.nodes.p.review,'design')
  assert.equal(design.nodes.p.publishedArtifacts,undefined)
  assert.equal(tick(design).nodes.c.attempt,0)
  const implementation=tick(act(design,'approve',{nodeId:'p'}))
  assert.deepEqual(priorManifestPaths(producer,implementation.nodes.p),[b,a])
  assert.deepEqual(implementation.nodes.p.boundInputs.flatMap(x=>x.artifacts).filter(f=>f.manifestPath).map(f=>f.relativePath),[b,a])
  const testStage=tick(put(implementation,delivery,[],{}))
  const finalScan=collectText(index,Object.fromEntries(files.map(f=>[f.name,f.digest])),undefined,[control,...priorManifestPaths(producer,testStage.nodes.p)])
  assert.deepEqual(finalScan.entries,[],'后续阶段不重写设计资料')
  const released=put(testStage,delivery,finalScan.entries,finalScan.observed)
  assert.equal(released.nodes.p.status,'done')
  const downstream=tick(JSON.parse(JSON.stringify(released)))
  const inbound=downstream.nodes.c.boundInputs[0].artifacts
  assert.deepEqual(inbound.map(f=>f.relativePath),[b,a])
  assert.deepEqual(inbound.map(f=>f.digest),[file(b).digest,file(a).digest])
  for(const f of inbound){
    assert.equal(f.manifestPath,control)
    assert.equal(f.manifestDigest,paths({files:[b,a]}).digest)
    assert.equal(f.sourcePhase,'design')
    assert.equal(f.sourceAttempt,1)
    assert.equal(f.releaseAttempt,3)
    assert.equal(delivery.read(released,f.digest),file(f.relativePath).content)
  }
  assert.equal(released.nodes.p.publishedArtifacts.length,3,'另有固定交付一份，未订阅便不传')
  assert.ok(released.nodes.p.history[0].receipt.artifacts.some(f=>f.relativePath===extra))
  assert.deepEqual(nodeDependencies(downstream,'n'),[],'不送给未订阅节点')
})

test('非法清单皆阻断，不能越界、指定收件人、找替代文件或使用本轮未采集旧文件',t=>{
  const {delivery}=withDelivery(t)
  for(const [value,problem] of [
    [{files:[]},/1–2/],[{files:[a,b,extra]},/1–2/],
    [{files:[a,a]},/重复/],[{files:[a,a.toUpperCase()]},/授权|重复/],
    [{files:['handoff/other/private.md']},/授权/],
    [{files:['handoff/share/../other/private.md']},/授权/],
    [{files:['handoff/share']},/授权/],
    [{files:['handoff/share/*.md']},/授权/],
    [{files:['handoff/share/not-captured.md']},/未在本阶段采集/],
    [{files:[a],recipients:['n']},/只允许 files/],
    [{files:[a],digest:sha('伪摘要')},/只允许 files/],
  ]){
    const result=put(tick(core()),delivery,[...contents,paths(value)],{})
    assert.equal(result.nodes.p.status,'failed')
    assert.match(result.nodes.p.reason,problem)
    assert.equal(tick(result).nodes.c.attempt,0)
  }
  const invalid=put(tick(core()),delivery,[...contents,file(control,'{ invalid-json')],{})
  assert.match(invalid.nodes.p.reason,/不是可读取的 JSON/)
  const absent=put(tick(core()),delivery,contents,{})
  assert.match(absent.nodes.p.reason,/没有本阶段采集到的清单/)
})

test('后续阶段删改选中附件或控制清单都不得把历史版发给下游',t=>{
  const {delivery}=withDelivery(t)
  const manifest=paths({files:[a]})
  const design=put(tick(core()),delivery,[...contents,manifest],{})
  const testing=tick(put(tick(act(design,'approve',{nodeId:'p'})),delivery,[],{}))
  for(const [path,change] of [[a,null],[a,sha('修改后的附件')],[control,sha('后续改了清单')]]){
    const observed={[a]:file(a).digest,[control]:manifest.digest,[path]:change}
    const refused=put(testing,delivery,[],observed)
    assert.equal(refused.nodes.p.status,'failed')
    assert.match(refused.nodes.p.reason,/已更改、缺失或未能核实/)
    assert.equal(refused.nodes.p.publishedArtifacts,undefined)
    assert.equal(tick(refused).nodes.c.attempt,0)
  }
})

test('服务端定义只接受 Pack 的有边界清单、固定交接不能借用 scope 字段',()=>{
  const saved=templateFrom(spec(),'personal')
  assert.deepEqual(saved.steps[0].nodes[0].artifactOutputs[0],config)
  for(const patch of [{scope:'..'},{scope:''},{relativePath:'arbitrary.md'},{maxFiles:13},{maxFiles:0}]){
    assert.throws(()=>validateTemplate(spec({...producer,artifactOutputs:[{...config,...patch},report]})),/专用题内目录/)
  }
  assert.throws(()=>validateTemplate(spec({...producer,artifactOutputs:[config,{...report,scope:config.scope}]})),/只有动态清单/)
  // A report cannot point to a relative subdirectory; a dynamic list can.
  assert.throws(()=>validateTemplate(spec({...producer,artifactOutputs:[{...config,kind:'report'}]})),/来源路径无效/)
})

test('设计器结构试跑支持同一个清单多件及未订阅节点',async()=>{
  const {createDesigner}=await import('../workflow/designer.mjs')
  const designer=createDesigner({prepare:draft=>templateFrom(draft,'personal')},{
    catalog:()=>({packs:[{id:'mattpocock',stages:['design','implement','test']}]})
  })
  assert.ok(designer.trial(spec()).checks.every(check=>check.ok))
})
