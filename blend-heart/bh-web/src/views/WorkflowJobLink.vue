<script setup>
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getRuns } from '../api.js'

const route = useRoute(), router = useRouter()
const error = ref('')
async function locate(id) {
  error.value = ''
  try {
    const { runs } = await getRuns({ jobId:id, all:true })
    if (route.params.id !== id) return
    const flow = runs.find(row => row.jobId === id && row.workflow?.missionId && row.workflow.nodeId)?.workflow
    if (!flow) {
      error.value = '未找到关联的编排跑次，记录可能已清理。'
      return
    }
    await router.replace({ path:'/flows/instances/' + encodeURIComponent(flow.missionId), query:{ node:flow.nodeId } })
  } catch {
    error.value = '暂时无法读取编排记录。'
  }
}
watch(() => route.params.id, locate, { immediate:true })
</script>
<template>
  <el-result v-if="error" icon="warning" :title="error">
    <template #extra>
      <el-button @click="locate(route.params.id)">重新查找</el-button>
      <el-button type="primary" @click="router.push('/flows/instances')">查看编排实例</el-button>
    </template>
  </el-result>
  <p v-else role="status">正在定位所属流程和节点…</p>
</template>
