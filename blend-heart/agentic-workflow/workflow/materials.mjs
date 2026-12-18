import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomic,ensure,sha,WorkflowError } from './data.mjs'
import {allNodes,materials} from './definition.mjs'

export function createMaterials(root){
  const file=hash=>{
    ensure(/^[0-9a-f]{64}$/.test(hash),'资料标识无效')
    return join(root,hash+'.txt')
  }
  function read(hash,size){
    const path=file(hash)
    let content
    try{content=readFileSync(path,'utf8')}catch{throw new WorkflowError('资料已无法读取，请重新导入',409)}
    ensure(sha(content)===hash && (size==null||Buffer.byteLength(content)===size),'资料内容发生变化，请重新核对',409)
    return content
  }
  function put({name,role,content}){
    ensure(typeof content==='string'&&content.trim()&&!content.includes('\0'),'请选择可读的文本文件')
    const size=Buffer.byteLength(content)
    ensure(size<=256*1024,'单份资料不能超过 256 KiB')
    const digest=sha(content)
    const [ref]=materials([{name,role,digest,size}])
    ensure(!/(^|\/)\.|\.(?:pem|pfx|key|p12)$/i.test(ref.name),'不能导入隐藏文件或私钥文件')
    atomic(file(digest),content)
    return ref
  }
  function verify(template,inputs={}){
    const refs=[...(inputs.materials||[]),...allNodes(template).flatMap(n=>n.materials||[])]
    ensure(refs.reduce((a,r)=>a+r.size,0)<=2*1024*1024,'引用资料合计不能超过 2 MiB')
    for(const ref of refs) read(ref.digest,ref.size)
  }
  return {put,read,verify}
}
