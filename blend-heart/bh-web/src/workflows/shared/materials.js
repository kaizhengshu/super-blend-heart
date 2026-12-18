export const roles={requirement:"主需求",instruction:"执行要求",reference:"参考资料"}
const cap=256*1024
const total=2*1024*1024
const extensions=/\.(md|txt|json|csv|tsv|yaml|yml|xml|rst|log|sql|html|js|ts|vue|java|py|go|css|ini|toml)$/i
export const sumSize=xs=>xs.reduce((sum,x)=>sum+(x.size||0),0)

export function checkSize(files){
  if(sumSize(files)>total)throw new Error('本次资料合计不能超过 2 MB，请减少文件。')
}

// A folder may contain local configuration. Filter locally and show the exact
// selection before sending any text to the control plane.
export function collectFiles(files,existing,allowRequirement){
 const accepted=[]
 const skipped=[]
 const names=new Set(existing.map(file=>file.name))
 let needRequirement=allowRequirement&&!existing.some(f=>f.role==='requirement')
 for(const file of files){
  const name=file.webkitRelativePath||file.name
  let reason=''
  if(name.split('/').some(x=>!x||x.startsWith('.')||x==='node_modules'||x==='vendor')||!extensions.test(name))reason='仅支持可读文本，已忽略隐藏目录或不支持的文件'
  else if(!file.size||file.size>cap)reason='文件为空或超过 256 KB'
  else if(names.has(name))reason='名称重复'
  if(reason){skipped.push({name,reason});continue}
  names.add(name)
  const role=needRequirement?'requirement':'reference'
  needRequirement=false
  accepted.push({name,role,size:file.size,file})
 }
 return {accepted,skipped}
}

export async function readFile(file){
 let text
 try{text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer())}
 catch{throw new Error(file.name+" 无法按 UTF-8 读取，或选择后已被修改。请重新选择。")}
 if(!text.trim()||text.includes("\u0000"))throw new Error(file.name+" 没有可读的文本，请换一个文件。")
 return text
}
