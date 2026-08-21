<script setup>

import { computed, onMounted, ref, watch } from "vue";

import { useRoute, useRouter } from "vue-router";

import { clearRuns, getJobs, getRuns, getTopic, getTopics } from "../api";
import { ElMessage, ElMessageBox } from "element-plus";

import { statusTagType, runStatusLabel } from "../composables/useBatchTopic.js";

import { formatBeijingTime } from "../utils/beijingTime.js";

import { batch } from "../copy/consoleHelp.js";

import ExplainFold from "../components/console/ExplainFold.vue";



const route = useRoute();

const router = useRouter();

const loading = ref(true);

const runs = ref([]);

const jobs = ref([]);

const statusFilter = ref("");

const topicTitle = ref("");

const recentTopics = ref([]);

const topicInput = ref("");



const jobFilter = computed(() => route.query.jobId || "");

const topicFilter = computed(() => route.query.topicId || "");



const jobName = computed(() => jobs.value.find((x) => x.id === jobFilter.value)?.name || jobFilter.value);

function triggerLabel(v) {
  if (v === "cron") return batch.runs.triggerCron;
  if (v === "manual") return batch.runs.triggerManual;
  return v || "—";
}

function statusLabel(v) {
  return runStatusLabel(v, batch);
}

const jobMap = computed(() => new Map(jobs.value.map((j) => [j.id, j])));

const filtered = computed(() => {
  let rows = runs.value;
  if (statusFilter.value) rows = rows.filter((r) => r.status === statusFilter.value);
  return rows.map((r) => ({
    ...r,
    jobDescription: jobMap.value.get(r.jobId)?.name || "",
  }));
});



async function loadRecentTopics() {

  try {

    const data = await getTopics({ limit: 5 });

    recentTopics.value = data.topics || [];

  } catch {

    recentTopics.value = [];

  }

}



function queryTopicSuggestions(queryString, cb) {

  const q = queryString.trim().toLowerCase();

  const fromRuns = [...new Set(runs.value.map((r) => String(r.topicId || "").trim()).filter(Boolean))];

  const merged = new Map();

  for (const t of recentTopics.value) {

    merged.set(t.id, { value: t.id, label: t.title ? `${t.id} · ${t.title}` : t.id });

  }

  for (const id of fromRuns) {

    if (!merged.has(id)) merged.set(id, { value: id, label: id });

  }

  const list = [...merged.values()].filter((item) => {

    if (!q) return true;

    return item.value.toLowerCase().includes(q) || item.label.toLowerCase().includes(q);

  });

  cb(list);

}



function applyTopicFilter(id) {

  const tid = String(id ?? topicInput.value ?? "").trim();

  const query = { ...route.query };

  if (tid) query.topicId = tid;

  else delete query.topicId;

  router.push({ path: "/batch/runs", query });

}



function onTopicFilterSelect(item) {

  if (item?.value) topicInput.value = item.value;

  applyTopicFilter(item?.value);

}



function onTopicFilterClear() {

  topicInput.value = "";

  const query = { ...route.query };

  delete query.topicId;

  router.push({ path: "/batch/runs", query });

}



function onTopicFilterBlur() {

  const tid = topicInput.value.trim();

  const current = String(route.query.topicId || "").trim();

  if (tid === current) return;

  applyTopicFilter(tid);

}



async function load() {

  loading.value = true;

  try {

    const params = {};

    if (jobFilter.value) params.jobId = jobFilter.value;

    if (topicFilter.value) params.topicId = topicFilter.value;

    const [r, j] = await Promise.all([getRuns(params), getJobs()]);

    runs.value = r.runs || [];

    jobs.value = j.jobs || [];

    topicInput.value = topicFilter.value;

    if (topicFilter.value) {

      try {

        const t = await getTopic(topicFilter.value);

        topicTitle.value = t.title || topicFilter.value;

      } catch {

        topicTitle.value = topicFilter.value;

      }

    } else {

      topicTitle.value = "";

    }

  } finally {

    loading.value = false;

  }

}



function goRun(id) {

  router.push(`/batch/runs/${encodeURIComponent(id)}`);

}



function clearFilters() {

  topicInput.value = "";

  router.push("/batch/runs");

}



async function doClear(only) {
  const msg = only
    ? "确定清空所有“已跳过 / 未匹配”的无效记录？"
    : "确定清空全部执行历史？此操作不可恢复。";
  try {
    await ElMessageBox.confirm(msg, "确认", { type: "warning" });
  } catch {
    return;
  }
  try {
    const r = await clearRuns(only);
    ElMessage.success(only ? `已清空 ${r.removed} 条无效记录` : "执行历史已清空");
    await load();
  } catch (err) {
    ElMessage.error(err?.message || "清空失败");
  }
}

function clearAll() {
  return doClear();
}

function clearSkipped() {
  return doClear("skipped");
}
watch(() => [route.query.jobId, route.query.topicId], load);

onMounted(async () => {

  await loadRecentTopics();

  await load();

});

</script>



<template>

  <div v-loading="loading">

    <ExplainFold :title="batch.runs.title">

      <p>{{ batch.runs.intro }}</p>

    </ExplainFold>



    <el-alert

      v-if="topicFilter"

      type="info"

      :closable="false"

      show-icon

      style="margin-bottom: 12px"

    >

      {{ batch.runs.filterTopic(topicTitle || topicFilter, filtered.length) }}

      <el-button link type="primary" style="margin-left: 8px" @click="clearFilters">查看全部 →</el-button>

    </el-alert>

    <el-alert

      v-else-if="jobFilter"

      type="info"

      :closable="false"

      show-icon

      style="margin-bottom: 12px"

    >

      {{ batch.runs.filterJob(jobName, filtered.length) }}

      <el-button link type="primary" style="margin-left: 8px" @click="clearFilters">查看全部 →</el-button>

    </el-alert>



    <div style="display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 16px">

      <span style="font-size: 13px; color: var(--el-text-color-secondary); white-space: nowrap">研发Id</span>

      <el-autocomplete

        v-model="topicInput"

        :fetch-suggestions="queryTopicSuggestions"

        :placeholder="batch.runs.topicFilterPlaceholder"

        :trigger-on-focus="true"

        clearable

        style="width: min(320px, 100%)"

        value-key="value"

        @select="onTopicFilterSelect"

        @clear="onTopicFilterClear"

        @blur="onTopicFilterBlur"

      >

        <template #default="{ item }">

          <span>{{ item.label || item.value }}</span>

        </template>

      </el-autocomplete>

      <el-tag v-if="jobFilter" closable @close="router.push({ path: '/batch/runs', query: topicFilter ? { topicId: topicFilter } : {} })">

        任务: {{ jobName }}

      </el-tag>

      <el-tag v-if="topicFilter" closable @close="onTopicFilterClear">

        研发Id: {{ topicFilter }}

      </el-tag>

      <el-select v-model="statusFilter" clearable placeholder="状态" style="width: 160px">
        <el-option label="运行中" value="running" />
        <el-option label="排队中" value="queued" />
        <el-option label="成功" value="success" />
        <el-option label="失败" value="failed" />
        <el-option label="超时" value="timeout" />
        <el-option label="已取消" value="cancelled" />
        <el-option label="未完成" value="incomplete" />
        <el-option label="待融融验收" value="pending_supervisor" />
        <el-option label="待你确认" value="needs_user" />
        <el-option label="验收未通过" value="supervisor_rejected" />
        <el-option label="验收轮次用尽" value="supervisor_exhausted" />
        <el-option label="已跳过（重复执行）" value="skipped_overlap" />
        <el-option label="已跳过（题目占用）" value="skipped_topic_busy" />
        <el-option label="已跳过（全局繁忙）" value="skipped_global_busy" />
        <el-option label="已跳过（Pack 占用）" value="skipped_pack_busy" />
        <el-option label="未匹配题目" value="no_match" />
      </el-select>

      <el-button v-if="jobFilter || topicFilter" link type="primary" @click="clearFilters">清除筛选</el-button>
      <el-button type="danger" link @click="clearSkipped">清空已跳过记录</el-button>
      <el-button type="danger" link @click="clearAll">清空执行历史</el-button>

    </div>



    <el-table :data="filtered" size="small" @row-click="(row) => goRun(row.id)">

      <el-table-column prop="id" :label="batch.runs.colRunId" min-width="200" />

      <el-table-column :label="batch.runs.colJobName" min-width="160" show-overflow-tooltip>
        <template #default="{ row }">{{ row.jobDescription || row.jobId || "—" }}</template>
      </el-table-column>
      <el-table-column prop="topicId" :label="batch.runs.colTopicId" min-width="200">

        <template #default="{ row }">{{ row.topicId || "—" }}</template>

      </el-table-column>

      <el-table-column prop="status" :label="batch.runs.colStatus" width="120">

        <template #default="{ row }">

          <el-tag :type="statusTagType(row.status)" size="small">{{ statusLabel(row.status) }}</el-tag>

        </template>

      </el-table-column>

      <el-table-column prop="trigger" :label="batch.runs.colTrigger" width="90">
        <template #default="{ row }">{{ triggerLabel(row.trigger) }}</template>
      </el-table-column>

      <el-table-column :label="batch.runs.colStarted" min-width="170">
        <template #default="{ row }">{{ formatBeijingTime(row.startedAt) || "—" }}</template>
      </el-table-column>

    </el-table>

    <el-empty v-if="!loading && !filtered.length" :description="batch.runs.empty" />

  </div>

</template>



<style scoped>

:deep(.el-table__row) {

  cursor: pointer;

}

</style>

