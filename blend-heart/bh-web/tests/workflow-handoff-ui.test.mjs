import test from 'node:test'
import assert from 'node:assert/strict'
import {handoffSource,outputsOf,publishedHandoffs} from '../src/workflows/shared/artifacts.js'
import {nextHandoffKey,handoffLabel} from '../src/workflows/shared/handoffSettings.js'
import {detached} from '../src/workflows/designer/editing.js'
import {proposalDiff} from '../src/workflows/designer/proposalDiff.js'

function sample(){
 const producer={id:'matt',name:'Matt',kind:'pack',artifactOutputs:[{key:'design.spec',kind:'topic',phase:'design',relativePath:'设计/接口.md'}]}
 const reader={id:'dev',name:'开发',kind:'prompt',inputRefs:[{type:'artifact',nodeId:'matt',key:'design.spec'}]}
 const file={name:'设计/接口.md',relativePath:'设计/接口.md',digest:'a'.repeat(64),origin:'topic',size:10}
 const receipt={outcome:'pass',artifacts:[file]}
 const ref={...file,artifactKey:'design.spec',sourceAttempt:2,sourcePhase:'design'}
 const run={id:'test',template:{steps:[{nodes:[producer]},{nodes:[reader]}]},nodes:{
   matt:{status:'done',attempt:3,phase:'test',receipt,history:[{attempt:1,phase:'design',receipt},{attempt:2,phase:'design',receipt}],phaseSources:[2],publishedArtifacts:[ref]},
   dev:{status:'pending'}
 }}
 return {run,producer,ref}
}
test('handoff links exact source attempt and phase even with equal bytes in other receipts',()=>{
 const {run,ref}=sample(), slots=publishedHandoffs(run)
 assert.equal(slots.length,1)
 assert.equal(slots[0].label,'已发布')
 assert.equal(slots[0].files[0].source.attempt.attempt,2)
 assert.equal(slots[0].files[0].source.attempt.phase,'design')
 assert.deepEqual(slots[0].consumers.map(x=>x.name),['开发'])
 assert.equal(handoffSource(outputsOf(run),'matt',{...ref,sourceAttempt:99},3,'test'),undefined)
 assert.equal(handoffSource(outputsOf(run),'matt',{...ref,sourcePhase:'test'},3,'test'),undefined)
 assert.equal(handoffSource(outputsOf(run),'matt',{...ref,name:'其他.md'},3,'test'),undefined)
})
test('delivery status distinguishes current and already-bound older version',()=>{
 const {run,ref}=sample()
 assert.equal(publishedHandoffs(run)[0].recipients[0].status,'未绑定')
 run.nodes.dev.boundInputs=[{nodeId:'matt',role:'upstream',artifacts:[ref]}]
 assert.equal(publishedHandoffs(run)[0].recipients[0].status,'已绑定')
 run.nodes.dev.boundInputs[0].artifacts=[{...ref,sourceAttempt:1}]
 assert.equal(publishedHandoffs(run)[0].recipients[0].status,'已绑定其他版本')
})
test('failed or still reviewing producer does not show stale published version as usable',()=>{
 const {run}=sample()
 run.nodes.matt.status='review'
 const slot=publishedHandoffs(run)[0]
 assert.deepEqual(slot.files,[])
 assert.equal(slot.label,'等待验收')
 assert.equal(outputsOf(run).filter(item=>item.file).length,3)
})
test('contract wiring keeps public execution reference and proposal makes change visible',()=>{
 const {run,producer}=sample()
 const draft=run.template, candidate=structuredClone(draft)
 const base={...producer,id:'base',version:1}
 const next=candidate.steps[0].nodes[0]
 next.artifactOutputs[0].relativePath='新版.md'
 assert.equal(detached({...next,ref:'base',version:1},base),false)
 const change=proposalDiff(draft,candidate)[0].fields.find(x=>x.label==='标准交接产物')
 assert.match(change.after,/新版.md/)
})

test('generated identities are independent of filenames and skip reserved downstream references',()=>{
 const first={key:nextHandoffKey([],['handoff.1']),relativePath:'原文件.md'}
 assert.equal(first.key,'handoff.2')
 first.relativePath='改名.md'
 assert.equal(handoffLabel(first),'改名.md')
 assert.equal(first.key,'handoff.2')
 assert.equal(nextHandoffKey([first],['handoff.1']),'handoff.3')
})
test('manifest keeps both exact source documents and does not report a partial bound group as current',()=>{
 const {run,producer,ref}=sample()
 const control={...ref,name:'handoff/list.json',relativePath:'handoff/list.json',digest:'c'.repeat(64)}
 const a={...ref,relativePath:'设计/share/a.md',name:'设计/share/a.md',manifestPath:control.relativePath,manifestDigest:control.digest}
 const b={...a,relativePath:'设计/share/b.md',name:'设计/share/b.md'}
 producer.artifactOutputs=[{key:ref.artifactKey,kind:'manifest',relativePath:control.relativePath,scope:'设计/share',maxFiles:2}]
 run.nodes.matt.history[1].receipt={outcome:'pass',artifacts:[control,a,b]}
 run.nodes.matt.publishedArtifacts=[a,b]
 run.nodes.dev.boundInputs=[{nodeId:'matt',role:'upstream',artifacts:[a]}]
 let [group]=publishedHandoffs(run)
 assert.equal(group.title,'设计/share / 文件组')
 assert.equal(group.files.length,2)
 assert.deepEqual(group.files.map(x=>x.source.name),[a.name,b.name])
 assert.equal(group.recipients[0].status,'已绑定其他版本')
 run.nodes.dev.boundInputs[0].artifacts=[b,a]
 assert.equal(publishedHandoffs(run)[0].recipients[0].status,'已绑定')
 run.nodes.dev.boundInputs[0].artifacts=[b,{...a,manifestDigest:'d'.repeat(64)}]
 assert.equal(publishedHandoffs(run)[0].recipients[0].status,'已绑定其他版本')
 run.nodes.matt.history[1].receipt.artifacts=[control,a]
 ;[group]=publishedHandoffs(run)
 assert.equal(group.label,'部分版本不可读取')
 assert.deepEqual(group.files.map(x=>x.source?.name),[a.name,undefined])
})

test('personal template sharing preserves both protocol modes and downstream refs',async()=>{
 const {encode,decode}=await import('../src/workflows/templates/transfer.js')
 const {run,producer}=sample()
 producer.packId='matt-pack'
 producer.artifactOutputs.push({key:'design.bundle',kind:'manifest',phase:'design',relativePath:'交接/清单.json',scope:'设计/share',maxFiles:4})
 run.template.steps[1].nodes[0].inputRefs.push({type:'artifact',nodeId:'matt',key:'design.bundle',kind:'manifest'})
 const exported=encode({name:'分享验证',source:'personal',...run.template})
 const decoded=decode(exported,{packs:[{id:'matt-pack'}],templates:[]})
 assert.deepEqual(decoded.steps[0].nodes[0].artifactOutputs,producer.artifactOutputs)
 assert.deepEqual(decoded.steps[1].nodes[0].inputRefs,run.template.steps[1].nodes[0].inputRefs)
})
