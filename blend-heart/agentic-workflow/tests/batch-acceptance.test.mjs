import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {evaluate} from '../../tools/bh-batch-runner/acceptance.mjs'
import {decideBatch,recoverPublications} from '../../tools/bh-batch-runner/acceptance-command.mjs'
import {writeJobsDoc,listJobs} from '../../.opencode/lib/bh-batch-jobs-lib.js'
import {createRunRecord,patchRun,readRun} from '../../.opencode/lib/bh-batch-runs-lib.js'

test('ordinary schedule validates in order and late approval cannot replace the latest delivery',async t=>{
 const root=mkdtempSync(join(tmpdir(),'bh-accept-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const job={id:'a',name:'验收',kind:'prompt',prompt:'test',schedule:'* * * * *',enabled:true,
  acceptFormat:'json',acceptCriteria:'仅含数字',acceptManual:true,delivery:{type:'file',file:{path:'out/latest.txt'}}}
 writeJobsDoc(root,{jobs:[job]})
 const saved=listJobs(root)[0]
 assert.equal(saved.acceptCriteria,job.acceptCriteria)
 assert.equal(saved.acceptManual,true)
 let calls=0
 const judge=async()=>{calls++;throw Error('timeout')}
 assert.equal((await evaluate(saved,'bad',judge)).status,'rejected')
 assert.equal(calls,0)
 const acceptance=await evaluate(saved,'[1]',judge)
 assert.equal(acceptance.status,'unknown')
 const run=createRunRecord(root,{jobId:'a',status:'needs_user'})
 patchRun(root,run.id,{acceptance,acceptanceJob:job,outputText:'[1]'})
 const cmd={token:acceptance.token,action:'recheck'}
 const resumed=await decideBatch(root,run.id,cmd,async()=>({status:'passed',reason:'符合'}))
 assert.equal(resumed.acceptance.status,'manual')
 await assert.rejects(decideBatch(root,run.id,cmd))
 writeJobsDoc(root,{jobs:[{...job,prompt:'新版'}]})
 const approve={action:'approve',token:resumed.acceptance.token}
 const done=await decideBatch(root,run.id,approve)
 assert.equal(done.publication.ready,true)
 assert.ok(existsSync(join(root,'out',run.id+'.txt')))
 assert.equal(existsSync(join(root,'out/latest.txt')),false)
 await assert.rejects(decideBatch(root,run.id,approve))
})

import {dailySummary,recordEvent} from '../../tools/bh-console-api/bh-observability-lib.mjs'
test('北京时间跨日，触发、派工、重查、通知分开核算',t=>{
 const root=mkdtempSync(join(tmpdir(),'bh-obs-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const send=(type,runId)=>recordEvent(root,{type,taskId:'sample',triggerId:'one',runId,ts:'2026-12-17T17:00:00Z'})
 send('run','first');send('run','retry');send('recheck','retry');send('notification','retry');send('notification','retry')
 const s=dailySummary(root,'2026-12-18')
 assert.deepEqual([s.tasks,s.triggers,s.dispatches,s.rechecks,s.notifications],[1,1,2,1,2])
 assert.equal(dailySummary(root,'2026-12-17').events,0)
})

test('rechecking negative diff and retrying a notification never redispatch a script',async t=>{
 const root=mkdtempSync(join(tmpdir(),'bh-diff-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const job={id:'compare',acceptFormat:'noDifferences',successNotification:{enabled:true,title:'差异检查',content:'完成'}}
 const outputText='{"differences":["price"]}'
 const acceptance=await evaluate(job,outputText)
 const r=createRunRecord(root,{jobId:job.id,status:'supervisor_rejected'})
 patchRun(root,r.id,{acceptance,acceptanceJob:job,outputText})
 const checked=await decideBatch(root,r.id,{action:'inspect',token:acceptance.token})
 assert.equal(checked.acceptance.checks.length,2)
 assert.equal(checked.status,'supervisor_rejected')
 const passed=await evaluate(job,'{"differences":[]}')
 const done=createRunRecord(root,{jobId:job.id,status:'success'})
 patchRun(root,done.id,{acceptance:passed,acceptanceJob:job,publication:{ready:true},notificationError:'offline'})
 const cmd={action:'notify',token:passed.token}
 const notified=await decideBatch(root,done.id,cmd)
 assert.ok(notified.notificationId)
 await assert.rejects(decideBatch(root,done.id,cmd))
})

test('启动恢复只补发已交付通知，写出后中断仍用同一消息',t=>{
 const root=mkdtempSync(join(tmpdir(),'bh-outbox-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const job={id:'notice',successNotification:{enabled:true,title:'交付',content:'完成'}}
 const run=createRunRecord(root,{jobId:job.id,status:'success'})
 patchRun(root,run.id,{publication:{ready:true},pendingNotice:job})
 recoverPublications(root)
 const first=readRun(root,run.id)
 assert.ok(first.notificationId)
 assert.equal(first.pendingNotice,null)
 patchRun(root,run.id,{notificationId:null,pendingNotice:job})
 recoverPublications(root)
 assert.equal(readRun(root,run.id).notificationId,first.notificationId)
})
