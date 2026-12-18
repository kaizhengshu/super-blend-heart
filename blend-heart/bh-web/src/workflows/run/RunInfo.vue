<script setup>
import {computed,onBeforeUnmount,ref,shallowRef,onMounted} from 'vue'

import {sourceOf,dateOf,detailPath} from '../present.js'
import {workflowApi,messageOf} from '../client.js'
import RevealFile from '../shared/RevealFile.vue'
import FlowDialog from '../shared/FlowDialog.vue'
import RunReport from './RunReport.vue'
import Materials from '../shared/Materials.vue'
import PlanSteps from '../templates/PlanSteps.vue'
import TemplateLaunch from '../templates/TemplateLaunch.vue'

const props=defineProps({run:{type:Object,required:true},type:{type:String,required:true}})
const emit=defineEmits(['close','show','output','select'])
function go(event,target){emit('close');emit(event,target)}
const {run,type}=props
const controller=new AbortController()
const heading={report:'流程报告',input:'需求与锁定版本',again:'基于原需求新发起',copy:'另存为个人模板'}
const data=shallowRef(null),failure=ref(''),busy=ref(false),name=ref(run.template.name+' · 副本')
const template=computed(()=>{
 const origin=run.origin||run.template
 return data.value?.templates?.find(t=>t.id===origin.id&&t.source===origin.source)
})
const source=run.origin||run.template
async function load(){
 busy.value=true
 failure.value=''
 try{
  if(type==='again'){
   data.value=await workflowApi.catalog(controller.signal)
   if(!template.value)failure.value='原模板已不可用。可以将本次流程另存为个人模板，再从模板库发起。'
  }
  if(type==='report'){
   data.value=await workflowApi.report(run.id,controller.signal)
   if(typeof data.value?.content!=='string'){data.value=null;throw new Error('报告内容暂不可用。')}
  }
 }catch(e){if(!controller.signal.aborted)failure.value=messageOf(e)}
 finally{busy.value=false}
}
async function save(){
 if(!name.value.trim()||busy.value)return
 busy.value=true
 failure.value=''
 try{
  const {source,digest,id,version,...copy}=run.template
  const response=await workflowApi.saveTemplate({template:{...copy,name:name.value.trim()}})
  if(!response.template?.id)throw new Error('未取得新模板编号，请先核对模板库。')
  data.value=response
 }catch(e){failure.value=messageOf(e)}
 finally{busy.value=false}
}
onMounted(load)
onBeforeUnmount(()=>controller.abort())
</script>
<template>
 <TemplateLaunch v-if="type==='again'&&template" :template="template" :catalog="data" :seed="{...run.inputs,requestId:run.inputs?.requestId||run.id,parentRunId:run.id}" no-edit @close="$emit('close')" @refresh="load"/>
 <FlowDialog v-else :title="heading[type]" :wide="type==='report'" :busy="busy&&type==='copy'" @close="$emit('close')">
  <div class="wf-stack">
   <div v-if="failure" class="wf-note bad" role="alert"><span v-if="type==='report'">报告文件暂不可用。下方仍可查看本次流程快照。 </span>{{failure}}</div>
   <small v-else-if="busy&&type!=='report'">正在读取…</small>
   <template v-if="type==='input'">
    <div><h3>{{run.template.name}} · v{{run.template.version}}</h3><small>{{run.id}} · {{dateOf(run.createdAt)}} 发起 · 修订 {{run.revision}}</small></div>
    <p class="wf-note">{{sourceOf(source)}} · {{source.id}} · v{{source.version}}<span v-if="run.origin">，本次已调整为个人副本</span>。当前流程和重试沿用锁定版本。</p>
    <details class="wf-fold"><summary>版本摘要</summary><code>{{run.template.digest}}</code></details>
    <div><h4>需求</h4><p class="wf-prose">{{run.inputs?.requirement}}</p></div>
    <div v-if="run.inputs?.instructions"><h4>本次执行要求</h4><p class="wf-prose">{{run.inputs.instructions}}</p></div>
    <p v-if="run.inputs?.systemIds?.length">涉及系统 · {{run.inputs.systemIds.join('、')}}</p>
    <div v-if="run.inputs?.requestId||run.inputs?.parentRunId" class="wf-stack">
     <small v-if="run.inputs.requestId">关联需求 · {{run.inputs.requestId}}</small>
     <router-link v-if="run.inputs.parentRunId" :to="detailPath(run.inputs.parentRunId)">查看原实例 ↗ <code>{{run.inputs.parentRunId}}</code></router-link>
    </div>
    <Materials v-if="run.inputs?.materials?.length" :model-value="run.inputs.materials" readonly/>
    <PlanSteps :template="run.template" :manual="run.inputs?.manualApprovals"/>
   </template>
   <template v-if="type==='copy'">
    <div v-if="data" class="wf-note good">{{data.template.name}} 已保存到个人模板。</div>
    <template v-else>
     <label class="wf-field">模板名称<input v-model="name" class="wf-input" :disabled="busy" autofocus/></label>
     <div class="wf-note">保留本次节点定义与预设资料。当前需求、执行记录和产物留在本次实例。</div>
    </template>
   </template>
   <RunReport v-if="type==='report'" :run="run" @select="go('select',$event)" @output="go('output',$event)"/>
  </div>
  <template #footer>
    <button type="button" class="wf-btn" :disabled="busy&&type==='copy'" @click="$emit('close')">关闭</button>
    <button v-if="type==='copy'&&!data" type="button" class="wf-btn primary" :disabled="busy||!name.trim()" @click="save">保存个人模板</button>
    <router-link v-if="type==='copy'&&data" class="wf-btn primary" :to="{path:'/flows/templates',query:{source:'personal',launch:data.template.id}}">从此模板发起</router-link>
    <button v-if="failure&&type!=='copy'" type="button" class="wf-btn" @click="load">重新读取</button>
    <button v-if="type==='again'&&failure" type="button" class="wf-btn" @click="$emit('show','copy')">另存为个人模板</button>
    <RevealFile v-if="type==='report'&&run.delivery?.status==='published'" :id="run.id"/>
  </template>
 </FlowDialog>
</template>
