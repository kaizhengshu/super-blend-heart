import test from 'node:test'
import assert from 'node:assert/strict'
import {receivedHandoff} from '../src/workflows/run/receivedHandoff.js'

const source='design'
const node={id:'qa',inputRefs:[{type:'artifact',nodeId:source,key:'bundle'}]}
const file=(name,digit,artifactKey='bundle')=>({name,digest:digit.repeat(64),artifactKey,sourceAttempt:2})
const deps=(artifacts,role='upstream')=>[{nodeId:source,name:'详细设计',attempt:2,phase:'design',role,artifacts}]
test('receiver only shows explicitly bound upstream files for the current attempt',()=>{
 const state={attempt:4,binding:{attempt:4},boundInputs:[...deps([
  file('接口契约.md','1'),file('仓配计划.md','2'),file('验收依据.md','3'),
  file('未登记文件.md','4','other'),file('人审草稿.md','5',null),
  {...file('控制清单.json','6'),relativePath:'manifest.json',manifestPath:'manifest.json'},
 ]),...deps([file('返工说明.md','7')],'rework')],
 dependencies:deps([file('预览候选.md','a')])}
 const result=receivedHandoff(node,state)
 assert.equal(result.attempt,4)
 assert.equal(result.recorded,true)
 assert.deepEqual(result.files.map(x=>x.name),['接口契约.md','仓配计划.md','验收依据.md'])
 assert.ok(result.files.every(x=>x.source==='详细设计'&&x.sourceAttempt===2&&x.sourcePhase==='design'))
})
test('unknown or stale binding never borrows preview dependencies or prior execution',()=>{
 const state={attempt:3,dependencies:deps([file('旧交接.md','a')])}
 assert.deepEqual(receivedHandoff(node,state).files,[])
 assert.deepEqual(receivedHandoff(node,{...state,binding:{attempt:2},boundInputs:state.dependencies}).files,[])
})

test('new snapshots match binding and Pack stage; old runs stay on their recorded inputs',()=>{
 const single=file('历史固定.md','a')
 const actual=file('当前固定.md','b')
 const key='f'.repeat(64)
 const pack={...node,packProfile:{values:[{source:'file',stage:'implement',value:{nodeId:source,key:'bundle'}}]}}
 const state={attempt:3,phase:'implement',binding:{attempt:3,key,phase:'implement'},boundInputs:deps([actual]),
  handoffSnapshot:{version:1,bindingKey:key,inputs:[{nodeId:source,name:'详细设计',key:'bundle',files:[actual]}]}}
 assert.deepEqual(receivedHandoff(pack,state).files.map(x=>x.name),['当前固定.md'])
 assert.deepEqual(receivedHandoff(pack,{...state,boundInputs:deps([single])}).files,[])
 assert.deepEqual(receivedHandoff(pack,{...state,handoffSnapshot:{...state.handoffSnapshot,inputs:[{...state.handoffSnapshot.inputs[0],files:[actual,file('未绑定.md','c')]}]}}).files,[])
 assert.deepEqual(receivedHandoff(pack,{...state,binding:{...state.binding,phase:'design'}}).files,[])
 assert.deepEqual(receivedHandoff(pack,{...state,handoffSnapshot:{...state.handoffSnapshot,bindingKey:'e'.repeat(64)}}).files,[])
})
