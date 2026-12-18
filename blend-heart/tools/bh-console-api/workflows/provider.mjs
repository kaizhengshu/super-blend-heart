import { priorManifestPaths } from '../../../agentic-workflow/workflow/domain/artifact-protocol.mjs'
import {recordWorkflowRun} from '../bh-observability-lib.mjs'
import {silentDelivery} from './silent-delivery.mjs'
import {topicBaseline,topicChanges} from './topic-evidence.mjs'
import {nodeSkills} from './resources.mjs'
import {isBatchStubMode} from '../../../.opencode/lib/bh-batch-runner-config-lib.js'
import {buildWorkflowBootstrap} from '../../../.opencode/lib/bh-batch-topic-lib.js'
import {patchRun,readRun,touchHeartbeat} from '../../../.opencode/lib/bh-batch-runs-lib.js'
import {resolveTopicOutputContext,formatTopicOutputBlock} from '../../../.opencode/lib/bh-topic-output-lib.js'

import {executionPolicy,executionResult} from '../../bh-batch-runner/execution-policy.mjs'
export function nodeSystem(root,topic,policy=executionPolicy(root,'node')){
  return ['【编排节点约束】',policy.text,topic.topicDir && formatTopicOutputBlock(resolveTopicOutputContext(root,topic))].filter(Boolean).join('\n\n')
}
import {getManagedOpencodeState,probeManagedOpencode} from '../../bh-batch-runner/opencode-managed-lib.mjs'
import {observeAttempt} from './execution-observer.mjs'
import {sessionClient} from './session-client.mjs'
import {workflowSessionTitle} from './session-identity.mjs'
import {taskPrompt,usesNativeOutput} from './model-contract.mjs'
import {ensure} from '../../../agentic-workflow/workflow/data.mjs'
import {assertRunSkillPins} from '../../../.opencode/lib/bh-node-skill-pin-lib.js'

function result(root,runId,patch){
  const current=readRun(root,runId)
  if(!current||current.status!=='running')return
  recordWorkflowRun(root,patchRun(root,runId,{...patch,finishedAt:new Date().toISOString()}))
}

// Use the console's managed session and persisted batch run. Each probe
// advances only its own binding. Never dispose a shared instance to refresh
// one worker while siblings in the same parallel group are still running.
export function createProvider(root){
  const client=sessionClient(root)
  const inFlight=new Map()
  let verifying,nextCheck=0
  function available(){
    if(isBatchStubMode())return false
    const host=getManagedOpencodeState()
    return !!(host?.url&&host.status==='ready'&&host.hostReady&&host.modelVerified)
  }
  function ready(){
    const checked=getManagedOpencodeState()?.modelCheckedAt
    return available()&&checked&&Date.now()-checked<60000
  }
  function prepare(){
    if(ready()||isBatchStubMode()||verifying||Date.now()<nextCheck)return
    const host=getManagedOpencodeState()
    // Revalidate an existing link. A paused or disconnected host can only
    // be opened by the user or the console's existing startup policy.
    if(!host?.url||host.status==='starting')return
    nextCheck=Date.now()+15000
    verifying=probeManagedOpencode(root,{startupTimeoutMs:30000,recover:false}).catch(()=>{}).finally(()=>{verifying=null})
  }
  async function execute(data){
    const {job,runId,loadResult}=data
    const agentId=job.kind==='workflow'?loadResult?.coreSlot?.agent||'build':'build'
    const skillPaths=data.node.skillPaths,skillPins=data.node.skillPins
    if(skillPins?.length)assertRunSkillPins(root,skillPins)
    if(skillPaths?.length){
      const available=new Set(nodeSkills(root).map(s=>s.id))
      ensure(skillPaths.every(path=>available.has(path)),'节点技能已不可用，请核对技能目录')
    }
    const prompt=taskPrompt(data,data.systems)
    const {topicContext,prompt:task}=buildWorkflowBootstrap(root,{...job,prompt},job.topicId)
    const topicDir=topicContext?.topicDir
    ensure(!job.topicId||topicDir,'研发任务与工作流绑定不一致')
    const initialFiles=job.topicId&&data.run.executionPolicy?.outputVersion===2?topicBaseline(root,job.topicId):undefined
    const {id:sid,sessionIdentity}=await client.start({sessionId:job.sessionId,agentId,title:workflowSessionTitle(data),
      packId:job.packId,topicDir,skillPaths,skillPins,withIdentity:true})
    const id=client.messageId()
    const saved=patchRun(root,runId,{initialFiles,sessionId:sid,sessionIdentity,agentId,initialMessageId:id,submittedAt:new Date().toISOString()})
    ensure(saved?.status==='running','跑次已结束')
    const reply=await client.prompt(sid,{agentId,id,text:task,workflow:true,analysisOnly:!data.node.writes||data.state.phase==='design',system:nodeSystem(root,{topicDir,packId:job.packId},usesNativeOutput(data)?{text:data.run.executionPolicy.text.replace('通过 BH_RESULT 交回问题','明确说明需要确认的问题')}:data.run.executionPolicy)})
    patchRun(root,runId,{sendStatus:reply.status})
  }
  function uncertain(id,message){
    result(root,id,{status:'workflow_unconfirmed',error:message})
  }
  async function observe(record,data){
    const {sessionId:sid,id}=record
    const strictPaths=[...(data.node.artifactOutputs||[]).filter(o=>o.kind!=='report').map(o=>o.relativePath),
      ...priorManifestPaths(data.node,data.state)]
    const collect=()=>topicChanges(root,record.topicId,record.initialFiles,data.retainAttachment,strictPaths)
    let next=await observeAttempt(record,data,client)
    if(next.silentStop&&record.initialFiles&&record.topicId){
      next=await silentDelivery(record,data,client,collect)||next
      if(next.fileProbe){
        if(next.fileProbe!==record.fileProbe)patchRun(root,id,{fileProbe:next.fileProbe})
        return
      }
    }
    if(next.status==='running'){
      const sendStatus=next.sendStatus||record.sendStatus
      if((record.probeError||null)!==next.probeError||record.sendStatus!==sendStatus){
        patchRun(root,id,{probeError:next.probeError,sendStatus})
      }
      return
    }
    if(next.status==='success'&&record.initialFiles&&record.topicId&&next.workflowReport?.documents&&!next.workflowReport.topicDocuments){
      try{
        const {entries,omitted,observed}=collect()
        next.workflowReport.topicDocuments=entries
        next.workflowReport.omitted=omitted
        if(strictPaths.length)next.workflowReport.observedTopicFiles=observed
      }catch{
        return uncertain(id,'执行已结束，题目文件未能稳定采集，请核实原件')
      }
    }
    if(next.status!=='format'){
      result(root,id,{...next,probeError:null,...next.workflowReport&&{sendStatus:'delivered',executionResult:executionResult('node',next.workflowReport)}})
      return
    }
    // Formatting cannot change files or re-run tools.
    const mid=client.messageId()
    const saved=patchRun(root,id,{formatRequest:mid,formatRequestedAt:new Date().toISOString()})
    if(saved?.status!=='running')return
    await client.prompt(sid,{id:mid,agentId:record.agentId,readOnly:true,text:[
      '请只整理刚才的结果，不要重复执行，也不要调用工具。'+next.reason,
      '请返回本轮的完整 Markdown 正文，最后一行给出 BH_RESULT 和单行 JSON。缺信息用 question，未执行的任务用 fail。填写本轮真实结论。',
      'BH_RESULT '+JSON.stringify({bindingKey:data.binding.key,completed:true,outcome:'pass',summary:'本轮结论',fields:{}}),
    ].join('\n')})
  }
  function probe(record,data){
    if(!record.sessionId&&inFlight.has(record.id))return
    if(Date.now()-Date.parse(record.lastHeartbeatAt||record.startedAt)>20000)touchHeartbeat(root,record.id)
    if(inFlight.has(record.id))return
    const id=record.id
    const task=observe(record,data).catch(e=>{
      if(e.status===404)uncertain(id,'原会话已无法定位，请核对工作区后迁移')
      else if(!record.probeError)patchRun(root,id,{probeError:'会话连接中断，等待核对'})
    }).finally(()=>inFlight.delete(id))
    inFlight.set(id,task)
  }
  return {name:'BH',available,prepare,ready,designGate:true,execute,probe,client}
}
