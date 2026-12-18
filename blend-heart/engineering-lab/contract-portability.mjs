import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {randomBytes,createHash} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {cp,mkdir,mkdtemp,readFile,realpath,symlink,writeFile} from 'node:fs/promises'
import {delimiter,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {parseArgs} from 'node:util'
import {installConsole,startConsole} from '../agentic-workflow/tests/helpers/isolated-console.mjs'
import {startCompanyReplica} from './company-replica/platforms.mjs'
import {initiate,replay,startWorkflowControl} from './company-replica/workflow.mjs'

const {values}=parseArgs({options:{runtime:{type:'string'},opencode:{type:'string'},scenario:{type:'string',multiple:true}}})
assert.ok(values.runtime&&values.opencode,'--runtime <隔离目录> --opencode <本地 v1 程序> 必填')
const allowed=values.scenario||['script','matt','matt-invalid']
assert.ok(new Set(allowed).size===allowed.length&&allowed.every(x=>['script','matt','matt-invalid'].includes(x)),'场景无效')
const parent=resolve(values.runtime);await mkdir(parent,{recursive:true})
const binPath=await realpath(values.opencode)
const keep=['PATH','Path','PATHEXT','SYSTEMROOT','SystemRoot','SystemDrive','WINDIR','TEMP','TMP','TMPDIR','LANG','LC_ALL','TZ']
const clean=Object.fromEntries(Object.entries(process.env).filter(([k])=>keep.includes(k)))
const empty=Object.fromEntries(Object.keys(process.env).filter(k=>!keep.includes(k)).map(k=>[k,undefined]))
const checksum=value=>createHash('sha256').update(value).digest('hex')
const configFormat={sections:['范围','接口','验收'],designCheck:'核对需求范围、接口与验收项'}
const model='bh-lab-fixture'
const mode='actual OpenCode v1 process, local deterministic response (not a live AI provider)'

const good=`# 商城优惠券详细设计

## 范围
SAVE10 满 5000 分九折，从最多抵扣 1000 分改为 1500 分。不涉及真实支付。使用服务端 SKU 单价。

## 接口
先调用商品查价获取标准 SKU，再调用结算报价，金额取整数分；同一制品 SHA-256 与 trace 贯穿两步。

## 验收
keyboard 数量 2，旧版本最多抵扣 1000 分，正确版本最多抵扣 1500 分。实查两个接口、参数化 SQL 和业务日志。
`
const wrong=`# 商城详细设计

## 范围
结算页调整展示顺序和配色，不改优惠券规则。

## 接口
复用商品查价和结算报价接口，保留旧版折扣封顶。
`
const text=m=>typeof m?.content==='string'?m.content:Array.isArray(m?.content)?m.content.filter(x=>x.type==='text').map(x=>x.text).join('\n'):''
function json(res,status,body){res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body))}

async function startModel(negative){
  const requests=[]
  const server=createServer(async(req,res)=>{
    try{
      if(req.method==='GET'&&req.url==='/v1/models')return json(res,200,{object:'list',data:[{id:model,object:'model',created:0,owned_by:'isolated-lab'}]})
      if(req.method!=='POST'||req.url!=='/v1/chat/completions')return json(res,404,{error:{message:'not supported'}})
      const chunks=[];let bytes=0
      for await(const chunk of req){if((bytes+=chunk.length)>1048576)return json(res,413,{error:{message:'too large'}});chunks.push(chunk)}
      const body=JSON.parse(Buffer.concat(chunks))
      const task=text(body.messages?.findLast(m=>m.role==='user'))
      const phase=task.match(/^当前阶段\s+(.+)$/m)?.[1]||''
      if(body.model!==model)return json(res,422,{error:{message:'wrong fixture model'}})
      const kinds=phase.startsWith('详细设计')?'design':phase.startsWith('按已确认')?'implement':phase.startsWith('补齐并执行')?'test':''
      const runTask=task.includes('BH_PORTABLE_DESIGN')&&!!kinds
      // The alternate emits a legitimate Markdown report, but without the
      // required acceptance section and with the wrong product scope.
      let content=runTask?(negative?wrong:kinds==='design'?good:
        good.replace('# 商城优惠券详细设计',kinds==='implement'?'# 实现阶段交接记录':'# 单元测试阶段交接记录')+
        '\n本轮仅验证阶段交接，实际公司式测试由部署后的验收节点执行。\n'):task.trim()==='请只回复 OK，用于连接检测。'?'OK':'等待确认：非实验室操作'
      const envelope=task.match(/^BH_RESULT (\{[^\n]+\})$/m)
      if(runTask&&envelope)content+='\nBH_RESULT '+JSON.stringify({...JSON.parse(envelope[1]),outcome:'pass',completed:true,summary:'已返回本轮结构化设计候选'})
      requests.push({phase:kinds||'probe',responseDigest:checksum(content),simulated:runTask})
      const base={id:'chatcmpl-'+randomBytes(8).toString('hex'),created:Math.floor(Date.now()/1000),model}
      const usage={prompt_tokens:1,completion_tokens:1,total_tokens:2}
      if(!body.stream)return json(res,200,{...base,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content},finish_reason:'stop'}],usage})
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
      for(const [delta,end] of [[{role:'assistant',content:''},null],[{content},null],[{},'stop']])
        res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason:end}]})+'\n\n')
      if(body.stream_options?.include_usage)res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',choices:[],usage})+'\n\n')
      res.end('data: [DONE]\n\n')
    }catch{return json(res,422,{error:{message:'invalid fixture request'}})}
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  return {url:'http://127.0.0.1:'+server.address().port,requests,close:()=>new Promise(r=>server.close(r))}
}

function alternate(raw){
  const n=structuredClone(raw)
  const producer=n.steps.flatMap(step=>step.nodes).find(node=>node.id==='design')
  assert.equal(producer.kind,'script')
  assert.deepEqual(producer.artifactOutputs,[{key:'design.spec',kind:'report',relativePath:'design.md'}])
  delete producer.scriptId
  Object.assign(producer,{kind:'pack',packId:'mattpocock',designGate:true,checklist:[configFormat.designCheck],
    prompt:'BH_PORTABLE_DESIGN\n核对已确认的商城优惠券封顶改动；按范围、接口、验收三个二级章节提供真实的阶段说明。不发布生产。',
    expected:'商城流程阶段记录',documentRule:'sections',sections:configFormat.sections})
  producer.artifactOutputs[0].phase='design'
  return n
}
function outer(raw){
  const n=structuredClone(raw)
  const step=n.steps.find(s=>s.nodes.some(x=>x.id==='design'))
  step.nodes=step.nodes.map(x=>x.id!=='design'?x:{id:x.id,name:x.name,systemId:x.systemId,inputRefs:x.inputRefs,
    artifactOutputs:x.artifactOutputs.map(({phase,...slot})=>slot)})
  return checksum(JSON.stringify(n))
}

async function evaluate(variant){
  const root=await mkdtemp(join(parent,'contract-'+variant+'-'))
  const operator=randomBytes(24).toString('hex'), serviceToken=randomBytes(32).toString('hex')
  const home=join(root,'user'),config=join(home,'config','opencode'),bin=join(root,'bin')
  let platform,control,modelServer,backend
  let definition,baselineOuter,saved,designSignoff=0
  try{
    const isolated=installConsole(root)
    const entry=join(isolated.root,'tools/bh-console-api/index.mjs')
    const code=await readFile(entry,'utf8');assert.ok(code.includes('server.listen(PORT, async'))
    await writeFile(entry,code.replace('server.listen(PORT, async','server.listen(PORT, "127.0.0.1", async'))
    await cp(new URL('./projects/',import.meta.url),join(root,'projects'),{recursive:true})
    await mkdir(config,{recursive:true});await mkdir(bin)
    await symlink(binPath,join(bin,'opencode'))
    modelServer=await startModel(variant==='matt-invalid')
    await writeFile(join(config,'opencode.json'),JSON.stringify({
      enabled_providers:['bh-lab'],model:'bh-lab/'+model,small_model:'bh-lab/'+model,
      provider:{'bh-lab':{npm:'@ai-sdk/openai-compatible',name:'BH isolated lab',
        options:{baseURL:modelServer.url+'/v1',apiKey:'fixture-not-a-secret'},
        models:{[model]:{name:'BH lab',limit:{context:32768,output:2048},tool_call:false}}}}
    }),{mode:0o600})
    const env={...clean,HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:join(home,'config'),XDG_DATA_HOME:join(home,'data'),
      XDG_CACHE_HOME:join(home,'cache'),XDG_STATE_HOME:join(home,'state'),PATH:bin+delimiter+(clean.PATH||''),
      LANG:'C.UTF-8',OPENCODE_DISABLE_AUTOUPDATE:'1',OPENCODE_DISABLE_MODELS_FETCH:'1'}
    const version=execFileSync(join(bin,'opencode'),['--version'],{env,encoding:'utf8',timeout:10000}).trim()
    assert.match(version,/^1\./,'只运行 OpenCode v1')
    platform=await startCompanyReplica({root,operator,serviceToken})
    control=await startWorkflowControl({replica:platform,serviceToken,root})
    backend=await startConsole({...isolated,env:{...empty,...env,SUPERAGENT_ENABLED:'1',
      BH_BATCH_STUB:'0',BH_CONFIG_HOME:home,BLEND_HEART_USER_CONFIG:home,
      BH_ISOLATED_DEV:'1',BH_WORKFLOW_PUBLISH:'0',BH_WORKFLOW_OUTPUT:join(root,'output'),BH_LAB_COMPANY_REPLICA:'1',
      BH_LAB_CONTROL_URL:control.url,BH_LAB_CONTROL_TOKEN:serviceToken}})
    const imported=await backend.http('/api/v1/config/systems/import',{sourcePath:join(root,'projects'),selections:[{id:'mall',folderName:'mall'}]})
    assert.equal(imported.added[0]?.id,'mall')
    for(let i=0;i<100;i++){
      const catalog=await backend.api('/catalog')
      if(catalog.capabilities.model){
        assert.ok(catalog.packs.some(x=>x.id==='mattpocock'))
        break
      }
      if(i===99)throw Error('未验证实际 OpenCode 连接 '+backend.log())
      await delay(450)
    }
    const api=async(path,body,...args)=>{
      if(path==='/templates'){
        baselineOuter=outer(body.template)
        definition=variant==='script'?body.template:alternate(body.template)
        assert.equal(outer(definition),baselineOuter,'不得修改外围流程与消费协议')
        const result=await backend.api(path,{...body,template:definition},...args)
        saved=result.template
        return result
      }
      const result=await backend.api(path,body,...args)
      if(variant==='matt'&&path.endsWith('/tick')&&result.run?.nodes.design.review==='design'){
        designSignoff++
        assert.equal(result.run.nodes.candidate.attempt,0)
        assert.equal(result.run.nodes.design.publishedArtifacts,undefined)
        await backend.api(path.slice(0,-5)+'/commands',{type:'approve',nodeId:'design',revision:result.run.revision,
          checked:[configFormat.designCheck],note:'隔离实验人工确认脚本：审核固定报告并验证下游尚未派工'})
      }
      return result
    }
    const initial=await initiate({api})
    const path='/runs/'+initial.id
    const evidence={scenario:variant,mode,opencodeVersion:version,templateId:saved.id,templateDigest:saved.digest,outerGraph:baselineOuter,runId:initial.id}
    if(variant==='matt-invalid'){
      let {run}=await backend.api(path)
      const gate=definition.steps.flatMap(s=>s.nodes).find(x=>x.id==='discussion')
      let approved=false
      for(let i=0;i<125;i++){
        ;({run}=await backend.api(path))
        if(run.nodes.design.status==='failed')break
        if(!approved&&run.nodes.discussion.review==='human'){
          await backend.api(path+'/commands',{type:'approve',nodeId:'discussion',revision:run.revision,checked:gate.checklist,
            note:'隔离演练：确认需求后由程序检查错误设计'})
          approved=true
        }
        await backend.api(path+'/tick',{})
        await delay(200)
      }
      const bad=run.nodes.design
      assert.equal(bad.status,'failed')
      assert.equal(bad.receipt.outcome,'pass','应验证模型自报完成仍不能通过程序验收')
      assert.equal(bad.receipt.program.status,'rejected')
      const receipt=bad.receipt.artifacts.find(x=>x.name==='design.md')
      assert.equal(receipt.digest,checksum(wrong.trim()),'错误产物确已实际归档，而非丢失回执')
      assert.equal(bad.publishedArtifacts,undefined)
      for(const id of ['candidate','deploy-proof','qa','quality','archive']){
        assert.equal(run.nodes[id].attempt,0)
        assert.equal(run.nodes[id].execution,undefined)
      }
      assert.equal(platform.snapshot().pending,undefined)
      Object.assign(evidence,{status:'blocked-correctly',blockedBy:bad.reason,rejectedArtifactDigest:receipt.digest,
        decision:bad.receipt.program,consumerDispatched:false,modelCalls:modelServer.requests.filter(x=>x.simulated)})
    }else{
      const verification=await replay({backend:{api},replica:platform,token:serviceToken,operator,initial,root,probe:true})
      const {run}=await backend.api(path)
      const source=run.nodes.design.publishedArtifacts.find(x=>x.artifactKey==='design.spec')
      const candidate=run.nodes.candidate
      const frozen=row=>row.boundInputs.flatMap(d=>d.artifacts).find(a=>a.artifactKey==='design.spec')
      for(const row of [...candidate.history.filter(h=>h.receipt?.outcome==='pass'),candidate]){
        assert.equal(frozen(row).digest,source.digest)
        assert.equal(frozen(row).sourceBindingKey,source.sourceBindingKey)
      }
      assert.equal(run.delivery.status,'published')
      if(variant==='matt'){
        assert.equal(source.sourcePhase,'design');assert.equal(source.releaseAttempt,3)
        assert.equal(source.digest,checksum(good.trim()))
        assert.notEqual(run.nodes.design.receipt.artifacts[0].digest,source.digest,'下游必须拿到设计版，不能误拿最后阶段正文')
        assert.equal(designSignoff,1)
        assert.deepEqual(run.nodes.design.phaseSources,[1,2])
        assert.ok(modelServer.requests.filter(x=>x.simulated).some(x=>x.phase==='test'))
      }else assert.equal(source.sourcePhase,undefined)
      const {content}=await backend.api(path+'/report')
      await writeFile(join(root,'bh-report.md'),content)
      Object.assign(evidence,{status:'done',verification,
        contract:{source:{key:source.artifactKey,phase:source.sourcePhase,attempt:source.sourceAttempt,
          releaseAttempt:source.releaseAttempt,digest:source.digest},
          consumer:{node:'candidate',key:frozen(candidate).artifactKey,digest:frozen(candidate).digest}},
        designSignoff,modelCalls:modelServer.requests.filter(x=>x.simulated)})
    }
    await writeFile(join(root,'contract-portability.json'),JSON.stringify(evidence,null,2)+'\n')
    return evidence
  }catch(e){
    throw Error(variant+': '+e.message+'\n'+(backend?.log()||''),{cause:e})
  }finally{
    await backend?.stop()
    await control?.close()
    await platform?.close()
    await modelServer?.close()
  }
}
try{
  const results=[]
  for(const variant of allowed)results.push(await evaluate(variant))
  assert.equal(new Set(results.map(x=>x.outerGraph)).size,1)
  const script=results.find(x=>x.scenario==='script'),pack=results.find(x=>x.scenario==='matt')
  if(script&&pack){
    assert.notEqual(script.templateDigest,pack.templateDigest)
    assert.deepEqual(script.verification.results.map(x=>[x.discount,x.pass]),pack.verification.results.map(x=>[x.discount,x.pass]))
  }
  const file=join(parent,'contract-portability-summary.json')
  await writeFile(file,JSON.stringify({sameOuterGraph:true,distinctProducerTemplates:!!(script&&pack),results},null,2)+'\n')
  console.log('CONTRACT_PORTABILITY_OK',file)
}catch(e){console.error(e.stack);process.exitCode=1}
