import {messageRole,isAssistantRole} from '../../bh-batch-runner/opencode-message-lib.mjs'

export const messageKey=m=>m?.info?.id||m?.id

// A session may host several phases and side conversations. Only responses
// bound to the current request (or its one formatting repair) can sign it off.
export function attemptMessages(messages,record){
  const allowed=new Set([record.initialMessageId,record.formatRequest].filter(Boolean))
  const result=[]
  let owner
  for(const m of messages){
    const role=messageRole(m)
    if(role==='user'){
      owner=messageKey(m)
      if(allowed.has(owner))result.push(m)
    }else if(isAssistantRole(role)&&allowed.has(m?.info?.parentID||m?.parentID||owner))result.push(m)
  }
  return result
}

// Only recognise direct invocations. Never publish a command, working
// directory, stdout or guessed test count from arbitrary shell text.
function invocation(value){
  const cmd=String(value??'').trim()
  if(!cmd||/[;&|\x60$><\r\n]/.test(cmd))return
  if(/^node(?:\.exe)?\s+--test(?:\s|$)/i.test(cmd))return 'Node.js 测试'
  if(/^(?:npm|pnpm|yarn)(?:\.cmd)?\s+(?:run\s+)?test(?:\s|$)/i.test(cmd))return '前端测试'
  if(/^(?:python3?\s+-m\s+)?pytest(?:\s|$)/i.test(cmd))return 'Python 测试'
  if(/^go\s+test(?:\s|$)/i.test(cmd))return 'Go 测试'
  if(/^(?:\.?[\\/])?mvnw?(?:\.cmd)?\s+(?:\S+\s+)*(?:test|verify)(?:\s|$)/i.test(cmd))return 'Maven 测试'
  if(/^(?:\.[\\/])?gradlew?(?:\.bat)?\s+(?:\S+\s+)*test(?:\s|$)/i.test(cmd))return 'Gradle 测试'
  if(/^dotnet\s+test(?:\s|$)/i.test(cmd))return '.NET 测试'
  if(/^node(?:\.exe)?\s+(?:[\w./\\-]+[\\/])?(?:check|verify)\.[cm]?js(?:\s|$)/i.test(cmd))return '校验脚本'
}

function counts(state){
  if(state.metadata?.truncated||typeof state.output!=='string')return
  const text=state.output.replace(/\x1b\[[0-9;]*m/g,'')
  const parts=[...text.matchAll(/^(?:#|ℹ)\s+(tests|pass|fail|skipped|cancelled|todo)\s+(\d+)\s*$/gm)]
  const map=new Map(parts.map(([,key,value])=>[key,Number(value)]))
  if(map.size!==parts.length||!['tests','pass','fail'].every(key=>map.has(key)))return
  const total=map.get('tests'),passed=map.get('pass'),failed=map.get('fail')
  if(!Number.isSafeInteger(total)||total!==passed+failed+(map.get('skipped')||0)+(map.get('cancelled')||0)+(map.get('todo')||0))return
  return {total,passed,failed,other:total-passed-failed}
}

export function executionEvidence(turns,record,continuation){
  const sources=new Set([record.initialMessageId,continuation].filter(Boolean))
  const checks=[],latest=new Map()
  let parent
  for(const message of turns){
    if(messageRole(message)==='user'){parent=messageKey(message);continue}
    if(!sources.has(message.info?.parentID||parent)||!isAssistantRole(messageRole(message)))continue
    for(const part of message.parts||[]){
      const s=part?.state
      if(part?.type!=='tool'||part.tool!=='bash'||!['completed','error'].includes(s?.status))continue
      const kind=invocation(s.input?.command)
      if(!kind)continue
      const exit=Number.isSafeInteger(s.metadata?.exit)?s.metadata.exit:null
      const numbers=counts(s)
      const failed=s.status==='error'||(exit!==null&&exit!==0)||!!numbers?.failed
      checks.push({kind,exit,...numbers,error:failed})
      latest.set(JSON.stringify([s.input.workdir,s.input.command.trim()]),failed)
    }
  }
  if(!checks.length)return null
  const unresolved=[...latest.values()].some(Boolean)
  const lines=['# 执行器验证记录','','跑次　'+record.id,'',
    '来自本次派工的工具记录。每行是一次独立调用，范围可能重叠，不能相加。不包含其他阶段、补充聊天或模型自述。','',
    '| 顺序 | 检查 | 退出码 | 总数 | 通过 | 失败 | 其他 |','| --- | --- | --- | --- | --- | --- | --- |',
    ...checks.map((row,i)=>'| '+[i+1,row.kind+(row.error?'（异常）':''),row.exit??'未知',row.total??'—',row.passed??'—',row.failed??'—',row.other??'—'].join(' | ')+' |'),
    '','仅列可识别的直接测试调用。未记录完整计数时显示“—”。其他包括跳过、取消或尚未实现的用例。退出码不能单独作为业务验收结论。']
  if(unresolved)lines.push('','仍有失败调用未见同一命令成功复跑，请核对会话和实际测试范围。')
  return {checks,unresolved,document:{name:'执行器验证记录.md',content:lines.join('\n')}}
}
