import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

// Use the same HTTP commands as the BH UI, not domain-state injection. Only run with the local fixture.
export async function runMallLoop({scenario,backend,work,update,reboot}){
  const limitOnly=scenario==='mall-loop-limit'
  const wrap=(...nodes)=>({nodes})
  const tool=(id,name,scriptId,expected)=>({id,name,kind:'script',scriptId,expected})
  const human=(id,name,checklist)=>({id,name,kind:'human',checklist})
  const prompt=(id,name,text,expected,extra={})=>({id,name,kind:'prompt',prompt:text,expected,systemId:'mall',...extra})
  const design=human('design-sign','方案人工审批',['核对新旧封顶以及金钱精度'])
  const release=human('release-sign','发布前人工审批',['首轮缺陷已修复，复测报告通过','仅限隔离演练归档，不是生产发布'])
  const reportKey='qa.verdict'
  const archive={...tool('archive','归档交付证据','delivery','交付证据.md'),
    inputRefs:[{type:'artifact',nodeId:'qa',key:reportKey,kind:'report'}]}
  const template={name:'商城优惠券 · 测试返工与双审批',steps:[
    wrap(tool('intake','需求资料索引','input-index','需求资料索引.md')),
    wrap(design),
    wrap(tool('api','接口资料核对','input-index','接口资料核对.md'),prompt('case','设计测试用例','BH_LOOP_PLAN 列出门槛、封顶和过期用例。','测试设计.md')),
    wrap(prompt('repair','缺陷修复','BH_LOOP_FIX 在隔离商城应用已审核的演练补丁。','修复报告.md',{repairOnly:true})),
    wrap(prompt('qa','单测与循环复验','BH_LOOP_QA 执行商城自动测试。','商城复验报告.md',{loop:{target:'repair',limit:limitOnly?1:3,mode:'manual'},artifactOutputs:[{key:reportKey,kind:'report',relativePath:'商城复验报告.md'}]})),
    wrap(release),
    wrap(archive)
  ]}
  const saved=(await backend.api('/templates',{template})).template
  const start={source:saved.source||'personal',templateId:saved.id,digest:saved.digest,inputs:{
    requirement:'商城优惠券：结算满 50 元打九折，抵扣上限从 10 元调至 15 元。初验、返工和复测完成后，人工批准归档。',
    systemIds:['mall']
  }}
  const {token}=await backend.api('/preview',start)
  let {run}=await backend.api('/runs',{...start,token,requestKey:'engineering-lab-'+randomUUID()})
  const path='/runs/'+run.id
  const command=(type,nodeId,extra={},status=200,revision=run.revision)=>
    backend.api(path+'/commands',{type,nodeId,revision,...extra},status)
  const wait=async(label,condition)=>{
    for(let i=0;i<240;i++){
      ;({run}=await backend.api(path))
      if(condition(run.nodes,run))return
      const failed=Object.values(run.nodes).find(n=>n.status==='failed')
      if(failed)throw Error(label+': '+failed.id+' '+failed.reason)
      await backend.api(path+'/tick',{})
      await delay(400)
    }
    throw Error('等待超时：'+label+' '+Object.values(run.nodes).map(n=>[n.id,n.status,n.review,n.reason].join(':')).join('|'))
  }
  const snapshot=name=>writeFileSync(join(work,name+'.json'),JSON.stringify(run,null,2)+'\n')
  const unstarted=node=>{assert.equal(node.attempt,0);assert.equal(node.execution,undefined)}
  const final=async status=>{
    snapshot('bh-run')
    const modelEvents=readFileSync(join(work,'model.log'),'utf8').split('\n').filter(Boolean).map(row=>JSON.parse(row))
    const tests=modelEvents.filter(e=>e.kind==='qa'&&Number.isInteger(e.status)).map(({status,tally,failureCount})=>({status,passed:tally,failed:failureCount}))
    assert.deepEqual(tests,limitOnly?[{status:1,passed:4,failed:1}]:[{status:1,passed:4,failed:1},{status:0,passed:5,failed:0}])
    assert.equal(modelEvents.filter(e=>e.kind==='fix').length,limitOnly?0:1)
    const result={status,runId:run.id,round:run.nodes.qa.round,repairs:run.nodes.repair.attempt,tests,
      designApproved:run.nodes[design.id].status==='done',releaseApproved:run.nodes[release.id].status==='done',
      archive:run.nodes.archive.status,restartWhileWaiting:!limitOnly,
      publishedAttempt:run.nodes.qa.publishedArtifacts?.find(row=>row.artifactKey===reportKey)?.sourceAttempt??null}
    if(!limitOnly){
      const {content}=await backend.api(path+'/report')
      writeFileSync(join(work,'bh-run-report.md'),content)
    }
    update(result)
    return result
  }
  update({runId:run.id,route:'/flows/instances/'+run.id+'?tab=outputs'})
  await wait('方案审批',n=>n[design.id].review==='human')
  unstarted(run.nodes.case)
  snapshot('before-design-approval')
  await command('approve',design.id,{checked:design.checklist,note:'验收操作员：核对 15 元上限和分为金额单位。'})
  await wait('初验失败后的人工关卡',n=>n.qa.review===(limitOnly?'limit':'selection'))
  assert.equal(run.nodes.qa.round,1)
  unstarted(run.nodes.repair)
  unstarted(run.nodes[release.id])
  unstarted(run.nodes.archive)
  assert.ok(!run.nodes.qa.publishedArtifacts?.length,'失败报告只留在验收记录，不发布给下游')
  snapshot('first-test-failure')
  if(limitOnly){
    assert.ok(run.controls.nodes.qa.includes('extend'))
    assert.ok(!run.controls.nodes.qa.includes('select'))
    return final('blocked-at-round-limit')
  }

  const revision=run.revision
  const candidates=run.nodes.qa.candidates
  assert.deepEqual(candidates,['repair'])
  backend=await reboot()
  await wait('重启后仍在等待选返工范围',n=>n.qa.review==='selection')
  assert.equal(run.revision,revision)
  assert.deepEqual(run.nodes.qa.candidates,candidates)
  unstarted(run.nodes.repair)
  await command('select','qa',{selected:['repair'],note:'只退回折扣封顶修复，后续使用同一组用例。'})
  await wait('复验通过，等待归档审批',n=>n[release.id].review==='human')
  assert.equal(run.nodes.repair.attempt,1)
  assert.equal(run.nodes.case.attempt,1)
  assert.equal(run.nodes.qa.round,2)
  assert.equal(run.nodes.qa.attempt,2)
  assert.equal(run.nodes.qa.history[0].receipt.outcome,'reject')
  assert.equal(run.nodes.qa.receipt.outcome,'pass')
  unstarted(run.nodes.archive)
  await command('approve',release.id,{checked:release.checklist},409,revision)
  ;({run}=await backend.api(path))
  assert.equal(run.nodes[release.id].review,'human')
  unstarted(run.nodes.archive)
  const published=run.nodes.qa.publishedArtifacts?.find(row=>row.artifactKey===reportKey)
  assert.equal(published?.sourceAttempt,2)
  snapshot('before-release-approval')
  await command('approve',release.id,{checked:release.checklist,note:'验收操作员：复测通过，仅批准隔离归档。'})
  await wait('归档完成',(n,r)=>r.status==='done')
  assert.equal(run.nodes.archive.status,'done')
  assert.equal(run.nodes.archive.attempt,1)
  const bound=run.nodes.archive.boundInputs?.flatMap(row=>row.artifacts).find(row=>row.artifactKey===reportKey)
  assert.equal(bound?.digest,published.digest)
  assert.equal(bound?.sourceAttempt,2)
  assert.match(run.nodes[design.id].approval.note,/15 元/)
  assert.match(run.nodes[release.id].approval.note,/隔离归档/)
  return final('done')
}
