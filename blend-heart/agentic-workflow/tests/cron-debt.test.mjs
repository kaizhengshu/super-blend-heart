import {claimLocal} from '../../.opencode/lib/bh-local-owner.js'
import {spawnSync} from 'node:child_process'
import {canRedispatch} from '../../.opencode/lib/bh-retry-policy.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {cronDebt} from '../../.opencode/lib/bh-cron-backlog.js'
import {schedulerTick} from '../../.opencode/lib/bh-batch-scheduler-lib.js'
import {writeJobsDoc,listJobs} from '../../.opencode/lib/bh-batch-jobs-lib.js'
import {patchRun} from '../../.opencode/lib/bh-batch-runs-lib.js'
import {boundFinal} from '../../tools/bh-batch-runner/native-turn.mjs'

test('正常结束只能归属于本次派工',()=>{
  const turn={finish:'stop',completed:10,text:'[]',userCreated:9}
  const messages=[{info:{role:'user',id:'1'},parts:[{type:'text',text:'BH 跑次 a'}]},
    {info:{role:'assistant',parentID:'1',time:{completed:10}}}]
  assert.equal(boundFinal(messages,turn,'a'),true)
  assert.equal(boundFinal(messages,turn,'b'),false)
  assert.equal(boundFinal(messages,{...turn,finish:'tool-calls'},'a'),false)
  assert.equal(boundFinal([...messages,messages[0]],turn,'a'),false)
})

test('配置变更前两期逐次补跑，变更后两期只取最新，保留四个原定时间',()=>{
  let pending
  const old={catchUp:'all',prompt:'A'},current={catchUp:'latest',prompt:'B'}
  for(const [minute,job] of [old,old,current,current].entries()){
    const debt=cronDebt(job,pending,true,new Date(2026,11,17,10,minute))
    pending=JSON.parse(JSON.stringify(debt.after({started:false,reason:'skipped_overlap'})))
  }
  for(const [i,label] of ['A','A','B'].entries()){
    const debt=cronDebt(current,pending,false)
    assert.equal(debt.request.prompt,label)
    assert.equal(debt.request.historical,i<2)
    assert.equal(new Date(debt.request.occurrence.at).getMinutes(),[0,1,3][i])
    if(i===2)assert.equal(new Date(debt.request.occurrence.replaced[0]).getMinutes(),2)
    pending=debt.after({started:true})
  }
  assert.equal(pending,null)
  assert.equal(cronDebt({},null,true,new Date()).after({started:false,reason:'skipped_overlap'}),null)
})

test('调度跨分钟恢复冲突积压，同一分钟不会重复算入',async t=>{
  const root=mkdtempSync(join(tmpdir(),'cron-debt-'))
  const old=process.env.BH_BATCH_STUB
  process.env.BH_BATCH_STUB='1'
  t.after(()=>{if(old===undefined)delete process.env.BH_BATCH_STUB;else process.env.BH_BATCH_STUB=old;rmSync(root,{recursive:true,force:true})})
  writeJobsDoc(root,{jobs:[{id:'debt',kind:'script',name:'测试',prompt:'检查',schedule:'0,1,2 * * * *',catchUp:'all',enabled:true}]})
  assert.equal(listJobs(root)[0].catchUp,'all')
  const tick=async minute=>(await schedulerTick(root,{now:new Date(2026,11,17,10,minute)})).startedRuns
  const [first]=await tick(0)
  assert.ok(first)
  for(const minute of [1,1,2])assert.equal((await tick(minute)).length,0)
  patchRun(root,first.id,{status:'success'})
  for(const minute of [3,4]){
    const [next]=await tick(minute)
    assert.ok(next)
    patchRun(root,next.id,{status:'success'})
  }
  assert.equal((await tick(5)).length,0)
})

test('仅允许确认未到达执行边界的技术失败整单重派',()=>{
  const run={status:'opencode_disconnected',dispatchPolicy:2}
  assert.equal(canRedispatch(run,{}),true)
  for(const patch of [{sessionId:'ses'},{effectBoundary:'script'},{dispatchPolicy:undefined},
    {status:'supervisor_rejected'},{status:'cancelled'},{status:'success'},{workflow:{}}])
    assert.equal(canRedispatch({...run,...patch},{}),false)
})

test('并发持有者不能抢占，持有进程退出后恢复，旧令牌不能释放新锁',t=>{
  const root=mkdtempSync(join(tmpdir(),'owner-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const path=join(root,'lock')
  const module=new URL('../../.opencode/lib/bh-local-owner.js',import.meta.url)
  const child=spawnSync(process.execPath,['--input-type=module','-e',
    'import {claimLocal} from '+JSON.stringify(module.href)+';if(!claimLocal('+JSON.stringify(path)+'))process.exitCode=1'])
  assert.equal(child.status,0)
  const first=claimLocal(path)
  assert.ok(first)
  assert.equal(claimLocal(path),null)
  first()
  const next=claimLocal(path)
  assert.ok(next)
  first()
  assert.equal(claimLocal(path),null)
  next()
})

test('上期等待验收按依赖决定是否积压，解除后仅补一次',async t=>{
  const old=process.env.BH_BATCH_STUB
  process.env.BH_BATCH_STUB='1'
  t.after(()=>{if(old===undefined)delete process.env.BH_BATCH_STUB;else process.env.BH_BATCH_STUB=old})
  for(const dependsOnPrevious of [true,false]){
    const root=mkdtempSync(join(tmpdir(),'bh-period-'))
    t.after(()=>rmSync(root,{recursive:true,force:true}))
    writeJobsDoc(root,{jobs:[{id:'period',kind:'script',name:'周期',prompt:'检查',schedule:'0,1 * * * *',catchUp:'all',enabled:true,dependsOnPrevious}]})
    assert.equal(listJobs(root)[0].dependsOnPrevious,dependsOnPrevious)
    const tick=async m=>(await schedulerTick(root,{now:new Date(2026,11,17,10,m)})).startedRuns
    const [first]=await tick(0)
    patchRun(root,first.id,{status:'pending_supervisor'})
    assert.equal((await tick(1)).length,dependsOnPrevious?0:1)
    patchRun(root,first.id,{status:'success'})
    assert.equal((await tick(2)).length,dependsOnPrevious?1:0)
    assert.equal((await tick(3)).length,0)
  }
})

test('旧持有者恢复后不能通过检查或释放新持有者',t=>{
  const root=mkdtempSync(join(tmpdir(),'lease-guard-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const path=join(root,'owner')
  const previous=claimLocal(path)
  previous.assertCurrent()
  previous()
  const next=claimLocal(path)
  assert.throws(()=>previous.assertCurrent(),/转移/)
  previous()
  next.assertCurrent()
  next()
})
