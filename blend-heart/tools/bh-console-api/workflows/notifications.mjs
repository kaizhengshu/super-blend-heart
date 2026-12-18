import {recordMetric} from '../bh-observability-lib.mjs'
import {writeMessage} from '../../../.opencode/lib/bh-notification-pool-lib.js'

const checkTime=new Intl.DateTimeFormat('zh-CN',{
  timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
})

// Workflow approvals are local BH notifications in every deployment.
// Never export them through the corporate distribution channel or turn
// the message body into an executable prompt. The action re-opens the
// current instance, whose revision and allowed actions are checked again.
export function notify(root,item){
  if(item.proposalId){
    const id=item.proposalId
    const result=writeMessage(root,{
      type:'other',level:item.failed?'warning':'info',priority:2,contentFormat:'text',
      title:item.failed?'智能编排 · 生成失败':'智能编排 · 提案已生成',
      content:item.title+'　'+(item.failed?'查看原因后重试':'请核对变更，确认后应用到草稿'),
      dedupeKey:'workflow:'+id+':'+(item.attempt||'1'),metadata:{workflow:{proposalId:id}}
    },{source:{kind:'workflow',id}})
    if(!result.ok)throw Error('本地消息写入失败')
    return result.id
  }
  recordMetric(root,{type:'notification',runId:item.runId})
  const wait=item.missedWindow
  const reason=wait
    ? wait.nodeName+' · 下次检查启动条件 '+checkTime.format(new Date(wait.dueAt))+'（北京时间）'
    : item.reason||'请核对当前状态'
  const result=writeMessage(root,{
    type:'other',level:'warning',priority:2,contentFormat:'text',
    title:'流程待办 · '+item.title,
    content:item.template+'　'+String(reason).slice(0,480),
    dedupeKey:'workflow:'+item.key,
    metadata:{workflow:{runId:item.runId,nodeId:item.nodeId,attempt:item.attempt,revision:item.revision}}
  },{source:{kind:'workflow',id:item.runId}})
  if(!result.ok)throw Error('本地消息写入失败')
  return result.id
}
