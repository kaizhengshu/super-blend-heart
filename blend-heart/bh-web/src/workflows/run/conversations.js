import {reactive} from 'vue'
import {messageOf,requestKey,workflowApi} from '../client.js'

// A run owns its drafts and in-flight receipts. A tab switch or fresh binding
// must never substitute a new target or send a draft from another session.
export function createConversations(){
 const sessions=new Map()
 return function session(runId,id,sessionId,attempt){
   const key=JSON.stringify([runId,id,sessionId,attempt])
   if(sessions.has(key))return sessions.get(key)
   const view=reactive({draft:'',pending:false,feedback:null,messages:[],openActivities:new Set(),top:false,unread:false,scroll:null})
   sessions.set(key,view)
   return view
 }
}

export function mergeMessages(previous,delta,earlier=false){
 const messages=new Map((earlier?[...delta,...previous]:[...previous,...delta]).map(m=>[m.id,m]))
 return Array.from(messages.values())
}
// Match a provider receipt by message ID. Identical text from an earlier turn
// must not upgrade an accepted or uncertain message to delivered.
export function reconcileDelivery(view){
 const receipt=view.feedback
 if(!receipt?.id||!['accepted','unknown'].includes(receipt.status))return
 if(!view.messages.some(m=>m.id===receipt.id&&m.role==='user'))return
 // Accepted sends already cleared their original draft at the time of acceptance.
 if(receipt.status==='unknown'&&view.draft.trim()===receipt.text)view.draft=''
 view.feedback={status:'delivered'}
}
export async function contact(view,action){
 if(view.pending)return
 const {type,run,node,text}=action
 const send=type==='send'
 view.pending=true
 view.feedback=null
 try{
   const response=send?await workflowApi.send(run,node.id,text,requestKey()):await workflowApi.open(run,node.id)
   const status=response.status
   const known=send?['accepted','delivered'].includes(status):status==='opened'
   if(send&&known&&view.draft.trim()===text)view.draft=''
   view.feedback={
    status:known?status:'unknown',
    ...(send&&{id:response.id,text}),
    message:known?'':response.message||'请先检查目标会话。',
   }
   reconcileDelivery(view)
 }catch(e){
   const uncertain=e.unknown||!e.status||e.status>=500
   view.feedback={status:uncertain?'unknown':'failure',message:messageOf(e)}
 }finally{
   view.pending=false
 }
}
