<script setup>
defineProps({latest:Object, busy:Boolean, label:{type:String,default:'已保存版本'}})
defineEmits(['compare','useVersion'])
</script>
<template>
 <section class="document-conflict" aria-label="版本冲突">
  <div class="conflict-actions">
   <strong role="status">{{latest?'请先核对新版，再继续保存。':'文件已有新版，你的修改保留在编辑区。'}}</strong>
   <button type="button" class="conflict-button" :disabled="busy" @click="$emit('compare')">{{busy?'正在读取…':latest?'检查是否还有更新':'对照最新版本'}}</button>
  </div>
  <div v-if="latest" class="comparison">
   <details open>
    <summary>{{label}}（只读）</summary>
    <pre tabindex="0">{{latest.content}}</pre>
   </details>
   <p>请在编辑区合并要保留的内容。确认后，下次保存会以此版本为基准；若文件再次变化，仍会拦截。</p>
   <button type="button" class="conflict-button" :disabled="busy" @click="$emit('useVersion')">已核对，继续编辑</button>
  </div>
 </section>
</template>
<style scoped>
.document-conflict{flex:none;margin:6px 12px 0;padding:8px 10px;color:#6e490e;background:#fff8e9;border:1px solid #eed69d;border-radius:7px;font-size:13px;max-height:38dvh;overflow:auto}
.conflict-actions{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px 12px}
.conflict-button{font:inherit;border:1px solid #bb9653;border-radius:5px;background:#fffdf9;color:#68430a;padding:3px 7px;cursor:pointer}
.conflict-button:disabled{opacity:.65;cursor:wait}
.comparison p{margin:5px 0}.comparison pre{max-height:18dvh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0;background:white;padding:6px;border:1px solid #eed69d}
</style>
