<script setup>
defineProps({
  title: { type: String, required: true },
  summary: { type: String, default: "" },
  open: { type: Boolean, default: false },
});
</script>

<template>
  <details class="explain-fold" :open="open">
    <summary>
      <span class="explain-summary">{{ summary || title }}</span>
      <span class="explain-toggle" aria-hidden="true"></span>
    </summary>
    <div class="explain-body">
      <slot />
    </div>
  </details>
</template>
