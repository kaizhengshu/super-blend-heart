// Runtime overrides pin the approved SKILL.md, not its optional external programs.
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'

export function validRunSkillPath(id){
  return typeof id==='string'&&id.length<=250&&id.startsWith('skills/')&&
    id.split('/').every(part=>part.length>0&&!part.startsWith('.')&&!/[\\:\x00-\x1f]/.test(part))
}
export function pinRunSkill(root,id){
  if(!validRunSkillPath(id))throw Error('节点技能路径无效')
  let dir=root
  for(const dirName of id.split('/')){
    dir=join(dir,dirName)
    if(!lstatSync(dir).isDirectory())throw Error('节点技能目录不可用')
  }
  const filename=join(dir,'SKILL.md')
  const stat=lstatSync(filename)
  if(!stat.isFile()||stat.size<1||stat.size>512*1024)throw Error('节点技能说明不可用或超过 512 KB')
  const content=readFileSync(filename)
  return {id,digest:createHash('sha256').update(content).digest('hex')}
}
export function assertRunSkillPins(root,pins){
  for(const p of pins){
    let same=false
    try{same=pinRunSkill(root,p.id).digest===p.digest}catch{}
    if(!same)throw Error('技能版本已变化或不可用，请重新核对本次运行的节点技能：'+p.id)
  }
}
