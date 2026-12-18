// Small, synchronous commits keep the precondition check and replace in one turn of the console.
import {createHash, randomUUID} from 'node:crypto'
import {closeSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {dirname} from 'node:path'

export class WorkflowError extends Error {
  constructor(message, status=422, code='invalid_request'){
    super(message)
    this.status=status
    this.code=code
  }
}
export function ensure(ok, message, status, code) {
  if (!ok) throw new WorkflowError(message,status,code)
}
export function id(value,label='标识'){
  ensure(typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(value) && !Object.hasOwn(Object.prototype,value),label+'无效')
  return value
}
export function text(value,limit=8000,label='内容'){
  ensure(value==null||typeof value==='string',label+'格式有误')
  const str=(value||'').trim()
  ensure(str.length<=limit,label+'超出长度限制 '+limit)
  return str
}
export function required(value,limit,label){
  const s=text(value,limit,label)
  ensure(s,'请填写'+label)
  return s
}
export function stringList(value,limit=32){
  if(value==null)return []
  ensure(Array.isArray(value)&&value.length<=limit,'列表项过多或格式有误')
  return [...new Set(value.map(x=>required(x,512,'列表项')))]
}
export function sha(value){return createHash('sha256').update(value).digest('hex')}
export function digest(value){
  return sha(JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
    ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v))
}
export function readJson(file,fallback){
  try{return JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))}
  catch(error){
    if(error.code==='ENOENT'&&arguments.length===2)return fallback
    throw new WorkflowError('记录缺失或无法解析，请核对本地文件',409,'unreadable')
  }
}
export function atomic(file,content){
  mkdirSync(dirname(file),{recursive:true})
  const tmp=file+'.'+randomUUID()+'.tmp'
  const fd=openSync(tmp,'wx',0o600)
  try{
    try{writeFileSync(fd,content);fsyncSync(fd)}finally{closeSync(fd)}
    renameSync(tmp,file)
  }catch(error){
    try{unlinkSync(tmp)}catch{}
    throw error
  }
}
export const saveJson=(file,obj)=>atomic(file,JSON.stringify(obj,null,2)+'\n')
