<template>
  <section>
    <div class="page-header">
      <h1>品牌</h1>
      <button class="btn" type="button" :disabled="loading" @click="load">刷新</button>
    </div>
    <div v-if="error" class="error-banner">{{ error }}</div>
    <div class="panel table-wrap">
      <table v-if="rows.length" class="data">
        <thead>
          <tr>
            <th>ID</th>
            <th>名称</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="b in rows" :key="b.id">
            <td>{{ b.id }}</td>
            <td>{{ b.name }}</td>
          </tr>
        </tbody>
      </table>
      <div v-else class="empty">{{ loading ? '加载中…' : '暂无品牌' }}</div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { listBrands, type Brand } from '@/api/product'
import { getErrorMessage } from '@/api/http'

const rows = ref<Brand[]>([])
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    rows.value = await listBrands()
  } catch (e) {
    error.value = getErrorMessage(e)
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>
