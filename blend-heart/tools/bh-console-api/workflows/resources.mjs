import {workspaceLeaseTargets} from './git.mjs'
import {delimiter} from 'node:path'
import {resolveInputs} from './pack-inputs.mjs'
import {packProfile} from './pack-profile.mjs'
import { readFileSync, existsSync, statSync, readdirSync, lstatSync } from 'node:fs'
import { isAbsolute,join } from 'node:path'
import { summarizeProjectMap } from '../../../.opencode/lib/bh-route-lib.js'
import { loadPackConfig } from '../../../.opencode/lib/bh-pack-mount-lib.js'
import { listAllTemplates } from '../../../.opencode/lib/bh-batch-templates-lib.js'
import { ensure } from '../../../agentic-workflow/workflow/data.mjs'
import { allNodes,definition } from '../../../agentic-workflow/workflow/definition.mjs'

import { scripts } from './scripts.mjs'
import {pinRunSkill} from '../../../.opencode/lib/bh-node-skill-pin-lib.js'
export function hasJdk(env=process.env,minimum=0){
  const dirs=[...(env.JAVA_HOME?[join(env.JAVA_HOME,'bin')]:[]),...(env.PATH||env.Path||'').split(delimiter)]
  const dir=dirs.find(dir=>dir&&isAbsolute(dir)&&['java','javac'].every(name=>{
    try{return statSync(join(dir,name+(process.platform==='win32'?'.exe':''))).isFile()}catch{return false}
  }))
  if(!minimum||!dir)return !!dir
  try{
    const release=readFileSync(join(dir,'..','release'),'utf8')
    return Number(release.match(/^JAVA_VERSION="(?:1\.)?(\d+)/m)?.[1])>=minimum
  }catch{return false}
}
const checkNames={jdk17:'JDK 17 或更高版本',jdk21:'JDK 21 或更高版本',jdk:'JDK 可用（java 和 javac）',projects:'业务仓目录可读',git:'所选系统已纳入 Git',model:'模型执行器已启用'}
// Only publish local BH skill directories. Imported templates cannot supply arbitrary paths.
export function nodeSkills(root){
  const skills=[]
  function visit(path){
    const dir=join(root,path)
    if(!existsSync(dir)||!lstatSync(dir).isDirectory())return
    const file=join(dir,'SKILL.md')
    if(existsSync(file)&&lstatSync(file).isFile()){
      skills.push({id:path,name:path.split('/').pop()})
      return
    }
    for(const item of readdirSync(dir,{withFileTypes:true}))
      if(item.isDirectory()&&!item.name.startsWith('.')&&item.name!=='node_modules')visit(path+'/'+item.name)
  }
  visit('skills')
  return skills
}

function usable(row){
  try{return !!row&&isAbsolute(row.path)&&!!statSync(row.path,{throwIfNoEntry:false})?.isDirectory()}
  catch{return false}
}
function publicTasks(root) {
  const tasks = new Map()
  for (const [source, entries] of Object.entries(listAllTemplates(root))) {
    for (const task of entries) {
      if (task.visibility === 'maintenance') continue
      const id = source + '-' + task.id
      const name = String(task.name || task.id)
      const row = { id, name, kind: task.kind, source, compatible: false, reason: null }
      try {
        ensure(!tasks.has(id), '同一来源的任务标识重复，请先整理任务模板')
        ensure(task.kind === 'prompt', '仅支持可独立执行的提示词模板')
        ensure(typeof task.prompt === 'string' && task.prompt.trim(), '没有可复用的文本提示词')
        ensure(
          !task.skillPaths?.length && (!task.agentId || task.agentId === 'build'),
          '依赖专属技能或执行角色，请单独配置',
        )
        ensure(task.sessionMode !== 'bind', '依赖已绑定的会话，请先整理为独立提示词')
        ensure(task.continue !== true, '依赖长期跟进的研发任务，请先整理为独立提示词')
        ensure(typeof task.id === 'string' && /^[a-zA-Z0-9_.-]+$/.test(task.id), '任务模板标识无效')
        // The picker and conversion both use the real node definition. Keep
        // native task settings private even when an older template is invalid.
        const node = definition({
          id: 'task-' + task.id,
          name,
          kind: 'prompt',
          prompt: task.prompt,
          expected: '执行记录.md',
          acceptance: '完成任务说明并提供可核对的依据',
        })
        row.raw = { task, node }
        row.compatible = true
      } catch (error) {
        if (error.status !== 422) throw error
        row.reason = error.message
      }
      tasks.set(id, row)
    }
  }
  return [...tasks.values()]
}

export function resources(root,provider){
  const projects=()=>summarizeProjectMap(root).rows
  const packs=()=>Object.entries(loadPackConfig(root).packs||{})
    .filter(([,v])=>v.status!=='disabled').flatMap(([id,v])=>{
      const profile=packProfile(root,id)
      return profile?[{id,name:v.label||v.name||id,...profile}]:[]
    })
  function selected(run,node){
    const ids=node?.systemId?[node.systemId]:run?.inputs?.systemIds||[]
    const rows=projects()
    return ids.map(id=>{
      const matches=rows.filter(row=>row.id===id)
      return matches.length===1?matches[0]:{id,path:'-'}
    })
  }
  function validate(template,inputs){
    let availableSkills
    const validPacks=new Map(packs().map(p=>[p.id,p]))
    if(inputs)for(const id of inputs.systemIds){
      ensure(projects().filter(s=>s.id===id).length===1,'请在系统登记中核对 '+id)
    }
    for(const n of allNodes(template)){
      for(const path of n.skillPaths||[]){
        availableSkills??=new Set(nodeSkills(root).map(s=>s.id))
        ensure(availableSkills.has(path),'节点技能不可用 '+path)
      }
      if(n.kind==='pack'){
        const profile=validPacks.get(n.packId)
        ensure(profile,'Pack 不可用 '+n.packId)
        ensure(!n.designGate||profile.stages.includes('design'),'Pack 未声明设计阶段')
        for(const slot of n.artifactOutputs||[])ensure(profile.stages.length?profile.stages.includes(slot.phase):!slot.phase,
          '交接产物 '+slot.key+' 的阶段不在已登记 Pack 流程内')

        if(inputs)n.packProfile={stages:profile.stages,...(profile.details&&{details:profile.details}),revision:profile.revision,values:resolveInputs(n,inputs,profile)}
      }
      if(n.kind==='script')ensure(scripts.some(s=>s.id===n.scriptId),'未登记的脚本')
      if(n.kind==='prompt'||n.kind==='pack')ensure(n.prompt,'请填写「'+n.name+'」的任务说明')
      if(n.designGate)ensure(provider.designGate,'当前执行器不支持设计确认')
      if(n.systemId&&inputs)ensure(inputs.systemIds.includes(n.systemId),'请勾选节点需要的系统 '+n.systemId)
      if(n.writes&&inputs)ensure(inputs.systemIds.length,'写入代码前请选择业务系统')
      for(const id of n.requires||[])ensure(Object.hasOwn(checkNames,id),'环境检查未登记 '+id)
    }
  }
  return {
    selected,validate,packs,
    resolveRunSkillPins(ids){
      if(!ids.length)return []
      const available=new Set(nodeSkills(root).map(s=>s.id))
      return ids.map(id=>{
        ensure(available.has(id),'节点技能不可用 '+id)
        try{return pinRunSkill(root,id)}catch{ensure(false,'节点技能说明不可用或超过 512 KB '+id)}
      })
    },
    checks(run){
      const rows=selected(run),model=provider.available()
      const versionChecks=Object.fromEntries([17,21].map(v=>['jdk'+v,allNodes(run.template).some(n=>n.requires?.includes('jdk'+v))&&hasJdk(process.env,v)]))
      const jdk=allNodes(run.template).some(n=>n.requires?.includes("jdk"))&&hasJdk()
      const registered=new Map(rows.map(row=>[row.id,usable(row)]))
      function status(selected){
        const projects=selected.length>0&&selected.every(row=>registered.get(row.id))
        return {...versionChecks,jdk,projects,git:projects&&selected.every(row=>existsSync(join(row.path,'.git'))),model}
      }
      // Resolve each selected ID once for this admission check. Two IDs
      // might map to the same physical checkout. Do not merge distinct
      // linked worktrees by their common Git dir.
      const pinned=new Map()
      const global=status(rows)
      const byNode=Object.fromEntries(allNodes(run.template).map(node=>{
        const targets=node.systemId?rows.filter(row=>row.id===node.systemId):rows
        const checks=targets===rows?global:status(targets)
        let blocked=node.writes&&!checks.projects?'业务仓目录不可用，请核对系统登记':
          ['prompt','pack'].includes(node.kind)&&!model?'本机模型尚未就绪，请检查执行器连接':''
        let writeTargets
        if(node.writes&&node.kind!=='human'&&!blocked){
          try{
            writeTargets=targets.map(row=>{
              if(!pinned.has(row.id)){
                let pin
                try{pin=workspaceLeaseTargets([row])[0]}catch{}
                pinned.set(row.id,pin)
              }
              const pin=pinned.get(row.id)
              if(!pin)throw Error()
              return pin
            })
            if(!writeTargets.length)throw Error()
          }catch{writeTargets=undefined;blocked='无法确认真实 Git 工作树，暂不派发写入任务'}
        }
        return [node.id,{...checks,blocked,...(writeTargets&&{writeTargets})}]
      }))
      return {...global,byNode,labels:checkNames}
    },
    catalog(){
      return {scripts,nodeSkills:nodeSkills(root),packs:packs(),systems:projects().map(row=>({id:row.id,name:row.id,available:!!usable(row)})),
        checks:Object.entries(checkNames).map(([id,name])=>({id,name})),
        taskTemplates:publicTasks(root).map(({raw,...visible})=>visible),
        capabilities:{aiPropose:provider.available()&&!!provider.client,designGate:!!provider.designGate,model:provider.available(),provider:provider.name}}
    },
    fromTask({ taskId }) {
      const row = publicTasks(root).find((item) => item.id === taskId)
      ensure(row, '找不到指定的任务模板，请刷新目录')
      ensure(row.compatible, row.reason)
      const { task, node } = row.raw
      const changes = [
        '复制任务名称与执行提示词，后续单独维护。',
        '不复制触发时间、启用状态、推送、执行历史与审批权限。',
      ]
      if (task.maxRetries != null || task.timeoutMs != null) changes.push('不沿用原任务的重试和超时设置。')
      if (task.supervisor?.enabled) changes.push('不沿用融融监看，请在节点中重新设置复核。')
      changes.push('请核对节点产物、验收与所需系统。')
      return { node, changes }
    }
  }
}
