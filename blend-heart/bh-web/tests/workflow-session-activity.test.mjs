import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeMessages,createConversations} from '../src/workflows/run/conversations.js'
import {sessionRows,isLiveActivity,activityOpen,toggleActivity} from '../src/workflows/run/sessionActivity.js'

const tool=(id,text='读文件完成')=>({id,role:'assistant',activity:true,text})
const msg=(id,text,role='assistant')=>({id,text,role})

test('adjacent tool-only rows group; narration and final replies stay visible and ordered',()=>{
 const rows=sessionRows([
   msg('u','开始','user'),tool('1'),tool('2'),msg('m','分析结论'),tool('3'),msg('f','最终交付'),
 ])
 assert.deepEqual(rows.map(r=>r.activity?r.messages.map(m=>m.id):r.message.text),
   ['开始',['1','2'],'分析结论',['3'],'最终交付'])
})

test('pagination and incremental updates keep one group, its open state, and freshest rows',()=>{
 const current=[tool('2','处理中'),tool('3')]
 const previous=sessionRows(current)
 const scope=createConversations()
 const view=scope('run','node','session',null)
 toggleActivity(previous[0],view.openActivities)
 assert.equal(scope('run','node','session',null),view)
 assert.equal(scope('run','node','different-session',null).openActivities.size,0)
 const older=mergeMessages(current,[msg('u','派工','user'),tool('1'),tool('2','过时状态')],true)
 const appended=mergeMessages(older,[tool('3','已完成'),tool('4')])
 const expanded=sessionRows(appended,previous)
 assert.equal(expanded.length,2)
 assert.equal(expanded[1].key,previous[0].key)
 assert.deepEqual(expanded[1].messages.map(m=>m.text),['读文件完成','处理中','已完成','读文件完成'])
 assert.equal(activityOpen(expanded[1],view.openActivities),true)
 assert.equal(activityOpen(sessionRows(appended)[1],view.openActivities),true) // tab remount
 toggleActivity(expanded[1],view.openActivities)
 assert.equal(view.openActivities.size,0)
})

test('a streamed activity that acquires meaningful assistant text becomes a normal message',()=>{
 const original=[tool('1'),tool('2'),tool('3')]
 const final={...msg('2','已完成交付'),streaming:false}
 const rows=sessionRows(mergeMessages(original,[final]),sessionRows(original))
 assert.deepEqual(rows.map(r=>r.activity?r.messages.map(m=>m.id):r.message.text),[['1'],'已完成交付',['3']])
 assert.equal(new Set(rows.map(r=>r.key)).size,3)
})

test('only the newest group pulses while live, never in historical, idle or disconnected views',()=>{
 const rows=sessionRows([tool('1'),msg('2','说明'),tool('3')])
 for(const status of ['busy','running','streaming']){
   assert.equal(isLiveActivity(rows[0],rows.at(-1),status,false),false)
   assert.equal(isLiveActivity(rows.at(-1),rows.at(-1),status,false),true)
   assert.equal(isLiveActivity(rows.at(-1),rows.at(-1),status,true),false)
 }
 for(const status of ['idle','error','offline',undefined])
   assert.equal(isLiveActivity(rows.at(-1),rows.at(-1),status,false),false)
})
