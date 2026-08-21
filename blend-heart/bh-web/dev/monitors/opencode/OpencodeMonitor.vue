<script setup>
import { onMounted, ref } from "vue";
import { fetchOpencodeSnapshot } from "../../lib/devApi.js";

const loading = ref(true);
const data = ref(null);
const err = ref("");

onMounted(async () => {
  try {
    data.value = await fetchOpencodeSnapshot();
  } catch (e) {
    err.value = e.message || String(e);
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div>
    <h3>OpenCode 托管（占位 · 只读）</h3>
    <p style="font-size: 12px; color: #888">probe managed serve · 关窗不影响 heartbeat</p>
    <p v-if="loading">加载中…</p>
    <el-alert v-else-if="err" type="error" :closable="false">{{ err }}</el-alert>
    <template v-else>
      <el-descriptions :column="1" border>
        <el-descriptions-item label="url">{{ data?.url || "—" }}</el-descriptions-item>
        <el-descriptions-item label="probe.ok">{{ String(data?.probe?.ok) }}</el-descriptions-item>
      </el-descriptions>
      <pre style="margin-top: 12px; background: #111; color: #9f9; padding: 12px; overflow: auto">{{
        JSON.stringify(data, null, 2)
      }}</pre>
    </template>
  </div>
</template>
