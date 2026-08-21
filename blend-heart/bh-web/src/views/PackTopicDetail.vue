<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { getTopic, getJobs, getRuns } from "../api";
import {
  jobForTopic,
  topicShowRunHistory,
  enrollJobDefaults,
  cronHint,
} from "../composables/useBatchTopic.js";
import TopicFileTree from "../components/TopicFileTree.vue";
import { topic as topicCopy } from "../copy/consoleHelp.js";

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const topic = ref(null);
const jobs = ref([]);
const runs = ref([]);
const fileTreeRef = ref(null);

const enrolledJob = computed(() => jobForTopic(jobs.value, route.params.id));
const showHistory = computed(() => topicShowRunHistory(jobs.value, runs.value, route.params.id));

async function load() {
  loading.value = true;
  try {
    const [t, j, r] = await Promise.all([
      getTopic(route.params.id),
      getJobs(),
      getRuns({ topicId: route.params.id }),
    ]);
    topic.value = t;
    jobs.value = j.jobs || [];
    runs.value = r.runs || [];
  } catch (e) {
    ElMessage.error(e.message);
    topic.value = null;
  } finally {
    loading.value = false;
  }
}

function goEnroll() {
  router.push({
    path: "/batch/jobs/new",
    query: { enrollTopic: route.params.id },
  });
}

function goViewJob() {
  if (enrolledJob.value?.id) {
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
          <template v-if="enrolledJob">
            <el-tag type="success">已配置续跑</el-tag>
            <span v-if="enrolledJob.schedule" class="cron-hint">{{ cronHint(enrolledJob.schedule) }}</span>
            <el-button type="primary" plain @click="goViewJob">查看定时</el-button>
          </template>
          <el-button v-else type="primary" @click="goEnroll">加入定时</el-button>
          <el-button v-if="showHistory" plain @click="goRunHistory">本题执行历史</el-button>
        </div>
      </div>

      <el-alert type="info" :closable="false" show-icon class="callout">
        续跑账本位于 <strong>topic-progress.md</strong> — Agent 续跑时读取 summary / next / native_hint。可在下方预览区直接编辑。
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
.topic-detail-page { max-width: 1120px; margin: 0 auto; }
.topic-detail-hero {
  display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px; margin-bottom: 12px;
}
.topic-detail-title { margin: 0 0 8px; font-size: 22px; font-weight: 600; }
.topic-detail-meta { display: flex; flex-wrap: wrap; gap: 12px; font-size: 13px; color: #666; }
.topic-hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.cron-hint { font-size: 12px; color: #888; }
.callout { margin-bottom: 16px; }
.topic-files-card :deep(.el-card__body) { padding: 12px; }
</style>
