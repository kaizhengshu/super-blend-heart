// Keep group boundaries independent of polling and pagination. A real message
// always breaks a run of tool-only rows, even when it was formerly streaming.
export function sessionRows(messages,previous=[]){
 const anchors=new Set(previous.filter(row=>row.activity).map(row=>row.anchor))
 const rows=[]
 let actions=[]
 function flush(){
   if(!actions.length)return
   const anchor=actions.find(m=>anchors.has(m.id))?.id??actions[0].id
   rows.push({key:'activity:'+anchor,anchor,activity:true,messages:actions})
   actions=[]
 }
 for(const message of messages){
   if(message.activity&&['assistant','agent','tool'].includes(message.role)){
     actions.push(message)
     continue
   }
   flush()
   rows.push({key:'message:'+message.id,message})
 }
 flush()
 return rows
}

export function isLiveActivity(row,last,status,historical){
 return Boolean(!historical&&row.activity&&row===last&&['busy','streaming','running'].includes(status))
}

export function activityOpen(row,expanded){
 return row.messages.some(m=>expanded.has(m.id))
}
export function toggleActivity(row,expanded){
 if(activityOpen(row,expanded)){
   for(const m of row.messages)expanded.delete(m.id)
 }else expanded.add(row.anchor)
}
