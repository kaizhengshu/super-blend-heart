import test from 'node:test'
import assert from 'node:assert/strict'
import {encode,decode} from '../src/workflows/templates/transfer.js'

const item={name:'核对',source:'personal',id:'mine',digest:'internal',steps:[{nodes:[
  {id:'check',kind:'prompt',ref:'check-v',name:'核对',version:'2',prompt:'internal',window:'20:00-08:00'},
  {id:'sign',name:'签收',kind:'human',checklist:['核对金额']}
]}]}
const catalog={templates:[item],publicNodes:[{id:'check-v'}]}
test('重名另存，不传模板身份、公共正文或锁定版本',()=>{
  const text=encode(item)
  assert.ok(!text.includes('internal'))
  const copy=decode(text,catalog)
  assert.equal(copy.name,'核对 · 导入1')
  assert.equal(copy.id,undefined)
  assert.deepEqual(copy.steps[0].nodes[0],{id:'check',ref:'check-v',name:'核对',window:'20:00-08:00'})
  assert.deepEqual(copy.steps[0].nodes[1],item.steps[0].nodes[1])
})
test('拒绝无效文件、缺少引用和伪造身份',()=>{
  assert.throws(()=>decode('invalid',catalog),/JSON/)
  const text=encode(item)
  assert.throws(()=>decode(text,{}),/缺少依赖/)
  const raw=JSON.parse(text)
  raw.template.source='team'
  assert.throws(()=>decode(JSON.stringify(raw),catalog),/字段/)
  assert.throws(()=>encode({...item,source:'team'}),/个人模板/)
  assert.throws(()=>encode({...item,steps:[{nodes:[{materials:[{}]}]}]}),/资料/)
})

test('分享模板保留标准交接的来源阶段、类型和节点级技能；缺技能不静默导入',()=>{
  const source={name:'公司模板样例',source:'personal',steps:[
    {nodes:[{id:'design',kind:'pack',packId:'team',skillPaths:['skills/diagram'],
      artifactOutputs:[{key:'design.spec',kind:'topic',phase:'design',relativePath:'spec.md'}]}]},
    {nodes:[{id:'dev',kind:'prompt',inputRefs:[{type:'artifact',nodeId:'design',key:'design.spec',kind:'topic'}]}]}
  ]}
  const available={templates:[],packs:[{id:'team'}],nodeSkills:[{id:'skills/diagram'}]}
  const text=encode(source)
  assert.deepEqual(decode(text,available).steps,source.steps)
  assert.throws(()=>decode(text,{...available,nodeSkills:[]}),/节点技能 skills\/diagram/)
  const invalid=JSON.parse(text)
  invalid.template.steps[0].nodes[0].artifactOutputs[0].localPath='/home/owned'
  assert.throws(()=>decode(JSON.stringify(invalid),available),/字段/)
})
