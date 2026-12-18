<script setup>
import {computed} from 'vue'
import {Document,ArrowRight} from '@element-plus/icons-vue'
import {outputsOf,groups} from '../shared/artifacts.js'
import {fileSize} from '../present.js'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},upstream:Boolean,compact:Boolean})
defineEmits(['output'])
const files=computed(()=>{
 const dependencies=props.run.nodes[props.node.id]?.dependencies
 if(props.upstream&&Array.isArray(dependencies)){
   const output=outputsOf(props.run)
   return dependencies.flatMap(dep=>output.filter(item=>item.file&&item.node.id===dep.nodeId&&item.attempt.attempt===dep.attempt&&
    dep.artifacts?.some(file=>file.digest===item.file.digest&&file.name===item.file.name))
    .map(item=>({...item,role:dep.role})))
 }
 const steps=props.run.template.steps
 const i=steps.findIndex(s=>s.nodes.some(n=>n.id===props.node.id))
 const sources=props.upstream?steps[i-1]?.nodes||[]:[props.node]
 return outputsOf(props.run).filter(x=>sources.some(n=>n.id===x.node.id)&&!x.historical&&x.file)
})
</script>
<template>
 <div v-if="files.length||!compact" class="wf-stack files">
  <h4>{{upstream?'交接依据':'本节点产物'}} · {{files.length}}</h4>
  <small v-if="!files.length">暂无文件</small>
  <button v-for="item in files" :key="item.key" class="wf-row" type="button" @click="$emit('output',item.key)">
    <Document class="wf-icon"/>
    <span class="wf-flex"><b class="wf-cut" :title="item.name">{{item.name}}</b><small>{{item.role==='rework'?'返工意见 · ':item.role==='phase'?'本题前序阶段 · ':''}}{{item.details.join(' · ')}} · {{fileSize(item.file.size)}}</small></span>
    <span class="wf-pill" :data-tone="groups[item.group].tone">{{item.label}}</span>
    <ArrowRight class="wf-icon"/>
  </button>
 </div>
</template>
<style scoped>
.files{gap:7px}
.files button{background:var(--bh-surface);border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);padding:9px;text-align:left;font-size:13px}
.files button:hover{background:var(--wf-sky);border-color:var(--wf-bd)}
.files button .wf-icon{color:var(--wf-muted)}
</style>
