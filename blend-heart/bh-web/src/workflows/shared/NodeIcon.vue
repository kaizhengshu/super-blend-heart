<script setup>
import {Cpu,Box,DocumentChecked,User,Monitor,Refresh} from '@element-plus/icons-vue'
defineProps({node:{type:Object,required:true}})
</script>
<template>
<span class="wf-symbol" :data-kind="node.kind">
<component :is="node.loop?DocumentChecked:node.repairOnly?Refresh:({pack:Box,script:Monitor,human:User})[node.kind]||Cpu" class="wf-icon" aria-hidden="true"/>
</span>
</template>
<style scoped>
.wf-symbol{display:inline-grid;place-items:center;width:32px;height:32px;border-radius:9px;background:var(--wf-sky);color:var(--wf-accent);flex:none}
.wf-symbol[data-kind=pack]{color:var(--bh-success);background:var(--wf-good)}
.wf-symbol[data-kind=human]{color:var(--bh-warning);background:var(--wf-warn)}
.wf-symbol[data-kind=script]{color:var(--bh-ink-soft);background:var(--bh-paper)}
</style>
