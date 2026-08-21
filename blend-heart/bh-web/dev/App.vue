<script setup>
import { RouterView } from "vue-router";
</script>

<template>
  <div style="padding: 16px; font-family: system-ui, sans-serif">
    <header style="margin-bottom: 16px">
      <strong>blend-heart 开发者中心</strong>
      <span style="margin-left: 8px; color: #888; font-size: 12px">只读旁路 · 不影响跑批</span>
    </header>
    <RouterView />
  </div>
</template>
