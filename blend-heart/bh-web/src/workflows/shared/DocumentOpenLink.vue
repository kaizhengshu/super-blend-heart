<script setup>
import {FullScreen} from '@element-plus/icons-vue'
import {documentTarget} from './documentFormats.js'
defineProps({item:{type:Object,required:true},compact:Boolean})
</script>
<template>
 <router-link :to="documentTarget(item)" target="_blank" rel="noopener" :class="['wf-btn small',compact&&'icon']"
  :aria-label="'全屏查看 '+item.name" :title="'在新标签打开：'+item.name"><FullScreen/><span v-if="!compact">全屏查看</span></router-link>
</template>
