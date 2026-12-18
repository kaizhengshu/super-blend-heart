import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {installConsole} from './helpers/isolated-console.mjs'

async function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'bh-pack-binding-'))
  const {root,home}=installConsole(dir)
  const before={...process.env}
  const options={BH_CONFIG_HOME:home,BLEND_HEART_USER_CONFIG:home,SUPERAGENT_STATE_DIR:join(root,'control/superagent'),BH_BATCH_STUB:'1'}
  Object.assign(process.env,options)
  t.after(()=>{
    for(const key in options)if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key]
    rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  const load=p=>import(pathToFileURL(join(root,p)))
  const {createBhAdapter}=await load('tools/bh-console-api/workflows/adapter.mjs')
  const {workspaceLeaseOf}=await load('agentic-workflow/workflow/domain/admission.mjs')
  const topics=await load('.opencode/lib/bh-topic-contract-lib.js')
  const batch=await load('.opencode/lib/bh-batch-runs-lib.js')
  const repo=join(dir,'orders')
  mkdirSync(repo)
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{windowsHide:true,stdio:'pipe'})
  git('init','-b','codex/a')
  git('-c','user.name=BH Lab','-c','user.email=lab@example.invalid','commit','--allow-empty','-m','fixture')
  writeFileSync(join(home,'project_map.md'),'| 系统 | 路径 | 探索指南 |\n|---|---|---|\n| orders | '+repo+' | - |\n| absent | '+join(dir,'absent')+' | - |\n')
  const started=[]
  const provider={available:()=>true,execute:data=>started.push(data.job.topicId),name:'controlled',designGate:true}
  const create=()=>createBhAdapter(root,provider)
  const node={id:'api',kind:'pack',name:'订单研发',packId:'mattpocock',prompt:'核对订单字段',writes:true,systemId:'orders',requires:['git','projects']}
  const run={id:'wf-'+'b'.repeat(32),revision:1,template:{name:'出库',steps:[{nodes:[node,{...node,id:'stock',systemId:'absent'}]}]},inputs:{systemIds:['orders','absent']}}
  const binding={key:'1'.repeat(64),nodeId:node.id,attempt:1,inputDigest:'x',phase:'design'}
  const data={run,node,binding,state:{attempt:1,history:[],phase:'design'}}
  function withIntent(adapter,attempt=data){
    const holder={...attempt.state,binding:attempt.binding}
    const workspaceLease=workspaceLeaseOf({...attempt.run,nodes:{[node.id]:holder}},attempt.node,
      {physicalWriteLeases:true,checks:adapter.checks(attempt.run)})
    assert.ok(workspaceLease,'测试须提供真实已保存的写入租约模型')
    return {...attempt,state:{...holder,execution:{key:attempt.binding.key,stage:'intent',workspaceLease}}}
  }
  const owner={missionId:run.id,nodeId:node.id}
  const init=workflow=>topics.initTopic(root,{pack_id:node.packId,topic:'流程 订单研发',system_ids:['orders'],workflow})
  return {root,batch,create,data,withIntent,owner,init,git,started,topics}
}

test('04/13 · 开题后尚未登记跑次时重启，按原归属找回，多次核实始终只开一题',async t=>{
  const {root,batch,create,data,withIntent,owner,init,started,topics}=await fixture(t)
  const earlier=init(owner)
  const other=init({...owner,nodeId:'stock'})
  const adapter=create()
  assert.equal(adapter.lookup(data)?.topicId,earlier.task_id)
  assert.equal(adapter.lookup(data)?.runId,undefined)
  assert.throws(()=>adapter.start(data),/工作树登记/)
  const intent=withIntent(adapter)
  assert.throws(()=>adapter.start({...intent,execution:{topicId:other.task_id}}),/归属|不一致/)
  const exec=adapter.start(intent)
  assert.equal(exec.topicId,earlier.task_id)
  assert.equal(create().lookup(data)?.runId,exec.runId)
  assert.deepEqual(started,[earlier.task_id])
  assert.equal(topics.listTopicsNewestFirst(root).length,2)
  assert.equal(batch.listRuns(root).length,1)
  init(owner)
  assert.throws(()=>adapter.start(withIntent(adapter,{...data,binding:{...data.binding,key:'2'.repeat(64)}})),/多|重复/)
})

test('08/13 · 按分支检查环境，设计后更换业务仓分支不允许接续，执行中切换也不能签收',async t=>{
  const {root,batch,create,data,withIntent,git,started}=await fixture(t)
  const adapter=create()
  const {missingCheck}=await import('../workflow/domain/admission.mjs')
  const ctx={checks:adapter.checks(data.run)}
  assert.equal(missingCheck(data.node,ctx),undefined)
  assert.ok(missingCheck(data.run.template.steps[0].nodes[1],ctx))
  const original=withIntent(adapter)
  const exec=adapter.start(original)
  assert.equal(exec.branch,'codex/a')
  batch.patchRun(root,exec.runId,{status:'success',workflowReport:{outcome:'pass'}})
  git('switch','-c','codex/b')
  const next={...data,binding:{...data.binding,key:'c'.repeat(64),attempt:2,phase:'implement'},
    execution:{topicId:exec.topicId,sessionId:'ses_owned',git:exec.git,branch:exec.branch},state:{attempt:2,phase:'implement'}}
  assert.throws(()=>adapter.start(withIntent(adapter,next)),/分支/)
  const drift=adapter.inspect({...data,execution:{...exec,workspaceLease:original.state.execution.workspaceLease}})
  assert.equal(drift.status,'failed')
  assert.match(drift.error,/分支/)
  assert.equal(started.length,1)
  git('switch','codex/a')
  const restored=adapter.start(withIntent(adapter,next))
  assert.equal(restored.branch,'codex/a')
  assert.deepEqual(started,[exec.topicId,exec.topicId])
})

test('按题目基线归集二十份新增文件，重名不合并，不发送未指定资料',async t=>{
  const {root,owner,init}=await fixture(t)
  const {topicBaseline,topicChanges}=await import('../../tools/bh-console-api/workflows/topic-evidence.mjs')
  const {buildTopicFileTrees}=await import('../../.opencode/lib/bh-topic-artifacts-lib.js')
  const task=init(owner).task_id
  const dir=buildTopicFileTrees(root,task).topicRoot.abs
  writeFileSync(join(dir,'old.md'),'旧材料')
  const base=topicBaseline(root,task)
  for(let i=0;i<20;i++){
    mkdirSync(join(dir,'case-'+i))
    writeFileSync(join(dir,'case-'+i,'测试报告.md'),'相同正文\n')
  }
  writeFileSync(join(dir,'.secret.md'),'不采集')
  const {entries}=topicChanges(root,task,base)
  assert.equal(entries.length,20)
  assert.equal(new Set(entries.map(e=>e.name)).size,20)
  assert.equal(new Set(entries.map(e=>e.digest)).size,1)
  assert.ok(entries.every(e=>e.content==='相同正文\n'))
  const {nodeDependencies}=await import('../workflow/domain/dependencies.mjs')
  const artifacts=entries.map(({name,digest})=>({name,digest,origin:'topic',relativePath:name}))
  const from={id:'source',kind:'pack',sharedFiles:[entries[0].name]}
  const run={template:{steps:[{nodes:[from]},{nodes:[{id:'next'}]}]},conflicts:[],nodes:{source:{status:'done',receipt:{artifacts}},next:{}}}
  assert.deepEqual(nodeDependencies(run,'next')[0].artifacts,[artifacts[0]])
  const {createDelivery}=await import('../workflow/delivery.mjs')
  const delivery=createDelivery(join(root,'output'),{})
  Object.assign(run,{id:'mixed',inputs:{requestId:'req'}})
  const bytes=Buffer.from([0,39,250,7])
  writeFileSync(join(dir,'example.pdf'),bytes)
  writeFileSync(join(dir,'large.txt'),'a'.repeat(1100000))
  writeFileSync(join(dir,'credentials.json'),'secret')
  const mixed=topicChanges(root,task,base,(name,b)=>delivery.retainAttachment(run,name,b))
  assert.equal(mixed.entries.length,22)
  const binding={key:'one'},execution={runId:'run',jobId:'job'}
  const state=run.nodes.source={binding,execution,id:'source',history:[],attempt:1}
  state.receipt=delivery.receive(run,state,{...execution,report:{bindingKey:'one',completed:true,outcome:'pass',summary:'交付',documents:[{name:'报告.md',content:'交付二十份测试报告和两份附件，编号已核对。'}],topicDocuments:mixed.entries}})
  run.nodes.next={history:[]}
  from.name='产物'
  const docs=state.receipt.artifacts
  const pos=docs.findIndex(d=>d.relativePath==='example.pdf')
  const ref=docs[pos]
  assert.equal(ref.byteSize,4)
  const location=delivery.locate(run,ref.digest,['source',1,'',ref.digest,pos].join(':'))
  assert.deepEqual(readFileSync(location),bytes)
  assert.throws(()=>delivery.locate(run,ref.digest,'invalid'),/未找到/)
  const same=docs.map((d,i)=>d.digest===entries[0].digest?delivery.locate(run,d.digest,['source',1,'',d.digest,i].join(':')):null).filter(Boolean)
  assert.equal(new Set(same).size,20)
})
