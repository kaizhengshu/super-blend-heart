import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {validatedHandoffSnapshot} from '../../agentic-workflow/workflow/domain/handoff-snapshot.mjs'
import {sha} from '../../agentic-workflow/workflow/data.mjs'

const auditLimit=32
const maxFileBytes=16*1024
const maxAttemptBytes=48*1024
const shaPattern=/^[a-f0-9]{64}$/
const keyPattern=/^[A-Za-z0-9][\w.-]{0,95}$/
export const optionalHandoffTool='bh_handoff_read'
const equal=(left,right)=>{
  const a=Buffer.from(left||''),b=Buffer.from(right)
  return a.length===b.length&&timingSafeEqual(a,b)
}
function sameKey(want,have){return want.nodeId===have.nodeId&&want.key===have.key}
function display(name){
  // The approved filename is visible but its producer's folder layout is not.
  return String(name||'').split(/[\\/]/).at(-1).replace(/[\u0000-\u001f]/g,'').slice(0,240)
}

/**
 * Explicit single-attempt lab bridge. Runs only if created with enabled:true.
 * No model-supplied path, digest, source binding, external host or recipients.
 * Caller must not include these optional bodies in the initial model prompt, and
 * must consult assertReceiptAllowed() before accepting the model's result.
 */
export async function createOptionalHandoffBridge({enabled=false,workflow,runId,node,state,optionalRefs}){
  if(!enabled)return null
  assert.match(runId,/^wf-[a-f0-9]{32}$/)
  assert.ok(keyPattern.test(node?.id)&&state?.id===node.id&&state?.status==='running'&&
    state.binding?.nodeId===node.id&&state.binding?.attempt===state.attempt&&shaPattern.test(state.binding?.key)&&
    state.binding?.missionId===runId&&shaPattern.test(state.binding?.handoffInputsDigest),'需真实当前冻结尝试')
  assert.ok(Array.isArray(optionalRefs)&&optionalRefs.length>0&&optionalRefs.length<=12,'请显式声明选读交接项')
  assert.ok(new Set(optionalRefs.map(ref=>ref.nodeId+'/'+ref.key)).size===optionalRefs.length,'选读交接项重复')
  const snapshot=validatedHandoffSnapshot(node,state)
  assert.ok(snapshot,'选读交接快照无效')
  const phase=state.binding.phase
  const items=snapshot.inputs.filter(input=>optionalRefs.some(ref=>sameKey(ref,input)))
  assert.equal(items.length,optionalRefs.length,'不能将未订阅的文件提升为可选输入')
  const authorization=new Map(),descriptors=[]
  for(const input of items){
    const rules=node.packProfile?.values?.filter(r=>r.source==='file'&&sameKey(input,r.value||{}))||[]
    assert.ok(!rules.length||rules.some(rule=>!rule.stage||rule.stage===phase),'当前 Pack 阶段未获选读授权')
    assert.ok(input.files.length,'选读交接项没有已冻结版本')
    for(const file of input.files){
      assert.ok(shaPattern.test(file.digest)&&display(file.name)&&Number.isSafeInteger(file.size)&&file.size>0,'选读版本元数据无效')
      const handle='optional-'+(authorization.size+1)
      authorization.set(handle,{digest:file.digest,size:file.size})
      descriptors.push({handle,name:display(file.name),version:file.digest.slice(0,12),size:file.size,sourceAttempt:file.sourceAttempt,
        ...(file.sourcePhase&&{sourcePhase:file.sourcePhase})})
    }
  }
  assert.ok(descriptors.length<=12,'单次试点最多展示 12 份选读文件')
  const audit=[], token=randomBytes(32).toString('hex'), binding=state.binding.key, nodeId=node.id
  const readHandles=new Set()
  let fatal=false,host,closed=false,reading=false,closePromise,bytesSent=0
  const record=event=>{if(audit.length<auditLimit)audit.push(event)}
  const server=createServer(async(req,res)=>{
    const json=(status,result)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(result))}
    if(req.url!=='/mcp'||req.headers.host!==host||!equal(req.headers.authorization,'Bearer '+token))return json(401,{error:'not authorized'})
    if(req.method!=='POST'){res.writeHead(405);return res.end()}
    let raw='';
    try{
      for await(const chunk of req){
        raw+=chunk
        if(raw.length>16384)return json(413,{error:'request too large'})
      }
      const msg=JSON.parse(raw)
      if(msg.id===undefined){res.writeHead(202);return res.end()}
      const result=body=>json(200,{jsonrpc:'2.0',id:msg.id,result:body})
      if(msg.method==='initialize')return result({protocolVersion:msg.params.protocolVersion,capabilities:{tools:{}},
        serverInfo:{name:'bh-handoff-isolated',version:'0.1.0'}})
      if(msg.method==='tools/list')return result({tools:[{name:'read',description:'只读任务内列出的授权选读句柄，不能传路径、任意摘要或 URL。',
        inputSchema:{type:'object',properties:{handle:{type:'string'}},required:['handle'],additionalProperties:false}}]})
      if(msg.method==='ping')return result({})
      if(msg.method!=='tools/call')return json(200,{jsonrpc:'2.0',id:msg.id,error:{code:-32601,message:'unsupported method'}})
      const reject=(status,http)=>{
        fatal=true
        record({status,...(http&&{http})})
        return result({isError:true,content:[{type:'text',text:'HANDOFF_DENIED'+(http?'_'+http:'')}]})
      }
      if(closed||fatal)return reject('attempt_already_blocked')
      const args=msg.params?.arguments
      const file=msg.params?.name==='read'&&args&&Object.keys(args).length===1?authorization.get(args.handle):undefined
      if(!file)return reject('denied_unknown_handle')
      if(reading)return reject('denied_concurrent_read')
      if(readHandles.has(args.handle))return reject('denied_repeated_handle')
      if(file.size>maxFileBytes||bytesSent+file.size>maxAttemptBytes)return reject('optional_read_budget')
      readHandles.add(args.handle)
      reading=true
      try{
        const body=await workflow.request('GET','/runs/'+runId+'/nodes/'+nodeId+'/handoff/'+file.digest,{},new URLSearchParams({binding}))
        // A second call or adapter shutdown may revoke the attempt while
        // this read awaited the host. Check again before sending any bytes.
        if(closed||fatal)return reject('attempt_already_blocked')
        if(typeof body?.content!=='string'||Buffer.byteLength(body.content)!==file.size||sha(body.content)!==file.digest)return reject('denied_scoped',409)
        bytesSent+=file.size
        record({status:'read',handle:args.handle})
        return result({content:[{type:'text',text:body.content}]})
      }catch(error){return reject('denied_scoped',error.status===404||error.status===409?error.status:500)}
      finally{reading=false}
    }catch{return json(422,{error:'invalid request'})}
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  host='127.0.0.1:'+server.address().port
  return {
    descriptors:()=>structuredClone(descriptors),
    audit:()=>structuredClone(audit),
    assertReceiptAllowed:()=>{assert.ok(!closed&&!fatal&&!reading,'选读授权未核实或仍在读取，不能签收模型结果')},
    // Private ephemeral transport configuration; never include in UI, logs or receipts.
    config:()=>({type:'remote',url:'http://'+host+'/mcp',headers:{Authorization:'Bearer '+token},oauth:false}),
    close:()=>{
      closed=true
      return closePromise??=new Promise((resolve,reject)=>{
        // A stalled client must not keep this private capability alive.
        const cutoff=setTimeout(()=>server.closeAllConnections(),2500);cutoff.unref()
        server.close(error=>{clearTimeout(cutoff);error?reject(error):resolve()})
      })
    }
  }
}
