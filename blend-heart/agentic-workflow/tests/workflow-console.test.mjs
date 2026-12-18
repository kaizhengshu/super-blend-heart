import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from './helpers/isolated-console.mjs'

export async function launch(api,id='05-verify-input',inputs={},key='order-a'){
  const tpl=(await api('/catalog')).templates.find(t=>t.id===id)
  const body={source:tpl.source,templateId:tpl.id,digest:tpl.digest,inputs:{requirement:'库存盘点',...inputs}}
  const {token}=await api('/preview',body)
  const args={...body,token,requestKey:key}
  const [a,b]=await Promise.all([api('/runs',args),api('/runs',args)])
  assert.equal(a.run.id,b.run.id)
  return a.run
}
test('04 · 真实隔离控制台验证 BH 跑次、交付索引、双击、重启与模块关闭',async t=>{
  const {dir,root,home,api,http,reboot}=await isolatedConsole(t)
  writeFileSync(join(home,'project_map.md'),'| 系统 | 路径 | 探索指南 |\n|---|---|---|\n| order-api | '+dir+' | - |\n')
  const catalog=await api('/catalog')
  assert.deepEqual(catalog.systems.map(s=>s.id),['order-api'])
  assert.ok(catalog.scripts.some(s=>s.id==='input-index'))
  const start=await launch(api,undefined,{systemIds:['order-api']})
  const path='/runs/'+start.id
  const {run}=await api(path+'/tick',{})
  const state=run.nodes.inputs
  assert.equal(run.status,'done',JSON.stringify(state))
  const {execution:{runId,jobId},receipt}=state
  const {run:actual}=await http('/api/v1/batch/runs/'+runId)
  assert.equal(actual.jobId,jobId)
  assert.equal(actual.status,'success')
  assert.equal(actual.workflow.bindingKey,state.binding.key)
  const artifact=await api(path+'/artifacts/'+receipt.artifacts[0].digest)
  assert.match(artifact.content,/order-api/)
  const index=join(dir,'bh-output',run.inputs.requestId,'runs',run.id,'manifest.json')
  assert.ok(existsSync(index))
  assert.equal(JSON.parse(readFileSync(index,'utf8')).nodes[0].artifacts[0].digest,receipt.artifacts[0].digest)
  const again=await reboot()
  assert.equal((await again.api(path+'/tick',{})).run.revision,run.revision)
  assert.equal((await again.api('/runs')).runs.length,1)
  assert.equal((await again.http('/api/v1/batch/runs?jobId='+jobId)).runs.length,1)
  await again.api('/runs',{},403,{Origin:'https://example.invalid'})
  const off=await reboot({env:{SUPERAGENT_ENABLED:'0'}})
  assert.equal((await off.api('/catalog',null,404)).error,'workflow_disabled')
  assert.ok(await off.http('/api/v1/batch/jobs'))
})
