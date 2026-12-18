import {recordMetric} from '../bh-console-api/bh-observability-lib.mjs'
import {randomUUID} from 'node:crypto'
import {readRun,patchRun,runLogPath,listRuns,isWorkflowRun} from '../../.opencode/lib/bh-batch-runs-lib.js'
import {claimLocal} from '../../.opencode/lib/bh-local-owner.js'
import {getJob,maybeCloseJobOnSuccess} from '../../.opencode/lib/bh-batch-jobs-lib.js'
import {cronVersion} from '../../.opencode/lib/bh-cron-backlog.js'
import {deliverRunResult} from '../../.opencode/lib/bh-batch-delivery-lib.js'
import {notifyAcceptance,sendJobSuccessNotification} from '../../.opencode/lib/bh-batch-notification-lib.js'
import {publicationState} from './publication.mjs'
import {checkDocument} from '../../agentic-workflow/workflow/program-check.mjs'
import {review} from './acceptance.mjs'

export async function decideBatch(root,id,cmd,judge=review){
  const conflict=()=>{throw Error('验收状态已改变，请刷新后核对')}
  if(!/^run-[a-z0-9-]+$/i.test(id))return conflict()
  const run=readRun(root,id), a=run?.acceptance
  const retryNotice=cmd?.action==='notify'&&run?.publication?.ready&&run.notificationError&&run.acceptanceJob?.successNotification?.enabled
  const inspect=cmd?.action==='inspect'&&run?.status==='supervisor_rejected'&&a?.checks.at(-1)?.stage==='program'
  if(!a||isWorkflowRun(run)||!inspect&&!retryNotice&&run.status!=='needs_user'||a.token!==cmd?.token||
     !(inspect||retryNotice||a.status==='manual'&&['approve','reject'].includes(cmd.action)||a.status==='unknown'&&cmd.action==='recheck'))return conflict()
  const release=claimLocal(runLogPath(root,id)+'.accept')
  if(!release)return conflict()
  try{
    const current=()=>{const row=readRun(root,id)
      if(row?.status!==run.status||row.acceptance?.token!==cmd.token)return conflict()
    }
    current()
    if(retryNotice){
      const notice=sendJobSuccessNotification(root,run.acceptanceJob,id,run)
      recordMetric(root,{type:'notification',runId:id})
      return patchRun(root,id,{acceptance:{...a,token:randomUUID()},pendingNotice:notice.ok?null:run.pendingNotice,notificationId:notice.id||null,notificationError:notice.error||null})
    }
    if(inspect){
      const check=checkDocument(run.outputText||'',a.checks.at(-1).rule)
      recordMetric(root,{type:'recheck',runId:id,eventId:cmd.token})
      // A different outcome on the same immutable input requires investigation.
      if(check.status!=='rejected')throw Error('重查结果与原记录不一致，请核实原件')
      return patchRun(root,id,{acceptance:{...a,token:randomUUID(),checks:[...a.checks,
        {...check,stage:'program',reason:'重查原件 · '+check.reason,at:new Date().toISOString()}]}})
    }
    let check
    if(cmd.action==='recheck'){
      recordMetric(root,{type:'recheck',runId:id,eventId:cmd.token})
      try{check={stage:'ai',...await judge(root,a.criteria,run.outputText)}}
      catch{check={stage:'ai',status:'unknown',reason:'复核失败，可重新验收'}}
    }else check={stage:'manual',status:cmd.action==='approve'?'passed':'rejected',reason:cmd.action==='approve'?'人工确认通过':'人工驳回'}
    current()
    const at=new Date().toISOString()
    const status=check.status==='passed'&&a.manual&&check.stage==='ai'?'manual':check.status
    const acceptance={...a,status,reason:status==='manual'?'请确认本次交付':check.reason,at,token:randomUUID(),checks:[...a.checks,{...check,at}]}
    if(status==='rejected')recordMetric(root,{type:'acceptance',runId:id,status:'supervisor_rejected'})
    if(status!=='passed'){
      const pending=patchRun(root,id,{acceptance,error:acceptance.reason,
      ...(status==='rejected'&&{status:'supervisor_rejected',finishedAt:at})})
      if(notifyAcceptance(root,pending))recordMetric(root,{type:'notification',runId:id})
      return pending
    }
    const job=run.acceptanceJob,live=getJob(root,job.id)
    const latest=listRuns(root,{jobId:job.id,summaryOnly:true,limit:Infinity})
      .filter(r=>r.id!==id&&r.startedAt>=run.startedAt)
    const historical=job.historical||!live||cronVersion(live)!==a.version||latest.length>0
    const result={runId:id,jobId:job.id,topicId:run.topicId,status:'success',outputText:run.outputText,finishedAt:at,acceptance}
    let delivery
    try{delivery=await deliverRunResult(root,{...job,historical},result)}
    catch(e){delivery={ok:false,deliveryError:String(e.message)}}
    const publication=publicationState(result,delivery,job)
    const saved=patchRun(root,id,{acceptance,publication,pendingNotice:publication.ready&&job.successNotification?.enabled?job:null,status:'success',finishedAt:at,error:null,
      deliveryPath:delivery.results?.file?.path||null,deliveryError:delivery.deliveryError||null})
    if(saved)recordMetric(root,{type:'acceptance',runId:id,status:saved.status})
    if(saved&&publication.ready){
      const notice=sendJobSuccessNotification(root,job,id,result)
      if(!notice.skipped)recordMetric(root,{type:'notification',runId:id})
      if(saved.pendingNotice||!notice.skipped)patchRun(root,id,{pendingNotice:notice.ok?null:saved.pendingNotice,notificationId:notice.id||null,notificationError:notice.error||null})
      if(!historical)maybeCloseJobOnSuccess(root,live,{...result,supervisorVerified:run.supervisorVerified})
    }
    return saved
  }finally{release()}
}

// Recover only the committed publication's notification, never replay execution.
// Dedupe by job + run even if the process died after writing the inbox entry.
export function recoverPublications(root){
  for(const row of listRuns(root,{summaryOnly:true,limit:Infinity})){
    if(!row.pendingNotice||row.status!=='success')continue
    const run=readRun(root,row.id)
    if(!run?.publication?.ready||!run.pendingNotice||isWorkflowRun(run))continue
    const notice=sendJobSuccessNotification(root,run.pendingNotice,run.id,run)
    if(!notice.skipped)recordMetric(root,{type:'notification',runId:run.id})
    patchRun(root,run.id,{pendingNotice:notice.ok?null:run.pendingNotice,
      notificationId:notice.id||null,notificationError:notice.error||null})
  }
}
