import {mkdirSync,readdirSync,renameSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join,dirname} from 'node:path'

// Local BH only. Do not steal a live process's claim merely because a call is
// slow. Publish a nonempty directory by rename, so a stale observer can only
// remove the exact token it inspected, never another process's replacement.
export function claimLocal(dir) {
  const token=process.pid+'-'+randomUUID()
  const staging=dir+'.'+token
  const release=(path,key)=>{
    try{unlinkSync(join(path,key))}catch(e){if(e.code!=='ENOENT')throw e}
    try{rmdirSync(path)}catch(e){if(!['ENOENT','ENOTEMPTY','EEXIST'].includes(e.code))throw e}
  }
  mkdirSync(dirname(dir),{recursive:true})
  mkdirSync(staging)
  let published=false
  try{
    writeFileSync(join(staging,token),'',{flag:'wx'})
    for(let attempt=0;attempt<2;attempt++){
      try{
        renameSync(staging,dir)
        published=true
        const unlock=()=>release(dir,token)
        unlock.assertCurrent=()=>{
          const entries=readdirSync(dir)
          if(entries.length!==1||entries[0]!==token)throw Error('本机执行权已转移，停止本轮操作')
        }
        return unlock
      }catch(e){
        if(!['EEXIST','ENOTEMPTY','EPERM','EACCES'].includes(e.code))throw e
      }
      let entries
      try{entries=readdirSync(dir)}catch(e){if(e.code==='ENOENT')continue;throw e}
      if(!entries.length){
        try{rmdirSync(dir)}catch(e){if(!['ENOENT','ENOTEMPTY','EEXIST'].includes(e.code))throw e}
        continue
      }
      if(entries.length!==1||!/^\d+-[a-f0-9-]{36}$/.test(entries[0]))return null
      try{process.kill(Number(entries[0].split('-')[0]),0);return null}
      catch(e){if(e.code!=='ESRCH')return null}
      release(dir,entries[0])
    }
    return null
  }finally{if(!published)release(staging,token)}
}
