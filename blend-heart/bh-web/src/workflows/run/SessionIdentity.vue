<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {CopyDocument,Refresh} from '@element-plus/icons-vue'
import {workflowApi,messageOf} from '../client.js'
import {dateOf} from '../present.js'
import {sessionLocator,sessionIdentityQuery} from './sessionIdentity.js'

const props=defineProps({runId:{type:String,required:true},nodeId:{type:String,required:true},
 execution:Object,attempt:Number,liveIdentity:Object,missing:Boolean,compact:Boolean})
const live=ref(null),verifying=ref(false),feedback=ref(''),failure=ref(''),notFound=ref(false)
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
 const value=locator.value?.[key]
 if(!value||unavailable.value)return
 const label=key==='id'?'Session ID':'会话名称'
 let message
 try{
   await navigator.clipboard.writeText(value)
   message='已复制'+label
 }catch{
   message='自动复制失败，请手动选择下方原文复制。'
 }
 if(locator.value?.id===id)feedback.value=message
}
</script>
<template>
 <section v-if="locator" class="session-identity wf-stack" :class="{compact}" aria-label="OpenCode 会话定位">
  <div class="wf-row details">
   <b>OpenCode 会话定位</b>
   <button v-if="!locator.live||notFound||missing" type="button" class="wf-btn small link" :disabled="verifying"
    @click="verify"><Refresh/>{{verifying?'正在核实…':'核实会话名称'}}</button>
  </div>
  <p v-if="unavailable" class="wf-note warn">OpenCode 暂无这次会话。请先重新核实，不会用其他跑次替代。</p>
  <template v-else>
   <div v-if="locator.title" class="identity-row">
    <span><small>{{locator.live?'OpenCode 当前名称':'最近核实的名称'}}<template v-if="!locator.live&&locator.verifiedAt"> · {{dateOf(locator.verifiedAt)}}</template></small><code>{{locator.title}}</code></span>
    <button type="button" class="wf-btn small link" @click="copy('title')"><CopyDocument/>复制名称</button>
   </div>
   <small v-else>尚无已核实的 OpenCode 名称，可用已绑定的 Session ID 定位。</small>
   <div class="identity-row">
    <span><small>Session ID</small><code>{{locator.id}}</code></span>
    <button type="button" class="wf-btn small link" @click="copy('id')"><CopyDocument/>复制 Session ID</button>
   </div>
  </template>
  <small v-if="failure" role="alert">{{failure}}</small>
  <small v-if="feedback" role="status">{{feedback}}</small>
 </section>
</template>
<style scoped>
.session-identity{min-width:0;border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);padding:7px 9px;gap:4px;font-size:12px}
.details{justify-content:space-between}
.identity-row{display:flex;align-items:center;justify-content:space-between;gap:6px}
.identity-row span{min-width:0}
.identity-row code{display:block;overflow-wrap:anywhere;white-space:pre-wrap}
.identity-row small{color:var(--wf-muted)}
.compact .wf-btn{min-height:24px;padding:3px 5px}
.session-identity .wf-note{padding:5px 7px}
@media(max-width:450px){.identity-row{flex-wrap:wrap}.identity-row .wf-btn{min-height:34px}}
</style>
