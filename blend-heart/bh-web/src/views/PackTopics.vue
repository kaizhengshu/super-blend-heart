<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from "vue";
import { useRouter } from "vue-router";
import { CopyDocument } from "@element-plus/icons-vue";
import { deleteTopics, getTopics, getJobs, getRuns, getBatchPacks } from "../api";
import { createLatestListRead, topicTimerStatus } from "../composables/useBatchTopic.js";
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
const table = ref();
const auxStatus = ref({ jobs: "pending", runs: "pending", packs: "pending" });
const auxLabels = { jobs: "定时配置", runs: "执行历史", packs: "工作方式" };
const auxFailures = computed(() => Object.keys(auxLabels).filter(key => auxStatus.value[key] === "error"));
const known = key => auxStatus.value[key] === "ok";
const reads = createLatestListRead();
let displayedKey = null;
let targetKey = null;
let viewRevision = 0;

const rows = computed(() =>
  topics.value.map((t) => ({
    ...t,
    timer: topicTimerStatus(t, jobs.value, runs.value, { jobs: known("jobs"), runs: known("runs") }),
  })),
);

async function load() {
  const q = query.value.trim();
  const pack = packFilter.value;
  const key = JSON.stringify([q, pack]);
  targetKey = key;
  viewRevision++;
  loading.value = true;
  loadError.value = "";
  selected.value = [];
  table.value?.clearSelection();
  if (displayedKey !== key) topics.value = [];
  for (const name of Object.keys(auxLabels)) if (!known(name)) auxStatus.value[name] = "pending";
  await reads.load({
    topics: () => getTopics({ view: "ordinary", limit: 50, q: q || undefined, pack: pack || undefined }),
    jobs: () => getJobs(),
    runs: () => getRuns({ view: "ordinary" }),
    packs: () => getBatchPacks(),
  }, (name, result) => {
    if (name === "topics") {
      loading.value = false;
      if (result.ok) {
        topics.value = result.value.topics || [];
        displayedKey = key;
      } else loadError.value = result.error?.message || "无法加载研发任务";
      return;
    }
    auxStatus.value[name] = result.ok ? "ok" : "error";
    if (!result.ok) return;
    if (name === "jobs") jobs.value = result.value.jobs || [];
    if (name === "runs") runs.value = result.value.runs || [];
    if (name === "packs") packs.value = result.value.packs || [];
  });
}
const cached = computed(() => !!loadError.value && displayedKey === targetKey && topics.value.length > 0);

function onSelectionChange(rows) {
  selected.value = rows;
}

async function batchDelete() {
  if (loading.value || loadError.value || !selected.value.length) return;
  const ids = selected.value.map((r) => r.id);
  const revision = viewRevision;
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${selected.value.length} 个研发任务？此操作不可恢复。`,
      "确认",
      { type: "warning" },
    );
  } catch {
    return;
  }
  if (loading.value || loadError.value || revision !== viewRevision) return;
  try {
    const out = await deleteTopics(ids);
    const failed = (out.results || []).filter((r) => !r.ok).length;
    if (!failed) {
      ElMessage.success(`已删除 ${out.removed} 个任务`);
    } else if (!out.removed) {
      ElMessage.error(`删除失败：${failed} 个任务未删除（未找到对应任务目录）`);
    } else {
      ElMessage.warning(`已删除 ${out.removed} 个任务，${failed} 个删除失败`);
    }
    selected.value = [];
    await load();
  } catch (err) {
    ElMessage.error(err?.message || "删除失败");
  }
}
function open(row) {
  router.push(`/pack/topics/${encodeURIComponent(row.id)}`);
}

async function copyTopicId(row, event) {
  event?.stopPropagation();
  const id = String(row?.id || "");
  if (!id) return;
  try {
    await navigator.clipboard.writeText(id);
    ElMessage.success("研发Id 已复制");
  } catch {
    ElMessage.error("复制失败，请检查浏览器剪贴板权限");
  }
}

function timerTagType(kind) {
  if (kind === "enrolled") return "success";
  if (kind === "has_runs" || kind === "unknown") return "warning";
  return "info";
}

onMounted(load);
onBeforeUnmount(() => reads.invalidate());
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="topicCopy.list.title">
      <p>{{ topicCopy.list.intro }}</p>
    </ExplainFold>

    <div class="bh-toolbar">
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
      <el-button type="danger" :disabled="loading || !!loadError || !selected.length" @click="batchDelete">批量删除</el-button>
      <el-button type="primary" link @click="router.push('/flows/instances?tab=topics')">流程研发任务</el-button>
    </div>
    <el-alert v-if="loadError" type="error" :closable="false" show-icon class="list-notice" title="研发任务加载失败">
      {{ loadError }}{{ cached ? "。下方保留同一筛选条件下的上次结果。" : "" }}
      <el-button link type="primary" @click="load">重试</el-button>
    </el-alert>
    <el-alert v-if="auxFailures.length" type="warning" :closable="false" show-icon class="list-notice" title="部分信息暂不可用">
      {{ auxFailures.map(key => auxLabels[key]).join("、") }}加载失败，不影响查看已返回的研发任务。
      <el-button link type="primary" @click="load">重新读取</el-button>
    </el-alert>
    <div class="bh-table-wrap">
      <el-table ref="table" :data="rows" stripe @row-click="open" @selection-change="onSelectionChange">
      <el-table-column type="selection" width="48" />
      <el-table-column prop="title" label="任务名" min-width="160" />
      <el-table-column prop="packId" label="Pack" width="120" />
      <el-table-column label="任务 Id" width="180">
        <template #default="{ row }">
          <span>{{ row.id }}</span>
          <el-button
            link
            type="primary"
            :icon="CopyDocument"
            title="复制研发Id"
            aria-label="复制研发Id"
            style="margin-left: 4px"
            @click="copyTopicId(row, $event)"
          />
        </template>
      </el-table-column>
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
    </div>
    <el-empty v-if="!loading && !loadError && !rows.length" description="暂无研发任务" />
  </div>
</template>

<style scoped>
.list-notice { margin-bottom: 12px; }
:deep(.el-table__row) {
  cursor: pointer;
}
</style>
