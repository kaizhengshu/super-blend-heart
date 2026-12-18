import { operatorArchiveInventory, registeredArtifacts } from './domain/handoff-snapshot.mjs'
import { parseArtifactManifest, priorManifestPaths } from './domain/artifact-protocol.mjs'
import {checkCases,checkDocument} from './program-check.mjs'
import {assertEvidenceText,expectedFile} from './evidence-contract.mjs'
import {readableName} from './artifact-name.mjs'
import {readFileSync,writeFileSync,mkdirSync,lstatSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {atomic,ensure,id,required,saveJson,sha,text,WorkflowError} from './data.mjs'
import {allNodes,pick} from './definition.mjs'

import {decisions,approvalHistory,attempts,reportOf,publicExecution} from './report.mjs'
export {reportOf}

// Only the current attempt and accounted Matt phases may feed a new handoff.
export function validEvidence(run){
  return allNodes(run.template).flatMap(n=>{
    const s=run.nodes[n.id]
    if(s.status!=='done')return []
    const sources=(s.phaseSources||[]).map(attempt=>s.history.find(h=>h.attempt===attempt))
    return [...sources,s].map(item=>{
      ensure(item,'找不到阶段依据 '+n.name)
      return {id:n.id,attempt:item.attempt,phase:item.phase,artifacts:item.receipt?.artifacts||[]}
    })
  })
}
export function createDelivery(root,files){
  const dir=run=>join(root,id(run.inputs.requestId,'需求标识'),'runs',id(run.id))
  function file(run,hash){
    ensure(/^[0-9a-f]{64}$/.test(hash),'产物摘要格式有误')
    return join(dir(run),'artifacts',hash+'.md')
  }
  function read(run,hash){
    let content
    const p=file(run,hash)
    try{content=readFileSync(p,'utf8')}catch{ensure(false,'产物缺失或暂时不可读',409)}
    ensure(sha(content)===hash,'产物摘要发生变化，请重新核实',409)
    return content
  }
  function save(run,document){
    const name=required(document?.name,240,'产物名称')
    required(document?.content,1024*1024,'产物正文')
    const content=document.content
    const digest=sha(content)
    atomic(file(run,digest),content)
    return {name,digest,size:Buffer.byteLength(content)}
  }
  function attachment(run,ref){
    ensure(/^[a-f0-9]{64}$/.test(ref.byteDigest),'原件摘要格式有误')
    const path=join(dir(run),'artifacts',ref.byteDigest+'.bin')
    ensure(lstatSync(path).isFile(),'原件不可用')
    const bytes=readFileSync(path)
    ensure(bytes.length===ref.byteSize&&sha(bytes)===ref.byteDigest,'原件已变更，请重新核实')
    return bytes
  }
  function retainAttachment(run,name,bytes){
    const byteDigest=sha(bytes),byteSize=bytes.length
    atomic(join(dir(run),'artifacts',byteDigest+'.bin'),bytes)
    const content=['原件已归档，点击文件夹图标定位原件。',name,byteSize+' 字节','SHA-256 · '+byteDigest].join('\n\n')
    return {name,byteDigest,byteSize,content,digest:sha(content)}
  }
  function receive(run,state,result){
    const {binding,execution}=state
    ensure(result.runId===execution.runId&&result.jobId===execution.jobId,'跑次与当前尝试不匹配')
    const report=result.report
    ensure(report&&report.bindingKey===binding.key,'报告不属于当前节点尝试')
    const summary=required(report.summary,8000,'结果说明')
    const outcome=report.outcome
    if(outcome==='question'||outcome==='fail')return {binding,outcome,summary,
      ...(outcome==='question'&&report.reasonCode==='evidence_pending'&&{reasonCode:report.reasonCode})}
    ensure(['pass','reject'].includes(outcome),'缺少验收结论')
    ensure(report.completed===true&&!report.openQuestion&&!report.blockedReason,'执行器仍有未决问题或未完成工作')
    ensure(Array.isArray(report.documents)&&report.documents.length>0&&report.documents.length<=12,'缺少可核对的产物')
    const definition=allNodes(run.template).find(n=>n.id===state.id)
    const expected=expectedFile(definition)
    if(expected)ensure(report.documents.some(doc=>doc?.name===expected),'缺少预期产物《'+expected+'》')
    if(report.protocol!=='native'||run.executionPolicy?.outputVersion!==2)
      for(const document of report.documents)assertEvidenceText(document?.content)
    const fields=Object.fromEntries(Object.entries(report.fields||{}).map(([k,v])=>[k,text(v,2000,'交接内容')]))
    const artifacts=report.documents.map(doc=>save(run,doc))
    const stageSections=definition.packProfile?.details?.[state.phase]?.checklist
    const stageCheck=stageSections?.length?checkDocument(report.documents.find(d=>d.name===expected)?.content||report.documents[0].content,'sections',stageSections):null
    let verificationIssue=text(report.verificationIssue,1000)||(stageCheck?.status==='rejected'?stageCheck.reason:'')
    // Native files remain independent of the model's response and cannot replace it.
    if(definition.kind==='pack'&&Array.isArray(report.topicDocuments)){
      for(const file of report.topicDocuments){
        ensure(file.digest===sha(file.content),'题目文件摘要不匹配')
        if(file.byteDigest)attachment(run,file)
        artifacts.push({...save(run,file),origin:'topic',relativePath:file.name,...pick(file,['byteDigest','byteSize'])})
      }
    }
    const manifestSelections={}
    if(outcome==='pass')for(const slot of definition.artifactOutputs||[]){
      if(slot.kind!=='manifest'||slot.phase!==state.phase)continue
      const selected=parseArtifactManifest(definition,slot,artifacts,hash=>read(run,hash))
      if(typeof selected==='string')verificationIssue||=selected
      else manifestSelections[slot.key]=selected
    }
    let observedTopicFiles
    if(definition.artifactOutputs?.some(slot=>slot.kind!=='report')){
      const observed=report.observedTopicFiles
      const fixedPaths=definition.artifactOutputs.filter(slot=>slot.kind!=='report').map(slot=>slot.relativePath)
      const currentSelections=Object.values(manifestSelections).flat()
      const paths=new Set([...fixedPaths,...priorManifestPaths(definition,state),...currentSelections])
      observedTopicFiles=Object.fromEntries([...paths].map(path=>{
        // A newly validated dynamic file was read and snapshotted by the same
        // collector in this phase; its previously unknown path needed no probe.
        const value=observed&&Object.hasOwn(observed,path)?observed[path]:
          currentSelections.includes(path)?artifacts.find(f=>f.origin==='topic'&&f.relativePath===path)?.digest:null
        ensure(value==null||typeof value==='string'&&/^[a-f0-9]{64}$/.test(value),'交接文件观察摘要无效')
        return [path,value??null]
      }))
    }
    const primary=expected?report.documents.find(d=>d.name===expected):report.documents[0]
    const program=definition.documentRule?checkDocument(primary.content,definition.documentRule,definition.sections):definition.minCases?checkCases(primary.content,definition.minCases):undefined
    const loopCheck=definition.loop?.judge==='program'?checkCases(primary.content,definition.loop.minimum):undefined
    return {binding,outcome,summary,fields,artifacts,...(Object.keys(manifestSelections).length&&{manifestSelections}),...(observedTopicFiles&&{observedTopicFiles}),...(loopCheck&&{loopCheck}),...(report.omitted?.length&&{omitted:report.omitted}),...(program&&{program}),completed:true,...verificationIssue&&{verificationIssue},...pick(result,['branch','commit','git'])}
  }
  function retainMinutes(run,minutes){
    const {digest,size}=minutes
    let content
    try{content=read(run,digest)}
    catch{content=files.read(digest,size);atomic(file(run,digest),content)}
    ensure(Buffer.byteLength(content)===size,'审批纪要长度与记录不符',409)
  }

  function verifyArtifact(run,ref){
    if(ref.byteDigest)attachment(run,ref)
    const body=read(run,ref.digest)
    ensure(Buffer.byteLength(body)===ref.size,'正文长度与记录不符')
  }

  // Verify only selected predecessors and the current submission. Sibling
  // branches at the same barrier remain independent while work is in flight.
  function issue(run,target){
    for(const step of run.template.steps){
      const current=step.nodes.some(n=>n.id===target)
      for(const node of step.nodes){
        const s=run.nodes[node.id]
        if(current?node.id!==target:s.status!=='done')continue
        let name=node.name
        try{
          for(const item of [...(s.phaseSources||[]).map(a=>s.history.find(h=>h.attempt===a)),s]){
            ensure(item,'阶段记录缺失')
            for(const ref of item.receipt?.artifacts||[]){
              name=ref.name
              verifyArtifact(run,ref)
            }
            for(const action of [item.approval,item.peer]){
              if(!action?.minutes)continue
              const ref=action.minutes
              name=ref.name
              try{read(run,ref.digest)}catch{files.read(ref.digest,ref.size)}
            }
          }
        }catch(e){
          return {nodeId:node.id,message:'「'+node.name+'」的交付依据《'+name+'》无法核实。'+e.message+'，请恢复原文件或回退重跑'}
        }
      }
      if(current)break
    }
    return null
  }
  function assertEvidence(run,target){
    const problem=issue(run,target)
    if(!problem)return
    const error=new WorkflowError(problem.message,409,'evidence_invalid')
    error.nodeId=problem.nodeId
    throw error
  }
  function invalidEvidence(run){
    return Object.values(run.nodes).filter(s=>{
      if(s.status!=='unverified'&&!s.pendingReuse)return false
      try{
        for(const inScope of [...(s.phaseSources||[]).map(a=>s.history.find(h=>h.attempt===a)),s])
          for(const file of inScope.receipt.artifacts)verifyArtifact(run,file)
        return false
      }catch{return true}
    }).map(s=>s.id)
  }
  function archive(run){
    assertEvidence(run)
    const evidence=validEvidence(run),folder=dir(run)
    const archived=new Set()
    const nodes=allNodes(run.template).map(node=>{
      const s=run.nodes[node.id]
      const phases=evidence.filter(e=>e.id===node.id)
      const artifacts=phases.flatMap(p=>p.artifacts)
      const actions=decisions(s), history=approvalHistory(run,s)
      for(const action of [...actions.flatMap(decision=>[decision.approval,decision.peer]),...history.map(row=>row.decision)]){
        const ref=action?.minutes
        if(!ref)continue
        if(archived.has(ref.digest))ensure(Buffer.byteLength(read(run,ref.digest))===ref.size,'审批纪要长度与记录不符',409)
        else {
          retainMinutes(run,ref)
          archived.add(ref.digest)
        }
      }
      const registered=registeredArtifacts(s),operatorRecords=operatorArchiveInventory(node,s)
      return {id:node.id,name:node.name,...pick(s,['status','attempt','phase','round','reuse','approval','peer','handoffSnapshot']),
        ...(s.execution&&{execution:publicExecution(s.execution)}),
        summary:s.receipt?.summary,git:s.receipt?.git,...(s.status==='done'&&s.publishedArtifacts&&{publishedArtifacts:s.publishedArtifacts}),
        ...(registered.length&&{registeredArtifacts:registered}),
        ...(operatorRecords.length&&{operatorArchiveInventory:operatorRecords}),artifacts,phases,decisions:actions,...(history.length&&{approvalHistory:history}),attempts:attempts(s)}
    })
    saveJson(join(folder,'snapshot.json'),{template:run.template,inputs:run.inputs,origin:run.origin,events:run.events})
    atomic(join(folder,'overview.md'),reportOf(run,{archive:true}))
    // Publish the manifest last. A reader can rely on all preceding files
    // existing even after a process interruption or a disk-full error.
    saveJson(join(folder,'manifest.json'),{id:run.id,requestId:run.inputs.requestId,parentRunId:run.inputs.parentRunId,version:run.revision,nodes})
  }
  function locate(run,digest,selection){
    if(digest===undefined){
      ensure(run.delivery?.status==='published','流程尚未归档，暂时没有报告文件',409)
      return join(dir(run),'overview.md')
    }
    const history=Object.values(run.nodes).flatMap(state=>approvalHistory(run,state))
    const minutes=history.find(row=>row.decision.minutes?.digest===digest&&
      (selection===undefined||row.selection===selection))
    if(selection?.startsWith('approval:')){
      ensure(minutes,'未找到选中的审批纪要',404)
      retainMinutes(run,minutes.decision.minutes)
      return file(run,digest)
    }
    if(minutes)retainMinutes(run,minutes.decision.minutes)
    const belongs=!!minutes||Object.values(run.nodes).some(s=>[...s.history,s].some(row=>
      row.receipt?.artifacts?.some(a=>a.digest===digest)||row.approval?.minutes?.digest===digest))
    ensure(typeof digest==='string'&&belongs,'未找到本次流程的产物',404)
    const content=read(run,digest)
    // Keep the content-addressed source immutable. Never overwrite a reader's edited copy.
    const nodes=allNodes(run.template)
    for(const [index,node] of nodes.entries()){
      const state=run.nodes[node.id]
      for(const row of [state,...state.history]){
        const docs=row.receipt?.artifacts||[]
        const pos=docs.findIndex((doc,i)=>doc.digest===digest&&
          (selection===undefined||selection===[node.id,row.attempt||0,row.phase||'',digest,i].join(':')))
        if(pos<0)continue
        const clean=value=>value.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,48).replace(/[. ]+$/,'')
        const folder=join(dir(run),'产物')
        mkdirSync(folder,{recursive:true})
        ensure(lstatSync(folder).isDirectory(),'产物目录不可用')
        const title=clean(docs[pos].relativePath||readableName(node,docs[pos].name))
        const target=join(folder,String(index+1).padStart(2,'0')+' '+clean(node.name)+' · 第'+row.attempt+'次 · '+(pos+1)+' '+title)
        const original=docs[pos].byteDigest?attachment(run,docs[pos]):content
        if(!existsSync(target))writeFileSync(target,original,{flag:'wx',mode:0o600})
        ensure(lstatSync(target).isFile()&&sha(readFileSync(target))===(docs[pos].byteDigest||digest),'阅读副本内容发生变化，请先重命名该副本，再重新打开')
        return target
      }
    }
    ensure(selection===undefined,'未找到选中的产物',404)
    return file(run,digest)
  }
  return {read,receive,archive,invalidEvidence,issue,assertEvidence,retainMinutes,locate,retainAttachment}
}
