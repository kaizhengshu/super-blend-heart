import {reactive} from 'vue'

export const handoffApprovalChecks=Symbol()
export const handoffProofScope=(runId,nodeId,state,view)=>view.bindingKey
 ?JSON.stringify([runId,nodeId,view.attempt,view.phase,state.binding?.phase,view.bindingKey])
 :null

// Only known 404/409 persists. Unrelated successes cannot clear it; if a read
// is interrupted, keep earlier definitive evidence and release only its wait.
export function createHandoffApprovalChecks(){
 const rows=reactive(new Map())
 const key=(scope,file)=>JSON.stringify([scope,file])
 return {
  begin(scope,file){
   if(!scope)return ()=>{}
   const id=key(scope,file),ticket=Symbol()
   const failed=rows.get(id)?.failed===true
   rows.set(id,{ticket,failed})
   return outcome=>{
    if(rows.get(id)?.ticket!==ticket)return
    if(outcome==='unavailable'||(outcome!=='verified'&&failed))rows.set(id,{failed:true})
    else rows.delete(id)
   }
  },
  status(scope,files){
   if(!scope)return ''
   const matches=files.map(file=>rows.get(key(scope,file.id)))
   if(matches.some(row=>row?.failed))return 'unavailable'
   return matches.some(row=>row?.ticket)?'pending':''
  },
 }
}
