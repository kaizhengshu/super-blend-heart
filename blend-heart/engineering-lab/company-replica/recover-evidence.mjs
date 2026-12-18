// Offline evidence verification only. Never starts a service, sends requests,
// executes packaged code, writes a cursor, or opens local-access.json.
import {createHash} from 'node:crypto'
import {constants} from 'node:fs'
import {lstat,open,readdir,realpath} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {gunzipSync} from 'node:zlib'
import {getScenario} from './scenarios.mjs'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const digest=/^[a-f0-9]{64}$/
const trace=/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
const run=/^wf-[a-f0-9]{32}$/
const version=/^(mall|travel)-test-[12]$/
const date=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))
const pos=x=>Number.isSafeInteger(x)&&x>0
const cents=x=>Number.isSafeInteger(x)&&x>=0
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const check=(ok,file,message)=>{if(!ok)throw Error(file+'：'+message)}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const matching=(pattern,x)=>typeof x==='string'&&pattern.test(x)
const keys=(o,list)=>Object.fromEntries(list.filter(k=>Object.hasOwn(o,k)).map(k=>[k,o[k]]))
const candidateKeys=['version','commit','runId','attempt']
const identity=d=>JSON.stringify([d.runId,d.attempt,d.version,d.commit])
const pair=(build,traceId)=>build+':'+traceId

async function localFile(root,parts,{optional=false,max=1024*1024}={}){
  const filename=parts.join('/')
  let path=root,handle
  try{
    for(const [i,part] of parts.entries()){
      path=join(path,part)
      const stat=await lstat(path)
      check(i===parts.length-1?stat.isFile():stat.isDirectory(),filename,'不是独立普通文件或目录')
    }
    check(await realpath(path)===path,filename,'拒绝链接或重定向路径')
    handle=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0))
    const before=await handle.stat()
    check(before.isFile()&&before.size<=max,filename,'文件尺寸超限或不是普通文件')
    const bytes=Buffer.alloc(before.size+1)
    let bytesRead=0
    while(bytesRead<bytes.length){
      const next=await handle.read(bytes,bytesRead,bytes.length-bytesRead,bytesRead)
      if(!next.bytesRead)break
      bytesRead+=next.bytesRead
    }
    const after=await handle.stat()
    check(bytesRead===before.size&&before.size===after.size&&before.mtimeMs===after.mtimeMs,filename,'读取时仍在变化，请停止实验室后重查')
    return bytes.subarray(0,bytesRead)
  }catch(e){
    if(e.code==='ENOENT'&&optional)return undefined
    if(e.code)throw Error(filename+'：无法读取 ('+e.code+')')
    throw e
  }finally{await handle?.close()}
}
function parse(bytes,file){
  try{return JSON.parse(bytes.toString('utf8'))}
  catch{throw Error(file+'：JSON 损坏')}
}
function candidateShape(d,file){
  check(obj(d)&&matching(version,d.version)&&matching(digest,d.commit)&&matching(run,d.runId)&&pos(d.attempt),file,'候选版本标识不完整')
}
function receiptShape(d,file){
  candidateShape(d,file)
  check(matching(digest,d.build)&&d.environment==='lab-staging'&&date(d.deployedAt)&&typeof d.confirmed==='boolean',file,'部署回执字段不完整')
  check(d.confirmed?date(d.confirmedAt)&&Date.parse(d.confirmedAt)>=Date.parse(d.deployedAt):d.confirmedAt==null,file,'部署确认时间无效')
}
function caseShape(c,file){
  check(obj(c)&&/^[A-Z0-9-]{1,40}$/.test(c.id)&&typeof c.sku==='string'&&/^[a-z0-9-]{1,40}$/.test(c.sku)&&pos(c.quantity)&&c.quantity<=20&&cents(c.expectedDiscountCents),file,'用例字段无效')
}
function resultShape(r,file,id){
  check(obj(r)&&matching(trace,r.traceId)&&r.traceId===id&&matching(digest,r.build)&&matching(version,r.version)&&/^[A-Z0-9-]{1,40}$/.test(r.id)&&typeof r.pass==='boolean'&&cents(r.expectedDiscountCents),file,'结果范围或标识不匹配')
  check(obj(r.lookup)&&Number.isInteger(r.lookup.status)&&obj(r.lookup.body),file,'商品响应字段无效')
  check(r.quote===null||obj(r.quote)&&Number.isInteger(r.quote.status)&&obj(r.quote.body),file,'报价响应字段无效')
  check((r.runId==null&&r.candidateAttempt==null)||(matching(run,r.runId)&&pos(r.candidateAttempt)),file,'结果缺少完整候选绑定')
}
function pairedEvidence(events,r,c,file){
  // In a partial run the response or the final log lines may be absent. This
  // does not authorize evidence from a different trace/build to fill the hole.
  if(!r||!c)return 'unknown'
  const l=events.filter(e=>e.kind==='business'&&e.event==='products.lookup')
  const q=events.filter(e=>e.kind==='business'&&e.event==='checkout.quote')
  const product=events.filter(e=>e.kind==='sql'&&e.event==='products.select')
  const coupon=events.filter(e=>e.kind==='sql'&&e.event==='coupons.select')
  check(l.length<=1&&q.length<=1&&product.length<=2&&coupon.length<=1,file,'重复或冲突的 Trace 记录')
  const sku=r.lookup.body.sku
  const subtotal=r.lookup.body.unitPriceCents*c.quantity
  const b=r.quote?.body
  check(r.expectedDiscountCents===c.expectedDiscountCents,file,'结果与登记用例的期望不一致')
  const pass=r.lookup.status===200&&sku===c.sku&&r.quote?.status===200&&cents(r.lookup.body.unitPriceCents)&&
    b.subtotalCents===subtotal&&b.discountCents===c.expectedDiscountCents&&b.totalCents===subtotal-c.expectedDiscountCents
  check(pass===r.pass,file,'持久化通过结论与响应、用例不一致')
  if(l.length)check(l[0].status===r.lookup.status&&(l[0].status!==200||(l[0].sku===sku&&l[0].unitPriceCents===r.lookup.body.unitPriceCents)),file,'商品响应与业务日志冲突')
  if(q.length)check(q[0].status===r.quote?.status&&(q[0].status!==200||(q[0].sku===sku&&q[0].quantity===c.quantity&&
    ['subtotalCents','discountCents','totalCents'].every(k=>q[0][k]===b[k]))),file,'报价响应与业务日志冲突')
  for(const e of [...product,...coupon])
    check(typeof e.query==='string'&&e.query.includes('?'),file,'SQL 证据缺少参数化语句')
  if(l.length!==1||q.length!==1||product.length!==2||coupon.length!==1)return 'unknown'
  return pass?'historical_pass':'historical_reject'
}

export async function recoverEvidence(path){
  const root=await realpath(resolve(path))
  check((await lstat(root)).isDirectory(),'运行目录','不是目录')
  const json=async filename=>{
    const raw=await localFile(root,[filename],{optional:true,max:8*1024*1024})
    return raw===undefined?undefined:parse(raw,filename)
  }
  const names=await readdir(root)
  const pending=await json('expected-deployment.json')
  if(pending!==undefined)candidateShape(pending,'expected-deployment.json')
  const prior=await json('deployments.json')
  const rawCases=await json('cases.json')
  check(prior===undefined||Array.isArray(prior),'deployments.json','不是回执清单')
  check(rawCases===undefined||Array.isArray(rawCases),'cases.json','不是用例清单')
  const cases=new Map()
  for(const c of rawCases||[]){
    caseShape(c,'cases.json')
    check(!cases.has(c.id),'cases.json','重复用例编号')
    cases.set(c.id,c)
  }
  const deployments=new Map(),builds=new Map()
  for(const d of prior||[]){
    const file='deployments.json'
    receiptShape(d,file)
    check(!deployments.has(identity(d)),file,'重复候选部署')
    deployments.set(identity(d),d)
    if(builds.has(d.build)){
      const other=builds.get(d.build)[0]
      check(other.commit===d.commit&&other.version===d.version,file,'同一制品关联了不同源版本')
      builds.get(d.build).push(d)
      continue
    }
    const archive=d.build+'.json.gz'
    const raw=await localFile(root,['artifacts',archive],{max:8*1024*1024})
    check(sha(raw)===d.build,archive,'制品 SHA-256 不匹配')
    let bytes
    try{bytes=gunzipSync(raw,{maxOutputLength:8*1024*1024})}
    catch{throw Error(archive+'：无法解压或解压尺寸超限')}
    const packaged=parse(bytes,archive)
    check(obj(packaged)&&packaged.version===d.version&&cents(packaged.cap)&&typeof packaged.code==='string'&&packaged.code.length>0,archive,'制品内容与部署版本不匹配')
    check(sha(JSON.stringify(packaged))===d.commit,archive,'源版本 SHA-256 不匹配')
    const scenario=getScenario(d.version.split('-')[0])
    const expected=d.version.endsWith('-1')?scenario.baselineCap:scenario.candidateCap
    check(packaged.cap===expected,archive,'制品封顶与当前场景版本不符')
    if(scenario.id!=='mall'){
      const wanted={products:scenario.products,coupon:scenario.coupon,minimumCents:scenario.minimumCents,percentOff:scenario.percentOff}
      check(equal(packaged.pricing,wanted),archive,'场景定价与制品内容不符')
    }
    builds.set(d.build,[d])
  }

  const jsonl=await localFile(root,['trace-events.jsonl'],{optional:true,max:16*1024*1024})
  const snapshot=await json('trace-events.json')
  check(snapshot===undefined||Array.isArray(snapshot),'trace-events.json','不是日志清单')
  const lines=jsonl?.toString('utf8').split('\n')
  // A power loss can leave the final append incomplete; never use that line.
  const interrupted=Boolean(lines?.pop())
  const events=lines?.map((s,i)=>parse(s,'trace-events.jsonl 第 '+(i+1)+' 行'))??snapshot??[]
  if(snapshot&&lines)check(snapshot.length<=events.length&&snapshot.every((e,i)=>equal(e,events[i])),'trace-events','日志快照与追加记录冲突')
  const grouped=new Map(),seenTrace=new Map()
  function group(build,traceId,file){
    check(builds.has(build),file,'没有与该制品对应的部署回执')
    check(!seenTrace.has(traceId)||seenTrace.get(traceId)===build,file,'同一个 Trace 被绑定到不同制品')
    seenTrace.set(traceId,build)
    const key=pair(build,traceId)
    if(!grouped.has(key))grouped.set(key,{build,traceId,events:[]})
    return grouped.get(key)
  }
  for(const e of events){
    check(obj(e)&&matching(digest,e.build)&&typeof e.traceId==='string'&&/^[a-zA-Z0-9._:-]{1,128}$/.test(e.traceId)&&
      ['sql','business'].includes(e.kind)&&typeof e.event==='string'&&date(e.at),'trace-events','日志标识无效')
    // Samples with a caller-supplied or mismatched x-build may exist on the
    // staging service; they are never valid evidence for an accepted QA run.
    group(e.build,e.traceId,'trace-events').events.push(e)
  }
  const results=names.filter(n=>n.startsWith('results-')&&n.endsWith('.json'))
  for(const file of results){
    const id=file.slice(8,-5)
    const r=await json(file)
    resultShape(r,file,id)
    const g=group(r.build,r.traceId,file)
    const releases=builds.get(r.build).filter(d=>d.version===r.version&&
      (!r.runId||(d.runId===r.runId&&d.attempt===r.candidateAttempt)))
    check(releases.length===1&&releases[0].confirmed,file,'结果没有唯一已确认的历史部署匹配')
    g.result=r
    g.release=releases[0]
  }
  const traces=[]
  for(const g of grouped.values()){
    const {result,events,build,traceId,release}=g
    const file='Trace '+traceId
    if(result)check(events.every(e=>e.requestBuild===build&&Date.parse(e.at)>=Date.parse(release.confirmedAt)),file,'记录不是该已确认制品或早于确认')
    // Older persisted results without exact run+attempt are historical only,
    // even when the file has a single matching build/version.
    const verified=pairedEvidence(events,result,cases.get(result?.id),file)
    const status=result?.runId?verified:'unknown'
    traces.push({build,traceId,caseId:result?.id??null,runId:result?.runId??null,candidateAttempt:result?.candidateAttempt??null,
      version:release?.version??null,result:result?.pass??null,status,logEntries:events.length})
  }
  const current=pending&&deployments.get(identity(pending))
  const allHistoricallyVerified=Boolean(current&&current.confirmed&&!interrupted&&traces.some(
    t=>t.build===current.build&&t.runId===current.runId&&t.candidateAttempt===current.attempt&&t.status!=='unknown'
  ))
  return {
    mode:'offline_read_only',runtimeResumed:false,operationalState:'needs_new_manual_confirmation',
    historicalState:allHistoricallyVerified?'evidence_found':'unknown',
    currentCandidate:pending?{...keys(pending,candidateKeys),historicalBuild:current?.build??null,historicalConfirmation:current?.confirmed??null}:null,
    deployments:[...deployments.values()].map(d=>keys(d,[...candidateKeys,'build','environment','deployedAt','confirmed','confirmedAt'])),traces,interruptedTraceAppend:interrupted,
    note:'仅核验历史证据，未恢复任何进程、批准、审批或测试。新运行必须重新部署并人工确认。',
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const {values}=parseArgs({options:{runtime:{type:'string'}}})
    if(!values.runtime)throw Error('用法：node recover-evidence.mjs --runtime <单次运行目录>')
    console.log(JSON.stringify(await recoverEvidence(values.runtime),null,2))
  }catch(e){
    console.error('证据核验未完成：'+e.message)
    process.exitCode=2
  }
}
