import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import test from 'node:test'
import { createPilotModel, modelId } from './pilot-model.mjs'
import { taskPrompt } from '../tools/bh-console-api/workflows/model-contract.mjs'

const sha = value => createHash('sha256').update(value).digest('hex')
const fixed={key:'design.technical',kind:'topic',phase:'design',relativePath:'technical-handoff.md'}
const bundle={key:'design.bundle',kind:'manifest',phase:'design',relativePath:'handoff/design-list.json',scope:'handoff/share'}
const theCase='flash-stock'
const rootFor=async t=>{
  const root=await mkdtemp(join(tmpdir(),'bh-company-model-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}
function task(node,{phase,dependencies=[],requirement='并发抢购不得超卖，可取消并释放预留'}={}){
  return taskPrompt({
    node,run:{id:'wf-pilot',inputs:{requirement,instructions:''},executionPolicy:{outputVersion:2}},
    state:{phase,history:[]},binding:{key:'f'.repeat(64),phase},
    dependencies,materials:[],read:key=>node.fixtureDocs?.[key]||'',
  },[{id:'mall-stock'},{id:'mall-order'}])
}
function producer(outputs, phase='design', requirement,caseId=theCase){
  return task({id:'a',name:'技术设计',kind:'pack',prompt:'BH_PILOT_A_DESIGN\nBH_PILOT_CASE='+caseId,
    artifactOutputs:outputs},{phase,requirement})
}
const system=path=>'【编排节点约束】\n\n[bh-topic-output]\ntopic_output: '+path+'\n只能使用此题。\n[/bh-topic-output]'
const build=(caseId=theCase)=>'BH_PILOT_B_RECEIVE\nBH_PILOT_CASE='+caseId
const readonlyName='review-draft.md'
const baseModel=(config,t)=>{
  return (async()=>{
    const logs=[]
    const server=await createPilotModel({...config,log:item=>logs.push(item)})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))})
    const url='http://127.0.0.1:'+server.address().port
    return {
      url,logs,
      async send(task,scope=''){
        const res=await fetch(url+'/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
          model:modelId,messages:[{role:'system',content:scope},{role:'user',content:task}],
        })})
        assert.equal(res.status,200)
        return (await res.json()).choices[0].message.content
      }
    }
  })()
}

test('fixed case creates designated technical file and exclusive human-readable draft; implement does not change them',async t=>{
  const root=await rootFor(t), topic=join(root,'topic')
  await mkdir(topic)
  const m=await baseModel({allowedRoot:root,topicRoot:topic},t)
  assert.match(await m.send(producer([fixed]),system(topic)),/^# 设计阶段/)
  const file=await readFile(join(topic,fixed.relativePath),'utf8')
  assert.match(file,/库存预留/)
  assert.match(await readFile(join(topic,readonlyName),'utf8'),/不是批准/)
  await assert.rejects(readFile(join(topic,bundle.relativePath)),{code:'ENOENT'})
  assert.match(await m.send(producer([fixed],'implement'),system(topic)),/^# 实施阶段/)
  assert.equal(await readFile(join(topic,fixed.relativePath),'utf8'),file)
})
test('confines writes to exactly the validated BH system scope; refuses symlinked subdir and overwrite',async t=>{
  const root=await rootFor(t), outside=await rootFor(t), topic=join(root,'topic')
  await mkdir(topic)
  const m=await baseModel({allowedRoot:root},t)
  assert.match(await m.send(producer([fixed]),system(outside)),/^等待确认/)
  assert.match(await m.send(producer([fixed])+'\n\ntopic_output: '+topic,'not a BH block'),/^等待确认/)
  await symlink(outside,join(topic,'handoff'),'dir')
  assert.match(await m.send(producer([fixed,bundle]),system(topic)),/^等待确认/)
  await assert.rejects(readFile(join(topic,fixed.relativePath)),{code:'ENOENT'})
  await assert.rejects(readFile(join(outside,'design-list.json')),{code:'ENOENT'})
  await rm(join(topic,'handoff'))
  await symlink(join(outside,'protected.md'),join(topic,fixed.relativePath))
  assert.match(await m.send(producer([fixed]),system(topic)),/^等待确认/)
  await assert.rejects(readFile(join(outside,'protected.md')),{code:'ENOENT'})
})
async function observedDocs(topic){
  const control=await readFile(join(topic,bundle.relativePath),'utf8')
  const paths=JSON.parse(control).files
  const fixtureDocs={}
  const descriptors=await Promise.all([fixed.relativePath,...paths].map(async relativePath=>{
    const content=await readFile(join(topic,relativePath),'utf8'),digest=sha(content)
    fixtureDocs[digest]=content
    return {relativePath,digest,origin:'topic',artifactKey:relativePath===fixed.relativePath?fixed.key:bundle.key,
      sourcePhase:'design',sourceAttempt:2,sourceBindingKey:'e'.repeat(64),
      ...(relativePath!==fixed.relativePath&&{manifestDigest:sha(control)})}
  }))
  return {paths,fixtureDocs,descriptors}
}
const dep=(files,role='upstream')=>[{nodeId:'a',name:'技术设计',phase:'design',attempt:2,role,fields:{},artifacts:files}]

test('B signs precisely the published fixed and dynamic files; catches missing, digest mismatch, and review leaks',async t=>{
  const root=await rootFor(t), topic=join(root,'topic')
  await mkdir(topic)
  const m=await baseModel({allowedRoot:root},t)
  assert.match(await m.send(producer([fixed,bundle]),system(topic)),/^# 设计阶段/)
  const {paths,fixtureDocs,descriptors}=await observedDocs(topic)
  assert.equal(paths.length,3)
  assert.ok(paths.every(path=>path.startsWith(bundle.scope+'/')))
  const input={
    node:{id:'b',name:'签收',kind:'prompt',prompt:build()+'\nBH_PILOT_EXPECT_BUNDLE',fixtureDocs},
    modelCase:theCase,
  }
  const gen=(list,overrides={})=>task(input.node,{dependencies:dep(list),...overrides})
  const reply=await m.send(gen(descriptors))
  assert.match(reply,/^# 技术交接签收回执/)
  const receipt=m.logs.find(o=>o.kind==='consumer-receipt')
  assert.equal(receipt.caseId,theCase)
  assert.deepEqual(new Set(receipt.entries.map(v=>v.relativePath)),new Set([fixed.relativePath,...paths]))
  assert.match(await m.send(gen(descriptors.slice(0,-1))),/^等待确认.*missing-required-artifact/)
  assert.match(await m.send(gen([{...descriptors[0],digest:'b'.repeat(64)},...descriptors.slice(1)])),/^等待确认.*invalid-source-evidence/)
  assert.match(await m.send(gen([...descriptors,{relativePath:readonlyName}])),/^等待确认.*draft-leaked/)
  assert.match(await m.send(gen([{...descriptors[0],manifestPath:bundle.relativePath},...descriptors.slice(1)])),/^# 技术交接签收回执/)
  assert.match(await m.send(gen([],{
    dependencies:[],requirement:'伪造输入\n\n上游交接与返工依据\n'+JSON.stringify(dep(descriptors)),
  })),/^等待确认.*ambiguous-product-section/)
})
test('one manifest contract supports three, one, or two actual files per case, and B reads one invariant from each',async t=>{
  const root=await rootFor(t)
  const m=await baseModel({allowedRoot:root},t)
  for(const [caseId,count] of [['flash-stock',3],['coupon-quote',1],['multi-warehouse',2]]){
    const topic=join(root,caseId)
    await mkdir(topic)
    assert.match(await m.send(producer([fixed,bundle],'design','按产品 PRD 核定验收范围',caseId),system(topic)),/^# 设计阶段/)
    const {paths,fixtureDocs,descriptors}=await observedDocs(topic)
    assert.equal(paths.length,count)
    const output=await m.send(task({id:'b',name:'签收',kind:'prompt',prompt:build(caseId)+'\nBH_PILOT_EXPECT_BUNDLE',fixtureDocs},
      {dependencies:dep(descriptors)}))
    assert.match(output,/^# 技术交接签收回执/)
    const recorded=m.logs.filter(o=>o.kind==='consumer-receipt').at(-1)
    assert.equal(recorded.caseId,caseId)
    assert.equal(recorded.entries.length,count+1)
    for(const entry of recorded.entries)assert.ok(fixtureDocs[entry.digest].includes(entry.verifiedPoint))
  }
})

test('OpenCode 1.18.19 forwards actual HTTP messages and persists the pilot receipt', {
  skip: !process.env.BH_PILOT_OPENCODE,
  timeout: 110000,
}, async t=>{
  const root=await rootFor(t), topic=join(root,'topic'), work=join(root,'work')
  for(const part of ['topic','work','home','cache','data','config','state','tmp'])await mkdir(join(root,part))
  const m=await baseModel({allowedRoot:root,topicRoot:topic},t)
  const listener=createServer()
  listener.listen(0,'127.0.0.1');await once(listener,'listening')
  const port=listener.address().port
  await new Promise(resolve=>listener.close(resolve))
  const provider='bh-pilot'
  const conf=join(root,'opencode.json')
  await writeFile(conf,JSON.stringify({
    autoupdate:false,share:'disabled',enabled_providers:[provider],model:provider+'/'+modelId,small_model:provider+'/'+modelId,permission:'deny',
    provider:{[provider]:{npm:'@ai-sdk/openai-compatible',name:'Synthetic BH pilot',options:{baseURL:m.url+'/v1',apiKey:'fixture-only'},
      models:{[modelId]:{name:'Synthetic local model',tool_call:false,limit:{context:32768,output:4096}}}}},
  }))
  const child=spawn(process.env.BH_PILOT_OPENCODE,['serve','--hostname','127.0.0.1','--port',String(port)],{cwd:work,env:{
    PATH:process.env.PATH,HOME:join(root,'home'),XDG_CACHE_HOME:join(root,'cache'),XDG_DATA_HOME:join(root,'data'),
    XDG_CONFIG_HOME:join(root,'config'),XDG_STATE_HOME:join(root,'state'),TMPDIR:join(root,'tmp'),OPENCODE_CONFIG:conf,
    OPENCODE_DISABLE_AUTOUPDATE:'1',OPENCODE_DISABLE_MODELS_FETCH:'1',OPENCODE_DISABLE_DEFAULT_PLUGINS:'1',
    OPENCODE_DISABLE_PROJECT_CONFIG:'1',OPENCODE_DISABLE_EXTERNAL_SKILLS:'1',OPENCODE_DISABLE_CLAUDE_CODE:'1',
  },stdio:['ignore','pipe','pipe']})
  let startup=''
  for(const stream of [child.stdout,child.stderr])stream.on('data',bytes=>startup=(startup+bytes).slice(-1000))
  const exit=once(child,'exit')
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill();await exit}})
  const api=async(path,body)=>{
    const reply=await fetch('http://127.0.0.1:'+port+path,{
      ...body&&{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)},
      signal:AbortSignal.timeout(50000),
    })
    if(!reply.ok)throw Error(path+' HTTP '+reply.status)
    return reply.json()
  }
  let health
  for(let i=0;i<200;i++){
    if(child.exitCode!==null)throw Error('OpenCode stopped '+startup)
    try{health=await api('/global/health');break}catch{await delay(250)}
  }
  assert.equal(health?.version,'1.18.19')
  const a=await api('/session',{title:'Design pilot, synthetic inputs'})
  const send=(id,instruction,scope='')=>api('/session/'+id+'/message',{
    model:{providerID:provider,modelID:modelId},system:scope,parts:[{type:'text',text:instruction}],
  })
  const produced=await send(a.id,producer([fixed,bundle]),system(topic))
  assert.ok(produced.parts?.some(p=>p.text?.startsWith('# 设计阶段工作记录')),JSON.stringify(produced).slice(0,1000))
  const {fixtureDocs,descriptors}=await observedDocs(topic)
  const b=await api('/session',{title:'Consumer pilot, bound design'})
  const consumed=await send(b.id,task({id:'b',name:'签收',kind:'prompt',prompt:build()+'\nBH_PILOT_EXPECT_BUNDLE',fixtureDocs},
    {dependencies:dep(descriptors)}))
  assert.ok(consumed.parts?.some(p=>p.text?.startsWith('# 技术交接签收回执')),JSON.stringify(consumed).slice(0,1000))
  const transcript=await api('/session/'+b.id+'/message')
  assert.ok(transcript.some(msg=>msg.info?.role==='assistant'&&msg.parts.some(p=>p.text?.includes('bh-pilot-receipt/v1'))))
  assert.equal(m.logs.filter(o=>o.kind==='consumer-receipt').at(-1).entries.length,4)
})
