<script setup>
import { computed } from 'vue'
import FlowDialog from '../shared/FlowDialog.vue'
import ReviewChecks from './ReviewChecks.vue'
import { publishable } from './examination.js'
import { sourceOf } from '../present.js'
const props = defineProps({
  original: Object,
  report: Object,
  restore: String,
  allowed: Boolean,
  busy: Boolean,
  error: String,
})
defineEmits(['publish', 'cancel'])
const fields = { prompt: '节点指令', expected: '预期产物', acceptance: '验收条件' }
const updates = computed(() =>
  Object.keys(fields).filter((k) => props.original[k] !== props.report.candidate[k]),
)
const ready = computed(
  () => publishable(props.report, props.allowed) && updates.value.length && !props.error,
)
</script>
<template>
  <FlowDialog
    :title="restore ? '核对恢复版本' : '核对发布内容'"
    wide
    :busy="busy"
    @close="$emit('cancel')"
  >
    <div class="wf-stack">
      <div class="wf-row">
        <h3>{{ original.name }}</h3>
        <small>v{{ original.version }} → v{{ report.candidate.version }}</small>
        <small v-if="restore">恢复 v{{ restore }} 的执行内容，保留历史版本</small>
      </div>
      <p v-if="error" class="wf-note bad" role="alert">{{ error }}</p>
      <p v-else-if="!updates.length" class="wf-note warn" role="alert">
        候选内容与当前版本一致，无需发布。
      </p>
      <div class="columns">
        <div class="wf-stack">
          <h4>内容变化</h4>
          <div v-for="key in updates" :key="key" class="wf-stack diff">
            <b>{{ fields[key] }}</b>
            <p class="before"><small>当前版本</small>{{ original[key] || '未填写' }}</p>
            <p class="after"><small>发布后</small>{{ report.candidate[key] || '未填写' }}</p>
          </div>
        </div>
        <div class="wf-stack">
          <h4>隔离验证</h4>
          <ReviewChecks :items="report.tests" />
          <h4>引用模板 · {{ report.affected.length }}</h4>
          <p class="wf-note info">
            新发起的流程将使用 v{{ report.candidate.version }}。已发起的流程与失败重试沿用原版本。
          </p>
          <small v-if="!report.affected.length">当前没有模板引用此节点。</small>
          <div class="wf-row" v-for="t in report.affected" :key="t.source + t.id">
            <span>{{ t.name }}</span
            ><small>{{ sourceOf(t) }}</small>
          </div>
        </div>
      </div>
    </div>
    <template #footer>
      <button type="button" class="wf-btn" :disabled="busy" @click="$emit('cancel')">返回编辑</button>
      <button type="button" class="wf-btn primary" :disabled="!ready || busy" @click="$emit('publish')">
        {{ busy ? '发布中…' : '确认发布 v' + report.candidate.version }}
      </button>
    </template>
  </FlowDialog>
</template>
<style scoped>
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
.diff {
  gap: 7px;
  font-size: 13px;
}
.diff p {
  padding: 9px 12px;
  border-radius: var(--bh-radius-sm);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.diff small {
  display: block;
  font-weight: 600;
  margin-bottom: 3px;
}
.before {
  background: var(--bh-surface-raised);
  color: var(--wf-muted);
}
.after {
  background: var(--wf-sky);
  color: var(--wf-accent);
}
@media (max-width: 720px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
