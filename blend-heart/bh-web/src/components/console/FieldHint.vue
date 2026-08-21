<script setup>
defineProps({
  html: { type: String, default: "" },
});
</script>

<template>
  <div v-if="html || $slots.default" class="field-hint">
    <div v-if="html" class="field-hint-body" v-html="html" />
    <slot v-else />
  </div>
</template>
