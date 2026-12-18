import { allNodes, pick } from './definition.mjs'

// Keep full file identifiers in the manifest. The report is intended for the
// person signing off, who needs conclusions, exceptions and the evidence path.
const display=value=>String(value??'').replace(/[|<>\[\]\r\n]/g,x=>({'|':'｜','<':'＜','>':'＞','[':'［',']':'］'}[x]||' ')).trim()
const status={pending:'待启动',waiting:'等待时间',review:'待处理',failed:'失败',blocked:'阻塞',running:'执行中',done:'完成',stopped:'终止',skipped:'无需执行',unverified:'待核实',paused:'暂停'}
const stages={design:'详细设计',implement:'实现',test:'单元测试'}
const time=iso=>Number.isFinite(Date.parse(iso))?new Date(Date.parse(iso)+8*3600000).toISOString().slice(0,19).replace('T',' '):'—'
const actor=action=>action.via==='ai'||action.by&&action.by!=='human'?'AI':'本人记录'
const info=attempt=>[stages[attempt.phase],attempt.round&&'第 '+attempt.round+' 轮','第 '+attempt.attempt+' 次'].filter(Boolean).join(' · ')
const verdict=s=>s.status==='done'&&s.reuse?(s.reuse.by==='human'?'人工确认沿用':'核实后沿用'):status[s.status]||'待核实'

// Filesystem lease proof is controller-only state, not execution evidence.
export function publicExecution(execution){
  if(!execution)return execution
  const {workspaceLease,...visible}=execution
  return visible
}
export function publicAttempt(state){
  return {...state,...(state.execution&&{execution:publicExecution(state.execution)}),
    ...(Array.isArray(state.history)&&{history:state.history.map(publicAttempt)})}
}

export function decisions(state){
  return [...state.history,state].filter(h=>h.approval||h.peer).map(h=>
    pick(h,['phase','round','attempt','approval','peer','review','reuse']))
}

// The current slot in an attempt can be re-signed without creating a new
// dispatch. Older approvals are recoverable from the exact attempt's events.
export function approvalHistory(run,state){
  const byAttempt=new Map([...state.history,state].filter(row=>row.approval?.kind==='approval').map(row=>[row.attempt,row]))
  if(!byAttempt.size)return []
  const past=new Map()
  function entry(row,decision,currentForAttempt){
    const {attempt,phase}=row, digest=decision.minutes?.digest
    return {nodeId:state.id,attempt,...(phase&&{phase}),currentForAttempt,decision,
      ...(digest&&{selection:['approval',state.id,attempt,decision.revision,digest].join(':')})}
  }
  for(const e of run.events||[]){
    const action=e.decision, row=byAttempt.get(e.attempt), current=row?.approval
    if(e.nodeId!==state.id||e.type!=='approval'||current?.kind!=='approval'||
       action?.kind!=='approval'||action.outcome!=='approve'||action.attempt!==row.attempt||
       action.at!==e.at||!Number.isSafeInteger(action.revision)||!Number.isSafeInteger(current.revision)||
       action.revision>=current.revision)continue
    const prior=past.get(row.attempt)||new Map()
    prior.set(action.revision,entry(row,action,false))
    past.set(row.attempt,prior)
  }
  return [...past].sort(([a],[b])=>a-b).flatMap(([attempt,prior])=>[
    ...[...prior].sort(([a],[b])=>a-b).map(([,row])=>row),
    entry(byAttempt.get(attempt),byAttempt.get(attempt).approval,true)
  ])
}

export function attempts(state){
  return [...state.history,state].filter(h=>h.attempt&&(h.binding||h.receipt||h.approval||h.execution?.runId)).map(h=>({
    ...pick(h,['phase','round','attempt','status','note','reason','reuse','loopDecision','reviewIssue','handoffSnapshot']),
    ...pick(h.execution||{},['jobId','runId','sessionId','topicId','adapter','stage']),
    ...pick(h.receipt||{},['summary','outcome','branch','commit','git','fields','artifacts','program','loopCheck','omitted']),
    bindingKey:h.binding?.key,inputDigest:h.binding?.inputDigest,
    current:state.status==='done'&&(h===state||state.phaseSources?.includes(h.attempt))
  }))
}

export function reportOf(run,{archive=false}={}){
  const nodes=allNodes(run.template), states=nodes.map(n=>run.nodes[n.id])
  const names=new Map(nodes.map(n=>[n.id,n.name]))
  const label=id=>display(names.get(id)||id)
  const outcome=run.evidenceIssue?'待核实':status[run.status]
  const brief=run.inputs.requestId&&run.inputs.requestId!==run.id?display(run.inputs.requestId)+' · ':''
  const files=ref=>archive?'['+display(ref.name)+'](./artifacts/'+ref.digest+'.md)':display(ref.name)
  const valid=states.filter(s=>s.status==='done').length
  const done=states.filter(s=>s.status!=='skipped').length
  const active=states.filter(s=>!['skipped','pending','done'].includes(s.status))
  const lines=['# '+brief+display(run.template.name)+' · '+outcome,'',
    '已完成 '+valid+' / '+done+' 个适用节点　·　'+time(run.createdAt)+' 至 '+time(run.updatedAt)+'（北京时间）','',
    display(run.inputs.requirement),'']
  const section=heading=>lines.push('## '+heading,'')
  lines.push('实例　'+display(run.id),'')
  if(run.inputs.parentRunId)lines.push('原实例　'+display(run.inputs.parentRunId),'')
  if(run.evidenceIssue)lines.push('> '+display(run.evidenceIssue.message),'')
  if(run.delivery?.status==='pending')lines.push('> 归档待重试。'+display(run.delivery.error),'')
  if(active.length){
    section(run.status==='stopped'?'终止时的现场':'当前进度')
    for(const s of active) lines.push('- '+label(s.id)+' · '+verdict(s)+'　'+display(s.reason))
    lines.push('')
  }
  section('交付结果')
  lines.push('| 节点 | 结论 | 依据 |','| --- | --- | --- |')
  const work=[],signoffs=[],summaries=[],handoffs=[]
  for(const node of nodes){
    const s=run.nodes[node.id],r=s.receipt
    const history=(s.phaseSources||[]).map(a=>s.history.find(h=>h.attempt===a)).filter(Boolean)
    const refs=[...history,s].flatMap(h=>(h.receipt?.artifacts||[]).map(f=>[stages[h.phase],files(f)].filter(Boolean).join(' ')))
    if(s.approval?.minutes)refs.push(files(s.approval.minutes))
    const value=refs.join('、')||display(s.approval?.note||s.reason)||'—'
    lines.push('| '+[label(node.id),verdict(s)+(s.round?' · 第 '+s.round+' 轮':''),value].join(' | ')+' |')
    for(const g of r?.git||s.execution?.git||[]){
      const label=display(g.systemId)
      const row=g.unavailable?[label,'未能读取','—','需核实']:[label,display(g.branch),display(g.commit?.slice(0,12)||'无提交'),g.dirty?'有未提交改动':'已记录版本']
      work.push('| '+row.join(' | ')+' |')
    }
    for(const record of decisions(s)){
      for(const [key,kind] of [['peer','复核'],['approval','确认']]){
        const a=record[key]
        if(!a)continue
        const item=[label(node.id),stages[record.phase],actor(a)+kind,a.outcome==='approve'?'通过':'退回',time(a.at)].filter(Boolean)
        signoffs.push('- '+item.join(' · ')+(a.note?'。'+display(a.note):'')+(a.minutes?'　'+files(a.minutes):''))
      }
    }
    for(const prior of approvalHistory(run,s).filter(row=>!row.currentForAttempt)){
      const a=prior.decision
      signoffs.push('- '+label(node.id)+' · 历史确认（本次已复签） · 第 '+prior.attempt+' 次 · '+time(a.at)+
        (a.note?'。'+display(a.note):'')+(a.minutes?'　'+files(a.minutes):''))
    }
    if(s.reuse)signoffs.push('- '+label(node.id)+' · '+verdict(s)+'。'+display(s.reuse.note))
    if(r?.summary)summaries.push('### '+label(s.id)+' · '+info(s),'',display(r.summary),'')
    if(s.status==='done')for(const file of s.publishedArtifacts||[])
      handoffs.push('- '+label(s.id)+' 发布 `'+display(file.artifactKey)+'` · '+files(file)+' · 原件第 '+file.sourceAttempt+' 次')
    for(const dep of s.boundInputs||[])if(dep.role==='upstream')
      for(const file of dep.artifacts||[])if(file.artifactKey)
        handoffs.push('- '+label(s.id)+' 绑定 '+label(dep.nodeId)+' 的 `'+display(file.artifactKey)+'` · '+files(file)+' · 原件第 '+file.sourceAttempt+' 次')
  }
  lines.push('')
  if(handoffs.length){section('节点间正式交接');lines.push(...handoffs,'')}
  if(signoffs.length){section('审批与沿用');lines.push(...signoffs,'')}
  if(work.length){
    section('代码交接')
    lines.push('| 系统 | 分支 | 基线提交 | 节点交回时 |','| --- | --- | --- | --- |',...work,'')
    if(work.some(s=>s.includes('未提交')))lines.push('有未提交改动的系统仅记录当时的 Git 基线。分发前请复核工作区差异并单独提交。','')
  }
  if(summaries.length){section('节点结论');lines.push(...summaries)}
  section('需求与版本')
  lines.push('实例 '+run.id+'　·　'+(run.origin?'个人副本':run.template.source==='team'?'公司模板':'个人模板')+' v'+display(run.template.version),'',
    '执行要求　'+display(run.inputs.instructions||'沿用节点配置'),'')
  for(const ref of run.inputs.materials||[])lines.push('- '+display(ref.name)+'（'+ref.size+' 字节）')
  if(run.inputs.materials?.length)lines.push('')
  section('过程记录')
  for(const e of run.events){
    lines.push('- '+time(e.at)+' · '+(e.nodeId?label(e.nodeId)+'　':'')+display(e.message))
    for(const item of e.decisions||[])lines.push('  - '+label(item.nodeId)+' · '+(item.action==='redo'?'重做':'核实后沿用')+' · '+(item.by==='human'?'本人':item.by==='template'?'模板':'AI')+'　'+display(item.reason))
  }
  return lines.join('\n')+'\n'
}
