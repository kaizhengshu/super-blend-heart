import {publicAttempt} from './report.mjs'
import {canListRun,listControls,listNode,listRun} from './list-view.mjs'
import {outputsView} from './outputs-view.mjs'
import { documentName } from './evidence-contract.mjs'
import { reportOf,createDelivery } from './delivery.mjs'
import {createArtifactDrafts} from './artifact-drafts.mjs'
import {createSessions} from './sessions.mjs'
import { createRuntime, apply } from './runtime.mjs'
import { join } from 'node:path'
import { MODULE_ROOT, stateDir } from '../lib/state.js'
import { TEMPLATES_DIR, PERSONAL_TEMPLATES_DIR } from '../lib/templates.js'
import {createDesigner} from './designer.mjs'
import { createCatalog } from './catalog.mjs'
import { allNodes, materials,pick } from './definition.mjs'
import { createMaterials } from './materials.mjs'
import { createRepository } from './repository.mjs'
import { ensure, digest,id, required, sha, text, stringList, WorkflowError } from './data.mjs'
import {reschedule} from './scheduling.mjs'
import {terminal} from './domain/snapshot.mjs'
import {validatedHandoffSnapshot} from './domain/handoff-snapshot.mjs'
import {createRun,controls,affected,nodeDependencies} from './domain/index.mjs'

import {createProposalJobs} from './assistant/jobs.mjs'
const nowIso=()=>new Date().toISOString()
function conditionalView(value,known){
  const version=sha(JSON.stringify(value))
  return known===version?{unchanged:true,version}:{...value,version}
}
function runTitle(value){
  const title=text(value,80,'需求标题')
  ensure(!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(title),'需求标题只能填写一行')
  return title
}

// A preview round-trip adds defaulted input fields. Keep idempotence for
// both forms even after a shared node advances to a newer published version.
function launchSignature(body,inputs){
  return digest({source:body.source,templateId:body.templateId,digest:body.digest,inputs,token:body.token})
}
export function createWorkflow({
  state=join(stateDir(),'workflows'), team=TEMPLATES_DIR, personal=PERSONAL_TEMPLATES_DIR,
  nodesDir=join(MODULE_ROOT,'templates','nodes'),canPublish=false, onSaved,claimLocal,clock=nowIso, adapter={},output=join(state,'output')
}={}){
  const repo=createRepository(state,onSaved,claimLocal,{physicalWriteLeases:adapter.physicalWriteLeases===true})
  const files=createMaterials(join(state,'materials'))
  const delivery=createDelivery(output,files)
  const artifactDrafts=createArtifactDrafts(state,delivery,clock)
  const runtime=createRuntime({adapter,files,repo,delivery,clock})
  const validateSave=template=>{files.verify(template);adapter.validate?.(template)}
  const catalog=createCatalog({team,personal,nodesDir,canPublish,validateSave})
  const sessions=createSessions(join(state,'session-outbox'),adapter.session)
  const designer=createDesigner(catalog,adapter)
  const proposals=createProposalJobs(join(output,'drafts'),designer,adapter.notify,join(state,'proposals'))
  const context=run=>({physicalWriteLeases:adapter.physicalWriteLeases===true,now:clock(),adapterReady:typeof adapter.start==='function',invalidEvidence:delivery.invalidEvidence(run),checks:adapter.checks?.(run)||{},busySystems:repo.busy(run.id),scheduleHolds:run.schedules?.filter(r=>r.status!=='synced').map(r=>r.nodeId)})
  function skillChange(run,nodeId,patch){
    if(!patch||!Object.hasOwn(patch,'skillPaths'))return {}
    const ids=affected(run,nodeId,patch)
    const node=allNodes(run.template).find(n=>n.id===nodeId)
    if(JSON.stringify(node?.skillPaths||[])===JSON.stringify(patch.skillPaths))return {}
    ensure(ids.every(id=>run.nodes[id].status!=='running'),'受影响节点正在执行，请先结束当前执行，再重新预览')
    ensure(typeof adapter.resolveRunSkillPins==='function','当前控制台不支持运行时节点技能校验')
    const pins=adapter.resolveRunSkillPins(patch.skillPaths)
    return {skillPins:pins,skillToken:digest({run:run.id,revision:run.revision,nodeId,pins})}
  }
  function publishedEvidenceIssue(run){
    if(run.delivery?.status!=='published')return
    const fault=delivery.issue(run)
    if(fault)return {...fault,message:fault.message.replace('或回退重跑','或基于原需求重新发起')}
  }
  function view(run,details=true,summary=false){
    const {signature,normalizedSignature,notified,noticeCursor,executionPolicy,...result}=run
    if(executionPolicy)result.policyVersion=executionPolicy.version
    // Closed records need reconciliation state, not today's workspace or lease probes.
    const available=summary?listControls(run):controls(run,terminal(run)?{now:clock()}:context(run))
    if(run.delivery?.status==='pending'){
      available.actions=[]
      for(const id of Object.keys(available.nodes))available.nodes[id]=[]
    }
    result.nodes=Object.fromEntries(Object.values(run.nodes).map(s=>[s.id,summary?listNode(s):publicAttempt(s)]))
    if(details){
      const gates=Object.values(run.nodes).filter(s=>s.status==='review'&&!s.decision)
      for(const s of gates){
        const fault=delivery.issue(run,s.id)
        if(!fault)continue
        result.evidenceIssue??=fault
        available.nodes[s.id]=available.nodes[s.id].filter(action=>action!=='approve')
      }
      if(run.delivery?.status==='incomplete')result.evidenceIssue={nodeId:run.delivery.nodeId,message:run.delivery.error}
      for(const s of Object.values(run.nodes))result.nodes[s.id].dependencies=nodeDependencies(run,s.id)
    }else {
      delete result.events
      result.inputs=pick(run.inputs,['requirement','requestId','parentRunId','systemIds','assignments'])
      result.inputs.requirement=result.inputs.requirement.slice(0,360)
    }
    const publishedIssue=publishedEvidenceIssue(run)
    if(publishedIssue){
      // Project availability separately. Never revise the signed snapshot,
      // or turn a damaged archive into an invitation to execute it twice.
      result.evidenceIssue=publishedIssue
      result.status='blocked'
      const state=result.nodes[publishedIssue.nodeId]
      result.nodes={...result.nodes,[publishedIssue.nodeId]:{...state,status:'unverified',reason:publishedIssue.message}}
    }
    const projected={...result,controls:available}
    return summary?listRun(projected):projected
  }

  function normalizeInputs(input={},prior){
    ensure(input&&typeof input==='object'&&!Array.isArray(input),'需要有效的发起参数')
    const refs=materials(input.materials)
    const title=refs.find(f=>f.role==='requirement')?.name
    const inputs={
      requirement:required(text(input.requirement,64000,'需求')||(title?'按《'+title+'》执行':''),64000,'需求'),
      materials:refs,
      instructions:text(input.instructions,16000),
      systemIds:stringList(input.systemIds),
      manualApprovals:stringList(input.manualApprovals,100),
      requestId:text(input.requestId,128)
    }
    const name=runTitle(input.title)
    if(name)inputs.title=name
    if(input.topicTitles!=null){
      ensure(typeof input.topicTitles==='object'&&!Array.isArray(input.topicTitles)&&Object.keys(input.topicTitles).length<=100,'开题名称格式无效')
      inputs.topicTitles=Object.fromEntries(Object.entries(input.topicTitles).map(([key,value])=>{
        ensure(typeof value==='string'&&/^[\p{L}\p{N} -]{1,36}$/u.test(value.trim()),'开题名称限 36 个文字、数字、空格或短横线')
        return [id(key,'节点'),value.trim()]
      }))
    }
    if(input.parameters!=null){
      ensure(typeof input.parameters==='object'&&!Array.isArray(input.parameters)&&Object.keys(input.parameters).length<=100,'发起参数格式无效')
      inputs.parameters=Object.fromEntries(Object.entries(input.parameters).map(([key,value])=>{
        ensure(/^[a-z][a-z0-9_-]{0,63}$/i.test(key)&&!Object.hasOwn(Object.prototype,key)&&typeof value==='string','发起参数无效')
        return [key,text(value,4000,'发起参数')]
      }))
    }
    if(inputs.requestId)id(inputs.requestId,'需求编号')
    if(input.assignments!=null){
      ensure(typeof input.assignments==='object'&&!Array.isArray(input.assignments),'系统分配无效')
      if(Object.keys(input.assignments).length)inputs.assignments={...input.assignments}
    }
    if(input.parentRunId){
      ensure(typeof input.parentRunId==='string'&&/^wf-[a-f0-9]{32}$/.test(input.parentRunId),'原实例标识无效')
      const parent=prior?.inputs?.parentRunId===input.parentRunId?prior:repo.load(input.parentRunId,true)
      ensure(parent,'找不到原实例，请重新选择',404)
      ensure(!inputs.requestId||inputs.requestId===parent.inputs.requestId,'原实例与当前需求编号不一致')
      inputs.parentRunId=input.parentRunId
      inputs.requestId=parent.inputs.requestId
    }
    return inputs
  }
  function preview(body){
    const template=catalog.get(body.source,body.templateId,required(body.digest,64,'模板摘要'))
    const inputs=normalizeInputs(body.inputs)
    for(const [key,system] of Object.entries(inputs.assignments||{})){
      const node=allNodes(template).find(n=>n.id===key)
      ensure(node?.writes&&!node.systemId&&inputs.systemIds.includes(system),'请核对写入节点与业务系统')
      node.systemId=system
    }
    for(const key of Object.keys(inputs.topicTitles||{}))ensure(allNodes(template).some(n=>n.id===key&&n.kind==='pack'),'开题节点不存在')
    files.verify(template,inputs)
    adapter.validate?.(template,inputs)
    for(const key of inputs.manualApprovals)ensure(allNodes(template).some(node=>node.id===key&&node.aiApproval),'未找到代批节点 '+key)
    return {template,inputs,token:digest({template,inputs})}
  }
  let naming=0
  const titleWorkers=[Promise.resolve(),Promise.resolve()]
  let nextWorker=0
  function nameInBackground(run,inputs){
    if(!adapter.suggestRunTitle||naming>=24)return
    naming++
    const worker=nextWorker++%titleWorkers.length
    titleWorkers[worker]=titleWorkers[worker].then(async()=>{
      const ref=inputs.materials.find(m=>m.role==='requirement')
      const material=ref?files.read(ref.digest,ref.size).slice(0,2400):undefined
      const name=runTitle(await adapter.suggestRunTitle({requirement:inputs.requirement.slice(0,4000),material,template:run.template.name}))
      if(name)await repo.exclusive(run.id,()=>{
        const current=repo.load(run.id)
        if(!current.title)repo.save({...current,title:name,titleSource:'model'})
      })
    }).catch(()=>{}).finally(()=>{naming--})
  }

  async function launch(body){
    const key=required(body.requestKey,128,'请求标识')
    const runId='wf-'+digest(key).slice(0,32)
    const signature=launchSignature(body,body.inputs)
    let namingInput
    const response=await repo.exclusive(runId,async()=>{
      const prior=repo.load(runId,true)
      if(prior){
        ensure(prior.signature===signature||prior.normalizedSignature===signature||prior.normalizedSignature===launchSignature(body,normalizeInputs(body.inputs,prior)),'请求标识已用于其他内容，请重新发起',409,'reused_request')
        return {run:view(prior)}
      }
      const {template,inputs,token}=preview(body)
      ensure(token===body.token,'计划已变化，请重新核对',409,'stale')
      const normalizedSignature=launchSignature(body,inputs)
      if(!inputs.requestId)inputs.requestId=runId
      const {title,...executionInputs}=inputs
      const run=createRun({id:runId,template,inputs:executionInputs,now:clock()})
      if(title){run.title=title;run.titleSource='user'}
      else namingInput=executionInputs
      if(adapter.executionPolicy)run.executionPolicy=adapter.executionPolicy()
      run.signature=signature
      run.normalizedSignature=normalizedSignature
      repo.save(run)
      return {run:view(await runtime.advance(run,context(run)))}
    })
    if(namingInput)nameInBackground(response.run,namingInput)
    return response
  }
  async function request(method,path,body={},query=new URLSearchParams()){
    ensure(body&&typeof body==='object'&&!Array.isArray(body),'需要 JSON 对象')
    if(method==='GET'&&path.startsWith('/materials/'))return {content:files.read(path.slice(11))}
    switch(method+' '+path){
      case 'POST /materials':return {material:files.put(body)}
      case 'GET /catalog': {
        const host=await adapter.catalog?.()||{}
        return {...catalog.list(),...host,capabilities:{...host.capabilities,reviseDrafts:true,draftStorage:true,backgroundProposals:true,canPublish}}
      }
      case 'POST /templates':return designer.save(body)
      case 'POST /templates/publish':{
        ensure(canPublish===true,'仅维护人可发布公司模板',403)
        const result=designer.trial(body.template)
        ensure(result.checks.every(c=>c.ok)&&result.trialToken===body.trialToken,'请重新校验公司模板',409)
        return {template:catalog.publishTeam(body)}
      }
      case 'POST /templates/remove':return catalog.remove(body)
      case 'POST /nodes/personal':return catalog.saveNode(body)
      case 'POST /nodes/personal/remove':return catalog.removeNode(body)
      case 'POST /templates/validate':return designer.trial(body.template)
      case 'POST /proposals':return proposals.submit(body)
      case 'GET /proposals':return proposals.list()
      case 'GET /proposals/detail':return proposals.get(query.get('id'))
      case 'POST /proposals/update':
        if(body.action==='adopt')catalog.get('personal',body.templateId)
        return proposals.update(body)
      case 'POST /proposals/remove':return proposals.remove(body.id)
      case 'POST /templates/propose':return designer.propose(body)
      case 'POST /templates/from-task':
        ensure(adapter.fromTask,'未接入任务模板库',503)
        return adapter.fromTask(body)
      case 'POST /nodes/check':return catalog.check(body)
      case 'POST /nodes/publish':return catalog.publish(body)
      case 'POST /topics/suggest':{
        const {template,inputs}=preview(body)
        const nodes=allNodes(template).filter(n=>n.kind==='pack').map(n=>({
          id:n.id,name:n.name,title:inputs.topicTitles?.[n.id],choose:!!n.writes&&!n.systemId&&inputs.systemIds.length>1
        }))
        ensure(nodes.length&&adapter.suggestTopics,'当前模板不支持拟题')
        return adapter.suggestTopics({nodes,requirement:inputs.requirement,systems:inputs.systemIds})
      }
      case 'POST /preview':return preview(body)
      case 'POST /runs':return launch(body)
      case 'GET /runs': {
        const sortRecords=runs=>runs.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
        if(query.get('view')==='outputs')return conditionalView({runs:sortRecords(repo.keys().map(key=>{
          const row=repo.load(key)
          return outputsView(row,publishedEvidenceIssue(row))
        }))},query.get('known'))
        if(query.get('view')!=='list')return {runs:sortRecords(repo.keys().map(key=>view(repo.load(key),false)))}
        const runs=[],unavailable=[]
        for(const key of repo.keys()){
          let row
          try{row=repo.load(key)}
          catch(e){
            if(!(e instanceof WorkflowError)||!['unreadable','missing_run'].includes(e.code))throw e
            unavailable.push(key)
            continue
          }
          if(!canListRun(row,key)){unavailable.push(key);continue}
          runs.push(view(row,false,true))
        }
        const overview={runs:sortRecords(runs),...(unavailable.length&&{unavailable:unavailable.sort()})}
        return conditionalView(overview,query.get('known'))
      }
    }
    const m=/^\/runs\/(wf-[a-f0-9]{32})(?:\/(.+))?$/.exec(path)
    if(m){
      const [,key,op]=m
      const match=/^sessions\/([\w.-]+)(?:\/(send|open))?$/.exec(op||'')
      if(method==='POST'&&op==='open-folder'){
        ensure(adapter.reveal,'当前宿主不支持打开文件夹',503)
        ensure(Object.keys(body).every(key=>key==='digest'||key==='selection')&&
          (body.selection===undefined||(typeof body.selection==='string'&&body.selection.length<=512&&typeof body.digest==='string')),'仅接受产物摘要和定位标识')
        await adapter.reveal(delivery.locate(repo.load(key),body.digest,body.selection))
        return {ok:true}
      }
      if(match&&method===(match[2]?'POST':'GET'))return sessions.invoke(repo.load(key),match[1],match[2],body,query)
      const draft=/^artifact-drafts\/([a-f0-9]{64})$/.exec(op||'')
      if(draft&&method==='GET')return {draft:artifactDrafts.read(repo.load(key),draft[1],query.get('selection'))}
      if(draft&&method==='POST')return repo.exclusive(key,()=>({draft:artifactDrafts.save(repo.load(key),draft[1],body.selection,body)}))
      if(method==='GET'){
        const run=repo.load(key)
        if(!op){
          const data={run:view(run)}
          return query.get('view')==='detail'?conditionalView(data,query.get('known')):data
        }
        if(op==='report')return {content:reportOf(view(run))}
        const received=/^nodes\/([A-Za-z0-9][A-Za-z0-9_-]{0,95})\/handoff\/([a-f0-9]{64})$/.exec(op)
        if(received){
          const [,nodeId,hash]=received
          const binding=query.get('binding')
          const state=Object.hasOwn(run.nodes,nodeId)?run.nodes[nodeId]:null
          const node=allNodes(run.template).find(n=>n.id===nodeId)
          const denied='没有本次尝试可读的交接文件'
          ensure(node&&state?.binding?.key&&/^[a-f0-9]{64}$/.test(binding||'')&&
            state.binding.key===binding&&state.binding.nodeId===nodeId&&state.binding.attempt===state.attempt,denied,404)
          // Older runs can use their recorded inputs, never the producer's live output.
          const handoff=validatedHandoffSnapshot(node,state)
          ensure(handoff?.inputs?.some(input=>{
            const phaseRefs=node.packProfile?.values?.filter(r=>r.source==='file'&&r.value?.nodeId===input.nodeId&&r.value?.key===input.key)||[]
            return (!phaseRefs.length||phaseRefs.some(r=>!r.stage||r.stage===state.binding.phase))&&
              input.files.some(file=>file.digest===hash)
          }),denied,404)
          return {content:delivery.read(run,hash)}
        }
        if(op.startsWith('artifacts/'))return {content:delivery.read(run,op.slice(10))}
      }
      if(method==='POST'&&['commands','tick','impact','reschedule'].includes(op))return repo.exclusive(key,async()=>{
        let run=repo.load(key)
        const ctx=context(run)
        if(op!=='tick'){
          ensure(run.revision===body.revision,'实例已变化，请刷新后重新核对',409,'stale')
          if(op==='impact'){
            try{
              const ids=affected(run,body.nodeId,body.patch)
              const {skillToken}=skillChange(run,body.nodeId,body.patch)
              return {affected:ids,...skillToken&&{skillToken}}
            }catch(e){throw new WorkflowError(e.message)}
          }
          ensure(run.delivery?.status!=='pending','归档期间请勿操作流程，请先恢复归档',409)
          const allowed=controls(run,ctx)
          const cmd=op==='reschedule'?reschedule(run,body):
            pick(body,['type','nodeId','note','checked','patch','selected','reasons','review','newSession'])
          if(!cmd)return {run:view(await runtime.advance(run,ctx,body))}
          if(body.minutes&&['approve','reject'].includes(cmd.type)){
            cmd.minutes=materials([body.minutes],false)[0]
            files.read(cmd.minutes.digest,cmd.minutes.size)
          }
          if(['recheck','approve'].includes(cmd.type))delivery.assertEvidence(run,cmd.nodeId)
          if(cmd.note)cmd.note=text(cmd.note,16000)
          if(cmd.type==='verify')for(const artifact of run.nodes[cmd.nodeId]?.receipt?.artifacts||[])delivery.read(run,artifact.digest)
          const actions=cmd.nodeId==null?allowed.actions:allowed.nodes[cmd.nodeId]
          ensure(Array.isArray(actions)&&actions.includes(cmd.type),'当前不可执行该操作')
          if(cmd.type==='change'){
            const scoped=skillChange(run,cmd.nodeId,cmd.patch)
            if(scoped.skillToken){
              ensure(body.skillToken===scoped.skillToken,'节点技能内容或影响已变化，请重新预览后再确认',409,'stale')
              cmd.skillPins=scoped.skillPins
            }
          }
          if(cmd.type==='manualPass'){
            const s=run.nodes[cmd.nodeId]
            const node=run.template.steps.flatMap(step=>step.nodes).find(n=>n.id===cmd.nodeId)
            ensure(body.confirmed===true&&cmd.note?.trim()&&body.bindingKey===s.binding.key,'请核对本次执行、产物和外部影响')
            delivery.assertEvidence(run,cmd.nodeId)
            cmd.receipt=delivery.receive(run,s,{...s.execution,report:{
              bindingKey:s.binding.key,summary:cmd.note,outcome:'pass',completed:true,
              documents:[{name:documentName(node,s.binding.phase),content:body.content}]
            }})
          }
          run=apply(run,cmd,ctx)
          repo.save(run)
          if(cmd.type==='recheck')adapter.metric?.({type:'recheck',runId:run.id})
        }
        return {run:view(await runtime.advance(run,ctx,op==='reschedule'?body:undefined))}
      })
    }
    throw new WorkflowError('未提供该工作流操作',404,'not_found')
  }
  function markActive(messages){
    const seen=new Map()
    for(const m of messages){
      const proposal=m.metadata?.workflow?.proposalId
      if(proposal&&m.source?.kind==='workflow'&&m.source.id===proposal){
        m.workflowActive=proposals.has(proposal)
        continue
      }
      const key=m.metadata?.workflow?.runId
      if(m.source?.kind!=='workflow'||!/^wf-[a-f0-9]{32}$/.test(key))continue
      try{
        if(!seen.has(key))seen.set(key,repo.load(key,true))
        const run=seen.get(key)
        if(run)m.workflowActive=!!run.notified?.includes(String(m.dedupeKey).slice('workflow:'.length))
      }catch{ /* Leave the message readable while a record is being recovered. */ }
    }
  }
  return {request,markActive,recover:()=>repo.keys().map(id=>repo.load(id)),tick:key=>repo.exclusive(key,async()=>{
    const run=repo.load(key)
    return runtime.advance(run,context(run))
  })}
}
