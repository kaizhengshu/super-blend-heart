import {validatedHandoffSnapshot} from './domain/handoff-snapshot.mjs'
import {dispatchBudget} from './domain/dispatch-limit.mjs'
import * as domain from './domain/index.mjs'
import {allNodes,pick} from './definition.mjs'
import {digest,ensure,WorkflowError} from './data.mjs'
import {publishDelivery,publishNotices,record} from './effects.mjs'
import {syncSchedules} from './scheduling.mjs'

export function apply(run,command,ctx){
  try{return domain.transition(run,command,ctx)}
  catch(e){throw new WorkflowError(e.message)}
}

function executionFields(value){
  return pick(value,['jobId','runId','sessionId','sessionIdentity','topicId','branch','commit','git','agentId','adapter','stage'])
}
const failure=(binding,summary)=>({binding,outcome:'fail',summary})

// No remote model call may keep this transaction open. The adapter accepts
// an intent and returns the exact job/run pair. Later ticks collect its receipt.
export function createRuntime({adapter,files,repo,delivery,clock}){
  function payload(run,node){
    const state=run.nodes[node.id]
    const dependencies=state.boundInputs?structuredClone(state.boundInputs):domain.nodeDependencies(run,node.id)
    if(state.handoffSnapshot||state.binding?.handoffInputsDigest!==undefined){
      const authorized=validatedHandoffSnapshot(node,state)
      const upstream=dependencies.filter(dep=>dep.role==='upstream')
      const count=rows=>rows.reduce((sum,row)=>sum+(row.artifacts||row.files||[]).length,0)
      ensure(authorized?.inputs.every(item=>item.files.length)&&
        count(authorized.inputs)===count(upstream)&&upstream.every(dep=>dep.artifacts?.length&&
          Object.keys(dep).every(key=>['role','nodeId','name','attempt','phase','fields','artifacts'].includes(key))&&
          !Object.keys(dep.fields||{}).length),
        '本次上游交接快照与已绑定文件不一致，请核实后重跑',409)
    }
    const refs=[...run.inputs.materials,...(node.materials||[])]
    for(const dep of dependencies)for(const f of dep.artifacts||[])delivery.read(run,f.digest)
    const minutes=new Map(dependencies.flatMap(d=>{
      const ref=d.approval?.minutes
      return ref?[[ref.digest,ref]]:[]
    }))
    // Minutes are input snapshots until publication. Other evidence must
    // always come from this run's output, even on an identical content hash.
    const read=hash=>minutes.has(hash)?files.read(hash,minutes.get(hash).size):delivery.read(run,hash)
    return {
      run,node,state,binding:state.binding,execution:state.execution,dependencies,
      materials:refs.map(ref=>({...ref,content:files.read(ref.digest,ref.size)})),read
    }
  }
  function save(run){repo.save(run);return run}
  function receive(run,node,receipt,ctx){
    return save(apply(run,{type:'receipt',nodeId:node.id,receipt},ctx))
  }
  function uncertain(run,node,ctx,reason){
    const s=run.nodes[node.id]
    if(s.execution.stage==='unknown'&&s.reason===reason)return run
    s.execution.stage='unknown'
    s.reason=reason
    record(run,ctx,node.id,'unknown',reason)
    return save(run)
  }
  function bind(run,node,ctx,started){
    const s=run.nodes[node.id]
    ensure(started?.runId&&started.jobId,'执行器未确认唯一跑次')
    s.execution={...s.execution,...executionFields(started),stage:'running'}
    s.reason='执行中'
    record(run,ctx,node.id,'accepted','已绑定跑次 '+started.runId)
    return save(run)
  }
  async function dispatch(run,node,ctx){
    const s=run.nodes[node.id],binding=s.binding,exec=s.execution
    if(exec?.runId)return run
    if(exec?.key===binding.key&&['intent','unknown'].includes(exec.stage)){
      let found
      try{found=await adapter.lookup?.({run,node,state:s,binding,execution:exec})}catch{}
      if(found?.runId&&found.jobId)return bind(run,node,ctx,found)
      if(found?.topicId){
        exec.topicId=found.topicId
        return uncertain(run,node,ctx,'已开题，尚未找到对应跑次。核实执行现场后可沿用原题重试')
      }
      return uncertain(run,node,ctx,'无法确认派工结果，请核对外部跑次与现场')
    }
    let data
    try{data=payload(run,node)}
    catch(e){return receive(run,node,failure(binding,e.message),ctx)}
    // Earlier branches can finish admission after a window closes. Resolve
    // the environment, writer leases and clock at this branch's last check.
    ctx.checks=adapter.checks?.(run)||{}
    ctx.busySystems=repo.busy(run.id)
    ctx.scheduleHolds=run.schedules?.filter(r=>r.status!=='synced').map(r=>r.nodeId)
    ctx.now=clock()
    const check=domain.preflight(run,node.id,ctx)
    if(!check.ready)return check.run.revision===run.revision?run:save(check.run)
    const budget=dispatchBudget(run,node.id)
    if(!budget.allowed)return receive(run,node,failure(binding,'已达到流程追加派工上限（'+budget.limit+' 次），请审查执行记录'),ctx)
    const workspaceLease=domain.workspaceLeaseOf(run,node,ctx)
    if(ctx.physicalWriteLeases&&node.writes&&!workspaceLease)
      return receive(run,node,failure(binding,'未锁定真实工作树，禁止写入'),ctx)
    s.execution={...executionFields(exec||{}),key:binding.key,stage:'intent',...(workspaceLease&&{workspaceLease})}
    save(run)
    let started
    try{
      repo.assertOwner?.()
      started=await adapter.start(data)
      ctx.now=clock()
    }catch(e){
      if(e instanceof WorkflowError||e.refused){
        s.execution.stage='failed'
        return receive(run,node,failure(binding,e.message),ctx)
      }
      return uncertain(run,node,ctx,'未收到派工确认，正在核对原跑次')
    }
    if(started?.defer){
      s.execution={...s.execution,...executionFields(started),stage:'queued'}
      // A positive defer did not accept any writer. Fresh preflight will
      // acquire a new physical pin; unknown responses above retain theirs.
      delete s.execution.workspaceLease
      if(s.reason!==started.defer)record(run,ctx,node.id,'queued',started.defer)
      s.reason=started.defer
      return save(run)
    }
    if(!started?.runId||!started.jobId)return uncertain(run,node,ctx,'未找到唯一跑次，请核对执行现场')
    return bind(run,node,ctx,started)
  }
  async function collect(run,node,ctx){
    const state=run.nodes[node.id],execution=state.execution
    if(!execution?.runId||execution.key!==state.binding?.key)return run
    let result
    try{result=await adapter.inspect({run,node,state,binding:state.binding,execution,retainAttachment:(name,bytes)=>delivery.retainAttachment(run,name,bytes)})}
    catch(e){result={status:'unknown',message:e.message}}
    if(result?.status==='unknown'){
      execution.manualCheck=!!result.manualCheck
      if(result.missing){
        execution.unconfirmedRunId=execution.runId
        delete execution.runId
      }
      return uncertain(run,node,ctx,result.message||'等待核对跑次')
    }
    if(result?.status==='running'&&execution.stage==='unknown'){
      execution.stage='running'
      delete execution.manualCheck
      state.reason='执行中'
      record(run,ctx,node.id,'reconnected','已重新核对原跑次')
      save(run)
    }
    if(result?.sessionId&&execution.sessionId!==result.sessionId){
      if(execution.sessionId&&state.phase)result={status:'failed',error:'原会话已不可续接，请核对现场后迁移'}
      else {
        execution.sessionId=result.sessionId
        if(execution.sessionIdentity?.id!==execution.sessionId)delete execution.sessionIdentity
        execution.agentId=result.agentId
        record(run,ctx,node.id,'session','会话已关联')
        save(run)
      }
    }
    if(result?.sessionIdentity?.id&&result.sessionIdentity.id===execution.sessionId&&
       JSON.stringify(execution.sessionIdentity)!==JSON.stringify(result.sessionIdentity)){
      execution.sessionIdentity=result.sessionIdentity
      save(run)
    }
    if(!['complete','failed'].includes(result?.status))return run
    let receipt
    try{
      ensure(result.status!=='failed',result.error||'节点执行失败')
      receipt=delivery.receive(run,state,result)
    }catch(e){receipt=failure(state.binding,e.message)}
    execution.stage=receipt.outcome==='fail'?'failed':'finished'
    return receive(run,node,receipt,ctx)
  }
  async function decide(run,node,ctx){
    const s=run.nodes[node.id],decision=s.decision
    let answer
    const fallback={outcome:'unknown',note:'未取得可核对的独立结论'}
    try{
      delivery.assertEvidence(run,node.id)
      const first=!decision.requestedAt
      if(first){decision.requestedAt=ctx.now;save(run)}
      repo.assertOwner?.()
      const response=await adapter.decide?.({...payload(run,node),decision,first})
      if(response?.pending&&Date.parse(ctx.now)-Date.parse(decision.requestedAt)<30*60*1000)return run
      if(response?.key===decision.key&&response.by&&response.by!==s.execution?.sessionId)answer=response
    }catch{}
    const command={type:'decision',nodeId:s.id,key:decision.key,
      ...pick(answer||fallback,['by','outcome','note','selected','reasons','checked'])}
    try{return save(apply(run,command,ctx))}
    catch(e){
      if(!(e instanceof WorkflowError))throw e
      return save(apply(run,{...command,...fallback,selected:undefined},ctx))
    }
  }
  async function advance(run,ctx,resolution){
    if(run.status==='done'&&run.delivery?.status==='published'&&!run.notificationError&&!run.schedules?.length)return run
    const original=digest(run)
    const nodes=allNodes(run.template)
    if(!run.paused&&run.status!=='stopped'&&ctx.checks.model===false&&nodes.some(n=>['prompt','pack'].includes(n.kind)&&['pending','blocked'].includes(run.nodes[n.id].status)))adapter.prepare?.()
    if(run.delivery?.status==='incomplete'&&Object.values(run.nodes).some(s=>!['done','skipped'].includes(s.status))){
      delete run.delivery
    }
    repo.assertOwner?.()
    syncSchedules(run,adapter,ctx,resolution)
    ctx.scheduleHolds=run.schedules?.filter(r=>r.status!=='synced').map(r=>r.nodeId)
    for(const node of nodes)if(run.nodes[node.id].status==='running')run=await collect(run,node,ctx)
    if(!run.delivery?.status&&run.status!=='stopped'){
      repo.assertOwner?.()
      const next=apply(run,{type:'tick'},ctx)
      if(next.revision!==run.revision)save(next)
      run=next
      repo.assertOwner?.()
      syncSchedules(run,adapter,ctx)
    }
    for(const node of nodes){
      const state=run.nodes[node.id]
      if(state.decision&&!run.paused&&run.status!=='stopped')run=await decide(run,node,ctx)
      if(state.status==='running'&&!run.schedules?.some(r=>r.nodeId===node.id&&r.status!=='synced')){
        run=await dispatch(run,node,ctx)
      }
    }
    repo.assertOwner?.()
    syncSchedules(run,adapter,ctx)
    repo.assertOwner?.()
    publishDelivery(run,ctx,delivery)
    repo.assertOwner?.()
    publishNotices(run,adapter)
    if(digest(run)!==original)save(run)
    return run
  }
  return {advance}
}
