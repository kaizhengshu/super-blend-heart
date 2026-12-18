/** Deterministic local worker roles, not model calls; no BH approvals or dispatch tools. */
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs,promisify} from 'node:util'

const shell=promisify(execFile)
const script=fileURLToPath(import.meta.url)
const source=new URL('../commerce-rehearsal/warehouse-promise.mjs',import.meta.url)
const digest=data=>createHash('sha256').update(data).digest('hex')
const checksum=record=>digest(JSON.stringify(record))
const roles=['reachability','split','supervisor']
const hex=/^[a-f0-9]{64}$/
const json=(dir,name,document)=>writeFile(join(dir,name),JSON.stringify(document,null,2)+'\n',{flag:'wx',mode:0o600})
const scope=['awardedRole','attempt','runId','parentNode','parentAttempt','sourceDigest','candidateBuild']
const linkage=(envelope,expected)=>scope.every(key=>Object.is(envelope?.[key],expected[key]))

async function worker(){
  const expected=JSON.parse(await readFile('dispatch.json','utf8'))
  assert.ok(roles.includes(expected.awardedRole)&&[1,2].includes(expected.attempt)&&hex.test(expected.sourceDigest))
  const frozen=join(process.cwd(),'warehouse-promise.mjs')
  assert.equal(digest(await readFile(frozen)),expected.sourceDigest,'候选源码版本已变化')
  assert.ok(expected.candidateBuild===null||hex.test(expected.candidateBuild))
  const {createWarehousePromise,regionalSkus}=await import(pathToFileURL(frozen).href)
  const items=()=>[{sku:regionalSkus.keyboard,quantity:1},{sku:regionalSkus.mug,quantity:1}]
  const warehouse=createWarehousePromise()
  const runQuote=(city,allowSplit)=>warehouse.quote({city,allowSplit,items:items()})
  let evidence
  if(expected.awardedRole==='reachability'){
    const noPath=runQuote('remote-city',true), noStock=runQuote('south-city',true)
    assert.equal(noPath.code,'REGION_UNCOVERED')
    assert.equal(noStock.code,'REGION_OUT_OF_STOCK')
    evidence={uncovered:noPath.code,reachableButShort:noStock.code,holdCount:warehouse.snapshot().reservations.length}
  }else if(expected.awardedRole==='split'){
    const blocked=runQuote('split-city',false)
    const split=runQuote('split-city',true)
    const single=runQuote('north-city',true)
    assert.equal(blocked.code,'WAREHOUSE_SPLIT_REQUIRED')
    assert.equal(split.plan.packages.length,2)
    assert.equal(single.plan.packages.length,1)
    evidence={splitRequired:blocked.code,splitPlan:split.plan,singlePlan:single.plan,
      statedEtaDays:expected.seedReviewRejection&&expected.attempt===1?split.plan.etaDays-1:split.plan.etaDays}
  }else{
    const [reach,split]=expected.dependencies
    for(const [branch,role] of [[reach,'reachability'],[split,'split']]){
      assert.equal(branch.receipt.awardedRole,role)
      for(const field of scope.slice(2))assert.equal(branch.receipt[field],expected[field])
      assert.equal(branch.digest,checksum(branch.receipt))
    }
    const reachEvidence=reach.receipt.evidence, splitEvidence=split.receipt.evidence
    assert.deepEqual(reachEvidence,{uncovered:'REGION_UNCOVERED',reachableButShort:'REGION_OUT_OF_STOCK',holdCount:0})
    const initial=warehouse.stock()
    const exact=runQuote('split-city',true).plan
    const single=runQuote('north-city',true).plan
    if(splitEvidence.statedEtaDays!==Math.max(...exact.packages.map(p=>p.etaDays))){
      evidence={verdict:'repair',branch:'split',reason:'整单承诺必须采用较晚包裹的 ETA'}
    }else{
      assert.deepEqual(splitEvidence.splitPlan,exact)
      assert.deepEqual(splitEvidence.singlePlan,single)
      assert.equal(splitEvidence.splitRequired,'WAREHOUSE_SPLIT_REQUIRED')
      const held=warehouse.reserve(exact,{id:'orca-p06-1'})
      assert.ok(held.ok)
      const stale=warehouse.reserve({...exact,label:'0'.repeat(64)},{id:'orca-p06-other'})
      assert.equal(stale.code,'WAREHOUSE_PLAN_CHANGED')
      const reopened=createWarehousePromise({snapshot:warehouse.snapshot()})
      assert.ok(reopened.release(held.reservation.id).ok)
      assert.deepEqual(reopened.stock(),initial)
      evidence={verdict:'candidate_ready',splitLabel:exact.label,staleCode:stale.code,releasedOriginalStock:true,
        dependencyDigests:expected.dependencies.map(x=>x.digest)}
    }
  }
  const receipt={...Object.fromEntries(scope.map(key=>[key,expected[key]])),pid:process.pid,evidence}
  await json(process.cwd(),'receipt.json',receipt)
  console.log(checksum(receipt))
}

export function currentP06Receipt(receipt,expected){
  return linkage(receipt,expected)&&Number.isSafeInteger(receipt.pid)&&receipt.pid>0&&!!receipt.evidence
}

export async function runP06Supervision({out=tmpdir(),runId='p06-'+randomUUID(),parentNode='qa-p06',parentAttempt=1,seedReviewRejection=false,frozenCandidate}={}){
  assert.match(runId,/^[a-zA-Z0-9_-]{8,100}$/)
  assert.match(parentNode,/^[a-zA-Z0-9_-]{1,80}$/)
  assert.ok(Number.isSafeInteger(parentAttempt)&&parentAttempt>0&&typeof seedReviewRejection==='boolean')
  const base=resolve(out)
  await mkdir(base,{recursive:true})
  const dir=await mkdtemp(join(base,'p06-supervision-'))
  const sourceBytes=frozenCandidate?Buffer.from(frozenCandidate.warehouseSource,'utf8'):await readFile(source)
  const sourceDigest=digest(sourceBytes)
  const candidateBuild=frozenCandidate?.build??null
  if(frozenCandidate){
    assert.match(candidateBuild,hex,'制品摘要缺失')
    assert.equal(sourceDigest,frozenCandidate.warehouseSha256,'P06 区域源码与冻结制品清单不一致')
  }
  const events=[], counters={reachability:0,split:0,supervisor:0}
  let running=0, peakWorkers=0
  const log=(type,details)=>events.push({seq:events.length+1,type,...details})
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>['PATH','Path','SystemRoot','SYSTEMROOT','TEMP','TMP','TMPDIR'].includes(name)))
  async function dispatch(awardedRole,dependencies=[]){
    const attempt=++counters[awardedRole]
    const expected={awardedRole,attempt,runId,parentNode,parentAttempt,sourceDigest,candidateBuild,seedReviewRejection,dependencies}
    const work=join(dir,awardedRole+'-'+attempt)
    await mkdir(work,{mode:0o700})
    await json(work,'dispatch.json',expected)
    await writeFile(join(work,'warehouse-promise.mjs'),sourceBytes,{flag:'wx',mode:0o600})
    log('dispatched',{role:awardedRole,attempt,dependencyDigests:dependencies.map(d=>d.digest)})
    running++;peakWorkers=Math.max(peakWorkers,running)
    try{
      const {stdout}=await shell(process.execPath,[script,'--fixture-worker'],{cwd:work,env,timeout:10000,maxBuffer:16384,windowsHide:true})
      const receipt=JSON.parse(await readFile(join(work,'receipt.json'),'utf8'))
      const actual=checksum(receipt)
      assert.ok(currentP06Receipt(receipt,expected)&&stdout.trim()===actual,'工作结果与派工身份不一致')
      log('received',{role:awardedRole,attempt,digest:actual,pid:receipt.pid})
      return {digest:actual,receipt}
    } finally {running--}
  }

  const roots=await Promise.allSettled([dispatch('reachability'),dispatch('split')])
  const failure=roots.find(result=>result.status==='rejected')
  if(failure)throw failure.reason
  let [reach,split]=roots.map(x=>x.value)
  let review=await dispatch('supervisor',[reach,split])
  if(review.receipt.evidence.verdict==='repair'){
    assert.equal(review.receipt.evidence.branch,'split','未知返工分支')
    log('targeted_rework',{role:'split',review:review.digest,reason:review.receipt.evidence.reason})
    const old=split
    split=await dispatch('split')
    // Simulate delayed redelivery of the actual first-attempt receipt.
    const staleAccepted=currentP06Receipt(old.receipt,split.receipt)
    assert.equal(staleAccepted,false,'旧跑次结果不可升级为当前候选')
    log('late_receipt_rejected',{role:'split',attempt:old.receipt.attempt,digest:old.digest})
    review=await dispatch('supervisor',[reach,split])
  }
  assert.equal(review.receipt.evidence.verdict,'candidate_ready','在有限返工后仍未取得候选证据')
  const report={mode:'local_deterministic_fixture_workers',verdict:'candidate_ready',approvalGranted:false,
    externalGatesChanged:false,parent:{runId,nodeId:parentNode,attempt:parentAttempt},sourceDigest,candidateBuild,peakWorkers,counters,
    evidence:{supervisor:review,reachability:reach,split},events}
  await json(dir,'candidate.json',report)
  return {dir,report}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    if(process.argv[2]==='--fixture-worker'&&process.argv.length===3)await worker()
    else{
      const {values}=parseArgs({options:{out:{type:'string'},'seed-review-rejection':{type:'boolean'}}})
      const {dir,report}=await runP06Supervision({out:values.out,seedReviewRejection:values['seed-review-rejection']??false})
      console.log(JSON.stringify({dir,verdict:report.verdict,peakWorkers:report.peakWorkers,counters:report.counters,
        approvalGranted:report.approvalGranted,sourceDigest:report.sourceDigest}))
    }
  }catch(error){console.error(error.message);process.exitCode=1}
}
