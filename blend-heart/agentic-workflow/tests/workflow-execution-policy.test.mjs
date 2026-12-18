import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {isolatedConsole} from './helpers/isolated-console.mjs'
import {executionPolicy,executionResult} from '../../tools/bh-batch-runner/execution-policy.mjs'
import {composeExecutionSystem} from '../../tools/bh-batch-runner/opencode.mjs'
import {nodeSystem} from '../../tools/bh-console-api/workflows/provider.mjs'

test('公共规范只加载一次，定时与立即节点使用同一版本，普通任务专属规则隔离', async t=>{
 const {root,url}=await isolatedConsole(t)
 const path=url+'/api/v1/batch/execution-standards'
 const put=(content)=>fetch(path+'/common',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({content})})
 const custom='保留已有自定义 batch_completion'
 writeFileSync(join(root,'control/batch/execution-standards.md'),custom)
 assert.equal((await put('错误引用 BH_RESULT')).status,400)
 assert.equal((await put('共用规范甲')).status,200)
 const locked=executionPolicy(root,'node')
 const batch=composeExecutionSystem(root)
 const now=nodeSystem(root,{},locked)
 for(const prompt of [batch,now]){
   assert.equal(prompt.split('共用规范甲').length,2)
   assert.equal(prompt.split('【批跑运行纪律】').length,2)
 }
 assert.match(batch,/batch_completion/)
 assert.doesNotMatch(batch,/BH_RESULT/)
 assert.match(now,/BH_RESULT/)
 assert.doesNotMatch(now,/batch_completion/)
 assert.equal((await put('共用规范乙')).status,200)
 assert.equal(nodeSystem(root,{window:'20:00-08:00'},locked),now)
 assert.match(nodeSystem(root,{}),/共用规范乙/)
 assert.equal((await (await fetch(path)).json()).content,custom)
})

test('执行结果保留业务差异，缺环境不可冒充验收通过',()=>{
 const a=executionResult('batch',{completed:true,blocked_reason:'缺 JDK'})
 const b=executionResult('node',{outcome:'question',blockedReason:'缺 JDK',openQuestion:'可安装吗？'})
 assert.equal(a.blockedReason,b.blockedReason)
 assert.equal(a.outcome,'completed')
 assert.equal(b.outcome,'question')
 assert.equal(b.openQuestion,'可安装吗？')
})
