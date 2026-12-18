import {ref} from 'vue'
import {request} from '../client.js'
import {tabRows,tabJob,submitInTab,removeTabJob,updateTabJob} from './tabProposals.js'

export const unreadDrafts=ref(0)
const local=id=>id?.startsWith('tab-')
let server,detecting
export function setHost(catalog){if(catalog)server=!!catalog.capabilities?.backgroundProposals}
export async function listDrafts(signal){
 let remote=[]
 if(server===undefined){
  detecting??=request("/catalog").then(setHost).finally(()=>{detecting=null})
  await detecting
 }
 if(server!==false){
  try{remote=(await request('/proposals',undefined,{signal})).jobs;server=true}
  catch(e){if(e.status!==404)throw e;server=false}
 }
 const rows=[...remote,...tabRows()].sort((a,b)=>(b.updatedAt||b.createdAt)-(a.updatedAt||a.createdAt))
 unreadDrafts.value=rows.filter(r=>!r.viewed&&r.status==='ready').length
 return rows
}
export function submitDraft(body,catalog){
 setHost(catalog)
 if(body.draftId&&local(body.draftId))return submitInTab(body)
 if(body.draftId&&!catalog?.capabilities?.reviseDrafts)throw Error('当前后端尚不支持原稿更新，请更新控制台')
 return server?request('/proposals',body):submitInTab(body)
}
export async function getDraft(id){
 const job=local(id)?tabJob(id):await request('/proposals/detail?id='+encodeURIComponent(id))
 if(!job)throw Error('草稿已清理或属于其他标签页')
 return job
}
export async function changeDraft(id,action,templateId,revision){
 if(action==='remove')return local(id)?removeTabJob(id):request('/proposals/remove',{id})
 return local(id)?updateTabJob(id,action,templateId):request('/proposals/update',{id,action,templateId,revision})
}
export async function waitDraft(id,signal){
 while(!signal.aborted){
  await new Promise(resolve=>setTimeout(resolve,1200))
  if(signal.aborted)return
  const job=await getDraft(id)
  if(job.status==='running')continue
  if(job.status!=='ready')throw Error(job.error||'已取消生成')
  if(!signal.aborted)await changeDraft(id,'read').catch(()=>{})
  return job.proposal
 }
}
