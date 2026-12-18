import test from 'node:test'
import assert from 'node:assert/strict'
import {nextActions,sameQuestion} from '../src/workflows/run/nextAction.js'

const question={status:'review',review:'question',attempt:2,binding:{key:'current'},
 receipt:{outcome:'question',summary:'请指定目标店'}}
const fixture=()=>({id:'wf-sample',paused:true,status:'paused',
 template:{steps:[{nodes:[{id:'a',name:'需求分析'},{id:'b',name:'并行复核'}]}]},
 nodes:{a:structuredClone(question),b:{status:'unverified'}},
 controls:{nodes:{a:['change','answer'],b:[]},actions:['resume']}})

test('可直接答复、并行分支可展开，暂停不伪装成失败',()=>{
 const run=fixture()
 const items=nextActions(run)
 assert.deepEqual(items.map(x=>[x.id,x.action]),[['a','answer'],['b','node']])
 assert.equal(items[0].detail,'请指定目标店')
 run.controls.nodes.a=[]
 assert.equal(nextActions(run)[0].button,'查看问题')
 run.nodes.a.status='pending';run.nodes.b.status='pending'
 assert.deepEqual(nextActions(run).map(x=>x.key),['paused'])
})
test('证据、归档与时段错误有各自入口；结束实例还能核对未确认跑次',()=>{
 const run=fixture()
 run.evidenceIssue={nodeId:'a',message:'原件摘要不一致'}
 run.delivery={status:'pending',error:'磁盘暂不可用'}
 run.schedules=[{status:'conflict',nodeId:'b'}]
 assert.deepEqual(nextActions(run).map(x=>x.key),['delivery','evidence','node:a','node:b','schedule:b'])
 assert.equal(nextActions(run)[1].secondary.action,'tick')
 const stopped={...run,delivery:undefined,evidenceIssue:undefined,schedules:[],status:'stopped',controls:{nodes:{a:['reconcile'],b:[]}}}
 assert.deepEqual(nextActions(stopped).map(x=>x.key),['node:a'])
})
test('刷新后只允许在同一问题、同一暂停状态保留答复继续提交',()=>{
 const old=fixture(),latest=structuredClone(old)
 assert.equal(sameQuestion(old,latest,'a'),true)
 latest.nodes.a.receipt.summary='另一个问题'
 assert.equal(sameQuestion(old,latest,'a'),false)
 latest.nodes.a.receipt.summary=old.nodes.a.receipt.summary
 latest.paused=false
 assert.equal(sameQuestion(old,latest,'a'),false)
 latest.paused=true;latest.nodes.a.binding.key='new'
 assert.equal(sameQuestion(old,latest,'a'),false)
})

test('旧日志是证据待核对，界面只给复查入口，不给批准或回退',()=>{
 const run=fixture()
 run.nodes.a.receipt.reasonCode='evidence_pending'
 const [next]=nextActions(run)
 assert.equal(next.title,'证据待核对')
 assert.equal(next.button,'复查日志证据')
 assert.equal(next.action,'answer')
 run.controls.nodes.a=[]
 assert.equal(nextActions(run)[0].button,'查看待核对证据')
})

test('回执未知优先提示核对原跑次，刷新入口不派工，不将未知当成失败',()=>{
 const run=fixture()
 run.paused=false
 run.status='running'
 run.nodes.b={status:'running',reason:'没有收到部署回执',execution:{stage:'unknown'}}
 run.controls.nodes.b=[]
 const [item,other]=nextActions(run)
 assert.equal(item.id,'b')
 assert.equal(item.title,'执行结果待核实')
 assert.equal(item.detail,'没有收到部署回执')
 assert.match(item.hint,/原跑次.*不要重新派工/)
 assert.equal(item.action,'node')
 assert.deepEqual(item.secondary,{button:'刷新状态',action:'refresh'})
 assert.equal(other.id,'a')
 run.nodes.b.execution.stage='running'
 assert.deepEqual(nextActions(run).map(v=>v.id),['a'])
})

test('待人工确认和复查显示相应上下文，不生成新的执行操作',()=>{
 const run=fixture()
 run.controls.nodes.a=['approve']
 run.nodes.a.review='human'
 assert.match(nextActions(run)[0].hint,/本轮的确认依据/)
 run.controls.nodes.a=['recheck']
 const [item]=nextActions(run)
 assert.match(item.hint,/不重新执行/)
 assert.equal(item.action,'node')
})
