import test from 'node:test'
import assert from 'node:assert/strict'
import {archivedDialogue,mergeScheduledRows,scheduledMessages} from '../src/components/scheduledConversation.js'
import {sessionRows} from '../src/workflows/run/sessionActivity.js'

test('SSE update replaces the same message, preserves its tool fold and never copies raw tool parameters',()=>{
 const initial=mergeScheduledRows([],[
   {id:'ask',role:'user',text:'请核对',time:1880784000000},
   {id:'r',role:'agent',tools:'read:running\nread\ninput: never-render-this'},
 ])
 assert.equal(scheduledMessages(initial)[1].text,'查阅文件中')
 const first=sessionRows(scheduledMessages(initial))
 const next=mergeScheduledRows(initial,[{id:'r',role:'agent',text:'**完成**',tools:'read:completed, bash:error\noutput: never-render-this'}])
 const result=scheduledMessages(next)
 assert.deepEqual(result.map(m=>m.text),['请核对','查阅文件完成','执行命令失败','**完成**'])
 assert.ok(!JSON.stringify(next).includes('never-render-this'))
 assert.equal(sessionRows(result,first)[1].anchor,first[1].anchor)
 assert.equal(mergeScheduledRows(next,[{id:'r',role:'agent',text:'**完成**',tools:'read:completed, bash:error\nother hidden evidence'}]),next)
})

test('dated acceptance archive preserves role and Markdown without splitting a heading-shaped line in a code fence',()=>{
 const raw='[2026-12-18 20:39:00] [执行 Agent]\r\n## 已提交\r\n```txt\r\n[2026-12-18 20:50:00] [示例]\r\n```\r\n[2026-12-18 20:40:00] [待用户] 需人工核查\r\n'
 const archive=archivedDialogue(raw)
 assert.equal(archive.raw,raw)
 assert.equal(archive.messages.length,2)
 assert.equal(archive.messages[0].atLabel,'2026-12-18 20:39:00')
 assert.match(archive.messages[0].text,/## 已提交[\s\S]+\[示例\]/)
 assert.equal(archive.messages[1].role,'system')
 assert.equal(archive.messages[1].text,'需人工核查')
})

test('unstructured historical text remains unchanged and is not fabricated as a session message',()=>{
 const raw='未知旧版归档\n[2026-12-18 20:39:00] [融融]\n不要吞掉文件头'
 assert.deepEqual(archivedDialogue(raw),{raw,messages:[]})
})
