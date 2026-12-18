import {expectedFile} from '../../../agentic-workflow/workflow/evidence-contract.mjs'
import {usesNativeOutput,nativeResult} from './model-contract.mjs'

// Only consider a named, unambiguous text file after a normal silent stop.
// A file timestamp alone cannot establish ownership or completion.
export async function silentDelivery(record,data,client,collect,now=Date.now()){
  if(data.node.kind!=='pack'||!usesNativeOutput(data)||!expectedFile(data.node)||!client.get)return null
  const sid=record.sessionId
  let children
  try {children=await client.get('/session/'+encodeURIComponent(sid)+'/children')} catch {return null}
  if(!Array.isArray(children)||children.length)return null
  const {entries,omitted,observed}=collect()
  const matches=entries.filter(f=>f.name.split('/').at(-1)===expectedFile(data.node))
  if(matches.length!==1||!matches[0].content?.trim()||omitted.length)return null
  const signature=JSON.stringify([entries.map(f=>[f.name,f.digest]).sort(),observed||{}])
  const prior=record.fileProbe
  if(prior?.signature!==signature)return {status:'running',fileProbe:{signature,at:now}}
  if(now-prior.at<5000)return {status:'running',fileProbe:prior}
  const report=nativeResult(matches[0].content,data)
  report.topicDocuments=entries
  if(observed&&Object.keys(observed).length)report.observedTopicFiles=observed
  report.summary='会话正常结束，已核对文件 '+matches[0].name
  return {status:'success',workflowReport:report,outputText:report.summary}
}
