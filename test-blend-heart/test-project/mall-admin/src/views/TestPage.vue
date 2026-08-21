<template>
  <section>
    <div class="page-header">
      <h1>连通性测试</h1>
      <button class="btn" type="button" :disabled="loading" @click="run">测试</button>
    </div>
    <div v-if="error" class="error-banner">{{ error }}</div>
    <div class="panel">
      <div v-if="status" class="ok">状态：{{ status.status }}</div>
      <div v-else class="empty">{{ loading ? '请求中…' : '点击「测试」发起连通检查' }}</div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { checkHealth, type HealthStatus } from '@/api/test'
import { getErrorMessage } from '@/api/http'

const status = ref<HealthStatus | null>(null)
const loading = ref(false)
const error = ref('')

async function run() {
  loading.value = true
  error.value = ''
  try {
    status.value = await checkHealth()
  } catch (e) {
    status.value = null
    error.value = getErrorMessage(e)
  } finally {
    loading.value = false
  }
}
</script>
