import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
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

test('all roles import exact archived source bytes, not the live path; wrong source pin cannot run',async t=>{
  const out=await mkdtemp(join(tmpdir(),'bh-p06-frozen-test-'))
  t.after(()=>rm(out,{force:true,recursive:true}))
  const live=await readFile(new URL('../commerce-rehearsal/warehouse-promise.mjs',import.meta.url),'utf8')
  const warehouseSource=live+'\n// unique archive byte sequence for the test\n'
  const warehouseSha256=createHash('sha256').update(warehouseSource).digest('hex')
  const build='d'.repeat(64)
  const result=await runP06Supervision({out,frozenCandidate:{build,warehouseSource,warehouseSha256}})
  assert.equal(result.report.sourceDigest,warehouseSha256)
  assert.equal(result.report.candidateBuild,build)
  for(const role of ['reachability','split','supervisor']){
    assert.equal(await readFile(join(result.dir,role+'-1','warehouse-promise.mjs'),'utf8'),warehouseSource)
    assert.equal(result.report.evidence[role].receipt.candidateBuild,build)
  }
  await assert.rejects(runP06Supervision({out,frozenCandidate:{build,warehouseSource,warehouseSha256:'e'.repeat(64)}}),
    /源码与冻结制品清单不一致/)
})
