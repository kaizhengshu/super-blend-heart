import {packProfile} from '../../tools/bh-console-api/workflows/pack-profile.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createWorkflow } from '../workflow/index.mjs'
import { nextCheck } from '../workflow/scheduling.mjs'
import { syncBatchWake } from '../../tools/bh-console-api/workflows/wakes.mjs'
import { installConsole } from './helpers/isolated-console.mjs'

const day='2026-12-16T07:00:00.000Z'
const night='2026-12-16T12:00:00.000Z'
const tomorrow='2026-12-17T01:00:00.000Z'
const node=(id,overrides={})=>({id,name:id,kind:'prompt',prompt:'执行 '+id,expected:id+'.md',...overrides})
const meeting=node('meeting',{kind:'human',checklist:['核对接口']})
const design=node('design')
const sign=node('sign',{kind:'human'})
const template=(...steps)=>({name:'库存调整',steps:steps.map(nodes=>({nodes:[nodes].flat()}))})
const read=path=>JSON.parse(readFileSync(path,'utf8'))

// This is the sole execution boundary replaced for the acceptance scenarios.
// Each completion is tied to an actual dispatched binding, job, and attempt.
// The service writes and rereads every material, snapshot, report and wakeup.
function controlled(root){
  const started=[],notices=[],results=new Map()
  const adapter={
    start({node,state,execution,binding,dependencies,materials}){
      const key=binding.key
      const index=started.length+1
      const job={
        jobId:'job-'+index,runId:'run-'+index,sessionId:execution?.sessionId||'session-'+index,
        ...(state.phase&&{topicId:execution?.topicId||'topic-'+index}),
        ...(node.writes&&{branch:'work/'+node.id})
      }
      started.push(structuredClone({node,binding,job,key,prior:execution,dependencies,materials,note:state.note}))
      return job
    },
    inspect({execution}){return results.get(execution.runId)||{status:'running'}},
    lookup({binding}){return started.find(x=>x.key===binding.key)?.job},
    notify(item){notices.push(item)},
    syncSchedules:(...args)=>syncBatchWake(root,...args),
  }
  function finish(run,id,overrides={}){
    const {binding,execution}=run.nodes[id]
    const current=started.find(x=>x.key===binding?.key)
    assert.ok(current,'本次未派工 '+id)
    assert.equal(current.job.runId,execution.runId)
    const label=id+(binding.phase?'-'+binding.phase:'')
    const result={status:'complete',...current.job,report:{
      bindingKey:binding.key,outcome:'pass',summary:label+' 通过',completed:true,
      documents:[{name:current.node.expected||label+'.md',content:label+' 已按批量库存合同执行'}],
      ...overrides
    }}
    results.set(execution.runId,result)
    return result
  }
  const tasks=id=>started.filter(s=>s.node.id===id)
  return {adapter,started,notices,results,tasks,finish}
}

function temp(t){
  const root=mkdtempSync(join(tmpdir(),'bh-workflow-recovery-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:150}))
  return root
}

function client(request){
  async function launch(template,inputs={},requestKey='stock-order'){
    const params={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'商品库存批量调整',...inputs}}
    const plan=await request('POST','/preview',params)
    return (await request('POST','/runs',{...params,token:plan.token,requestKey})).run
  }
  return {
    launch,
    async create(draft,inputs,key){
      const {template}=await request('POST','/templates',{template:draft})
      return launch(template,inputs,key)
    },
    get:path=>request('GET',path),
    post:(path,data)=>request('POST',path,data),
    tick:async run=>(await request('POST','/runs/'+run.id+'/tick',{})).run,
    command:async(run,type,nodeId,fields={})=>(await request('POST','/runs/'+run.id+'/commands',{revision:run.revision,type,nodeId,...fields})).run,
  }
}

// Exercise the real console workflow router on a loopback-only port with a
// private console copy. No user's projects, model sessions or jobs are read.
async function consoleFixture(t){
  const dir=temp(t),{root,home}=installConsole(dir)
  const output=join(dir,'bh-output')
  const f=controlled(root)
  f.adapter.validate=(template,inputs)=>{
    if(inputs)for(const n of template.steps.flatMap(step=>step.nodes))
      if(n.kind==='pack')n.packProfile=packProfile(root,n.packId)
  }
  const env={SUPERAGENT_STATE_DIR:join(root,'control/superagent'),BH_CONFIG_HOME:home,
    BLEND_HEART_USER_CONFIG:home,BH_WORKFLOW_OUTPUT:output}
  const before={...process.env}
  let router
  try{
    Object.assign(process.env,env)
    const module=await import(pathToFileURL(join(root,'tools/bh-console-api/workflows/http.mjs')))
    router=module.mountWorkflows(root,{adapter:f.adapter})
  }finally{
    for(const key of Object.keys(env)){
      if(before[key]===undefined)delete process.env[key]
      else process.env[key]=before[key]
    }
  }
  const prefix='/api/v1/workflows'
  const server=createServer((req,res)=>router.handle(req,res,req.url.slice(prefix.length)))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const base='http://127.0.0.1:'+server.address().port+prefix
  const api=client(async(method,path,body)=>{
    const response=await fetch(base+path,{method,body:JSON.stringify(body),headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(5000)})
    const result=await response.json()
    assert.equal(response.status,200,path+' '+result.message)
    return result
  })
  return {...f,...api,output,root}
}

test('17 · 隔离控制台按固定十节点处理库存需求，日间确认、夜间并行、业务退回及复验归档',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse(day)})
  const f=await consoleFixture(t)
  const tpl=(await f.get('/catalog')).templates.find(t=>t.id==='01-standard'&&t.source==='team')
  assert.equal(tpl.steps.flatMap(s=>s.nodes).length,10)
  const {material}=await f.post('/materials',{name:'需求/合同.md',content:'按门店盘点，每箱十二件',role:'requirement'})
  const {material:minutes}=await f.post('/materials',{name:'会议.md',content:'批准双系统实施',role:'reference'})
  let r=await f.launch(tpl,{requirement:'',materials:[material],instructions:'保留流水',systemIds:['web-ui','stock-api'],assignments:{web:'web-ui',api:'stock-api'}})
  assert.equal(f.tasks('requirements')[0].materials[0].content,'按门店盘点，每箱十二件')
  f.finish(r,'requirements')
  r=await f.tick(r)
  f.finish(r,'design')
  r=await f.tick(r)
  assert.equal(r.nodes.confirm.review,'human')
  assert.ok(f.notices.some(n=>n.nodeId==='confirm'))
  const checklist=tpl.steps.flatMap(s=>s.nodes).find(n=>n.id==='confirm').checklist
  r=await f.command(r,'approve','confirm',{checked:checklist,minutes,note:'同意实施'})
  assert.equal(r.nodes.confirm.approval.minutes.digest,minutes.digest)
  assert.equal(r.nextWakeAt,night)
  assert.deepEqual(r.controls.advance,['web','api','cases'])
  t.mock.timers.setTime(Date.parse(night))
  r=await f.tick(r)
  for(const id of ['web','api','cases'])assert.equal(r.nodes[id].status,'running')
  f.finish(r,'web',{outcome:'question',summary:'零库存显示什么？'})
  f.finish(r,'api')
  f.finish(r,'cases')
  r=await f.tick(r)
  assert.equal(r.nodes.web.review,'question')
  assert.equal(r.nodes.cases.status,'done')
  assert.equal(r.nodes.integration.attempt,0)
  f.finish(r,'api')
  r=await f.tick(r)
  f.finish(r,'api')
  r=await f.tick(r)
  const phases=f.tasks('api')
  assert.deepEqual(phases.map(x=>x.binding.phase),['design','implement','test'])
  assert.equal(new Set(phases.map(x=>x.job.topicId)).size,1)
  assert.equal(new Set(phases.map(x=>x.job.sessionId)).size,1)
  assert.equal(r.nodes.integration.attempt,0)
  r=await f.command(r,'answer','web',{note:'显示缺货'})
  assert.equal(f.tasks('web')[1].note,'显示缺货')
  f.finish(r,'web')
  r=await f.tick(r)
  assert.deepEqual(f.tasks('integration')[0].dependencies.map(x=>x.nodeId),['web','api','cases'])
  f.finish(r,'integration')
  r=await f.tick(r)
  assert.equal(r.nodes.repair.attempt,0)
  f.finish(r,'qa',{outcome:'reject',summary:'批量操作未保留原流水'})
  r=await f.tick(r)
  assert.match(f.tasks('repair')[0].note,/保留原流水/)
  f.finish(r,'repair')
  r=await f.tick(r)
  assert.equal(r.nodes.qa.round,2)
  f.finish(r,'qa')
  r=await f.tick(r)
  f.finish(r,'delivery')
  r=await f.tick(r)
  assert.equal(r.status,'done')
  assert.equal(r.delivery.status,'published')
  const folder=join(f.output,r.inputs.requestId,'runs',r.id)
  assert.equal(read(join(folder,'manifest.json')).nodes.length,10)
  assert.ok(readFileSync(join(folder,'overview.md'),'utf8').includes('批量操作未保留原流水'))
  assert.equal(f.started.length,13)
  assert.equal(new Set(f.started.map(s=>s.key)).size,13)
  assert.equal((await f.tick(r)).revision,r.revision)
})

function fixture(t){
  const root=temp(t)
  const {adapter,...model}=controlled(root)
  let now=day
  const state=join(root,'state'),output=join(root,'output')
  const reopen=()=>createWorkflow({adapter,state,output,personal:join(root,'personal'),clock:()=>now})
  let app=reopen()
  return {...model,adapter,root,state,output,...client((...args)=>app.request(...args)),
    restart(){app=reopen()},at(time){now=time}}
}

const deliveryDir=(f,r)=>join(f.output,r.inputs.requestId,'runs',r.id)
const proofPath=(f,r,id)=>join(deliveryDir(f,r),'artifacts',r.nodes[id].receipt.artifacts[0].digest+'.md')
const branch=[node('web',{writes:true,systemId:'store-web'}),node('api',{writes:true,systemId:'stock-api'})]
async function failFirst(f,mode='all'){
  const qa=node('qa',{loop:{target:'design',mode,limit:3}})
  let r=await f.create(template(design,branch,qa,node('ship')))
  f.finish(r,'design')
  r=await f.tick(r)
  f.finish(r,'api')
  f.finish(r,'web')
  r=await f.tick(r)
  assert.equal(r.nodes.qa.round,1)
  f.finish(r,'qa',{outcome:'reject',summary:'按约定合并退货后再核对'})
  return f.tick(r)
}

for(const mode of ['all','manual','ai']){
  test('17 · 设计至跨系统并行返工 '+mode+'，重启和重复推进不误增轮次或复用过时证据',async t=>{
    const f=fixture(t)
    const selected=['design','api']
    f.adapter.decide=({decision})=>({key:decision.key,by:'quality-review',outcome:'pass',note:'前端展示不变',selected})
    let r=await failFirst(f,mode)
    if(mode==='manual')r=await f.command(r,'select','qa',{selected,note:'前端单独核对'})
    f.restart()
    const originalCount=f.tasks('design').length
    const [one,two]=await Promise.all([f.tick(r),f.tick(r)])
    assert.equal(one.nodes.design.execution.runId,two.nodes.design.execution.runId)
    assert.equal(f.tasks('design').length,2)
    assert.ok(originalCount<=2)
    assert.equal(f.tasks('qa').length,1)
    assert.match(f.tasks('design')[1].note,/合并退货/)
    f.finish(two,'design')
    r=await f.tick(two)
    assert.equal(r.nodes.api.attempt,2)
    if(mode==='all'){
      assert.equal(r.nodes.web.attempt,2)
      f.finish(r,'web')
    }else if(mode==='manual'){
      assert.equal(r.nodes.web.status,'unverified')
      assert.ok(r.controls.nodes.web.includes('verify'))
      r=await f.command(r,'verify','web',{note:'按合同确认数据格式未变'})
      assert.equal(r.nodes.web.reuse.by,'human')
    }else{
      assert.equal(r.nodes.web.reuse.by,'ai')
      assert.equal(r.nodes.web.reuse.reviewer,'quality-review')
    }
    f.finish(r,'api')
    r=await f.tick(r)
    assert.equal(r.nodes.qa.round,2)
    assert.equal(f.tasks('qa').length,2)
    assert.equal(f.tasks('web').length,mode==='all'?2:1)
    assert.equal(r.nodes.ship.attempt,0)
    const old=f.tasks('qa')[0]
    const stale=structuredClone(f.results.get(old.job.runId))
    stale.report.outcome='pass'
    f.results.set(old.job.runId,stale)
    f.restart()
    r=await f.tick(r)
    assert.equal(r.nodes.qa.status,'running')
    assert.equal(r.nodes.ship.attempt,0)
    f.finish(r,'qa')
    r=await f.tick(r)
    f.finish(r,'ship')
    r=await f.tick(r)
    assert.equal(r.status,'done')
    assert.equal(r.nodes.qa.history[0].receipt.outcome,'reject')
    assert.equal(r.nodes.qa.round,2)
    const manifest=read(join(deliveryDir(f,r),'manifest.json'))
    assert.equal(manifest.nodes.find(n=>n.id==='qa').round,2)
    assert.equal(f.tasks('ship').length,1)
  })
}

test('17 · AI 建议沿用后，实际重做的接口设计有变化，须补跑或人工核实',async t=>{
  const f=fixture(t)
  f.adapter.decide=({decision})=>({key:decision.key,by:'independent',outcome:'pass',note:'预期格式不变',selected:['design','api']})
  let r=await f.tick(await failFirst(f,'ai'))
  f.finish(r,'design',{documents:[{name:'design.md',content:'改为按元展示'}]})
  r=await f.tick(r)
  assert.equal(r.nodes.web.status,'unverified')
  f.finish(r,'api')
  r=await f.tick(r)
  assert.equal(f.tasks('qa').length,1)
  r=await f.command(r,'retry','web',{note:'请同步金额单位'})
  assert.match(f.tasks('web').at(-1).note,/同步金额单位/)
  assert.ok(f.tasks('web').at(-1).dependencies.some(d=>d.role==='rework'))
  f.finish(r,'web')
  r=await f.tick(r)
  assert.equal(r.nodes.qa.round,2)
  assert.equal(r.nodes.web.reuse,undefined)
})

test('07/09/17 · 整夜关机恢复，单次提前限定为原名单，后解锁节点和新尝试仍守时',async t=>{
  const f=fixture(t),window='20:00-08:00'
  const tpl=template([node('a',{window}),node('b',{window}),node('c',{window})],node('last',{window}))
  let r=await f.create(tpl)
  assert.equal(r.nextWakeAt,night)
  f.at(tomorrow)
  f.restart()
  r=await f.tick(r)
  assert.equal(r.nextWakeAt,'2026-12-17T12:00:00.000Z')
  assert.equal(f.started.length,0)
  const missed=()=>f.notices.filter(n=>n.title==='错过启动窗口')
  assert.equal(missed().length,3)
  await f.tick(r)
  assert.equal(missed().length,3)
  r=await f.command(r,'immediate','b')
  assert.deepEqual(f.started.map(t=>t.node.id),['b'])
  const selected=r.controls.advance
  assert.deepEqual(selected,['a','c'])
  f.finish(r,'b',{outcome:'fail',summary:'运行环境断线'})
  r=await f.command(r,'immediate',undefined,{selected})
  assert.equal(r.nodes.b.status,'failed')
  r=await f.command(r,'retry','b',{note:'已核实断线原因'})
  assert.equal(r.nodes.b.status,'waiting')
  f.finish(r,'a')
  f.finish(r,'c')
  r=await f.command(r,'immediate','b')
  f.finish(r,'b')
  r=await f.tick(r)
  assert.equal(r.nodes.last.status,'waiting')
  assert.equal(f.tasks('last').length,0)
  assert.equal(f.tasks('b').length,2)
})

test('16 · 停中改须收齐在途结果，保留会议决议，改动只进入新尝试，未核实不放行',async t=>{
  const f=fixture(t)
  let r=await f.create(template(design,meeting,branch,node('qa'),sign))
  f.finish(r,'design')
  r=await f.tick(r)
  r=await f.command(r,'approve','meeting',{note:'按旧接口签批',checked:meeting.checklist})
  f.finish(r,'api')
  f.finish(r,'web')
  r=await f.tick(r)
  r=await f.command(r,'pause')
  const patch={prompt:'改用小数单位，保留旧客户端兼容'}
  const fields={note:'按修订版重做接口',patch,review:false,selected:['api']}
  const impact=await f.post('/runs/'+r.id+'/impact',{revision:r.revision,nodeId:'design',patch})
  assert.deepEqual(impact.affected,['design','meeting','web','api','qa','sign'])
  await assert.rejects(f.command(r,'change','design',fields),/操作|执行/)
  f.finish(r,'qa')
  r=await f.tick(r)
  assert.equal(r.nodes.sign.attempt,0)
  r=await f.command(r,'change','design',fields)
  assert.equal(r.paused,true)
  assert.equal(r.nodes.meeting.approval.note,'按旧接口签批')
  assert.equal(r.nodes.qa.status,'unverified')
  assert.equal(f.tasks('design').length,1)
  f.restart()
  r=await f.command(r,'resume')
  assert.equal(f.tasks('design')[1].node.prompt,patch.prompt)
  assert.equal(f.tasks('design')[1].note,fields.note)
  f.finish(r,'design')
  r=await f.tick(r)
  assert.equal(r.nodes.api.status,'running')
  assert.equal(r.nodes.web.status,'unverified')
  const stale=r
  r=await f.command(r,'verify','web',{note:'界面按合同兼容'})
  await assert.rejects(f.command(stale,'verify','web'),/变化/)
  f.finish(r,'api')
  r=await f.tick(r)
  assert.equal(r.nodes.sign.attempt,0)
  r=await f.command(r,'retry','qa',{note:'请重新验证金额'})
  f.finish(r,'qa')
  r=await f.tick(r)
  assert.equal(r.nodes.sign.review,'human')
  assert.equal(r.nodes.qa.attempt,2)
  assert.equal(r.nodes.web.reuse.by,'human')
  assert.equal(r.nodes.qa.reuse,undefined)
  assert.equal(f.tasks('web').length,1)
})

test('05 · 运行中资料损坏只阻塞相关分支，恢复相同内容后沿原版本补跑',async t=>{
  const f=fixture(t)
  const source={name:'税率.md',role:'reference',content:'保留小数两位'}
  const {material}=await f.post('/materials',source)
  let r=await f.create(template(meeting,[node('api',{materials:[material]}),node('web')],sign))
  writeFileSync(join(f.state,'materials',material.digest+'.txt'),'历史资料被错误覆盖')
  r=await f.command(r,'approve','meeting',{checked:meeting.checklist})
  assert.equal(r.nodes.api.status,'failed')
  assert.match(r.nodes.api.reason,/资料/)
  assert.equal(f.tasks('api').length,0)
  assert.equal(f.tasks('web').length,1)
  f.finish(r,'web')
  r=await f.tick(r)
  assert.equal(r.nodes.sign.attempt,0)
  assert.deepEqual((await f.post('/materials',source)).material,material)
  f.restart()
  r=await f.command(r,'retry','api')
  assert.equal(f.tasks('api')[0].materials[0].content,source.content)
  f.finish(r,'api')
  r=await f.tick(r)
  assert.equal(r.nodes.sign.review,'human')
  assert.equal(r.nodes.api.attempt,2)
  assert.equal(f.tasks('web').length,1)
})

test('08/10 · 并行一路待确认，另一路同仓排队仍应能独立唤醒',async t=>{
  const f=fixture(t)
  const write=node('write',{writes:true,systemId:'ledger'})
  const busy=await f.create(template(write),{},'occupier')
  let r=await f.create(template([meeting,write],sign),{},'waiting')
  assert.equal(r.nodes.meeting.status,'review')
  assert.equal(r.nodes.write.status,'blocked')
  assert.equal(f.tasks('write').length,1)
  assert.ok(Number.isFinite(nextCheck(r,Date.parse(day))),'同仓阻塞仍需唤醒，不能等到人工审批时才释放')
  f.finish(busy,'write')
  await f.tick(busy)
  f.restart()
  r=await f.tick(r)
  assert.equal(r.nodes.write.status,'running')
  assert.equal(r.nodes.meeting.status,'review')
  assert.equal(f.tasks('write').length,2)
})

test('12 · 已终止且无在途执行的待代批流程应停止后台轮询',async t=>{
  const f=fixture(t)
  f.adapter.decide=()=>({pending:true})
  let r=await f.create(template({...meeting,aiApproval:true},sign))
  assert.ok(r.nodes.meeting.decision)
  r=await f.command(r,'stop')
  assert.equal(r.status,'stopped')
  assert.equal(nextCheck(r,Date.parse(day)),Infinity)
})

async function interruptedArchive(f){
  let r=await f.create(template(meeting))
  const dir=deliveryDir(f,r)
  const obstacle=join(dir,'overview.md')
  mkdirSync(obstacle,{recursive:true})
  r=await f.command(r,'approve','meeting',{checked:meeting.checklist})
  assert.equal(r.delivery.status,'pending')
  return {r,dir,obstacle}
}

test('15 · 清单是交付完成标记，正文写入失败时不得提前出现，恢复仅重发归档',async t=>{
  const f=fixture(t)
  const {r,dir,obstacle}=await interruptedArchive(f)
  const index=join(dir,'manifest.json')
  assert.equal(existsSync(index),false,'清单应在所有归档文件完成后最后写入')
  rmSync(obstacle,{recursive:true})
  f.restart()
  const done=await f.tick(r)
  assert.equal(done.status,'done')
  assert.equal(done.delivery.status,'published')
  assert.equal(read(index).version,done.revision)
  assert.equal(done.nodes.meeting.attempt,1)
  assert.equal(f.started.length,0)
})

test('15 · 归档待恢复的实例不能再被操作，不能把待重跑结果当作已交付',async t=>{
  const f=fixture(t)
  const {r}=await interruptedArchive(f)
  await assert.rejects(f.command(r,'rewind','meeting',{review:true}),/操作|归档/)
  assert.deepEqual(r.controls.nodes.meeting,[])
  await assert.rejects(f.command(r,'pause'),/操作|归档/)
})

test('15/17 · AI 不能自动沿用实际已损坏的前端报告，补跑后才能复验',async t=>{
  const f=fixture(t)
  f.adapter.decide=({decision})=>({key:decision.key,by:'independent',outcome:'pass',note:'预期内容未变',selected:['design','api']})
  let r=await f.tick(await failFirst(f,'ai'))
  writeFileSync(proofPath(f,r,'web'),'错误版本')
  f.finish(r,'design')
  r=await f.tick(r)
  assert.equal(r.nodes.web.status,'unverified')
  assert.equal(r.nodes.web.reuse,undefined)
  assert.ok(!r.controls.nodes.web.includes('verify'))
  assert.ok(r.controls.nodes.web.includes('retry'))
  assert.equal(f.tasks('qa').length,1)
})

test('partly corrupted Pack evidence cannot be reused from a surviving text preview',async t=>{
 const f=fixture(t)
 const inspect=f.adapter.inspect
 const bytes=Buffer.from([0,0x7f,0x86,0xff])
 f.adapter.inspect=data=>{
  const result=inspect(data)
  if(data.node.id!=='pack'||result.status!=='complete')return result
  return {...result,report:{...result.report,topicDocuments:[data.retainAttachment('fixture.bin',bytes)]}}
 }
 const pack=node('pack',{kind:'pack',packId:'lab-pack'})
 let r=await f.create(template(design,pack,sign))
 f.finish(r,'design')
 r=await f.tick(r)
 for(let i=0;i<3&&r.nodes.pack.status==='running';i++){
  f.finish(r,'pack')
  r=await f.tick(r)
 }
 assert.equal(r.nodes.pack.status,'done')
 assert.equal(r.nodes.sign.review,'human')
 const executions=f.tasks('pack').length
 const ref=r.nodes.pack.receipt.artifacts.find(file=>file.byteDigest)
 assert.ok(ref)
 const original=join(deliveryDir(f,r),'artifacts',ref.byteDigest+'.bin')
 assert.deepEqual(readFileSync(original),bytes)
 r=await f.command(r,'pause')
 r=await f.command(r,'change','design',{patch:{prompt:'确认新版输入'},selected:['design'],note:'仅重做设计',review:false})
 r=await f.command(r,'resume')
 f.finish(r,'design')
 r=await f.tick(r)
 assert.equal(r.nodes.pack.status,'unverified')
 assert.ok(r.controls.nodes.pack.includes('verify'),'original attachment still matches')
 writeFileSync(original,Buffer.from([0,0x7f,0x86,0xfe]))
 f.restart()
 r=(await f.get('/runs/'+r.id)).run
 assert.equal(readFileSync(join(deliveryDir(f,r),'artifacts',ref.digest+'.md')).length,ref.size)
 assert.ok(!r.controls.nodes.pack.includes('verify'),'matching preview cannot stand in for corrupt original')
 assert.ok(r.controls.nodes.pack.includes('retry'))
 await assert.rejects(f.command(r,'verify','pack',{note:'确认沿用'}),/操作|依据|原件/)
 assert.equal(f.tasks('pack').length,executions)
 assert.equal(r.nodes.sign.approval,undefined)
 writeFileSync(original,bytes)
 r=(await f.get('/runs/'+r.id)).run
 assert.ok(r.controls.nodes.pack.includes('verify'))
 r=await f.command(r,'verify','pack',{note:'恢复原件并核对摘要'})
 assert.equal(r.nodes.pack.status,'done')
 assert.equal(r.nodes.pack.reuse.by,'human')
 assert.equal(f.tasks('pack').length,executions,'read and confirm, never re-dispatch')
})
