import {createServer} from 'node:http'
import {once} from 'node:events'
import {spawn,spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const allowed=['requirements','design','development','review','ci','package','deploy','e2e','health']
const projects=['mall','inventory','fulfillment']
const required={development:['matt','design.spec'],review:['development','development.commit'],ci:['review','review.approval'],
  package:['ci','ci.verdict'],deploy:['package','package.manifest'],e2e:['deploy','deploy.receipt'],health:['e2e','e2e.results']}
const here=dirname(fileURLToPath(import.meta.url))
const hash=x=>createHash('sha256').update(x).digest('hex')
function runSync(program,args,cwd,env){
  return spawnSync(program,args,{cwd,env,encoding:'utf8',timeout:30000,input:undefined})
}
function git(args,cwd,env){
  const result=runSync('git',args,cwd,{...env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
    GIT_AUTHOR_NAME:'BH Engineering Lab',GIT_AUTHOR_EMAIL:'lab@example.invalid',GIT_COMMITTER_NAME:'BH Engineering Lab',GIT_COMMITTER_EMAIL:'lab@example.invalid'})
  if(result.status!==0)throw Error('隔离 Git 操作失败：'+String(result.stderr).slice(0,300))
  return result.stdout.trim()
}
export function prepareMallChange(source,env){
  const file=join(source,'domain.mjs'), candidate=readFileSync(file,'utf8')
  const baseline=candidate.replace('percentage: 10, cap: 1500,','percentage: 10, cap: 1000,')
  if(baseline===candidate)throw Error('找不到演练的商城旧封顶')
  writeFileSync(file,baseline)
  git(['init','-q'],source,env)
  git(['add','--','server.mjs','domain.mjs','service.json','package.json','domain.test.mjs'],source,env)
  git(['commit','-qm','baseline: coupon cap 1000 cents'],source,env)
  return {candidate,baseline:git(['rev-parse','HEAD'],source,env)}
}
function applyMallChange(source,change,env){
  const file=join(source,'domain.mjs')
  const before=git(['rev-parse','HEAD'],source,env)
  if(before!==change.baseline){
    if(change.commit===before&&readFileSync(file,'utf8')===change.candidate)return change
    throw Error('基线已发生未经登记的变化')
  }
  const red=runSync(process.execPath,['--test','domain.test.mjs'],source,env)
  if(red.status!==1||!(/1000/.test(red.stdout)&&/1500/.test(red.stdout)))throw Error('旧版封顶没有触发预期的测试失败')
  writeFileSync(file,change.candidate)
  const patch=git(['diff','--','domain.mjs'],source,env)
  git(['add','--','domain.mjs'],source,env)
  git(['commit','-qm','feat: approve coupon cap 1500 cents'],source,env)
  const commit=git(['rev-parse','HEAD'],source,env)
  Object.assign(change,{commit,patch,baselineFailure:red.stdout})
  return change
}
export async function startCompanyControl({workspace,evidence,token,change,env}){
  const active=new Set()
  const server=createServer(async(req,res)=>{
    let locked
    const send=(status,data)=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'})
      res.end(JSON.stringify(data))
    }
    try{
      if(req.method!=='POST'||req.url!=='/gates'||req.headers.authorization!=='Bearer '+token)return send(403,{ok:false})
      let body=''
      for await(const chunk of req){body+=chunk;if(body.length>32768)return send(413,{ok:false})}
      const data=JSON.parse(body),{project,gate,runId,attempt,inputs}=data
      if(!projects.includes(project)||!allowed.includes(gate)||!/^wf-[a-f0-9]{32}$/.test(runId)||!Number.isSafeInteger(attempt)||attempt<1)
        return send(422,{ok:false})
      const target=join(evidence,runId,project)
      if(active.has(target))return send(409,{ok:false})
      active.add(target);locked=target
      await mkdir(target,{recursive:true})
      const expectation=project==='mall'&&required[gate]
      if(expectation&&(!Array.isArray(inputs)||!inputs.some(i=>i.producer===expectation[0]&&i.key===expectation[1]&&
          (gate!=='development'||i.phase==='design')&&/^[a-f0-9]{64}$/.test(i.digest))))
        return send(200,{ok:false,error:'未收到已验收的协议输入 '+expectation.join(' · ')})
      const source=join(workspace,project)
      const commit=gate==='development'&&project==='mall'&&change?applyMallChange(source,change,env):null
      if(commit)await writeFile(join(target,'development-red.log'),commit.baselineFailure)
      const child=spawn(process.execPath,[join(here,'platform/verify.mjs'),'--out',target,'--project',project,'--source',source,'--gate',gate],
        {stdio:['ignore','pipe','pipe'],signal:AbortSignal.timeout(70000)})
      let log=''
      for(const stream of [child.stdout,child.stderr])stream.on('data',d=>{log=(log+d).slice(-16000)})
      const [status]=await once(child,'close')
      if(status!==0){
        let error='门禁命令退出 '+status
        try {error=JSON.parse(await readFile(join(target,gate+'.json'),'utf8')).error||error}catch{}
        await writeFile(join(target,gate+'-attempt-'+attempt+'.failure.log'),log)
        return send(200,{ok:false,error})
      }
      const record=JSON.parse(await readFile(join(target,gate+'.json'),'utf8'))
      if(record.ok!==true||record.project!==project||record.gate!==gate)throw Error('门禁回执不一致')
      let document=await readFile(join(target,gate+'.md'),'utf8')
      if(commit)document+='\n\n## 本次真实研发改动（实验室门禁应用已审代码，不由测试模型编写）\n\n- 基线：'+commit.baseline+'\n- 提交：'+commit.commit+'\n- 基线测试实际失败，旧封顶 1,000 分；目标为 1,500 分。\n\n```diff\n'+commit.patch+'\n```\n'
      if(project==='mall'&&change?.commit&&gate!=='requirements'&&gate!=='design'){
        if(git(['rev-parse','HEAD'],source,env)!==change.commit||git(['status','--porcelain'],source,env))
          return send(200,{ok:false,error:'当前 Git 提交或工作区偏离已审版本'})
        document+='\n\n- 研发源提交：'+change.commit+'\n'
      }
      if(gate==='review'&&project==='mall'){
        const independent=await readFile(join(here,'review','mall-cr.md'),'utf8')
        for(const filename of ['domain.mjs','domain.test.mjs','server.mjs','service.json']) {
          const sha=hash(await readFile(join(source,filename)))
          if(!independent.includes(sha))return send(200,{ok:false,error:'独立 CR 不是当前源码版本：'+filename})
        }
        document+='\n\n## 同版独立 CR（AI 复核，不是人工签字）\n\n'+independent
      }
      if(inputs?.length)document+='\n\n## 本次实际收到的协议输入\n\n'+inputs.map(i=>'- '+[i.producer,i.key,i.phase,i.attempt,i.digest].filter(Boolean).join(' · ')).join('\n')+'\n'
      await writeFile(join(target,gate+'-attempt-'+attempt+'.md'),document)
      send(200,{ok:true,document})
    }catch(e){send(500,{ok:false,error:String(e.message).slice(0,256)})}
    finally{if(locked)active.delete(locked)}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return {url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(r=>server.close(r))}
}
