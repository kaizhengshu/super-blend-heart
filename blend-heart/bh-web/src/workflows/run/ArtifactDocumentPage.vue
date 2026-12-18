<script setup>
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import {onBeforeRouteLeave,onBeforeRouteUpdate} from 'vue-router'
import {ArrowLeft,EditPen,FullScreen,Refresh,View} from '@element-plus/icons-vue'
import {workflowApi} from '../client.js'
import {useArtifactBody} from '../shared/useArtifactBody.js'
import {groups} from '../shared/artifacts.js'
import DocumentCanvas from '../../components/documents/DocumentCanvas.vue'
import DocumentConflict from '../../components/documents/DocumentConflict.vue'
import DocumentWorkbench from '../../components/documents/DocumentWorkbench.vue'
import {writeDocumentSnapshot} from '../../components/documents/documentSave.mjs'
import {useAutoReloadGuard} from '../../composables/useAutoReloadGuard.js'
import {useDocumentFullscreen} from '../../components/documents/useDocumentFullscreen.js'
import {documentFormat} from '../shared/documentFormats.js'
import LoadNotice from '../shared/LoadNotice.vue'
import RevealFile from '../shared/RevealFile.vue'
const props=defineProps({item:{type:Object,required:true},back:{type:Object,required:true},startEdit:Boolean})
const {item}=props
const {document:original,loading,error,refresh}=useArtifactBody(()=>props.item)
const {run,file,key}=item
const view=ref('original'),editing=ref(false),draft=shallowRef(null),content=ref('')
const message=ref(''),failure=ref(''),loadingDraft=ref(false),saving=ref(false),editBox=ref()
const conflict=ref(false),latest=shallowRef(null),checking=ref(false),preview=ref(false)
const {focused,toggle}=useDocumentFullscreen()
const fileName=computed(()=>file?.relativePath||file?.name||item.name)
const formatted=computed(()=>['html','markdown'].includes(documentFormat(fileName.value).mode))
const dirty=computed(()=>editing.value&&draft.value!=null&&draft.value.content!==content.value)
useAutoReloadGuard(()=>dirty.value||saving.value||checking.value)
const editable=computed(()=>!!file&&!file.byteDigest)
const current=computed(()=>view.value==='draft'?(editing.value?content.value:draft.value?.content):original.value?.content)
const status=computed(()=>draft.value?.revision>0?'独立编辑稿 · 版本 '+draft.value.revision:'独立编辑稿 · 尚未保存')
function leave(){
 if(saving.value||checking.value)return false
 return !dirty.value||window.confirm('还有未保存的编辑。放弃这些修改？')
}
onBeforeRouteLeave(leave)
onBeforeRouteUpdate((to,from)=> (to.params.id===from.params.id && to.query.file===from.query.file) || leave())
function beforeUnload(event){if(dirty.value||saving.value){event.preventDefault();event.returnValue=''}}
function rereadOriginal(){
 if(!loading.value)void refresh()
}
function resetFeedback(){
 failure.value='';message.value='';conflict.value=false;latest.value=null
}
function showOriginal(){
 if(!leave())return
 editing.value=false;view.value='original';resetFeedback()
}
async function openDraft(edit=true){
 if(!editable.value||saving.value||loadingDraft.value||!leave())return
 loadingDraft.value=true
 try{
  const next=(await workflowApi.artifactDraft(run.id,file.digest,key)).draft
  resetFeedback()
  draft.value=next;content.value=next.content;view.value='draft';editing.value=edit
  if(edit)nextTick(()=>editBox.value?.focus())
 }catch(e){failure.value=e.message||'无法读取编辑稿。'}
 finally{loadingDraft.value=false}
}
async function save(){
 if(!dirty.value||saving.value||conflict.value)return
 saving.value=true;failure.value='';message.value=''
 try{
  const result=await writeDocumentSnapshot({content:content.value,version:draft.value.revision,
    write:(text,version)=>workflowApi.saveArtifactDraft(run.id,file.digest,key,version,text)})
  if(result.status==='saved'){
   draft.value=result.value.draft
   if(content.value===result.content)content.value=draft.value.content
   message.value=dirty.value?'前一版已保存，之后输入的内容还未保存。':'编辑稿已保存，验收原件未改动。'
  }else if(result.status==='conflict'){
   conflict.value=true;latest.value=null
  }else{
   failure.value='保存未确认，当前编辑已保留。请重试。'
  }
 }finally{saving.value=false}
}
async function compareVersion(){
 if(checking.value||saving.value)return
 checking.value=true;latest.value=null;failure.value=''
 try{latest.value=(await workflowApi.artifactDraft(run.id,file.digest,key)).draft}
 catch{failure.value='无法读取最新编辑稿，你的编辑仍保留。'}
 finally{checking.value=false}
}
function useVersion(){
 if(!latest.value||checking.value)return
 draft.value=latest.value;latest.value=null;conflict.value=false
 message.value='已更新保存基准，编辑区的文字没有被覆盖。'
}
function onKey(e){
 if(editing.value&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save()}
}
onMounted(()=>{
 window.addEventListener('beforeunload',beforeUnload);window.addEventListener('keydown',onKey)
 if(props.startEdit)openDraft()
})
onBeforeUnmount(()=>{
 window.removeEventListener('beforeunload',beforeUnload);window.removeEventListener('keydown',onKey)
})
</script>
<template>
 <DocumentWorkbench class="wf" :title="item.name" :dirty="dirty" :focus="focused">
  <template #back><router-link :to="back" class="wf-btn small link"><ArrowLeft/>返回产物</router-link></template>
  <template #actions>
   <button v-if="view!=='original'" type="button" class="wf-btn small" @click="showOriginal"><View/>查看原件</button>
   <button v-if="editable && view==='original'" type="button" class="wf-btn small" :disabled="loadingDraft" @click="openDraft(false)">查看编辑稿</button>
   <button v-if="editable && !editing" type="button" class="wf-btn small primary" :disabled="loadingDraft" @click="openDraft(true)"><EditPen/>编辑</button>
   <button v-if="editing && formatted" type="button" class="wf-btn small" :aria-pressed="preview" @click="preview=!preview">{{preview?'收起预览':'实时预览'}}</button>
   <button v-if="editing" type="button" class="wf-btn small primary" :disabled="!dirty||saving||conflict" @click="save">{{saving?'正在保存…':'保存编辑稿'}}</button>
   <button v-if="file&&view==='original'" type="button" class="wf-btn icon small original-refresh" aria-label="重新读取原件" :aria-disabled="loading" @click="rereadOriginal"><Refresh/></button>
   <RevealFile v-if="original&&file&&!focused" :id="run.id" :digest="file.digest" :selection="key" :verify="refresh"/>
   <button type="button" class="wf-btn small" @click="toggle"><FullScreen/>{{focused?'退出全屏':'全屏'}}</button>
  </template>
  <template #context>
   <div class="wf-row">
    <span class="wf-pill" :data-tone="groups[item.group].tone">{{item.label}}</span>
    <small>{{item.node.name}}<template v-if="item.attempt.attempt"> · 第 {{item.attempt.attempt}} 次执行</template></small>
    <span v-if="view==='draft'" class="wf-pill" data-tone="primary">{{status}}</span>
    <small v-if="editing">不修改验收原件，也不会触发重跑。</small>
   </div>
  </template>
  <DocumentConflict v-if="conflict" :latest="latest" :busy="checking" label="最新已保存的编辑稿"
    @compare="compareVersion" @use-version="useVersion"/>
  <div v-if="failure" role="alert" class="wf-note bad actionable">{{failure}}</div>
  <div v-if="message" role="status" class="wf-note good actionable">{{message}}</div>
  <div class="doc-scroll">
   <section v-if="!file" class="wf-blank"><b>这份产物还未生成</b><span>回到原实例查看对应节点状态。</span><router-link class="wf-btn" :to="back">返回产物列表</router-link></section>
   <div v-else-if="editing" class="edit-grid" :class="{split:preview&&formatted}">
    <label class="edit-wrap">
     <span>编辑正文</span>
     <textarea ref="editBox" class="wf-input edit-text" v-model="content" spellcheck="false" autocomplete="off" aria-label="产物编辑稿正文"/>
    </label>
    <div v-if="preview&&formatted" class="draft-preview" aria-label="编辑稿实时预览">
     <DocumentCanvas :name="fileName" :content="content"/>
    </div>
   </div>
   <LoadNotice v-else-if="loadingDraft||typeof current!=='string'" :loading="loading||loadingDraft" :error="error" @retry="refresh"/>
   <DocumentCanvas v-else :key="view" :name="fileName" :content="current" :binary="!!file.byteDigest"/>
  </div>
 </DocumentWorkbench>
</template>
<style scoped>
.doc-scroll{min-height:0;flex:1;overflow:auto;overscroll-behavior:contain;padding:10px clamp(10px,1.6vw,22px) 14px}
.original-refresh[aria-disabled=true]{opacity:.55;cursor:default}
.actionable{margin:5px 12px 0;flex-shrink:0}
.edit-grid{height:100%;min-height:210px;max-width:1120px;margin:auto}
.edit-grid.split{max-width:none;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}
.edit-wrap{display:flex;flex-direction:column;gap:4px;height:100%;min-height:0;font-size:12px;color:var(--wf-muted)}
.edit-text{flex:1;min-height:0;width:100%;resize:none;white-space:pre-wrap;font:14px/1.65 var(--bh-font-mono);tab-size:2;padding:13px}
.draft-preview{min-height:0;overflow:auto}
@media(max-width:800px){.edit-grid.split{height:auto;min-height:100%;grid-template-columns:1fr;grid-template-rows:minmax(240px,52dvh) auto}}
</style>
