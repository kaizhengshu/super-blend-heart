import { api } from "../api.js";

// Keep provider-specific details and identifiers out of the view components.
export async function request(path, body, { signal, method, timeout = 30000 } = {}) {
  const abort = new AbortController()
  const cancel=()=>abort.abort()
  if(signal?.aborted) cancel()
  signal?.addEventListener("abort",cancel,{once:true})
  const timer=setTimeout(cancel,timeout)
  try {
    return await api("/workflows"+path,{
      method:method || (body === undefined ? "GET" : "POST"),
      signal:abort.signal,
      ...(body === undefined ? {} : {body:JSON.stringify(body)}),
    })
  } catch(error){
    if (!signal?.aborted && abort.signal.aborted) {
      const err = new Error(body === undefined ? "读取超时，请重试" : "请求超时，结果待核对。请先刷新状态。")
      err.unknown=true
      throw err
    }
    throw error
  } finally {
    signal?.removeEventListener("abort",cancel)
    clearTimeout(timer)
  }
}

export function requestKey() {
  if(globalThis.crypto?.randomUUID)return crypto.randomUUID()
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  bytes[6]=(bytes[6]&15)|64
  bytes[8]=(bytes[8]&63)|128
  return Array.from(bytes,(v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('')
}

const part = encodeURIComponent
const runPath=(id)=>"/runs/"+part(id)
const sessionPath=(runId,nodeId)=>runPath(runId)+"/sessions/"+part(nodeId)
const read=(path,signal)=>request(path,undefined,{signal})
const conditional=(view,known)=>"?"+new URLSearchParams({view,...(known&&{known})})
export const workflowApi={
  catalog:signal=>read("/catalog",signal),
  runs:signal=>read("/runs",signal),
  outputRuns:(signal,known)=>read("/runs"+conditional("outputs",known),signal),
  runList:(signal,known)=>read("/runs"+conditional("list",known),signal),
  run:(id,signal)=>read(runPath(id),signal),
  runView:(id,signal,known)=>read(runPath(id)+conditional("detail",known),signal),
  material:(digest,signal)=>read("/materials/"+part(digest),signal),
  upload:(body,signal)=>request("/materials",body,{signal}),
  suggestTopics:(body,signal)=>request("/topics/suggest",body,{signal}),
  preview:(body,signal)=>request("/preview",body,{signal}),
  launch:body=>request("/runs",body,{timeout:90000}),
  tick:id=>request(runPath(id)+"/tick",{}, {timeout:90000}),
  impact:(run,payload,signal)=>request(runPath(run.id)+"/impact",{...payload,revision:run.revision},{signal}),
  command:(run,payload)=>request(runPath(run.id)+"/commands",{...payload,revision:run.revision},{timeout:90000}),
  reschedule:(run,payload)=>request(runPath(run.id)+"/reschedule",{...payload,revision:run.revision}),
  reveal:(id,digest,selection)=>request(runPath(id)+"/open-folder",{digest,selection}),
  report:(id,signal)=>read(runPath(id)+"/report",signal),
  artifact:(id,digest,signal)=>read(runPath(id)+"/artifacts/"+part(digest),signal),
  receivedArtifact:(id,nodeId,digest,binding,signal)=>read(runPath(id)+"/nodes/"+part(nodeId)+"/handoff/"+part(digest)+"?"+new URLSearchParams({binding}),signal),
  artifactDraft:(id,digest,selection,signal)=>read(runPath(id)+"/artifact-drafts/"+part(digest)+"?"+new URLSearchParams({selection}),signal),
  saveArtifactDraft:(id,digest,selection,revision,content)=>request(runPath(id)+"/artifact-drafts/"+part(digest),{selection,revision,content}),
  saveTemplate:body=>request("/templates",body),
  session:(id,node,signal,options={})=>read(sessionPath(id,node)+'?'+new URLSearchParams(options),signal),
  send:(run,node,text,key)=>request(sessionPath(run.id,node)+"/send",{revision:run.revision,text,requestKey:key}),
  open:(run,node)=>request(sessionPath(run.id,node)+"/open",{revision:run.revision}),
}

export function messageOf(error){
  if(error?.status===409)return error.body?.message || "状态已变化，请刷新并重新核对"
  if(error?.name==="TypeError" && /fetch|network/i.test(error.message))return "暂时无法连接 BH，请检查控制台后重试"
  return error?.message || "操作未完成，请重试"
}
