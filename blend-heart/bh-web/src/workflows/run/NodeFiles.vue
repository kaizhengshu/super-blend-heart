<script setup>
import DocumentOpenLink from '../shared/DocumentOpenLink.vue'
import {computed} from 'vue'
import {Document,ArrowRight} from '@element-plus/icons-vue'
import {outputsOf,groups,handoffSource,publishedHandoffs} from '../shared/artifacts.js'
import {fileSize} from '../present.js'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},upstream:Boolean,compact:Boolean})
defineEmits(['output'])
const files=computed(()=>{
 const state=props.run.nodes[props.node.id]
 const dependencies=state?.boundInputs??state?.dependencies
 if(props.upstream&&Array.isArray(dependencies)){
   const output=outputsOf(props.run)
   const rows=dependencies.flatMap(dep=>(dep.artifacts||[]).map(file=>{
     const item=handoffSource(output,dep.nodeId,file,dep.attempt,dep.phase)
     return item?{...item,role:dep.role,artifactKey:file.artifactKey}:null
   }).filter(Boolean))
   return [...new Map(rows.map(row=>[[row.key,row.role,row.artifactKey].join(':'),row])).values()]
 }
 const steps=props.run.template.steps
 const i=steps.findIndex(s=>s.nodes.some(n=>n.id===props.node.id))
 const sources=props.upstream?steps[i-1]?.nodes||[]:[props.node]
 return outputsOf(props.run).filter(x=>sources.some(n=>n.id===x.node.id)&&!x.historical&&x.file)
})
const handoffs=computed(()=>props.upstream?[]:publishedHandoffs(props.run).filter(item=>item.node.id===props.node.id))
</script>
<template>
 <div v-if="files.length||handoffs.length||!compact" class="wf-stack files">
  <h4>{{upstream?'交接依据':'本节点产物'}} · {{files.length}}</h4>
  <small v-if="!files.length">暂无文件</small>
  <template v-if="handoffs.length">
   <h4>标准交接 · {{handoffs.length}}</h4>
   <div v-for="item in handoffs" :key="item.slot.key" class="handoff">
    <button v-if="item.source" type="button" class="wf-row" @click="$emit('output',item.source.key)">
     <span class="wf-flex"><b>{{item.slot.key}}</b><small>{{item.source.name}} · 第 {{item.ref.sourceAttempt}} 次</small></span>
     <span class="wf-pill">{{item.label}}</span>
    </button>
    <div v-else class="wf-row"><b class="wf-flex">{{item.slot.key}}</b><span class="wf-pill">{{item.label}}</span></div>
    <small>{{item.recipients.length?'接收：'+item.recipients.map(n=>n.name+'（'+n.status+'）').join('、'):'没有下游订阅'}}</small>
      <small v-if="item.issue">{{item.issue}}</small>
      <small v-else-if="!item.source">约定文件：{{item.slot.relativePath}}</small>
   </div>
  </template>
  <div v-for="item in files" :key="[item.key,item.role,item.artifactKey].join(':')" class="file-actions">
  <button class="wf-row" type="button" @click="$emit('output',item.key)">
    <Document class="wf-icon"/>
    <span class="wf-flex"><b class="wf-cut" :title="item.name">{{item.name}}</b><small>{{item.role==='rework'?'返工意见 · ':item.role==='phase'?'本题前序阶段 · ':''}}{{item.details.join(' · ')}} · {{fileSize(item.file.size)}}<template v-if="item.artifactKey"> · {{item.artifactKey}} · 第 {{item.attempt.attempt}} 次</template></small></span>
    <span class="wf-pill" :data-tone="groups[item.group].tone">{{item.label}}</span>
    <ArrowRight class="wf-icon"/>
  </button>
  <DocumentOpenLink :item="item" compact/>
  </div>
 </div>
</template>
<style scoped>
.files{gap:7px}.handoff{border-left:2px solid var(--bh-line);padding-left:8px}.handoff button{width:100%}.handoff>small{display:block;margin-top:4px}
.file-actions{display:flex;align-items:center;gap:4px;min-width:0}.file-actions>button{flex:1;min-width:0}
.files button{background:var(--bh-surface);border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);padding:9px;text-align:left;font-size:13px}
.files button:hover{background:var(--wf-sky);border-color:var(--wf-bd)}
.files button .wf-icon{color:var(--wf-muted)}
</style>
