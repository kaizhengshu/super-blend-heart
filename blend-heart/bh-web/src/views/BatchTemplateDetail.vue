<script setup>
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getBatchTemplates } from "../api";
import { cronHuman } from "../composables/useBatchTopic.js";
import { batch } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const tpl = ref(null);

const isCustom = computed(() => tpl.value?.source === "custom");

async function load() {
  loading.value = true;
  try {
    const data = await getBatchTemplates();
    const id = route.params.id;
    tpl.value =
      data.platform?.find((t) => t.id === id) ||
      data.custom?.find((t) => t.id === id) ||
      null;
  } finally {
    loading.value = false;
  }
}

function createJob() {
  router.push({ path: "/batch/jobs/new", query: { fromTemplate: route.params.id } });
}

function kindLabel(kind) {
  return kind === "prompt" ? "提示词任务" : "Pack 任务";
}

function sessionLabel(mode) {
  return mode === "bind" ? "绑定 Session" : "每次新建";
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <el-button link type="primary" @click="router.push('/batch/templates')">← 任务模板</el-button>
    <template v-if="tpl">
      <ExplainFold :title="batch.templateDetail.title">
        <p>{{ isCustom ? batch.templateDetail.custom : batch.templateDetail.platform }}</p>
      </ExplainFold>

      <h2 style="margin: 12px 0">{{ tpl.name }}</h2>
      <p v-if="tpl.desc" style="color: #666; font-size: 13px; margin: 0 0 12px">{{ tpl.desc }}</p>

      <el-descriptions :column="2" border>
        <el-descriptions-item label="ID">{{ tpl.id }}</el-descriptions-item>
        <el-descriptions-item label="来源">{{ tpl.source === "custom" ? "自定义" : "底座" }}</el-descriptions-item>
        <el-descriptions-item label="类型">{{ kindLabel(tpl.kind) }}</el-descriptions-item>
        <el-descriptions-item label="Pack">{{ tpl.packId || "—" }}</el-descriptions-item>
        <el-descriptions-item label="Agent">{{ tpl.agentId || tpl.agent || "—" }}</el-descriptions-item>
        <el-descriptions-item label="Cron">
          {{ tpl.schedule || "—" }}
          <span v-if="tpl.schedule" class="cron-hint">{{ cronHuman(tpl.schedule) }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="重试">{{ tpl.maxRetries ?? 3 }}</el-descriptions-item>
        <el-descriptions-item label="超时">{{ tpl.timeoutMs ?? "无限制" }}</el-descriptions-item>
        <el-descriptions-item label="会话">{{ sessionLabel(tpl.sessionMode) }}</el-descriptions-item>
        <el-descriptions-item label="续跑">{{ tpl.continue ? "是" : "否" }}</el-descriptions-item>
        <el-descriptions-item label="SkillPaths" :span="2">
          {{ (tpl.skillPaths || []).join(", ") || "—" }}
        </el-descriptions-item>
        <el-descriptions-item label="提示词" :span="2">
          <pre style="white-space: pre-wrap; margin: 0">{{ tpl.prompt }}</pre>
        </el-descriptions-item>
      </el-descriptions>
      <div style="margin-top: 16px">
        <el-button type="primary" @click="createJob">从此模板创建任务</el-button>
        <el-button v-if="isCustom" @click="router.push(`/batch/templates/${tpl.id}/edit`)">编辑</el-button>
      </div>
    </template>
    <el-empty v-else-if="!loading" description="模板不存在" />
  </div>
</template>
