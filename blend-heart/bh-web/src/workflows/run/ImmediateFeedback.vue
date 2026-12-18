<script setup>
import {ref} from 'vue'
import {ArrowDown,ArrowRight,Close} from '@element-plus/icons-vue'
import {resultLabels} from './immediate.js'

const props=defineProps({receipt:{type:Object,required:true},message:String})
defineEmits(['select','close'])
const expanded=ref(props.receipt.counts.accepted!==props.receipt.rows.length)
const summary=ref()
defineExpose({focus:()=>summary.value?.focus()})
</script>
<template>
 <section class="advance" aria-label="本次立即执行结果">
   <div class="heading">
     <button ref="summary" type="button" class="summary" :aria-expanded="expanded" @click="expanded=!expanded">
       <b>本次立即执行</b>
       <span class="totals" role="status">
         <template v-for="(title,kind) of resultLabels" :key="kind">
           <span v-if="receipt.counts[kind]" :class="kind">{{title}} {{receipt.counts[kind]}}</span>
         </template>
       </span>
       <small>原计划保留</small>
       <ArrowDown class="wf-icon" :class="{folded:!expanded}"/>
     </button>
     <button type="button" class="wf-btn small link icon" aria-label="关闭执行结果" @click="$emit('close')"><Close/></button>
   </div>
   <p v-if="message" role="alert">{{message}}</p>
   <div v-if="expanded" class="rows">
     <button v-for="row in receipt.rows" :key="row.id" type="button" class="result" @click="$emit('select',row.id)">
       <span class="kind" :class="row.kind">{{row.kind==='accepted'?'已受理':resultLabels[row.kind]}}</span>
       <b>{{row.name}}</b>
       <span class="reason">{{row.reason}}</span>
       <ArrowRight class="wf-icon"/>
     </button>
   </div>
 </section>
</template>
<style scoped>
.advance{min-width:0;padding:5px 10px;background:var(--bh-surface);border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);font-size:13px}
.heading,.summary,.totals{display:flex;align-items:center;gap:12px}
.heading{justify-content:space-between}
.summary,.result{font:inherit;line-height:1.55;background:none;color:var(--bh-ink);border:none;border-radius:5px;text-align:left;padding:5px}
.summary{flex-wrap:wrap;min-width:0;row-gap:3px}
.summary:hover,.result:hover{background:var(--wf-sky)}
.summary svg,.result svg,.reason{color:var(--wf-muted)}
.folded{transform:rotate(-90deg)}
.totals{flex-wrap:wrap;row-gap:2px;white-space:nowrap;font-weight:600}
.rows{border-top:1px solid var(--bh-line);margin-top:3px;padding:4px 0;max-height:min(28dvh,245px);overflow:auto}
.result{display:grid;width:100%;gap:12px;align-items:center;grid-template-columns:5em minmax(9em,20%) 1fr auto;overflow-wrap:anywhere}
.kind{font-weight:600}
.accepted{color:color-mix(in srgb,var(--bh-success) 70%,var(--bh-ink))}
.unknown,.queued,p{color:color-mix(in srgb,var(--bh-warning) 62%,var(--bh-ink))}
.failed{color:var(--bh-danger)}
.skipped{color:var(--wf-muted)}
@media(max-width:720px){
 .heading{align-items:flex-start;gap:4px}
 .summary{gap:3px 8px}
 .summary svg{margin-left:auto}
 .totals{order:1;flex-basis:100%}
 .result{grid-template-columns:5em 1fr auto;gap:1px 6px;padding-block:7px}
 .reason{grid-row:2;grid-column:1/3;font-size:12px}
 .result svg{grid-column:3;grid-row:1/3}
}
</style>
