import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSessions} from '../workflow/sessions.mjs'
import {restart} from '../workflow/domain/snapshot.mjs'
import {verifiedSessionIdentity,workflowSessionTitle} from '../../tools/bh-console-api/workflows/session-identity.mjs'

const run={id:'wf-'+'a'.repeat(32),title:'行李结算研发',template:{name:'标准研发流程'},inputs:{requirement:'完整需求不应出现在标题'}}
const node={id:'plan',name:'规格设计'}
const time='2026-12-01T08:00:00.000Z'

test('native proposed title groups by instance and distinguishes new execution attempts',()=>{
 const label=attempt=>workflowSessionTitle({run,node,state:{attempt},binding:{phase:'design',attempt}})
 assert.equal(label(1),'BH aaaaaaaaaa · 行李结算研发 · 规格设计 · 第 1 次 · 设计')
 assert.notEqual(label(1),label(2))
 assert.doesNotMatch(label(1),/完整需求/)
 assert.match(workflowSessionTitle({run:{...run,title:'Bearer abcdefghijklmnop'},node,state:{}}),/标准研发流程/)
})

test('reported title preserves exact provider string only for the matching native session; output excludes other metadata',()=>{
 const row={id:'ses_plan',title:' OpenCode 当前名称 ',path:'/private',secret:'not projected'}
 assert.deepEqual(verifiedSessionIdentity('ses_plan',row,time),{id:'ses_plan',title:row.title,verifiedAt:time})
 assert.equal(verifiedSessionIdentity('ses_other',row,time),null)
 assert.deepEqual(verifiedSessionIdentity('ses_plan',{...row,title:'token=value password=some-fake'},time),
   {id:'ses_plan',verifiedAt:time})
})

test('metadata-only route is bound to the exact requested historical attempt and never reads message history',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'bh-session-identity-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const checked=[]
 const service=createSessions(dir,{history:()=>assert.fail('metadata-only must not read messages'),
   identity:({execution,attempt})=>{
     checked.push([attempt,execution.sessionId])
     return verifiedSessionIdentity(execution.sessionId,{id:execution.sessionId,title:'Provider '+attempt},time)
   }})
 const current={...run,status:'running',nodes:{plan:{attempt:3,execution:{sessionId:'ses_new',runId:'run3'},
   history:[{attempt:1,execution:{sessionId:'ses_original',runId:'run1'}},{attempt:2,execution:{}}]}}}
 const ask=(query)=>service.invoke(current,'plan','',{},new URLSearchParams(query))
 assert.equal((await ask({identity:'1',attempt:'1'})).sessionIdentity.title,'Provider 1')
 assert.equal((await ask({identity:'1'})).sessionIdentity.id,'ses_new')
 await assert.rejects(ask({identity:'1',attempt:'2'}),/尚无可定位/)
 await assert.rejects(ask([['identity','1'],['identity','1']]),/查询模式无效/)
 assert.deepEqual(checked,[[1,'ses_original'],[3,'ses_new']])
})

test('phase continuation preserves the actual title, while redo archives it and creates no current identity',()=>{
 const meta=verifiedSessionIdentity('ses_prior',{id:'ses_prior',title:'Original design'},time)
 const state=()=>({id:'plan',status:'done',attempt:2,history:[],phase:'implement',binding:{key:'prior'},
   execution:{sessionId:'ses_prior',sessionIdentity:meta,runId:'r2',topicId:'topic'}})
 const kept=state(),renewed=state()
 restart(kept,{now:time},{continueSession:true})
 restart(renewed,{now:time})
 assert.deepEqual(kept.execution.sessionIdentity,meta)
 assert.equal(kept.execution.runId,undefined)
 assert.equal(renewed.execution,undefined)
 assert.deepEqual(renewed.history[0].execution.sessionIdentity,meta)
})
