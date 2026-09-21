<script setup>
import { ref, onMounted } from "vue";
import { getBatchExecutionStandards, putBatchExecutionStandards } from "../api";
import { batch } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";

const loading = ref(true);
const saving = ref(false);
const content = ref("");
const pathLabel = ref("control/batch/execution-standards.md");

async function load() {
  loading.value = true;
  try {
    const r = await getBatchExecutionStandards();
    content.value = r.content || "";
    pathLabel.value = r.path || pathLabel.value;
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    await putBatchExecutionStandards(content.value);
    ElMessage.success("已保存 · 下一轮跑批生效（注入系统提示词）");
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="batch.executionStandards.title">
      <p>{{ batch.executionStandards.intro }}</p>
    </ExplainFold>
    <div class="es-page">
      <p class="es-lead">
        所有定时任务（批跑）的执行 Agent 都会在系统提示词里看到下面内容，压缩、续跑后依然有效。
      </p>
      <el-input
        v-model="content"
        type="textarea"
        :rows="18"
        resize="vertical"
        placeholder="在这里编辑任务执行规范（Markdown）…"
      />
      <div class="es-foot">
        <span class="es-path">真源：{{ pathLabel }}</span>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.es-page {
  max-width: 920px;
}
.es-lead {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  margin: 4px 0 12px;
}
.es-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 12px;
}
.es-path {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
