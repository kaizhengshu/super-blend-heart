import fs from 'node:fs';
import path from 'node:path';
const rel='control/observability/events.jsonl';
export function recordEvent(root,event){const file=path.join(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});const row={ts:new Date().toISOString(),...event};fs.appendFileSync(file,JSON.stringify(row)+'\n','utf8');}

// Rechecks and notification attempts change the ledger without creating dispatches.
export function recordMetric(root,event){
  try{recordEvent(root,event)}catch(e){console.warn('BH 指标写入失败',e.code)}
}
export function recordWorkflowRun(root,run){
  if(!run?.workflow)return
  recordMetric(root,{type:'run',runId:run.id,triggerId:run.workflow.missionId||run.id,
    taskId:run.jobId,packId:run.packId,status:run.status,outputs:run.workflowReport?.documents?.length||0,
    durationMs:Math.max(0,Date.parse(run.finishedAt)-Date.parse(run.startedAt))})
}
export function dailySummary(root,day){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('日期格式错误')
  const out={day,events:0,triggers:0,dispatches:0,rechecks:0,notifications:0,byType:{},byPack:{},byTemplate:{},byStatus:{},outputs:0,durationMs:0}
  const sources=[path.join(root,'../archives/observability',day.slice(0,7).replace('-','/'),'events.jsonl'),path.join(root,rel)]
  const runs=new Map(),triggers=new Set(),seen=new Set()
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'})
  for(const file of sources){
    if(!fs.existsSync(file))continue
    for(const line of fs.readFileSync(file,'utf8').split(/\r?\n/)){
      if(!line)continue
      let e
      try{e=JSON.parse(line)}catch{continue}
      if(!Number.isFinite(Date.parse(e?.ts))||date.format(new Date(e.ts))!==day)continue
      if(e.type==='dashboard_test'||e.type==='dashboard_push_test')continue
      if(e.eventId&&seen.has(e.eventId))continue
      if(e.eventId)seen.add(e.eventId)
      if(e.type==='recheck'){out.rechecks++;continue}
      if(e.type==='notification'){out.notifications++;continue}
      if(e.type==='acceptance'){
        const prior=runs.get(e.runId)
        if(prior)prior.status=e.status
        continue
      }
      const key=e.runId||Symbol()
      runs.set(key,e)
      triggers.add(e.triggerId||key)
    }
  }
  out.tasks=new Set([...runs.values()].map(e=>e.taskId).filter(Boolean)).size
  out.triggers=triggers.size
  out.events=out.dispatches=runs.size
  for(const e of runs.values()){
    for(const [key,value] of [['byType',e.type],['byPack',e.packId||'unknown'],['byTemplate',e.templateId||'custom'],['byStatus',e.status||'unknown']]){
      const map=out[key]
      if(!Object.hasOwn(map,value))Object.defineProperty(map,value,{value:0,writable:true,enumerable:true})
      map[value]++
    }
    out.outputs+=Number(e.outputs||0)
    out.durationMs+=Number(e.durationMs||0)
  }
  return out
}
export function currentDay(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date())}

export async function pushDailySummary(root, day, target, extra = {}){ const summary=dailySummary(root,day); if(!target?.url) return {ok:false,reason:'missing_url',summary}; const resp=await fetch(target.url,{method:'POST',headers:{'content-type':'application/json',...(target.headers||{})},body:JSON.stringify({kind:'blend-heart.daily-usage',...extra,...summary})}); return {ok:resp.ok,status:resp.status,summary}; }

