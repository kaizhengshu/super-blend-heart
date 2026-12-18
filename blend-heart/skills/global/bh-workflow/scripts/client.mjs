import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'

export function expect(ok,message) {
  if(!ok)throw new Error(message)
}

export function parse(args){
  const {positionals,values}=parseArgs({args,allowPositionals:true,options:{
    file:{type:'string'},out:{type:'string'},url:{type:'string'},confirm:{type:'string'},
    run:{type:'string'},node:{type:'string'},digest:{type:'string'},help:{type:'boolean'}
  }})
  expect(values.help||positionals.length===1,'请指定一项操作，运行 --help 查看用法')
  return {...values,action:positionals[0]}
}

export function readInput({file}){
  expect(file,'需要 --file 指向 UTF-8 JSON 文件')
  const result=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
  expect(result&&typeof result==='object'&&!Array.isArray(result),'请求文件应为 JSON 对象')
  return result
}

// Local integrity check for accidental edits. Only the server can authorize a mutation.
const checksum=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function checkedFile(client,input,kind){
  const {signature,...plan}=input
  expect(plan.origin===client.origin&&plan.kind===kind,'请先在本机控制台完成相应预览或试跑校验')
  expect(signature===checksum(plan),'核对文件发生变化，请重新预览或校验')
  return plan
}

export function outputFile({out}) {
  expect(out,'请通过 --out 指定新的本地核对文件')
  expect(!existsSync(out),'--out 已存在，请为本次核对选择新文件名')
  return value=>writeFileSync(out,JSON.stringify({...value,signature:checksum(value)},null,2)+'\n',{flag:'wx',mode:0o600})
}

export function confirm(options,expected) {
  expect(expected&&options.confirm===expected,'请先核对本次内容，确认后使用 --confirm 指定对应值')
}

export function runPath(id) {
  expect(typeof id==='string'&&/^wf-[a-zA-Z0-9_-]+$/.test(id),'请指定有效的流程实例 ID')
  return '/runs/'+id
}

export function digest(value) {
  expect(typeof value==='string'&&/^[0-9a-f]{64}$/.test(value),'需要完整的内容摘要 digest')
  return value
}

export function consoleClient(options){
  const base=new URL(options.url||process.env.BH_CONSOLE_URL||'http://127.0.0.1:8787')
  expect(['http:','https:'].includes(base.protocol)&&['127.0.0.1','localhost','[::1]'].includes(base.hostname)
    &&!base.username&&!base.password&&base.pathname==='/'&&!base.search&&!base.hash,
    '仅可连接本机 BH 控制台，请检查 --url 或 BH_CONSOLE_URL')
  const request=async(path,body,timeout=30000)=>{
    let response
    try{
      response=await fetch(base.origin+'/api/v1/workflows'+path,{
        method:body===undefined?'GET':'POST',signal:AbortSignal.timeout(timeout),redirect:'error',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
      })
    }catch{
      throw new Error('本机控制台未响应，请检查服务与端口。写操作结果不明时先查询，发起重试须复用原计划。')
    }
    const result=await response.json()
    if(!response.ok){
      const message=result.error==='workflow_disabled'?'工作流模块未启用':result.message||result.error
      throw Object.assign(new Error(message||'工作流请求失败'),{status:response.status,code:result.error})
    }
    return result
  }
  return {request,origin:base.origin}
}
