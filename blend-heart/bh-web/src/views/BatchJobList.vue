<script setup>
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import { deleteJob, getJobs, patchJob, triggerJobRun } from "../api";
import { cronHint, displayJobTopicId, displayJobKind, jobUiStatusLabel } from "../composables/useBatchTopic.js";
import { batch } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";

const router = useRouter();
const loading = ref(true);
const jobs = ref([]);
const runningId = ref("");

async function load() {
  loading.value = true;
  try {
    const j = await getJobs();
    jobs.value = j.jobs || [];
  } finally {
    loading.value = false;
  }
}

async function toggleEnabled(row) {
  try {
    await patchJob(row.id, { enabled: !row.enabled });
    await load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function runNow(row) {
  runningId.value = row.id;
  try {
    const result = await triggerJobRun(row.id);
    const started = result.startedRuns?.[0];
    const skipped = result.skippedRuns?.[0];
    if (started?.id) {
      ElMessage.success("已开始执行");
      router.push(`/batch/runs/${encodeURIComponent(started.id)}`);
    } else if (skipped?.id) {
      ElMessage.warning(skipped.message || "执行已跳过");
      router.push(`/batch/runs/${encodeURIComponent(skipped.id)}`);
    } else {
      ElMessage.success("已加入执行队列");
      router.push({ path: "/batch/runs", query: { jobId: row.id } });
    }
  } catch (e) {
    if (e.body?.error === "opencode_unavailable") {
      ElMessage.warning(e.body.message || batch.runnerStatus.opencodeBlockRun);
    } else {
      ElMessage.error(e.message);
    }
  } finally {
    runningId.value = "";
  }
}

async function remove(row) {
  await ElMessageBox.confirm(`删除任务 ${row.name}？`, "确认");
  try {
    await deleteJob(row.id);
    ElMessage.success("已删除");
    await load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="batch.jobList.title">
      <p>{{ batch.jobList.intro }}</p>
    </ExplainFold>

    <div style="display: flex; justify-content: flex-end; margin-bottom: 16px">
      <el-button type="primary" @click="router.push('/batch/jobs/new')">新建定时任务</el-button>
    </div>

    <el-table :data="jobs" stripe>
      <el-table-column prop="name" label="名称" min-width="140" />
      <el-table-column label="类型" width="90">
        <template #default="{ row }">{{ displayJobKind(row) }}</template>
      </el-table-column>
      <el-table-column prop="packId" label="Pack" width="120">
        <template #default="{ row }">{{ row.packId || "—" }}</template>
      </el-table-column>
      <el-table-column prop="topicId" label="研发Id" width="130">
        <template #default="{ row }">{{ displayJobTopicId(row) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">{{ jobUiStatusLabel(row.uiStatus) }}</template>
      </el-table-column>
      <el-table-column label="调度" width="120">
        <template #default="{ row }">{{ cronHint(row.schedule) }}</template>
      </el-table-column>
      <el-table-column label="启用" width="80">
        <template #default="{ row }">
          <el-switch :model-value="row.enabled !== false" @change="toggleEnabled(row)" />
        </template>
      </el-table-column>
      <el-table-column label="操作" width="260" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" :loading="runningId === row.id" @click="runNow(row)">立即执行</el-button>
          <el-button link @click="router.push(`/batch/jobs/${row.id}/edit`)">编辑</el-button>
          <el-button link @click="router.push({ path: '/batch/runs', query: { jobId: row.id } })">历史</el-button>
          <el-button link type="danger" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <el-empty v-if="!loading && !jobs.length" description="暂无定时任务" />
  </div>
</template>
