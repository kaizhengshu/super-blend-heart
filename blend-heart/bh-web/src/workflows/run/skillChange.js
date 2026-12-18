// The runtime accepts catalog IDs, not paths typed by the operator.
export const maxRunSkills = 32
export function safeSkillId(id){
 return typeof id==='string'&&id.length<=250&&/^skills\//.test(id)&&
   !/[\\:\x00-\x1f\x7f]/.test(id)&&id.split('/').slice(1).every(
     part=>part&&part.trim()===part&&!part.startsWith('.')&&part!=='node_modules')
}
export function availableRunSkills(data){
 if(!Array.isArray(data?.nodeSkills))return null
 const rows=new Map()
 for(const item of data.nodeSkills){
   if(!safeSkillId(item?.id)||rows.has(item.id))continue
   // Catalog display names can be descriptive, but should never reveal a path.
   const name=typeof item.name==='string'&&item.name.trim()&&!/[\\/:\x00-\x1f]/.test(item.name)?
     item.name.trim():item.id.split('/').at(-1)
   rows.set(item.id,{id:item.id,name})
 }
 return rows
}
export function runSkillLabel(id,catalog){
 if(catalog?.has(id))return catalog.get(id).name
 return safeSkillId(id)?id.split('/').at(-1)+'（当前不可用）':'不受支持的原技能'
}
export function sameRunSkills(before,after){
 return before.length===after.length&&before.every((id,i)=>id===after[i])
}
function uniqueSelection(selection){
 return Array.isArray(selection)&&selection.length<=maxRunSkills&&new Set(selection).size===selection.length
}
// A stale option already present in an instance can be removed, but never added
// back. Final validation requires every remaining ID to be catalogued.
export function acceptRunSkillSelection(selection,current,catalog){
 return !!catalog&&uniqueSelection(selection)&&selection.every(id=>catalog.has(id)||current.includes(id))
}
export function runSkillPatch(before,after,catalog){
 if(sameRunSkills(before,after))return {valid:true}
 if(!catalog||!uniqueSelection(after)||!after.every(id=>catalog.has(id)))return {valid:false}
 return {valid:true,skillPaths:[...after]}
}
