import {draftOf,referenced} from '../designer/editing.js'
const format='bh.workflow/1'
export const maxBytes=8*1024*1024
const fields='id name kind ref systemId window packId scriptId prompt expected acceptance sections documentRule minCases repairLimit inputRefs artifactOutputs sharedFiles checklist agreements environmentPrompt skillPaths requires loop manual aiApproval peerReview manualTakeover autonomous writes designGate repairOnly'.split(' ')
function check(value,keys){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))
    throw Error('模板结构或字段不受支持，请使用 BH 导出的单个模板。')
}
export function encode(item){
  if(item.source!=='personal')throw Error('仅支持导出个人模板')
  const template=draftOf(item)
  for(const step of template.steps)for(const n of step.nodes){
    if(n.ref)for(const key of referenced)delete n[key]
    if(n.materials?.length)throw Error('含本机资料的节点无法直接分享，请先在副本中移除资料。')
    delete n.materials
    delete n.version
  }
  const value=JSON.stringify({format,template},null,2)
  if(new Blob([value]).size>maxBytes)throw Error('模板超过 8 MB，请精简后导出。')
  return value
}
export function decode(text,catalog){
  let envelope
  try{envelope=JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw Error('文件不是有效的 JSON。')}
  check(envelope,['format','template'])
  if(envelope.format!==format)throw Error('模板格式或版本不支持。')
  const t=envelope.template
  check(t,['name','description','category','steps'])
  if(typeof t.name!=='string'||!t.name.trim()||!Array.isArray(t.steps)||!t.steps.length||t.steps.length>100)throw Error('请检查模板名称和步骤。')
  const missing=new Set()
  const requireId=(items,id,label)=>{
    if(id&&!items?.some(x=>x.id===id))missing.add(label+' '+id)
  }
  for(const step of t.steps){
    check(step,['nodes'])
    if(!Array.isArray(step.nodes)||!step.nodes.length)throw Error('模板步骤需要节点。')
    for(const n of step.nodes){
      check(n,fields)
      if(n.inputRefs!=null){
        if(!Array.isArray(n.inputRefs))throw Error('上游输入格式无效')
        for(const ref of n.inputRefs)check(ref,ref?.type==='artifact'?['nodeId','type','key','kind']:['nodeId','type','key'])
      }
      if(n.artifactOutputs!=null){
        if(!Array.isArray(n.artifactOutputs)||n.artifactOutputs.length>24)throw Error('标准交接产物格式无效')
        for(const slot of n.artifactOutputs)check(slot,['key','kind','phase','relativePath','scope','maxFiles'])
      }
      if(n.skillPaths!=null){
        if(!Array.isArray(n.skillPaths)||n.skillPaths.some(id=>typeof id!=='string'||!id))throw Error('节点技能列表格式无效')
        for(const id of n.skillPaths)requireId(catalog.nodeSkills,id,'节点技能')
      }
      if(n.loop)check(n.loop,['target','mode','limit','judge','condition','minimum'])
      if(n.ref&&referenced.some(k=>k in n))throw Error('公共节点引用不能夹带执行正文。')
      requireId(catalog.publicNodes,n.ref,'公共节点')
      requireId(catalog.packs,n.packId,'Pack')
      requireId(catalog.scripts,n.scriptId,'脚本')
      requireId(catalog.systems,n.systemId,'系统')
    }
  }
  if(missing.size)throw Error('缺少依赖，请先登记：'+[...missing].join('、'))
  const names=new Set(catalog.templates.map(x=>x.name))
  const name=t.name.trim()
  t.name=name
  for(let i=1;names.has(t.name);i++)t.name=name.slice(0,88)+' · 导入'+i
  return t
}
