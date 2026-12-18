<script setup>
import {computed,inject,onActivated,onDeactivated,onUnmounted,ref,watch} from 'vue'
import {workflowApi} from '../client.js'
import {phases} from '../present.js'
import {receivedHandoff} from './receivedHandoff.js'
import DocumentCanvas from '../../components/documents/DocumentCanvas.vue'
import {handoffApprovalChecks,handoffProofScope} from './handoffApprovalChecks.js'
const props=defineProps({runId:{type:String,required:true},node:{type:Object,required:true},state:{type:Object,required:true}})
const checks=inject(handoffApprovalChecks,null)
const emit=defineEmits(['resume-reading'])
const view=computed(()=>receivedHandoff(props.node,props.state))
const selection=ref(''),content=ref(null),failure=ref(''),loading=ref(false)
const selected=computed(()=>view.value.files.find(file=>file.id===selection.value))
let controller=null,resume=false
function close(){
 controller?.abort()
 selection.value='';content.value=null;failure.value='';loading.value=false
}
async function read(file,force=false){
 if(force&&loading.value)return
 if(!force&&selection.value===file.id&&!failure.value){close();return}
 controller?.abort()
 selection.value=file.id;content.value=null;failure.value='';loading.value=true
 const req=new AbortController()
 controller=req
 const proof=checks?.begin(handoffProofScope(props.runId,props.node.id,props.state,view.value),file.id)
 let outcome
 try{
  const data=await workflowApi.receivedArtifact(props.runId,props.node.id,file.digest,view.value.bindingKey,req.signal)
  if(req.signal.aborted)return
  if(typeof data?.content!=='string')throw Error()
  outcome='verified'
  content.value=data.content
  return true
 }catch(error){
  if(req.signal.aborted)return
  if(error?.status===404||error?.status===409)outcome='unavailable'
  failure.value='暂时无法读取绑定版本。不会改读其他同名文件。'
  return false
 }finally{
  proof?.(outcome)
  if(!req.signal.aborted)loading.value=false
 }
}
watch(()=>[props.runId,props.node.id,view.value.attempt,view.value.phase,view.value.bindingKey,selected.value?.id],
 ([run,node,attempt,phase,binding,id],[priorRun,priorNode,priorAttempt,priorPhase,priorBinding])=>{
 if(run!==priorRun||node!==priorNode||attempt!==priorAttempt||phase!==priorPhase||binding!==priorBinding||(!id&&selection.value))close()
})
// Cache the selection only. A new visit must verify access and the actual
// bytes again, even if the run still shows the same binding.
onDeactivated(()=>{
 resume=!!selected.value
 controller?.abort()
 content.value=null;failure.value='';loading.value=false
})
onActivated(async()=>{
 const file=resume?selected.value:null
 resume=false
 if(!file)return
 emit('resume-reading',null)
 const valid=await read(file,true)
 if(valid!==undefined&&selected.value?.id===file.id)emit('resume-reading',valid)
})
onUnmounted(()=>controller?.abort())
</script>

<template>
 <section class="received" aria-labelledby="received-handoff-title" data-received-handoff>
  <header class="r-head">
   <div><h4 id="received-handoff-title">自动接收的交接</h4>
    <small>{{view.attempt?'本节点第 '+view.attempt+' 次执行':'本节点尚未开始'}}<template v-if="view.phase"> · {{phases[view.phase]||view.phase}}</template></small>
   </div>
   <span class="wf-pill" :data-tone="view.files.length?'green':'muted'">{{view.files.length?'已绑定 · '+view.files.length+' 份':view.recorded?'0 份':'未绑定'}}</span>
  </header>
  <p v-if="!view.files.length" class="hint">此尝试没有可核实的自动交接文件；不会从上游产物中猜测。</p>
  <template v-else>
   <p class="hint">{{view.bindingKey?'以下是本次绑定的版本，不随上游后续更新变化。':'本次记录缺少文件读取凭证，仅显示已绑定的文档名。'}}</p>
   <ul class="r-list">
    <li v-for="file in view.files" :key="file.id">
     <button type="button" class="file-btn" :disabled="!view.bindingKey" :aria-expanded="selection===file.id" :aria-label="'只读查看 '+file.name" @click="read(file)">
      <span><strong>{{file.name}}</strong><small>{{file.source}}<template v-if="file.sourcePhase"> · {{phases[file.sourcePhase]||file.sourcePhase}}</template> · 第 {{file.sourceAttempt}} 次 · <code :title="file.digest">{{file.digest.slice(0,12)}}</code></small></span>
      <span class="peek">{{!view.bindingKey?'无法核实':selection===file.id?'收起':'查看'}}</span>
     </button>
     <div v-if="selection===file.id" class="preview">
      <button type="button" class="wf-btn small link reread" :aria-disabled="loading" @click="read(file,true)">重新读取绑定版本</button>
      <p v-if="loading" role="status">正在读取绑定版本…</p>
      <p v-else-if="failure" role="alert">{{failure}}</p>
      <DocumentCanvas v-else-if="content!==null" :key="file.id" :name="file.name" :content="content" :binary="file.binary"/>
     </div>
    </li>
   </ul>
  </template>
 </section>
</template>
<style scoped>
.received{min-width:0;border:1px solid var(--bh-line);background:var(--bh-surface);padding:12px;border-radius:10px}
.r-head,.file-btn{display:flex;align-items:center;justify-content:space-between;gap:9px;text-align:left}
.r-head{flex-wrap:wrap}.r-head h4{margin:0}.r-head small,.file-btn small{display:block;color:var(--wf-muted)}
.hint{color:var(--wf-muted);margin:8px 0;line-height:1.6}
.r-list{list-style:none;padding:0;margin:0}.r-list li{border-top:1px solid var(--bh-line)}
.file-btn{width:100%;border:0;padding:9px 3px;min-height:48px;background:transparent;color:inherit;cursor:pointer}
.file-btn span:first-child{min-width:0;overflow-wrap:anywhere}.file-btn:hover{background:var(--wf-sky)}.peek{white-space:nowrap;color:var(--wf-accent)}
.reread[aria-disabled=true]{opacity:.55;cursor:default}
.preview{padding:6px 3px 10px;min-width:0}.preview .doc-canvas{max-width:100%}
</style>
