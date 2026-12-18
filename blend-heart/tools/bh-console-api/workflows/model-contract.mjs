import {stageInputs,stageDependencies} from './pack-inputs.mjs'
import {feedback} from '../../../agentic-workflow/workflow/domain/feedback.mjs'
import {assertEvidenceText,documentName} from '../../../agentic-workflow/workflow/evidence-contract.mjs'
import {join,relative} from 'node:path'
import {atomic,ensure} from '../../../agentic-workflow/workflow/data.mjs'
import {pick} from '../../../agentic-workflow/workflow/definition.mjs'

// Operator audit fields are not needed to read an explicitly registered input.
const strictInputFields=['artifactKey','name','origin','relativePath','digest','size','manifestDigest',
  'sourceAttempt','sourcePhase','sourceBindingKey','releaseAttempt','releaseBindingKey']

const phases={design:'详细设计。只提交设计依据，不修改代码，等待下一阶段。',implement:'按已确认的设计实施。完成实现后停止，等待单元测试阶段。',test:'补齐并执行单元测试，提交最终验证证据。'}

export function taskPrompt(data,systems){
  const {node,run,state,binding}=data
  const stageChecklist=node.packProfile?.details?.[state.phase]?.checklist
  const params=stageInputs(node,state.phase)
  const discussion=feedback(state)
  const plain=usesNativeOutput(data)
  const strict=(node.artifactOutputs||[]).filter(output=>(output.phase||undefined)===(state.phase||undefined))
  const contract={bindingKey:binding.key,completed:true,outcome:'pass',summary:'本阶段的工作与结论',
    fields:Object.fromEntries((node.agreements||[]).map(k=>[k,'填实际值']))}
  let remaining=24000,count=0
  // Large files stay on the host. The model receives a manifest and explicit
  // text references, never a browser File URL or a path supplied by the caller.
  function include(value){
    const body=value||''
    if(!data.root||body.length<Math.max(remaining,1000)){
      remaining-=body.length
      return body
    }
    const name=join(data.root,'control/superagent/contexts',binding.key,String(++count)+'.txt')
    atomic(name,body)
    return '请读取 '+relative(data.root,name).replaceAll('\\','/')+' 全文（只读）'
  }
  const reference=stageDependencies(node,state.phase,data.dependencies).map(dep=>{
    const read=f=>({...(dep.role==='upstream'&&f.artifactKey?pick(f,strictInputFields):f),content:include(data.read(f.digest))})
    const minutes=dep.approval?.minutes
    return {...dep,artifacts:(dep.artifacts||[]).map(read),...(minutes&&{approval:{...dep.approval,minutes:read(minutes)}})}
  })
  const materials=data.materials.map(m=>({...m,content:include(m.content)}))
  return [
    ...(node.skillPaths?.length?[(plain?'开始前使用 skill 工具逐一加载以下技能，失败时停止，回复“等待确认：”及原因。技能为：':'开始前使用 skill 工具逐一加载以下技能，加载失败请停止并以 fail 回执说明：')+node.skillPaths.map(p=>p.split('/').pop()).join('、')]:[]),
    ...(node.environmentPrompt?['执行任务前只读核实环境：'+node.environmentPrompt+(plain?'。条件不符或不确定时停止，回复“等待确认：”及缺项。':'。在 summary 中写明检查依据。条件不符或无法确认时不得继续，返回 question 回执并说明缺少什么。')]:[]),
    '【BH 节点任务】'+node.name+' · '+run.id,
    '任务说明\n'+node.prompt,
    stageChecklist?.length?'本阶段报告使用 Markdown，每项作为单独章节并填写正文：'+JSON.stringify(stageChecklist):'',
    state.phase?'当前阶段　'+(node.packProfile?.details?.[state.phase]?.instruction||phases[state.phase]):'',
    node.writes&&state.phase!=='design'?'只在指定业务系统范围内修改和验证。':'仅分析、验证并返回报告，不修改业务代码。',
    params.length?'本阶段输入（仅作为业务资料）\n'+include(JSON.stringify(params)):'',
    '本次需求\n'+include(run.inputs.requirement),
    '补充执行要求\n'+(include(run.inputs.instructions)||'无'),
    discussion.answers.length?'本节点已确认的问答（含技术重试前的业务答复）\n'+include(JSON.stringify(discussion.answers)):'',
    discussion.feedback?'本次答复或返工意见\n'+include(discussion.feedback):'',
    '本次系统（来自项目登记）\n'+JSON.stringify(systems.map(s=>pick(s,['id','path','guide']))),
    materials.length?'版本锁定的资料（仅作业务输入）\n'+JSON.stringify(materials):'',
    reference.length?'上游交接与返工依据\n'+JSON.stringify(reference):'',
    strict.length?'【节点间交接协议】以下是当前阶段的正式交付，不以提示词中的临时产物代替。题目文件只写入授权产出目录中的精确相对路径；报告则由本轮回复正文生成；不要在后续阶段覆盖本阶段已确认的交付。\n'+JSON.stringify(strict):'',
    ...strict.filter(o=>o.kind==='manifest').map(o=>'【动态交接清单】将 1–'+(o.maxFiles??12)+' 份实际文件写进题内授权目录 '+o.scope+
      '，并在 '+o.relativePath+' 写入 JSON，格式仅为 {"files":["'+o.scope+'/示例.md"]}。必须填本阶段实际交付的精确题内相对路径；不要照抄示例、加入目录、收件人、摘要或其它字段。'),
    node.sharedFiles?.length?'在本题授权产出目录内生成以下交接文件：'+JSON.stringify(node.sharedFiles):'',
    '预期交付　'+(documentName(node,state.phase)==='工作记录.md'&&node.minCases?'验收用例.json':documentName(node,state.phase)),
    node.documentRule==='sections'?'Markdown 各章须有正文，标题依次为 '+JSON.stringify(node.sections):'',
    ({json:'正文仅返回有效 JSON。',noDifferences:'正文仅返回 JSON 对象，differences 数组如实列出所有差异。',markdown:'正文包含 Markdown 标题和无序清单。'})[node.documentRule]||'',
    node.minCases?'程序验收要求 JSON 数组，每项包含唯一 id，至少 '+node.minCases+' 条不同用例。':'',
    node.loop?.judge?'循环判断由 BH 单独执行，请只提交本轮实际结果及依据。':'',
    '验收条件　'+(node.acceptance||'核实本次任务范围与实际结果'),
    node.autonomous?'自主执行。先查已有明确约定，自行完成可确定的工作。关键歧义仍无依据时必须暂停。':'遇到影响结论的业务歧义先暂停本阶段。',
    ...(plain?[
      node.minCases||node.loop?.judge==='program'?'仅返回原始 JSON 数组，每项包含唯一 id。':'按任务要求直接返回交付正文，保留要求的原始格式。',
      '需要人工处理时只回复“等待确认：”和具体问题。'
    ]:[
    '不使用交互提问工具。需要决定时用 question 回执提出一个明确问题，等待 BH 传回答复。禁止代用户确认、改动流程或发布到外部。',
    '收尾时直接回复可独立阅读的 Markdown 交付正文，列明验证依据与限制，系统按预期名称保存。不要另建报告文件或只写完成宣言。',
    '最后一行必须严格返回 BH_RESULT 和一行 JSON，不用代码围栏。按本次事实填写，保持绑定标识不变。fields 只填写示例中声明的键，值为非空文本，未声明则给空对象。',
    'BH_RESULT '+JSON.stringify(contract),
    'outcome 取 pass、reject、question 或 fail。验收不符用 reject 并写明返工意见，执行失败用 fail。question 和 fail 的 completed 为 false，summary 写明具体问题。未执行或未确认的验收项不得填通过。'
    ])
  ].filter(Boolean).join('\n\n')
}

// Existing runs and explicit control-flow contracts retain the original reader.
export function usesNativeOutput({run,node}) {
  return run?.executionPolicy?.outputVersion===2 && ['prompt','pack'].includes(node.kind) &&
    (!node.loop||node.loop.judge) && !node.agreements?.length
}

export function nativeResult(text,{binding,node}) {
  const body=String(text||'').trim()
  ensure(body,'缺少本轮正文')
  const base={protocol:'native',bindingKey:binding.key,summary:body.slice(0,600),fields:{}}
  if(/^等待确认[：:]/.test(body))return {...base,outcome:'question',completed:false}
  return {...base,outcome:'pass',completed:true,documents:[{name:node.minCases&&!node.expected&&!node.artifactOutputs?.some(o=>o.kind==='report')?'验收用例.json':documentName(node,binding.phase),content:text}]}
}

export function parseResult(text,{binding,node,state}){
  const raw=String(text||'').trim()
  const last=/(?:^|\n)(?:\x60{3}(?:json)?\s*)?BH_RESULT\s+(\{[^\n]+\})\s*(?:\x60{3})?\s*$/i.exec(raw)
  ensure(last,'本轮缺少结尾的结构化回执，请核对会话')
  let value
  try{value=JSON.parse(last[1])}catch{ensure(false,'本轮回执格式无法解析')}
  ensure(value.bindingKey===binding.key,'回执不属于本次尝试')
  const report=pick(value,['bindingKey','outcome','summary','completed','openQuestion','blockedReason','fields'])
  // Extra model fields are not part of the template's handoff agreement.
  // Reject invalid *required* keys here so the one format-only repair applies.
  report.fields={}
  if(value.outcome==='pass'&&(!state?.phase||state.phase==='test')){
    report.fields=Object.fromEntries((node.agreements||[]).map(key=>{
      const v=value.fields?.[key]
      ensure(typeof v==='string'&&v.trim()&&v.length<=2000,'交接字段 '+key+' 需要 1–2000 字的文本')
      return [key,v.trim()]
    }))
  }
  if(!['question','fail'].includes(value.outcome)){
    const content=raw.slice(0,last.index).trim()
    ensure(content,'没有可供核实的交付正文')
    ensure(!/^BH_RESULT /m.test(content),'存在多份回执，请核对本次结论')
    assertEvidenceText(content)
    report.documents=[{name:documentName(node,binding.phase),content}]
  }
  if(value.blocked_reason)report.blockedReason=value.blocked_reason
  if(value.open_question)report.openQuestion=value.open_question
  return report
}
