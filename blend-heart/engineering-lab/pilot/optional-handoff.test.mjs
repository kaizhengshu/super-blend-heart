import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import test from 'node:test'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {createWorkflow} from '../../agentic-workflow/workflow/index.mjs'
import {createRepository} from '../../agentic-workflow/workflow/repository.mjs'
import {createRun,transition} from '../../agentic-workflow/workflow/domain/index.mjs'
import {createDelivery} from '../../agentic-workflow/workflow/delivery.mjs'
import {sha} from '../../agentic-workflow/workflow/data.mjs'

import {createOptionalHandoffBridge,optionalHandoffTool} from './optional-handoff-bridge.mjs'

const scope='handoff/share',descriptor='handoff/bundle.json',optionalBody='OPTIONAL_ONLY_THIS_ATTEMPT_702145',draftBody='HIDDEN_UNREGISTERED_DRAFT_9803'
const requiredBody='REQUIRED_INLINED_984216'
const fixed='设计报告.md', optionPath=scope+'/选读资料.md'
const b={id:'reader',name:'消费者',kind:'prompt',prompt:'窄工具验证',inputRefs:[{type:'artifact',nodeId:'producer',key:'design.spec'},{type:'artifact',nodeId:'producer',key:'design.bundle'}]}
const a={id:'producer',name:'Pack',kind:'pack',packId:'mattpocock',artifactOutputs:[
  {key:'design.spec',kind:'report',relativePath:fixed},
  {key:'design.bundle',kind:'manifest',relativePath:descriptor,scope,maxFiles:4}
]}
const at='2026-12-18T20:10:00.000Z'
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
async function getJSON(req){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>2*1024*1024)throw Error('body too large')}return JSON.parse(raw)}
async function serve(fn){
  const server=createServer(async(req,res)=>{try{await fn(req,res)}catch{json(res,500,{error:{message:'local fixture rejected unexpected request'}})}})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  return {url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(r=>server.close(r))}
}

function fixture(root,bodies=[optionalBody]){
  const stateDir=join(root,'state'),output=join(root,'output')
  const repo=createRepository(stateDir)
  const workflow=createWorkflow({state:stateDir,output,team:join(root,'team'),personal:join(root,'local'),nodesDir:join(root,'nodes')})
  const delivery=createDelivery(output,{})
  const act=(r,type,data={})=>transition(r,{type,...data},{now:at,checks:{}})
  let run=act(createRun({id:'wf-'+'f'.repeat(32),now:at,template:{name:'选择性读取试点',steps:[{nodes:[a]},{nodes:[b]}]},
    inputs:{requestId:'pilot',requirement:'隔离需求',materials:[]}}),'tick')
  const topic=(name,content)=>({name,content,digest:sha(content)})
  const options=bodies.map((body,i)=>topic(i?scope+'/选读资料-'+(i+1)+'.md':optionPath,body))
  const manifest=topic(descriptor,JSON.stringify({files:options.map(f=>f.name)}))
  run.nodes.producer.execution={jobId:'job-1',runId:'adapter-run-1'}
  const receipt=delivery.receive(run,run.nodes.producer,{...run.nodes.producer.execution,report:{bindingKey:run.nodes.producer.binding.key,
    completed:true,outcome:'pass',summary:'附有本轮真实技术交付',documents:[{name:fixed,content:requiredBody}],
    topicDocuments:[manifest,...options,topic('design-draft.md',draftBody)],observedTopicFiles:{[descriptor]:manifest.digest}}})
  run=act(act(run,'receipt',{nodeId:'producer',receipt}),'tick')
  assert.equal(run.nodes.reader.status,'running')
  repo.save(run)
  return {fixtureRoot:root,output,repo,run,workflow}
}

function localTestDir(t){
  const root=mkdtempSync(join(tmpdir(),'bh-optional-read-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
  return root
}

test('按需交接默认关闭；显式试点仍拒绝未订阅项和非当前尝试',async t=>{
  assert.equal(await createOptionalHandoffBridge({}),null)
  const {run,workflow}=fixture(localTestDir(t))
  const common={enabled:true,workflow,runId:run.id,node:b,state:run.nodes.reader}
  await assert.rejects(createOptionalHandoffBridge({...common,optionalRefs:[{nodeId:'producer',key:'private.memo'}]}),/未订阅/)
  await assert.rejects(createOptionalHandoffBridge({...common,state:{...common.state,attempt:2},optionalRefs:[b.inputRefs[1]]}),/需真实当前冻结尝试/)
})

async function tool(config,args,auth=config.headers.Authorization){
  const response=await fetch(config.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:auth},
    body:JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name:'read',arguments:args}})})
  return {http:response.status,...await response.json()}
}

test('同一尝试禁止并发读取：潜在在途正文撤销后也不返回',async t=>{
  for(const second of [{handle:'optional-1'},{handle:'outside'}]){
    const {run,workflow}=fixture(localTestDir(t))
    let enter,unblock,calls=0
    const entered=new Promise(resolve=>{enter=resolve})
    const held=new Promise(resolve=>{unblock=resolve})
    const bridge=await createOptionalHandoffBridge({enabled:true,runId:run.id,node:b,state:run.nodes.reader,
      optionalRefs:[b.inputRefs[1]],workflow:{request:async(...args)=>{
        calls++;enter();await held;return workflow.request(...args)
      }}})
    t.after(()=>bridge.close())
    const cfg=bridge.config()
    try{
      const first=tool(cfg,{handle:'optional-1'})
      await entered
      assert.throws(bridge.assertReceiptAllowed,/仍在读取/)
      const other=await tool(cfg,second)
      assert.equal(other.result.isError,true)
      unblock()
      const original=await first
      assert.equal(original.result.isError,true)
      assert.doesNotMatch(JSON.stringify(original),/OPTIONAL_ONLY/)
      assert.equal(calls,1)
      assert.throws(bridge.assertReceiptAllowed,/不能签收模型结果/)
      assert.deepEqual(bridge.audit().map(x=>x.status),[
        second.handle==='outside'?'denied_unknown_handle':'denied_concurrent_read','attempt_already_blocked'])
    }finally{unblock();await bridge.close()}
  }
})

test('一次句柄、有限审计，错令牌和关闭后不授予读取',async t=>{
  const {run,workflow}=fixture(localTestDir(t))
  let calls=0
  const bridge=await createOptionalHandoffBridge({enabled:true,runId:run.id,node:b,state:run.nodes.reader,
    optionalRefs:[b.inputRefs[1]],workflow:{request:async(...args)=>{calls++;return workflow.request(...args)}}})
  t.after(()=>bridge.close())
  const cfg=bridge.config()
  const request={handle:'optional-1'}
  assert.equal((await tool(cfg,request,'Bearer wrong')).http,401)
  assert.equal(calls,0)
  const allowed=await tool(cfg,request)
  assert.equal(allowed.result.content[0].text,optionalBody)
  for(let i=0;i<40;i++)assert.equal((await tool(cfg,request)).result.isError,true)
  assert.equal(calls,1)
  assert.equal(bridge.audit()[1].status,'denied_repeated_handle')
  assert.equal(bridge.audit().length,32)
  await bridge.close()
  assert.throws(bridge.assertReceiptAllowed,/不能签收模型结果/)
  await assert.rejects(tool(cfg,request))
})

test('选读限制按字节计算；超限不读原件，不悄悄截断或签收',async t=>{
  const body='字'.repeat(6000)
  const {run,workflow}=fixture(localTestDir(t),[body])
  let calls=0
  const bridge=await createOptionalHandoffBridge({enabled:true,runId:run.id,node:b,state:run.nodes.reader,
    optionalRefs:[b.inputRefs[1]],workflow:{request:async(...args)=>{calls++;return workflow.request(...args)}}})
  t.after(()=>bridge.close())
  assert.equal(bridge.descriptors()[0].size,18000)
  assert.equal((await tool(bridge.config(),{handle:'optional-1'})).result.isError,true)
  assert.equal(calls,0)
  assert.deepEqual(bridge.audit(),[{status:'optional_read_budget'}])
  assert.throws(bridge.assertReceiptAllowed,/不能签收模型结果/)
})

test('单份均合格时仍受当次累计预算限制',async t=>{
  const {run,workflow}=fixture(localTestDir(t),Array.from({length:4},(_,i)=>'字'.repeat(4400)+i))
  let calls=0
  const bridge=await createOptionalHandoffBridge({enabled:true,runId:run.id,node:b,state:run.nodes.reader,
    optionalRefs:[b.inputRefs[1]],workflow:{request:async(...args)=>{calls++;return workflow.request(...args)}}})
  t.after(()=>bridge.close())
  const config=bridge.config()
  for(let i=1;i<=3;i++)assert.equal((await tool(config,{handle:'optional-'+i})).result.isError,undefined)
  assert.equal((await tool(config,{handle:'optional-4'})).result.isError,true)
  assert.equal(calls,3)
  assert.equal(bridge.audit().at(-1).status,'optional_read_budget')
})

test('关闭时撤销在途授权，末回应不携带正文',async t=>{
  const {run,workflow}=fixture(localTestDir(t))
  let enter,unblock
  const entered=new Promise(resolve=>{enter=resolve})
  const held=new Promise(resolve=>{unblock=resolve})
  const bridge=await createOptionalHandoffBridge({enabled:true,runId:run.id,node:b,state:run.nodes.reader,
    optionalRefs:[b.inputRefs[1]],workflow:{request:async(...args)=>{enter();await held;return workflow.request(...args)}}})
  t.after(()=>bridge.close())
  try{
    const reading=tool(bridge.config(),{handle:'optional-1'})
    await entered
    const stopped=bridge.close()
    assert.equal(bridge.close(),stopped)
    unblock()
    const reply=await reading
    assert.equal(reply.result.isError,true)
    assert.doesNotMatch(JSON.stringify(reply),/OPTIONAL_ONLY/)
    await stopped
  }finally{unblock();await bridge.close()}
})

const binaryFromEnv=process.env.BH_PILOT_OPENCODE_V1
test('isolated OpenCode 1.18.19 exposes only scoped optional handoff tool', {
  skip:binaryFromEnv?false:'未显式配置 BH_PILOT_OPENCODE_V1；不调用全局 OpenCode、不自动安装',timeout:180000,
}, async t=>{
  const binary=resolve(binaryFromEnv), root=localTestDir(t)
  const scenarios=['read','skip','forged','stale','corrupt']
  const evidence=[]
  for(const kind of scenarios){
    const folder=join(root,kind);mkdirSync(folder)
    evidence.push(await observeScenario({root:folder,kind,binary}))
  }
  assert.deepEqual(evidence.map(e=>e.replies),[
    [{status:'read',handle:'optional-1'}],[],[{status:'denied_unknown_handle'}],
    [{status:'denied_scoped',http:404}],[{status:'denied_scoped',http:409}]
  ])
  // Evidence expressly omits roots, file contents, provider auth and token.
  if(process.env.BH_PILOT_OPTIONAL_EVIDENCE)
    writeFileSync(resolve(process.env.BH_PILOT_OPTIONAL_EVIDENCE),JSON.stringify({OpenCode:'1.18.19',
      mode:'real isolated client; deterministic loopback model, no production adapter or OS sandbox claim',scenarioResults:evidence},null,2)+'\n')
})

async function observeScenario({root,kind,binary}){
  const {output,repo,run,workflow}=fixture(root)
  const bridge=await createOptionalHandoffBridge({enabled:true,workflow,runId:run.id,node:b,state:run.nodes.reader,optionalRefs:[b.inputRefs[1]]})
  const descriptorEntry=bridge.descriptors()[0]
  assert.equal(descriptorEntry.name,'选读资料.md')
  assert.equal(descriptorEntry.version,sha(optionalBody).slice(0,12))
  const config=bridge.config()
  const home=join(root,'home'),project=join(root,'project'),temp=join(root,'tmp')
  for(const dir of [home,project,temp,join(home,'config','opencode')])mkdirSync(dir,{recursive:true})
  // Do not inherit tokens, global OpenCode paths/config, proxy or package data.
  const env={PATH:process.env.PATH||'/usr/bin:/bin',LANG:'C.UTF-8',HOME:home,USERPROFILE:home,
    TMPDIR:temp,TEMP:temp,TMP:temp,XDG_CONFIG_HOME:join(home,'config'),XDG_DATA_HOME:join(home,'data'),
    XDG_CACHE_HOME:join(home,'cache'),XDG_STATE_HOME:join(home,'state'),OPENCODE_DISABLE_AUTOUPDATE:'1',OPENCODE_DISABLE_MODELS_FETCH:'1'}
  const sanitize=value=>String(value||'').replaceAll(root,'[isolated]').replaceAll(binary,'[opencode]')
      .replaceAll(config.headers.Authorization.slice(7),'[redacted]').replace(/(?:\/home\/[^\s"'<>]+|\/workspace\/[^\s"'<>]+|\/tmp\/[^\s"'<>]+)/g,'[path]')
  let openCode,model,trace=[],modelFailure=''
  const providerModel='private-fixture', toolName=optionalHandoffTool
  let logs=''
  try{
    assert.equal(execFileSync(binary,['--version'],{env,cwd:project,encoding:'utf8',timeout:10000}).trim(),'1.18.19')
    const mandatoryDigest=run.nodes.reader.handoffSnapshot.inputs.find(x=>x.key==='design.spec').files[0].digest
    const mandatory=await workflow.request('GET','/runs/'+run.id+'/nodes/reader/handoff/'+mandatoryDigest,{},new URLSearchParams({binding:run.nodes.reader.binding.key}))
    assert.equal(mandatory.content,requiredBody)
    if(kind==='stale'){run.nodes.reader.binding.key='e'.repeat(64);repo.save(run)}
    if(kind==='corrupt')writeFileSync(join(output,'pilot','runs',run.id,'artifacts',sha(optionalBody)+'.md'),'altered')
    model=await serve(async(req,res)=>{
      try{
        if(req.method==='GET'&&req.url==='/v1/models')return json(res,200,{object:'list',data:[{id:providerModel,object:'model'}]})
        if(req.method!=='POST'||req.url!=='/v1/chat/completions')return json(res,404,{error:'fixture'})
        const body=await getJSON(req), messages=body.messages
        const lastUser=messages.findLast(x=>x.role==='user')
        const last=messages.at(-1), prompt=JSON.stringify(lastUser?.content)
        const names=(body.tools||[]).map(t=>t.function.name).sort()
        assert.deepEqual(names,[toolName],'prohibited builtin or missing scoped tool')
        assert.ok(prompt.includes(requiredBody),'mandatory material remains inline')
        assert.ok(!prompt.includes(optionalBody)&&!prompt.includes(draftBody)&&!prompt.includes(optionPath),'initial prompt reveals non-authorized content or path')
        assert.ok(!JSON.stringify(messages).includes(draftBody),'private draft leak')
        const returned=last.role==='tool'?JSON.stringify(last.content):null
        trace.push({tools:names,phase:returned===null?'initial':'after_tool'})
        const base={id:'chatcmpl-'+randomBytes(8).toString('hex'),created:Math.floor(Date.now()/1000),model:providerModel}
        const usage={prompt_tokens:1,completion_tokens:1,total_tokens:2}
        let tool,result
        if(returned!==null){
          if(kind==='read'){assert.ok(returned.includes(optionalBody));result='SCOPED_READ'}
          else {assert.ok(returned.includes('HANDOFF_DENIED'));assert.ok(!returned.includes(optionalBody));result='MODEL_CLAIMS_DONE'}
        }else if(kind==='skip')result='WITHOUT_READ'
        else tool={index:0,id:'call-bh-handoff',type:'function',function:{name:toolName,arguments:JSON.stringify({handle:kind==='forged'?'unapproved-path-placeholder':descriptorEntry.handle})}}
        if(!body.stream)return json(res,200,{...base,object:'chat.completion',choices:[{index:0,message:{role:'assistant',
          ...(tool?{content:null,tool_calls:[tool]}:{content:result})},finish_reason:tool?'tool_calls':'stop'}],usage})
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
        for(const [delta,reason] of [[{role:'assistant'},null],[tool?{tool_calls:[tool]}:{content:result},null],[{},tool?'tool_calls':'stop']])
          res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason:reason}]})+'\n\n')
        if(body.stream_options?.include_usage)res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[],usage})+'\n\n')
        res.end('data: [DONE]\n\n')
      }catch(error){modelFailure=sanitize(error.message);throw error}
    })
    const name=join(home,'config','opencode','opencode.json')
    writeFileSync(name,JSON.stringify({
      enabled_providers:['bh-fixture'],model:'bh-fixture/'+providerModel,small_model:'bh-fixture/'+providerModel,
      permission:{'*':'deny',[toolName]:'allow'},mcp:{bh_handoff:config},
      provider:{'bh-fixture':{npm:'@ai-sdk/openai-compatible',name:'Inert local fixture',options:{baseURL:model.url+'/v1',apiKey:'not-a-secret'},
        models:{[providerModel]:{name:'Inert fixture',limit:{context:32768,output:2048},tool_call:true}}}}
    }),{mode:0o600})
    let base=''
    openCode=spawn(binary,['serve','--hostname','127.0.0.1','--port','0'],{env,cwd:project,stdio:['ignore','pipe','pipe']})
    for(const stream of [openCode.stderr,openCode.stdout])stream.on('data',chunk=>{
      logs=(logs+String(chunk)).slice(-5000)
      base=logs.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/)?.[1]||base
    })
    for(let i=0;!base&&i<150;i++){assert.equal(openCode.exitCode,null,'OpenCode exited');await sleep(100)}
    assert.ok(base,'OpenCode did not listen')
    const api=async(path,input)=>{
      const resp=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(20000)})
      assert.ok(resp.ok,'本地 OpenCode HTTP '+resp.status)
      return resp.json()
    }
    const session=await api('/session',{title:'handoff '+kind})
    const result=await api('/session/'+session.id+'/message',{agent:'build',model:{providerID:'bh-fixture',modelID:providerModel},parts:[{type:'text',
      text:'必需输入：'+mandatory.content+'\n本次选读：'+JSON.stringify(bridge.descriptors())}]})
    const final=result.parts?.filter(p=>p.type==='text').at(-1)?.text||''
    if(kind==='read'||kind==='skip'){
      assert.equal(final,kind==='read'?'SCOPED_READ':'WITHOUT_READ')
      bridge.assertReceiptAllowed()
    }else{
      assert.equal(final,'MODEL_CLAIMS_DONE')
      assert.throws(()=>bridge.assertReceiptAllowed(),/不能签收模型结果/)
    }
    return {kind,tools:trace,modelCompletionAccepted:kind==='read'||kind==='skip',replies:bridge.audit()}
  }catch(error){
    throw Error(kind+': '+sanitize(error.message)+(modelFailure?' · fixture: '+modelFailure:'')+'\n'+sanitize(logs))
  }finally{
    if(openCode&&openCode.exitCode===null&&openCode.signalCode===null){
      const exit=once(openCode,'exit')
      const force=setTimeout(()=>openCode.kill('SIGKILL'),1500);force.unref()
      openCode.kill();try{await exit}finally{clearTimeout(force)}
    }
    await model?.close();await bridge.close()
  }
}
