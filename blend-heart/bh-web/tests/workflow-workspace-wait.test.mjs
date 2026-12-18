import test from 'node:test'
import assert from 'node:assert/strict'
import {workspaceWait} from '../src/workflows/run/workspaceWait.js'
import {actionTitle} from '../src/workflows/run/commands.js'

test('public workspace waiting reasons distinguish global uncertain scope from a normal busy worktree',()=>{
 const known='工作区正在写入，等待前一项完成'
 const unknown='历史写入范围待核实，暂停新写入；读取不受影响'
 assert.equal(workspaceWait({status:'blocked',reason:known}),'busy')
 assert.equal(workspaceWait({status:'blocked',reason:unknown}),'unknown')
 assert.equal(workspaceWait({status:'running',reason:unknown}),'')
 assert.equal(workspaceWait({status:'blocked',reason:'等待验收'}),'')
 assert.equal(actionTitle('tick',{status:'blocked'}),'重新检查并尝试启动')
})
