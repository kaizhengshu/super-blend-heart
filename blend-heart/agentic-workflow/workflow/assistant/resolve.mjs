import {ensure} from '../data.mjs'
import {allNodes} from '../definition.mjs'

function patchDraft(base,patch){
  ensure(base?.steps?.length&&patch&&typeof patch==='object'&&!Array.isArray(patch),'局部修改需要已有草稿')
  ensure(Object.keys(patch).every(k=>['name','description','category','nodes'].includes(k)),'不支持的局部修改字段')
  const {nodes=[],...fields}=patch
  ensure(Array.isArray(nodes),'修改节点必须是数组')
  const result={...structuredClone(base),...fields}
  const seen=new Set()
  for(const row of nodes){
    const node=allNodes(result).find(n=>n.id===row?.id)
    ensure(node&&!seen.has(node.id),'修改目标不存在或重复')
    seen.add(node.id)
    const protectedFields=['ref','version','kind','copyFrom','materials','packId','scriptId']
    if(node.ref)protectedFields.push('prompt','expected','acceptance')
    ensure(!protectedFields.some(k=>Object.hasOwn(row,k)),'修改引用或节点定义请返回完整模板')
    ensure(!Object.hasOwn(row,'__proto__'),'无效字段')
    Object.assign(node,row)
  }
  return result
}

export function resolveProposal(answer,base,personal,adapter){
  if(answer?.patch){
    ensure(Object.keys(answer).length===1,'局部修改不能混入完整模板')
    return patchDraft(base,answer.patch)
  }
  const result=structuredClone(answer)
  for(const step of Array.isArray(result?.steps)?result.steps:[]){
    for(const [i,node] of (Array.isArray(step?.nodes)?step.nodes:[]).entries()){
      if(!node?.copyFrom)continue
      ensure(typeof node.copyFrom==='string'&&Object.keys(node).every(k=>['id','copyFrom'].includes(k)),'复制节点仅接受 id 和 copyFrom')
      const key=node.copyFrom
      let source
      if(key.startsWith('personal:')){
        const item=personal.find(n=>n.id===key.slice(9))
        if(item){
          const {digest,...definition}=item
          source=definition
        }
      }else if(key.startsWith('task:')){
        source=adapter.fromTask?.({taskId:key.slice(5)})?.node
      }
      ensure(source,'未找到可复制的个人节点或任务模板')
      step.nodes[i]={...structuredClone(source),id:node.id}
    }
  }
  return result
}
