<script setup>
import {computed,defineAsyncComponent} from 'vue'
import {useRoute} from 'vue-router'
import RunWorkspace from '../workflows/run/RunWorkspace.vue'
import '../workflows/workflow.css'
const LegacyInstance=defineAsyncComponent(()=>import('../workflows/legacy/InstanceDetail.vue'))
const route=useRoute()
const id=computed(()=>String(route.params.id||''))
</script>
<template>
 <RunWorkspace v-if="id.startsWith('wf-')" :key="id" :id="id"/>
 <LegacyInstance v-else :key="id"/>
</template>
