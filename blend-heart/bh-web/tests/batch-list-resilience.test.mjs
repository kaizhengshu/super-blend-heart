import test from 'node:test'
import assert from 'node:assert/strict'
import {createLatestListRead,topicTimerStatus,runStatusLabel,statusTagType} from '../src/composables/useBatchTopic.js'

const deferred=()=>Promise.withResolvers()
const topic={id:'demo'}
const enrolled={kind:'workflow',continue:true,topicId:topic.id,schedule:'0 4 * * *'}
const run={topicId:topic.id}

test('disabled schedule is not active, and a disabled entry cannot shadow an active one',()=>{
 const disabled={...enrolled,enabled:false}
 assert.equal(topicTimerStatus(topic,[disabled],[]).label,'已停用')
 assert.equal(topicTimerStatus(topic,[disabled,enrolled],[]).label,'已配置')
})

test('a legacy cron blocked by workflow ownership is not classified as execution failure or completion',()=>{
 assert.equal(runStatusLabel('workflow_owned'),'已拦截（未派工）')
 assert.equal(statusTagType('workflow_owned'),'warning')
})

test('unknown schedule does not appear unconfigured or erase independently known history',()=>{
 assert.deepEqual(topicTimerStatus(topic,[enrolled],[run],{jobs:false}),{
   kind:'unknown',label:'配置未知',hint:'有跑批记录'
 })
 assert.equal(topicTimerStatus(topic,[],[],{runs:false}).hint,'历史暂不可用')
 assert.deepEqual(topicTimerStatus(topic,[],[]),{kind:'none',label:'未配置',hint:''})
})

test('real out-of-order promises cannot publish stale rows, auxiliary error, or finish events',async()=>{
 const request=createLatestListRead(), oldRows=deferred(), oldJobs=deferred(), newRows=deferred()
 const events=[]
 const old=request.load({runs:()=>oldRows.promise,jobs:()=>oldJobs.promise},(name,result)=>events.push(['old',name,result]),()=>events.push(['old-finish']))
 const current=request.load({runs:()=>newRows.promise},(name,result)=>events.push(['new',name,result]),()=>events.push(['new-finish']))
 newRows.resolve(['maintenance-only'])
 await current
 oldRows.resolve(['ordinary-only'])
 oldJobs.reject(Error('old request 503'))
 await old
 assert.deepEqual(events,[['new','runs',{ok:true,value:['maintenance-only']}],['new-finish']])
})

test('an auxiliary failure is surfaced independently without blocking a primary success',async()=>{
 const request=createLatestListRead(), catalog=deferred(), primaryReady=deferred()
 const results={}
 const all=request.load({
   topics:async()=>[topic],
   jobs:async()=>[enrolled],
   runs:async()=>[run],
   packs:()=>catalog.promise,
 },(name,result)=>{
   results[name]=result
   if(name==='topics')primaryReady.resolve()
 })
 await primaryReady.promise
 assert.deepEqual(results.topics.value,[topic])
 assert.equal(results.packs,undefined)
 catalog.reject(Error('catalog 503'))
 await all
 assert.equal(results.packs.ok,false)
 assert.deepEqual(results.jobs.value,[enrolled])
 assert.deepEqual(results.runs.value,[run])
 assert.equal(topicTimerStatus(topic,results.jobs.value,results.runs.value).label,'已配置')
})

test('batch history rows survive a job-name endpoint failure',async()=>{
 const request=createLatestListRead()
 const source={id:'run-1',jobId:'job-1'}
 let runs, jobsFailure
 await request.load({
   jobs:async()=>{throw Error('job labels unavailable')},
   runs:async()=>({runs:[source],total:1}),
 },(name,result)=>{
   if(name==='jobs'&&!result.ok)jobsFailure=result.error.message
   if(name==='runs'&&result.ok)runs=result.value
 })
 assert.equal(jobsFailure,'job labels unavailable')
 assert.deepEqual(runs,{runs:[source],total:1})
})

test('invalidation suppresses callbacks when the view is left',async()=>{
 const request=createLatestListRead(), pending=deferred()
 const task=request.load({rows:()=>pending.promise},()=>assert.fail('late row update'),()=>assert.fail('late loading update'))
 request.invalidate()
 pending.resolve([])
 await task
})
