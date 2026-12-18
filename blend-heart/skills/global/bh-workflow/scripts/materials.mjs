import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { expect } from './client.mjs'

const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
const hash=content=>createHash('sha256').update(content).digest('hex')

// Read the complete selection before uploading, including subdirectory names.
// The host sees only material names, roles and text. The local review file
// remembers where to recheck the originals before a launch.
export function collect(files,file,output){
  expect(Array.isArray(files),'files 应为资料列表')
  const sources=[],items=[],names=new Set()
  let total=0
  function add(path,name,role){
    expect(name.length<=240&&!/(^|\/)\.|\.(?:pem|pfx|key|p12)$/i.test(name),'不能导入隐藏文件、私钥或过长资料名称')
    const stat=lstatSync(path)
    expect(!stat.isSymbolicLink(),'请指定实际文件或目录，不能导入链接')
    if(stat.isDirectory()){
      const entries=readdirSync(path).sort()
      for(const entry of entries)add(join(path,entry),name+'/'+entry,role)
      return
    }
    expect(stat.isFile(),'只能导入普通文件')
    expect(!names.has(name),'资料名重复，请调整输入目录')
    names.add(name)
    expect(names.size<=64,'最多导入 64 份资料')
    expect(stat.size<=256*1024,'单份资料不能超过 256 KiB')
    total+=stat.size
    expect(total<=2*1024*1024,'资料合计不能超过 2 MiB')
    const bytes=readFileSync(path)
    expect(stat.size===bytes.length,'读取过程中资料发生变化，请重试')
    let content
    try{content=utf8.decode(bytes)}catch{throw new Error('资料需要使用 UTF-8 文本：'+name)}
    expect(content.trim()&&!content.includes('\0'),'不能导入空文件或二进制文件')
    items.push({content,material:{name,role,size:bytes.length,digest:hash(bytes)}})
  }
  for(const source of files){
    expect(typeof source?.path==='string'&&source.path.trim()&&!/^(\\\\|\/\/)/.test(source.path),'请提供本机资料路径')
    expect(['instruction','requirement','reference'].includes(source.role),'请选择资料用途')
    const path=resolve(dirname(file),source.path)
    const prior=items.length
    add(path,basename(path),source.role)
    expect(items.length>prior,'资料目录中没有文件')
    if(output){
      const child=relative(path,resolve(output))
      expect(child.startsWith('..'+sep)||/^[a-z]:/i.test(child),'请将核对文件保存在所选资料目录外')
      sources.push({path:relative(dirname(resolve(output)),path),role:source.role})
    }
  }
  const materials=items.map(item=>item.material)
  return {items,sources,materials}
}

export function recheck(files,file,expected){
  const current=collect(files,file).materials
  expect(isDeepStrictEqual(current,expected),'原始资料或目录发生变化，请重新预览')
}

export async function upload(client,items){
  for(const {content,material} of items){
    const result=await client.request('/materials',{name:material.name,role:material.role,content})
    expect(isDeepStrictEqual(result.material,material),'控制台资料摘要不符，请重新导入')
  }
}
