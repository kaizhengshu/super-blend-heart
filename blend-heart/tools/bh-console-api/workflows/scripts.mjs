import {createHash} from 'node:crypto'
import {documentName} from '../../../agentic-workflow/workflow/evidence-contract.mjs'
import { validEvidence } from '../../../agentic-workflow/workflow/delivery.mjs'

const labLabels={
  requirements:'需求调研与用例基线',design:'方案与接口检查',development:'实现提交与源码基线',review:'独立代码复核与规范',
  ci:'持续集成与覆盖率',package:'冻结构建制品',deploy:'部署隔离测试环境',e2e:'用例平台与端到端验证',health:'部署后健康检查',
}
const replicaLabels={'replica-spec':'公司演练 · 详细设计','replica-release-candidate':'公司演练 · 登记待测版本',
  'replica-deploy-proof':'公司演练 · 核验人工部署回执','replica-qa':'公司演练 · 实际用例与日志核对','replica-quality':'公司演练 · 本地质量门禁'}
const pilotLabels={'pilot-candidate':'隔离试点 · 冻结候选源码','pilot-quality':'隔离试点 · 独立 CR / CI',
  'pilot-deploy':'隔离试点 · 核对人工部署','pilot-qa':'隔离试点 · 跨服务实测','pilot-release':'隔离试点 · 模拟上线'}
const labEndpoint=process.env.BH_ISOLATED_DEV==='1'&&/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(process.env.BH_LAB_CONTROL_URL||'')&&
  /^[a-f0-9]{64}$/.test(process.env.BH_LAB_CONTROL_TOKEN||'')?process.env.BH_LAB_CONTROL_URL:null

// Public metadata only. Execution stays inside the host, never in an imported template.
export const scripts = [
  { id:'input-index', name:'核对需求资料', output:'需求资料索引.md', description:'记录本次需求、系统和附件摘要，供评审核对版本。' },
  { id:'delivery', name:'核对交付清单', output:'交付清单.md', description:'核对有效产物并生成独立清单。仅需最终归档时无需添加。' },
  ...labEndpoint?Object.entries({...labLabels,...(process.env.BH_LAB_COMPANY_REPLICA==='1'?replicaLabels:{}),...(process.env.BH_LAB_PILOT==='1'?pilotLabels:{})}).map(([gate,name])=>({id:'lab-'+gate,name,output:gate+'.md',description:'调用本地工程实验室，保存实际执行的证据。'})):[]
]

export function executeScript({node,run,binding,materials,read,dependencies=[]}) {
  const tool=scripts.find(t=>t.id===node.scriptId)
  if(!tool)throw Error('脚本不可用')
  const output=node.expected||node.artifactOutputs?.some(o=>o.kind==='report')?documentName(node,binding.phase):tool.output
  const documents=[]
  const add=(name,...body)=>documents.push({name,content:body.join('\n')})
  if(labEndpoint&&node.scriptId.startsWith('lab-'))return (async()=>{
    const gate=node.scriptId.slice(4)
    const project=node.systemId||run.inputs.systemIds[0]
    const pilot=Object.hasOwn(pilotLabels,gate)
    const qa=gate==='replica-qa'||gate==='pilot-qa'
    const inputs=dependencies.flatMap(d=>(d.artifacts||[]).filter(a=>a.artifactKey).map(a=>{
      const content=read(a.digest)
      if(createHash('sha256').update(content).digest('hex')!==a.digest)throw Error('交接产物正文与摘要不一致')
      return {key:a.artifactKey,digest:a.digest,phase:a.sourcePhase,attempt:a.sourceAttempt,producer:d.nodeId}
    }))
    const res=await fetch(labEndpoint+'/gates',{method:'POST',signal:AbortSignal.timeout(85000),
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+process.env.BH_LAB_CONTROL_TOKEN},
      body:JSON.stringify({project,gate,runId:run.id,attempt:binding.attempt,round:run.nodes?.[node.id]?.round??null,inputs,...(pilot&&{template:run.template.name})})})
    if(!res.ok)throw Error('研发实验室接口未能返回可核对的证据：HTTP '+res.status)
    const result=await res.json()
    if(!result.ok)return {bindingKey:binding.key,outcome:'fail',completed:false,summary:result.error||'执行门禁未通过'}
    if(qa&&(!['pass','reject','evidence_pending'].includes(result.verdict)||result.verdict==='reject'&&!node.loop||
      result.runId!==run.id||result.attempt!==binding.attempt||result.round!==run.nodes?.[node.id]?.round))
      return {bindingKey:binding.key,outcome:'fail',completed:false,summary:'接口验收回执不完整或与当前运行不匹配'}
    if(qa&&result.verdict==='evidence_pending'){
      const summary=String(result.summary||'证据待核对：尚未取得匹配本轮制品的日志').slice(0,1000)
      return {bindingKey:binding.key,outcome:'question',completed:false,reasonCode:'evidence_pending',summary,openQuestion:summary,documents:[]}
    }
    add(output,result.document)
    const rejected=qa&&result.verdict==='reject'
    return {bindingKey:binding.key,completed:true,outcome:rejected?'reject':'pass',
      summary:rejected?String(result.summary||'业务验收未通过').slice(0,1000):'已生成'+documents[0].name,documents}
  })()
  if(node.scriptId==='input-index'){
    add(output,'# 需求资料索引','',run.inputs.requirement,'',
      '涉及系统　'+(run.inputs.systemIds.join('、')||'无'),
      '输入摘要　'+binding.inputDigest,'',
      ...materials.map(m=>'- '+m.name+' · '+m.role+' · '+m.size+' 字节 · '+m.digest))
  }else if(node.scriptId==='delivery'){
    const lines=validEvidence(run).flatMap(({id,attempt,phase,artifacts})=>artifacts.map(file=>{
      read(file.digest)
      return '- '+[id,phase,'第 '+attempt+' 次',file.name,file.digest].filter(Boolean).join(' · ')
    }))
    if(!lines.length)throw Error('未找到可交付的有效产物')
    add(output,'# '+run.template.name+' · 交付清单','',run.inputs.requirement,'',...lines)
  }else throw Error('脚本不可用')
  return {bindingKey:binding.key,completed:true,outcome:'pass',summary:'已生成'+documents[0].name,documents}
}
