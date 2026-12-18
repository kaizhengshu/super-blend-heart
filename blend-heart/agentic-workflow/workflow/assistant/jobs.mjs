import {randomUUID} from 'node:crypto'
import {existsSync,readdirSync,unlinkSync,renameSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {digest,ensure,readJson,required,saveJson,WorkflowError} from '../data.mjs'

const valid=/^proposal-[a-f0-9]{32}$/


// The host owns model calls. Browser disconnects never cancel a submitted job.
export function createProposalJobs(dir,designer,notify,legacy){
  // Move only known job files. Never replace an existing draft.
  if(legacy&&existsSync(legacy)&&legacy!==dir){
    mkdirSync(dir,{recursive:true})
    for(const name of readdirSync(legacy)){
      if(!name.endsWith('.json')||!valid.test(name.slice(0,-5))||existsSync(join(dir,name)))continue
      const file=join(legacy,name)
      let job
      try{job=readJson(file)}catch{continue}
      if(name!==job?.id+'.json')continue
      try{renameSync(file,join(dir,name))}catch(e){
        if(e.code!=='EXDEV')throw e
        saveJson(join(dir,name),job)
        unlinkSync(file)
      }
    }
  }
  const rows=new Map()
  const file=id=>join(dir,id+'.json')
  function index(job){
    const {id,title,status,createdAt,key,viewed,updatedAt,adopted,completedAt}=job
    const steps=job.proposal?.template?.steps||[]
    rows.set(id,{awaiting:job.awaiting,revision:job.revision,id,title,status,createdAt,key,viewed,updatedAt,adopted,completedAt,
      nodes:steps.reduce((sum,s)=>sum+s.nodes.length,0),parallel:steps.filter(s=>s.nodes.length>1).length})
  }
  function save(job){
    saveJson(file(job.id),job)
    index(job)
  }
  function complete(job){
    job.completedAt=Date.now()
    save(job)
    Promise.resolve().then(()=>notify?.({attempt:job.attempt,proposalId:job.id,title:job.title,failed:job.status==='failed'}))
      .catch(()=>{ /* A failed notification must not discard the proposal. */ })
  }
  if(existsSync(dir))for(const name of readdirSync(dir)){
    if(!name.endsWith('.json')||!valid.test(name.slice(0,-5)))continue
    try{
      const job=readJson(join(dir,name))
      if(name!==job.id+'.json')continue
      if(job.status==='running')complete({...job,status:'failed',error:'控制台重启中断了生成，请重试。'})
      else index(job)
    }catch{ /* An unreadable entry must not block the template library. */ }
  }
  function get(id){
    ensure(rows.has(id),'提案不存在或已清理',404)
    return readJson(file(id))
  }
  function submit(body){
    const instruction=required(body.instruction,4000,'修改要求')
    const old=body.draftId?get(body.draftId):null
    const {template=null,baseline=null,source=null}=body
    const materials=body.materials??[]
    ensure(Array.isArray(materials)&&materials.length<=12,'最多添加 12 份资料')
    const documents=materials.map(m=>({name:required(m?.name,240,'资料名称'),content:required(m?.content,60000,'资料内容')}))
    ensure(documents.reduce((sum,m)=>sum+m.content.length,0)<=60000,'资料合计超过 60000 字，请分批提交')
    const key=digest({draftId:body.draftId,instruction,template,baseline,source,documents})
    const active=[...rows.values()].filter(j=>j.status==='running')
    const same=active.find(j=>j.key===key)
    if(same)return same
    ensure(active.length<3,'已有三项提案正在生成，请稍后再试',429)
    if(old)ensure(!old.awaiting&&old.status!=='running'&&body.revision===(old.revision||0),'草稿已变化，请刷新后再调整',409)
    const id=old?.id||'proposal-'+randomUUID().replaceAll('-','')
    const title=String(template?.name||baseline?.name||'新建模板').slice(0,100)
    const job={...old,id,key,attempt:randomUUID(),revision:(old?.revision||0)+1,viewed:false,error:null,title:old?.title||title,template,createdAt:old?.createdAt||Date.now(),updatedAt:Date.now(),materials:documents,status:'running',instruction,baseline,source}
    save(job)
    setImmediate(async()=>{
      let result
      try{
        const proposal=await designer.propose({template,instruction},documents)
        result={...job,status:'ready',proposal,title:proposal.template.name,
          awaiting:!!old?.proposal,previous:old?.proposal?{proposal:old.proposal,adopted:old.adopted??null}:null,adopted:null}
      }catch(error){
        result={...job,status:'failed',error:error instanceof WorkflowError?error.message:'提案生成失败，请检查模型连接。'}
      }
      if(rows.get(id)?.status!=='running'||get(id).attempt!==job.attempt)return
      try{complete(result)}catch{rows.set(id,{...rows.get(id),status:'failed'})}
    })
    return rows.get(id)
  }
  function update({id,action,templateId,revision}){
    const job=get(id)
    if(action==='cancel'){
      ensure(job.status==='running','生成已经结束',409)
      Object.assign(job,{status:'cancelled',completedAt:Date.now(),viewed:true})
    }else{
      ensure(job.status!=='running','请等待生成完成',409)
      if(action==='read')job.viewed=true
      else if(action==='accept'){
        ensure(job.awaiting&&revision===job.revision,'当前结果已变化，请刷新',409)
        job.awaiting=false
        job.revision++
        job.updatedAt=Date.now()
      }else if(action==='restore'){
        ensure(revision===job.revision,'当前结果已变化，请刷新',409)
        job.awaiting=false
        ensure(job.previous?.proposal,'没有可恢复的版本')
        Object.assign(job,job.previous,{title:job.previous.proposal.template.name,previous:null,status:'ready',error:null,revision:job.revision+1,updatedAt:Date.now()})
      }else if(action==='adopt'){
        ensure(!job.awaiting&&job.status==='ready','请先确认调整结果')
        job.adopted=templateId
        job.viewed=true
        job.updatedAt=Date.now()
      }else ensure(false,'不支持的草稿操作')
    }
    save(job)
    return rows.get(id)
  }
  return {submit,get,update,has:id=>rows.has(id)&&!rows.get(id).viewed,list(){
    return {jobs:[...rows.values()].sort((a,b)=>b.createdAt-a.createdAt)}
  },remove(id){
    ensure(rows.has(id)&&rows.get(id).status!=='running','生成中的提案不能移除',409)
    unlinkSync(file(id))
    rows.delete(id)
    return {ok:true}
  }}
}
