<script setup>
import {computed,onBeforeUnmount,ref,useId,watch} from 'vue'
import {ChatLineRound,Check,CopyDocument,MoreFilled,Refresh} from '@element-plus/icons-vue'
import {workflowApi,messageOf} from '../client.js'
import {sessionLocator,sessionIdentityQuery} from './sessionIdentity.js'

const props=defineProps({runId:{type:String,required:true},nodeId:{type:String,required:true},
 execution:Object,attempt:Number,liveIdentity:Object,missing:Boolean})
const extraId=useId()
const copiedName=ref(false)
let confirmationTimer
function resetConfirmation(){clearTimeout(confirmationTimer);copiedName.value=false}
const live=ref(null),verifying=ref(false),feedback=ref(''),failure=ref(''),notFound=ref(false),advanced=ref(false)
const locator=computed(()=>sessionLocator(props.execution,live.value||props.liveIdentity))
const unavailable=computed(()=>notFound.value||(props.missing&&!live.value))
const displayName=computed(()=>verifying.value?'正在读取名称…':unavailable.value?'会话暂不可用':locator.value?.title||'OpenCode 会话')
let pending
function cancel(){
 pending?.abort()
 pending=null
 verifying.value=false
}
watch(()=>[props.runId,props.nodeId,props.execution?.sessionId,props.attempt],()=>{
 cancel()
 resetConfirmation()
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
onBeforeUnmount(()=>{cancel();resetConfirmation()})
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
 resetConfirmation()
 try{
   await navigator.clipboard.writeText(value)
   message='已复制'+label
   if(key==='title'&&locator.value?.id===id){
     copiedName.value=true
     confirmationTimer=setTimeout(()=>{copiedName.value=false},1700)
   }
 }catch{
   message='复制失败，请手动复制。'
   if(locator.value?.id===id)advanced.value=true
 }
 if(locator.value?.id===id)feedback.value=message
}
</script>
<template>
 <div v-if="locator" class="session-identity" aria-label="OpenCode 会话操作">
  <div class="session-name-row">
   <ChatLineRound class="session-mark" aria-hidden="true"/>
   <span class="session-name" :class="{muted:!locator.title||unavailable}" :title="displayName">{{displayName}}</span>
   <button type="button" class="session-tool" :class="{copied:copiedName}" aria-label="复制会话名"
    :title="copiedName?'已复制':locator.title?'复制会话名':'读取并复制会话名'" :disabled="verifying" @click="copy('title')">
    <Check v-if="copiedName" aria-hidden="true"/><CopyDocument v-else aria-hidden="true"/>
   </button>
   <button type="button" class="session-tool" aria-label="更多会话操作" title="更多会话操作"
    :aria-controls="advanced?extraId:undefined" :aria-expanded="advanced" @click="advanced=!advanced"><MoreFilled aria-hidden="true"/></button>
   <span v-if="feedback&&!advanced" class="session-sr" role="status">{{feedback}}</span>
  </div>
  <div v-if="advanced" :id="extraId" class="session-extra wf-stack" @keydown.esc.stop="advanced=false">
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
.session-identity{min-width:0;max-width:100%;font-size:13px}
.session-name-row{display:flex;align-items:center;gap:3px;width:fit-content;max-width:100%;min-width:0;
 padding-inline-start:9px;background:var(--bh-surface-raised);border-radius:8px}
.session-mark{width:15px;height:15px;flex:none;color:var(--bh-ink-soft);margin-inline-end:4px}
.session-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--bh-ink)}
.session-name.muted{color:var(--bh-ink-soft)}
.session-tool{flex:none;display:grid;place-items:center;width:34px;height:34px;padding:0;border:0;border-radius:6px;
 color:var(--bh-ink-soft);background:transparent;cursor:pointer}
.session-tool svg{width:15px;height:15px}
.session-tool:hover,.session-tool[aria-expanded=true]{background:var(--bh-primary-soft);color:var(--bh-primary)}
.session-tool.copied{color:var(--bh-success)}
.session-tool:disabled{opacity:.45;cursor:default}
.session-sr{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(pointer:coarse){.session-tool{width:42px;height:38px}}
.session-extra{min-width:0;margin-top:5px;padding:8px 10px;border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);gap:5px}
.session-extra code{overflow-wrap:anywhere;white-space:pre-wrap}
.identity-row,.identity-actions{flex-wrap:wrap;gap:5px}
.identity-row .wf-btn{margin-inline-start:auto}
</style>
