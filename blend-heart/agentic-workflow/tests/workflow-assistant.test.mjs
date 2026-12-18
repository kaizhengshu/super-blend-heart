import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createCatalog} from '../workflow/catalog.mjs'
import {createDesigner} from '../workflow/designer.mjs'
import {designerPrompt} from '../workflow/assistant/prompts.mjs'
import {WorkflowError} from '../workflow/data.mjs'

const examples=JSON.parse(readFileSync(new URL('../workflow/assistant/examples/workflows.json',import.meta.url)))
const sign=examples.create.steps[1].nodes[0]
const catalog=createCatalog({team:join(import.meta.dirname,'empty'),personal:join(import.meta.dirname,'empty'),nodesDir:join(import.meta.dirname,'empty')})
const propose=(template,base=null)=>createDesigner(catalog,{propose:async()=>({template})}).propose({template:base,instruction:'核对'})
for(const name of ['create','parallel','loop']){
  test('示例真实试跑 '+name,async()=>{
    const result=await propose(examples[name])
    assert.ok(result.checks.every(c=>c.ok))
  })
}
test('局部修改保留原稿和其他节点',async()=>{
  const base=structuredClone(examples.create)
  const result=await propose({patch:{nodes:[{id:'plan',window:'20:00-08:00'}]}},base)
  assert.equal(result.template.steps[0].nodes[0].window,'20:00-08:00')
  assert.equal(result.template.steps[1].nodes[0].kind,'human')
  assert.deepEqual(result.changes,['修改第 1 步 · 整理方案'])
  assert.deepEqual(base,examples.create)
  await assert.rejects(propose({patch:{nodes:[{id:'bad'}]}},base),/不存在/)
})
test('只发送可选元数据，个人和任务正文从本机复制',async()=>{
  const personal=[{...sign,id:'mine',digest:'local',prompt:'private-content'}]
  const {text}=designerPrompt({personal,library:[],instruction:'复用'},{
    taskTemplates:[{id:'task1',compatible:true},{id:'hidden',compatible:false}]})
  assert.ok(!text.includes('private-content')&&!text.includes('hidden'))
  const designer=createDesigner({...catalog,list:()=>({personalNodes:personal,publicNodes:[]})},{
    propose:async()=>({template:{name:'复用',steps:[{nodes:[{id:'one',copyFrom:'personal:mine'}]},{nodes:[{id:'two',copyFrom:'task:task1'}]}]}}),
    fromTask:({taskId})=>{assert.equal(taskId,'task1');return {node:examples.create.steps[0].nodes[0]}}
  })
  const {template}=await designer.propose({instruction:'复用'})
  assert.equal(template.steps[0].nodes[0].prompt,'private-content')
  assert.equal(template.steps[1].nodes[0].id,'two')
})
test('仅允许修复一次，不重试冲突或连接失败',async()=>{
  for(const status of [422,409,503,0]){
    let calls=0
    const designer=createDesigner(catalog,{repairProposals:true,propose:async data=>{
      calls++
      if(status)throw new WorkflowError('failure',status)
      if(!data.repair)return {template:{name:'invalid'}}
      assert.ok(data.repair.error)
      return {template:examples.create}
    }})
    const request=designer.propose({instruction:'生成'})
    if(status)await assert.rejects(request,/failure/)
    else assert.equal((await request).repaired,true)
    assert.equal(calls,status===409||status===503?1:2)
  }
})
