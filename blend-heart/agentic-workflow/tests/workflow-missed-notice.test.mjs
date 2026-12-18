import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createWorkflow} from '../workflow/index.mjs'
import {digest,readJson,saveJson} from '../workflow/data.mjs'
import {nextCheck} from '../workflow/scheduling.mjs'
import {notify} from '../../tools/bh-console-api/workflows/notifications.mjs'
import {listMessages,markRead} from '../../.opencode/lib/bh-notification-pool-lib.js'

const evening='2026-12-15T09:00:00.000Z' // 17:00 in Shanghai
const missed='2026-12-16T00:00:00.000Z' // exactly 08:00, outside the window
const next='2026-12-16T12:00:00.000Z'
const night=(id='night')=>({id,name:'夜间对账 '+id,kind:'prompt',prompt:'核实对账单',window:'20:00-08:00'})

// Use the real workflow repository and BH local notification pool, isolated
// from every configured service, with a controlled clock and inert executor.
async function fixture(t,{nodes=[night()],at=evening,crossBoundary=false,failOnce=false}={}){
  const root=mkdtempSync(join(tmpdir(),'bh-notice-window-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:150}))
  let time=Date.parse(at)
  const starts=[],calls=[]
  const adapter={
    checks:()=>({projects:true}),
    start({node}){
      starts.push(node.id)
      if(crossBoundary&&starts.length===1)time+=2000
      return {jobId:'job-'+node.id,runId:'run-'+node.id}
    },
    inspect:()=>({status:'running'}),
    syncSchedules:(_run,rows)=>rows.map(r=>({...r,status:'synced'})),
    notify(item){
      calls.push(item)
      if(failOnce&&calls.length===1)throw Error('临时无法写入')
      return notify(root,item)
    },
  }
  const state=join(root,'state')
  const boot=()=>createWorkflow({state,personal:join(root,'personal'),team:join(root,'team'),nodesDir:join(root,'nodes'),
    clock:()=>new Date(time).toISOString(),adapter})
  let app=boot()
  const post=(path,body)=>app.request('POST',path,body)
  const {template}=await post('/templates',{template:{name:'盘点流程',steps:[{nodes}]}})
  const body={source:template.source,templateId:template.id,digest:template.digest,inputs:{requirement:'当日盘点'}}
  const {token}=await post('/preview',body)
  const {run}=await post('/runs',{...body,token,requestKey:'window'})
  const path='/runs/'+run.id
  const read=async()=>(await app.request('GET',path)).run
  const act=async(body,op='commands')=>post(path+'/'+op,{...body,revision:(await read()).revision})
  function messages(){
    const {messages}=listMessages(root,{source:'workflow'})
    app.markActive(messages)
    return messages
  }
  return {
    starts,calls,act,messages,read,adapter,active:()=>messages().filter(m=>m.workflowActive),
    markRead:id=>markRead(root,id),record:join(state,'instances',run.id+'.json'),
    reboot(){app=boot()},
    async tick(at){if(at)time=Date.parse(at);await app.tick(run.id);return read()},
  }
}

test('错过跨日时段的待办在读过、重复调度、暂停与重启后仍有效，到下个窗口就结束',async t=>{
  const f=await fixture(t)
  assert.deepEqual(f.messages(),[])
  const run=await f.tick(missed)
  assert.equal(run.nodes.night.dueAt,next)
  const [notice]=f.active()
  assert.equal(notice.metadata.workflow.nodeId,'night')
  const identity=run.events.findIndex(e=>e.type==='missed-window')
  const legacy={title:'错过启动窗口',nodeId:'night',reason:run.events[identity].message,identity}
  assert.equal(notice.dedupeKey,'workflow:'+digest([run.id,legacy]))
  assert.match(notice.content,/夜间对账 night/)
  assert.match(notice.content,/20:00.*北京时间/)
  f.markRead(notice.id)
  await f.tick()
  assert.equal(f.active()[0]?.id,notice.id)
  assert.ok(f.active()[0].readAt)
  await f.act({type:'pause'})
  f.reboot()
  await f.tick()
  assert.equal(f.active()[0]?.id,notice.id)
  await f.act({type:'resume'})
  await f.tick('2026-12-16T11:59:59.999Z')
  assert.deepEqual(f.starts,[])
  assert.equal(f.active()[0]?.id,notice.id)
  await f.tick(next)
  assert.deepEqual(f.starts,['night'])
  assert.deepEqual(f.active(),[])
  assert.equal(f.messages().length,1)
  assert.equal(f.calls.length,1)
})

test('各并行节点只保留本次错过的窗口，单节点提前不清掉另一项，改时即使开始时间相同也解除旧提醒',async t=>{
  const f=await fixture(t,{nodes:[night('stock'),night('ledger')]})
  await f.tick(missed)
  assert.equal(f.active().length,2)
  await f.act({type:'immediate',nodeId:'stock'})
  assert.deepEqual(f.starts,['stock'])
  assert.deepEqual(f.active().map(m=>m.metadata.workflow.nodeId),['ledger'])
  await f.act({nodeId:'ledger',window:'20:00-07:00'},'reschedule')
  assert.equal((await f.read()).nodes.ledger.dueAt,next)
  f.reboot()
  await f.tick()
  assert.deepEqual(f.active(),[])
  assert.equal(f.calls.length,2)
})

test('流程级提前只解除已就绪的提醒，保留原始时段和可查记录',async t=>{
  const f=await fixture(t,{nodes:[night('stock'),night('ledger')]})
  await f.tick(missed)
  assert.equal(f.active().length,2)
  await f.act({type:'immediate'})
  assert.deepEqual(f.starts,['stock','ledger'])
  const run=await f.read()
  assert.ok(run.template.steps[0].nodes.every(n=>n.window==='20:00-08:00'))
  assert.equal(f.active().length,0)
  assert.equal(f.messages().length,2)
})

test('再次错过仅替换同一节点的旧待办，停止后只保留历史',async t=>{
  const f=await fixture(t)
  await f.tick(missed)
  const [old]=f.active()
  await f.tick('2026-12-17T01:00:00.000Z')
  const [latest]=f.active()
  assert.notEqual(latest.id,old.id)
  assert.equal(f.active().length,1)
  f.reboot()
  await f.tick()
  assert.equal(f.active()[0]?.id,latest.id)
  await f.act({type:'stop'})
  assert.equal(f.active().length,0)
  assert.equal(f.messages().length,2)
  assert.equal(f.calls.length,2)
})

test('恢复时已到下个可执行时段，不再挂出旧窗口的待办',async t=>{
  const f=await fixture(t)
  await f.tick(next)
  assert.deepEqual(f.starts,['night'])
  assert.deepEqual(f.active(),[])
})

test('并行派工过程中错过时段，未记录旧 dueAt 的事件也能持续至下一窗口',async t=>{
  const f=await fixture(t,{nodes:[{...night('first'),window:''},night()],at:'2026-12-15T23:59:59.500Z',crossBoundary:true})
  assert.deepEqual(f.starts,['first'])
  const [notice]=f.active()
  assert.ok(notice)
  f.reboot()
  await f.tick()
  assert.equal(f.active()[0]?.id,notice.id)
  await f.tick(next)
  assert.deepEqual(f.starts,['first','night'])
  assert.deepEqual(f.active(),[])
  assert.equal(f.calls.length,1)
})

test('发送失败跨重启补写一次，旧版游标已前进时只恢复关联并且不再推送',async t=>{
  const f=await fixture(t,{failOnce:true})
  const failed=await f.tick(missed)
  assert.ok(failed.notificationError)
  assert.equal(nextCheck(failed,Date.parse(missed)),Date.parse(missed)+15000)
  assert.equal(f.messages().length,0)
  f.reboot()
  const recovered=await f.tick()
  assert.equal(recovered.notificationError,undefined)
  assert.equal(nextCheck(recovered,Date.parse(missed)),Date.parse(next))
  const [notice]=f.active()
  assert.ok(notice)
  const old=readJson(f.record)
  old.notified=[]
  old.noticeCursor=old.events.length
  saveJson(f.record,old)
  f.reboot()
  await f.tick()
  assert.equal(f.active()[0]?.id,notice.id)
  assert.equal(f.calls.length,2)
  assert.equal(f.messages().length,1)
})

test('并行漏窗只有一条写入失败，恢复只补这一条，不打扰已提醒的另一支',async t=>{
  const f=await fixture(t,{nodes:[night('stock'),night('ledger')],failOnce:true})
  await f.tick(missed)
  const [first]=f.active()
  assert.equal(first.metadata.workflow.nodeId,'ledger')
  f.reboot()
  await f.tick()
  await f.tick()
  assert.deepEqual(f.calls.map(c=>c.nodeId),['stock','ledger','stock'])
  assert.equal(f.messages().length,2)
  assert.equal(f.active().length,2)
  assert.ok(f.active().some(m=>m.id===first.id))
})

test('消息池已写入但回执中断，重试使用原键而不是再创建一条',async t=>{
  const f=await fixture(t)
  const send=f.adapter.notify
  f.adapter.notify=item=>{send(item);throw Error('回执中断')}
  await f.tick(missed)
  const [saved]=f.messages()
  f.adapter.notify=send
  f.reboot()
  await f.tick()
  assert.deepEqual(f.active().map(m=>m.id),[saved.id])
  assert.equal(f.messages().length,1)
})

test('从等待转为环境阻塞后再恢复，即使开窗时刻未变也不复活已结束的漏窗提醒',async t=>{
  const f=await fixture(t,{nodes:[{...night(),requires:['projects']}]})
  await f.tick(missed)
  const [old]=f.active()
  f.adapter.checks=()=>({projects:false})
  const blocked=await f.tick()
  assert.equal(blocked.nodes.night.status,'blocked')
  assert.deepEqual(f.active().map(m=>m.title),['流程待办 · 夜间对账 night'])
  f.adapter.checks=()=>({projects:true})
  const waiting=await f.tick()
  assert.equal(waiting.nodes.night.dueAt,next)
  assert.equal(f.active().length,0)
  assert.equal(f.messages().find(m=>m.id===old.id).workflowActive,false)
})
