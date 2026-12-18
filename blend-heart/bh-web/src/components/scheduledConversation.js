import {formatBeijingTime} from '../utils/beijingTime.js'

const tools={
 read:'查阅文件',list:'查看目录',glob:'查找文件',grep:'检索内容',write:'写入文件',edit:'编辑文件',
 patch:'修改文件',apply_patch:'修改文件',bash:'执行命令',task:'协作任务',question:'等待答复',todowrite:'更新计划',
}
const toolStatus={pending:'待执行',running:'中',completed:'完成',error:'失败'}
function text(value){return typeof value==='string'?value:''}
function time(value){
 if(!value||!['number','string'].includes(typeof value))return undefined
 const d=new Date(value)
 return Number.isFinite(d.getTime())?d.toISOString():undefined
}

// The SSE contract has a comma-separated status line followed by input/output
// evidence. Keep status only in the transcript, never render arguments,
// command output or credentials (which can appear in those later lines).
function statuses(value){
 const lead=text(value).split(/\r?\n/,1)[0]
 return lead.split(',').flatMap(item=>{
   const match=/^([\w.-]{1,80}):(pending|running|completed|error)$/i.exec(item.trim())
   if(!match)return []
   const tool=match[1].toLowerCase(),state=match[2].toLowerCase()
   return [(Object.hasOwn(tools,tool)?tools[tool]:'使用工具')+toolStatus[state]]
 })
}

export function mergeScheduledRows(previous,updates){
 const rows=new Map(previous.map(item=>[item.id,item]))
 let changed=false
 for(const row of Array.isArray(updates)?updates:[]){
   if(typeof row?.id!=='string'||!row.id)continue
   const item={id:row.id,role:row.role==='user'?'user':'agent',text:text(row.text),
     tools:statuses(row.tools),at:time(row.time)}
   const before=rows.get(row.id)
   if(JSON.stringify(before)===JSON.stringify(item))continue
   rows.set(item.id,item)
   changed=true
 }
 return changed?[...rows.values()]:previous
}

export function scheduledMessages(rows){
 return rows.flatMap(row=>[
   ...row.tools.map((summary,i)=>({id:JSON.stringify(['tool',row.id,i]),role:'tool',activity:true,text:summary,at:row.at})),
   ...(row.text.trim()?[{id:JSON.stringify(['message',row.id]),role:row.role,text:row.text,at:row.at}]:[])
 ])
}

// The old .md archive is supervisor dialogue, not a native OpenCode transcript.
// Only split genuine dated headings, without parsing headings in code fences.
// The exact original stays separately available even when parseable.
export function archivedDialogue(value){
 const raw=text(value)
 if(!raw.trim())return {raw,messages:[]}
 const lines=raw.replace(/\r\n/g,'\n').split('\n')
 const header=/^\[(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)\] \[([^\]\r\n]{1,48})\](.*)$/
 const messages=[]
 let current,fence
 const add=()=>{
   if(!current)return
   const [stamp,label,lead]=current.head
   const content=[lead.trim(),...current.lines].join('\n').trim()
   messages.push({id:'archived:'+current.line,role:/待用户|待你/.test(label)?'system':'assistant',
     label,atLabel:stamp.endsWith('Z')?formatBeijingTime(stamp):stamp,text:content||'（空）'})
 }
 for(const [line,body] of lines.entries()){
   const marker=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(body)
   if(marker){
     if(!fence)fence=marker[1]
     else if(fence[0]===marker[1][0]&&fence.length<=marker[1].length&&!marker[2].trim())fence=null
   }
   const match=!fence?header.exec(body):null
   if(match){
     add()
     current={line,head:match.slice(1),lines:[]}
   }else if(current)current.lines.push(body)
   else if(body.trim())return {raw,messages:[]}
 }
 add()
 return {raw,messages}
}
