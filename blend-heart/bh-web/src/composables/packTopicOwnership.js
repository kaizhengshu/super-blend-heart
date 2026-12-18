const runIdPattern=/^wf-[a-f0-9]{32}$/
const nodeIdPattern=/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/
const own=(value,key)=>value&&typeof value==='object'&&Object.hasOwn(value,key)
const validNodeId=value=>typeof value==='string'&&nodeIdPattern.test(value)&&
 !Object.hasOwn(Object.prototype,value)&&value!=='prototype'

export function packTopicOwnership(topic){
 const relation=topic?.workflow
 const contract=topic?.contract
 const rawRun=own(contract,'workflow_id'),rawNode=own(contract,'workflow_node')
 const canonical=relation!==undefined&&relation!==null
 if(canonical&&typeof relation.missionId==='string'&&runIdPattern.test(relation.missionId)&&validNodeId(relation.nodeId)&&
    (!rawRun||contract.workflow_id===relation.missionId)&&(!rawNode||contract.workflow_node===relation.nodeId)){
   return {kind:'workflow',target:{path:'/flows/instances/'+relation.missionId,query:{tab:'list',node:relation.nodeId}}}
 }
 // An older response can lack the normalized relation. A partial or
 // contradictory marker is not permission to create an independent job.
 return {kind:canonical||rawRun||rawNode?'uncertain':'ordinary',target:null}
}
