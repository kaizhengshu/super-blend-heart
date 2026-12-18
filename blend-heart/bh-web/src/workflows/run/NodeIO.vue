<script setup>
import {computed} from 'vue'
import Materials from '../shared/Materials.vue'
import NodeFiles from './NodeFiles.vue'
import ReceivedHandoff from './ReceivedHandoff.vue'
import {hasMachineHandoff} from './receivedHandoff.js'
import {nodeById} from '../present.js'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},state:{type:Object,required:true}})
defineEmits(['output','select','resume-reading'])
const machine=computed(()=>hasMachineHandoff(props.node))
const dependencies=computed(()=>(props.state.dependencies||[]).filter(dep=>!machine.value||dep.role!=='upstream'))
const roleNames={upstream:'上游',phase:'本题前序阶段',rework:'返工依据'}
const conflicts=computed(()=>(props.run.conflicts||[]).filter(g=>g.entries.some(e=>e.nodeId===props.node.id)))
</script>
<template>
 <div class="wf-stack io">
  <ReceivedHandoff v-if="machine" :run-id="run.id" :node="node" :state="state" @resume-reading="$emit('resume-reading',$event)" />
  <section v-if="node.kind!=='human'">
   <h4>预期产物</h4><p>{{node.expected||'按任务要求交付'}}</p>
  </section>
  <NodeFiles v-if="node.kind!=='human'" :run="run" :node="node" @output="$emit('output',$event)"/>
  <section v-if="state.receipt?.fields&&Object.keys(state.receipt.fields).length">
   <h4>交接字段</h4>
   <p v-for="(v,k) in state.receipt.fields" :key="k"><code>{{k}}</code> · {{v}}</p>
  </section>
  <section v-for="issue in conflicts" :key="issue.key" class="wf-note warn">
   <h4>交接冲突 · {{issue.key}}</h4>
   <p v-for="e in issue.entries" :key="e.nodeId">{{nodeById(run,e.nodeId)?.name}} · {{e.value}}</p>
  </section>
  <section v-if="dependencies.length">
    <h4>交接记录</h4>
    <details v-for="d in dependencies" :key="d.nodeId+':'+d.attempt" class="wf-fold">
     <summary>{{roleNames[d.role]}} · {{d.name}} · 第 {{d.attempt}} 次</summary>
     <p class="wf-prose">{{d.summary}}</p>
     <p v-for="(value,key) in d.fields" :key="key"><code>{{key}}</code> · {{value}}</p>
     <button v-if="d.nodeId!==node.id" type="button" class="wf-btn small link" @click="$emit('select',d.nodeId)">查看节点 ↗</button>
    </details>
  </section>
  <NodeFiles v-if="!machine" :run="run" :node="node" upstream compact @output="$emit('output',$event)"/>
  <section><h4>本次需求</h4><p class="wf-prose">{{run.inputs?.requirement}}</p></section>
  <section v-if="run.inputs?.instructions"><h4>补充执行要求</h4><p class="wf-prose">{{run.inputs.instructions}}</p></section>
  <section v-if="node.materials?.length"><h4>节点预设资料</h4><Materials :model-value="node.materials" readonly/></section>
  <section v-if="run.inputs?.materials?.length"><h4>本次资料</h4><Materials :model-value="run.inputs.materials" readonly/></section>
  <details v-if="state.binding?.inputDigest" class="wf-fold">
   <summary>输入摘要</summary><code>{{state.binding.inputDigest}}</code>
  </details>
 </div>
</template>
<style scoped>
.io{font-size:13px;gap:17px}
.io section h4{margin-bottom:5px}
</style>
