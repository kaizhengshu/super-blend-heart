import {createServer} from 'node:http'
import {createHash,randomUUID,timingSafeEqual} from 'node:crypto'
import {appendFileSync} from 'node:fs'
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gzipSync,gunzipSync} from 'node:zlib'
import {portal} from './portal.mjs'
import {getScenario} from './scenarios.mjs'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const digest=/^[a-f0-9]{64}$/
const requestId=/^[a-f0-9-]{36}$/
const error=(status,message)=>Object.assign(Error(message),{status})
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))}
async function body(req){
  let bytes=0;const chunks=[]
  for await(const part of req.iterator({destroyOnReturn:false})){
    if((bytes+=part.length)>32768){req.resume();throw error(413,'请求太大')}
    chunks.push(part)
  }
  try{return JSON.parse(Buffer.concat(chunks).toString())}catch{throw error(400,'请求必须是 JSON')}
}
function matches(a,b){
  const x=Buffer.from(a||''),y=Buffer.from(b||'')
  return x.length===y.length&&timingSafeEqual(x,y)
}
async function listen(handler,port=0){
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost')
      await handler(req,res,url)
    }catch(e){json(res,e.status||500,{error:e.status?e.message:'实验室服务内部错误'})}
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve))
  return {url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(resolve=>server.close(resolve))}
}

// Intentionally no configurable external targets, commands, or SQL. Three independent
// browser/API boundaries; only version desk can start an ephemeral staging service.
export async function startCompanyReplica({root,operator,serviceToken,ports={},scenario=getScenario('mall')}){
  await mkdir(join(root,'artifacts'),{recursive:true})
  const code=await readFile(new URL('./staging-app.mjs',import.meta.url),'utf8')
  const versions=new Map(),cases=new Map(),logs=[],reports=[]
  let deployment,pending,busy=false,history=[],servers=[]
  const descriptor=({version,cap})=>({version,cap,code,...scenario.id==='mall'?{}:{pricing:{
    products:scenario.products,coupon:scenario.coupon,minimumCents:scenario.minimumCents,percentOff:scenario.percentOff
  }}})
  const scenarioSummary={id:scenario.id,label:scenario.label,case:scenario.case,products:scenario.products}
  const persist=async(name,data)=>{
    const temp=join(root,`.${name}-${randomUUID()}.tmp`)
    await writeFile(temp,JSON.stringify(data,null,2)+'\n',{mode:0o600})
    await rename(temp,join(root,name+'.json'))
  }
  const addVersion=async(version,cap)=>{
    const source=JSON.stringify(descriptor({version,cap})),commit=sha(source)
    const old=versions.get(version)
    if(old&&old.commit!==commit)throw error(409,'已登记版本不可覆盖')
    const entry={version,cap,commit};versions.set(version,entry)
    await persist('versions',[...versions.values()])
    return entry
  }
  const readyForTesting=()=>!busy&&!!deployment?.receipt.confirmed&&!!pending&&
    deployment.receipt.runId===pending.runId&&deployment.receipt.commit===pending.commit&&deployment.receipt.attempt===pending.attempt
  const stats=()=>({scenario:scenarioSummary,pending,versions:[...versions.values()],active:deployment?.receipt,deployments:history})
  const publish=async(version,cap,runId,attempt)=>{
    if(pending&&pending.runId!==runId)throw Error('本次隔离环境已有另一运行，请启动独立演练')
    if(![scenario.baselineCap,scenario.candidateCap].includes(cap))throw Error('封顶值不属于当前演练')
    const entry=await addVersion(version,cap)
    pending={version,commit:entry.commit,runId,attempt}
    await persist('expected-deployment',pending)
    return pending
  }
  const writeLog=event=>{
    const entry={...event,at:new Date().toISOString()}
    appendFileSync(join(root,'trace-events.jsonl'),JSON.stringify(entry)+'\n',{mode:0o600})
    logs.push(entry)
  }
  const publicUI=role=>(req,res,url)=>{
    if(req.method!=='GET'||url.pathname!=='/')return false
    // Cookie is set only by the startup link; values stay off the page and records.
    if(matches(url.searchParams.get('operator'),operator)){
      res.writeHead(303,{'Location':'/','Set-Cookie':'operator='+operator+'; HttpOnly; SameSite=Strict; Path=/','Referrer-Policy':'no-referrer'})
      res.end();return true
    }
    if(!authorised(req)){
      json(res,401,{error:'请通过启动程序提供的操作员入口打开'});return true
    }
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"})
    res.end(portal(role));return true
  }
  function authorised(req,allowService=false){
    const cookie=String(req.headers.cookie||'').split(/;\s*/).find(x=>x.startsWith('operator='))?.slice(9)
    return (allowService&&matches(req.headers.authorization,'Bearer '+serviceToken))||matches(cookie,operator)
  }
  function protectedAPI(req,allowService=false){
    if(!authorised(req,allowService))throw error(401,'需要实验室授权')
    if(req.method==='POST'&&String(req.headers['content-type']).split(';')[0]!=='application/json')
      throw error(415,'仅接收 application/json')
  }
  try{
    const release=await listen(async(req,res,url)=>{
      if(publicUI('release')(req,res,url))return
      protectedAPI(req)
      if(req.method==='GET'&&url.pathname==='/api/versions')return json(res,200,stats())
      if(req.method==='POST'&&url.pathname==='/api/deploy'){
        const {version}=await body(req)
        if(!pending||pending.version!==version||!versions.has(version))throw error(409,'必须部署当前流程登记的待测版本')
        if(busy)throw error(409,'正在部署')
        if(deployment?.receipt.commit===pending.commit&&deployment.receipt.runId===pending.runId&&deployment.receipt.attempt===pending.attempt)
          return json(res,200,deployment.receipt)
        busy=true
        let app
        try{
          const declared={...pending},v=versions.get(version)
          const packed=gzipSync(JSON.stringify(descriptor(v)))
          const build=sha(packed)
          const archive=join(root,'artifacts',build+'.json.gz')
          await writeFile(archive,packed,{mode:0o600})
          const actual=await readFile(archive)
          if(sha(actual)!==build)throw Error('制品损坏')
          const packaged=JSON.parse(gunzipSync(actual))
          if(sha(JSON.stringify(packaged))!==declared.commit)throw Error('源版本不匹配')
          const entry=join(root,'artifacts',build+'.mjs')
          await writeFile(entry,packaged.code,{mode:0o600})
          const {startStaging}=await import(pathToFileURL(entry))
          app=await startStaging({build,cap:packaged.cap,log:writeLog,pricing:packaged.pricing})
          const health=await fetch(app.url+'/healthz',{signal:AbortSignal.timeout(3000)})
          const ready=await health.json()
          if(!health.ok||ready.build!==build||(!pending||pending.commit!==declared.commit||pending.runId!==declared.runId||pending.attempt!==declared.attempt))throw Error('部署版本校验未通过')
          const receipt={...declared,build,environment:'lab-staging',deployedAt:new Date().toISOString(),confirmed:false}
          await persist('deployments',[...history,receipt])
          await deployment?.app.close()
          deployment={app,receipt};app=null;history.push(receipt)
          return json(res,201,receipt)
        }finally{busy=false;await app?.close()}
      }
      if(req.method==='POST'&&url.pathname==='/api/confirm'){
        const {build}=await body(req)
        const active=deployment?.receipt
        if(busy||!active||active.build!==build||active.runId!==pending?.runId||active.commit!==pending?.commit||active.attempt!==pending?.attempt)throw error(409,'只可确认本轮实际部署的制品')
        if(active.confirmed)return json(res,200,active)
        active.confirmed=true;active.confirmedAt=new Date().toISOString()
        await persist('deployments',history)
        return json(res,200,active)
      }
      throw error(404,'不存在的版本操作')
    },ports.release);servers.push(release)
    const qa=await listen(async(req,res,url)=>{
      if(publicUI('qa')(req,res,url))return
      protectedAPI(req,req.method==='GET'||url.pathname==='/api/run')
      if(req.method==='GET'&&url.pathname==='/api/cases')return json(res,200,{scenario:scenarioSummary,cases:[...cases.values()],reports,release:deployment?.receipt,pending,readyForTesting:readyForTesting()})
      if(req.method==='POST'&&url.pathname==='/api/cases'){
        const {id,sku,quantity,expectedDiscountCents}=await body(req)
        if(!/^[A-Z0-9-]{1,40}$/.test(id)||!scenario.products.some(row=>row[0]===sku)||!Number.isInteger(quantity)||quantity<1||quantity>20||
           !Number.isInteger(expectedDiscountCents)||expectedDiscountCents<0)throw error(422,'用例字段不合法')
        if(cases.has(id))throw error(409,'要修改预期，请明确创建新用例编号')
        const item={id,sku,quantity,expectedDiscountCents}
        cases.set(id,item);await persist('cases',[...cases.values()])
        return json(res,201,item)
      }
      if(req.method==='POST'&&url.pathname==='/api/run'){
        const {id,runId,attempt,expectedBuild}=await body(req)
        const asService=matches(req.headers.authorization,'Bearer '+serviceToken)
        if(asService&&(!/^wf-[a-f0-9]{32}$/.test(runId)||!Number.isInteger(attempt)))throw error(422,'BH 调用必须绑定实例和尝试')
        const c=cases.get(id),active=deployment
        if(!readyForTesting()||(runId!==undefined&&(runId!==pending.runId||attempt!==pending.attempt)))
          throw error(409,'当前候选未部署并确认；上轮构建只可查看历史')
        if(!asService&&expectedBuild!==active.receipt.build)
          throw error(409,'显示的测试构建已变化，请刷新后再运行；没有执行请求')
        if(!c)throw error(404,'用例不存在')
        const {build,version}=active.receipt,traceId=randomUUID()
        const call=async(path,payload)=>{
          const r=await fetch(active.app.url+path,{method:'POST',headers:{'content-type':'application/json','x-trace-id':traceId,'x-build':build},
            signal:AbortSignal.timeout(4000),body:JSON.stringify(payload)})
          if(r.headers.get('x-build')!==build||r.headers.get('x-trace-id')!==traceId)throw error(409,'测试响应来自其他版本或 Trace')
          return {status:r.status,body:await r.json()}
        }
        const lookup=await call('/api/products/lookup',{sku:c.sku})
        // Chain the returned SKU from the first response, never a caller-supplied URL.
        const quote=lookup.status===200?await call('/api/checkout/quote',{sku:lookup.body.sku,quantity:c.quantity,coupon:scenario.coupon}):null
        if(deployment!==active||deployment.receipt.attempt!==pending?.attempt||deployment.receipt.commit!==pending?.commit)throw error(409,'测试期间版本发生变化，结果不能验收')
        const subtotal=lookup.body.unitPriceCents*c.quantity
        const result={id,build,version,runId:active.receipt.runId,candidateAttempt:active.receipt.attempt,traceId,lookup,quote,expectedDiscountCents:c.expectedDiscountCents,
          pass:lookup.status===200&&lookup.body.sku===c.sku&&quote?.status===200&&quote.body.subtotalCents===subtotal&&
             quote.body.discountCents===c.expectedDiscountCents&&quote.body.totalCents===subtotal-c.expectedDiscountCents}
        reports.push(result);await persist('results-'+traceId,result)
        return json(res,200,result)
      }
      throw error(404,'不存在的用例操作')
    },ports.qa);servers.push(qa)
    const log=await listen(async(req,res,url)=>{
      if(publicUI('log')(req,res,url))return
      protectedAPI(req,true)
      if(req.method==='GET'&&url.pathname==='/api/logs'){
        const traceId=url.searchParams.get('traceId'),build=url.searchParams.get('build')
        if(!requestId.test(traceId)||!digest.test(build))throw error(422,'必须同时提供实际 Trace ID 和制品 SHA-256')
        return json(res,200,{traceId,build,events:logs.filter(e=>e.traceId===traceId&&e.build===build)})
      }
      throw error(404,'不存在的日志操作')
    },ports.log);servers.push(log)
    return {release:release.url,qa:qa.url,log:log.url,publish,snapshot:stats,reports:()=>reports.slice(),
      testedSource:async build=>{
        if(!digest.test(build))throw Error('制品标识无效')
        const archive=await readFile(join(root,'artifacts',build+'.json.gz'))
        if(sha(archive)!==build)throw Error('制品已变更')
        const source=join(root,'artifacts',build+'.mjs')
        if(await readFile(source,'utf8')!==JSON.parse(gunzipSync(archive)).code)throw Error('解包源码与制品内容不一致')
        return source
      },close:async()=>{
      await Promise.all(servers.map(s=>s.close()));await deployment?.app.close();await persist('trace-events',logs)
    }}
  }catch(e){await Promise.all(servers.map(s=>s.close()));throw e}
}
