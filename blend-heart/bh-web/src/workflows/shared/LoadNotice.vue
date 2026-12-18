<script setup>
import {computed} from 'vue'
import {Refresh,Warning,Lock} from '@element-plus/icons-vue'
import {messageOf} from '../client.js'
const props=defineProps({loading:Boolean,error:Object,disabledOn404:Boolean,compact:Boolean})
defineEmits(['retry'])
const disabled=computed(()=>props.disabledOn404&&props.error?.status===404)
</script>
<template>
 <div v-if="error||loading" :class="compact?'wf-row wf-note':'wf-card wf-blank'" :role="error?'alert':'status'">
  <template v-if="error">
   <component :is="disabled?Lock:Warning" class="wf-icon"/>
   <b>{{disabled?'流程编排未启用或当前版本尚未提供':compact?'刷新失败，显示上次记录':'暂时无法加载'}}</b>
   <span v-if="disabled">可设置 <code>SUPERAGENT_ENABLED=1</code> 后重新启动 BH 控制台。</span>
   <span v-else>{{messageOf(error)}}</span>
   <button type="button" class="wf-btn" :disabled="loading" @click="$emit('retry')"><Refresh/>重新读取</button>
  </template>
  <template v-else>正在加载…</template>
 </div>
</template>
