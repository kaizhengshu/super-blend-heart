import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,realpathSync,writeFileSync,readFileSync,symlinkSync,rmSync,renameSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {installConsole,startConsole} from './helpers/isolated-console.mjs'

const workspace=tmpdir()
const linuxTest=(name,fn)=>test(name,{skip:process.platform!=='linux'?'此套物理目录与软链接证据仅在 Linux 验证':false},fn)
const provider=String.raw`
import {appendFileSync,realpathSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {patchRun} from '../../../.opencode/lib/bh-batch-runs-lib.js'
export function createProvider(root){
 return {name:'lease-audit-local-stub',available:()=>true,execute({run,node,runId,binding,systems}){
   appendFileSync(join(root,'lease-dispatch.jsonl'),JSON.stringify({run:run.id,node:node.id,runId,binding:binding.key,
     systems:systems.map(r=>({id:r.id,actualRoot:realpathSync(r.path)}))})+'\n')
 },probe(record,{binding}){
   let approved
   try{approved=JSON.parse(readFileSync(join(root,'fixture-completion.json'),'utf8'))}catch{return}
   if(approved.runId!==record.id||approved.bindingKey!==binding.key)return
   if(approved.fail){patchRun(root,record.id,{status:'error',error:'合法失败夹具',finishedAt:new Date().toISOString()});return}
   patchRun(root,record.id,{status:'success',finishedAt:new Date().toISOString(),workflowReport:{
     bindingKey:binding.key,completed:true,outcome:'pass',summary:'合法完成夹具',documents:[{name:'结果.md',content:'写入效果夹具只验证入队和终态，不写业务仓。'}]}})
 }}
}`

async function fixture(t){
 const dir=mkdtempSync(join(workspace,'disposable-'))
 const installed=installConsole(dir)
 mkdirSync(installed.home,{recursive:true})
 const gitEnv={...process.env,HOME:installed.home,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
   GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0'}
 const git=(repository,...args)=>execFileSync('git',['-C',repository,...args],{env:gitEnv,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
 const init=path=>{mkdirSync(path);git(path,'init','-q','-b','main');git(path,'-c','user.email=local@example.invalid','-c','user.name=Fixture','commit','--allow-empty','-qm','fixture')}
 const primary=join(dir,'repo-one'), other=join(dir,'repo-two'), secondary=join(dir,'distinct-worktree'), alias=join(dir,'repo-alias')
 init(primary);init(other)
 git(primary,'worktree','add','-qb','local-fixture-branch',secondary)
 symlinkSync(primary,alias,'dir')
 assert.equal(realpathSync(alias),realpathSync(primary))
 assert.notEqual(realpathSync(secondary),realpathSync(primary))
 assert.equal(git(primary,'rev-parse','--path-format=absolute','--git-common-dir'),
   git(secondary,'rev-parse','--path-format=absolute','--git-common-dir'))
 writeFileSync(join(installed.root,'tools/bh-console-api/workflows/provider.mjs'),provider)
 writeFileSync(join(installed.root,'lease-dispatch.jsonl'),'')
 const consoleEntry=join(installed.root,'tools/bh-console-api/index.mjs')
 const entry=readFileSync(consoleEntry,'utf8')
 assert.ok(entry.includes('server.listen(PORT, async'))
 writeFileSync(consoleEntry,entry.replace('server.listen(PORT, async','server.listen(PORT,"127.0.0.1", async'))
 const clean=Object.fromEntries(Object.keys(process.env).filter(k=>!['PATH','Path','TMP','TMPDIR','TEMP','LANG','TZ','SYSTEMROOT'].includes(k)).map(k=>[k,undefined]))
 const env={...clean,HOME:installed.home,USERPROFILE:installed.home,XDG_CONFIG_HOME:join(installed.home,'config'),
   BH_CONFIG_HOME:installed.home,BLEND_HEART_USER_CONFIG:installed.home,SUPERAGENT_ENABLED:'1',
   SUPERAGENT_STATE_DIR:join(installed.root,'control/superagent'),BH_BATCH_STUB:'1',BH_WORKFLOW_PUBLISH:'0',BH_WORKFLOW_OUTPUT:join(dir,'bh-output')}
 let server
 t.after(async()=>{await server?.stop();rmSync(dir,{recursive:true,force:true})})
 async function reboot(){
   const was=server?.url
   await server?.stop()
   server=await startConsole({...installed,env})
   return !was||server.url!==was
 }
 await reboot()
 const systems={'repo-main':primary,'repo-exact':primary,'repo-link':alias,'repo-other':other,'repo-worktree':secondary}
 for(const [id,path] of Object.entries(systems)){
   const made=await server.http('/api/v1/config/systems',{id,path,guide:'NEVER_PUBLISH_LOCAL_GUIDE_'+id})
   assert.equal(made.ok,true,id)
 }
 const listing=await server.http('/api/v1/config/systems')
 assert.ok(listing.rows.filter(r=>Object.hasOwn(systems,r.id)).length===Object.keys(systems).length)
 async function run(ids,label,{writes=true}={}){
   const rows=ids.map((systemId,k)=>({id:'writer-'+k,kind:'prompt',name:'隔离写入 ＃'+k,prompt:'占位核对，不实际写业务仓',
     expected:'结果.md',writes,requires:['projects','git'],systemId}))
   const {template}=await server.api('/templates',{template:{name:'隔离写入 '+label,steps:[{nodes:rows}]}})
   const data={source:template.source,templateId:template.id,digest:template.digest,inputs:{systemIds:[...new Set(ids)],requirement:'只验证隔离派工，不改业务仓'}}
   const {token}=await server.api('/preview',data)
   const launched=await server.api('/runs',{...data,token,requestKey:label})
   return launched.run
 }
 const records=()=>readFileSync(join(installed.root,'lease-dispatch.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l))
 const get=async id=>(await server.api('/runs/'+id)).run
 const remap=async (old,body)=>{
   const r=await fetch(server.url+'/api/v1/config/systems/'+old,{method:'PATCH',
     headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)})
   assert.equal(r.status,200);assert.equal((await r.json()).ok,true)
 }
 const tick=async id=>(await server.api('/runs/'+id+'/tick',{})).run
 const stateFile=id=>join(installed.root,'control/superagent/workflows/instances',id+'.json')
 const disk=id=>JSON.parse(readFileSync(stateFile(id),'utf8'))
 const signal=async (id,fail=false)=>{
   const snapshot=await get(id), node=snapshot.nodes['writer-0']
   writeFileSync(join(installed.root,'fixture-completion.json'),JSON.stringify({runId:node.execution.runId,bindingKey:node.binding.key,fail}))
 }
 const complete=async (id,fail=false)=>{
   await signal(id,fail)
   for(let n=0;n<15;n++){
     const attempt=await tick(id)
     if(attempt.nodes['writer-0'].status===(fail?'failed':'done'))return attempt
   }
   throw Error('该执行未获得合法回执')
 }
 const list=()=>server.api('/runs')
 const report=id=>server.api('/runs/'+id+'/report')
 const retry=async id=>{
   const now=await get(id)
   const r=await server.api('/runs/'+id+'/commands',{type:'retry',nodeId:'writer-0',revision:now.revision})
   return r.run
 }
 const archive=(id,filename)=>readFileSync(join(dir,'bh-output',disk(id).inputs.requestId,'runs',id,filename),'utf8')
 const swapPrimary=()=>{
   const before=statSync(primary,{bigint:true}).ino
   const held=primary+'-original'
   renameSync(primary,held)
   init(primary)
   assert.notEqual(statSync(primary,{bigint:true}).ino,before)
   return ()=>{rmSync(primary,{force:true,recursive:true});renameSync(held,primary)}
 }
 async function undoPin(id,mutate){
   await server.stop()
   const file=join(installed.root,'control/superagent/workflows/instances',id+'.json')
   const row=JSON.parse(readFileSync(file,'utf8'))
   assert.ok(row.nodes['writer-0'].execution.workspaceLease)
   if(mutate)mutate(row.nodes['writer-0'].execution.workspaceLease)
   else delete row.nodes['writer-0'].execution.workspaceLease
   writeFileSync(file,JSON.stringify(row))
   await reboot()
 }
 return {run,reboot,records,get,remap,primary,other,secondary,git,tick,complete,undoPin,disk,list,report,retry,archive,swapPrimary,signal}
}
const norm=run=>Object.values(run.nodes).map(x=>({id:x.id,status:x.status,stage:x.execution?.stage??null,reason:x.reason??null}))

linuxTest('真实同一控制台：同 ID 写串行，独立仓、同 common-dir 的独立 worktree 可以并行',async t=>{
 const f=await fixture(t)
 const same=await f.run(['repo-main','repo-main','repo-worktree'],'lease-three-branches')
 const actual=norm(same)
 assert.deepEqual(actual.map(s=>s.status),['running','blocked','running'])
 assert.match(actual[1].reason,/工作区正在写入/)
 const separate=await f.run(['repo-other'],'lease-independent')
 assert.equal(norm(separate)[0].status,'running')
 const records=f.records()
 assert.equal(records.length,3)
 assert.equal(new Set(records.flatMap(r=>r.systems.map(x=>x.actualRoot))).size,3)
 console.log(JSON.stringify({experiment:'logical-and-worktree-controls',same:actual,distinct:norm(separate),calls:records.length}))
})

linuxTest('同工作树的重复登记和软链接只获得一个写租约',async t=>{
 const f=await fixture(t)
 const run=await f.run(['repo-main','repo-exact','repo-link'],'physical-alias-branches')
 const states=norm(run)
 const records=f.records()
 assert.equal(states.length,3)
 const wrong=states.filter(s=>s.status==='running').length
 console.log(JSON.stringify({experiment:'same-physical-root-alias',states,calls:records.length,distinctRoots:new Set(records.flatMap(r=>r.systems.map(s=>s.actualRoot))).size}))
 assert.equal(wrong,1,'同物理工作树只允许一个 writer')
})

linuxTest('重启不重发已绑定原跑次，原 ID 和软链接别名仍被阻断',async t=>{
 const f=await fixture(t)
 const old=await f.run(['repo-main'],'lease-before-restart')
 const first=f.records()[0]
 assert.equal(norm(old)[0].status,'running')
 await f.reboot()
 const reopened=await f.get(old.id)
 assert.equal(reopened.nodes['writer-0'].binding.key,first.binding)
 assert.equal(reopened.nodes['writer-0'].execution.runId,first.runId)
 assert.equal(f.records().filter(x=>x.run===old.id).length,1)
 const same=await f.run(['repo-main'],'lease-same-after-restart')
 assert.equal(norm(same)[0].status,'blocked')
 const alias=await f.run(['repo-link'],'lease-alias-after-restart')
 const samePhysical=f.records().filter(x=>x.systems[0].actualRoot===f.primary)
 console.log(JSON.stringify({experiment:'restart-alias',old:norm(reopened),same:norm(same),alias:norm(alias),samePhysicalDispatches:samePhysical.length}))
 assert.equal(norm(alias)[0].status,'blocked')
})

linuxTest('项目登记改名不会解除旧工作树租约',async t=>{
 const f=await fixture(t)
 const old=await f.run(['repo-main'],'lease-before-map-rename')
 const oldRecord=f.records()[0]
 await f.remap('repo-main',{id:'repo-renamed'})
 await f.reboot()
 const prior=await f.get(old.id)
 assert.equal(prior.nodes['writer-0'].execution.runId,oldRecord.runId)
 const next=await f.run(['repo-renamed'],'lease-after-map-rename')
 const distinct=f.records().filter(r=>r.systems[0].actualRoot===f.primary)
 console.log(JSON.stringify({experiment:'project-map-rename',prior:norm(prior),next:norm(next),samePhysicalDispatches:distinct.length}))
 assert.equal(norm(next)[0].status,'blocked')
})

linuxTest('原尝试收齐终态才释放同物理根的另名 writer',async t=>{
 const f=await fixture(t)
 const original=await f.run(['repo-main'],'physical-release-before')
 const other=await f.run(['repo-link'],'physical-release-after')
 assert.equal(norm(other)[0].status,'blocked')
 assert.equal(f.records().length,1)
 const finished=await f.complete(original.id)
 assert.equal(norm(finished)[0].status,'done')
 const released=await f.tick(other.id)
 assert.equal(norm(released)[0].status,'running')
 assert.equal(f.records().length,2)
})
linuxTest('迁移遗留活动 writer 缺冻结信息时仅阻断新写，收齐后释放',async t=>{
 const f=await fixture(t)
 const original=await f.run(['repo-main'],'legacy-frozen-pin-before')
 await f.undoPin(original.id)
 const reader=await f.run(['repo-other'],'legacy-read-is-allowed',{writes:false})
 assert.equal(norm(reader)[0].status,'running')
 const guarded=await f.run(['repo-worktree'],'legacy-unknown-writer')
 assert.equal(norm(guarded)[0].status,'blocked')
 assert.equal(norm(guarded)[0].reason,'历史写入范围待核实，暂停新写入；读取不受影响')
 const finished=await f.complete(original.id)
 assert.equal(norm(finished)[0].status,'done')
 assert.equal(norm(await f.tick(guarded.id))[0].status,'running')
})

linuxTest('公开发起、详情、列表、历史、事件、报告和归档不含内部租约或 guide',async t=>{
 const f=await fixture(t)
 const first=await f.run(['repo-main'],'lease-public-privacy')
 const stored=f.disk(first.id).nodes['writer-0'].execution.workspaceLease
 const pin=stored.targets[0]
 const hidden=[pin.path,pin.pathFingerprint,pin.fileFingerprint,pin.fingerprint,'workspaceLease','NEVER_PUBLISH_LOCAL_GUIDE'].filter(Boolean)
 const publicOnly=value=>{
   const text=typeof value==='string'?value:JSON.stringify(value)
   for(const token of hidden)assert.ok(!text.includes(token),'公有面泄露内部 lease 字段')
 }
 publicOnly(first)
 assert.ok(pin.pathFingerprint&&pin.fileFingerprint)
 assert.equal(Object.hasOwn(pin,'guide'),false)
 publicOnly(await f.get(first.id))
 publicOnly(await f.list())
 await f.complete(first.id,true)
 const retried=await f.retry(first.id)
 assert.equal(retried.nodes['writer-0'].attempt,2)
 assert.ok(f.disk(first.id).nodes['writer-0'].history[0].execution.workspaceLease)
 publicOnly(retried)
 const done=await f.complete(first.id)
 publicOnly(done)
 publicOnly(await f.get(first.id))
 publicOnly(await f.list())
 publicOnly(await f.report(first.id))
 for(const file of ['snapshot.json','manifest.json','overview.md'])publicOnly(f.archive(first.id,file))
})
linuxTest('同一路径重建后保留路径锁，错误目录不能替旧 writer 核对回执',async t=>{
 const f=await fixture(t)
 const original=await f.run(['repo-main'],'lease-before-directory-replace')
 const originalPin=f.disk(original.id).nodes['writer-0'].execution.workspaceLease.targets[0]
 const restore=f.swapPrimary()
 try{
   await f.reboot()
   const alias=await f.run(['repo-exact'],'lease-after-directory-replace')
   assert.equal(norm(alias)[0].status,'blocked')
   assert.equal(f.records().length,1)
   await f.signal(original.id)
   await f.tick(original.id)
   const held=await f.tick(original.id)
   assert.equal(held.nodes['writer-0'].status,'running')
   assert.equal(held.nodes['writer-0'].execution.stage,'unknown')
   assert.match(held.nodes['writer-0'].reason,/原工作树身份已变化/)
   assert.equal(f.records().length,1)
   assert.deepEqual(f.disk(original.id).nodes['writer-0'].execution.workspaceLease.targets[0],originalPin)
   assert.equal(norm(await f.tick(alias.id))[0].status,'blocked')
   console.log(JSON.stringify({experiment:'root-replacement',oldRetains:'unknown',newWriter:'blocked',dispatchCount:f.records().length}))
 }finally{restore()}
 assert.equal((await f.complete(original.id)).status,'done')
})

linuxTest('project_map 同 ID 改指 B 仓不释放 A 仓，另名真 B 仓可并行',async t=>{
 const f=await fixture(t)
 const old=await f.run(['repo-main'],'root-remap-before')
 const pin=f.disk(old.id).nodes['writer-0'].execution.workspaceLease.targets[0]
 assert.equal(pin.path,f.primary)
 await f.remap('repo-main',{path:f.other})
 await f.reboot()
 assert.equal(norm(await f.run(['repo-link'],'root-remap-old-alias'))[0].status,'blocked')
 assert.equal(norm(await f.run(['repo-main'],'root-remap-keep-id'))[0].status,'blocked')
 assert.equal(norm(await f.run(['repo-other'],'root-remap-different-repo'))[0].status,'running')
 assert.deepEqual(f.disk(old.id).nodes['writer-0'].execution.workspaceLease.targets[0],pin)
 assert.deepEqual(f.records().map(x=>x.systems[0].actualRoot),[f.primary,f.other])
 assert.equal((await f.complete(old.id)).status,'done')
})
linuxTest('当前活动租约字段损坏时全局保守，不能以未核终态释放',async t=>{
 const f=await fixture(t)
 const old=await f.run(['repo-main'],'malformed-active-pin-before')
 await f.undoPin(old.id,pin=>{pin.targets[0].pathFingerprint='invalid'})
 const blocked=await f.run(['repo-other'],'malformed-active-pin-blocked')
 assert.equal(norm(blocked)[0].status,'blocked')
 await f.signal(old.id)
 await f.tick(old.id)
 assert.equal((await f.tick(old.id)).nodes['writer-0'].execution.stage,'unknown')
 assert.equal(norm(await f.tick(blocked.id))[0].status,'blocked')
 assert.equal(f.records().length,1)
})
