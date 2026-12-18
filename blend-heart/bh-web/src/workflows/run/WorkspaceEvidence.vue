<script setup>
import {computed} from 'vue'
import {Connection} from '@element-plus/icons-vue'

const props=defineProps({
 attempt:{type:Object,required:true},
 node:{type:Object,required:true},
 systemIds:{type:Array,default:()=>[]}
})
const records=computed(()=>{
 const {receipt,execution}=props.attempt
 const repositories=receipt?.git?.length?receipt.git:execution?.git
 if(Array.isArray(repositories)&&repositories.length)return repositories
 const branch=receipt?.branch||execution?.branch
 const commit=receipt?.commit||execution?.commit
 if(!props.node.writes&&!props.node.systemId&&!branch&&!commit)return []
 return [{systemId:props.node.systemId||props.systemIds.join('、')||'当前工作区',branch,commit}]
})
</script>
<template>
 <section v-if="records.length" class="wf-stack evidence">
  <div v-for="(r,i) in records" :key="r.systemId||i" class="wf-stack repo">
   <div class="wf-row">
    <Connection class="wf-icon"/><b>{{r.systemId}}</b>
    <small v-if="node.writes">写入</small>
   </div>
   <small v-if="r.unavailable">未取得此系统的 Git 记录</small>
   <p v-if="r.branch">分支 · <code>{{r.branch}}</code></p>
   <p v-if="r.commit">当前提交 · <code>{{r.commit}}</code></p>
   <details v-if="r.dirty" class="wf-fold">
    <summary>有未提交改动<span v-if="r.changes?.length"> · {{r.changes.length>=100?'前 100 项':r.changes.length+' 项'}}</span></summary>
    <small>执行{{attempt.receipt?.git?.length?'结束':'开始'}}时的工作区记录，可能包含已有改动。</small>
    <pre v-if="r.changes?.length" class="wf-prose">{{r.changes.join('\n')}}</pre>
   </details>
  </div>
 </section>
</template>
<style scoped>
.evidence,.repo{gap:6px;min-width:0;overflow-wrap:anywhere}
.repo+.repo{border-top:1px solid var(--bh-line);padding-top:8px}
.repo details summary{color:var(--bh-warning)}
.repo pre{margin:5px 0 0;padding:8px;max-height:168px;overflow:auto;background:var(--bh-surface-raised);font-size:12px}
</style>
