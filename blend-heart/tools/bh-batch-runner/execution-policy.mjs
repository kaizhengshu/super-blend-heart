import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {RUN_DISCIPLINE_BLOCK} from './opencode-completion-lib.mjs'

export const commonPath='control/batch/common-standards.md'
export const defaultCommon='在授权范围内执行，以实际证据说明结果。不得弹窗提问。缺少环境、权限或关键信息时如实说明未完成项，禁止虚报通过。'
export const nodePolicy='仅执行当前编排节点。遵守节点读写范围，不得代替人工审批。需要人工决定时停止，通过 BH_RESULT 交回问题。补充对话不改变本次绑定。'
export function readRules(root,path,fallback=''){
  try{return readFileSync(join(root,path),'utf8').trim()}
  catch(e){if(e.code==='ENOENT')return fallback;throw e}
}
export function executionPolicy(root,source,nativeOutput=false){
  if(!['batch','node'].includes(source))throw Error('未知执行来源')
  const common=readRules(root,commonPath,defaultCommon)
  const specific=source==='batch'?readRules(root,'control/batch/execution-standards.md'):nodePolicy
  const rules=nativeOutput?specific.replace(/## 三、收口规范[^]*?(?=\n## |$)/,'')
    .replace(/写入本次回复与产出报告，如\s*`batch_completion` 的 `open_question`/g,'写入本次回复与产出报告')
    .replace(/`batch_completion` 的 `open_question` 或/g,''):specific
  const text=[common,RUN_DISCIPLINE_BLOCK,rules].filter(Boolean).join('\n\n')
  return {source,text,version:createHash('sha256').update(text).digest('hex')}
}

// Read model only. Neither the scheduler nor the node gate takes decisions from this projection.
export function executionResult(source,value){
  const node=source==='node'
  return {
    protocol:value.protocol==='native'?'native':node?'BH_RESULT':'batch_completion',
    outcome:node?value.outcome:value.completed?'completed':'incomplete',
    summary:value.summary||'',
    blockedReason:value.blockedReason||value.blocked_reason||'',
    openQuestion:value.openQuestion||value.open_question||'',
    artifacts:node?(value.documents||[]).map(d=>d.name):value.artifacts||[]
  }
}
