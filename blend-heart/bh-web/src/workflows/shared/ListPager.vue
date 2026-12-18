<script setup>
defineProps({label:String,pageLabel:String,count:Number,page:Number,pages:Number,unit:{type:String,default:'条'}})
defineEmits(['go'])
</script>
<template>
 <nav v-if="pages>1" class="pager wf-row" :aria-label="label">
  <small>共 {{count}} {{unit}}</small>
  <button type="button" class="wf-btn small" :disabled="page===1" @click="$emit('go',page-1)">上一页</button>
  <select :aria-label="pageLabel" class="wf-input" :value="page" @change="$emit('go',Number($event.target.value))">
   <option v-for="n in pages" :key="n" :value="n">第 {{n}} / {{pages}} 页</option>
  </select>
  <button type="button" class="wf-btn small" :disabled="page===pages" @click="$emit('go',page+1)">下一页</button>
 </nav>
</template>
<style scoped>
.pager{justify-content:flex-end;gap:8px;flex-wrap:wrap;border-top:1px solid var(--bh-line);padding:12px 16px}
.pager small{margin-inline-end:auto}
.pager select{width:auto;min-width:0;font-size:13px;padding:5px}
/* Keep all three navigation controls together on narrow screens; text
   may still wrap with zoom or wider labels without hiding a control. */
@media(max-width:480px){.pager{gap:6px;padding-inline:8px}}
</style>
