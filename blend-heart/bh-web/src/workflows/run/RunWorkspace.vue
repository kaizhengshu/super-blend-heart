<script setup>
import {computed,ref,provide,nextTick,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {ArrowLeft,Close,Refresh,VideoPause,VideoPlay} from '@element-plus/icons-vue'
import {progress,titleOf,nodeById} from '../present.js'
import {outputsOf,groups} from '../shared/artifacts.js'
import {useRun} from './useRun.js'
import {instanceListReturn} from './instanceListReturn.js'
import {nextActions} from './nextAction.js'
import {workspaceWait} from './workspaceWait.js'
import RunNextAction from './RunNextAction.vue'
import ImmediateFeedback from './ImmediateFeedback.vue'
import {createConversations} from './conversations.js'
import {createHandoffApprovalChecks,handoffApprovalChecks} from './handoffApprovalChecks.js'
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
const backToList=instanceListReturn(router.options.history.state.back,Object.keys(groups))
const backLabel=backToList.query?.tab==='outputs'?'产物中心':'运行记录'
provide('workflowConversations',createConversations())
provide(handoffApprovalChecks,createHandoffApprovalChecks())
const {run,modal,busy,failure,stale,notice,error,loading,dirty,show,close,act,submit,refresh,refreshAnswer}=useRun(props.id)
const tabs={graph:'画布',list:'清单',outputs:'产物',log:'记录',tasks:'关联任务'}
const current=computed(()=>Object.hasOwn(tabs,route.query.tab)?route.query.tab:'graph')
const selected=computed(()=>run.value&&nodeById(run.value,route.query.node))
// A missing attempt means current. Empty or repeated parameters are invalid history links.
const attempt=computed(()=>{
 const value=route.query.attempt
 return value===undefined||typeof value==='string'?value:''
})
const actions=computed(()=>run.value.controls?.actions||[])
const queue=computed(()=>nextActions(run.value,{showAdvanceBlocker:!notice.value?.receipt}))
const hasAction=computed(()=>queue.value.some(item=>item.button&&!item.key.startsWith('window:')))
const outputCount=computed(()=>outputsOf(run.value).filter(x=>!x.historical&&x.file).length)
const totals=computed(()=>progress(run.value))
const dialog=computed(()=>{
 if(['report','input','again','copy'].includes(modal.value.type))return RunInfo
 if(modal.value.type==='sync')return ScheduleDialog
 return ['reschedule','change','rewind'].includes(modal.value.type)?ChangeDialog:CommandDialog
})
const root=ref(),feedback=ref(),drawer=ref()
let focus
function update(query){
 return router.replace({path:route.path,query:{...route.query,...query}})
}
function select(id){
 drawer.value?.cancelDismiss()
 if(!selected.value)focus=document.activeElement
 update({node:id,inspect:undefined,attempt:undefined})
}
function openNext(item){
 if(item.action==='node'&&item.id){select(item.id);return}
 if(item.action==='refresh'){if(!busy.value&&!loading.value)refresh();return}
 if(busy.value||dirty.value)return
 const node=item.id&&nodeById(run.value,item.id)
 if(item.action==='answer'){
   if(!node||!run.value.controls?.nodes?.[node.id]?.includes('answer'))return
   show('answer',node)
 }else if(item.action==='sync'&&node)act('sync',node)
 else if(item.action==='tick')act('tick')
}
async function submitAndRevealNext(command){
 const before=selected.value?.id
 const updated=await submit(command)
 if(command.type!=='approve'||!updated||before!==command.nodeId||selected.value?.id!==before||
    updated.nodes?.[before]?.status!=='done')return
 // The completed drawer otherwise keeps the next action behind a modal backdrop.
 await update({node:undefined,inspect:undefined,attempt:undefined})
 await nextTick()
 ;(root.value?.querySelector('.run-next button')||feedback.value?.$el||feedback.value||root.value)?.focus?.({preventScroll:true})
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
 if(!node||workspaceWait(run.value.nodes[node.id])==='unknown')return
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
      <router-link :to="backToList" class="wf-btn icon small" :title="backLabel" :aria-label="backLabel"><ArrowLeft/></router-link>
      <h1 class="wf-cut" :title="titleOf(run)">{{titleOf(run)}}</h1>
      <FlowStatus :state="run"/>
      <small>{{totals.completed}} / {{totals.total}} 已完成</small>

    </div>
    <div class="wf-row tools">
     <button v-if="actions.includes('immediate')" type="button" class="wf-btn" :class="{primary:!hasAction}" :disabled="busy||dirty" :title="'本次提前 '+run.controls.advance.map(id=>nodeById(run,id)?.name).join('、')+'，其余条件仍需满足'" @click="act('immediate')"><VideoPlay/>立即执行 {{run.controls.advance.length}} 个节点</button>
     <button v-if="actions.includes('pause')" type="button" class="wf-btn" :disabled="busy||dirty" @click="act('pause')"><VideoPause/>暂停派工</button>
     <button v-if="actions.includes('resume')" type="button" class="wf-btn" :class="{primary:!hasAction}" :disabled="busy||dirty" @click="act('resume')"><VideoPlay/>继续派工</button>
     <button v-if="!actions.length&&!hasAction" type="button" class="wf-btn" @click="show('report')">查看流程报告</button>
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
   <RunNextAction :items="queue" :busy="busy||dirty" :read-busy="busy||loading" :selected="selected?.id" @open="openNext"/>
   <div class="wf-row between bar">
    <nav class="wf-tabs" aria-label="流程视图">
     <button v-for="(label,key) in tabs" :key="key" type="button" :aria-pressed="current===key" @click="changeTab(key)">{{label}}<small v-if="key==='outputs'&&outputCount">{{outputCount}}</small></button>
    </nav>
   </div>
   <div class="stage">
    <RunGraph v-if="current==='graph'" :run="run" :selected="selected?.id" :stale="dirty" @select="select"/>
    <NodeRows v-else-if="current==='list'" :run="run" :selected="selected?.id" @select="select"/>
    <RunOutputs v-else-if="current==='outputs'" :run="run" @select="select" @report="show('report')"/>
    <section v-else-if="current==='tasks'" class="related wf-stack">
      <h3>定时任务</h3><TaskGroups mode="jobs" :runs="[run]" @refresh="refresh"/>
      <h3>研发任务</h3><TaskGroups mode="topics" :runs="[run]" @refresh="refresh"/>
    </section>
    <RunEvents v-else :run="run" @select="select"/>
    <NodeInspector v-if="selected" ref="drawer" :run="run" :node="selected" :inspect="route.query.inspect" :attempt="attempt" :busy="busy||dirty" :read-busy="busy||loading" @close="hide" @select="select" @inspect="inspect" @output="preview" @action="nodeAction" @refresh="refresh"/>
   </div>
   <RunInfo v-if="modal&&dialog===RunInfo" :key="modal.type" :type="modal.type" :run="modal.run" @show="show" @close="close" @select="select" @output="preview"/>
   <component v-else-if="modal" :is="dialog" v-bind="modal" :busy="busy" :error="failure" :stale="stale" @submit="submitAndRevealNext" @close="close" @refresh="modal.type==='answer'?refreshAnswer():close()"/>
  </template>
 </section>
</template>
<style scoped>
.workspace{display:flex;flex-direction:column;min-height:0;gap:4px;padding-bottom:0;outline:none}
.workspace > :not(.stage){flex-shrink:0}
.workspace .wf-head{gap:4px 12px}
.identity{min-width:0;flex:1 1 420px}
.identity h1{font-size:20px;max-width:max(120px,calc(100% - 185px))}
.workspace .tools .wf-btn{min-height:32px;padding:5px 10px}
.workspace .bar .wf-tabs button{padding:5px 1px 7px}
.tools{margin-left:auto;max-width:100%}
.bar{border-bottom:1px solid var(--bh-line)}
.bar .wf-tabs{border:0;gap:24px}
.stage{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);min-width:0;gap:14px;flex:1 0 390px}

@media(max-width:720px){
 .workspace{gap:8px}
 .identity h1{font-size:20px;max-width:100%}
 .identity{flex-basis:100%}
 .tools{margin-left:0}
 .tools .wf-btn{padding-inline:8px}
 .bar{border-bottom:0}
 .stage{flex-basis:430px}
}
.related{min-height:0;overflow:auto;padding:16px;background:var(--bh-card);border-radius:12px}
.bar .wf-tabs{overflow-x:auto;white-space:nowrap}
</style>
