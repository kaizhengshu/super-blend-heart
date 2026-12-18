<script setup>
import { computed, ref, watch } from 'vue'
const props = defineProps({ label: String, hint: String })
const value = defineModel({ type: Array })
const text = ref((value.value || []).join('\n'))
const parsed = computed(() => [
  ...new Set(
    text.value
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean),
  ),
])
watch(text, () => {
  value.value = parsed.value
})
watch(value, (next) => {
  if (JSON.stringify(next || []) !== JSON.stringify(parsed.value)) text.value = (next || []).join('\n')
})
</script>
<template>
  <label class="wf-field"
    >{{ label }}
    <textarea
      class="wf-input"
      v-model="text"
      rows="2"
      :placeholder="hint"
      :aria-label="label"
    ></textarea>
    <small>每行一项，重复项自动合并。</small>
  </label>
</template>
