import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isolatedConsole } from './helpers/isolated-console.mjs'

test('原有任务只以明确归属隔离，普通清理保留编排跑次、题目和追溯入口',async t=>{
  const {root,http,url}=await isolatedConsole(t)
  const lib=name=>import(pathToFileURL(join(root,'.opencode/lib',name+'.js')))
  const batch=await lib('bh-batch-runs-lib')
  const topics=await lib('bh-topic-contract-lib')
  const missionId='wf-'+'a'.repeat(32)
  const owner={missionId,nodeId:'api'}
  const createTopic=extra=>topics.initTopic(root,{pack_id:'mattpocock',topic:'流程 后端开发',...extra})
  const grouped=createTopic({workflow:owner})
  const normal=createTopic({})
  const rows=await http('/api/v1/pack/topics')
  assert.deepEqual(rows.topics.find(x=>x.id===grouped.task_id)?.workflow,owner)
  assert.deepEqual((await http('/api/v1/pack/topics?view=ordinary')).topics.map(x=>x.id),[normal.task_id])
  assert.deepEqual((await http('/api/v1/pack/topics?view=workflow')).topics.map(x=>x.id),[grouped.task_id])
  const spec={jobId:'wf-task-copy',jobName:'流程 后端开发',kind:'workflow',status:'success'}
  const ordinary=batch.createRunRecord(root,spec)
  const groupedRun=batch.createRunRecord(root,{...spec,jobId:'flow-1',trigger:'workflow',workflow:owner,status:'running'})
  assert.deepEqual((await http('/api/v1/batch/runs?view=ordinary')).runs.map(x=>x.id),[ordinary.id])
  assert.deepEqual((await http('/api/v1/batch/runs?view=workflow')).runs.map(x=>x.id),[groupedRun.id])
  assert.equal((await http('/api/v1/batch/runs')).total,2)
  await http('/api/v1/batch/runs/'+groupedRun.id+'/cancel',{},409)
  const remove=async path=>fetch(url+'/api/v1/batch/runs'+path,{method:'DELETE'})
  assert.equal((await remove('/'+groupedRun.id)).status,409)
  assert.equal((await http('/api/v1/batch/runs/batch-delete',{runIds:[groupedRun.id]})).removed,0)
  assert.equal((await (await remove('')).json()).removed,1)
  assert.deepEqual((await http('/api/v1/batch/runs')).runs.map(x=>x.id),[groupedRun.id])
  assert.equal((await http('/api/v1/batch/runs/'+groupedRun.id)).run.status,'running')
  assert.equal((await http('/api/v1/pack/topics/batch-delete',{taskIds:[normal.task_id,grouped.task_id]})).removed,1)
  assert.equal(existsSync(normal.dir),false)
  assert.equal(existsSync(grouped.dir),true)
})


test('消息按实际归属处理，老消息可查，流程审批不走普通提示词；旧实例默认只读',async t=>{
  const {root,http}=await isolatedConsole(t,{env:{SUPERAGENT_ENABLED:''}})
  const pool=await import(pathToFileURL(join(root,'.opencode/lib/bh-notification-pool-lib.js')))
  const ref=pool.writeMessage(root,{title:'待处理',content:'请从节点打开'},{source:{kind:'workflow',id:'run'}})
  const url='/api/v1/notifications/'+ref.id
  for(const op of ['accept','reject','execute','cancel']){
    const err=await http(url+'/'+op,{},409)
    assert.equal(err.error,'workflow_owned')
  }
  const old=pool.writeMessage(root,{title:'待处理',content:'早前确认',metadata:{prompt:'独立提示词'}})
  const {writeFileSync}=await import('node:fs')
  const doc=pool.ensureNotificationStore(root)
  doc.messages.unshift(...Array.from({length:101},(_,i)=>({...ref.message,id:'n-'+i,createdAt:'2028-03-01T12:34:56Z'})))
  writeFileSync(join(root,pool.NOTIFICATIONS_REL),JSON.stringify(doc))
  const oldUrl='/api/v1/notifications/'+old.id
  assert.equal((await http(oldUrl)).id,old.id)
  assert.equal((await http(oldUrl+'/reject',{})).message.metadata.execution.state,'rejected')
  assert.ok((await http('/api/v1/superagent/templates')).templates.length>0)
  assert.deepEqual((await http('/api/v1/superagent/missions')).missions,[])
  await http('/api/v1/superagent/missions',{},404)
})
