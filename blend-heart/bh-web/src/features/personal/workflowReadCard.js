const runPattern=/^wf-[0-9a-f]{32}$/
const styles=new Map([
 ['pending','待执行'],['running','执行中'],['waiting','等待时段'],['blocked','已阻塞'],['failed','失败'],
 ['review','待确认'],['unverified','待核实'],['done','已完成'],['paused','已暂停'],['stopped','已终止'],
])
export const validWorkflowCardId=id=>typeof id==='string'&&runPattern.test(id)
export function openUiQaEnabled(value,query){return value==='1'&&query==='qa'}

export function readWorkflowCard(requestId,payload){
 const run=payload?.run
 if(!validWorkflowCardId(requestId)||run?.id!==requestId||!styles.has(run.status)||
    !run.nodes||typeof run.nodes!=='object'||Array.isArray(run.nodes))return null
 const nodes=Object.values(run.nodes).filter(node=>node&&typeof node==='object')
 const title=[run.inputs?.title,run.title,run.template?.name].find(text=>typeof text==='string'&&text.trim())
 return {
  id:requestId,title:title?.trim().slice(0,100)||'流程实例',status:styles.get(run.status),
  done:nodes.filter(node=>node.status==='done'||node.status==='skipped').length,total:nodes.length,
  evidence:nodes.reduce((count,node)=>count+(node.status==='done'&&Array.isArray(node.publishedArtifacts)?node.publishedArtifacts.length:0),0),
 }
}
