import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createWorkflow } from '../workflow/index.mjs'

function fixture(t, config={}){
  const root=mkdtempSync(join(tmpdir(),'bh-workflow-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const dirs={state:join(root,'state'),personal:join(root,'mine'),output:join(root,'output')}
  const create=()=>createWorkflow({...dirs,...config})
  const app=create()
  return {app,create,...dirs}
}

test('异步提案立即返回、合并重复请求、通知一次，重开仍可查看',async t=>{
  let finish
  const notices=[]
  const pending=new Promise(resolve=>{finish=resolve})
  const {app,create}=fixture(t,{adapter:{propose:()=>pending,notify:row=>notices.push(row)}})
  const body={instruction:'确认签收',baseline:{name:'',steps:[]}}
  const job=await app.request('POST','/proposals',body)
  assert.equal(job.status,'running')
  assert.equal((await app.request('POST','/proposals',body)).id,job.id)
  await assert.rejects(app.request('POST','/proposals/remove',{id:job.id}),/生成中/)
  finish({template:{name:'签收',steps:[{nodes:[{id:'sign',name:'签收',kind:'human'}]}]}})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(notices.length,1)
  const next=create()
  const row=await next.request('GET','/proposals/detail',{},new URLSearchParams({id:job.id}))
  assert.equal(row.proposal.template.name,'签收')
  assert.equal(row.status,'ready')
  assert.equal((await next.request('GET','/runs')).runs.length,0)
  await next.request('POST','/proposals/remove',{id:job.id})
  assert.equal((await next.request('GET','/proposals')).jobs.length,0)
})

test('智能编排 · 取消后忽略迟到结果，所有草稿跨重启长期保留，写入输出目录',async t=>{
  const notices=[]
  const {app,output,create}=fixture(t,{adapter:{notify:n=>notices.push(n),propose:async()=>({template:{name:'核对',steps:[{nodes:[{id:'ok',kind:'human',name:'确认'}]}]}})}})
  const submit=instruction=>app.request('POST','/proposals',{instruction})
  const update=(id,action)=>app.request('POST','/proposals/update',{id,action})
  const cancelled=await submit('取消测试')
  await update(cancelled.id,'cancel')
  const keep=await submit('保留')
  const remove=await submit('过期')
  await new Promise(done=>setImmediate(done))
  assert.equal(notices.length,2)
  await update(keep.id,'read')
  await update(remove.id,'read')
  for(const job of [keep,remove]){
    const detail=await app.request('GET','/proposals/detail',{},new URLSearchParams({id:job.id}))
    assert.equal(detail.viewed,true)
    writeFileSync(join(output,'drafts',job.id+'.json'),JSON.stringify({...detail,completedAt:1,updatedAt:1}))
  }
  const next=create()
  const {jobs}=await next.request('GET','/proposals')
  assert.equal(jobs.find(j=>j.id===cancelled.id).status,'cancelled')
  assert.ok(jobs.some(j=>j.id===keep.id))
  assert.ok(jobs.some(j=>j.id===remove.id))
  assert.ok(existsSync(join(output,'drafts',remove.id+'.json')))
})

test('智能编排 · 超过 16 KB 的资料单独送入模型并归入输出目录',async t=>{
  let packet
  const {app,output}=fixture(t,{adapter:{propose:async data=>{
    packet=data
    return {template:{name:'核对',steps:[{nodes:[{id:'ok',kind:'human',name:'确认'}]}]}}
  }}})
  const materials=[{name:'说明.md',content:'中文需求'.repeat(10000)}]
  const job=await app.request('POST','/proposals',{instruction:'核对',materials})
  await new Promise(done=>setImmediate(done))
  assert.deepEqual(packet.documents,materials)
  assert.equal(packet.instruction,'核对')
  assert.ok(existsSync(join(output,'drafts',job.id+'.json')))
  await assert.rejects(app.request('POST','/proposals',{instruction:'核对',materials:[...materials,...materials]}),/60000/)
})

async function example(service,id='05-verify-input',extra={}) {
  const request=service.request
  const template=(await request('GET','/catalog')).templates.find(t=>t.id===id)
  assert.ok(template,'需要可选的公司模板 '+id)
  const params={source:'team',templateId:id,digest:template.digest,inputs:{requirement:'核对仓库数量与单位',...extra}}
  const {token}=await request('POST','/preview',params)
  return {...params,token,requestKey:'sample-2026-12-16'}
}

test('02 · 预览无派工，一次确认只启动一个实例，重启后可重读',async t=>{
  const {app,create}=fixture(t)
  const request=app.request
  const args=await example(app)
  assert.deepEqual((await request('GET','/runs')).runs,[])
  await assert.rejects(request('POST','/runs',{...args,inputs:{requirement:'改内容'}}),/核对/)
  const [first,again]=await Promise.all([request('POST','/runs',args),request('POST','/runs',args)])
  assert.equal(first.run.id,again.run.id)
  assert.match(first.run.id,/^wf-/)
  const run=(await create().request('GET','/runs/'+first.run.id)).run
  assert.equal(run.inputs.requirement,args.inputs.requirement)
  assert.equal(run.template.digest,args.digest)
  assert.equal((await request('GET','/runs')).runs.length,1)
  assert.equal((await request('POST','/runs',args)).run.id,first.run.id)
  const b=await example(app,undefined,{requirement:'新建另一个实例'})
  await assert.rejects(request('POST','/runs',b), /请求标识/)
})


test('05 · 纯文件主需求锁定内容，目录和材料引用不得漏读或串用',async t=>{
  const {app,state}=fixture(t)
  const {material}=await app.request('POST','/materials',{name:'需求/盘点.md',role:'requirement',content:'十二件一箱'})
  assert.equal((await app.request('GET','/materials/'+material.digest)).content,'十二件一箱')
  const args=await example(app,undefined,{requirement:'',instructions:'不得变更出入库历史',materials:[material]})
  assert.match((await app.request('POST','/preview',args)).inputs.requirement,/盘点.md/)
  const file=join(state,'materials',material.digest+'.txt')
  assert.ok(existsSync(file))
  writeFileSync(file,'已变更')
  await assert.rejects(app.request('POST','/runs',args),/资料.*变化/)
  assert.deepEqual((await app.request('GET','/runs')).runs,[])
  await assert.rejects(app.request('POST','/materials',{name:'../bad',role:'instruction',content:'x'}),/文件名/)
  await assert.rejects(app.request('POST','/materials',{name:'.env',role:'reference',content:'x'}),/文件/)
})


function controlled(){
  const sent=[],results=new Map()
  const adapter={
    start({binding}) {
      sent.push(binding)
      return {jobId:'job-'+binding.key,runId:'exec-'+sent.length}
    },
    inspect({execution}){
      return results.get(execution.runId)||{status:'running'}
    }
  }
  function finish(index,overrides={}){
    const binding=sent[index-1]
    results.set('exec-'+index,{status:'complete',runId:'exec-'+index,jobId:'job-'+binding.key,report:{
      bindingKey:binding.key,completed:true,outcome:'pass',summary:'已核对数量',
      documents:[{name:binding.nodeId==='inputs'?'需求资料索引.md':'核对报告.md',content:'当前版本库存单位为件。'}],...overrides
    }})
  }
  return {sent,adapter,finish,results}
}

test('03/04 · 同实例并发推进只派一次，恢复读取精确跑次，空闲或错误证据无法放行',async t=>{
  const {adapter,sent,finish,results}=controlled()
  const {app,create}=fixture(t,{adapter})
  const {run}=await app.request('POST','/runs',await example(app))
  const path='/runs/'+run.id
  assert.equal(run.nodes.inputs.execution.runId,'exec-1')
  const restored=create()
  const tick=async()=>(await restored.request('POST',path+'/tick')).run
  await Promise.all([tick(),tick(),tick()])
  assert.equal(sent.length,1)
  assert.equal((await tick()).nodes.inputs.status,'running')
  results.set('exec-1',{status:'idle'})
  assert.equal((await tick()).nodes.inputs.status,'running')
  finish(1,{documents:[]})
  let failed=await tick()
  assert.equal(failed.nodes.inputs.status,'failed')
  await assert.rejects(restored.request('POST',path+'/commands',{type:'receipt',nodeId:'inputs',revision:failed.revision}),/操作/)
  const cmd={type:'retry',note:'以新单位复核',nodeId:'inputs',revision:failed.revision}
  await restored.request('POST',path+'/commands',cmd)
  await assert.rejects(restored.request('POST',path+'/commands',cmd),/变化/)
  assert.equal(sent.length,2)
  finish(2,{bindingKey:sent[0].key})
  failed=await tick()
  assert.equal(failed.nodes.inputs.status,'failed')
  await restored.request('POST',path+'/commands',{...cmd,revision:failed.revision})
  finish(3)
  const done=await tick()
  assert.equal(done.status,'done')
  const meta=done.nodes.inputs.receipt.artifacts[0]
  assert.ok(meta.size>0)
  const artifact=await restored.request('GET',path+'/artifacts/'+meta.digest)
  assert.equal(artifact.content,'当前版本库存单位为件。')
  assert.match((await restored.request('GET',path+'/report')).content,/需求资料索引/)
  assert.equal((await tick()).revision,done.revision)
  assert.equal(sent.length,3)
})


async function own(app,groups,inputs={},key='new'){
  const {template}=await app.request('POST','/templates',{template:{name:'自定义步骤',steps:groups.map(nodes=>({nodes}))}})
  const args={source:'personal',templateId:template.id,digest:template.digest,inputs:{requirement:'确认门店限额',...inputs}}
  const {token}=await app.request('POST','/preview',args)
  return (await app.request('POST','/runs',{...args,token,requestKey:key})).run
}
const sign={id:'sign',kind:'human',name:'会议确认',checklist:['已验收接口']}
const write={id:'write',kind:'prompt',name:'修改接口',prompt:'修改接口并亲测验证',writes:true}
const tick=async(app,run)=>(await app.request('POST','/runs/'+run.id+'/tick')).run
const command=async(app,run,type,nodeId,params={})=>(await app.request('POST','/runs/'+run.id+'/commands',{type,nodeId,revision:run.revision,...params})).run

test('06/15 · 本人决议和纪要同版归档，归档异常可重做且不重复签批',async t=>{
  const {adapter}=controlled()
  const notices=[]
  adapter.notify=item=>notices.push(item)
  const {app,output,create}=fixture(t,{adapter})
  let run=await own(app,[[sign]])
  assert.equal(run.status,'review')
  await tick(app,run)
  assert.equal(notices.length,1)
  assert.equal(notices[0].nodeId,'sign')
  const {material}=await app.request('POST','/materials',{name:'会议纪要.md',content:'允许上线',role:'reference'})
  writeFileSync(output,'此处模拟磁盘目录不可写')
  run=await command(app,run,'approve','sign',{checked:sign.checklist,minutes:material})
  assert.equal(run.status,'blocked')
  assert.equal(run.delivery.status,'pending')
  assert.equal(run.nodes.sign.approval.minutes.digest,material.digest)
  rmSync(output)
  run=await tick(create(),run)
  assert.equal(run.status,'done')
  assert.equal(run.delivery.status,'published')
  assert.ok(existsSync(join(output,run.inputs.requestId,'runs',run.id,'overview.md')))
  assert.equal(run.nodes.sign.attempt,1)
})

test('08 · 不同实例竞争同一系统时暂停新写，终止后在途未收口仍独占',async t=>{
  const {adapter,sent,finish}=controlled()
  const {app}=fixture(t,{adapter})
  const make=key=>own(app,[[write]],{systemIds:['api','front'],assignments:{write:'api'}},key)
  let [left,right]=await Promise.all([make('left'),make('right')])
  assert.equal(sent.length,1)
  if(left.status==='blocked')[left,right]=[right,left]
  assert.equal(right.status,'blocked')
  assert.equal(left.template.steps[0].nodes[0].systemId,'api')
  left=await command(app,left,'stop')
  assert.equal((await tick(app,right)).status,'blocked')
  finish(1)
  assert.equal((await tick(app,left)).status,'stopped')
  assert.equal((await tick(app,right)).status,'running')
  assert.equal(sent.length,2)
})

test('04 · 派工确认丢失后查原跑次，绝不在断线后再发一单',async t=>{
  const {adapter,sent,finish}=controlled()
  const start=adapter.start
  let actual
  adapter.start=data=>{actual=start(data);throw Error('传输中断')}
  adapter.lookup=()=>actual
  const {app,create}=fixture(t,{adapter})
  let run=await own(app,[[write]])
  assert.equal(run.nodes.write.status,'running')
  assert.equal(sent.length,1)
  const next=create()
  run=await tick(next,run)
  finish(1)
  run=await tick(next,run)
  assert.equal(run.status,'done')
  assert.equal(sent.length,1)
})

test('12 · 只有授权的独立结论能代批，缺失时提供人工待办',async t=>{
  const {adapter}=controlled()
  const {app}=fixture(t,{adapter})
  const first=await own(app,[[{...sign,aiApproval:true}]])
  assert.ok(first.controls.nodes.sign.includes('approve'))
  adapter.decide=({decision})=>({outcome:'pass',key:decision.key,by:'审查专员 AI',checked:sign.checklist,note:'核对契约和实测记录一致'})
  const second=await own(app,[[{...sign,aiApproval:true}]],{},'other')
  assert.equal(second.status,'done')
  assert.equal(second.nodes.sign.approval.by,'审查专员 AI')
  const third=await own(app,[[{...sign,aiApproval:true}]],{manualApprovals:['sign']},'manual')
  assert.equal(third.status,'review')
  assert.equal(third.nodes.sign.decision,undefined)
})


test('07/09 · 时间改动双向核对，外部差异先停，恢复与采纳都按同一修订回读',async t=>{
  const {syncBatchWake}=await import('../../tools/bh-console-api/workflows/wakes.mjs')
  const {readFileSync}=await import('node:fs')
  let time='2026-12-15T07:00:00Z'
  const {adapter,sent}=controlled()
  const notices=[]
  const {state,app}=fixture(t,{adapter,clock:()=>time})
  adapter.notify=n=>notices.push(n)
  adapter.syncSchedules=(...args)=>syncBatchWake(state,...args)
  let run=await own(app,[[{...write,window:'20:00-08:00'}]])
  const file=join(state,'control/batch/workflow-wakes',run.id+'.json')
  const read=()=>JSON.parse(readFileSync(file,'utf8'))
  const change=window=>{const data=read();data.jobs[0].window=window;writeFileSync(file,JSON.stringify(data))}
  const adjust=async params=>(await app.request('POST','/runs/'+run.id+'/reschedule',{revision:run.revision,nodeId:'write',...params})).run
  assert.equal(read().jobs[0].runAt,'2026-12-15T12:00:00.000Z')
  run=await adjust({window:'21:00-08:00'})
  assert.equal(read().jobs[0].runAt,'2026-12-15T13:00:00.000Z')
  change('22:00-08:00')
  run=await tick(app,run)
  assert.equal(run.schedules[0].status,'conflict')
  assert.deepEqual(run.controls.advance,[])
  run=await adjust({resolve:'restore',externalWindow:'22:00-08:00'})
  assert.equal(read().jobs[0].window,'21:00-08:00')
  change('22:00-09:00')
  run=await tick(app,run)
  run=await adjust({resolve:'adopt',externalWindow:'22:00-09:00'})
  assert.equal(run.template.steps[0].nodes[0].window,'22:00-09:00')
  time='2026-12-16T02:00:00Z'
  run=await tick(app,run)
  assert.equal(sent.length,0)
  assert.ok(notices.some(n=>n.title==='错过启动窗口'))
  assert.equal(run.nextWakeAt,'2026-12-16T14:00:00.000Z')
  run=await command(app,run,'immediate','write')
  assert.equal(sent.length,1)
  assert.equal(run.template.steps[0].nodes[0].window,'22:00-09:00')
})


test('18/19/20 · 空白起草、AI 提议和受控试跑不派工；旧提案不能覆盖编辑',async t=>{
  const {adapter,sent}=controlled()
  adapter.propose=async({instruction})=>({provider:'测试提案',template:{name:instruction,steps:[{nodes:[sign]},{nodes:[write]}]}})
  const {app}=fixture(t,{adapter})
  const ask=body=>app.request('POST','/templates/propose',body)
  const proposal=await ask({template:null,instruction:'财务签字后修改接口'})
  const {template,changes,checks,trialToken}=proposal
  assert.ok(changes.length>=2)
  assert.ok(checks.every(t=>t.ok))
  assert.equal(sent.length,0)
  assert.equal((await app.request('GET','/runs')).runs.length,0)
  assert.equal((await app.request('POST','/templates/validate',{template})).trialToken,trialToken)
  const saved=await app.request('POST','/templates',proposal)
  assert.equal(saved.template.source,'personal')
  template.steps[0].nodes[0].name='已取消签字'
  await assert.rejects(app.request('POST','/templates',proposal),/变|过期|核对/)
  const real=(await app.request('GET','/catalog')).templates.find(t=>t.id==='01-standard')
  const trial=await app.request('POST','/templates/validate',{template:real})
  assert.ok(trial.checks.every(c=>c.ok))
  assert.equal(sent.length,0)
})


test('14 · 会话增量、历史只读、同一消息请求仅发送一次；超时先核对',async t=>{
  const {adapter,finish}=controlled()
  const inbox=Array.from({length:130},(_,i)=>({id:String(i),role:'user',text:'示例'+i}))
  let sent=0,opens=0
  const exec=adapter.start
  adapter.start=data=>({...exec(data),sessionId:'s-'+data.binding.attempt})
  adapter.session={
    messageId:()=>'m-'+sent,
    history:({execution})=>({messages:inbox,status:'idle',canSend:true,canOpen:true,sessionId:execution.sessionId}),
    send:({id,text})=>{
      sent++
      if(text==='超时')throw Error('timeout')
      inbox.push({id,text,role:'user'})
      return {status:'accepted',id,message:'已受理'}
    },
    open:()=>{opens++;return {status:'opened',message:'已唤起'}}
  }
  const {app,create}=fixture(t,{adapter})
  const run=await own(app,[[write]])
  const path='/runs/'+run.id+'/sessions/write'
  const read=async query=>app.request('GET',path,{},new URLSearchParams(query))
  const result=await read()
  assert.equal(result.messages.length,100)
  assert.equal((await read({before:'30'})).messages.length,30)
  assert.equal((await read({after:'128'})).messages.length,2)
  const body={requestKey:'id1',text:'确认',revision:run.revision}
  const send=()=>app.request('POST',path+'/send',body)
  await Promise.all([send(),send()])
  assert.equal(sent,1)
  assert.equal((await create().request('POST',path+'/send',body)).status,'delivered')
  await assert.rejects(app.request('POST',path+'/send',{...body,text:'修改'}),/标识/)
  const timed={...body,requestKey:'unknown',text:'超时'}
  assert.equal((await app.request('POST',path+'/send',timed)).status,'unknown')
  assert.equal((await create().request('POST',path+'/send',timed)).status,'unknown')
  assert.equal(sent,2)
  await app.request('POST',path+'/open',{revision:run.revision})
  assert.equal(opens,1)
  finish(1,{outcome:'fail'})
  const failed=await tick(app,run)
  const next=await command(app,failed,'retry','write')
  assert.equal((await read({attempt:'1'})).canSend,false)
  assert.equal((await read({attempt:'1'})).canOpen,false)
  assert.equal((await read()).canSend,true)
  await assert.rejects(app.request('POST',path+'/send',{...body,revision:next.revision},new URLSearchParams({attempt:'1'})),/历史/)
  await assert.rejects(app.request('POST',path+'/send',{...body,requestKey:'stale'}),/变化/)
})


test('04/14 · 残留跑次需人工核实后再试，服务暂时失联不开放确认已停',async t=>{
  const {adapter,sent,results}=controlled()
  const {app}=fixture(t,{adapter})
  let run=await own(app,[[write]])
  results.set('exec-1',{status:'unknown',message:'网络中断'})
  run=await tick(app,run)
  assert.ok(!run.controls.nodes.write.includes('reconcile'))
  results.set('exec-1',{status:'unknown',message:'执行器退出，旧会话无完成回执',manualCheck:true})
  run=await tick(app,run)
  assert.ok(run.controls.nodes.write.includes('reconcile'))
  assert.ok(!run.controls.nodes.write.includes('retry'))
  run=await command(app,run,'reconcile','write',{note:'确认已退出，检查未产生代码变更'})
  assert.equal(run.status,'failed')
  run=await command(app,run,'retry','write',{newSession:true,note:'仅完成未交付部分'})
  assert.equal(run.nodes.write.history.at(-1).execution.runId,'exec-1')
  assert.equal(sent.length,2)
})

test('14 · Matt 等候下一阶段时沿用上一阶段的真实跑次，不能串到其他题或会话',async t=>{
  const {createSessions}=await import('../workflow/sessions.mjs')
  const {state}=fixture(t)
  const api=createSessions(state,{
    history:({execution})=>({messages:[],runId:execution.runId}),
    open:({execution})=>({key:execution.key})
  })
  const exec={sessionId:'s',topicId:'m'}
  const node={execution:exec,attempt:2,history:[{attempt:1,execution:{...exec,runId:'r1',key:'k1'}},
    {attempt:2,execution:{...exec,runId:'r2',key:'k2'}}]}
  const run={nodes:{m:node},revision:5}
  const invoke=(op,search='')=>api.invoke(run,'m',op,{revision:5},new URLSearchParams(search))
  assert.equal((await invoke()).runId,'r2')
  assert.equal((await invoke('open')).key,'k2')
  assert.equal((await invoke(null,'attempt=1')).runId,'r1')
  await assert.rejects(invoke('open','attempt='),/尝试/)
  await assert.rejects(invoke('open','attempt=1&attempt=2'),/尝试/)
  node.execution={...exec,topicId:'other'}
  await assert.rejects(invoke('open'),/会话/)
})


test('多来源接入 · 只有人工卡点也可执行，异步目录与默认输入重放一致',async t=>{
  const {app}=fixture(t,{adapter:{catalog:async()=>({systems:[{id:'lab'}],capabilities:{custom:true}})}})
  const list=await app.request('GET','/catalog')
  assert.equal(list.capabilities.custom,true)
  assert.equal(list.systems[0].id,'lab')
  const run=await own(app,[[sign]])
  assert.equal(run.nodes.sign.status,'review')
  const done=await command(app,run,'approve','sign',{checked:sign.checklist})
  assert.equal(done.status,'done')
  const args=await example(app)
  const {inputs}=await app.request('POST','/preview',args)
  const first=await app.request('POST','/runs',args)
  assert.equal(first.run.nodes.inputs.status,'blocked')
  assert.match(first.run.nodes.inputs.reason,/执行器/)
  assert.equal((await app.request('POST','/runs',{...args,inputs})).run.id,first.run.id)
  await assert.rejects(app.request('POST','/runs',{...args,inputs:{...inputs,instructions:'已改变'}}),/标识/)
})

test('紧邻交接会带上签批纪要，审批时尚未发布最终清单',async t=>{
  const {adapter}=controlled()
  const submit=adapter.start
  let original
  adapter.start=data=>{
    original=data.read(data.dependencies[0].approval.minutes.digest)
    return submit(data)
  }
  const {app}=fixture(t,{adapter})
  const {material}=await app.request('POST','/materials',{role:'reference',name:'会议纪要.md',content:'单位使用件'})
  let run=await own(app,[[sign],[write]])
  run=await command(app,run,'approve','sign',{minutes:material,checked:sign.checklist})
  assert.equal(original,'单位使用件')
  assert.equal(run.nodes.write.status,'running')
})


test('15 · 报告区分 Git 基线和未提交工作，已归档正文损坏只影响可用性，不篡改结论',async t=>{
  const {adapter,finish,results,sent}=controlled()
  const {app,output,create}=fixture(t,{adapter})
  let run=await own(app,[[write],[sign]],{requestId:'order-7'})
  finish(1)
  results.get('exec-1').git=[{systemId:'orders',branch:'codex/multi',commit:'b'.repeat(40),dirty:true,changes:[' M service.mjs']}]
  run=await tick(app,run)
  run=await command(app,run,'approve','sign',{checked:sign.checklist,note:'系统联调通过'})
  const path='/runs/'+run.id
  const dir=join(output,run.inputs.requestId,'runs',run.id)
  const artifact=run.nodes.write.receipt.artifacts[0]
  const archived=await app.request('GET',path+'/report')
  assert.match(archived.content,/未提交/)
  assert.match(archived.content,/已核对数量/)
  assert.match(archived.content,/系统联调通过/)
  const {readFileSync}=await import('node:fs')
  const file=join(dir,'artifacts',artifact.digest+'.md')
  const overview=readFileSync(join(dir,'overview.md'),'utf8')
  assert.ok(overview.includes('artifacts/'+artifact.digest+'.md'))
  const manifest=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8'))
  assert.equal(manifest.nodes[0].attempts[0].runId,'exec-1')
  const content=readFileSync(file,'utf8')
  writeFileSync(file,'非签收版本')
  const audit=create().request
  for(const item of [(await audit('GET',path)).run,(await audit('GET','/runs')).runs[0]]){
    assert.equal(item.evidenceIssue.nodeId,'write')
    assert.equal(item.nodes.write.status,'unverified')
    assert.deepEqual(item.controls.actions,[])
    assert.notEqual(item.status,'done')
  }
  assert.match((await audit('GET',path+'/report')).content,/待核实/)
  assert.equal(readFileSync(join(dir,'overview.md'),'utf8'),overview)
  writeFileSync(file,content)
  const ok=(await audit('GET',path)).run
  assert.equal(ok.status,'done')
  assert.equal(ok.revision,run.revision)
  assert.equal(sent.length,1)
})


test('03 · 明确声明的产物不可被同次别名报告或简单完成宣言代替',async t=>{
  const {adapter,finish}=controlled()
  const {app}=fixture(t,{adapter})
  let run=await own(app,[[{...write,expected:'本轮回归.md'}]])
  finish(1)
  run=await tick(app,run)
  assert.equal(run.nodes.write.status,'failed')
  assert.match(run.nodes.write.reason,/本轮回归/)
  run=await command(app,run,'retry','write')
  finish(2,{documents:[{name:'本轮回归.md',content:'已完成。'}]})
  run=await tick(app,run)
  assert.equal(run.nodes.write.status,'failed')
  run=await command(app,run,'retry','write')
  finish(3,{documents:[{name:'本轮回归.md',content:'门店试算 3 件，全退 1001 分。'}]})
  assert.equal((await tick(app,run)).status,'done')
})

test('02/16 · 两种发起输入可互相重放，关联原实例不混入同需求的另一轮验收',async t=>{
 const {app,create}=fixture(t)
 const args=await example(app,undefined,{requestId:'ord-12'})
 const preview=await app.request('POST','/preview',args)
 const {run:first}=await app.request('POST','/runs',{...args,inputs:preview.inputs})
 const request=create().request
 assert.equal((await request('POST','/runs',args)).run.id,first.id)
 const {run:another}=await request('POST','/runs',{...args,requestKey:'ord-12-another'})
 const child={...args,requestKey:'ord-12-rework',inputs:{requirement:'复核入库单位',parentRunId:first.id}}
 const p=await request('POST','/preview',child)
 assert.equal(p.inputs.parentRunId,first.id)
 assert.equal(p.inputs.requestId,'ord-12')
 const {run}=await request('POST','/runs',{...child,token:p.token})
 assert.notEqual(run.id,first.id)
 assert.equal(run.inputs.parentRunId,first.id)
 assert.equal((await request('GET','/runs')).runs.find(row=>row.id===run.id).inputs.parentRunId,first.id)
 assert.ok((await request('GET','/runs/'+run.id+'/report')).content.includes(first.id))
 await assert.rejects(request('POST','/runs',{...child,token:p.token,inputs:{...child.inputs,parentRunId:another.id}}), /请求标识/)
 await assert.rejects(request('POST','/preview',{...child,inputs:{...child.inputs,requestId:'ord-99'}}), /需求编号/)
 await assert.rejects(request('POST','/preview',{...child,inputs:{...child.inputs,parentRunId:'absent'}}), /原实例/)
})

test('产物与归档只能定位本次绑定的文件，异常文件禁止打开',async t=>{
 const {adapter,finish}=controlled()
 const paths=[]
 adapter.reveal=path=>paths.push(path)
 const {app,output}=fixture(t,{adapter})
 const {run}=await app.request('POST','/runs',await example(app))
 const base='/runs/'+run.id
 const open=body=>app.request('POST',base+'/open-folder',body)
 await assert.rejects(open({}),/归档/)
 finish(1)
 const done=(await app.request('POST',base+'/tick')).run
 const {digest}=done.nodes.inputs.receipt.artifacts[0]
 await assert.rejects(open({digest,selection:'wrong'}),/未找到/)
 await open({digest,selection:['inputs',done.nodes.inputs.attempt,'',digest,0].join(':')})
 await open({})
 const dir=join(output,done.inputs.requestId,'runs',run.id)
 assert.ok(paths[0].startsWith(join(dir,'产物')))
 assert.ok(!paths[0].includes(digest))
 assert.equal(paths[1],join(dir,'overview.md'))
 await assert.rejects(open({path:'other'}),/摘要/)
 await assert.rejects(open({digest:'f'.repeat(64)}),/产物/)
 writeFileSync(paths[0],'已修改')
 await assert.rejects(open({digest}),/变化/)
 assert.equal(paths.length,2)
})

test('个人节点可独立修订与删除，已使用副本及历史实例不受影响',async t=>{
 const {app,create}=fixture(t)
 const post=(path,body)=>app.request('POST',path,body)
 const {node}=await post('/nodes/personal',{node:{name:'文件归档',kind:'script',scriptId:'input-index',ref:'team',version:'3'}})
 assert.equal(node.ref,undefined)
 const {digest,...copy}=node
 const {template}=await post('/templates',{template:{name:'资料审核',category:'文档处理',steps:[{nodes:[copy]}]}})
 const {node:newer}=await post('/nodes/personal',{node:{...copy,name:'文件核对'},nodeId:node.id,digest})
 const list=await create().request('GET','/catalog')
 assert.equal(list.personalNodes[0].name,'文件核对')
 assert.equal(list.templates.find(x=>x.id===template.id).category,'文档处理')
 const plan={source:'personal',templateId:template.id,digest:template.digest,inputs:{requirement:'资料'}}
 const {token}=await post('/preview',plan)
 const {run}=await post('/runs',{...plan,token,requestKey:'archive'})
 await assert.rejects(post('/nodes/personal/remove',{nodeId:node.id,digest}),/变化/)
 await post('/nodes/personal/remove',{nodeId:node.id,digest:newer.digest})
 await assert.rejects(post('/templates/remove',{...plan,source:'team'}),/个人/)
 await assert.rejects(post('/templates/remove',{...plan,digest:'outdated'}),/变化/)
 await post('/templates/remove',plan)
 assert.equal((await create().request('GET','/runs/'+run.id)).run.template.steps[0].nodes[0].name,'文件归档')
 await assert.rejects(post('/preview',plan),/找不到/)
})

test('暂停时可以保存当前答复，重启与空 tick 不会派工，显式恢复只续跑一次',async t=>{
  const {adapter,sent,finish}=controlled()
  const {app,create}=fixture(t,{adapter})
  let run=await own(app,[[{id:'ask',name:'核对口径',kind:'prompt',prompt:'先核对范围'}],[sign]],{},'paused-answer')
  finish(1,{outcome:'question',completed:false,summary:'核对哪一个门店？',documents:[]})
  run=await tick(app,run)
  assert.equal(run.nodes.ask.review,'question')
  const pending=run
  run=await command(app,run,'pause')
  assert.deepEqual(run.controls.nodes.ask.filter(x=>!['rewind','change'].includes(x)),['answer'])
  assert.equal(run.controls.nodes.sign.includes('approve'),false)
  await assert.rejects(command(app,pending,'answer','ask',{note:'旧版答复'}),/变化/)
  run=await command(app,run,'answer','ask',{note:'只检查一号门店'})
  assert.equal(run.paused,true)
  assert.equal(run.nodes.ask.status,'pending')
  assert.equal(run.nodes.ask.note,'只检查一号门店')
  assert.equal(run.nodes.ask.history.at(-1).receipt.summary,'核对哪一个门店？')
  const restored=create()
  await tick(restored,run)
  assert.equal(sent.length,1)
  const saved=(await restored.request('GET','/runs/'+run.id)).run
  assert.equal(saved.paused,true)
  assert.ok(!saved.controls.nodes.ask.includes('answer'))
  run=await command(restored,saved,'resume')
  assert.equal(run.nodes.ask.attempt,2)
  await tick(restored,run)
  assert.equal(sent.length,2)
  assert.equal(run.nodes.sign.status,'pending')
})

test('手填标题经预览锁定并可由列表读取，不触发 AI 或改变执行输入',async t=>{
  let modelCalls=0
  const {app,create}=fixture(t,{adapter:{suggestRunTitle:async()=>{modelCalls++;return '不应调用'}}})
  const p=await example(app,undefined,{title:'  调整航旅行李券  '})
  const input={...p.inputs,title:'修改后的标题'}
  await assert.rejects(app.request('POST','/runs',{...p,inputs:input}),/计划已变化/)
  const {run}=await app.request('POST','/runs',p)
  assert.equal(run.title,'调整航旅行李券')
  assert.equal(run.titleSource,'user')
  assert.equal(run.inputs.title,undefined)
  assert.equal((await create().request('GET','/runs')).runs[0].title,run.title)
  await new Promise(setImmediate)
  assert.equal(modelCalls,0)
  await assert.rejects(example(app,undefined,{title:'多行\n不允许'}),/只能填写一行/)
})

test('空标题不等待模型；成功后只更新显示信息，幂等发起不重复拟题',async t=>{
  let finish,count=0,modelInput
  const pending=new Promise(resolve=>{finish=resolve})
  const {app,create}=fixture(t,{adapter:{suggestRunTitle:data=>{count++;modelInput=data;return pending}}})
  const p=await example(app,undefined,{title:' '})
  const first=await app.request('POST','/runs',p)
  assert.equal(first.run.title,undefined)
  assert.equal((await app.request('POST','/runs',p)).run.id,first.run.id)
  assert.equal(count,1)
  assert.equal(modelInput.requirement,p.inputs.requirement)
  finish('核对仓库数量与包装单位')
  await new Promise(setImmediate)
  const later=(await create().request('GET','/runs/'+first.run.id)).run
  assert.equal(later.title,'核对仓库数量与包装单位')
  assert.equal(later.titleSource,'model')
  assert.equal(later.revision,first.run.revision)
  assert.deepEqual(later.inputs,first.run.inputs)
  assert.deepEqual(later.events,first.run.events)
})

test('模型离线或返回格式无效时仍能发起，不使用错误正文作为标题',async t=>{
  const {app}=fixture(t,{adapter:{suggestRunTitle:async()=>{throw Error('offline')}}})
  const p=await example(app)
  const {run}=await app.request('POST','/runs',p)
  await new Promise(setImmediate)
  assert.equal((await app.request('GET','/runs/'+run.id)).run.title,undefined)
})

test('closed history never probes current working trees, while archive corruption and outstanding reconciliation remain visible',async t=>{
 const {adapter,finish}=controlled()
 const checked=[]
 const start=adapter.start
 adapter.checks=run=>{checked.push(run.id);return {}}
 adapter.start=data=>{
  const record=start(data)
  if(data.run.inputs.requirement==='隔离丢回执')throw Error('synthetic reply loss')
  return record
 }
 const {app,create,output}=fixture(t,{adapter})
 let archived=await own(app,[[write]],{requestId:'archived-snapshot'},'archive-read')
 finish(1)
 archived=await tick(app,archived)
 assert.equal(archived.status,'done')
 assert.equal(archived.delivery.status,'published')
 const unknown=await own(app,[[write]],{requirement:'隔离丢回执'},'stopped-read')
 const stopped=(await app.request('POST','/runs/'+unknown.id+'/commands',{type:'stop',revision:unknown.revision})).run
 assert.equal(stopped.status,'stopped')
 assert.ok(stopped.controls.nodes.write.includes('reconcile'))
 const active=await own(app,[[{...write,writes:false}]],{requirement:'等只读模型运行'},'active-read')
 assert.equal(active.status,'running')
 checked.length=0
 const restored=create()
 const history=await restored.request('GET','/runs/'+archived.id)
 assert.equal(history.run.status,'done')
 const old=await restored.request('GET','/runs/'+stopped.id)
 assert.ok(old.run.controls.nodes.write.includes('reconcile'),'stopped is not proof of previous process exit')
 const digest=archived.nodes.write.receipt.artifacts[0].digest
 writeFileSync(join(output,archived.inputs.requestId,'runs',archived.id,'artifacts',digest+'.md'),'本地档案损坏')
 const {runs}=await restored.request('GET','/runs')
 const damaged=runs.find(item=>item.id===archived.id)
 assert.equal(damaged.status,'blocked')
 assert.equal(damaged.evidenceIssue.nodeId,'write')
 assert.deepEqual(damaged.controls.actions,[])
 assert.ok(runs.find(item=>item.id===stopped.id).controls.nodes.write.includes('reconcile'))
 assert.deepEqual(checked,[active.id],'only an active run projects present-day environment and lease conditions')
 const {runs:compact}=await restored.request('GET','/runs',{},new URLSearchParams({view:'list'}))
 assert.deepEqual(compact.find(item=>item.id===stopped.id).controls.nodes.write,['reconcile'],'needs-review badges keep their old source')
 assert.equal(compact.find(item=>item.id===archived.id).nodes.write.status,'unverified')
 assert.deepEqual(checked,[active.id],'the summary avoids admission probes even for active projects')
})

test('run list transfers status and searchable labels, not prompts, sessions, event history or artifact bodies',async t=>{
 const {adapter,finish}=controlled()
 const {app,output}=fixture(t,{adapter})
 const role={...write,writes:false,prompt:'隔离测试专用节点指令不可进列表'}
 let closed=await own(app,[[role]],{title:'查找专用标题',requestId:'browse-archive'},'thin-archive')
 finish(1)
 closed=await tick(app,closed)
 assert.equal(closed.status,'done')
 const review=await own(app,[[sign]],{requirement:'比较不同库存单位',requestId:'browse-review'},'thin-review')
 const reviewNode=review.nodes.sign
 assert.ok(review.controls.nodes.sign.includes('approve'))
 const rows=()=>app.request('GET','/runs',{},new URLSearchParams({view:'list'}))
 const {runs}=await rows()
 assert.equal(runs.length,2)
 const one=runs.find(row=>row.id===closed.id)
 const two=runs.find(row=>row.id===review.id)
 assert.deepEqual(one.template.steps,[{nodes:[{id:role.id,name:role.name}]}])
 assert.equal(one.title,'查找专用标题')
 assert.equal(one.inputs.requestId,'browse-archive')
 assert.equal(one.nodes.write.status,'done')
 assert.equal(two.inputs.requirement,'比较不同库存单位')
 assert.equal(two.nodes.sign.status,reviewNode.status)
 const body=JSON.stringify(runs)
 for(const unwanted of ['隔离测试专用节点指令','binding','history','receipt','materials','events','publishedArtifacts','designGate','核对报告.md','sessionId'])
  assert.ok(!body.includes(unwanted),'list contains unnecessary field: '+unwanted)
 const {runs:existing}=await app.request('GET','/runs')
 assert.ok(existing.find(row=>row.id===closed.id).nodes.write.receipt.artifacts.length,'existing consumers still see rich records')
 const ref=closed.nodes.write.receipt.artifacts[0]
 writeFileSync(join(output,closed.inputs.requestId,'runs',closed.id,'artifacts',ref.digest+'.md'),'归档破损')
 const damaged=(await rows()).runs.find(row=>row.id===closed.id)
 assert.equal(damaged.status,'blocked')
 assert.equal(damaged.nodes.write.status,'unverified')
})

test('one unreadable state does not swallow the overview or affect the existing write guard',async t=>{
 const {adapter,sent}=controlled()
 const checked=[]
 adapter.checks=run=>{checked.push(run.id);return {}}
 const {app,create,state}=fixture(t,{adapter})
 const active=await own(app,[[write]],{title:'可查阅的在途实例'},'independent-active')
 assert.equal(active.status,'running')
 const second=await own(app,[[sign]],{title:'等待人工核对'},'independent-review')
 assert.equal(second.status,'review')
 const bad='wf-'+'e'.repeat(32), missing='wf-'+'d'.repeat(32), incomplete='wf-'+'f'.repeat(32)
 writeFileSync(join(state,'instances',bad+'.json'),'{"private": "invalid synthetic fragment"')
 writeFileSync(join(state,'instances',missing+'.json'),'null')
 writeFileSync(join(state,'instances',incomplete+'.json'),JSON.stringify({id:incomplete,status:'running'}))
 const restored=create()
 const get=()=>restored.request('GET','/runs',{},new URLSearchParams({view:'list'}))
 checked.length=0
 const view=await get()
 assert.deepEqual(view.unavailable,[missing,bad,incomplete])
 assert.deepEqual(view.runs.map(r=>r.id).sort(),[active.id,second.id].sort())
 assert.equal(view.runs.find(r=>r.id===active.id).status,'running')
 assert.equal(view.runs.find(r=>r.id===second.id).status,'review')
 assert.deepEqual(checked,[],'read-only overview need not enter present-day admission checks')
 assert.ok(!JSON.stringify(view).includes('invalid synthetic fragment'))
 await assert.rejects(restored.request('GET','/runs'),err=>['unreadable','missing_run'].includes(err.code))
 await assert.rejects(restored.request('POST','/runs/'+active.id+'/tick'),err=>['unreadable','missing_run'].includes(err.code))
 assert.equal(sent.length,1,'listing available records did not authorize a new dispatch')
})

test('overview version yields a tiny unchanged response, and changes when visible state or unavailable records change',async t=>{
 const {adapter,finish}=controlled()
 const {app,state}=fixture(t,{adapter})
 const run=await own(app,[[write]],{title:'版本化列表用例'},'summary-tag-fixture')
 const list=(known)=>app.request('GET','/runs',{},new URLSearchParams({view:'list',...(known&&{known})}))
 const first=await list()
 assert.match(first.version,/^[a-f0-9]{64}$/)
 assert.equal(first.runs[0].status,'running')
 assert.deepEqual(await list(first.version),{unchanged:true,version:first.version})
 assert.ok((await list('different')).runs.length,'unknown token must receive current data')
 finish(1)
 const completed=await tick(app,run)
 assert.equal(completed.status,'done')
 const second=await list(first.version)
 assert.notEqual(second.version,first.version)
 assert.equal(second.runs[0].status,'done')
 const corrupt='wf-'+'f'.repeat(32)
 const invalid=join(state,'instances',corrupt+'.json')
 writeFileSync(invalid,'{missing upper fields')
 const third=await list(second.version)
 assert.notEqual(third.version,second.version)
 assert.deepEqual(third.unavailable,[corrupt])
 assert.deepEqual(await list(third.version),{unchanged:true,version:third.version})
 const rich=await app.request('GET','/runs/'+run.id)
 assert.equal(rich.run.nodes.write.status,'done')
})

test('versioned workspace detail preserves the legacy shape and detects damaged evidence without a revision change',async t=>{
 const {adapter,finish}=controlled()
 const {app,output}=fixture(t,{adapter})
 let run=await own(app,[[write]],{title:'现场读取版本',requestId:'detail-state-version'},'detail-conditional')
 const path='/runs/'+run.id
 const detail=known=>app.request('GET',path,{},new URLSearchParams({view:'detail',...(known&&{known})}))
 const active=await detail()
 assert.equal(active.run.status,'running')
 assert.match(active.version,/^[a-f0-9]{64}$/)
 assert.deepEqual(await detail(active.version),{unchanged:true,version:active.version})
 assert.deepEqual(Object.keys(await app.request('GET',path)),['run'])
 finish(1)
 run=await tick(app,run)
 const done=await detail(active.version)
 assert.notEqual(done.version,active.version)
 assert.equal(done.run.status,'done')
 const dir=join(output,run.inputs.requestId,'runs',run.id,'artifacts')
 const saved=join(dir,run.nodes.write.receipt.artifacts[0].digest+'.md')
 const bytes=readFileSync(saved)
 writeFileSync(saved,'证据档案损坏')
 const blocked=await detail(done.version)
 assert.equal(blocked.run.status,'blocked')
 assert.equal(blocked.run.revision,done.run.revision)
 assert.notEqual(blocked.version,done.version)
 assert.deepEqual(blocked.run.controls.actions,[])
 writeFileSync(saved,bytes)
 const restored=await detail(blocked.version)
 assert.equal(restored.version,done.version)
 assert.equal(restored.run.status,'done')
})
