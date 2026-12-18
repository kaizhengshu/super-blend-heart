import {execFileSync} from 'node:child_process'

function git(row,...args){
  return execFileSync('git',['-C',row.path,...args],{encoding:'utf8',windowsHide:true,timeout:4500,
    stdio:['ignore','pipe','ignore'],env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}}).trimEnd()
}
export function workspaceEvidence(systems){
  return systems.map(row=>{
    try{
      const [header,...changes]=git(row,'-c','core.quotePath=false','status','--porcelain=v1','-b','--untracked-files=normal').split(/\r?\n/)
      const branch=header.replace(/^## /,'').split('...')[0]
      let commit
      try{commit=git(row,'rev-parse','--verify','HEAD')}catch{}
      return {systemId:row.id,branch,commit,dirty:changes.length>0,changes:changes.slice(0,100)}
    }catch{return {systemId:row.id,unavailable:true}}
  })
}

// The same session may only continue on its recorded checkout. Commits
// can advance on a named branch. A detached HEAD has no such identity.
export function changedBranch(before,after){
  if(!before?.length)return ''
  for(const previous of before){
    if(previous.unavailable)continue
    const current=after?.find(row=>row.systemId===previous.systemId)
    const detached=/^HEAD\b/.test(previous.branch)
    if(!current?.branch||current.unavailable||previous.branch!==current.branch||(detached&&current.commit!==previous.commit))
      return previous.systemId+' 分支与原执行现场不一致（'+previous.branch+' → '+(current?.branch||'未知')+'），请先核对工作区和已有修改'
  }
  return ''
}
