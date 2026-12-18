import test from 'node:test'
import assert from 'node:assert/strict'
import {graphRunning,graphEdgeTone} from '../src/workflows/run/graphMotion.js'
import {layout} from '../src/workflows/run/layout.js'

const n=id=>({id})
const executing={status:'running',execution:{stage:'running',runId:'known'}}
test('real confirmed execution only; queued, uncertain, human, stale and closed never animate',()=>{
 const node=n('task')
 for(const [s,wants] of [
  [executing,true],[{status:'running'},false],
  ...['queued','intent','unknown','running'].map(stage=>[{status:'running',execution:{stage}},false]),
  [{...executing,execution:{...executing.execution,manualCheck:true}},false],
  ...['waiting','review','blocked','failed','done','skipped','pending'].map(status=>[{...executing,status},false])
 ]){
   const run={status:'running',nodes:{task:s}}
   assert.equal(graphRunning(run,node),wants)
   assert.equal(graphRunning(run,node,true),false)
 }
 for(const status of ['paused','stopped','done','review']){
  assert.equal(graphRunning({status,nodes:{task:executing}},node),['paused','review'].includes(status))
 }
})
test('fan-out only lights the confirmed branch and cannot read through an incomplete join',()=>{
 const [a,b,c,d]=['a','b','c','d'].map(n)
 const drawing=layout([{nodes:[a]},{nodes:[b,c]},{nodes:[d]}],1000)
 const run={status:'running',nodes:{a:{status:'done'},b:{status:'review'},c:executing,d:executing}}
 const tone=(from,to)=>graphEdgeTone(run,drawing.edges.find(e=>e.from.id===from&&e.to?.id===to&&(!e.destinations||to===undefined)))
 assert.equal(tone('a','b'),'ok')
 assert.equal(tone('a','c'),'live')
 assert.equal(tone('a',undefined),'live')
 assert.equal(tone('c',undefined),'')
 assert.equal(tone('c','d'),'')
 run.nodes.c={status:'done'}
 run.nodes.b={status:'skipped'}
 assert.equal(tone('c','d'),'live')
 assert.equal(graphEdgeTone(run,{from:c,to:b,repeat:true}),'back')
})
