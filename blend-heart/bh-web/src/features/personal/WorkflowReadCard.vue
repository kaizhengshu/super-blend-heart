<script setup>
import {h,markRaw,onErrorCaptured,onUnmounted,ref,shallowRef} from 'vue'
import WorkflowReadFacts from './WorkflowReadFacts.vue'
import {workflowApi} from '../../workflows/client.js'
import {readWorkflowCard,validWorkflowCardId} from './workflowReadCard.js'

const opened=ref(false), runId=ref(''), pending=ref(false), error=ref(''), data=ref(null), fallback=ref(false)
const runtime=shallowRef(null), library=shallowRef(null)
let controller=null
async function load(){
 const id=runId.value.trim()
 if(!validWorkflowCardId(id)){error.value='请输入有效的流程实例 ID（wf- 开头）。';return}
 controller?.abort()
 const req=new AbortController()
 controller=req
 pending.value=true;error.value='';data.value=null
 // Start rendering dependency load alongside the verified read. Do not fail
 // the workflow or its chat if an optional chunk cannot be loaded.
 if(!runtime.value&&!fallback.value)import('./workflowOpenUiRuntime.js').then(value=>{
  if(req.signal.aborted)return
  library.value=markRaw(value.workflowCardLibrary(()=>data.value?h(WorkflowReadFacts,{data:data.value}):null))
  runtime.value=value
 })
  .catch(()=>{if(!req.signal.aborted)fallback.value=true})
 try{
  const card=readWorkflowCard(id,await workflowApi.run(id,req.signal))
  if(req.signal.aborted)return
  if(!card)throw Error()
  data.value=card
 }catch{
  if(!req.signal.aborted)error.value='没有取得该实例的可核实状态。请核对 ID、访问权限或连接后重试。'
 }finally{
  if(!req.signal.aborted)pending.value=false
 }
}
function clear(){
 controller?.abort()
 pending.value=false;error.value='';data.value=null
}
function toggle(){
 opened.value=!opened.value
 if(!opened.value)clear()
}
onErrorCaptured(()=>{fallback.value=true;return false})
onUnmounted(()=>controller?.abort())
</script>

<template>
  <section class="qa-card" aria-label="只读流程卡片试验">
    <button type="button" class="personal-link" :aria-expanded="opened" aria-controls="flow-card-qa-panel" @click="toggle">流程状态卡片 · 试验</button>
    <div v-if="opened" id="flow-card-qa-panel">
      <p class="hint">从融核读取一个实例，不发送聊天、不派工、不审批。</p>
      <form class="fields" @submit.prevent="load">
        <label>流程实例 ID<input v-model="runId" name="run" maxlength="35" spellcheck="false" placeholder="wf-…" @input="clear"></label>
        <button type="submit" class="personal-button" :disabled="pending">读取流程</button>
      </form>
      <p v-if="pending" role="status">正在核实流程状态…</p>
      <p v-if="error" class="read-error" role="alert">{{error}}</p>
      <template v-if="data">
        <div v-if="runtime&&!fallback" data-openui-renderer>
          <component :is="runtime.Renderer" :library="library" :response="runtime.workflowCardSource" :is-streaming="false" />
        </div>
        <WorkflowReadFacts v-else :data="data" />
      </template>
    </div>
  </section>
</template>

<style scoped>
.qa-card{padding:6px 14px 9px;border-bottom:1px solid #dbe7de;font-size:13px;color:#28463a}
.qa-card p{margin:4px 0}.hint{color:#4c6458}.fields{display:flex;gap:6px;align-items:end;flex-wrap:wrap}
.fields label{display:flex;flex-direction:column;flex:1 1 14rem;min-width:0;font-weight:650}.fields input{min-width:0;width:100%;border:1px solid #9eb3a7;min-height:35px;border-radius:6px;padding:4px 7px;color:#1e382e;background:#fff}.fields button{min-height:35px}.read-error{color:#962d21}
.qa-card :deep(.verified){margin:7px 0 2px;padding:8px 10px;border:1px solid #c8ddd3;background:#ecf8f1;border-radius:8px;overflow-wrap:anywhere}
.qa-card :deep(.verified strong){display:block}.qa-card :deep(.verified a){color:#155742;text-decoration:underline;text-underline-offset:3px}.qa-card :deep(.verified p){margin:3px 0}
</style>
