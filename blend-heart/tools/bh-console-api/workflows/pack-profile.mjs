import {inputSchema} from './pack-inputs.mjs'
import {existsSync,readFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

// Only the installed Pack declares capabilities. Nothing executable is accepted
// from a template, a generated proposal or an imported file.
export function packProfile(root,id) {
  if(!/^[a-z0-9][a-z0-9_-]*$/i.test(id))return null
  const dir=join(root,'packs',id)
  try {
    if(!lstatSync(dir).isDirectory())return null
    const file=join(dir,'workflow.json')
    if(!existsSync(file))return {stages:[],revision:'single'}
    const stat=lstatSync(file)
    if(!stat.isFile()||stat.size>16384)return null
    const profile=JSON.parse(readFileSync(file,'utf8'))
    if(profile.version===2)return stagedProfile(profile)
    const stages=profile.stages??[]
    if(profile.version!==1||!Array.isArray(stages)||
       !['','design,test','design,implement,test'].includes(stages.join(','))||
       !stages.every(s=>['design','implement','test'].includes(s)))return null
    return {stages,inputs:inputSchema({...profile,stages}),revision:createHash('sha256').update(JSON.stringify(profile)).digest('hex')}
  } catch {return null}
}

// The first (read-only) and last stages retain the engine's legacy slot IDs.
// Pack authors use their own IDs throughout the manifest, including input bindings.
function stagedProfile(profile){
  const list=profile.stages
  if(!Array.isArray(list)||list.length<2||list.length>12)return null
  const slots=new Map(),details={}
  for(const [index,row] of list.entries()){
    if(typeof row.id!=='string'||!/^[a-z][a-z0-9_-]{0,47}$/.test(row.id)||slots.has(row.id)||
      typeof row.label!=='string'||!row.label.trim()||row.label.length>60||
      typeof row.instruction!=='string'||!row.instruction.trim()||row.instruction.length>2000)return null
    const slot=index===0?'design':index===list.length-1?'test':'stage-'+index
    slots.set(row.id,slot)
    const checklist=row.checklist??[]
    if(!Array.isArray(checklist)||checklist.length>20||checklist.some(x=>typeof x!=='string'||!x.trim()||x.length>80||/[\r\n]/.test(x)))return null
    details[slot]={id:row.id,label:row.label.trim(),instruction:row.instruction.trim(),checklist:[...new Set(checklist.map(x=>x.trim()))]}
  }
  const inputs=inputSchema({...profile,stages:[...slots.keys()]}).map(input=>
    input.stage?{...input,stage:slots.get(input.stage)}:input)
  return {stages:[...slots.values()],details,inputs,revision:createHash('sha256').update(JSON.stringify(profile)).digest('hex')}
}
