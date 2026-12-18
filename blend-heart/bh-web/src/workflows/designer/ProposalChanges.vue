<script setup>
import { computed } from 'vue'
import { proposalDiff } from './proposalDiff.js'
const props = defineProps({ draft: Object, proposal: Object })
const differences = computed(() => proposalDiff(props.draft, props.proposal.template))
</script>
<template>
  <div class="wf-stack differences">
    <p v-if="draft.name !== proposal.template.name">名称 · {{ proposal.template.name }}</p>
    <p v-if="(draft.category || '') !== (proposal.template.category || '')">分类 · {{ proposal.template.category || '已清空' }}</p>
    <p v-if="(draft.description || '') !== (proposal.template.description || '')">
      适用场景 · {{ proposal.template.description || '已清空' }}
    </p>
    <template v-for="change in differences" :key="change.id">
      <details v-if="change.fields.length" class="wf-fold">
        <summary>{{ change.title }} · {{ change.fields.length }} 项调整</summary>
        <div v-for="item in change.fields" :key="item.label" class="comparison">
          <b>{{ item.label }}</b>
          <p class="before">{{ item.before }}</p>
          <p class="after">{{ item.after }}</p>
        </div>
      </details>
      <p v-else class="step">{{ change.title }}</p>
    </template>
    <details v-if="proposal.changes.length && draft.steps.length" class="wf-fold">
      <summary>最近一次调整说明</summary>
      <p v-for="(change, i) in proposal.changes" :key="i">{{ change }}</p>
    </details>
  </div>
</template>
<style scoped>
.differences {
  font-size: 13px;
  gap: 8px;
}
.step {
  padding-left: 9px;
  border-left: 2px solid var(--wf-brand);
}
.comparison {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
  padding: 9px 2px 4px;
}
.comparison p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--bh-surface-raised);
  border-radius: var(--bh-radius-sm);
  padding: 7px 9px;
}
.comparison .before {
  color: var(--wf-muted);
}
.comparison .before:before {
  content: '原 · ';
}
.comparison .after {
  color: var(--wf-accent);
  background: var(--wf-sky);
}
.comparison .after:before {
  content: '改 · ';
}
</style>
