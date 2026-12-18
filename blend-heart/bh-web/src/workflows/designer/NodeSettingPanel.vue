<script setup>
import {useId} from 'vue'

defineProps({title:{type:String,required:true},summary:String,icon:Object})
const id=useId()
</script>
<template>
  <section class="wf-card node-setting-panel" :aria-labelledby="id">
    <header class="panel-head">
      <span v-if="icon" class="panel-icon" aria-hidden="true"><component :is="icon"/></span>
      <h3 :id="id">{{title}}</h3>
      <small v-if="summary" class="panel-summary">{{summary}}</small>
    </header>
    <div class="wf-stack settings-body"><slot/></div>
  </section>
</template>
<style scoped>
.node-setting-panel{min-width:0;padding:11px;scroll-margin-top:62px}
.panel-head{display:flex;align-items:center;gap:7px;min-width:0;padding-bottom:8px;margin-bottom:9px;border-bottom:1px solid var(--bh-line)}
.panel-head h3{font-size:14px;white-space:nowrap}
.panel-icon{display:grid;place-items:center;width:25px;height:25px;flex:none;border-radius:6px;color:var(--wf-accent);background:var(--wf-sky)}
.panel-icon svg{width:15px;height:15px}
.panel-summary{margin-inline-start:auto;text-align:end;min-width:0;font-variant-numeric:tabular-nums}
.settings-body.wf-stack{gap:9px}
.settings-body:deep(> .wf-fold + .wf-fold){border-top:1px solid var(--bh-line)}
@media(max-width:390px){
 .node-setting-panel{padding:9px}
 .panel-head{gap:6px}
}
</style>
