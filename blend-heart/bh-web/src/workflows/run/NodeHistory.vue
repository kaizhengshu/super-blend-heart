<script setup>
import SessionIdentity from './SessionIdentity.vue'
import DocumentOpenLink from '../shared/DocumentOpenLink.vue'
import {computed} from 'vue'
import {batchPath,topicPath,dateOf,phases,hasCurrentAttempt} from '../present.js'
import {decisionName} from './commands.js'
import Materials from '../shared/Materials.vue'
import RunEvents from './RunEvents.vue'
import WorkspaceEvidence from './WorkspaceEvidence.vue'
import {outputsOf} from '../shared/artifacts.js'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},state:{type:Object,required:true}})
defineEmits(['session','output'])
const attempts=computed(()=>{
 const previous=(props.state.history||[]).slice().reverse()
 return hasCurrentAttempt(props.state)?[props.state,...previous]:previous
})
const outputs=computed(()=>outputsOf(props.run).filter(item=>item.node.id===props.node.id&&item.file))
const approvals=computed(()=>(props.run.events||[]).filter(e=>e.nodeId===props.node.id&&e.decision).map(e=>e.decision).reverse())
</script>
<template>
 <div class="wf-stack history">
  <template v-if="approvals.length">
   <h4>确认与复核</h4>
   <section v-for="(record,i) in approvals" :key="i" class="wf-stack wf-note">
     <b>{{record.outcome==='approve'?'通过':'退回'}} · {{decisionName(record)}}</b>
     <small>{{dateOf(record.at)}} · 第 {{record.attempt}} 次执行 · 修订 {{record.revision}}</small>
     <p v-if="record.note" class="wf-prose">{{record.note}}</p>
     <p v-if="record.checked?.length">核对 · {{record.checked.join('、')}}</p>
     <Materials v-if="record.minutes" :model-value="[record.minutes]" readonly/>
   </section>
  </template>
  <template v-if="attempts.length&&node.kind!=='human'">
   <h4>执行记录</h4>
   <details v-for="a in attempts" :key="a.attempt" class="wf-fold">
    <summary>第 {{a.attempt}} 次 <template v-if="a.phase"> · {{phases[a.phase]}}</template> <template v-if="a.round"> · 第 {{a.round}} 轮</template> <small>{{a===state?'当前':dateOf(a.at)}}</small></summary>
    <div class="wf-stack">
     <p v-if="a.reason||a.receipt?.summary">{{a.receipt?.summary||a.reason}}</p>
     <SessionIdentity v-if="a.execution?.sessionId" :run-id="run.id" :node-id="node.id" :attempt="a===state?undefined:a.attempt" :execution="a.execution" compact/>
     <WorkspaceEvidence :attempt="a" :node="node" :system-ids="run.inputs.systemIds"/>
     <div class="wf-row">
      <button v-if="a.execution?.sessionId" type="button" class="wf-btn link small" @click="$emit('session',a===state?null:a.attempt)">{{a===state?'节点会话':'历史会话'}} ↗</button>
      <router-link v-if="a.execution?.topicId" :to="topicPath(a.execution.topicId)">查看开题 ↗</router-link>
      <router-link v-if="a.execution?.runId" :to="batchPath(a.execution.runId)">查看执行记录 ↗</router-link>
     </div>
     <div v-for="item in outputs.filter(item=>item.attempt.attempt===a.attempt)" :key="item.key" class="wf-row"><button type="button" class="wf-btn small" @click="$emit('output',item.key)">{{item.name}} ↗</button><DocumentOpenLink :item="item" compact/></div>
    </div>
   </details>
  </template>
  <h4>节点动态</h4>
  <RunEvents :run="run" :node-id="node.id"/>
 </div>
</template>
<style scoped>
.history section,.history details .wf-stack{gap:7px}
.history details{border-bottom:1px solid var(--bh-line);padding-bottom:7px}
.history details summary small{margin-left:8px}
</style>
