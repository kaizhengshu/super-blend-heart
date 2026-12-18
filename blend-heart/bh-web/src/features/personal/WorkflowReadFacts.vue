<script setup>
import { RouterLink } from 'vue-router'
defineProps({data:{type:Object,required:true}})
</script>
<template>
  <div class="verified" aria-label="已核实流程状态">
    <strong>{{data.title}}</strong>
    <p><b>{{data.status}}</b> · {{data.done}} / {{data.total}} 节点已收口 · {{data.evidence}} 份已发布交接记录</p>
    <RouterLink :to="{path:'/flows/instances/'+data.id,query:{tab:'outputs'}}">查看实例与证据</RouterLink>
  </div>
</template>
