import { validEvidence } from '../../../agentic-workflow/workflow/delivery.mjs'

// Public metadata only. Execution stays inside the host, never in an imported template.
export const scripts = [
  { id:'input-index', name:'核对需求资料', output:'需求资料索引.md', description:'记录本次需求、系统和附件摘要，供评审核对版本。' },
  { id:'delivery', name:'核对交付清单', output:'交付清单.md', description:'核对有效产物并生成独立清单。仅需最终归档时无需添加。' }
]

export function executeScript({node,run,binding,materials,read}) {
  const tool=scripts.find(t=>t.id===node.scriptId)
  if(!tool)throw Error('脚本不可用')
  const documents=[]
  const add=(name,...body)=>documents.push({name,content:body.join('\n')})
  if(node.scriptId==='input-index'){
    add(node.expected||tool.output,'# 需求资料索引','',run.inputs.requirement,'',
      '涉及系统　'+(run.inputs.systemIds.join('、')||'无'),
      '输入摘要　'+binding.inputDigest,'',
      ...materials.map(m=>'- '+m.name+' · '+m.role+' · '+m.size+' 字节 · '+m.digest))
  }else if(node.scriptId==='delivery'){
    const lines=validEvidence(run).flatMap(({id,attempt,phase,artifacts})=>artifacts.map(file=>{
      read(file.digest)
      return '- '+[id,phase,'第 '+attempt+' 次',file.name,file.digest].filter(Boolean).join(' · ')
    }))
    if(!lines.length)throw Error('未找到可交付的有效产物')
    add(node.expected||tool.output,'# '+run.template.name+' · 交付清单','',run.inputs.requirement,'',...lines)
  }else throw Error('脚本不可用')
  return {bindingKey:binding.key,completed:true,outcome:'pass',summary:'已生成'+documents[0].name,documents}
}
