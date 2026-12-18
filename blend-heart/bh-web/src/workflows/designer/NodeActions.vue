<script setup>
import { ArrowUp, ArrowDown, DocumentCopy, Delete, Plus, Connection } from '@element-plus/icons-vue'
defineProps({ cursor: Object, count: Number })
defineEmits(['change', 'pick', 'remove'])
</script>
<template>
  <div class="wf-stack structure-actions">
    <div class="wf-row">
      <button type="button" class="wf-btn small" @click="$emit('pick', 'after')">
        <Plus />后面加一步
      </button>
      <button
        v-if="!cursor.pair && !cursor.node.loop"
        type="button"
        class="wf-btn small"
        @click="$emit('pick', 'branch')"
      >
        <Connection />增加并行分支
      </button>
      <button
        v-if="cursor.step.nodes.length > 1"
        type="button"
        class="wf-btn small"
        @click="$emit('change', 'split')"
      >
        拆为下一步
      </button>
    </div>
    <div class="wf-row">
      <span class="wf-flex">{{
        cursor.pair ? '整组修复与验收' : cursor.step.nodes.length > 1 ? '整组并行步骤' : '当前步骤'
      }}</span>
      <button
        type="button"
        class="wf-btn small icon"
        title="上移步骤"
        aria-label="上移步骤"
        :disabled="cursor.start === 0"
        @click="$emit('change', 'up')"
      >
        <ArrowUp />
      </button>
      <button
        type="button"
        class="wf-btn small icon"
        title="下移步骤"
        aria-label="下移步骤"
        :disabled="cursor.end === count - 1"
        @click="$emit('change', 'down')"
      >
        <ArrowDown />
      </button>
      <button
        type="button"
        class="wf-btn small icon"
        title="复制步骤"
        aria-label="复制步骤"
        @click="$emit('change', 'duplicate')"
      >
        <DocumentCopy />
      </button>
      <button
        type="button"
        class="wf-btn small icon"
        :title="cursor.pair ? '删除修复与验收' : '删除此节点'"
        aria-label="删除此节点"
        @click="$emit('remove')"
      >
        <Delete />
      </button>
    </div>
  </div>
</template>
<style scoped>
.structure-actions {
  font-size: 12px;
  color: var(--wf-muted);
  gap: 8px;
  border-bottom: 1px solid var(--bh-line);
  padding-bottom: 11px;
}
</style>
