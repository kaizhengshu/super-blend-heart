import {recordMetric,recordWorkflowRun} from '../bh-observability-lib.mjs'
import {executionPolicy} from '../../bh-batch-runner/execution-policy.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { statSync } from 'node:fs'
import { dirname } from 'node:path'
import { attemptStartWorkflowRun,readSchedulerConfig } from '../../../.opencode/lib/bh-batch-scheduler-lib.js'
import { listRuns,readRun,patchRun } from '../../../.opencode/lib/bh-batch-runs-lib.js'
import { initTopic,listTopicsNewestFirst } from '../../../.opencode/lib/bh-topic-contract-lib.js'
import { ensure } from '../../../agentic-workflow/workflow/data.mjs'
import { resources } from './resources.mjs'
import { executeScript } from './scripts.mjs'
import { createProvider } from './provider.mjs'
import {createAdviser} from './adviser.mjs'
import {workspaceEvidence,changedBranch,workspaceLeaseTargets} from './git.mjs'
import {syncBatchWake} from './wakes.mjs'
import {notify} from './notifications.mjs'

const jobFor=binding=>'wf-task-'+binding.key
const bindingOf=({binding,run})=>({missionId:run.id,nodeId:binding.nodeId,revision:run.revision,
  attempt:binding.attempt,inputDigest:binding.inputDigest,bindingKey:binding.key,phase:binding.phase})
// Legacy results may omit duplicated metadata. A declared owner, attempt or
// phase that contradicts the binding is different from an old missing field.
function matchesRun(record,{run,node,binding,execution}){
  const owner=record?.workflow
  if(!owner||record.jobId!==jobFor(binding)||owner.bindingKey!==binding.key||node.id!==binding.nodeId)return false
  const agrees=(key,value)=>!Object.hasOwn(owner,key)||owner[key]===value
  return agrees('inputDigest',binding.inputDigest)&&agrees('missionId',run.id)&&
    agrees('nodeId',binding.nodeId)&&agrees('attempt',binding.attempt)&&
    (agrees('phase',binding.phase)||(owner.phase==null&&binding.phase==null))&&
    (!execution?.runId||execution.runId===record.id)&&
    (!execution?.topicId||!record.topicId||execution.topicId===record.topicId)
}
const identity=record=>({jobId:record.jobId,runId:record.id,topicId:record.topicId||undefined,
  sessionId:record.sessionId||undefined,...record.sessionIdentity?.id===record.sessionId&&{sessionIdentity:record.sessionIdentity},agentId:record.agentId,adapter:record.workflow?.adapter,
  branch:record.gitStart?.[0]?.branch,commit:record.gitStart?.[0]?.commit,git:record.gitStart})
const leaseIdentity=rows=>JSON.stringify(rows.map(({id,path,pathFingerprint,fileFingerprint})=>
  [id,path,pathFingerprint,fileFingerprint]))
function currentWriterTargets(frozen,binding){
  try{
    return frozen?.version===2&&frozen.bindingKey===binding.key&&frozen.targets?.length&&
      leaseIdentity(frozen.targets)===leaseIdentity(workspaceLeaseTargets(frozen.targets))
  }catch{return false}
}
const busy={global_busy_queue:'等待执行空位',skipped_global_busy:'等待执行空位',skipped_pack_busy:'等待其他 Pack 释放环境',skipped_topic_busy:'等待研发任务空闲'}

async function reveal(path){
  try{
    ensure(statSync(path).isFile(),'文件不可用')
    // Use ShellExecute from the hidden console. Keep the actual path out of cmd syntax.
    if(process.platform==='win32'){
      const child=spawn('cmd.exe',['/d','/c','start','','.'],{
        cwd:dirname(path),stdio:'ignore',windowsHide:true
      })
      const [code]=await once(child,'exit')
      ensure(code===0,'系统无法打开目录')
      return
    }
    const [exe,...args]=process.platform==='darwin'?['open','-R',path]:['xdg-open',dirname(path)]
    const child=spawn(exe,args,{stdio:'ignore',detached:true,windowsHide:true})
    await once(child,'spawn')
    child.unref()
  }catch{ensure(false,'无法定位文件，请核对本机目录或桌面环境',409)}
}

export function createBhAdapter(root,provider=createProvider(root)){
  const available=resources(root,provider)
  // The topic contract is persisted before the scheduler records a job.
  // Recover that boundary without deriving ownership from a task's title.
  function ownedTopic({run,node,execution,state}){
    if(node?.kind!=='pack')return
    const previous=state?.history?.findLast(h=>h.execution?.topicId)?.execution?.topicId
    const expected=execution?.topicId||previous
    const topics=listTopicsNewestFirst(root,{limit:Infinity,includeChat:false})
    const owned=topics.filter(t=>t.workflow?.missionId===run.id&&t.workflow.nodeId===node.id)
    ensure(owned.length<=1,'当前节点有多个研发任务，请先核对开题归属')
    const topic=owned[0]
    ensure(!expected||topic?.task_id===expected,'研发任务归属与原题不一致，请先核对现场')
    ensure(!topic||topic.pack_id===node.packId,'原题的 Pack 不一致，请核对研发任务')
    return topic?.task_id
  }
  const lookup=data=>{
    const {binding}=data
    const matches=listRuns(root,{jobId:jobFor(binding)})
    ensure(matches.length<=1,'发现重复跑次，请核对执行现场')
    const record=matches[0]
    if(!record){
      const topicId=ownedTopic(data)
      return topicId?{topicId}:null
    }
    ensure(matchesRun(record,data),'跑次与派工记录不一致，请先核对')
    return identity(record)
  }
  function start(data){
    const {node,run,state,binding,execution}=data
    const script=node.kind==='script'
    if(!script){
      ensure(provider.available(),'模型执行器不可用，请检查 BH 的运行模式')
      if(provider.ready&&!provider.ready()){
        provider.prepare?.()
        return {defer:'正在核实模型连接'}
      }
    }
    const meta={...bindingOf(data),adapter:script?'script':provider.name}
    const job={id:jobFor(binding),workflow:meta,kind:script?'script':node.kind==='pack'?'workflow':'prompt',
      name:run.template.name+' · '+node.name,enabled:true,agentId:'build',supervisor:{enabled:false},
      sessionMode:execution?.sessionId?'bind':'new',sessionId:execution?.sessionId,
      prompt:node.prompt,packId:node.packId}
    let systems=available.selected(run,node)
    if(node.writes){
      const frozen=data.state.execution?.workspaceLease
      let selected
      try{selected=workspaceLeaseTargets(systems)}catch{}
      ensure(frozen?.version===2&&frozen.bindingKey===binding.key&&frozen.targets?.length&&selected&&
        leaseIdentity(frozen.targets)===leaseIdentity(selected),
        '派工前工作树登记已变化或不能核实，暂不启动写入')
      const guides=new Map(systems.map(row=>[row.id,row.guide]))
      systems=frozen.targets.map(({id,path})=>({id,path,guide:guides.get(id)}))
    }
    const gitStart=node.writes||node.requires?.includes('git')?workspaceEvidence(systems):undefined
    const drift=changedBranch(execution?.git,gitStart)
    ensure(!drift,drift)
    if(node.kind==='pack'){
      const installed=available.packs().find(p=>p.id===node.packId)
      ensure(installed&&(!node.packProfile||installed.revision===node.packProfile.revision),'Pack 已卸载或阶段配置发生变化，请核实后再派工')
      const topic=ownedTopic(data)||initTopic(root,{pack_id:node.packId,workflow:{missionId:run.id,nodeId:node.id},topic:
        ('流程 '+(run.inputs.topicTitles?.[node.id]||node.name).replace(/[^\p{L}\p{N} -]/gu,'').slice(0,36)+' '+run.id.slice(-8)).trim(),
        summary:'关联流程 '+run.id+' · '+node.id,system_ids:systems.map(r=>r.id)}).task_id
      job.topicId=topic
    }
    const result=attemptStartWorkflowRun(root,job,job.topicId,readSchedulerConfig(root))
    if(!result.started&&busy[result.reason])return {defer:busy[result.reason],topicId:job.topicId}
    ensure(result.run?.id,'派工未被受理 '+(result.reason||''))
    const runId=result.run.id
    const record=patchRun(root,runId,{attempt:state.attempt,gitStart})
    const finish=(status,extra)=>recordWorkflowRun(root,patchRun(root,runId,{status,finishedAt:new Date().toISOString(),...extra}))
    const failed=e=>finish('error',{error:e.message})
    if(result.started){
      try{
        if(script){
          const submitted=executeScript(data)
          const accept=report=>finish('success',{outputText:report.summary,workflowReport:report})
          if(submitted?.then)submitted.then(accept).catch(failed)
          else accept(submitted)
        }else{
          const input={...data,root,job,runId,loadResult:result.loadResult,systems}
          Promise.resolve(provider.execute(input)).catch(failed)
        }
      }catch(e){failed(e)}
    }
    return identity(record)
  }
  function inspect(data){
    const {execution,binding}=data
    const record=readRun(root,execution.runId)
    if(!matchesRun(record,data)||record.workflow.inputDigest!==binding.inputDigest)return {status:'unknown',missing:!record,message:'跑次与本次节点、尝试或输入不一致，请先核对执行现场'}
    const result=identity(record)
    if(record.status==='running'){
      provider.probe?.(record,data)
      if(record.probeError)return {...result,status:'unknown',message:record.probeError}
      return {...result,status:'running'}
    }
    if(['workflow_unconfirmed','orphan_failed'].includes(record.status)){
      return {...result,status:'unknown',manualCheck:true,message:record.error||'原执行器已中断，请核对实际变更和现场'}
    }
    if(record.status!=='success')return {...result,status:'failed',error:record.error||record.message||record.status}
    // Check the originally dispatched path, never a newly mapped system ID.
    // A terminal result alone does not prove a replacement directory is safe.
    if(data.node.writes&&execution.workspaceLease&&!currentWriterTargets(execution.workspaceLease,binding))
      return {...result,status:'unknown',manualCheck:true,message:'原工作树身份已变化，请核对原执行现场后再处理'}
    // A legacy terminal receipt still resolves the exact runner attempt,
    // but it cannot prove what a subsequently edited project map points to.
    // Preserve its original baseline on the execution record, never
    // present observations of the newly mapped repository as its evidence.
    const legacyWriter=data.node.writes&&!execution.workspaceLease
    const git=!legacyWriter&&(data.node.writes||data.node.requires?.includes('git'))?
      workspaceEvidence(execution.workspaceLease?.targets||available.selected(data.run,data.node)):undefined
    const drift=legacyWriter?'':changedBranch(record.gitStart,git)
    if(drift)return {...result,status:'failed',error:drift}
    return {...result,status:'complete',report:record.workflowReport||provider.report?.(record,data),
      ...(legacyWriter&&{git:undefined,branch:undefined,commit:undefined}),
      ...(git&&{git,branch:git[0]?.branch,commit:git[0]?.commit})}
  }
  const session=provider.client&&{
    messageId:provider.client.messageId,
    ...Object.fromEntries(['history','identity','send','open'].filter(op=>typeof provider.client[op]==='function').map(op=>[op,async data=>{
      const {run,nodeId,execution}=data
      const row=readRun(root,execution.runId)
      ensure(row?.workflow?.missionId===run.id&&row.workflow.nodeId===nodeId&&
        row.workflow.bindingKey===execution.key&&row.sessionId===execution.sessionId,'会话已变更，请核对当前节点',409)
      return provider.client[op](data)
    }]))
  }
  return {...available,physicalWriteLeases:true,metric:event=>recordMetric(root,event),executionPolicy:()=>({...executionPolicy(root,"node"),outputVersion:2,extraDispatchLimit:20}),reveal,prepare:provider.prepare,...createAdviser(provider,available.catalog),start,lookup,inspect,session,notify:item=>notify(root,item),syncSchedules:(...args)=>syncBatchWake(root,...args)}
}
