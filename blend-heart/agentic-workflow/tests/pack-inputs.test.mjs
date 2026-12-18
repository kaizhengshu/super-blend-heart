import test from 'node:test'
import assert from 'node:assert/strict'
import {inputSchema,resolveInputs,stageInputs,stageDependencies} from '../../tools/bh-console-api/workflows/pack-inputs.mjs'
import {hasJdk} from '../../tools/bh-console-api/workflows/resources.mjs'
import {packProfile} from "../../tools/bh-console-api/workflows/pack-profile.mjs"
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

test('插件自声明输入，发起参数、系统和未来文件分别解析，不越阶段传参',()=>{
 const profile={stages:['design','test'],inputs:[
   {key:'limit',label:'容差',stage:'test'},
   {key:'systems',label:'授权系统',source:'systems'},
   {key:'contract',label:'契约',source:'file',binding:'api/schema.json',stage:'test'}
 ]}
 profile.inputs=inputSchema(profile)
 const node={name:'核对',systemId:'api',inputRefs:[{nodeId:'source',type:'file',key:'api/schema.json'}]}
 const inputs={parameters:{limit:'5'},systemIds:['web','api']}
 assert.throws(()=>resolveInputs(node,{},profile),/缺少发起参数/)
 assert.throws(()=>resolveInputs({...node,inputRefs:[]},inputs,profile),/上游来源/)
 node.packProfile={values:resolveInputs(node,inputs,profile)}
 assert.deepEqual(stageInputs(node,'design'),[{label:'授权系统',value:['api']}])
 assert.equal(stageInputs(node,'test').length,3)
 assert.throws(()=>inputSchema({inputs:[{key:'constructor',label:'参数'}]}))
})
test('JRE 不满足 JDK 强制条件',t=>{
 const dir=mkdtempSync(join(tmpdir(),'jdk-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const exe=process.platform==='win32'?'.exe':''
 writeFileSync(join(dir,'java'+exe),'')
 assert.equal(hasJdk({PATH:dir}),false)
 writeFileSync(join(dir,'javac'+exe),'')
 assert.equal(hasJdk({PATH:dir}),true)
})

test('generic profile binds inputs by plugin stage, rejects duplicate stages',()=>{
 const root=mkdtempSync(join(tmpdir(),'bh-stage-'))
 try {
   const dir=join(root,'packs','analysis')
   mkdirSync(dir,{recursive:true})
   const stages=['scope','research','compare','report'].map(id=>({id,label:id,instruction:'do '+id,checklist:[id]}))
   const save=()=>writeFileSync(join(dir,'workflow.json'),JSON.stringify({version:2,stages,inputs:[{key:'source',label:'材料',stage:'compare'}]}))
   save()
   const result=packProfile(root,'analysis')
   assert.equal(result.details[result.inputs[0].stage].instruction,'do compare')
   assert.equal(result.stages.length,4)
   assert.deepEqual(result.details.test.checklist,['report'])
   stages.push(stages[0])
   save()
   assert.equal(packProfile(root,'analysis'),null)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('后续阶段的指定字段不能从普通交接列表提前读出',()=>{
 const node={packProfile:{values:[{source:'field',stage:'test',value:{nodeId:'design',key:'target'}}]}}
 const deps=[{nodeId:'design',role:'upstream',fields:{target:'验收目标'},artifacts:[]}]
 assert.deepEqual(stageDependencies(node,'design',deps),[])
 assert.deepEqual(stageDependencies(node,'test',deps),deps)
})

import {topicSuggestions} from '../../tools/bh-console-api/workflows/adviser.mjs'
test('开题建议仅补空项，不能扩大系统范围',()=>{
 const nodes=[{id:'a',title:'固定'},{id:'b',choose:true}]
 const result=topicSuggestions([{id:'a',title:'替换'},{id:'b',title:'订单退款',systemId:'pay'}],nodes,['pay','store'])
 assert.deepEqual(result,{titles:{b:'订单退款'},assignments:{b:'pay'}})
 assert.throws(()=>topicSuggestions([{id:'b',systemId:'private'}],nodes,['pay']),/超出/)
})

test('JDK version is checked without spawning the tool',t=>{
 const dir=mkdtempSync(join(tmpdir(),'jdk-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 mkdirSync(join(dir,'bin'))
 for(const name of ['java','javac'])writeFileSync(join(dir,'bin',name+(process.platform==='win32'?'.exe':'')),'')
 writeFileSync(join(dir,'release'),'JAVA_VERSION="17.0.13"')
 assert.equal(hasJdk({JAVA_HOME:dir},17),true)
 assert.equal(hasJdk({JAVA_HOME:dir},21),false)
})

test('具名协议文件按到期阶段传入，不按物理文件名提前泄漏',()=>{
  const profile={inputs:[{key:'spec',label:'设计',source:'file',binding:'design.spec',stage:'test',required:true}]}
  const node={name:'consumer',inputRefs:[{nodeId:'matt',type:'artifact',key:'design.spec'}]}
  node.packProfile={values:resolveInputs(node,{},profile)}
  const deps=[{nodeId:'matt',role:'upstream',fields:{},artifacts:[{artifactKey:'design.spec',relativePath:'spec.md'}]}]
  assert.deepEqual(stageDependencies(node,'design',deps),[])
  assert.deepEqual(stageDependencies(node,'test',deps),deps)
})
