import {ensure} from '../../../agentic-workflow/workflow/data.mjs'

export function inputSchema(profile){
  const list=profile.inputs??[]
  ensure(Array.isArray(list)&&list.length<=32,'Pack 参数声明无效')
  const seen=new Set()
  return list.map(x=>{
    ensure(x&&typeof x.key==='string'&&/^[a-z][a-z0-9_-]{0,63}$/i.test(x.key)&&
      !Object.hasOwn(Object.prototype,x.key)&&!seen.has(x.key),'Pack 参数标识重复或无效')
    seen.add(x.key)
    ensure(typeof x.label==='string'&&x.label.trim()&&x.label.length<=80,'Pack 参数名称无效')
    const source=x.source??'launch'
    ensure(['launch','requirement','systems','title','field','file'].includes(source),'不支持的 Pack 输入来源')
    ensure(x.required===undefined||typeof x.required==='boolean','Pack 参数必填设置无效')
    ensure(!x.stage||profile.stages.includes(x.stage),'Pack 输入阶段不存在')
    const binding=x.binding??x.key
    ensure(typeof binding==='string'&&binding.trim()&&binding.length<=240,'Pack 来源名称无效')
    return {binding,key:x.key,label:x.label.trim(),source,required:x.required!==false,...x.stage&&{stage:x.stage}}
  })
}

export function resolveInputs(node,inputs,profile){
  const values=[]
  for(const spec of profile.inputs||[]){
    if(['file','field'].includes(spec.source)){
      const matches=(node.inputRefs||[]).filter(r=>(r.type===spec.source||spec.source==='file'&&r.type==='artifact')&&r.key===spec.binding)
      ensure(matches.length<=1&&(!spec.required||matches.length===1),'请为「'+node.name+'」指定唯一上游来源：'+spec.label)
      if(matches.length)values.push({...spec,value:matches[0]})
      continue
    }
    const value=spec.source==='launch'?inputs.parameters?.[spec.key]:
      spec.source==='systems'?(node.systemId?[node.systemId]:inputs.systemIds):
      spec.source==='title'?(inputs.topicTitles?.[node.id]||node.name):inputs.requirement
    ensure(!spec.required||value?.length,'缺少发起参数：'+spec.label)
    if(value?.length)values.push({...spec,value})
  }
  return values
}

export function stageInputs(node,phase){
  return (node.packProfile?.values||[]).filter(x=>!x.stage||x.stage===phase)
    .map(({label,value})=>({label,value}))
}

// A stage-specific reference must not leak through the ordinary upstream list.
export function stageDependencies(node,phase,items){
  const bindings=(node.packProfile?.values||[]).filter(x=>['file','field'].includes(x.source))
  if(!bindings.length)return items
  return items.flatMap(item=>{
    if(item.role!=='upstream')return [item]
    const allowed=(type,key)=>{
      const refs=bindings.filter(x=>x.source===type&&x.value.nodeId===item.nodeId&&x.value.key===key)
      return !refs.length||refs.some(x=>!x.stage||x.stage===phase)
    }
    const fields=Object.fromEntries(Object.entries(item.fields||{}).filter(([key])=>allowed('field',key)))
    const artifacts=(item.artifacts||[]).filter(f=>{const key=f.artifactKey||f.relativePath;return !key||allowed('file',key)})
    if(!artifacts.length&&!Object.keys(fields).length&&!item.summary)return []
    return [{...item,fields,artifacts}]
  })
}
