import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createWakeQueue} from '../../tools/bh-console-api/workflows/wakes.mjs'
import {nextCheck} from '../workflow/scheduling.mjs'
import {createWorkflow} from '../workflow/index.mjs'
const running=id=>({id,status:'running',nodes:{w:{id:'w',status:'running',execution:{runId:'local-fixture'}}}})
const terminal=id=>({id,status:'done',delivery:{status:'published'},nodes:{w:{id:'w',status:'done'}}})
const hold=()=>{let release;const promise=new Promise(r=>{release=r});return {promise,release}}
const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve()}
function fake(t){
 let now=0, seq=0
 const fired=[], armed=[], map=new Map()
 t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'setTimeout',(action,delay)=>{
  const timer={id:++seq,at:now+delay,action,unref(){}}
  armed.push({at:timer.at,delay});map.set(timer.id,timer);return timer
 })
 t.mock.method(globalThis,'clearTimeout',timer=>{if(timer)map.delete(timer.id)})
 return {fired,armed,async move(to){
  while(true){
   const next=[...map.values()].filter(t=>t.at<=to).sort((a,b)=>a.at-b.at||a.id-b.id)[0]
   if(!next)break
   map.delete(next.id);now=next.at;fired.push(now);next.action();await flush()
   assert.ok(fired.length<2500,'unexpected infinite fake callback loop')
  }
  now=to;await flush()
 },pending:()=>map.size}
}
async function busyCase(t,saveDuringTick){
 const clock=fake(t), gate=hold(),log=[], calls=[]
 const queue=createWakeQueue((...row)=>log.push(row))
 const s=running('A')
 await queue.start({recover:()=>[s],tick:async id=>{
  calls.push({id,at:Date.now()})
  if(saveDuringTick)queue.observe(s)
  await gate.promise
  return terminal(id)
 }})
 await clock.move(1504)
 assert.equal(calls.length,1)
 assert.equal(clock.fired.length,1,'the initial timer fires only once before the polled due time')
 const saveDue=nextCheck(s,5)
 assert.equal(saveDue,1505)
 await clock.move(3505)
 const deadline=clock.fired.slice()
 const lowDelays=clock.armed.filter(x=>x.delay===5).length
 gate.release()
 await flush()
 await clock.move(5000)
 assert.equal(clock.pending(),0)
 assert.deepEqual(log,[])
 return {saved:saveDuringTick,nextCheckAt:saveDue,timerCount:deadline.length,emptyCallbacks:deadline.length-calls.length,
  tickCount:calls.length,lowDelays,firstFires:deadline.slice(0,5),last:deadline.at(-1)}
}
test('an observed in-flight run does not arm empty callbacks',async t=>{
 const observed=await busyCase(t,true)
 assert.equal(observed.emptyCallbacks,0)
 assert.deepEqual(observed.firstFires,[5])
 assert.equal(observed.tickCount,1)
})
test('comparison: sleeping tick without onSaved does not spin',async t=>{
 const observed=await busyCase(t,false)
 assert.equal(observed.emptyCallbacks,0)
 assert.equal(observed.timerCount,1)
})
async function fairness(t,saveDuringTick,bootstrapFallback=false){
 const clock=fake(t), gate=hold(),calls=[]
 const queue=createWakeQueue(()=>{})
 await queue.start({recover:()=>[running('A'),running('B')],tick:async id=>{
  calls.push({id,at:Date.now()})
  if(id==='A'){
   if(saveDuringTick)queue.observe(running(id))
   await gate.promise
  }
  return terminal(id)
 }})
 await clock.move(1000)
 if(bootstrapFallback)void queue.wake()
 await clock.move(2000)
 const before=structuredClone(calls)
 gate.release()
 await flush()
 return {saveDuringTick,bootstrapFallback,before,after:calls,callbacksBeforeRelease:clock.fired}
}
test('without a save or independent wake, slow A delays already-due B until A returns',async t=>{
 const s=await fairness(t,false)
 assert.deepEqual(s.before,[{id:'A',at:5}])
 assert.deepEqual(s.after,[{id:'A',at:5},{id:'B',at:2000}])
})
test('an onSaved of A lets already-due B start via a second timer wake',async t=>{
 const s=await fairness(t,true)
 assert.deepEqual(s.before,[{id:'A',at:5},{id:'B',at:10}])
 assert.deepEqual(s.after,s.before)
})
test('an independent two-instance wake rescues B when A is still checking',async t=>{
 const s=await fairness(t,false,true)
 assert.deepEqual(s.before,[{id:'A',at:5},{id:'B',at:1000}])
 assert.deepEqual(s.after,s.before)
})

test('unchanged: error backs off thirty seconds from failure and logs once',async t=>{
 const clock=fake(t), calls=[], logs=[]
 const q=createWakeQueue((...line)=>logs.push(line))
 await q.start({recover:()=>[running('A')],tick:async id=>{
  calls.push(Date.now())
  if(calls.length===1)throw Error('deterministic failure')
  return terminal(id)
 }})
 await clock.move(30004)
 assert.deepEqual(calls,[5])
 await clock.move(30005)
 assert.deepEqual(calls,[5,30005])
 assert.equal(logs.length,1)
 assert.match(logs[0][2],/deterministic failure/)
})
test('unchanged: Infinity keeps no timer, but remains visible to the explicit full fallback', async t=>{
 const clock=fake(t),calls=[]
 const q=createWakeQueue(()=>{})
 await q.start({recover:()=>[],tick:async id=>{calls.push(Date.now());return terminal(id)}})
 const run={...terminal('A'),schedules:[{status:'synced'}]}
 q.observe(run)
 assert.equal(nextCheck(run,0),Infinity)
 assert.equal(clock.pending(),0)
 await q.wake(false)
 await clock.move(60000)
 assert.deepEqual(calls,[])
 await q.wake()
 assert.deepEqual(calls,[60000])
})
test('unchanged: same instance never runs two concurrent ticks',async t=>{
 const clock=fake(t),gate=hold(),calls=[]
 const q=createWakeQueue(()=>{})
 await q.start({recover:()=>[running('A')],tick:async id=>{
  calls.push(Date.now())
  q.observe(running(id))
  await gate.promise
  return terminal(id)
 }})
 await clock.move(1505)
 await Promise.all([q.wake(),q.wake(false),q.wake()])
 await clock.move(1511)
 assert.deepEqual(calls,[5])
 gate.release()
 await flush()
 await clock.move(30000)
 assert.deepEqual(calls,[5])
})
test('new observation version is not consumed by a stale full-wake snapshot, even at Infinity',async t=>{
 const clock=fake(t),gate=hold(),calls=[]
 const q=createWakeQueue(()=>{})
 await q.start({recover:()=>[],tick:async id=>{calls.push({id,at:Date.now()});if(id==='A')await gate.promise;return terminal(id)}})
 const waiting=id=>({...terminal(id),schedules:[{status:'synced'}]})
 q.observe(waiting('A'));q.observe(waiting('B'))
 const first=q.wake()
 await flush()
 assert.deepEqual(calls,[{id:'A',at:0}])
 await clock.move(1999)
 // New same-time-valued Infinity observation while the consumer is paused.
 q.observe(waiting('B'))
 gate.release()
 await first
 assert.deepEqual(calls,[{id:'A',at:0}])
 await clock.move(2000)
 await q.wake()
 assert.deepEqual(calls,[{id:'A',at:0},{id:'B',at:2000}])
})

test('real workflow save of one completed sibling cannot hot-loop while a second receipt is pending',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'bh-wake-product-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const clock=fake(t),gate=hold(),started=[],inspected=[],errors=[]
 const queue=createWakeQueue((...entry)=>errors.push(entry))
 const adapter={
  start({node}){
   started.push(node.id)
   return {jobId:'job-'+node.id,runId:'run-'+node.id}
  },
  async inspect({node,binding,execution}){
   inspected.push(node.id)
   if(node.id==='b')await gate.promise
   return {status:'complete',jobId:execution.jobId,runId:execution.runId,report:{
    completed:true,bindingKey:binding.key,outcome:'pass',summary:'固定样本已核对',
    documents:[{name:'核对.md',content:'仓库轻量测试，账上十二件。'}]
   }}
  }
 }
 const app=createWorkflow({state:join(dir,'state'),personal:join(dir,'personal'),team:join(dir,'team'),
   nodesDir:join(dir,'nodes'),adapter,onSaved:queue.observe,clock:()=>new Date(Date.now()).toISOString()})
 const node=id=>({id,name:id,kind:'prompt',prompt:'核实测试夹具库存'})
 const {template}=await app.request('POST','/templates',{template:{name:'独立并试',steps:[{nodes:[node('a'),node('b')]}]}})
 const body={source:'personal',templateId:template.id,digest:template.digest,inputs:{requirement:'固定复演两个回执'}}
 const {token}=await app.request('POST','/preview',body)
 const {run}=await app.request('POST','/runs',{...body,token,requestKey:'wake-real-saved-sibling'})
 assert.deepEqual(started,['a','b'])
 await queue.start(app)
 await clock.move(3505)
 assert.deepEqual(inspected,['a','b'])
 const {run:pending}=await app.request('GET','/runs/'+run.id)
 assert.equal(pending.nodes.a.status,'done')
 assert.equal(pending.nodes.b.status,'running')
 const fired=clock.fired.slice()
 gate.release()
 await clock.move(6000)
 const {run:done}=await app.request('GET','/runs/'+run.id)
 assert.equal(done.delivery.status,'published')
 assert.equal(fired.length,1,'no empty timers entered during actual sibling-save and slow receipt')
 assert.equal(fired[0],5)
 assert.deepEqual(started,['a','b'],'no new model or Pack execution was dispatched')
 assert.deepEqual(errors,[])
})
