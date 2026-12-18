<script setup>
import {computed,ref,provide,nextTick,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {ArrowLeft,ArrowRight,Close,Refresh,VideoPause,VideoPlay} from '@element-plus/icons-vue'
import {attention,progress,titleOf,nodeById,sourceOf,stateText} from '../present.js'
import {outputsOf} from '../shared/artifacts.js'
import {useRun} from './useRun.js'
import {advanceBlocker} from './immediate.js'
import ImmediateFeedback from './ImmediateFeedback.vue'
import {createConversations} from './conversations.js'
import LoadNotice from '../shared/LoadNotice.vue'
import FlowStatus from '../shared/FlowStatus.vue'
import RunGraph from './RunGraph.vue'
import NodeRows from './NodeRows.vue'
import RunOutputs from './RunOutputs.vue'
import TaskGroups from '../lists/TaskGroups.vue'
import RunEvents from './RunEvents.vue'
import NodeInspector from './NodeInspector.vue'
import RunMore from './RunMore.vue'
import RunInfo from './RunInfo.vue'
import CommandDialog from './CommandDialog.vue'
import ChangeDialog from './ChangeDialog.vue'
import ScheduleDialog from './ScheduleDialog.vue'

const props=defineProps({id:{type:String,required:true}})
const route=useRoute(),router=useRouter()
provide('workflowConversations',createConversations())
const {run,modal,busy,failure,stale,notice,error,loading,dirty,show,close,act,submit,refresh}=useRun(props.id)
const tabs={graph:'画布',list:'清单',outputs:'产物',log:'记录',tasks:'关联任务'}
const current=computed(()=>Object.hasOwn(tabs,route.query.tab)?route.query.tab:'graph')
const selected=computed(()=>run.value&&nodeById(run.value,route.query.node))
// A missing attempt means current. Empty or repeated parameters are invalid history links.
const attempt=computed(()=>{
 const value=route.query.attempt
 return value===undefined||typeof value==='string'?value:''
})
const actions=computed(()=>run.value.controls?.actions||[])
const blocker=computed(()=>notice.value?.receipt?null:advanceBlocker(run.value))
const pending=computed(()=>attention(run.value))
const outputCount=computed(()=>outputsOf(run.value).filter(x=>!x.historical&&x.file).length)
const nextAttention=computed(()=>pending.value.find(n=>n.id!==selected.value?.id))
const mismatch=computed(()=>run.value.schedules?.find(v=>v.status==='conflict'||v.status==='pending'))
const totals=computed(()=>progress(run.value))
const dialog=computed(()=>{
 if(['report','input','again','copy'].includes(modal.value.type))return RunInfo
 if(modal.value.type==='sync')return ScheduleDialog
 return ['reschedule','change','rewind'].includes(modal.value.type)?ChangeDialog:CommandDialog
})
const root=ref(),feedback=ref()
let focus
function update(query){
 return router.replace({path:route.path,query:{...route.query,...query}})
}
function select(id){
 if(!selected.value)focus=document.activeElement
 update({node:id,inspect:undefined,attempt:undefined})
}
function inspect(name,attempt){
 update({inspect:name==='task'?undefined:name,attempt:attempt??undefined})
}
function changeTab(tab){
 update({tab:tab==='graph'?undefined:tab,file:undefined,node:undefined,inspect:undefined,attempt:undefined})
}
function preview(file){
 update({tab:'outputs',file,node:undefined,inspect:undefined,attempt:undefined})
}
function hide(){
 update({node:undefined,inspect:undefined,attempt:undefined}).then(()=>nextTick(()=>{
  if(focus?.isConnected)focus.focus({preventScroll:true})
  else root.value?.focus({preventScroll:true})
 }))
}
async function nodeAction(type){
 const node=selected.value
 await act(type,node)
 // Narrow layouts use a modal inspector. Only dismiss the one that submitted
 // this request, so a slow response cannot close a different node.
 if(type!=='immediate'||!notice.value||selected.value?.id!==node.id)return
 if(!root.value?.querySelector('[data-node-inspector]:modal'))return
 await update({node:undefined,inspect:undefined,attempt:undefined})
 await nextTick()
 feedback.value?.focus()
}
watch(()=>route.query.node,()=>{if(!notice.value?.receipt&&!notice.value?.error)notice.value=null})
</script>
<template>
 <section ref="root" class="wf wf-page workspace" tabindex="-1">
  <LoadNotice v-if="!run" :error="error" :loading="loading" @retry="refresh"/>
  <template v-else>
   <header class="wf-head">
    <div class="wf-row identity">
      <router-link to="/flows/instances" class="wf-btn icon small" title="运行记录" aria-label="运行记录"><ArrowLeft/></router-link>
      <h1 class="wf-cut" :title="titleOf(run)">{{titleOf(run)}}</h1>
      <FlowStatus :state="run"/>
      <small>{{totals.completed}} / {{totals.total}} 已完成</small>
      <button type="button" class="wf-btn small link" :title="run.template.name+' · v'+run.template.version+' · '+(run.origin?'本次个人副本':sourceOf(run.template))" @click="show('input')">需求与版本</button>
    </div>
    <div class="wf-row tools">
     <button v-if="actions.includes('immediate')" type="button" class="wf-btn primary" :disabled="busy||dirty" :title="'本次提前 '+run.controls.advance.map(id=>nodeById(run,id)?.name).join('、')+'，其余条件仍需满足'" @click="act('immediate')"><VideoPlay/>立即执行 {{run.controls.advance.length}} 个节点</button>
     <button v-else-if="blocker&&!blocker.schedule" type="button" class="advance-reason" :title="blocker.reason" @click="select(blocker.id)">
       <span class="wf-cut">暂不能提前 · {{blocker.reason}}</span><ArrowRight class="wf-icon"/>
     </button>
     <button v-if="actions.includes('pause')" type="button" class="wf-btn" :disabled="busy||dirty" @click="act('pause')"><VideoPause/>暂停派工</button>
     <button v-if="actions.includes('resume')" type="button" class="wf-btn primary" :disabled="busy||dirty" @click="act('resume')"><VideoPlay/>继续派工</button>
     <button v-if="!actions.length" type="button" class="wf-btn primary" @click="show('report')">查看流程报告</button>
     <button type="button" class="wf-btn icon" title="刷新流程" aria-label="刷新流程" :disabled="loading||busy" @click="refresh"><Refresh/></button>
     <RunMore :run="run" :busy="busy||dirty" @action="act" @show="show"/>
    </div>
   </header>
   <LoadNotice v-if="error" compact :error="error" :loading="loading" @retry="refresh"/>
   <ImmediateFeedback v-if="notice?.receipt" ref="feedback" :receipt="notice.receipt" :message="notice.message" @select="select" @close="notice=null"/>
   <div v-else-if="notice" ref="feedback" tabindex="-1" :class="['wf-note wf-row',notice.error?'bad':'good']" :role="notice.error?'alert':'status'">
    <span class="wf-flex">{{notice.message}}</span>
    <button type="button" class="wf-btn icon small link" aria-label="关闭状态提示" @click="notice=null"><Close/></button>
   </div>
   <div v-if="run.evidenceIssue" class="wf-note warn wf-row" role="alert">
    <span class="wf-flex">{{run.evidenceIssue.message}}</span>
    <button type="button" class="wf-btn small" @click="select(run.evidenceIssue.nodeId)">查看受影响节点</button>
    <button type="button" class="wf-btn small" :disabled="busy" @click="act('tick')">重新核对</button>
   </div>
   <div v-if="run.delivery?.status==='pending'" class="wf-note warn wf-row">
    <span class="wf-flex">交付报告待归档 · {{run.delivery.error}}</span>
    <button type="button" class="wf-btn small" :disabled="busy" @click="act('tick')">重试归档</button>
   </div>
   <div v-if="mismatch" class="wf-note warn wf-row">
    <span class="wf-flex">{{blocker?.schedule&&blocker.id===mismatch.nodeId?'暂不能提前 · ':''}}{{nodeById(run,mismatch.nodeId)?.name}} · {{mismatch.error||(mismatch.status==='pending'?'定时任务待同步':'两处时段不一致')}}</span>
    <button v-if="mismatch.status==='pending'" type="button" class="wf-btn small" :disabled="busy" @click="act('tick')">重试同步</button>
    <button v-else type="button" class="wf-btn small" :disabled="busy" @click="act('sync',nodeById(run,mismatch.nodeId))">核对两处时段</button>
   </div>
   <div class="wf-row between bar">
    <nav class="wf-tabs" aria-label="流程视图">
     <button v-for="(label,key) in tabs" :key="key" type="button" :aria-pressed="current===key" @click="changeTab(key)">{{label}}<small v-if="key==='outputs'&&outputCount">{{outputCount}}</small></button>
    </nav>
    <button v-if="nextAttention" type="button" class="pending" @click="select(nextAttention.id)">
     <b>待处理 {{pending.length}}</b> <span class="wf-cut">{{nextAttention.name}} · {{stateText(run.nodes[nextAttention.id])}}</span><ArrowRight class="wf-icon"/>
    </button>
   </div>
   <div class="stage" :class="{inspecting:!!selected}">
    <RunGraph v-if="current==='graph'" :run="run" :selected="selected?.id" @select="select"/>
    <NodeRows v-else-if="current==='list'" :run="run" :selected="selected?.id" @select="select"/>
    <RunOutputs v-else-if="current==='outputs'" :run="run" @select="select" @report="show('report')"/>
    <section v-else-if="current==='tasks'" class="related wf-stack">
      <h3>定时任务</h3><TaskGroups mode="jobs" :runs="[run]" @refresh="refresh"/>
      <h3>研发任务</h3><TaskGroups mode="topics" :runs="[run]" @refresh="refresh"/>
    </section>
    <RunEvents v-else :run="run" @select="select"/>
    <NodeInspector v-if="selected" :run="run" :node="selected" :inspect="route.query.inspect" :attempt="attempt" :busy="busy||dirty" @close="hide" @select="select" @inspect="inspect" @output="preview" @action="nodeAction" @refresh="refresh"/>
   </div>
   <RunInfo v-if="modal&&dialog===RunInfo" :key="modal.type" :type="modal.type" :run="modal.run" @show="show" @close="close" @select="select" @output="preview"/>
   <component v-else-if="modal" :is="dialog" v-bind="modal" :busy="busy" :error="failure" :stale="stale" @submit="submit" @close="close" @refresh="close"/>
  </template>
 </section>
</template>
<style scoped>
.workspace{gap:6px;padding-bottom:4px;outline:none}
.workspace .wf-head{gap:4px 12px}
.identity{min-width:0;flex:1 1 420px}
.identity h1{font-size:20px;max-width:max(120px,calc(100% - 300px))}
.workspace .tools .wf-btn{min-height:32px;padding:5px 10px}
.workspace .bar .wf-tabs button{padding:5px 1px 7px}
.tools{margin-left:auto;max-width:100%}
.advance-reason{display:inline-flex;align-items:center;gap:3px;max-width:min(100%,340px);padding:6px 0;font-size:13px;color:var(--wf-muted);border:none;background:none}
.advance-reason:hover{color:var(--wf-accent);text-decoration:underline}
.bar{border-bottom:1px solid var(--bh-line)}
.bar .wf-tabs{border:0;gap:24px}
.pending{border:0;border-radius:var(--bh-radius-sm);display:flex;align-items:center;gap:9px;padding:6px 10px;background:var(--wf-warn);color:var(--bh-warning);font-size:13px;max-width:100%;margin-bottom:5px}
.pending b{white-space:nowrap}
.pending:hover{text-decoration:underline}
.stage{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);min-width:0;gap:14px;height:max(430px,calc(100dvh - 198px))}
@media(min-width:1111px){.stage.inspecting{grid-template-columns:minmax(0,1fr) clamp(400px,34vw,560px)}}
@media(max-width:1110px){.stage{height:max(440px,calc(100dvh - 235px))}}
@media(max-width:720px){
 .workspace{gap:8px}
 .identity h1{font-size:20px;max-width:100%}
 .identity{flex-basis:100%}
 .tools{margin-left:0}
 .tools .advance-reason{flex-basis:100%;max-width:100%;padding:2px 0}
 .tools .wf-btn{padding-inline:8px}
 .bar{border-bottom:0}
 .stage{height:max(463px,calc(100dvh - 275px))}
}
.related{min-height:0;overflow:auto;padding:16px;background:var(--bh-card);border-radius:12px}
.bar .wf-tabs{overflow-x:auto;white-space:nowrap}
</style>
