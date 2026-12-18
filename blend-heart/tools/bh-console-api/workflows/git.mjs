import {execFileSync} from 'node:child_process'
import {realpathSync,statSync} from 'node:fs'
import {isAbsolute} from 'node:path'
import {createHash} from 'node:crypto'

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

// Fingerprint the physical checkout, never git-common-dir; independent linked
// worktrees have different roots. This resolver never writes into a worktree.
export function workspaceLeaseTargets(systems){
  return systems.map(row=>{
    if(!isAbsolute(row.path))throw Error('工作区目录不是绝对路径')
    const path=realpathSync.native(row.path)
    const output=git({path},'rev-parse','--show-toplevel')
    if(!isAbsolute(output)||/[\r\n]/.test(output))throw Error('不能确认 Git 工作树根目录')
    const worktree=realpathSync.native(output)
    const file=statSync(worktree,{bigint:true})
    if(!file.isDirectory()||file.ino<=0n)throw Error('不能确认工作树文件身份')
    const hash=value=>createHash('sha256').update(value).digest('hex')
    return {id:row.id,path,
      pathFingerprint:hash('canonical-worktree-path/v1:'+worktree),
      fileFingerprint:hash('canonical-worktree-file/v1:'+file.dev+':'+file.ino)}

  })
}
