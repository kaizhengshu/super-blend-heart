<script setup>
import { CircleCheck, CircleClose } from '@element-plus/icons-vue'
defineProps({ items: { type: Array, required: true } })
</script>
<template>
  <div class="checks">
    <p v-for="(item, i) in items" :key="i" class="wf-row" :class="{ failed: !item.ok }">
      <component :is="item.ok ? CircleCheck : CircleClose" class="wf-icon" aria-hidden="true" />
      <span class="wf-flex">{{ item.name }}</span>
      <b>{{ item.ok ? '通过' : '未通过' }}</b>
    </p>
  </div>
</template>
<style scoped>
.checks {
  font-size: 13px;
  display: grid;
  gap: 6px;
}
.checks p {
  color: var(--bh-success);
  align-items: flex-start;
}
.checks .failed {
  color: var(--bh-danger);
}
.checks span {
  color: var(--bh-ink);
}
.checks svg {
  margin-top: 2px;
}
</style>
