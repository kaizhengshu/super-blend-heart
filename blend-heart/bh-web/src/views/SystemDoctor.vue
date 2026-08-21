<script setup>
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { getConfigDoctor } from "../api";
import { config } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";

const loading = ref(false);
const result = ref(null);

const rows = computed(() => {
  if (!result.value) return [];
  const out = [];
  for (const msg of result.value.oks || []) out.push({ status: "pass", name: msg, message: msg });
  for (const msg of result.value.warns || []) out.push({ status: "warn", name: msg, message: msg });
  for (const msg of result.value.errors || []) out.push({ status: "fail", name: msg, message: msg });
  return out;
});

async function run() {
  loading.value = true;
  try {
    result.value = await getConfigDoctor();
    ElMessage.success(result.value.ok ? "检查通过" : "检查完成（有问题）");
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}

onMounted(run);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="config.doctor.title">
      <p>{{ config.doctor.intro }}</p>
    </ExplainFold>

    <el-button type="primary" style="margin-bottom: 16px" @click="run">Run bh-doctor</el-button>
    <el-table v-if="rows.length" :data="rows" size="small">
      <el-table-column prop="status" label="状态" width="100">
        <template #default="{ row }">
          <el-tag
            :type="row.status === 'pass' ? 'success' : row.status === 'warn' ? 'warning' : 'danger'"
            size="small"
          >
            {{ row.status }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="message" label="说明" min-width="300" />
    </el-table>
  </div>
</template>
