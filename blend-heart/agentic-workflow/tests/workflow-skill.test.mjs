import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { isolatedConsole } from './helpers/isolated-console.mjs'

const invoke=promisify(execFile)
function operator({root,url,dir}) {
  const cli=join(root,'skills/global/bh-workflow/scripts/workflow.mjs')
  const call=async (...args)=>{
    const {stdout}=await invoke(process.execPath,[cli,...args],{
      cwd:dir,windowsHide:true,env:{...process.env,BH_CONSOLE_URL:url},timeout:30000,maxBuffer:4*1024*1024,
    })
    return JSON.parse(stdout)
  }
  const write=(name,obj)=>writeFileSync(join(dir,name),JSON.stringify(obj,null,2))
  const read=name=>JSON.parse(readFileSync(join(dir,name),'utf8'))
  return {call,read,write}
}
const templateInput=(t,inputs={requirement:'按门店盘点库存'})=>({source:t.source,templateId:t.id,digest:t.digest,inputs})

test('技能与页面共用同一计划和跑次，重复确认不重复派工，能查阅实际交付',async t=>{
  const env=await isolatedConsole(t)
  const {api,http}=env
  const {call,write}=operator(env)
  const catalog=await call('catalog')
  const template=catalog.templates.find(v=>v.source==='team'&&v.id==='05-verify-input')
  assert.ok(template)
  const input=templateInput(template)
  write('request.json',input)
  const web=await api('/preview',input)
  const plan=await call('preview','--file','request.json','--out','plan.json')
  for(const key of ['token','template','inputs'])assert.deepEqual(plan[key],web[key])
  assert.equal((await api('/runs')).runs.length,0)
  await assert.rejects(call('launch','--file','plan.json'),/confirm/)
  await assert.rejects(call('launch','--file','plan.json','--confirm','错误的确认'),/确认/)
  assert.equal((await api('/runs')).runs.length,0)
  const launch=['launch','--file','plan.json','--confirm',plan.token]
  const {run}=await call(...launch)
  assert.equal((await call(...launch)).run.id,run.id)
  assert.equal((await call('runs')).runs.length,1)
  const path='/runs/'+run.id
  const {run:finished}=await api(path+'/tick',{})
  assert.equal(finished.status,'done')
  const args=['--run',run.id]
  const {run:current}=await call('get',...args)
  assert.equal(current.revision,finished.revision)
  const report=await call('report',...args)
  assert.match(report.content,/按门店盘点库存/)
  const file=current.nodes.inputs.receipt.artifacts[0]
  assert.deepEqual(await call('artifact',...args,'--digest',file.digest),await api(path+'/artifacts/'+file.digest))
  const jobId=current.nodes.inputs.execution.jobId
  assert.equal((await http('/api/v1/batch/runs?jobId='+jobId)).runs.length,1)
})

test('主需求、执行要求和参考目录按用途导入，内容或目录变化阻止确认',async t=>{
  const env=await isolatedConsole(t)
  const {dir,api}=env
  const {call,write,read}=operator(env)
  const template=(await call('catalog')).templates.find(v=>v.id==='05-verify-input')
  const root=join(dir,'资料')
  mkdirSync(join(root,'合同'),{recursive:true})
  mkdirSync(join(dir,'核对'))
  writeFileSync(join(dir,'需求.md'),'仅核对门店盘点')
  writeFileSync(join(dir,'执行.txt'),'不得提交业务改动')
  writeFileSync(join(root,'合同','金额.md'),'最小单位为分')
  writeFileSync(join(root,'库存.txt'),'每个仓库分别统计')
  const input={...templateInput(template,{}),files:[
    {path:'需求.md',role:'requirement'},{path:'执行.txt',role:'instruction'},{path:'资料',role:'reference'}
  ]}
  write('request.json',input)
  const planFile=join('核对','plan.json')
  const plan=await call('preview','--file','request.json','--out',planFile)
  assert.match(plan.inputs.requirement,/需求.md/)
  assert.deepEqual(plan.inputs.materials.map(v=>[v.name,v.role]),[
    ['需求.md','requirement'],['执行.txt','instruction'],['资料/合同/金额.md','reference'],['资料/库存.txt','reference']
  ])
  assert.equal((await call('material','--digest',plan.inputs.materials[0].digest)).content,'仅核对门店盘点')
  assert.equal(JSON.stringify(plan).includes(dir),false)
  assert.ok(read(planFile).request.requestKey)
  const launch=['launch','--file',planFile,'--confirm',plan.token]
  writeFileSync(join(dir,'需求.md'),'变更至其他门店')
  await assert.rejects(call(...launch),/变化/)
  writeFileSync(join(dir,'需求.md'),'仅核对门店盘点')
  writeFileSync(join(root,'新增.txt'),'新增资料')
  await assert.rejects(call(...launch),/变化/)
  assert.equal((await api('/runs')).runs.length,0)
  const updated=await call('preview','--file','request.json','--out','new.json')
  const {run}=await call('launch','--file','new.json','--confirm',updated.token)
  assert.equal(run.inputs.materials.length,5)
  assert.deepEqual(run.inputs, {...updated.inputs,requestId:run.id})
})

test('无效资料、重复目录与覆盖核对文件均不会静默改用其他版本',async t=>{
  const env=await isolatedConsole(t)
  const {dir,api}=env
  const {call,write}=operator(env)
  const template=(await call('catalog')).templates.find(v=>v.id==='05-verify-input')
  const base=templateInput(template)
  writeFileSync(join(dir,'binary.txt'),Buffer.from([0xc0,0x8e]))
  writeFileSync(join(dir,'hidden.key'),'不允许的文件类型')
  writeFileSync(join(dir,'too-long.txt'),'a'.repeat(256*1024+1))
  writeFileSync(join(dir,'ok.md'),'可读资料')
  for(const [paths,message] of [
    [['binary.txt'],/UTF-8/],[['hidden.key'],/导入/],[['too-long.txt'],/256/],
    [['ok.md','ok.md'],/重复/],[['absent.md'],/读取|ENOENT/],
  ]){
    write('request.json',{...base,files:paths.map(path=>({path,role:'instruction'}))})
    await assert.rejects(call('preview','--file','request.json','--out','plan.json'),message)
  }
  write('request.json',base)
  await assert.rejects(call('preview','--file','request.json','--out','request.json'),/已存在/)
  assert.equal((await api('/runs')).runs.length,0)
})

const meeting={
  name:'门店盘点签审',steps:[{nodes:[{id:'sign',kind:'human',name:'上线确认',checklist:['已核对盘点范围']}]}]
}
test('人工退回、重试、附纪要批准均要求明示动作及对应版本，查询影响不修改流程',async t=>{
  const env=await isolatedConsole(t)
  const {call,write}=operator(env)
  const {template}=await env.api('/templates',{template:meeting})
  write('input.json',templateInput(template))
  const plan=await call('preview','--file','input.json','--out','plan.json')
  const {run}=await call('launch','--file','plan.json','--confirm',plan.token)
  const args=['--file','action.json']
  const action=(revision,type,fields={})=>write('action.json',{runId:run.id,nodeId:'sign',type,revision,...fields})
  action(run.revision,'change',{patch:{acceptance:'双人核对'}})
  const impact=await call('impact',...args)
  assert.deepEqual(impact.affected,['sign'])
  assert.equal((await call('get','--run',run.id)).run.revision,run.revision)
  action(run.revision,'reject',{note:'请补材料'})
  await assert.rejects(call('command',...args),/confirm/)
  await assert.rejects(call('command',...args,'--confirm','approve'),/确认/)
  const failed=(await call('command',...args,'--confirm','reject')).run
  assert.equal(failed.nodes.sign.status,'failed')
  await assert.rejects(call('command',...args,'--confirm','reject'),/变化|过期/)
  action(failed.revision,'retry',{note:'材料已补充'})
  const retry=(await call('command',...args,'--confirm','retry')).run
  assert.equal(retry.nodes.sign.status,'review')
  action(retry.revision,'approve')
  await assert.rejects(call('command',...args,'--confirm','approve'),/清单/)
  writeFileSync(join(env.dir,'会议结论.md'),'现场核对通过')
  action(retry.revision,'approve',{checked:['已核对盘点范围'],note:'会议一致通过',minutesFile:'会议结论.md'})
  const result=(await call('command',...args,'--confirm','approve')).run
  assert.equal(result.status,'done')
  assert.equal(result.nodes.sign.approval.minutes.name,'会议结论.md')
  assert.equal((await call('material','--digest',result.nodes.sign.approval.minutes.digest)).content,'现场核对通过')
})

test('模块关闭或使用非本机地址时报告明确原因，不能使用过期计划或冒充公司修改',async t=>{
  const env=await isolatedConsole(t)
  const {call,write}=operator(env)
  await assert.rejects(call('catalog','--url','https://example.invalid'),/仅可连接本机/)
  const {template}=await env.api('/templates',{template:meeting})
  write('launch.json',templateInput(template))
  const result=await call('preview','--file','launch.json','--out','plan.json')
  await env.api('/templates',{template:{...template,name:'变更后的审批'},baseDigest:template.digest})
  await assert.rejects(call('launch','--file','plan.json','--confirm',result.token),/变化/)
  write('launch.json',{...templateInput(template),steps:[]})
  await assert.rejects(call('preview','--file','launch.json','--out','stale.json'),/个人副本/)
  assert.equal((await env.api('/runs')).runs.length,0)
  const off=await env.reboot({env:{SUPERAGENT_ENABLED:'0'}})
  await assert.rejects(call('catalog','--url',off.url),/未启用/)
})

test('模板助手协议将提案、校验和写入分离，保留提案凭证，生成的公司副本不覆盖原版',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'bh-flow-skill-'))
  const proposals=[]
  const trialToken='b'.repeat(64)
  const checked={checks:[{name:'已校验结构',ok:true}],trialToken}
  const template={...meeting,id:'copy',name:'签审副本',source:'personal'}
  const proposal={id:'draft-id',baseDigest:'c'.repeat(64),trialToken}
  const server=createServer(async(req,res)=>{
    let data=''
    for await(const chunk of req)data+=chunk
    const body=JSON.parse(data)
    const path=req.url.slice('/api/v1/workflows'.length)
    proposals.push({body,path})
    if(path==='/templates/propose')res.end(JSON.stringify({template,changes:['改名'],provider:'test',proposal,checks:checked.checks}))
    else if(path==='/templates/validate')res.end(JSON.stringify({...checked,template}))
    else if(path==='/templates')res.end(JSON.stringify({template}))
    else{res.statusCode=404;res.end('{}')}
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve))
    rmSync(dir,{recursive:true,force:true,maxRetries:4})
  })
  const {call,write,read}=operator({dir,root:fileURLToPath(new URL('../../',import.meta.url)),url:'http://127.0.0.1:'+server.address().port})
  const input={template:{...meeting,source:'team'},instruction:'将审批环节改名'}
  write('ask.json',input)
  const proposed=await call('proposal','--file','ask.json','--out','draft.json')
  assert.deepEqual(proposed.changes,['改名'])
  assert.deepEqual(proposals[0].body,input)
  await assert.rejects(call('apply','--file','draft.json','--confirm',trialToken),/校验|试跑/)
  const trial=await call('trial','--file','draft.json','--out','checked.json')
  assert.equal(trial.trialToken,trialToken)
  const apply=['apply','--file','checked.json']
  await assert.rejects(call(...apply),/confirm/)
  assert.deepEqual(proposals.map(p=>p.path),['/templates/propose','/templates/validate'])
  const saved=await call(...apply,'--confirm',trialToken)
  assert.deepEqual(saved.template,template)
  assert.deepEqual(proposals[2],{path:'/templates',body:{template,proposal,trialToken}})
  const changed=read('checked.json')
  changed.template.name='校验后又改了'
  write('checked.json',changed)
  await assert.rejects(call(...apply,'--confirm',trialToken),/变化|修改/)
  assert.equal(proposals.length,3)
})

test('控制台隔离试跑与个人模板沿原 ID 修订，过期的写入必须被拦截且不派工',async t=>{
  const env=await isolatedConsole(t)
  const {call,write}=operator(env)
  const trial=async(file,out)=>{
    const {trialToken,checks}=await call('trial','--file',file,'--out',out)
    assert.ok(checks.every(item=>item.ok))
    return ['apply','--file',out,'--confirm',trialToken]
  }
  write('new.json',{template:meeting})
  const create=await trial('new.json','new-trial.json')
  const {template}=await call(...create)
  assert.equal(template.source,'personal')
  const change={template:{...template,name:'更新门店审批说明'},baseDigest:template.digest}
  write('edit.json',change)
  const update=await trial('edit.json','checked.json')
  const {template:next}=await call(...update)
  assert.equal(next.id,template.id)
  assert.equal(next.name,change.template.name)
  assert.notEqual(next.digest,template.digest)
  await assert.rejects(call(...update),/变化|过期/)
  const templates=(await call('catalog')).templates.filter(t=>t.source==='personal')
  assert.deepEqual(templates.map(t=>t.id),[next.id])
  assert.equal((await env.api('/runs')).runs.length,0)
})
