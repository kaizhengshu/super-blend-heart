<script setup>
import { computed } from "vue";
import { cronHuman } from "../../composables/useBatchTopic.js";

const props = defineProps({
  schedule: { type: String, default: "" },
});

const label = computed(() => {
  const h = cronHuman(props.schedule);
  return h && h !== props.schedule ? `⇒ ${h}` : "";
});
</script>

<template>
  <div v-if="label" class="cron-hint">{{ label }}</div>
</template>
