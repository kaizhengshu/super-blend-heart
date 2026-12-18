<script setup>
import { computed, onUnmounted, ref } from "vue";
import { renderSafeMarkdownBlocks } from "./safeMarkdown.js";
const props = defineProps({ text: { type: String, default: "" }, streaming: Boolean });
let previous = [];
const renderedBlocks = computed(() => {
  const next = renderSafeMarkdownBlocks(props.text, previous);
  previous = next;
  return next;
});
const copyStatus = ref('');
let copyTimer;
async function copyCode(event) {
  const button = event.target.closest?.('[data-copy-code]');
  if (!button || !event.currentTarget.contains(button)) return;
  const code = button.closest('.rr-code-block')?.querySelector('code');
  if (!code) return;
  clearTimeout(copyTimer);
  try { await navigator.clipboard.writeText(code.textContent); copyStatus.value = '代码已复制'; button.textContent = '已复制'; }
  catch { copyStatus.value = '复制未完成，请选中代码复制'; button.textContent = '复制失败'; }
  copyTimer = setTimeout(() => { copyStatus.value = ''; if (button.isConnected) button.textContent = '复制代码'; }, 1800);
}
onUnmounted(() => clearTimeout(copyTimer));
</script>
<template>
  <div class="rr-markdown" @click="copyCode">
    <div v-for="(block, index) in renderedBlocks" :key="index" class="rr-markdown-block" v-html="block.html" />
    <span v-if="copyStatus" class="rr-code-copy-status" role="status">{{ copyStatus }}</span>
  </div>
</template>
<style scoped>
.rr-markdown { font-size: 14px; line-height: 1.8; overflow-wrap: anywhere; color: inherit; }
.rr-markdown-block + .rr-markdown-block { margin-top: .65em; }
.rr-markdown :deep(p) { margin: .35em 0; }
.rr-markdown :deep(p:first-child) { margin-top: 0; }
.rr-markdown :deep(p:last-child) { margin-bottom: 0; }
.rr-markdown :deep(h1), .rr-markdown :deep(h2), .rr-markdown :deep(h3), .rr-markdown :deep(h4) { font-size: 1.08em; font-weight: 650; line-height: 1.5; margin: .9em 0 .4em; }
.rr-markdown :deep(ul), .rr-markdown :deep(ol) { padding-left: 1.4em; margin: .4em 0; }
.rr-markdown :deep(li) { margin: .15em 0; }
.rr-markdown :deep(.rr-code-block) { border: 1px solid #dce5de; border-radius: 9px; overflow: hidden; margin: .8em 0; background: #f6f8f6; }
.rr-markdown :deep(.rr-code-head) { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 7px 12px; border-bottom: 1px solid #e2e9e3; color: #596b61; background: #edf2ee; font-size: 11px; line-height: 1.5; }
.rr-markdown :deep(.rr-code-head button) { border: 0; padding: 2px 0; background: transparent; color: inherit; cursor: pointer; font: inherit; }
.rr-markdown :deep(.rr-code-head button:hover) { color: var(--bh-cyan-deep, #277969); text-decoration: underline; }
.rr-markdown :deep(.rr-code-head button:focus-visible) { outline: 2px solid var(--bh-cyan-deep, #277969); outline-offset: 3px; }
.rr-markdown :deep(pre) { color: #263c31; padding: 12px 14px; overflow-x: auto; white-space: pre; font-size: 12px; line-height: 1.7; margin: 0; tab-size: 2; }
.rr-markdown :deep(code) { font-family: Consolas, "SFMono-Regular", monospace; font-size: .9em; padding: .12em .3em; background: #eaf0e9; border-radius: 4px; }
.rr-markdown :deep(pre code) { background: transparent; padding: 0; }
.rr-code-copy-status { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.rr-markdown :deep(a) { color: var(--bh-cyan, #277969); text-underline-offset: 3px; }
.rr-markdown :deep(blockquote) { border-left: 3px solid #a9c5ac; color: #778675; padding-left: 12px; margin: .7em 0; }
.rr-markdown :deep(table) { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; margin: .7em 0; font-size: 12px; }
.rr-markdown :deep(td), .rr-markdown :deep(th) { border: 1px solid #dce4d9; padding: 7px 10px; text-align: left; }
.rr-markdown :deep(th) { background: #f0f4ec; }
.rr-markdown :deep(hr) { border: 0; border-top: 1px solid #e2e9df; margin: 1em 0; }
</style>
