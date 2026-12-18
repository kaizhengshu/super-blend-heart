<script setup>
import {computed,ref} from 'vue'
import {ArrowRight,RefreshLeft} from '@element-plus/icons-vue'
import {kindOf,loopModes,loopDestination,dateOf} from '../present.js'
import {useReadingPosition} from '../shared/useReadingPosition.js'
import FlowStatus from '../shared/FlowStatus.vue'
import FlowSearch from '../shared/FlowSearch.vue'
import NodeIcon from '../shared/NodeIcon.vue'

const props=defineProps({run:{type:Object,required:true},selected:String})
defineEmits(['select'])
const query=ref(''),holder=ref()
const grouped=computed(()=>{
 const q=query.value.trim().toLowerCase()
 return props.run.template.steps.map((step,i)=>({
   index:i+1,
   parallel:step.nodes.length>1,
   rows:step.nodes.map(node=>({node,state:props.run.nodes[node.id]})).filter(({node,state})=>
    !q||[node.name,node.id,node.systemId,kindOf(node),node.packId,node.ref,state.reason,state.execution?.branch,state.receipt?.branch,...(state.receipt?.git||state.execution?.git||[]).map(v=>[v.systemId,v.branch,v.commit].join(' '))].join(' ').toLowerCase().includes(q)
   )
 })).filter(g=>g.rows.length)
})
useReadingPosition(holder,()=>props.run.id+':nodes')
</script>
<template>
 <section class="wf-card list">
   <div class="wf-row between tools">
    <b>流程步骤</b>
    <FlowSearch v-model="query" placeholder="查找节点、系统或分支"/>
   </div>
   <div ref="holder" class="holder">
   <section v-for="group in grouped" :key="group.index" :class="{parallel:group.parallel}" class="group">
    <small v-if="group.parallel" class="title">步骤 {{group.index}} · 并行执行，全部完成后汇合</small>
    <button v-for="{node,state} in group.rows" :key="node.id" :data-node-row="node.id" type="button" :aria-pressed="selected===node.id" class="row" @click="$emit('select',node.id)">
      <NodeIcon :node="node"/>
      <span class="wf-flex">
       <b>{{node.name}}</b>
       <small>{{[kindOf(node),node.systemId,node.window,state.receipt?.branch||state.execution?.branch].filter(Boolean).join(' · ')}}</small>
       <small v-if="node.loop"><RefreshLeft class="wf-icon"/> 未通过返回{{loopDestination(run.template,node)}} · {{loopModes[node.loop.mode]}} · {{state.round||1}} / {{state.limit||node.loop.limit}} 轮</small>
       <small v-else-if="state.dueAt">{{dateOf(state.dueAt)}} 可开始</small>
       <small v-if="state.reason" class="wf-cut">{{state.reason}}</small>
      </span>
      <FlowStatus :state="state" :node="node"/>
      <ArrowRight class="wf-icon caret"/>
    </button>
   </section>
   <div v-if="!grouped.length" class="wf-blank">没有匹配的节点</div>
  </div>
 </section>
</template>
<style scoped>
.list{display:grid;grid-template-rows:auto minmax(0,1fr);min-height:0;height:100%;overflow:hidden}
.holder{overflow:auto}
.tools{padding:13px 16px;border-bottom:1px solid var(--bh-line)}
.group+.group,.row+.row{border-top:1px solid var(--bh-line)}
.group.parallel{background:var(--bh-surface-raised)}
.group.parallel .title{display:block;padding:12px 16px 0;color:var(--wf-accent);font-weight:600}
.row{border:0;background:none;text-align:left;display:flex;align-items:center;width:100%;padding:13px 16px;gap:13px}
.row:hover,.row[aria-pressed=true]{background:var(--wf-sky)}
.row[aria-pressed=true]{box-shadow:inset 3px 0 var(--bh-primary)}
.row:focus-visible{outline-offset:-3px}
.row small{display:block;margin-top:3px}
.row small .wf-icon{width:13px;height:13px}
.caret{color:var(--wf-muted)}
@media(max-width:650px){.row{padding:11px;gap:9px}.caret{display:none}}
</style>
