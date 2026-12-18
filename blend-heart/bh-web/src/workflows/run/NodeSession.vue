<script setup>
import SessionIdentity from './SessionIdentity.vue'
import {useAutoReloadGuard} from '../../composables/useAutoReloadGuard.js'
import {computed,inject,ref,nextTick,onBeforeUnmount,watch} from 'vue'
import {Monitor,Promotion,Refresh,Bottom} from '@element-plus/icons-vue'
import {workflowApi,messageOf} from '../client.js'
import {hasCurrentAttempt} from '../present.js'
import {useResource} from '../shared/useResource.js'
import LoadNotice from '../shared/LoadNotice.vue'
import FlowDialog from '../shared/FlowDialog.vue'
import ConversationTranscript from '../../components/ConversationTranscript.vue'
import {mergeMessages,contact,reconcileDelivery} from './conversations.js'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},state:{type:Object,required:true},historical:Boolean})
const emit=defineEmits(['refresh'])
const attempt=props.historical?props.state.attempt:null
const {sessionId}=props.state.execution
const nodeId=props.node.id,runId=props.run.id
const query=attempt?{attempt}:{}
const view=inject('workflowConversations')(runId,nodeId,sessionId,attempt)
const transcript=ref(),dialog=ref(null),older=ref(false),earlierError=ref('')
const controller=new AbortController()
const feedback={
 opened:['终端已打开','good'],accepted:['已受理，送达待核对','info'],
 delivered:['已送达','good'],unknown:['结果待核对，请勿重复操作','warn'],failure:['操作失败','bad']
}
const labels={busy:'正在回复',streaming:'正在回复',running:'执行中',idle:'空闲',unavailable:'暂不可用',closed:'已关闭',offline:'未连接',readonly:'只读',error:'连接异常'}
const {value:data,error,loading,refresh}=useResource(async signal=>{
 const cursor=view.messages.at(-1)?.id
 return workflowApi.session(runId,nodeId,signal,{...query,...(cursor?{after:cursor}:{})})
},{interval:attempt?0:1500,enabled:()=>!older.value})
const uncertain=computed(()=>view.feedback?.status==='unknown')
// An automatic upgrade must not discard an unsent draft or the only receipt
// the operator can use to distinguish an accepted request from a duplicate send.
useAutoReloadGuard(()=>!props.historical && (
 Boolean(view.draft.trim()) || Boolean(dialog.value) || view.pending ||
 view.feedback?.status==='accepted' || uncertain.value
))
const viewport=()=>transcript.value?.getViewport()
function atEnd(){
 const box=viewport()
 return !box||box.scrollHeight-box.scrollTop-box.clientHeight<58
}
function bottom(){
 const box=viewport()
 if(box)box.scrollTop=box.scrollHeight
 view.unread=false
}
function read(){
 if(atEnd())view.unread=false
}
let initialized=false
watch(data,async value=>{
 if(!value?.messages)return
 const initial=!view.messages.length
 const end=atEnd()
 const last=view.messages.at(-1)
 const changed=value.messages.length&&(last?.id!==value.messages.at(-1).id||last?.text!==value.messages.at(-1).text||last?.activity!==value.messages.at(-1).activity)
 if(value.reset||initial)view.top=value.messages.length<100
 view.messages=mergeMessages(value.reset?[]:view.messages,value.messages)
 reconcileDelivery(view)
 await nextTick()
 if(!initialized&&view.scroll!=null&&viewport())viewport().scrollTop=view.scroll
 else if(end||initial)bottom()
 else if(changed)view.unread=true
 initialized=true
})
async function before(){
 if(older.value||!view.messages.length)return
 older.value=true
 earlierError.value=''
 const box=viewport()
 try{
   const result=await workflowApi.session(runId,nodeId,controller.signal,{...query,before:view.messages[0].id})
   if(controller.signal.aborted)return
   const old=box.scrollHeight
   const merged=mergeMessages(view.messages,result.messages,true)
   view.top=result.messages.length<100||merged.length===view.messages.length
   view.messages=merged
   await nextTick()
   box.scrollTop+=box.scrollHeight-old
 }catch(e){if(!controller.signal.aborted)earlierError.value=messageOf(e)}
 finally{older.value=false}
}
function confirm(type){
 if(view.pending||uncertain.value||dialog.value||props.historical)return
 if(error.value||type==='send'&&(!data.value?.canSend||!view.draft.trim()))return
 if(type==='open'&&!data.value?.canOpen)return
 dialog.value={type,node:props.node,run:props.run,text:view.draft.trim()}
}
async function submit(){
 const target=dialog.value
 dialog.value=null
 if(!target)return
 await contact(view,target)
 if(controller.signal.aborted)return
 refresh()
 emit('refresh')
}
onBeforeUnmount(()=>{
 view.scroll=atEnd()?null:viewport()?.scrollTop
 controller.abort()
})
</script>
<template>
 <section class="conversation">
   <header class="wf-row session-bar">
    <SessionIdentity :run-id="runId" :node-id="nodeId" :attempt="attempt??undefined" :execution="state.execution" :live-identity="data?.sessionIdentity" :missing="error?.status===404">
     <button v-if="data?.canOpen&&!historical" type="button" class="wf-btn small link" :disabled="view.pending||uncertain||!!error" @click="confirm('open')"><Monitor/>在 Git Bash 打开</button>
     <button type="button" class="wf-btn small link" :disabled="loading" @click="refresh"><Refresh/>刷新会话</button>
    </SessionIdentity>
    <small v-if="historical" class="wf-right">历史 · 第 {{state.attempt}} 次</small>
    <small v-else-if="data?.status&&data.status!=='idle'" class="wf-right">{{labels[data.status]||''}}</small>
   </header>
   <LoadNotice v-if="error" :error="error" :compact="!!view.messages.length" @retry="refresh"/>
   <ConversationTranscript ref="transcript" :messages="view.messages" :open-activities="view.openActivities"
    :status="data?.status" :readonly="historical" :loading="!data&&!error"
    :empty-text="error?'':data?.historyReason||'暂时没有消息'" @scroll="read">
    <template #before>
     <div v-if="view.messages.length&&!view.top" class="earlier">
      <button type="button" class="wf-btn small link" :disabled="older" @click="before">{{older?'正在读取…':'加载更早的消息'}}</button>
      <p v-if="earlierError" class="wf-note bad">{{earlierError}}</p>
     </div>
    </template>
   </ConversationTranscript>
   <div v-if="view.unread" class="earlier"><button type="button" class="wf-btn small link" @click="bottom"><Bottom/>有新消息</button></div>
   <footer v-if="view.feedback||(data?.canSend&&!historical)||data?.sendReason" class="wf-stack">
    <div v-if="view.feedback" class="wf-note" :class="feedback[view.feedback.status][1]" role="status">
     <strong>{{feedback[view.feedback.status][0]}}</strong> {{view.feedback.message}}
     <button v-if="uncertain" type="button" class="wf-btn small" @click="view.feedback=null">我已核对</button>
    </div>
    <template v-if="data?.canSend&&!historical">
     <textarea v-model="view.draft" maxlength="16000" class="wf-input" aria-label="发送到节点会话" rows="3" placeholder="补充上下文或追问进展…" :readonly="view.pending" @keydown.ctrl.enter.prevent="!$event.isComposing&&confirm('send')"/>
     <div class="wf-row between">
      <small>聊天不会批准或推进待办</small>
      <button type="button" class="wf-btn primary" :disabled="view.pending||!view.draft.trim()||uncertain||!!error" @click="confirm('send')"><Promotion/>{{view.pending?'处理中…':'发送消息'}}</button>
     </div>
    </template>
    <small v-else-if="data?.sendReason">{{data.sendReason}}</small>
   </footer>
   <FlowDialog v-if="dialog" :title="dialog.type==='send'?'发送到节点会话':'在 Git Bash 打开会话'" @close="dialog=null">
     <div class="wf-stack">
      <h3>{{node.name}}<span v-if="hasCurrentAttempt(state)"> · 第 {{state.attempt}} 次执行</span></h3>
      <code>{{sessionId}}</code>
      <p v-if="dialog.type==='send'" class="wf-prose draft">{{dialog.text}}</p>
      <small>{{dialog.type==='send'?'消息会进入当前会话，可能影响执行。审批、答复和重跑仍需单独处理。':'将打开此节点绑定的本机终端会话。'}}</small>
     </div>
     <template #footer>
      <button type="button" class="wf-btn" @click="dialog=null">取消</button>
      <button type="button" class="wf-btn primary" @click="submit">{{dialog.type==='send'?'确认发送':'确认打开'}}</button>
     </template>
   </FlowDialog>
 </section>
</template>
<style scoped>
.conversation{min-width:0;width:100%;min-height:0;display:flex;flex-direction:column;height:100%}
header,footer{padding:11px 14px}
header.session-bar{padding:8px 12px 1px;gap:4px;flex-wrap:wrap;flex-shrink:0}
.session-bar :deep(.session-identity){flex:1 1 210px}
footer.wf-stack{gap:9px;border-top:1px solid var(--bh-line)}
.earlier{text-align:center}
.draft{background:var(--bh-surface-raised);padding:12px;border-radius:var(--bh-radius-sm)}
</style>
