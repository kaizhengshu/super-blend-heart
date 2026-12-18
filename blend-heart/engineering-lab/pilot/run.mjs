import assert from 'node:assert/strict'
import {parseArgs} from 'node:util'
import {spawn,execFile} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {promisify} from 'node:util'
import {readFile,mkdir,mkdtemp,readdir,cp,symlink,realpath,writeFile} from 'node:fs/promises'
import {dirname,join,resolve,delimiter} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {installConsole,startConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'
import {startPilotDesk} from './desk.mjs'
import {cases,coreSystems} from './cases.mjs'
import {makeTemplate} from './template.mjs'
import {startPilotControl} from './control.mjs'
import {startCommercePlatform} from '../commerce-rehearsal/platform.mjs'

const here=dirname(fileURLToPath(import.meta.url)), lab=dirname(here)
const {values:opts}=parseArgs({options:{runtime:{type:'string'},opencode:{type:'string'},case:{type:'string'},fixed:{type:'boolean'},web:{type:'boolean'},hold:{type:'boolean'},prepare:{type:'boolean'},'p06-workers':{type:'boolean'}}})
assert.ok(opts.runtime&&opts.opencode,'需要 --runtime 隔离目录 --opencode OpenCode v1 可执行文件')
const selected=opts.case?[opts.case]:Object.keys(cases)
assert.ok(selected.every(id=>Object.hasOwn(cases,id)),'未知演练 ID')
const destination=resolve(opts.runtime);await mkdir(destination,{recursive:true})
const work=await mkdtemp(join(destination,'bh-enterprise-pilot-'))
const token=randomBytes(32).toString('hex')
const keep=['PATH','Path','PATHEXT','SYSTEMROOT','SystemRoot','SystemDrive','WINDIR','TEMP','TMP','TMPDIR','LANG','LC_ALL','TZ']
const base=Object.fromEntries(Object.entries(process.env).filter(([k])=>keep.includes(k)))
const blank=Object.fromEntries(Object.keys(process.env).filter(k=>!keep.includes(k)).map(k=>[k,undefined]))
const out=join(work,'evidence')
await mkdir(out)
const manifest={version:1,scope:'隔离企业研发演练，无真实账户或生产环境',model:'OpenCode v1 + 本地确定性模型夹具',cases:[]}
const write=async(path,data)=>writeFile(path,JSON.stringify(data,null,2)+'\n',{mode:0o600})
let writeQueue=Promise.resolve()
const update=()=>{const snapshot=structuredClone(manifest);writeQueue=writeQueue.then(()=>write(join(out,'pilot-evidence.json'),snapshot));return writeQueue}
const projectIds=coreSystems
const fileHash=bytes=>createHash('sha256').update(bytes).digest('hex')
const command=promisify(execFile)
let control,platform,bh,model,desk
const startSignal=new Promise(ok=>{process.once('SIGTERM',ok);process.once('SIGINT',ok)})
try{
  const isolated=installConsole(work,{web:opts.web})
  const entry=join(isolated.root,'tools/bh-console-api/index.mjs'), code=await readFile(entry,'utf8')
  assert.ok(code.includes('server.listen(PORT, async'))
  await writeFile(entry,code.replace('server.listen(PORT, async','server.listen(PORT, "127.0.0.1", async'))
  const home=isolated.home, shell={...base,HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:join(home,'config'),
    XDG_DATA_HOME:join(home,'data'),XDG_CACHE_HOME:join(home,'cache'),XDG_STATE_HOME:join(home,'state'),LANG:'C.UTF-8'}
  const bin=join(work,'bin');await mkdir(bin)
  const executable=await realpath(opts.opencode)
  if(process.platform==='win32'){
    assert.match(executable,/\.exe$/i,'Windows 请提供实际 opencode.exe，不是 npm .cmd 包装')
    await cp(executable,join(bin,'opencode.exe'))
  }else await symlink(executable,join(bin,'opencode'))
  const {stdout:ver}=await command(executable,['--version'],{env:shell,timeout:15000})
  assert.match(ver.trim(),/^1\./,'需要 OpenCode v1')
  manifest.openCodeVersion=ver.trim()
  const projects=join(work,'projects')
  await mkdir(projects)
  await cp(join(lab,'projects','inventory'),join(projects,'inventory'),{recursive:true})
  for(const id of projectIds){
    if(id==='inventory')continue
    const path=join(projects,id)
    await mkdir(path,{recursive:true})
    await write(join(path,'package.json'),{name:'bh-pilot-'+id,private:true,type:'module'})
    await write(join(path,'service.json'),{id,name:id,environment:'local-isolated',contract:'commerce-rehearsal/platform.mjs'})
    await writeFile(join(path,'README.md'),'# '+id+' · 演练系统\n\n此项目是隔离公司环境的服务登记。实际 HTTP 实现在演练运行器 commerce-rehearsal 中；不连接公司平台。\n')
  }
  const sourceNames=(await readdir(join(lab,'commerce-rehearsal'))).filter(f=>/^[\w.-]+\.mjs$/.test(f)).map(f=>'commerce-rehearsal/'+f)
  for(const id of ['mall','inventory','fulfillment'])for(const file of ['domain.mjs','domain.test.mjs'])sourceNames.push('projects/'+id+'/'+file)
  const sources=await Promise.all(sourceNames.sort().map(async path=>({path,content:await readFile(join(lab,path),'utf8')})))
  const targetTests=['projects/mall/domain.test.mjs','projects/inventory/domain.test.mjs','projects/fulfillment/domain.test.mjs',
    ...sourceNames.filter(f=>f.endsWith('.test.mjs'))]
  const qaWork=join(out,'quality');await mkdir(qaWork)
  const qualityBySource=new Map()
  const verifyQuality=({build,archive})=>{
    assert.match(build,/^[a-f0-9]{64}$/)
    const sourceFingerprint=fileHash(JSON.stringify(archive.manifest.sources))
    const fingerprints=new Map(archive.manifest.sources.map(f=>[f.path,f.sha256]))
    assert.equal(fingerprints.size,sourceNames.length)
    assert.equal(archive.files.length,sourceNames.length)
    for(const path of sourceNames){
      const file=archive.files.find(f=>f.path===path)
      assert.ok(file&&fingerprints.get(path)===fileHash(file.content),'CI 源码与冻结候选不一致：'+path)
    }
    if(!qualityBySource.has(sourceFingerprint))qualityBySource.set(sourceFingerprint,(async()=>{
      // A matching source hash can reuse CI across distinct environment rounds.
      // Extract only the locally supplied list of paths; no repository path falls through.
      const isolatedCI=join(qaWork,'sources-'+sourceFingerprint)
      for(const path of sourceNames){
        const file=archive.files.find(f=>f.path===path)
        const dst=join(isolatedCI,path)
        assert.ok(file&&!file.content.includes('BEGIN PRIVATE KEY'))
        await mkdir(dirname(dst),{recursive:true})
        await writeFile(dst,file.content,{flag:'wx',mode:0o600})
        await command(process.execPath,['--check',dst],{cwd:isolatedCI,env:shell,timeout:8000})
      }
      const {stdout}=await command(process.execPath,['--test','--experimental-test-coverage',...targetTests],{cwd:isolatedCI,env:shell,timeout:50000,maxBuffer:1048576})
      const pass=Number(stdout.match(/(?:^|\n)(?:#|ℹ) pass (\d+)/)?.[1]||0)
      const all=stdout.match(/all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/)
      assert.ok(pass>0&&all&&Number(all[1])>=75,'实际覆盖率或用例数未达试点门槛')
      const logName='node-ci-'+sourceFingerprint+'.txt'
      await writeFile(join(qaWork,logName),stdout,{flag:'wx',mode:0o600})
      return {ok:true,sourceFingerprint,testsPassed:pass,coverage:{lines:Number(all[1]),branches:Number(all[2]),functions:Number(all[3])},
        reviewScope:'CI 从冻结候选解包的源码执行。仍须人工 CR，不是公司 CRCA 结论。',
        log:'/quality/'+logName,sha256:fileHash(stdout)}
    })())
    return qualityBySource.get(sourceFingerprint)
  }
  platform=await startCommercePlatform({evidenceDir:join(out,'traces'),enableLegacyCoupon:true})
  control=await startPilotControl({out,token,platform,sources,verifyQuality,p06Workers:opts['p06-workers']===true})
  const modelPort=await (async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p})()
  model=spawn(process.execPath,[join(lab,'pilot-model.mjs')],{env:{...shell,BH_PILOT_MODEL_PORT:String(modelPort),BH_PILOT_ALLOWED_ROOT:work},stdio:['ignore','pipe','pipe']})
  let modelTail=''
  for (const stream of [model.stdout,model.stderr])stream.on('data',chunk=>{modelTail=(modelTail+chunk).slice(-24000)})
  const baseURL='http://127.0.0.1:'+modelPort+'/v1', modelName='bh-pilot-fixture'
  for(let i=0;i<100;i++){
    if(await fetch(baseURL+'/models').then(r=>r.ok).catch(()=>false))break
    if(model.exitCode!==null||i===99)throw Error('本地模型协议服务未就绪：'+modelTail)
    await sleep(80)
  }
  const config=join(shell.XDG_CONFIG_HOME,'opencode')
  await mkdir(config,{recursive:true})
  await write(join(config,'opencode.json'),{enabled_providers:['bh-pilot'],model:'bh-pilot/'+modelName,small_model:'bh-pilot/'+modelName,
    provider:{'bh-pilot':{npm:'@ai-sdk/openai-compatible',name:'BH Enterprise Pilot',options:{baseURL,apiKey:'fixture-not-a-secret'},
      models:{[modelName]:{name:'企业研发试点·本地夹具',limit:{context:32768,output:4096},tool_call:false}}}}})
  bh=await startConsole({...isolated,env:{...blank,...shell,PATH:bin+delimiter+base.PATH,
    BH_BATCH_STUB:'0',BH_ISOLATED_DEV:'1',BH_WORKFLOW_PUBLISH:'0',BH_LAB_PILOT:'1',BH_WORKFLOW_OUTPUT:join(work,'workflow-output'),
    BH_LAB_CONTROL_URL:control.url,BH_LAB_CONTROL_TOKEN:token,OPENCODE_DISABLE_AUTOUPDATE:'1',OPENCODE_DISABLE_MODELS_FETCH:'1'}})
  const {projects:discover}=await bh.http('/api/v1/config/systems/import/preview',{sourcePath:projects})
  assert.deepEqual(discover.map(x=>x.id).sort(),projectIds.slice().sort())
  const imported=await bh.http('/api/v1/config/systems/import',{sourcePath:projects,selections:projectIds.map(id=>({id,folderName:id}))})
  assert.equal(imported.added.length,projectIds.length)
  manifest.imported=imported.added.map(x=>x.id)
  for(let i=0;i<150;i++){
    const ready=await bh.api('/catalog')
    if(ready.capabilities.model){assert.ok(ready.packs.some(p=>p.id==='mattpocock'));break}
    if(i===149)throw Error('BH OpenCode 模型链路没有验证通过：'+modelTail)
    await sleep(350)
  }
  const templates=new Map()
  for(const [id,c] of Object.entries(cases)){
    // 同一业务线可选择固定交接，或用动态清单接收本轮实际技术附件。
    const draft=makeTemplate(id,{dynamic:!opts.fixed&&['flash-stock','coupon-quote','multi-warehouse'].includes(id)})
    const {template}=await bh.api('/templates',{template:draft})
    templates.set(id,template)
  }
  desk=await startPilotDesk({backend:bh,out,control})
  await write(join(work,'local-access.json'),{url:bh.url+'/flows/templates',releaseDesk:desk.url,templates:[...templates].map(([id,t])=>({id,templateId:t.id}))})
  await update()
  console.log('PILOT_READY',JSON.stringify({runtime:work,web:bh.url,imported:manifest.imported,templates:templates.size}))
  const exercise=async id=>{
    const c=cases[id], template=templates.get(id)
    const start={source:template.source,templateId:template.id,digest:template.digest,inputs:{title:c.title,systemIds:c.systems,
      requirement:'# 产品需求\n\n'+c.prd+'\n\n## 验收不变量\n'+c.rule+'\n\n本实验基于公开能力参考，不是平台内部实现：'+c.source}}
    const {token}=await bh.api('/preview',start)
    let {run}=await bh.api('/runs',{...start,token,requestKey:randomUUID()})
    const runPath='/runs/'+run.id, path=join(out,run.id)
    await mkdir(path,{recursive:true})
    await write(join(path,'template.json'),template)
    let last=''
    for(let k=0;k<380;k++){
      ;({run}=await bh.api(runPath))
      const signature=Object.values(run.nodes).map(n=>[n.id,n.phase,n.status,n.round,n.attempt].filter(Boolean).join(':')).join('|')
      if(signature!==last){console.log('PILOT_TRACE',id,signature);last=signature;await write(join(path,'last-run.json'),run)}
      if(run.status==='done')break
      const failed=Object.values(run.nodes).find(n=>['failed','question','unverified'].includes(n.status))
      if(failed)throw Error(id+' '+failed.id+'：'+failed.reason)
      const waiting=Object.values(run.nodes).find(n=>n.status==='review')
      if(waiting){
        assert.equal(waiting.review,'human',waiting.reason)
        const def=template.steps.flatMap(s=>s.nodes).find(n=>n.id===waiting.id)
        if(waiting.id==='designReview'){
          const state=run.nodes.design, first=state.history.find(n=>n.phase==='design')
          assert.ok(first?.receipt?.artifacts?.some(a=>a.name==='review-draft.md'),'无会议评审稿')
          assert.ok(state.publishedArtifacts.every(a=>a.name!=='review-draft.md'),'评审稿泄露至下游')
        }
        if(waiting.id==='stageSign'){
          const current=JSON.parse(await readFile(join(path,'candidate.json'),'utf8'))
          await control.deploy({runId:run.id,round:current.round,build:current.build})
        }
        await bh.api(runPath+'/commands',{type:'approve',nodeId:waiting.id,revision:run.revision,checked:def.checklist,
          note:'自动验收程序模拟操作者：隔离环境，不代表真实人工签署或生产批准。'})
      }else await sleep(500)
    }
    assert.equal(run.status,'done',id+' 未完成')
    assert.equal(run.nodes.release.status,'done')
    const qa=run.nodes.qa
    assert.equal(qa.round,id==='coupon-quote'?2:1)
    if(id==='coupon-quote')assert.ok(qa.history.some(r=>r.receipt?.outcome==='reject'),'未复现真实首轮缺陷')
    if(id==='multi-warehouse'&&opts['p06-workers']){
      const record=JSON.parse(await readFile(join(path,'qa-'+qa.round+'.json'),'utf8'))
      const proof=record.candidateApp?.p06Supervision
      assert.deepEqual(proof?.parent,{runId:run.id,nodeId:'qa',attempt:qa.attempt})
      assert.equal(proof.candidateBuild,record.build)
      assert.equal(proof.verdict,'candidate_ready')
      assert.equal(proof.peakWorkers,2)
      assert.deepEqual(proof.counters,{reachability:1,split:2,supervisor:2})
      assert.equal(proof.events.filter(e=>e.type==='late_receipt_rejected'&&e.role==='split').length,1)
      assert.equal(proof.approvalGranted,false)
      assert.equal(proof.externalGatesChanged,false)
    }
    const handoff=run.nodes.accept.boundInputs.flatMap(d=>d.artifacts).filter(a=>a.artifactKey)
    assert.ok(handoff.some(a=>a.name==='technical-handoff.md')&&handoff.every(a=>a.name!=='review-draft.md'))
    for(const f of handoff)assert.ok(run.nodes.design.publishedArtifacts.some(p=>p.digest===f.digest&&p.sourceBindingKey===f.sourceBindingKey),'存在未绑定实际版本的文件')
    const expectedBundle=opts.fixed?0:({'flash-stock':3,'coupon-quote':1,'multi-warehouse':2}[id]||0)
    assert.equal(handoff.filter(a=>a.artifactKey==='design.bundle').length,expectedBundle,'实际交接文件数量不符')
    const signed=run.nodes.accept.receipt.artifacts.find(a=>a.artifactKey==='development.intake')||
      run.nodes.accept.receipt.artifacts.find(a=>a.name==='开发签收与影响核对.md')
    assert.ok(signed,'未生成 B 的签收报告')
    const signedText=await readFile(join(work,'workflow-output',run.inputs.requestId,'runs',run.id,'artifacts',signed.digest+'.md'),'utf8')
    assert.equal(fileHash(signedText),signed.digest)
    const machine=JSON.parse(signedText.match(/```json\s*([\s\S]+?)```/)?.[1]||'null')
    assert.equal(machine?.caseId,id)
    const keysOf=rows=>rows.map(f=>[f.artifactKey,f.relativePath,f.digest,f.sourceAttempt,f.sourcePhase].join('|')).sort()
    assert.deepEqual(keysOf(machine.entries),keysOf(handoff),'B 写明的文件与本轮实际绑定不一致')
    const result=await bh.api(runPath+'/report')
    await writeFile(join(path,'BH流程交付报告.md'),result.content)
    const artifacts=join(path,'documents');await mkdir(artifacts)
    for(const state of Object.values(run.nodes))for(const row of [...(state.history||[]),state]){
      for(const f of row.receipt?.artifacts||[]){
        if(f.byteDigest)continue
        const original=join(work,'workflow-output',run.inputs.requestId,'runs',run.id,'artifacts',f.digest+'.md')
        const docName=String(f.name).split('/').at(-1).replace(/[^\w.\-\u4e00-\u9fff ]/g,'-')
        const to=join(artifacts,state.id+'-'+row.attempt+'-'+docName)
        const content=await readFile(original,'utf8').catch(()=>null)
        if(content&&fileHash(content)===f.digest)await writeFile(to,content)
      }
    }
    manifest.cases.push({id,runId:run.id,status:run.status,rounds:qa.round,systems:c.systems,
      handoff:handoff.map(f=>({key:f.artifactKey,file:f.name,sha256:f.digest})),
      simulation:'模型输出为确定性夹具；源码修订预置，平台真实隔离 HTTP。'})
    await write(join(path,'last-run.json'),run)
    await update()
    console.log('PILOT_CASE_OK',JSON.stringify(manifest.cases.at(-1)))
  }
  if(opts.prepare)await startSignal
  else{
    const settled=await Promise.allSettled(selected.map(id=>exercise(id)))
    const failed=settled.filter(r=>r.status==='rejected')
    if(failed.length)throw new AggregateError(failed.map(r=>r.reason),failed.map(r=>r.reason.message).join('；'))
    if(opts.hold)await startSignal
  }
  console.log('PILOT_FINISHED',JSON.stringify({runtime:work,completed:manifest.cases.length}))
  await writeFile(join(out,'opencode-model-protocol.log'),modelTail)
}catch(e){
  console.error(e.stack,bh?.log());process.exitCode=1
  await write(join(out,'pilot-failure.json'),{error:e.message,...manifest})
}finally{
  await desk?.close();await bh?.stop();await control?.close();await platform?.close()
  if(model&&model.exitCode===null&&model.signalCode===null){const done=once(model,'exit');model.kill();await done}
}
