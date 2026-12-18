import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {currentP06Receipt,runP06Supervision} from './p06-supervision.mjs'
async function run(t,seedReviewRejection){
  const out=await mkdtemp(join(tmpdir(),'bh-p06-supervision-test-'))
  t.after(()=>rm(out,{force:true,recursive:true}))
  return runP06Supervision({out,parentAttempt:3,seedReviewRejection})
}
test('real local subprocesses only publish candidate after both P06 branches finish',async t=>{
  const {dir,report}=await run(t,false)
  assert.equal(report.peakWorkers,2)
  assert.deepEqual(report.counters,{reachability:1,split:1,supervisor:1})
  assert.deepEqual((await readdir(dir)).sort(),['candidate.json','reachability-1','split-1','supervisor-1'])
  const review=report.events.find(e=>e.role==='supervisor'&&e.type==='dispatched')
  assert.ok(report.events.filter(e=>e.type==='received'&&e.role!=='supervisor').every(e=>e.seq<review.seq))
  const branches=[report.evidence.reachability,report.evidence.split]
  assert.ok(branches.every(x=>x.receipt.pid!==process.pid))
  assert.notEqual(branches[0].receipt.pid,branches[1].receipt.pid)
  assert.equal(report.evidence.supervisor.receipt.evidence.releasedOriginalStock,true)
  assert.deepEqual(report.evidence.supervisor.receipt.evidence.dependencyDigests,branches.map(x=>x.digest))
  assert.equal(report.approvalGranted,false)
  assert.equal(report.externalGatesChanged,false)
  assert.deepEqual(JSON.parse(await readFile(join(dir,'candidate.json'),'utf8')),report)
})
test('independent supervisor returns only split branch for rework; real stale receipt rejected',async t=>{
  const {dir,report}=await run(t,true)
  assert.deepEqual(report.counters,{reachability:1,split:2,supervisor:2})
  const stale=JSON.parse(await readFile(join(dir,'split-1','receipt.json'),'utf8'))
  assert.ok(report.events.some(e=>e.type==='late_receipt_rejected'&&e.attempt===stale.attempt))
  assert.equal(currentP06Receipt(stale,report.evidence.split.receipt),false)
  assert.equal(currentP06Receipt({...report.evidence.split.receipt,parentAttempt:2},report.evidence.split.receipt),false)
  assert.equal(report.evidence.split.receipt.attempt,2)
  assert.equal(report.evidence.supervisor.receipt.attempt,2)
  assert.equal(report.verdict,'candidate_ready')
  assert.equal(report.approvalGranted,false)
})
