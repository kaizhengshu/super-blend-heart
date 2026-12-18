<script setup>
import {computed,ref,onBeforeUnmount} from 'vue'
import FlowDialog from '../shared/FlowDialog.vue'
import {outputIdentity} from '../shared/artifacts.js'
import ComparisonDocument from './ComparisonDocument.vue'

const props=defineProps({items:{type:Array,required:true}})
defineEmits(['close'])
const media=window.matchMedia('(max-width:800px)')
const narrow=ref(media.matches),current=ref(0)
function resize(){narrow.value=media.matches}
media.addEventListener('change',resize)
onBeforeUnmount(()=>media.removeEventListener('change',resize))
const pages=computed(()=>props.items.map((item,i)=>({item,i})))
const visible=computed(()=>narrow.value?[pages.value[current.value]]:[pages.value[0],pages.value[current.value||1]])
const tabs=computed(()=>narrow.value?pages.value:pages.value.slice(1))
const sameName=computed(()=>props.items.every(item=>item.name===props.items[0].name))
</script>

<template>
 <FlowDialog class="comparison" title="合看产物" wide @close="$emit('close')">
  <div class="summary wf-row">
   <b class="wf-cut">需求 · {{items[0].run.inputs?.requestId||items[0].run.id}}</b>
   <small>仅供对照，各实例的验收结论保持独立。</small>
  </div>
  <div v-if="tabs.length>1" role="group" aria-label="切换合看文件" class="switch">
   <small v-if="!narrow">右侧</small>
   <button v-for="{item,i} in tabs" :key="outputIdentity(item)" type="button"
    class="wf-btn small" :aria-pressed="i===(narrow?current:current||1)"
    :aria-label="'第 '+(i+1)+' 份 · '+item.name+' · '+item.run.id"
    @click="current=i">
    {{i+1}} <span v-if="!narrow||!sameName||tabs.length<3" class="wf-cut">{{item.name}}</span><small>{{item.run.id.slice(-8)}}</small>
   </button>
  </div>
  <div class="panes">
   <ComparisonDocument v-for="{item,i} in visible" :key="outputIdentity(item)" :item="item" :number="i+1"/>
  </div>
 </FlowDialog>
</template>

<style scoped>
.comparison.wf-dialog{width:min(1240px,96vw);max-width:96vw}
.comparison :deep(.wf-dialog-body){display:flex;flex-direction:column;min-height:0;padding:0;height:76dvh;overflow:hidden}
.summary,.switch{padding:10px 20px;background:var(--bh-paper);font-size:13px}
.summary .wf-cut{max-width:100%}
.switch{padding-top:0;display:flex;align-items:center;gap:7px;overflow-x:auto;scrollbar-width:thin;flex:none}
.switch>*{flex:none}
.switch .wf-btn{max-width:230px}
.switch .wf-btn small{flex:none;font-variant-numeric:tabular-nums}
.switch .wf-btn[aria-pressed=true]{background:var(--wf-sky);color:var(--wf-accent);border-color:var(--wf-accent)}
.panes{min-height:0;flex:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:minmax(0,1fr)}
.panes>*+*{border-left:1px solid var(--bh-line)}
@media(max-width:800px){
 .panes{grid-template-columns:minmax(0,1fr)}
 .summary,.switch{padding-inline:13px}
 .switch .wf-btn{max-width:45%}
}
</style>
