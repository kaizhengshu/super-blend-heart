import {claimLocal} from '../../../.opencode/lib/bh-local-owner.js'
import { resolve } from 'node:path'
import { createWorkflow } from '../../../agentic-workflow/workflow/index.mjs'
import { WorkflowError, ensure } from '../../../agentic-workflow/workflow/data.mjs'
import { createWakeQueue } from './wakes.mjs'
import { createBhAdapter } from './adapter.mjs'

const max=3*1024*1024
async function readObject(req){
  ensure(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''),'请使用 JSON 提交请求',415)
  const parts=[]
  let size=0
  for await(const chunk of req){
    size+=chunk.length
    ensure(size<=max,'请求过大，请分批添加资料',413)
    parts.push(chunk)
  }
  try{return JSON.parse(Buffer.concat(parts).toString('utf8'))}
  catch{throw new WorkflowError('无法读取请求内容',400)}
}

export function mountWorkflows(root,{log=()=>{},adapter=createBhAdapter(root)}={}){
  const output=resolve(process.env.BH_WORKFLOW_OUTPUT||resolve(root,'../bh-output/workflows'))
  const queue=createWakeQueue(log)
  const app=createWorkflow({adapter,claimLocal,output,canPublish:process.env.BH_WORKFLOW_PUBLISH==='1',onSaved:queue.observe})
  queue.start(app).catch(e=>log('error','workflow',String(e)))
  async function handle(req,res,path){
    const reply=(status,data)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
      res.end(JSON.stringify(data))
    }
    try{
      const host=String(req.headers.host||'')
      ensure(/^(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]+)?$/i.test(host),'请从本机控制台访问',403)
      const origin=req.headers.origin
      ensure(!origin||origin==='http://'+host,'仅接受本机控制台的同源请求',403)
      ensure(['GET','POST'].includes(req.method),'不支持的操作',405)
      const data=await app.request(req.method,path,req.method==='POST'?await readObject(req):{},new URL(req.url,'http://localhost').searchParams)
      reply(200,data)
    }catch(e){
      if(e instanceof WorkflowError)return reply(e.status,{error:e.code,message:e.message})
      log('error','workflow',String(e?.stack||e))
      reply(500,{error:'workflow_internal',message:'工作流操作未完成，请核对现场及控制台日志'})
    }
  }
  return {handle,wake:queue.wake,markActive:app.markActive}
}
