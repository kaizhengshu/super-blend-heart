<script setup>
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import { deleteTopics, getTopics, getJobs, getRuns, getBatchPacks } from "../api";
import { topicTimerStatus } from "../composables/useBatchTopic.js";
import { topic as topicCopy } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";

const router = useRouter();
const loading = ref(true);
const loadError = ref("");
const topics = ref([]);
const jobs = ref([]);
const runs = ref([]);
const packs = ref([]);
const query = ref("");
const packFilter = ref("");
const selected = ref([]);

const rows = computed(() =>
  topics.value.map((t) => ({
    ...t,
    timer: topicTimerStatus(t, jobs.value, runs.value),
  })),
);

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    const t = await getTopics({
      limit: 50,
      q: query.value || undefined,
      pack: packFilter.value || undefined,
    });
    topics.value = t.topics || [];
  } catch (e) {
    loadError.value = e.message || "无法加载研发任务";
    topics.value = [];
    ElMessage.error(`研发任务加载失败：${loadError.value}（请确认 console-api 已启动）`);
  }
  try {
    const [j, r, p] = await Promise.all([getJobs(), getRuns(), getBatchPacks()]);
    jobs.value = j.jobs || [];
    runs.value = r.runs || [];
    packs.value = p.packs || [];
  } catch {
    /* 定时列辅助数据失败不阻塞列表 */
  } finally {
    loading.value = false;
  }
}

function onSelectionChange(rows) {
  selected.value = rows;
}

async function batchDelete() {
  if (!selected.value.length) return;
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${selected.value.length} 个研发任务？此操作不可恢复。`,
      "确认",
      { type: "warning" },
    );
  } catch {
    return;
  }
  const ids = selected.value.map((r) => r.id);
  try {
    const out = await deleteTopics(ids);
    ElMessage.success(`已删除 ${out.removed} 个任务`);
    selected.value = [];
    await load();
  } catch (err) {
    ElMessage.error(err?.message || "删除失败");
  }
}
function open(row) {
  router.push(`/pack/topics/${encodeURIComponent(row.id)}`);
}

function timerTagType(kind) {
  if (kind === "enrolled") return "success";
  if (kind === "has_runs") return "warning";
  return "info";
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="topicCopy.list.title">
      <p>{{ topicCopy.list.intro }}</p>
    </ExplainFold>

    <div style="margin-bottom: 12px; display: flex; gap: 8px; flex-wrap: wrap">
      <el-input
        v-model="query"
        :placeholder="topicCopy.list.searchPlaceholder"
        clearable
        style="width: 220px"
        @keyup.enter="load"
      />
      <el-select v-model="packFilter" placeholder="全部工作方式" clearable style="width: 160px" @change="load">
        <el-option v-for="p in packs" :key="p.id" :label="p.label || p.id" :value="p.id" />
      </el-select>
      <el-button type="primary" @click="load">搜索</el-button>
      <el-button type="danger" :disabled="!selected.length" @click="batchDelete">批量删除</el-button>
    </div>
    <el-alert
      v-if="loadError"
      type="error"
      :closable="false"
      show-icon
      style="margin-bottom: 12px"
      title="API 未连通"
      :description="'请先启动：cd blend-heart && node tools/bh-console-api/index.mjs'"
    />
    <el-table :data="rows" stripe @row-click="open" @selection-change="onSelectionChange">
      <el-table-column type="selection" width="48" />
      <el-table-column prop="title" label="任务名" min-width="160" />
      <el-table-column prop="packId" label="Pack" width="120" />
      <el-table-column prop="id" label="任务 Id" width="140" />
      <el-table-column prop="summary" label="当前进展" min-width="160" show-overflow-tooltip />
      <el-table-column prop="next" label="接下来做什么" min-width="140" show-overflow-tooltip />
      <el-table-column prop="updated" label="更新于" width="110" />
      <el-table-column label="定时续跑" width="140">
        <template #default="{ row }">
          <el-tag size="small" :type="timerTagType(row.timer.kind)">{{ row.timer.label }}</el-tag>
          <span v-if="row.timer.hint" style="font-size: 11px; color: #888; margin-left: 4px">{{ row.timer.hint }}</span>
        </template>
      </el-table-column>
    </el-table>
    <el-empty v-if="!loading && !rows.length" description="暂无研发任务" />
  </div>
</template>

<style scoped>
:deep(.el-table__row) {
  cursor: pointer;
}
</style>
