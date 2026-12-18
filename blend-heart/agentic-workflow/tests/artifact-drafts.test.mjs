import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createArtifactDrafts} from '../workflow/artifact-drafts.mjs'
import {createWorkflow} from '../workflow/index.mjs'
import {sha,atomic} from '../workflow/data.mjs'

const text=' SELECT sku FROM inventory;\n'
const digest=sha(text)
const ref={name:'query.sql',digest}
const node={id:'build',name:'编写查询'}
const run={id:'wf-'+'a'.repeat(32),inputs:{requestId:'demo'},template:{steps:[{nodes:[node]}]},
 nodes:{build:{attempt:2,phase:'write',receipt:{artifacts:[ref]},history:[{attempt:1,receipt:{artifacts:[ref]}}]}}}
const selection='build:2:write:'+digest+':0'
function state(t){
 const root=mkdtempSync(join(tmpdir(),'artifact-draft-test-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 return root
}
test('编辑副本独立保存，原件保持不变；同摘要的历史尝试不共用草稿',t=>{
 const root=state(t), delivery={read:()=>text}
 const create=()=>createArtifactDrafts(root,delivery,()=> '2026-12-18T00:00:00Z')
 const drafts=create()
 const mine=drafts.read(run,digest,selection)
 assert.equal(mine.revision,0)
 assert.equal(mine.content,text)
 const saved=drafts.save(run,digest,selection,{revision:0,content:'  新正文\n\n'})
 assert.equal(saved.revision,1)
 assert.equal(create().read(run,digest,selection).content,'  新正文\n\n')
 assert.equal(delivery.read(run,digest),text)
 assert.equal(drafts.read(run,digest,'build:1::'+digest+':0').revision,0)
 assert.equal(drafts.read({...run,id:'wf-'+'b'.repeat(32)},digest,selection).revision,0)
 assert.equal(drafts.save(run,digest,selection,{revision:0,content:saved.content}).revision,1)
})
test('拒绝覆盖较新的编辑稿、错误产物、二进制、超长文本',t=>{
 const drafts=createArtifactDrafts(state(t),{read:()=>text},()=> '')
 drafts.save(run,digest,selection,{revision:0,content:'页面 A'})
 assert.throws(()=>drafts.save(run,digest,selection,{revision:0,content:'页面 B'}),{status:409,code:'stale_artifact_draft'})
 assert.throws(()=>drafts.read(run,digest,'build:2:write:'+digest+':9'),{status:404})
 assert.throws(()=>drafts.save(run,digest,selection,{revision:1,content:'界'.repeat(360000)}),/1 MiB/)
 const binary=structuredClone(run)
 binary.nodes.build.receipt.artifacts[0].byteDigest='b'.repeat(64)
 assert.throws(()=>drafts.read(binary,digest,selection),/二进制/)
 assert.equal(drafts.read(run,digest,selection).content,'页面 A')
})
test('API 路由保存草稿后仍读取到验收原文，并拒绝不属于产物的键',async t=>{
 const root=state(t),output=join(root,'output')
 const app=createWorkflow({state:root,output})
 atomic(join(root,'instances',run.id+'.json'),JSON.stringify(run))
 atomic(join(output,'demo','runs',run.id,'artifacts',digest+'.md'),text)
 const path='/runs/'+run.id+'/artifact-drafts/'+digest
 const query=new URLSearchParams({selection})
 const {draft}=await app.request('GET',path,{},query)
 assert.equal(draft.content,text)
 const {draft:edited}=await app.request('POST',path,{selection,revision:0,content:'SELECT 1;'})
 assert.equal(edited.revision,1)
 assert.equal((await app.request('GET','/runs/'+run.id+'/artifacts/'+digest)).content,text)
 await assert.rejects(app.request('GET',path,{},new URLSearchParams({selection:'other'})),{status:404})
})
