<script setup>
import { useSlots } from 'vue'
defineProps({ title:{type:String,required:true}, hint:String, dirty:Boolean, focus:Boolean })
const slots=useSlots()
</script>
<template>
 <main class="document-workbench" :class="{'workbench-focus':focus}">
  <header class="workbench-bar">
   <div class="workbench-heading">
    <slot name="back"/>
    <div class="workbench-name">
     <h1 :title="title">{{ title }}</h1>
     <small v-if="hint&&!focus" :title="hint">{{ hint }}</small>
    </div>
    <span v-if="dirty" role="status" class="workbench-unsaved">未保存</span>
   </div>
   <div class="workbench-actions"><slot name="actions"/></div>
  </header>
  <div v-if="slots.context&&!focus" class="workbench-context"><slot name="context"/></div>
  <slot/>
 </main>
</template>
<style scoped>
.document-workbench{display:flex;flex-direction:column;width:100%;height:100dvh;min-height:0;overflow:hidden;background:var(--bh-paper,#f6f8fb);color:var(--bh-ink,#202939)}
.document-workbench.workbench-focus{position:fixed;inset:0;z-index:1000}
.workbench-bar{display:flex;justify-content:space-between;align-items:center;gap:6px 16px;padding:8px clamp(10px,1.6vw,22px);background:var(--bh-surface,#fff);border-bottom:1px solid var(--bh-line,#dfe5ee);flex-shrink:0}
.workbench-heading,.workbench-actions{display:flex;align-items:center;gap:7px;min-width:0}
.workbench-heading{flex:1 1 220px}.workbench-actions{flex-wrap:wrap;justify-content:flex-end}
.workbench-name{min-width:0}.workbench-name h1,.workbench-name small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block;margin:0}
.workbench-name h1{font-size:17px;line-height:1.35}.workbench-name small{font-size:11px;color:var(--bh-muted,#5b687a)}
.workbench-unsaved{flex:none;border-radius:5px;padding:2px 6px;background:#fff0cf;color:#795010;font-size:12px}
.workbench-context{padding:5px clamp(10px,1.6vw,22px);background:var(--bh-surface,#fff);border-bottom:1px solid var(--bh-line,#dfe5ee);flex-shrink:0}
.workbench-actions :deep(.el-button+.el-button){margin-left:0}
@media(max-width:820px){.workbench-bar{flex-wrap:wrap}.workbench-heading{flex-basis:100%}.workbench-actions{justify-content:flex-start}}
</style>
