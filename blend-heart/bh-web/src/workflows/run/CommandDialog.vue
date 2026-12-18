<script setup>
import {computed,ref} from 'vue'
import FlowDialog from '../shared/FlowDialog.vue'
import Materials from '../shared/Materials.vue'
import ReviewEvidence from './ReviewEvidence.vue'
import {titleOf,nodeById} from '../present.js'
import {actionTitle,guidance,requiresNote} from './commands.js'

const props=defineProps({run:{type:Object,required:true},node:Object,type:{type:String,required:true},busy:Boolean,error:String,stale:Boolean})
const emit=defineEmits(['close','submit','refresh','output'])
const {run,node,type}=props
const state=node&&run.nodes[node.id]
const title=actionTitle(type,state,run.paused)
const note=ref(''),checked=ref([]),minutes=ref([]),confirmed=ref(false),fresh=ref(false)
const content=ref('')
const reasons=ref({})
const selected=ref([...(state?.candidates||[])])
const checklist=type==='approve'&&state.review!=='loop'?node.checklist||[]:[]
const approval=type==='approve'||type==='reject'
const requireConfirmation=['manualPass','reconcile','stop','verify'].includes(type)
const evidencePending=type==='answer'&&state?.receipt?.reasonCode==='evidence_pending'
const showEvidence=!!node&&(approval||type==='verify'||evidencePending)
const noteLabel=evidencePending?'日志核对说明':({manualPass:'结果摘要与核实依据',approve:'确认意见',reject:'退回意见',answer:'你的答复',retry:'补充执行要求',select:'返工意见',resolve:'采用理由与修正要求',verify:'沿用依据',reconcile:'核实经过与已发生的操作'})[type]
const canRestart=type==='retry'&&state.phase&&node.kind==='pack'
const valid=computed(()=>(type!=='manualPass'||content.value.trim())&&!props.stale&&!props.busy&&(!requiresNote.has(type)||note.value.trim())&&checklist.every(c=>checked.value.includes(c))&&(!requireConfirmation||confirmed.value))
function submit(){
 if(!valid.value)return
 const cmd={type}
 if(type==='manualPass')Object.assign(cmd,{confirmed:confirmed.value,content:content.value,bindingKey:state.binding.key})
 if(node)cmd.nodeId=node.id
 if(note.value.trim())cmd.note=note.value.trim()
 if(type==='approve')cmd.checked=checked.value
 if(approval&&minutes.value.length)cmd.minutes=minutes.value[0]
 if(type==='select'){cmd.selected=selected.value;cmd.reasons=Object.fromEntries(Object.entries(reasons.value).filter(([,v])=>v.trim()))}
 if(canRestart&&fresh.value)cmd.newSession=true
 emit('submit',cmd)
}
</script>
<template>
 <FlowDialog :title="title" :busy="busy" @close="$emit('close')">
  <section class="wf-stack">
   <div>
    <h3>{{node?.name||titleOf(run)}}</h3>
    <small>{{run.id}} · 修订 {{run.revision}}<span v-if="state?.attempt"> · 第 {{state.attempt}} 次执行</span></small>
   </div>
   <div v-if="!evidencePending||run.paused" class="wf-note" :class="['reject','stop','reconcile'].includes(type)?'warn':'info'">
    {{type==='answer'&&run.paused?'答复会记录到本次节点，流程保持暂停。只有你选择继续派工后，节点才会接着运行。':guidance(type,node,state,run)}}
   </div>
   <template v-if="approval||type==='verify'">
    <div v-if="node.prompt&&node.kind==='human'"><b>确认事项</b><p class="wf-prose">{{node.prompt}}</p></div>
    <p v-if="node.acceptance" class="wf-prose"><b>验收条件</b><br/>{{node.acceptance}}</p>
   </template>
   <div v-if="state?.receipt?.summary" class="wf-prose">{{state.receipt.summary}}</div>
   <ReviewEvidence v-if="showEvidence" :run="run" :node="node" :busy="busy"/>
   <div v-if="checklist.length" class="wf-stack checklist">
     <b>逐项核对</b>
     <label v-for="(c,i) in checklist" :key="i" class="wf-check">
      <input v-model="checked" type="checkbox" :disabled="busy" :value="c"/>{{c}}
     </label>
   </div>
   <template v-if="type==='select'">
     <label v-for="id in state.candidates" :key="id" class="wf-check">
      <input v-model="selected" type="checkbox" :value="id" :disabled="busy"/>
      <span>{{nodeById(run,id)?.name||id}}</span>
     </label>
     <small>必做 · {{node.name}}</small>
     <details class="wf-fold"><summary>分项说明（可选）</summary><label v-for="id in state.candidates" :key="id" class="wf-field">{{nodeById(run,id)?.name||id}} · {{selected.includes(id)?'重做':'待核实'}}<input v-model="reasons[id]" class="wf-input" maxlength="800" placeholder="留空沿用本轮意见"/></label></details>
   </template>
   <div v-if="type==='resolve'" class="wf-stack">
    <div v-for="item in run.conflicts.filter(x=>x.entries.some(e=>e.nodeId===node.id))" :key="item.key">
      <b>{{item.key}}</b>
      <p v-for="e in item.entries" :key="e.nodeId">{{nodeById(run,e.nodeId)?.name}} · {{e.value}} <b v-if="e.nodeId===node.id">采用</b></p>
    </div>
   </div>
   <label v-if="type==='manualPass'" class="wf-field">本次产物正文<textarea v-model="content" class="wf-input" rows="7" required :disabled="busy"/></label>
   <label v-if="noteLabel" class="wf-field">{{noteLabel}}{{requiresNote.has(type)?'':'（可选）'}}
    <textarea v-model="note" :disabled="busy" class="wf-input" :aria-label="noteLabel" rows="3" :placeholder="evidencePending?'例如：已按本轮制品和 Trace 核对日志':undefined" :required="requiresNote.has(type)"/>
   </label>
   <div v-if="approval" class="wf-stack checklist">
    <b>会议纪要（可选，限一份）</b>
    <Materials v-model="minutes" single :disabled="busy"/>
   </div>
   <label v-if="canRestart" class="wf-check">
    <input v-model="fresh" type="checkbox" :disabled="busy"/>
    原会话已不可用，新建会话并从详细设计重新开始
   </label>
   <label v-if="requireConfirmation" class="wf-check">
    <input v-model="confirmed" type="checkbox" :disabled="busy"/>
    {{type==='manualPass'?'任务已停止，已核实外部影响和正文符合验收条件':type==='reconcile'?'已确认任务停止，已核实外部操作':type==='verify'?'已核对输入和旧报告，确认当前仍适用':'我了解终止后无法继续此实例'}}
   </label>
  </section>
  <template #footer>
   <div v-if="error" class="wf-note bad failure" role="alert">{{error}}</div>
   <button type="button" class="wf-btn" :disabled="busy" @click="$emit('close')">取消</button>
   <button v-if="stale" type="button" class="wf-btn primary" @click="$emit('refresh')">刷新并重新核对</button>
   <button v-else type="button" class="wf-btn" :class="type==='stop'?'danger':'primary'" :disabled="!valid" @click="submit">{{busy?'正在处理…':title}}</button>
  </template>
 </FlowDialog>
</template>
<style scoped>
.checklist{gap:8px;font-size:13px}
.failure{width:100%}
.wf-prose{max-height:220px;overflow:auto}
</style>
