<script setup>
import {computed,onBeforeUnmount,onMounted,ref} from 'vue'
import {ArrowDown} from '@element-plus/icons-vue'
import {actionNames} from './commands.js'
defineProps({run:{type:Object,required:true},busy:Boolean})
const emit=defineEmits(['action','show'])
const expanded=ref(false),root=ref(),trigger=ref()
function close(e){if(!root.value?.contains(e.target))expanded.value=false}
function choose(kind,key){
 expanded.value=false
 trigger.value?.focus({preventScroll:true})
 emit(kind,key)
}
onMounted(()=>document.addEventListener('pointerdown',close))
onBeforeUnmount(()=>document.removeEventListener('pointerdown',close))
</script>
<template>
 <div ref="root" class="more" @keydown.esc.stop="expanded=false;trigger.focus()">
  <button ref="trigger" type="button" class="wf-btn" :aria-expanded="expanded" @click="expanded=!expanded">更多<ArrowDown/></button>
  <div v-if="expanded" class="extra wf-card">
    <button type="button" @click="choose('show','input')">需求与锁定版本</button>
    <button type="button" @click="choose('show','report')">查看流程报告</button>
    <button type="button" @click="choose('show','copy')">另存为个人模板</button>
    <button type="button" @click="choose('show','again')">基于原需求新发起</button>
    <button v-if="run.controls?.actions?.includes('stop')" type="button" class="stop" :disabled="busy" @click="choose('action','stop')">{{actionNames.stop}}</button>
  </div>
 </div>
</template>
<style scoped>
.more{position:relative}
.extra{position:absolute;right:0;top:calc(100% + 5px);z-index:9;min-width:185px;padding:5px;box-shadow:var(--bh-shadow-soft)}
.extra button{display:block;width:100%;padding:9px 12px;border:0;text-align:left;background:none;font-size:13px;border-radius:var(--bh-radius-sm)}
.extra button:hover{background:var(--wf-sky)}
.extra .stop{color:var(--bh-danger);border-top:1px solid var(--bh-line)}
</style>
