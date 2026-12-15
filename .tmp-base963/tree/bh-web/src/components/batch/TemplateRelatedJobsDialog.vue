<script setup>
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { getJobs } from "../../api";
import { jobScheduleLabel, displayJobKind, jobUiStatusLabel, displayJobTopicId } from "../../composables/useBatchTopic.js";

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  template: { type: Object, default: null },
});
const emit = defineEmits(["update:modelValue"]);

const router = useRouter();
const loading = ref(false);
const jobs = ref([]);
const loaded = ref(false);

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit("update:modelValue", value),
});

const relatedJobs = computed(() => {
  const id = String(props.template?.id || "");
  if (!id) return [];
  return jobs.value.filter((job) => String(job.sourceTemplateId || "") === id);
});

async function ensureJobs() {
  if (loaded.value) return;
  loading.value = true;
  try {
    const data = await getJobs({ includeBase: true });
    jobs.value = data.jobs || [];
    loaded.value = true;
  } catch (error) {
    ElMessage.error(error.message || "关联任务加载失败");
  } finally {
    loading.value = false;
  }
}

watch(() => props.modelValue, (open) => { if (open) ensureJobs(); });

function openJob(row) { router.push(`/batch/jobs/${encodeURIComponent(row.id)}/edit`); }
function openRuns(row) { router.push({ path: "/batch/runs", query: { jobId: row.id } }); }
</script>

<template>
  <el-dialog v-model="visible" :title="`由「${template?.name || ''}」创建的关联任务`" width="min(1120px, 94vw)" top="6vh">
    <div v-loading="loading" class="related-jobs-body">
      <el-table v-if="relatedJobs.length" :data="relatedJobs" size="small">
        <el-table-column prop="name" label="名称" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">
            <el-link type="primary" @click="openJob(row)">{{ row.name }}</el-link>
          </template>
        </el-table-column>
        <el-table-column label="方式" width="90">
          <template #default="{ row }">{{ displayJobKind(row) }}</template>
        </el-table-column>
        <el-table-column label="研发Id" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ displayJobTopicId(row) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">{{ jobUiStatusLabel(row.uiStatus) }}</template>
        </el-table-column>
        <el-table-column label="调度" width="120">
          <template #default="{ row }">{{ jobScheduleLabel(row) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="130">
          <template #default="{ row }">
            <el-button link type="primary" @click="openJob(row)">详情</el-button>
            <el-button link @click="openRuns(row)">历史</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-else-if="!loading" description="暂无由该模板创建的任务" />
    </div>
  </el-dialog>
</template>

<style scoped>
.related-jobs-body { max-height: 66vh; overflow: auto; }
</style>
