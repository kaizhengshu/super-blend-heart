import {join} from 'node:path'
import {ensure,id,readJson,saveJson,sha} from './data.mjs'
import {allNodes} from './definition.mjs'

const selectionOf=(node,row,ref,index)=>[node.id,row.attempt||0,row.phase||'',ref.digest,index].join(':')
function selectArtifact(run,digest,selection){
  ensure(/^[a-f0-9]{64}$/.test(digest)&&typeof selection==='string'&&selection.length<=512,'产物标识无效')
  for(const node of allNodes(run.template)){
    const state=run.nodes[node.id]
    if(!state)continue
    for(const row of [state,...(state.history||[])]){
      for(const [index,ref] of (row.receipt?.artifacts||[]).entries()){
        if(ref.digest===digest&&selectionOf(node,row,ref,index)===selection)return ref
      }
    }
  }
  ensure(false,'未找到所选跑次中的产物',404)
}

// A user-edited document is a working copy, never a change to a signed
// evidence digest, a workflow receipt, an archived release, or a source repo.
export function createArtifactDrafts(state,delivery,clock){
  function get(run,digest,selection){
    const ref=selectArtifact(run,digest,selection)
    ensure(!ref.byteDigest,'二进制产物不支持文本编辑，请打开原件',422)
    const original=delivery.read(run,digest)
    const location=join(state,'artifact-drafts',id(run.id),sha(selection)+'.json')
    const stored=readJson(location,null)
    if(stored)ensure(stored.sourceDigest===digest&&Number.isSafeInteger(stored.revision)&&
      stored.revision>0&&typeof stored.content==='string','编辑稿无法核对',409)
    return {location,draft:stored||{revision:0,content:original,sourceDigest:digest,updatedAt:null}}
  }
  function read(run,digest,selection){return get(run,digest,selection).draft}
  function save(run,digest,selection,body){
    ensure(body&&Number.isSafeInteger(body.revision)&&body.revision>=0,'缺少有效的编辑版本')
    ensure(typeof body.content==='string'&&Buffer.byteLength(body.content)<=1024*1024&&!body.content.includes('\0'),'编辑稿须为 1 MiB 以内的文本')
    const {location,draft}=get(run,digest,selection)
    if(draft.content===body.content)return draft
    ensure(draft.revision===body.revision,'编辑稿已被其他标签页更新。先复制或保存你的文本，再读取新版。',409,'stale_artifact_draft')
    const updated={sourceDigest:digest,content:body.content,revision:draft.revision+1,updatedAt:clock()}
    saveJson(location,updated)
    return updated
  }
  return {read,save}
}
