<script setup>
import FlowDialog from '../shared/FlowDialog.vue'
defineEmits(['decide'])
</script>
<template>
  <FlowDialog title="放弃未保存的更改？" @close="$emit('decide', false)">
    <p>离开后，本次调整不会保存。已发布的版本保持不变。</p>
    <template #footer>
      <button type="button" class="wf-btn" @click="$emit('decide', false)">继续编辑</button>
      <button type="button" class="wf-btn danger" @click="$emit('decide', true)">放弃更改</button>
    </template>
  </FlowDialog>
</template>
