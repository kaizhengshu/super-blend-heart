<script setup>

import { computed, onMounted, ref, watch } from "vue";

import { useRoute, useRouter } from "vue-router";

import { deleteRun, deleteRuns, getJobs, getRuns, getTopic, getTopics, getWorkTypeTree } from "../api";
import { CopyDocument } from "@element-plus/icons-vue";

import { statusTagType, runStatusLabel } from "../composables/useBatchTopic.js";

import { useWorkTypeFilter } from "../composables/useWorkTypeFilter.js";

import { formatBeijingTime } from "../utils/beijingTime.js";

import { batch } from "../copy/consoleHelp.js";



const route = useRoute();

const router = useRouter();

const loading = ref(true);

const runs = ref([]);
const total = ref(0);
const maintenanceView = computed(() => route.query.view === "maintenance");
const viewQuery = computed(() => maintenanceView.value ? { view: "maintenance" } : {});

function switchHistoryView() {
  selected.value = [];
  router.push({ path: "/batch/runs", query: maintenanceView.value ? {} : { view: "maintenance" } });
}

const jobs = ref([]);

const typeFilter = ref([]);
const workTypes = ref([]);

const topicTitle = ref("");

const recentTopics = ref([]);

const topicInput = ref("");

const selected = ref([]);

function onSelectionChange(rows) {

  selected.value = rows;

}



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

const { workTypeOptions, typeMatches } = useWorkTypeFilter(workTypes);

const filtered = computed(() => {
  let rows = runs.value;
  if (typeFilter.value.length) rows = rows.filter((r) => typeFilter.value.some((type) => typeMatches(jobMap.value.get(r.jobId)?.type || r.type || "other", type)));
  return rows.map((r) => ({
    ...r,
    jobDescription: jobMap.value.get(r.jobId)?.name || "",
  }));
});



async function loadRecentTopics() {

  try {

    const data = await getTopics({ limit: 5, view: 'ordinary' });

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

    const params = { view: maintenanceView.value ? "maintenance" : "ordinary" };

    if (jobFilter.value) params.jobId = jobFilter.value;

    if (topicFilter.value) params.topicId = topicFilter.value;

    if (typeFilter.value.length) params.type = typeFilter.value.join(",");

    const [r, j] = await Promise.all([getRuns(params), getJobs({ includeBase: true })]);

    runs.value = r.runs || [];
    total.value = r.total ?? runs.value.length;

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



function syncFiltersFromRoute() {
  // 通用语义：URL 未指定工作类型则不选 = 全查。
  typeFilter.value = route.query.type ? String(route.query.type).split(",").filter(Boolean) : [];
}

function applyListFilters() {
  const query = { ...route.query };
  delete query.from;
  delete query.until;
  delete query.all;
  delete query.status;
  delete query.q;
  if (typeFilter.value.length) query.type = typeFilter.value.join(",");
  else delete query.type;
  router.push({ path: "/batch/runs", query });
}

function goRun(id) {

  router.push(`/batch/runs/${encodeURIComponent(id)}`);

}

async function copyRunId(id, event) {

  event?.stopPropagation();

  const value = String(id || "");

  if (!value) return;

  try {

    await navigator.clipboard.writeText(value);

    ElMessage.success("执行编号已复制");

  } catch {

    ElMessage.error("复制失败，请检查浏览器剪贴板权限");

  }

}

function onRowClick(row, column) {

  if (column?.type === "selection") return;

  goRun(row.id);

}



function clearFilters() {

  topicInput.value = "";

  // 通用语义：工作类型不选 = 全查。
  typeFilter.value = [];

  router.push({ path: "/batch/runs", query: viewQuery.value });

}

function restoreDefaultFilters() {
  typeFilter.value = [];
  applyListFilters();
}



async function doClear(only) {
  const rows = filtered.value.filter((r) => !only || ["skipped_overlap", "skipped_topic_busy", "skipped_global_busy", "skipped_pack_busy", "no_match"].includes(r.status));
  if (!rows.length) return ElMessage.info("当前列表没有可清空的记录");
  const msg = only
    ? `确定清空当前列表中 ${rows.length} 条“已跳过 / 未匹配”记录？`
    : `确定清空当前列表的 ${rows.length} 条执行历史？此操作不可恢复，不影响其他视图或未展示的记录。`;
  try {
    await ElMessageBox.confirm(msg, "确认", { type: "warning" });
  } catch {
    return;
  }
  try {
    const r = await deleteRuns(rows.map((row) => row.id));
    if (r.removed === rows.length) ElMessage.success(`已清空 ${r.removed} 条记录`);
    else ElMessage.warning(`已清空 ${r.removed}/${rows.length} 条记录，运行中记录保留`);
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

async function removeRun(row) {
  try {
    await ElMessageBox.confirm(
      `确定删除执行记录 ${row.id}？其日志与报告将一并删除，不可恢复。`,
      "删除执行记录",
      { type: "warning" },
    );
  } catch {
    return;
  }
  try {
    await deleteRun(row.id);
    ElMessage.success("已删除");
    await load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function removeMany() {
  const ids = selected.value.map((r) => r.id);
  if (!ids.length) return;
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${ids.length} 条执行记录？其日志与报告将一并删除，不可恢复。`,
      "批量删除",
      { type: "warning" },
    );
  } catch {
    return;
  }
  try {
    const r = await deleteRuns(ids);
    if (r.removed === ids.length) {
      ElMessage.success(`已删除 ${r.removed} 条执行记录`);
    } else {
      const blocked = (r.results || [])
        .filter((x) => !x.ok)
        .map((x) =>
          x.code === "run_active"
            ? `${x.id}（未结束，先取消或等完成）`
            : x.code === "run_not_found"
              ? `${x.id}（不存在）`
              : x.id,
        );
      ElMessage.warning(`已删除 ${r.removed}/${ids.length} 条；未删除：${blocked.join("、")}`);
    }
    await load();
  } catch (e) {
    ElMessage.error(
      e?.status === 404 || e?.body?.error === "not_found"
        ? "批量删除接口不可用：控制台版本过旧，请重启控制台（重新运行 start-bh-web.bat）后重试"
        : e?.message || "删除失败",
    );
  }
}
watch(() => route.query, () => { syncFiltersFromRoute(); load(); }, { deep: true });

onMounted(async () => {
  syncFiltersFromRoute();

  // 最近研发Id 与工作类型树并发拉取，减少进入页面时的串行往返。
  const [, tree] = await Promise.all([
    loadRecentTopics(),
    getWorkTypeTree()
      .then((x) => x.tree || [])
      .catch(() => []),
  ]);

  workTypes.value = tree;
  await load();

});

</script>



<template>

  <div v-loading="loading">

    <p class="list-hint">{{ batch.sessionNamingHint }}</p>
    <div class="bh-page-head history-view-head">
      <div>
        <h2>{{ maintenanceView ? '系统维护执行历史' : '执行历史' }}</h2>
        <p class="list-hint">{{ maintenanceView ? '仅展示系统维护类任务的执行记录' : '仅展示普通任务的执行记录' }} · 已展示 {{ filtered.length }} / {{ total }} 条（最近7天，最多100条）</p>
      </div>
      <div>
        <el-button v-if="!maintenanceView" type="primary" link @click="router.push('/flows/instances')">流程执行记录</el-button>
        <el-button type="primary" plain @click="switchHistoryView">{{ maintenanceView ? '返回普通执行历史' : '系统维护执行历史' }}</el-button>
      </div>
    </div>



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



    <div class="bh-toolbar">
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

      <el-tag v-if="jobFilter" closable @close="router.push({ path: '/batch/runs', query: { ...viewQuery, ...(topicFilter ? { topicId: topicFilter } : {}) } })">

        任务: {{ jobName }}

      </el-tag>

      <el-tag v-if="topicFilter" closable @close="onTopicFilterClear">

        研发Id: {{ topicFilter }}

      </el-tag>

      <el-select v-model="typeFilter" multiple collapse-tags clearable placeholder="工作类型" style="width: 220px">
        <el-option v-for="item in workTypeOptions" :key="item.id" :label="`${'　'.repeat(item.depth)}${item.label}`" :value="item.id" />
      </el-select>
      <el-button type="primary" @click="applyListFilters">查询</el-button>
      <el-button link type="primary" @click="restoreDefaultFilters">清空条件</el-button>

      <el-button v-if="jobFilter || topicFilter" link type="primary" @click="clearFilters">清除筛选</el-button>
      <el-button type="danger" :disabled="!selected.length" @click="removeMany">
        批量删除{{ selected.length ? `（${selected.length}）` : "" }}
      </el-button>
      <el-button type="danger" link @click="clearSkipped">清空当前已跳过记录</el-button>
      <el-button type="danger" link @click="clearAll">清空当前列表</el-button>

    </div>



    <div class="bh-table-wrap">
      <el-table :data="filtered" size="small" @selection-change="onSelectionChange" @row-click="onRowClick">

      <el-table-column type="selection" width="40" />

      <el-table-column :label="batch.runs.colRunId" min-width="210" show-overflow-tooltip>
        <template #default="{ row }">
          <span>{{ row.id }}</span>
          <el-button
            link
            type="primary"
            :icon="CopyDocument"
            title="复制执行编号"
            aria-label="复制执行编号"
            style="margin-left: 4px"
            @click.stop="copyRunId(row.id, $event)"
          />
        </template>
      </el-table-column>

      <el-table-column :label="batch.runs.colJobName" min-width="150" show-overflow-tooltip>
        <template #default="{ row }">{{ row.jobName || row.jobDescription || row.jobId || "—" }}</template>
      </el-table-column>
      <el-table-column prop="topicId" :label="batch.runs.colTopicId" min-width="130" show-overflow-tooltip>

        <template #default="{ row }">{{ row.topicId || "—" }}</template>

      </el-table-column>

      <el-table-column prop="status" :label="batch.runs.colStatus" min-width="96">

        <template #default="{ row }">

          <el-tag :type="statusTagType(row.status)" size="small">{{ statusLabel(row.status) }}</el-tag>

        </template>

      </el-table-column>

      <el-table-column prop="trigger" :label="batch.runs.colTrigger" min-width="84">
        <template #default="{ row }">{{ triggerLabel(row.trigger) }}</template>
      </el-table-column>

      <el-table-column :label="batch.runs.colStarted" min-width="150">
        <template #default="{ row }">{{ formatBeijingTime(row.startedAt) || "—" }}</template>
      </el-table-column>

      <el-table-column :label="batch.runs.colFinished" min-width="150">
        <template #default="{ row }">{{ formatBeijingTime(row.finishedAt) || "—" }}</template>
      </el-table-column>

      <el-table-column label="操作" width="100" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click.stop="goRun(row.id)">详情</el-button>
          <el-button link type="danger" @click.stop="removeRun(row)">删除</el-button>
        </template>
      </el-table-column>

      </el-table>
    </div>

    <el-empty v-if="!loading && !filtered.length" :description="batch.runs.empty" />

  </div>

</template>



<style scoped>
.history-view-head { gap: 12px; flex-wrap: wrap; }

.list-hint {

  margin: 0 0 12px;

  color: var(--el-text-color-secondary);

  font-size: 13px;

}

:deep(.el-table__row) {

  cursor: pointer;

}

</style>
