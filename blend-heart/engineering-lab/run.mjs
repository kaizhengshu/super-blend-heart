import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {randomBytes,randomUUID} from 'node:crypto'
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,symlinkSync,realpathSync} from 'node:fs'
import {dirname,join,resolve,delimiter} from 'node:path'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {createRequire} from 'node:module'
import {installConsole,startConsole} from '../agentic-workflow/tests/helpers/isolated-console.mjs'
import {prepareMallChange,startCompanyControl} from './company-control.mjs'
import {runMallLoop} from './mall-loop.mjs'

const lab=dirname(fileURLToPath(import.meta.url)), bh=dirname(lab)
const envKeys=['PATH','Path','PATHEXT','SYSTEMROOT','SystemRoot','SystemDrive','WINDIR','TEMP','TMP','TMPDIR','LANG','LC_ALL','TZ']
const opts=Object.fromEntries(process.argv.slice(2).reduce((p,arg,i,a)=>i%2===0?[...p,[arg,a[i+1]]]:p,[]))
assert.ok(opts['--runtime']&&opts['--opencode'],'必填 --runtime <实验室父目录> --opencode <已验证的 OpenCode v1 路径>')
const port=opts['--preview']&&Number(opts['--preview'])
const out=resolve(opts['--runtime']);mkdirSync(out,{recursive:true})
const work=mkdtempSync(join(out,'engineering-lab-'))
const homePath=join(work,'user')
const bin=join(work,'bin');mkdirSync(bin)
symlinkSync(realpathSync(opts['--opencode']),join(bin,'opencode'))
const projects=join(work,'projects'), evidence=join(work,'evidence')
const keep=Object.fromEntries(Object.entries(process.env).filter(([key])=>envKeys.includes(key)))
const empty=Object.fromEntries(Object.keys(process.env).filter(key=>!envKeys.includes(key)).map(key=>[key,undefined]))
const clean={...keep,HOME:homePath,USERPROFILE:homePath,XDG_CONFIG_HOME:join(homePath,'config'),XDG_DATA_HOME:join(homePath,'data'),XDG_CACHE_HOME:join(homePath,'cache'),XDG_STATE_HOME:join(homePath,'state'),LANG:'C.UTF-8'}
const token=randomBytes(32).toString('hex')
const stages=['mall','inventory','fulfillment']
const localModelPath=opts['--model-fixture']||join(lab,'bh-model-fixture.mjs')
const mock=!(opts['--provider-config'])
const fault=opts['--fault']
assert.ok(!fault||mock&&fault==='missing-design','仅支持本地夹具缺件验证 --fault missing-design')
const scenario=opts['--scenario']||'delivery'
assert.ok(['delivery','mall-loop','mall-loop-limit'].includes(scenario),'未知实验室场景')
assert.ok(scenario==='delivery'||(mock&&!fault&&!opts['--model-fixture']),'返工场景仅运行内置隔离夹具，不连接外部模型')
let company,backend,model,vite
let modelLog=''
const manifest={work,scenario,mode:mock?'actual-opencode-local-deterministic-model':'actual-opencode-supplied-provider',simulatedServices:['engineering-control','test-case platform']}
async function awaitCatalog(){
  for(let i=0;i<100;i++){
    const catalog=await backend.api('/catalog')
    if(catalog.capabilities.model)return catalog
    if(i===99)throw Error('BH 未验证 OpenCode 模型链路：'+backend.log().slice(-2800))
    await delay(500)
  }
}
function update(extra){
  Object.assign(manifest,extra)
  for(const dir of [work,out])writeFileSync(join(dir,'engineering-run.json'),JSON.stringify(manifest,null,2)+'\n')
}
async function freePort(){
  const listener=createServer().listen(0,'127.0.0.1');await once(listener,'listening')
  const port=listener.address().port;await new Promise(r=>listener.close(r));return port
}
async function stopChild(child){
  if(child&&child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();await exit}
}
async function stop(){
  await vite?.close();await backend?.stop();await company?.close();await stopChild(model)
}
const release=async()=>{
  if(!port)return
  await new Promise(r=>{process.once('SIGINT',r);process.once('SIGTERM',r)})
}
try{
  const isolated=installConsole(work)
  const consoleEntry=join(isolated.root,'tools/bh-console-api/index.mjs')
  const entry=readFileSync(consoleEntry,'utf8')
  assert.ok(entry.includes('server.listen(PORT, async'))
  writeFileSync(consoleEntry,entry.replace('server.listen(PORT, async','server.listen(PORT, "127.0.0.1", async'))
  mkdirSync(projects,{recursive:true})
  for(const project of stages)cpSync(join(lab,'projects',project),join(projects,project),{recursive:true})
  const change=prepareMallChange(join(projects,'mall'),clean)
  company=await startCompanyControl({workspace:projects,evidence,token,change,env:clean})
  let ocConfig
  if(mock){
    const modelPort=await freePort()
    model=spawn(process.execPath,[localModelPath],{env:{...clean,BH_LAB_ALLOWED_ROOT:work,BH_LAB_MODEL_PORT:String(modelPort),...(fault&&{BH_LAB_FAULT:fault})},stdio:['ignore','pipe','pipe']})
    for(const stream of [model.stdout,model.stderr])stream.on('data',chunk=>{
      modelLog=(modelLog+chunk).slice(-18000)
      writeFileSync(join(work,'model.log'),modelLog)
    })
    for(let i=0;i<100;i++){
      if(await fetch('http://127.0.0.1:'+modelPort+'/healthz').then(r=>r.ok).catch(()=>false))break
      if(model.exitCode!==null||i===99)throw Error('本地模型夹具未启动：'+modelLog)
      await delay(80)
    }
    ocConfig={enabled_providers:['bh-lab'],model:'bh-lab/bh-lab-fixture',small_model:'bh-lab/bh-lab-fixture',
      provider:{'bh-lab':{npm:'@ai-sdk/openai-compatible',name:'BH isolated lab',options:{baseURL:'http://127.0.0.1:'+modelPort+'/v1',apiKey:'fixture-not-a-secret'},
      models:{'bh-lab-fixture':{name:'BH lab',limit:{context:32768,output:2048},tool_call:false}}}}}
  }else{
    // Explicit provider configuration only. Never auto-discover user credentials.
    ocConfig=JSON.parse(readFileSync(opts['--provider-config'],'utf8'))
    assert.ok(!ocConfig.plugin?.length,'实验室不加载外部插件')
  }
  const configDir=join(clean.XDG_CONFIG_HOME,'opencode')
  mkdirSync(configDir,{recursive:true})
  writeFileSync(join(configDir,'opencode.json'),JSON.stringify(ocConfig),{mode:0o600})
  const env={...empty,...clean,PATH:bin+delimiter+keep.PATH,BH_CONFIG_HOME:homePath,BLEND_HEART_USER_CONFIG:homePath,
    BH_BATCH_STUB:'0',BH_ISOLATED_DEV:'1',BH_WORKFLOW_PUBLISH:'0',BH_WORKFLOW_OUTPUT:join(work,'workflow-output'),
    BH_LAB_CONTROL_URL:company.url,BH_LAB_CONTROL_TOKEN:token,OPENCODE_DISABLE_AUTOUPDATE:'1',OPENCODE_DISABLE_MODELS_FETCH:'1'}
  backend=await startConsole({...isolated,env})
  update({backend:backend.url,evidence})
  const sourcePath=projects
  const discover=await backend.http('/api/v1/config/systems/import/preview',{sourcePath})
  assert.deepEqual(discover.projects.map(x=>x.id).sort(),stages.slice().sort())
  const imported=await backend.http('/api/v1/config/systems/import',{sourcePath,selections:stages.map(id=>({id,folderName:id}))})
  assert.deepEqual(imported.added.map(x=>x.id),stages)
  const systems=await backend.http('/api/v1/config/systems')
  update({systems:systems.rows.map(x=>x.id)})
  writeFileSync(join(work,'system-import.json'),JSON.stringify({discovered:discover.projects.map(x=>x.id),imported:imported.added.map(x=>x.id)},null,2))
  if(port){
    const web=join(bh,'bh-web'),require=createRequire(join(web,'package.json'))
    const {createServer}=await import(require.resolve('vite'))
    vite=await createServer({root:web,configFile:join(web,'vite.config.js'),server:{host:'127.0.0.1',port,strictPort:true,
      proxy:{'/api':{target:backend.url,changeOrigin:true,configure:p=>p.on('proxyReq',(src,req)=>{
        if(req.headers.origin)src.setHeader('origin',backend.url)
      })}}}})
    await vite.listen()
    update({preview:'http://127.0.0.1:'+port})
  }
  const catalog=await awaitCatalog()
  assert.ok(catalog.packs.some(x=>x.id==='mattpocock'),'Matt Pack 未登记')
  if(scenario!=='delivery'){
    const result=await runMallLoop({
      scenario,backend,work,update,
      reboot:async()=>{
        await backend.stop()
        backend=await startConsole({...isolated,env,port:Number(new URL(backend.url).port)})
        // HTTP readiness precedes executor readiness; don't approve a retry into that gap.
        await awaitCatalog()
        return backend
      },
    })
    console.log('ENGINEERING_LAB_LOOP_OK',JSON.stringify(result))
    await release()
  }else{
  const req=JSON.parse(readFileSync(join(projects,'mall','service.json'),'utf8')).feature
  const checks=['用例覆盖金额门槛、过期和非法输入','本次方案与登记商城项目范围一致']
  const slot=(key,kind,relativePath,phase)=>({key,kind,relativePath,...phase&&{phase}})
  const ref=(nodeId,key,kind='report')=>({type:'artifact',nodeId,key,kind})
  const protocol=(key,id,previous)=>({artifactOutputs:[slot(key,'report',id+'.md')],...(previous&&{inputRefs:[previous]})})
  const node=(id,name,attributes={})=>({nodes:[{id,name,kind:'script',scriptId:'lab-'+id,systemId:'mall',expected:id+'.md',...attributes}]})
  const template={name:'商城优惠券研发 · 工程实验室',steps:[
    node('requirements','01 需求研究与用例标准',{...protocol('requirements.acceptance','requirements'),manual:true,checklist:[checks[0]]}),
    {nodes:[{id:'matt',name:'02 Matt 设计 → 实现 → 单测',kind:'pack',packId:'mattpocock',
      prompt:'BH_LAB_MALL_DESIGN\n依据输入需求设计商城结算优惠券功能；设计阶段生成 spec.md；后续保留已验收的设计稿，分别核对实现与测试现状。不要声称未执行的工作通过。',
      designGate:true,checklist:[checks[1]],inputRefs:[ref('requirements','requirements.acceptance')],systemId:'mall',expected:'Matt 阶段工作记录.md',artifactOutputs:[slot('design.spec','topic','spec.md','design')]}]},
    node('development','03 开发输入核对与源码签收',protocol('development.commit','development',ref('matt','design.spec','topic'))),
    node('review','04 代码审查与规范',protocol('review.approval','review',ref('development','development.commit'))),
    node('ci','05 CI、单元测试与覆盖率',protocol('ci.verdict','ci',ref('review','review.approval'))),
    node('package','06 打包并锁定 SHA-256',protocol('package.manifest','package',ref('ci','ci.verdict'))),
    node('deploy','07 部署隔离测试环境',protocol('deploy.receipt','deploy',ref('package','package.manifest'))),
    node('e2e','08 真实 E2E 与用例平台',protocol('e2e.results','e2e',ref('deploy','deploy.receipt'))),
    node('health','09 部署后健康检查',protocol('health.result','health',ref('e2e','e2e.results'))),
    {nodes:[{id:'delivery',name:'10 归档整链证据',kind:'script',scriptId:'delivery',inputRefs:[ref('health','health.result')],expected:'商城研发证据总目录.md'}]}
  ]}
  const saved=(await backend.api('/templates',{template})).template
  const start={source:saved.source||'personal',templateId:saved.id,digest:saved.digest,inputs:{requirement:req,systemIds:['mall']}}
  const {token:planToken}=await backend.api('/preview',start)
  let {run}=await backend.api('/runs',{...start,token:planToken,requestKey:'engineering-lab-'+randomUUID()})
  const runPath='/runs/'+run.id
  update({runId:run.id,route:'/flows/instances/'+run.id+'?tab=outputs'})
  console.log('ENGINEERING_LAB_STARTED',JSON.stringify(manifest))
  let previous
  for(let i=0;i<1750;i++){
    ;({run}=await backend.api(runPath))
    const key=Object.values(run.nodes).map(n=>[n.id,n.phase,n.status,n.review,n.reason].join(':')).join('|')
    if(key!==previous){ previous=key;console.log('TRACE',key)}
    if(Object.values(run.nodes).some(n=>n.status==='failed')){
      if(fault==='missing-design'){
        assert.equal(run.nodes.matt.phase,'design')
        assert.match(run.nodes.matt.reason,/缺少约定交接产物.*design.spec/)
        assert.equal(run.nodes.development.status,'pending')
        assert.equal(run.nodes.development.execution,undefined)
        update({status:'blocked-as-expected',blocker:run.nodes.matt.reason,consumer:'未派工'})
        writeFileSync(join(work,'bh-run.json'),JSON.stringify(run,null,2))
        console.log('ENGINEERING_LAB_NEGATIVE_OK',JSON.stringify(manifest))
        await release()
        break
      }
      throw Error('流程执行失败 '+key)
    }
    if(run.status==='done'||run.status==='completed')break
    const waiting=Object.values(run.nodes).find(n=>n.status==='review')
    if(waiting){
      const t=template.steps.flatMap(s=>s.nodes).find(n=>n.id===waiting.id)
      assert.ok(['design','approval'].includes(waiting.review),'意外人工关卡 '+key)
      ;({run}=await backend.api(runPath+'/commands',{type:'approve',nodeId:waiting.id,revision:run.revision,
        checked:t.checklist||[],note:'隔离验收操作者：仅验证关卡与版本行为，不是公司发布批准。'}))
    }else{
      if(run.status==='paused')throw Error('流程停在暂停状态 '+key)
      ;({run}=await backend.api(runPath+'/tick',{}))
      await delay(400)
    }
  }
  if(!fault){
  const outNode=run.nodes.matt.publishedArtifacts?.find(a=>a.artifactKey==='design.spec')
  const inNode=run.nodes.development.boundInputs?.flatMap(dep=>dep.artifacts).find(a=>a.artifactKey==='design.spec')
  assert.ok(outNode&&inNode,'缺少可见的交接版本证据')
  assert.equal(inNode.digest,outNode.digest)
  assert.equal(inNode.sourcePhase,'design')
  assert.ok(Object.values(run.nodes).every(n=>n.status==='done'))
  for(const step of template.steps)for(const consumer of step.nodes)for(const incoming of consumer.inputRefs||[]){
    const exported=run.nodes[incoming.nodeId].publishedArtifacts.find(a=>a.artifactKey===incoming.key)
    const received=run.nodes[consumer.id].boundInputs?.flatMap(d=>d.artifacts).find(a=>a.artifactKey===incoming.key)
    assert.ok(exported&&received,'缺少交接 '+incoming.key)
    assert.equal(received.digest,exported.digest)
  }
  assert.equal(run.delivery.status,'published')
  const {content}=await backend.api(runPath+'/report')
  writeFileSync(join(work,'bh-run-report.md'),content)
  writeFileSync(join(work,'bh-run.json'),JSON.stringify(run,null,2))
  update({status:run.status,delivery:run.delivery.status,handoff:{digest:inNode.digest,attempt:inNode.sourceAttempt,phase:inNode.sourcePhase}})
  console.log('ENGINEERING_LAB_READY',JSON.stringify(manifest))
  await release()
  } else assert.equal(manifest.status,'blocked-as-expected')
  }
}catch(e){
  update({error:String(e.message)})
  console.error(e?.stack,backend?.log())
  process.exitCode=1
  if(vite)await release()
}finally{await stop()}
