import {randomUUID} from 'node:crypto'
import {checkDocument} from '../../agentic-workflow/workflow/program-check.mjs'
import {cronVersion} from '../../.opencode/lib/bh-cron-backlog.js'

export async function review(root,criteria,body){
  const {sessionClient}=await import('../bh-console-api/workflows/session-client.mjs')
  const {reviewDocument}=await import('../bh-console-api/workflows/adviser.mjs')
  return reviewDocument(sessionClient(root),criteria,body)
}

export async function evaluate(job,body,judge){
  if(!job.acceptFormat&&!job.acceptCriteria&&!job.acceptManual)return null
  const checks=[]
  const finish=(status,reason)=>({status,reason,checks,token:randomUUID(),version:job.occurrence?.version||cronVersion(job),
    manual:!!job.acceptManual,criteria:job.acceptCriteria||'',at:new Date().toISOString()})
  if(job.acceptFormat){
    const result=checkDocument(body,job.acceptFormat)
    checks.push({stage:'program',...result})
    if(result.status!=='passed')return finish('rejected',result.reason)
  }
  if(job.acceptCriteria){
    let result
    try{result=await judge(job.acceptCriteria,body)}
    catch{result={status:'unknown',reason:'独立复核未取得有效结论，请核对模型连接并重新验收'}}
    checks.push({stage:'ai',...result})
    if(result.status!=='passed')return finish(result.status==='rejected'?'rejected':'unknown',result.reason)
  }
  return job.acceptManual?finish('manual','请确认本次交付'):finish('passed','验收通过')
}
