<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getTopic, getJobs, getRuns } from "../api";
import {
  jobForTopic,
  topicShowRunHistory,
  enrollJobDefaults,
  jobScheduleLabel,
} from "../composables/useBatchTopic.js";
import TopicFileTree from "../components/TopicFileTree.vue";
import { packTopicOwnership } from "../composables/packTopicOwnership.js";
import { topic as topicCopy } from "../copy/consoleHelp.js";

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const topic = ref(null);
const jobs = ref([]);
const runs = ref([]);
const fileTreeRef = ref(null);

const enrolledJob = computed(() => jobForTopic(jobs.value, route.params.id));
const ownership = computed(() => packTopicOwnership(topic.value));
const canEnroll = computed(() => !loading.value && topic.value?.id === route.params.id && ownership.value.kind === "ordinary");
let loadVersion = 0;
const showHistory = computed(() => topicShowRunHistory(jobs.value, runs.value, route.params.id));

async function load() {
  const id = route.params.id;
  const version = ++loadVersion;
  loading.value = true;
  if (topic.value?.id !== id) {
    topic.value = null;
    jobs.value = [];
    runs.value = [];
  }
  try {
    const [t, j, r] = await Promise.all([
      getTopic(id),
      getJobs(),
      getRuns({ topicId: id }),
    ]);
    if (version !== loadVersion || route.params.id !== id) return;
    topic.value = {
      ...t,
      // API（enrichTopic）返回 camelCase：contractOk / contractMissing / contractErrors；
      // 兼容历史 snake_case 读取，避免字段名不匹配导致“没问题却误报校验失败”。
      contractOk: !!(t?.contractOk ?? t?.contract_ok),
      contractMissing: (t?.contractMissing ?? t?.contract_missing) === true,
      contractErrors: Array.isArray(t?.contractErrors)
        ? t.contractErrors
        : Array.isArray(t?.contract_errors)
          ? t.contract_errors
          : [],
    };
    jobs.value = j.jobs || [];
    runs.value = r.runs || [];
  } catch (e) {
    if (version !== loadVersion || route.params.id !== id) return;
    ElMessage.error(e.message);
    topic.value = null;
  } finally {
    if (version === loadVersion) loading.value = false;
  }
}

const contractErrorsText = computed(() => {
  const errs = topic.value?.contractErrors || [];
  const parts = errs
    .map((e) => `${e?.code || ""} ${e?.message || ""}`.trim())
    .filter(Boolean);
  return parts.length
    ? parts.join("；")
    : "task-topic.md 存在但契约校验未通过，请核对 task_id / pack_id / system_ids 是否与目录一致。";
});

function goEnroll() {
  if (!canEnroll.value) return;
  router.push({
    path: "/batch/jobs/new",
    query: { enrollTopic: route.params.id },
  });
}

function goViewJob() {
  if (canEnroll.value && enrolledJob.value?.id) {
    router.push(`/batch/jobs/${encodeURIComponent(enrolledJob.value.id)}/edit`);
  }
}

function goRunHistory() {
  router.push({ path: "/batch/runs", query: { topicId: route.params.id } });
}

onMounted(load);
watch(() => route.params.id, load);
</script>

<template>
  <div v-loading="loading" class="topic-detail-page">
    <template v-if="topic">
      <div class="topic-detail-hero">
        <div>
          <h1 class="topic-detail-title">{{ topic.title }}</h1>
          <div class="topic-detail-meta">
            <el-tag size="small" type="info">{{ topic.packId }}</el-tag>
            <span><strong>研发Id</strong> {{ topic.id }}</span>
            <span v-if="topic.updated"><strong>更新</strong> {{ topic.updated }}</span>
          </div>
        </div>
        <div class="topic-hero-actions">
          <el-button @click="router.push('/pack/topics')">← 返回列表</el-button>
          <template v-if="ownership.kind === 'workflow'">
            <el-tag type="info">流程管理</el-tag>
            <RouterLink :to="ownership.target" class="topic-flow-link">查看所属实例</RouterLink>
          </template>
          <el-tag v-else-if="ownership.kind === 'uncertain'" type="warning">归属待核实</el-tag>
          <template v-else-if="enrolledJob">
            <el-tag type="success">已配置续跑</el-tag>
            <span v-if="enrolledJob.schedule" class="cron-hint">{{ jobScheduleLabel(enrolledJob) }}</span>
            <el-button type="primary" plain :disabled="!canEnroll" @click="goViewJob">查看定时</el-button>
          </template>
          <el-button v-else type="primary" :disabled="!canEnroll" @click="goEnroll">加入定时</el-button>
          <el-button v-if="showHistory" plain @click="goRunHistory">本题执行历史</el-button>
        </div>
      </div>

      <el-alert
        v-if="topic.contractOk === false && topic.contractMissing"
        type="warning"
        :closable="false"
        show-icon
        class="callout"
        title="该任务缺少 task-topic.md（未开题）"
        description="目录可能是提示词任务误落 Pack 产物根的残留：无法续跑、无法写进度。若是误落产物请删除目录；若是真需求请先开题（/bh-start-topic 或 bh-topic-init）。"
      />

      <el-alert
        v-if="topic.contractOk === false && !topic.contractMissing"
        type="warning"
        :closable="false"
        show-icon
        class="callout"
        title="task-topic.md 存在但契约校验未通过"
        :description="contractErrorsText"
      />

      <el-alert type="info" :closable="false" show-icon class="callout">
        续跑账本位于 <strong>topic-progress.md</strong> — Agent 续跑时读取 summary / next / native_hint。文件内容如需修改请点击左侧文件后的「大窗查看编辑」在新窗口进行编辑预览。
        {{ topicCopy.detail.ssot }}
      </el-alert>

      <el-card shadow="never" class="topic-files-card">
        <TopicFileTree ref="fileTreeRef" :topic-id="topic.id" :topic-dir="topic.dir || ''" @saved="load" />
      </el-card>
    </template>
    <el-empty v-else-if="!loading" description="未找到研发任务" />
  </div>
</template>

<style scoped>
.topic-detail-page { width: 100%; max-width: none; margin: 0; padding: 0 24px 24px; box-sizing: border-box; }
.topic-detail-hero {
  display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px; margin-bottom: 12px;
}
.topic-detail-title { margin: 0 0 8px; font-size: 22px; font-weight: 600; }
.topic-detail-meta { display: flex; flex-wrap: wrap; gap: 12px; font-size: 13px; color: #666; }
.topic-hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.topic-flow-link { display:inline-flex;align-items:center;min-height:32px;color:var(--el-color-primary);text-decoration:underline;text-underline-offset:3px;font-size:14px;white-space:nowrap; }
.topic-flow-link:focus-visible { outline:2px solid var(--el-color-primary);outline-offset:3px;border-radius:4px; }
.cron-hint { font-size: 12px; color: #888; }
.callout { margin-bottom: 16px; }
.topic-files-card :deep(.el-card__body) { padding: 12px; }
</style>
