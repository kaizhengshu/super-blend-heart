import { assert, nodeOf, nonempty, stepOf, validateTemplate } from './template.mjs'
import { complete, event, hash, restart, setState } from './snapshot.mjs'
import { requestReview, acceptResult } from './review.mjs'
import { reusable } from './evidence.mjs'
import {validRunSkillPath} from '../../../.opencode/lib/bh-node-skill-pin-lib.js'

const fields=['name','prompt','expected','acceptance','window','autonomous','skillPaths']
const detaches=['prompt','expected','acceptance']
const invalidates=['prompt','expected','acceptance','autonomous','skillPaths']

function diff(node,patch){
  assert(patch&&typeof patch==='object'&&!Array.isArray(patch),'请指定要修改的节点内容')
  const changes={}
  for(const [key,value] of Object.entries(patch)){
    assert(fields.includes(key),'不允许修改字段：'+key)
    if(key==='skillPaths'){
      assert(['prompt','pack'].includes(node.kind)&&Array.isArray(value)&&value.length<=32&&
        value.every(validRunSkillPath)&&new Set(value).size===value.length,'仅模型或 Pack 节点可设置最多 32 项本机技能')
      if(JSON.stringify(value)===JSON.stringify(node.skillPaths||[]))continue
      changes[key]={before:node.skillPaths||[],after:value.slice()}
      continue
    }
    if(value===node[key])continue
    if(key==='autonomous')assert(typeof value==='boolean'&&['prompt','pack'].includes(node.kind),'仅模型节点可设置自主执行')
    else assert(key==='window'?typeof value==='string':nonempty(value),'请填写有效内容：'+key)
    changes[key]={before:node[key]??null,after:value}
  }
  return changes
}

export function affected(run,id,patch){
  const target=nodeOf(run,id)
  if(patch!==undefined&&!Object.keys(diff(target,patch)).some(k=>invalidates.includes(k)))return []
  return [id,...run.template.steps.slice(stepOf(run,id)+1).flatMap(g=>g.nodes.map(n=>n.id))]
}

function applyPatch(run,node,changes,ctx,skillPins) {
  const {id,source,digest,version}=run.template
  run.origin??={id,source,version,digest}
  run.template.source='personal'
  for(const [key,{after}] of Object.entries(changes))node[key]=after
  if(changes.skillPaths){
    assert(Array.isArray(skillPins)&&skillPins.length===node.skillPaths.length&&
      skillPins.every((p,i)=>p.id===node.skillPaths[i]&&/^[a-f0-9]{64}$/.test(p.digest)),'请重新预览节点技能')
    if(skillPins.length)node.skillPins=structuredClone(skillPins)
    else delete node.skillPins
  }
  if(Object.keys(changes).some(k=>detaches.includes(k))){
    delete node.ref
    delete node.version
  }
  validateTemplate(run.template)
  delete run.template.digest
  run.template.digest=hash(run.template)
  event(run,ctx,'change',run.nodes[node.id],'已调整本次个人副本',{changes,...changes.skillPaths&&{skillPins}})
}

export function markUnverified(state,ctx,note) {
  state.unverifiedAt=ctx.now
  delete state.reuse
  delete state.pendingReuse
  delete state.keepApproval
  delete state.keepDesign
  setState(state,'unverified',note||'输入已变化，请核实旧结果或补跑')
}

export function verify(run,state,ctx,note,by='human') {
  const node=nodeOf(run,state.id)
  if(state.lateInputChange)assert(by==='human'&&nonempty(note),'请说明沿用旧版输入的依据')
  assert(reusable(node,state,ctx),'缺少可沿用的有效报告，请重跑')
  delete state.pendingReuse
  state.reuse={by,note:note||'已核对原结果',at:ctx.now,revision:run.revision,attempt:state.attempt}
  if(state.nextRound){
    state.reuse.round=state.nextRound
    delete state.nextRound
  }
  delete state.unverifiedAt
  event(run,ctx,'verification',state,by==='human'?'人工确认沿用':'AI 已核实输入不变，沿用原结果',{reuse:state.reuse})
  if(state.lateInputChange){
    delete state.lateInputChange
    return acceptResult(run,state,ctx)
  }
  if(node.manual&&(!state.keepApproval||node.artifactOutputs?.length))return requestReview(run,state,ctx,'approval')
  complete(run,ctx,state)
}

function resetResult(run,node,ctx,{selected,note,review=true}){
  const state=run.nodes[node.id]
  if(state.status==='skipped')return
  if(!state.attempt&&state.status==='pending') {
    if(note)state.note=note
    return
  }
  const prior=state.approval||state.keepApproval
  const keep=!review&&prior?.outcome==='approve'?prior:null
  const design=state.keepDesign||state.history.find(h=>h.phase==='design'&&state.phaseSources?.includes(h.attempt))?.approval
  const keepDesign=!review&&design?.outcome==='approve'?design:null
  if(keep&&node.kind==='human'){
    state.reuse={by:'human',note:'本次选择沿用原确认',at:ctx.now,revision:run.revision}
    return
  }
  if(!selected&&['done','unverified'].includes(state.status)&&state.receipt?.outcome==='pass') {
    markUnverified(state,ctx)
  }else{
    restart(state,ctx,{note})
  }
  if(keep)state.keepApproval=keep
  if(keepDesign)state.keepDesign=keepDesign
}

export function change(run,cmd,ctx){
  const {nodeId:id,type,note,patch,selected,review}=cmd
  const node=nodeOf(run,id)
  assert(review===undefined||typeof review==='boolean','重审选择无效')
  const ids=affected(run,id,type==='change'?patch:undefined)
  assert(selected===undefined||(Array.isArray(selected)&&selected.every(k=>ids.includes(k))),'选中范围已变化，请重新核对')
  if(type==='change'){
    const changes=diff(node,patch)
    assert(Object.keys(changes).length,'节点内容没有变化')
    applyPatch(run,node,changes,ctx,cmd.skillPins)
    if(changes.window && run.nodes[id].status==='waiting')setState(run.nodes[id],'pending')
  }
  if(!ids.length)return
  const changesSkills=type==='change'&&Object.hasOwn(patch??{},'skillPaths')
  const redo=new Set(selected??ids)
  redo.add(id)
  for(const key of ids){
    const state=run.nodes[key]
    assert(state.status!=='running','受影响节点正在执行，请先核对现场')
    assert(!['limit','selection'].includes(state.review),'请先处理循环验收决定')
    resetResult(run,nodeOf(run,key),ctx,{selected:redo.has(key),note,review:changesSkills?true:review})
  }
  event(run,ctx,'rewind',run.nodes[id],note||'已确认受影响结果',{affected:ids,selected:[...redo],review:changesSkills||review!==false})
}
