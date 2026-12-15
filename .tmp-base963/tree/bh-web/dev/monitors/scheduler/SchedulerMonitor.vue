<script setup>
import { onMounted, ref } from "vue";
import { fetchSchedulerSnapshot } from "../../lib/devApi.js";

const loading = ref(true);
const data = ref(null);
const err = ref("");

onMounted(async () => {
  try {
    data.value = await fetchSchedulerSnapshot();
  } catch (e) {
    err.value = e.message || String(e);
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div>
    <h3>Scheduler 监控（占位 · 只读）</h3>
    <p style="font-size: 12px; color: #888">tick / running / orphan 快照 · 不改 control</p>
    <p v-if="loading">加载中…</p>
    <el-alert v-else-if="err" type="error" :closable="false">{{ err }}</el-alert>
    <template v-else>
      <el-descriptions :column="1" border>
        <el-descriptions-item label="heartbeatIntervalMs">
          {{ data?.cfg?.heartbeatIntervalMs ?? "—" }}
        </el-descriptions-item>
        <el-descriptions-item label="heartbeatStaleMs">
          {{ data?.cfg?.heartbeatStaleMs ?? "—" }}
        </el-descriptions-item>
        <el-descriptions-item label="长态 Run 数">
          {{ data?.running?.length ?? 0 }}
        </el-descriptions-item>
      </el-descriptions>
      <pre style="margin-top: 12px; background: #111; color: #9f9; padding: 12px; overflow: auto">{{
        JSON.stringify(data, null, 2)
      }}</pre>
    </template>
  </div>
</template>
