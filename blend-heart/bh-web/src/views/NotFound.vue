<template>
  <div class="not-found">
    <div class="not-found__code">404</div>
    <p class="not-found__text">页面不存在或已移动</p>
    <el-button type="primary" @click="router.push('/pack/topics')">返回研发任务</el-button>
  </div>
</template>

<script setup>
import { useRouter } from "vue-router";

const router = useRouter();
</script>

<style scoped>
.not-found {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 60vh;
  gap: 12px;
}
.not-found__code {
  font-size: 64px;
  font-weight: 700;
  color: var(--el-color-primary);
  line-height: 1;
}
.not-found__text {
  color: var(--el-text-color-secondary);
  margin: 0;
}
</style>
