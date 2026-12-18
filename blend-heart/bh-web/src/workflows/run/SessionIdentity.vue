<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {CopyDocument,MoreFilled,Refresh} from '@element-plus/icons-vue'
import {workflowApi,messageOf} from '../client.js'
import {sessionLocator,sessionIdentityQuery} from './sessionIdentity.js'

const props=defineProps({runId:{type:String,required:true},nodeId:{type:String,required:true},
 execution:Object,attempt:Number,liveIdentity:Object,missing:Boolean})
const live=ref(null),verifying=ref(false),feedback=ref(''),failure=ref(''),notFound=ref(false),advanced=ref(false)
const locator=computed(()=>sessionLocator(props.execution,live.value||props.liveIdentity))
const unavailable=computed(()=>notFound.value||(props.missing&&!live.value))
let pending
function cancel(){
 pending?.abort()
 pending=null
 verifying.value=false
}
watch(()=>[props.runId,props.nodeId,props.execution?.sessionId,props.attempt],()=>{
 cancel()
 live.value=null
 feedback.value=''
 failure.value=''
 notFound.value=false
 advanced.value=false
},{flush:'sync'})
watch(()=>props.liveIdentity,identity=>{
 if(identity?.id===locator.value?.id){
   live.value=null
   notFound.value=false
   failure.value=''
 }
})
onBeforeUnmount(cancel)
async function verify(){
 if(!locator.value||verifying.value)return
 const {id}=locator.value
 const controller=new AbortController()
 pending=controller
 verifying.value=true
 failure.value=''
 feedback.value=''
 try{
   const {sessionIdentity}=await workflowApi.session(props.runId,props.nodeId,controller.signal,sessionIdentityQuery(props.attempt))
   if(controller.signal.aborted||pending!==controller||locator.value?.id!==id)return
   if(sessionIdentity?.id!==id||!sessionLocator(props.execution,sessionIdentity)?.live)throw Error('会话回执与此执行记录不匹配')
   live.value=sessionIdentity
   notFound.value=false
 }catch(error){
   if(controller.signal.aborted||pending!==controller)return
   notFound.value=error.status===404
   if(notFound.value)live.value=null
   failure.value=messageOf(error)
 }finally{
   if(pending===controller){pending=null;verifying.value=false}
 }
}
async function copy(key){
 const id=locator.value?.id
 if(!id||verifying.value)return
 if(key==='title'&&(!locator.value.title||unavailable.value)){
   await verify()
   if(locator.value?.id!==id)return
   if(!locator.value.title||unavailable.value){advanced.value=true;return}
 }
 const value=locator.value?.[key]
 if(!value||unavailable.value)return
 const label=key==='id'?'Session ID':'会话名称'
 let message
 try{
   await navigator.clipboard.writeText(value)
   message='已复制'+label
 }catch{
   message='复制失败，请手动复制。'
   if(locator.value?.id===id)advanced.value=true
 }
 if(locator.value?.id===id)feedback.value=message
}
</script>
<template>
 <div v-if="locator" class="session-identity" aria-label="OpenCode 会话操作">
  <button type="button" class="wf-btn small link" :disabled="verifying" @click="copy('title')">
   <CopyDocument/>{{verifying?'正在读取…':'复制会话名'}}
  </button>
  <button type="button" class="wf-btn icon small link" aria-label="更多会话操作"
   :aria-expanded="advanced" @click="advanced=!advanced"><MoreFilled/></button>
  <small v-if="feedback&&!advanced" role="status">{{feedback}}</small>
  <div v-if="advanced" class="session-extra wf-stack" @keydown.esc.stop="advanced=false">
   <code v-if="locator.title&&!unavailable">{{locator.title}}</code>
   <small v-else-if="unavailable">找不到这次会话。</small>
   <small v-else>会话名称尚未核实。</small>
   <div v-if="!unavailable" class="wf-row identity-row">
    <code>{{locator.id}}</code>
    <button type="button" class="wf-btn small link" @click="copy('id')">复制 Session ID</button>
   </div>
   <div class="wf-row identity-actions">
    <button type="button" class="wf-btn small link" :disabled="verifying" @click="verify"><Refresh/>核实名称</button>
    <slot/>
   </div>
   <small v-if="failure" role="alert">{{failure}}</small>
   <small v-if="feedback" role="status">{{feedback}}</small>
  </div>
 </div>
</template>
<style scoped>
.session-identity{display:flex;align-items:center;gap:4px;flex-wrap:wrap;min-width:0;font-size:12px}
.session-identity>.wf-btn{min-height:32px;padding-block:3px;white-space:nowrap}
.session-extra{flex:1 0 100%;min-width:0;padding:8px 10px;border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);gap:5px}
.session-extra code{overflow-wrap:anywhere;white-space:pre-wrap}
.identity-row,.identity-actions{flex-wrap:wrap;gap:5px}
.identity-row .wf-btn{margin-inline-start:auto}
</style>
