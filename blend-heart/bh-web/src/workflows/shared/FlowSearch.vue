<script setup>
import { Search } from '@element-plus/icons-vue'
defineProps({placeholder:{type:String,required:true}})
const query=defineModel({type:String})
</script>
<template>
 <label class="wf-search"><Search class="wf-icon"/><input v-model="query" type="search" :aria-label="placeholder" :placeholder="placeholder"/></label>
</template>
