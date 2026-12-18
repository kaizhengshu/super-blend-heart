// Compatibility for a web bundle loaded before the BH host has restarted.
// Keep requests alive across SPA navigation; never put private prompts in localStorage.
import {ElNotification} from 'element-plus'
import 'element-plus/es/components/notification/style/css'
import {messageOf,request} from '../client.js'

const key='bh.workflow.tab-proposals.v1'
const jobs=new Map()
try{
  for(const row of JSON.parse(sessionStorage.getItem(key)||'[]')){
    if(row.status==='running')Object.assign(row,{status:'failed',error:'页面刷新中断了等待，请核对后重试。'})
    jobs.set(row.id,row)
  }
}catch{ /* Storage may be disabled. */ }
function persist(){
  try{sessionStorage.setItem(key,JSON.stringify([...jobs.values()]))}catch{ /* Keep the in-memory result. */ }
}
export function submitInTab(body){
  const payload=JSON.parse(JSON.stringify(body))
  const running=[...jobs.values()].filter(j=>j.status==='running')
  const same=running.find(j=>JSON.stringify(j.payload)===JSON.stringify(payload))
  if(same)return same
  if(running.length>=3)throw Error('已有三项提案正在生成，请稍后再试')
  const {baseline,source,instruction}=payload
  const old=payload.draftId?jobs.get(payload.draftId):null
  if(payload.draftId&&(!old||old.awaiting||old.status==='running'||(old.revision||0)!==payload.revision))throw Error('草稿已变化，请重新打开')
  const id=old?.id||'tab-'+crypto.randomUUID()
  const job={...old,id,revision:(old?.revision||0)+1,viewed:false,error:null,originalInstruction:payload.originalInstruction,materials:payload.materials,updatedAt:Date.now(),template:payload.template,status:'running',title:old?.title||baseline.name||instruction.slice(0,36),createdAt:old?.createdAt||Date.now(),baseline,source,instruction,payload}
  jobs.set(id,job)
  persist()
  request('/templates/propose',{instruction,template:payload.template},{timeout:180000})
    .then(proposal=>{
      if(job.status!=='running')return
      if(!proposal?.proposal||!proposal?.template?.steps?.length||!proposal.checks?.length)throw Error('未收到完整提案')
      Object.assign(job,{awaiting:!!old?.proposal,previous:old?.proposal?{proposal:old.proposal,adopted:old.adopted??null}:null,adopted:null,status:'ready',proposal,title:proposal.template.name})
    }).catch(error=>job.status==='running'&&Object.assign(job,{status:'failed',error:messageOf(error)}))
    .finally(()=>{
      if(job.status==='cancelled')return
      job.completedAt=Date.now()
      delete job.payload
      persist()
      ElNotification({title:job.status==='ready'?'智能编排 · 提案已生成':'智能编排 · 生成失败',
        message:job.title+'，请在智能编排中查看。',type:job.status==='ready'?'success':'warning'})
    })
  return job
}
export function tabRows(){
  return [...jobs.values()].reverse().map(({previous,materials,payload,proposal,baseline,source,instruction,template,...row})=>({...row,nodes:proposal?.template.steps.flatMap(s=>s.nodes).length,parallel:proposal?.template.steps.filter(s=>s.nodes.length>1).length}))
}
export function updateTabJob(id,action,templateId){
 const job=jobs.get(id)
 if(!job)throw Error('草稿不存在')
 if(action==='cancel'){
  if(job.status!=='running')throw Error('生成已结束')
  job.status='cancelled'
  job.completedAt=Date.now()
  delete job.payload
 }else if(action==='read')job.viewed=true
 else{
  job.updatedAt=Date.now()
  if(action==='adopt'){job.adopted=templateId;job.viewed=true}
  else if(action==='accept'&&job.awaiting){job.awaiting=false;job.revision++}
  else if(action==='restore'&&job.previous){
    job.awaiting=false
    Object.assign(job,job.previous,{title:job.previous.proposal.template.name,previous:null,status:'ready',error:null,revision:job.revision+1})
  }
 }
 persist()
}
export function tabJob(id){return jobs.get(id)}
export function removeTabJob(id){jobs.delete(id);persist()}
