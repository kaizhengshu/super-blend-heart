<script setup>
import {ref, onMounted, onBeforeUnmount,useId} from 'vue'
import { Close } from '@element-plus/icons-vue'
const props=defineProps({title:{type:String,required:true},busy:Boolean,wide:Boolean})
const emit=defineEmits(['close'])
const panel=ref()
const body=ref()
const id=useId()
function close(){if(!props.busy)emit('close')}
onMounted(()=>panel.value.showModal())
onBeforeUnmount(()=>panel.value?.close())
defineExpose({top:()=>body.value?.scrollTo(0,0)})
</script>
<template>
 <dialog ref="panel" class="wf wf-dialog" :class="{'wf-dialog-wide':wide}" :aria-labelledby="id" @cancel.prevent="close">
  <header class="wf-row">
   <h2 :id="id">{{title}}</h2><button title="关闭" aria-label="关闭" type="button" class="wf-btn icon link wf-right" :disabled="busy" @click="close"><Close/></button>
  </header>
  <div ref="body" class="wf-dialog-body"><slot/></div>
  <footer v-if="$slots.footer" class="wf-row"><slot name="footer"/></footer>
 </dialog>
</template>
<style scoped>
.wf-dialog{
 border:1px solid var(--bh-line);border-radius:calc(var(--bh-radius) + 3px);padding:0;
 background:var(--bh-surface);box-shadow:0 16px 80px rgba(18,28,64,.16);width:min(530px,94vw);max-width:94vw;
 max-height:90dvh;overflow:hidden;
}
.wf-dialog[open]{display:grid;grid-template-rows:auto minmax(0,1fr) auto}
.wf-dialog-wide{width:min(970px,94vw)}
.wf-dialog::backdrop{background:rgba(11,20,44,.35);backdrop-filter:blur(2px)}
header,footer{padding:14px 22px}
header{border-bottom:1px solid var(--bh-line)}
header h2{font-size:17px;flex:1}
.wf-dialog-body{padding:20px 22px;min-height:0;overflow:auto;overscroll-behavior:contain}
footer{justify-content:flex-end;background:var(--bh-surface-raised);border-top:1px solid var(--bh-line)}
@media(max-width:640px){.wf-dialog{max-height:94dvh}header,footer,.wf-dialog-body{padding:12px 14px}}
@media(prefers-reduced-motion:no-preference){.wf-dialog[open]{animation:wf-open .17s ease}@keyframes wf-open{from{transform:translateY(5px);opacity:.65}}}
</style>
