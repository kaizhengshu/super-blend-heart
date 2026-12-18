<script setup>
import SessionIdentity from './SessionIdentity.vue'
import {computed,inject,ref,nextTick,onBeforeUnmount,watch} from 'vue'
import {Monitor,Promotion,Refresh,Bottom} from '@element-plus/icons-vue'
import {workflowApi,messageOf} from '../client.js'
import {dateOf,hasCurrentAttempt} from '../present.js'
import {useResource} from '../shared/useResource.js'
import LoadNotice from '../shared/LoadNotice.vue'
import FlowDialog from '../shared/FlowDialog.vue'
import MarkdownBody from '../../components/MarkdownBody.vue'
import {mergeMessages,contact,reconcileDelivery} from './conversations.js'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},state:{type:Object,required:true},historical:Boolean})
const emit=defineEmits(['refresh'])
const attempt=props.historical?props.state.attempt:null
const {sessionId}=props.state.execution
const nodeId=props.node.id,runId=props.run.id
const query=attempt?{attempt}:{}
const view=inject('workflowConversations')(runId,nodeId,sessionId,attempt)
const viewport=ref(),dialog=ref(null),older=ref(false),earlierError=ref('')
const controller=new AbortController()
const feedback={
 opened:['终端已打开','good'],accepted:['已受理，送达待核对','info'],
 delivered:['已送达','good'],unknown:['结果待核对，请勿重复操作','warn'],failure:['操作失败','bad']
}
const labels={busy:'正在回复',streaming:'正在回复',running:'执行中',idle:'空闲',unavailable:'暂不可用',closed:'已关闭',offline:'未连接',readonly:'只读',error:'连接异常'}
const roles={user:'你',assistant:'助手',system:'系统',tool:'工具',agent:'助手'}
const {value:data,error,loading,refresh}=useResource(async signal=>{
 const cursor=view.messages.at(-1)?.id
 return workflowApi.session(runId,nodeId,signal,{...query,...(cursor?{after:cursor}:{})})
},{interval:attempt?0:1500,enabled:()=>!older.value})
const uncertain=computed(()=>view.feedback?.status==='unknown')
function atEnd(){
 const box=viewport.value
 return !box||box.scrollHeight-box.scrollTop-box.clientHeight<58
}
function bottom(){
 const box=viewport.value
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
 const changed=value.messages.length&&(last?.id!==value.messages.at(-1).id||last?.text!==value.messages.at(-1).text)
 if(value.reset||initial)view.top=value.messages.length<100
 view.messages=mergeMessages(value.reset?[]:view.messages,value.messages)
 reconcileDelivery(view)
 await nextTick()
 if(!initialized&&view.scroll!=null&&viewport.value)viewport.value.scrollTop=view.scroll
 else if(end||initial)bottom()
 else if(changed)view.unread=true
 initialized=true
})
async function before(){
 if(older.value||!view.messages.length)return
 older.value=true
 earlierError.value=''
 const box=viewport.value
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
 view.scroll=atEnd()?null:viewport.value?.scrollTop
 controller.abort()
})
</script>
<template>
 <section class="conversation">
   <header class="wf-row">
    <span v-if="historical" class="wf-pill">第 {{state.attempt}} 次 · 历史只读</span>
    <small v-else-if="data" :title="sessionId">{{labels[data.status]||'会话已绑定'}}</small>
    <small v-if="data?.openReason&&!historical&&!data.canOpen" class="wf-right">{{data.openReason}}</small>
    <button v-if="data?.canOpen&&!historical" type="button" class="wf-btn small wf-right" :disabled="view.pending||uncertain||!!error" @click="confirm('open')"><Monitor/>在 Git Bash 打开</button>
    <button type="button" class="wf-btn icon small" :disabled="loading" title="刷新会话" aria-label="刷新会话" @click="refresh"><Refresh/></button>
   </header>
   <SessionIdentity class="conversation-identity" :run-id="runId" :node-id="nodeId" :attempt="attempt??undefined" :execution="state.execution" :live-identity="data?.sessionIdentity" :missing="error?.status===404" compact/>
   <LoadNotice v-if="error" :error="error" :compact="!!view.messages.length" @retry="refresh"/>
   <div ref="viewport" class="messages" @scroll="read">
    <div v-if="view.messages.length&&!view.top" class="earlier">
     <button type="button" class="wf-btn small link" :disabled="older" @click="before">{{older?'正在读取…':'加载更早的消息'}}</button>
     <p v-if="earlierError" class="wf-note bad">{{earlierError}}</p>
    </div>
    <article v-for="m in view.messages" :key="m.id" :class="{mine:m.role==='user',activity:m.activity}">
      <small v-if="m.activity" class="wf-row"><span class="activity-dot"></span>{{m.text}}</small>
      <template v-else>
      <div class="wf-row"><strong>{{roles[m.role]||'会话'}}</strong><small v-if="m.at">{{dateOf(m.at)}}</small></div>
      <MarkdownBody v-if="m.role==='assistant'" :text="m.text" :pending="m.streaming"/>
      <p v-else class="wf-prose">{{m.text}}</p>
      </template>
    </article>
    <div v-if="!view.messages.length&&!error" class="wf-blank">{{!data?'正在读取会话…':(data.historyReason||'暂时没有消息')}}</div>
   </div>
   <div v-if="view.unread" class="earlier"><button type="button" class="wf-btn small link" @click="bottom"><Bottom/>有新消息</button></div>
   <footer class="wf-stack">
    <div v-if="view.feedback" class="wf-note" :class="feedback[view.feedback.status][1]" role="status">
     <strong>{{feedback[view.feedback.status][0]}}</strong> {{view.feedback.message}}
     <button v-if="uncertain" type="button" class="wf-btn small" @click="view.feedback=null">我已核对</button>
    </div>
    <template v-if="data?.canSend&&!historical">
     <textarea v-model="view.draft" maxlength="16000" class="wf-input" aria-label="发送到节点会话" rows="3" placeholder="补充上下文或追问进展…" :disabled="view.pending" @keydown.ctrl.enter.prevent="!$event.isComposing&&confirm('send')"/>
     <div class="wf-row between">
      <small>聊天不会批准或推进待办</small>
      <button type="button" class="wf-btn primary" :disabled="view.pending||!view.draft.trim()||uncertain||!!error" @click="confirm('send')"><Promotion/>{{view.pending?'处理中…':'发送消息'}}</button>
     </div>
    </template>
    <small v-else-if="data">{{data.sendReason||'此会话当前仅可查看。'}}</small>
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
.conversation-identity{margin:5px 14px;flex-shrink:0}
.conversation{min-height:0;display:flex;flex-direction:column;height:100%}
header,footer{padding:11px 14px}
header{border-bottom:1px solid var(--bh-line)}
footer.wf-stack{gap:9px;border-top:1px solid var(--bh-line)}
.messages{flex:1;overflow:auto;overscroll-behavior:contain;padding:16px;scrollbar-width:thin}
article{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;font-size:13px}
article+article{margin-top:20px}
article.activity{margin-top:11px}
article.activity+article.activity{margin-top:5px}
.activity-dot{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.55}
article.mine .wf-row{justify-content:flex-end}
article.mine p{justify-self:end;max-width:94%;padding:9px 12px;background:var(--bh-primary-soft);border-radius:10px 2px 10px 10px}
.earlier{text-align:center}
.draft{background:var(--bh-surface-raised);padding:12px;border-radius:var(--bh-radius-sm)}
</style>
