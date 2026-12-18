import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {compileScript,parse} from '@vue/compiler-sfc'
import {acceptRunSkillSelection,availableRunSkills,maxRunSkills,runSkillLabel,runSkillPatch} from '../src/workflows/run/skillChange.js'

const legacy='skills/retired'
const lint='skills/review/lint'
const qa='skills/qa'
const catalog=availableRunSkills({nodeSkills:[
 {id:lint,name:'代码检查'},{id:qa,name:'/private/machine/path'},
 {id:'/private/path',name:'Absolute'},{id:'skills/../outside',name:'Unsafe'},
 {id:'skills/test\\arbitrary',name:'Unsafe'},{id:'skills/.hidden',name:'Unsafe'}
]})

test('only scoped registered skill IDs become options; do not surface absolute labels',()=>{
 assert.deepEqual([...catalog.entries()],[ [lint,{id:lint,name:'代码检查'}], [qa,{id:qa,name:'qa'}] ])
 assert.equal(runSkillLabel('C:\\private\\existing',catalog),'不受支持的原技能')
})

test('clear submits an explicit empty override, unchanged and catalog failure never overwrite',()=>{
 assert.deepEqual(runSkillPatch([lint],[],catalog),{valid:true,skillPaths:[]})
 assert.deepEqual(runSkillPatch([lint],[lint],catalog),{valid:true})
 assert.deepEqual(runSkillPatch([lint],[lint],null),{valid:true})
 assert.deepEqual(runSkillPatch([lint],[],null),{valid:false})
})

test('retired slots may be removed but unknown, duplicate and over-limit overrides cannot submit',()=>{
 assert.equal(acceptRunSkillSelection([legacy,lint],[legacy],catalog),true)
 assert.equal(acceptRunSkillSelection([legacy,lint],[],catalog),false)
 assert.deepEqual(runSkillPatch([legacy],[legacy,lint],catalog),{valid:false})
 assert.deepEqual(runSkillPatch([legacy],[lint],catalog),{valid:true,skillPaths:[lint]})
 assert.equal(acceptRunSkillSelection([qa,qa],[qa],catalog),false)
 const all=Array.from({length:maxRunSkills+1},(_,i)=>({id:'skills/npm'+i}))
 assert.equal(acceptRunSkillSelection(all.map(x=>x.id),[],availableRunSkills({nodeSkills:all})),false)
})

test('actual compiled dialog requires impact token for the corresponding skill change',()=>{
 const file=new URL('../src/workflows/run/ChangeDialog.vue',import.meta.url)
 const {descriptor,errors}=parse(fs.readFileSync(file,'utf8'),{filename:file.pathname})
 assert.deepEqual(errors,[])
 const code=compileScript(descriptor,{id:'change-dialog'}).content
 assert.match(code,/workflowApi\.impact/)
 assert.match(code,/payload\.patch\?\.skillPaths!==undefined/)
 assert.match(code,/if\(typeof proof!==['"]string['"]\|\|!proof\.trim\(\)\)throw/)
 assert.match(code,/cmd\.skillToken=skillToken\.value/)
 assert.match(code,/skillToken\.value=['"]{2}/)
})
