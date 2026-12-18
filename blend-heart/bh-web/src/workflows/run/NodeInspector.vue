<script setup>
import {computed,inject,ref,onMounted,onBeforeUnmount,watch,nextTick} from 'vue'
import {Close,FullScreen,ScaleToOriginal} from '@element-plus/icons-vue'
import {kindOf,hasCurrentAttempt} from '../present.js'
import {actionTitle} from './commands.js'
import {workspaceWait} from './workspaceWait.js'
import NodeIcon from '../shared/NodeIcon.vue'
import FlowStatus from '../shared/FlowStatus.vue'
import NodeTask from './NodeTask.vue'
import NodeSession from './NodeSession.vue'
import NodeIO from './NodeIO.vue'
import NodeHistory from './NodeHistory.vue'
import {useReadingPosition} from '../shared/useReadingPosition.js'
import {receivedHandoff} from './receivedHandoff.js'
import {handoffApprovalChecks,handoffProofScope} from './handoffApprovalChecks.js'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},inspect:String,attempt:String,busy:Boolean,readBusy:Boolean})
const emit=defineEmits(['close','select','inspect','action','output','refresh'])
const holder=ref(),panel=ref(),title=ref()
const state=computed(()=>props.run.nodes[props.node.id])
const history=computed(()=>props.attempt?state.value.history?.find(a=>String(a.attempt)===props.attempt):null)
// A stale link must never turn an old read-only conversation into the current editor.
const historyRequested=computed(()=>props.attempt!=null)
const chat=computed(()=>historyRequested.value?history.value:state.value)
const tabs=computed(()=>({
 task:props.node.kind==='human'?'确认事项':'任务详情',
 ...(chat.value?.execution?.sessionId||historyRequested.value?{session:historyRequested.value?'历史会话':'节点会话'}:{}),
 io:props.node.kind==='human'?'确认依据':'输入与产物',
 history:'记录'
}))
const current=computed(()=>Object.hasOwn(tabs.value,props.inspect)?props.inspect:'task')
// The inactive panel is reusable only while the authority and exact handoff
// version are unchanged. A later snapshot must not retain old evidence.
const received=computed(()=>receivedHandoff(props.node,state.value))
const checks=inject(handoffApprovalChecks,null)
const approvalEvidence=computed(()=>checks?.status(
 handoffProofScope(props.run.id,props.node.id,state.value,received.value),received.value.files
)||'')
const inputViewKey=computed(()=>{
 const handoff=received.value
 return JSON.stringify([props.run.id,props.node.id,state.value.attempt,state.value.phase,
  state.value.binding?.phase,handoff.bindingKey,handoff.recorded,handoff.files.map(f=>f.id),props.run.evidenceIssue||null])
})
const inputReadEpoch=ref(0)
watch(inputViewKey,async()=>{
 const restoreFocus=current.value==='io'&&holder.value?.contains(document.activeElement)
 inputReadEpoch.value++
 await nextTick()
 if(restoreFocus&&current.value==='io'&&document.activeElement===document.body)
  panel.value?.querySelector('[data-inspector-view="io"]')?.focus({preventScroll:true})
},{flush:'sync'})

const visibleState=computed(()=>current.value==='session'?chat.value:state.value)
const waitingOnWorkspace=computed(()=>workspaceWait(state.value))
const refreshOnly=computed(()=>waitingOnWorkspace.value==='unknown')
const actions=computed(()=>refreshOnly.value?[]:props.run.controls?.nodes?.[props.node.id]||[])
const primary=computed(()=>{
 const list=actions.value.filter(k=>!['change','rewind'].includes(k))
 if(!list.length&&state.value.status==='blocked'&&!props.run.paused&&!refreshOnly.value)list.push('tick')
 return list
})
const secondary=computed(()=>actions.value.filter(k=>['change','rewind'].includes(k)))
const full=ref(false),leaving=ref(false)
let exitMotion
const reduce=window.matchMedia('(prefers-reduced-motion: reduce)')
function cancelDismiss(){
 const previous=exitMotion
 exitMotion=null
 leaving.value=false
 previous?.cancel()
}
defineExpose({cancelDismiss})
function closeDrawer(){
 if(exitMotion)return
 if(reduce.matches||!panel.value?.animate){emit('close');return}
 leaving.value=true
 const animation=panel.value.animate([{opacity:1,transform:'translateX(0)'},{opacity:0,transform:'translateX(20px)'}],
   {duration:140,easing:'ease-in',fill:'forwards'})
 exitMotion=animation
 animation.finished.then(()=>{
   if(exitMotion!==animation)return
   exitMotion=null
   emit('close')
 }).catch(()=>{})
}
function dismiss(){if(full.value)full.value=false;else closeDrawer()}
function outside(e){
 if(!full.value&&!small.matches&&!e.composedPath().includes(panel.value)&&!e.target.closest('dialog,.el-overlay,.el-popper,button,[data-node]'))closeDrawer()
}
const small=window.matchMedia('(max-width:1110px)')
function display(){
 if(!panel.value)return
 cancelDismiss()
 if(panel.value.open)panel.value.close()
 if(small.matches)panel.value.showModal()
 else panel.value.show()
}
function keypress(event){
 if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('dialog:modal'))dismiss()
}
onMounted(()=>{
 display()
 document.addEventListener('click',outside,true)
 small.addEventListener('change',display)
 document.addEventListener('keydown',keypress)
})
onBeforeUnmount(()=>{
 document.removeEventListener('click',outside,true)
 cancelDismiss()
 panel.value?.close()
 small.removeEventListener('change',display)
 document.removeEventListener('keydown',keypress)
})
watch(()=>props.node.id,()=>{cancelDismiss();nextTick(()=>title.value?.focus({preventScroll:true}))})
const restoreReading=useReadingPosition(holder,()=>[props.run.id,props.node.id,current.value,current.value==='io'?[inputViewKey.value,inputReadEpoch.value].join(':'):''].join(':'))
async function resumeReading(valid){
 await nextTick()
 if(current.value!=='io'||!holder.value)return
 if(valid)restoreReading()
 else holder.value.scrollTop=0
}

</script>
<template>
 <dialog ref="panel" class="wf-card inspector" :class="{full,leaving}" :aria-label="node.name+' 节点详情'" data-node-inspector @cancel.prevent="dismiss">
  <header>
   <div class="wf-row">
    <NodeIcon :node="node"/>
    <div class="wf-flex">
      <h2 ref="title" tabindex="-1">{{node.name}}</h2>
      <small>{{kindOf(node)}}<span v-if="node.kind!=='human'&&hasCurrentAttempt(visibleState)"> · 第 {{visibleState.attempt}} 次执行</span></small>
    </div>
    <FlowStatus v-if="visibleState" :state="visibleState" :node="node"/>
    <button type="button" class="wf-btn icon link" :title="full?'退出全屏':'全屏查看'" :aria-label="full?'退出全屏':'全屏查看'" @click="full=!full"><ScaleToOriginal v-if="full"/><FullScreen v-else/></button>
    <button type="button" class="wf-btn icon link" title="收起节点详情" aria-label="收起节点详情" @click="closeDrawer"><Close/></button>
   </div>
   <nav class="wf-tabs" aria-label="节点详情视图">
    <button v-for="(name,key) in tabs" :key="key" type="button" :aria-pressed="key===current" :data-inspector-view="key" @click="$emit('inspect',key,key==='session'?attempt:null)">{{name}}</button>
   </nav>
  </header>
  <div v-if="current==='session'&&!chat?.execution?.sessionId" class="wf-blank" role="status">
    <b>这次历史会话已无法定位。</b>
    <button v-if="state.execution?.sessionId" type="button" class="wf-btn" @click="$emit('inspect','session')">查看当前会话</button>
    <button type="button" class="wf-btn link" @click="$emit('inspect','history')">查看执行记录</button>
  </div>
  <NodeSession v-else-if="current==='session'" :key="node.id+':'+chat.execution.sessionId+':'+(attempt||'')" :node="node" :run="run" :state="chat" :historical="!!history" @refresh="$emit('refresh')"/>
  <div v-show="current!=='session'" ref="holder" class="inspect-body">
   <NodeTask v-if="current==='task'" :key="node.id" :run="run" :node="node" :state="state" :busy="busy" :actions="actions" @select="$emit('select',$event)" @action="$emit('action',$event)" @output="$emit('output',$event)"/>
   <KeepAlive :key="inputViewKey" :max="1">
    <NodeIO v-if="current==='io'" :run="run" :node="node" :state="state" @select="$emit('select',$event)" @output="$emit('output',$event)" @resume-reading="resumeReading"/>
   </KeepAlive>
   <NodeHistory v-if="current==='history'" :run="run" :node="node" :state="state" @output="$emit('output',$event)" @session="$emit('inspect','session',$event)"/>
  </div>
  <footer v-if="current!=='session'&&(state.status==='blocked'||primary.length||secondary.length&&current==='task')" class="wf-row">
   <button v-if="state.status==='blocked'" type="button" class="wf-btn" :class="{primary:refreshOnly}" :disabled="readBusy" @click="$emit('refresh')">只刷新状态</button>
   <button v-for="(key,i) in primary" :key="key" type="button" class="wf-btn" :class="{primary:i===0,danger:key==='reject'}" :disabled="busy||key==='approve'&&!!approvalEvidence" @click="$emit('action',key)">{{actionTitle(key,state,run.paused)}}</button>
   <p v-if="approvalEvidence&&actions.includes('approve')" class="approval-evidence-status" role="status">
    {{approvalEvidence==='pending'?'正在核对绑定文件，读取结束前不能确认。':'本次绑定有文件暂不可读取，重新核对后才能确认。'}}
    <button v-if="current!=='io'&&approvalEvidence==='unavailable'" type="button" class="wf-btn small link"
     @click="$emit('inspect','io')">查看绑定文件</button>
   </p>
   <div v-if="secondary.length&&current==='task'" class="wf-row secondary">
    <button v-for="key in secondary" :key="key" type="button" class="wf-btn small link" :disabled="busy" @click="$emit('action',key)">{{actionTitle(key,state,run.paused)}}</button>
   </div>
  </footer>
 </dialog>
</template>
<style scoped>
.inspector.wf-card{position:relative;inset:auto;margin:0;padding:0;min-width:0;width:100%;height:100%;min-height:0;max-width:none;max-height:none;color:var(--bh-ink);overflow:hidden}
.inspector[open]{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto}
header{padding:16px 17px 0}
header h2{font-size:17px}
/* The heading is only a programmatic focus anchor for screen readers.
   Keep the global keyboard outline on every actual interactive control. */
.inspector h2[tabindex="-1"]:focus{outline:none}
header .wf-tabs{margin-top:8px;gap:14px}
header .wf-tabs button{font-size:13px}
.inspect-body{padding:16px 17px;overscroll-behavior:contain;overflow:auto;scrollbar-width:thin}
footer{border-top:1px solid var(--bh-line);padding:10px 16px}
.secondary{gap:0;margin-left:auto}
footer .wf-btn.primary{flex:1}
.approval-evidence-status{flex-basis:100%;margin:0;font-size:12px;color:var(--wf-muted)}
footer{flex-wrap:wrap}footer>.wf-btn{min-height:36px}
.inspector::backdrop{background:rgba(16,26,43,.29)}
@media(max-width:1110px){footer{padding-bottom:max(12px,env(safe-area-inset-bottom))}}
.inspector.wf-card{position:fixed;inset:0 0 0 auto;height:100dvh;width:min(100vw,clamp(400px,34vw,560px));border-radius:0;z-index:1500;box-shadow:-8px 0 28px #15244314}
.inspector.wf-card.full{width:100vw;inset:0}
.full .inspect-body,.full :deep(.conversation){width:min(100%,1140px);margin-inline:auto}
@media(prefers-reduced-motion:no-preference){
 .inspector[open]{animation:drawer-in .18s cubic-bezier(.2,.8,.3,1)}
 .inspector[open]::backdrop{animation:backdrop-in .18s ease-out}
 .inspector.leaving::backdrop{animation:backdrop-out .14s ease-in forwards}
 @keyframes drawer-in{from{transform:translateX(20px);opacity:0}}
 @keyframes backdrop-in{from{background:transparent}}
 @keyframes backdrop-out{to{background:transparent}}
}
</style>
