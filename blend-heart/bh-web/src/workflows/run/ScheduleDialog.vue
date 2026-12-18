<script setup>
import {computed,ref} from 'vue'
import FlowDialog from '../shared/FlowDialog.vue'
const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},busy:Boolean,error:String,stale:Boolean})
defineEmits(['close','refresh','submit'])
const schedule=computed(()=>props.run.schedules.find(v=>v.nodeId===props.node.id))
const choice=ref('')
</script>
<template>
 <FlowDialog title="核对两处时段" :busy="busy" @close="$emit('close')">
  <section class="wf-stack">
   <h3>{{node.name}}</h3>
   <p>定时任务和流程节点的启动时段不同，请选择要保留的时段。时间均为北京时间。</p>
   <label class="wf-check"><input v-model="choice" type="radio" value="restore" :disabled="busy"/>以流程为准 · {{schedule.window||'不限时段'}}</label>
   <label class="wf-check"><input v-model="choice" type="radio" value="adopt" :disabled="busy"/>采用定时任务 · {{schedule.externalWindow||'不限时段'}}</label>
  </section>
  <template #footer>
   <div v-if="error" class="wf-note bad" role="alert">{{error}}</div>
   <button type="button" class="wf-btn" :disabled="busy" @click="$emit('close')">取消</button>
   <button v-if="stale" type="button" class="wf-btn primary" @click="$emit('refresh')">刷新并重新核对</button>
   <button v-else type="button" class="wf-btn primary" :disabled="busy||!choice" @click="$emit('submit',{type:'reschedule',nodeId:node.id,resolve:choice,externalWindow:schedule.externalWindow})">同步时段</button>
  </template>
 </FlowDialog>
</template>
