import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRepository} from '../workflow/repository.mjs'
import {createWorkflow} from '../workflow/index.mjs'
import {digest,sha} from '../workflow/data.mjs'
import {buildHandoffSnapshot} from '../workflow/domain/handoff-snapshot.mjs'

test('结对读取只允许当前接收绑定的正文，不使用上游的新版本或操作方归档权限',async t=>{
 const root=mkdtempSync(join(tmpdir(),'bh-handoff-read-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const state=join(root,'state'),output=join(root,'output')
 const repo=createRepository(state)
 const app=createWorkflow({state,output,team:join(root,'team'),personal:join(root,'home'),nodesDir:join(root,'nodes')})
 const id='wf-'+'a'.repeat(32), dir=join(output,'demo','runs',id,'artifacts')
 mkdirSync(dir,{recursive:true})
 const store=body=>{const digest=sha(body);writeFileSync(join(dir,digest+'.md'),body);return digest}
 const allowed=store('冻结的设计正文'),later=store('新一轮设计正文'),memo=store('仅人看的评审稿'),other=store('不同下游的授权文档')
 const declared=[{type:'artifact',nodeId:'a',key:'design.spec'}]
 const artifact=(digest,artifactKey='design.spec')=>({name:'设计.md',digest,artifactKey,size:30,sourceAttempt:1})
 const make=(nodeId,phase)=>({id:nodeId,attempt:2,status:'running',binding:{key:'b'.repeat(64),nodeId,attempt:2,phase},
   boundInputs:[{nodeId:'a',role:'upstream',artifacts:[artifact(allowed),artifact(other,'design.other')]}]})
 const nodes=[{id:'a'},{id:'b',inputRefs:declared},{id:'c',inputRefs:[]},
   {id:'d',inputRefs:declared,packProfile:{values:[{source:'file',stage:'test',value:{nodeId:'a',key:'design.spec'}}]}}]
 const run={id,revision:1,inputs:{requestId:'demo'},template:{steps:nodes.map(n=>({nodes:[n]}))},nodes:{
   a:{id:'a',attempt:2,status:'done',publishedArtifacts:[artifact(later),artifact(memo,'design.internal')]},
   b:make('b'),c:make('c'),d:make('d','implement')}}
 repo.save(run)
 const read=(n,h,k=run.nodes[n].binding.key)=>app.request('GET','/runs/'+id+'/nodes/'+n+'/handoff/'+h,{},new URLSearchParams({binding:k}))
 const missing=f=>assert.rejects(f(),e=>e.status===404)
 assert.deepEqual(await read('b',allowed),{content:'冻结的设计正文'})
 for(const h of [later,memo,other])await missing(()=>read('b',h))
 await missing(()=>read('c',allowed))
 await missing(()=>read('d',allowed))
 await missing(()=>read('b',allowed,'c'.repeat(64)))
 run.nodes.d.binding.phase='test';repo.save(run)
 assert.deepEqual(await read('d',allowed),{content:'冻结的设计正文'})
 run.nodes.b.handoffSnapshot={version:1,bindingKey:run.nodes.b.binding.key,inputs:[]};repo.save(run)
 await missing(()=>read('b',allowed))
 const former=run.nodes.b.binding.key
 run.nodes.b=make('b');run.nodes.b.attempt=3;run.nodes.b.binding={key:'d'.repeat(64),nodeId:'b',attempt:3}
 run.nodes.b.boundInputs[0].artifacts=[artifact(later)]
 repo.save(run)
 await missing(()=>read('b',allowed,former))
 await missing(()=>read('b',allowed))
 assert.deepEqual(await read('b',later),{content:'新一轮设计正文'})
 const modern=run.nodes.b
 modern.binding.handoffInputsDigest=digest(modern.boundInputs)
 modern.handoffSnapshot=buildHandoffSnapshot(nodes[1],modern.binding,modern.boundInputs)
 repo.save(run)
 assert.deepEqual(await read('b',later),{content:'新一轮设计正文'})
 const pinned=structuredClone(modern)
 modern.boundInputs[0].artifacts=[artifact(memo)]
 modern.handoffSnapshot=buildHandoffSnapshot(nodes[1],modern.binding,modern.boundInputs)
 repo.save(run)
 await missing(()=>read('b',memo))
 delete modern.handoffSnapshot
 repo.save(run)
 await missing(()=>read('b',memo))
 run.nodes.b=pinned
 repo.save(run)
 writeFileSync(join(dir,later+'.md'),'修改后不应被采用')
 await assert.rejects(read('b',later),e=>e.status===409)
})
