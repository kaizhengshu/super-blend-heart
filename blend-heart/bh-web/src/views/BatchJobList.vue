<script setup>
import { computed, onMounted, ref } from "vue";
import { useRouter, useRoute } from "vue-router";
import { deleteJob, deleteJobs, getBatchPacks, getJobs, getWorkTypeTree, patchJob, triggerJobRun } from "../api";
import { jobScheduleLabel, displayJobTopicId, displayJobKind, jobUiStatusLabel } from "../composables/useBatchTopic.js";
import { useWorkTypeFilter, SYSTEM_WORK_TYPE_ROOT } from "../composables/useWorkTypeFilter.js";
import { batch } from "../copy/consoleHelp.js";
import { confirmMaintenanceDisable } from "../composables/maintenanceConfirmation.js";

const router = useRouter();
const route = useRoute();
const loading = ref(true);
const jobs = ref([]);
const runningId = ref("");
const selected = ref([]);
const workTypes = ref([]);
const typeFilter = ref([]);
const keywordFilter = ref("");
const enabledFilter = ref("");
const kindFilter = ref("");
const packFilter = ref("");
const topicFilter = ref("");
const appliedFilters = ref({ type: [], keyword: "", enabled: "", kind: "", pack: "", topic: "" });
const baseJobs = ref([]);
const baseExpanded = ref(false);
const baseLoading = ref(false);
const baseSelected = ref([]);
const { workTypeOptions, typeMap, typeMatches } = useWorkTypeFilter(workTypes);
const registeredPacks = ref([]);
const packOptions = computed(() => {
  const registered = registeredPacks.value.map((row) => String(row.id || "").trim()).filter(Boolean);
  const used = jobs.value.map((row) => String(row.packId || "").trim()).filter(Boolean);
  return [...new Set([...registered, ...used])].sort();
});
const topicOptions = computed(() => [...new Set(jobs.value.map((row) => String(row.topicId || "").trim()).filter(Boolean))].sort());
function isSystemJob(row) {
  return typeMatches(String(row.type || "other"), SYSTEM_WORK_TYPE_ROOT);
}
function isSystemMaintenance(row) {
  return String(row.type || "") === "system-maintenance";
}
const visibleJobs = computed(() => {
  const filters = appliedFilters.value;
  const keyword = filters.keyword.trim().toLowerCase();
  const rows = jobs.value.filter((row) => {
    const id = String(row.type || "other");
    if (filters.type.length && !filters.type.some((type) => typeMatches(id, type))) return false;
    if (keyword && ![row.name, row.packId, row.topicId].some((value) => String(value || "").toLowerCase().includes(keyword))) return false;
    if (filters.enabled && (row.enabled !== false ? "enabled" : "disabled") !== filters.enabled) return false;
    if (filters.kind && String(row.kind || "") !== filters.kind) return false;
    if (filters.pack && String(row.packId || "") !== filters.pack) return false;
    if (filters.topic && String(row.topicId || "") !== filters.topic) return false;
    return true;
  });
  // 系统运维类排最后（稳定排序，组内保持原顺序）。
  return rows.sort((a, b) => Number(isSystemJob(a)) - Number(isSystemJob(b)));
});

function applyFilters() {
  appliedFilters.value = {
    type: [...typeFilter.value],
    keyword: keywordFilter.value,
    enabled: enabledFilter.value,
    kind: kindFilter.value,
    pack: packFilter.value,
    topic: topicFilter.value,
  };
}

function clearFilters() {
  // 通用语义：工作类型不选 = 全查。
  typeFilter.value = [];
  keywordFilter.value = "";
  enabledFilter.value = "";
  kindFilter.value = "";
  packFilter.value = "";
  topicFilter.value = "";
  applyFilters();
}

function isBaseJob(row) {
  if (!row) return false;
  if (row.scope === "base" || row.managedBy === "base" || row.baseProtection === true) return true;
  if (row.scope === "user" || row.managedBy === "user") return false;
  return row.sourceTemplateId === "bh-pull-base-notifications";
}

async function loadBaseJobs() {
  baseLoading.value = true;
  try {
    const result = await getJobs({ includeBase: true });
    baseJobs.value = (result.jobs || []).filter(isBaseJob);
    const known = new Set(baseJobs.value.map((row) => row.id));
    baseSelected.value = baseSelected.value.filter((id) => known.has(id));
  } catch (error) { ElMessage.error(error.message || "底座任务加载失败"); }
  finally { baseLoading.value = false; }
}

async function toggleBaseEnabled(row) {
  if (row.enabled !== false) {
    try { await ElMessageBox.confirm("关闭后会停止底座通知和维护任务，可能导致版本更新提醒无法获取。确认关闭吗？", "确认关闭底座维护任务", { confirmButtonText: "确认关闭", cancelButtonText: "取消", type: "warning" }); }
    catch { return; }
    try { await patchJob(row.id, { enabled: false, confirmBaseImpact: true }); ElMessage.success("已关闭底座维护任务"); await loadBaseJobs(); }
    catch (error) { ElMessage.error(error.message || "关闭失败"); }
    return;
  }
  try { await patchJob(row.id, { enabled: true }); ElMessage.success("已恢复底座维护任务"); await loadBaseJobs(); }
  catch (error) { ElMessage.error(error.message || "恢复失败"); }
}

async function removeBase(row) {
  try { await ElMessageBox.confirm("删除后不会再自动维护系统通知和版本更新，确认删除吗？", "确认删除底座维护任务", { confirmButtonText: "确认删除", cancelButtonText: "取消", type: "warning" }); }
  catch { return; }
  try { await deleteJob(row.id, { confirmBaseImpact: true }); ElMessage.success("已删除底座维护任务"); await loadBaseJobs(); }
  catch (error) { ElMessage.error(error.message || "删除失败"); }
}

function toggleBaseSelection(id, checked) {
  const next = new Set(baseSelected.value);
  if (checked) next.add(id); else next.delete(id);
  baseSelected.value = [...next];
}

async function removeBaseMany() {
  const ids = [...baseSelected.value];
  if (!ids.length) return;
  try { await ElMessageBox.confirm(`删除选中的 ${ids.length} 个底座维护任务后，系统通知和版本更新可能停止。确认删除吗？`, "确认批量删除底座任务", { confirmButtonText: "确认删除", cancelButtonText: "取消", type: "warning" }); }
  catch { return; }
  try {
    const result = await deleteJobs(ids, { confirmBaseImpact: true });
    const failed = (result.results || []).filter((item) => !item.ok);
    if (failed.length) ElMessage.warning(`已删除 ${result.removed}/${ids.length} 个底座任务，部分任务未删除`);
    else ElMessage.success(`已删除 ${result.removed} 个底座维护任务`);
    baseSelected.value = [];
    await loadBaseJobs();
  } catch (error) { ElMessage.error(error.message || "批量删除失败"); }
}

function workTypeLabel(row) {
  const id = String(row.type || "other");
  return typeMap.value.get(id)?.label || "其他";
}

function onSelectionChange(rows) {
  selected.value = rows;
}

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
  if (isBaseJob(row)) return toggleBaseEnabled(row);
  const confirmation = row.enabled !== false ? await confirmMaintenanceDisable(row) : {};
  if (!confirmation) return;
  try {
    await patchJob(row.id, { enabled: row.enabled === false, ...confirmation });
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
  if (isBaseJob(row)) return removeBase(row);
  const sysMaintenance = isSystemMaintenance(row);
  try {
    await ElMessageBox.confirm(
      sysMaintenance
        ? `系统维护任务会影响系统运行，删除后不可恢复。确认删除「${row.name}」？`
        : `删除任务 ${row.name}？`,
      sysMaintenance ? "确认删除系统维护任务" : "确认",
      sysMaintenance
        ? { type: "warning", confirmButtonText: "确认删除", cancelButtonText: "取消" }
        : {},
    );
  } catch {
    return;
  }
  try {
    await deleteJob(row.id, sysMaintenance ? { confirmSystemMaintenance: true } : {});
    ElMessage.success("已删除");
    await load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

function describeBatchDeleteError(e) {
  if (e?.status === 404 || e?.body?.error === "not_found") {
    return "批量删除接口不可用：控制台版本过旧，请重启控制台（重新运行 start-bh-web.bat）后重试";
  }
  return e?.message || "删除失败";
}

async function removeMany() {
  const ids = selected.value.filter((r) => !isSystemMaintenance(r)).map((r) => r.id);
  if (!ids.length) return;
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${ids.length} 个定时任务？此操作不可恢复。`,
      "批量删除",
      { type: "warning" },
    );
  } catch {
    return;
  }
  try {
    const r = await deleteJobs(ids);
    if (r.removed === ids.length) {
      ElMessage.success(`已删除 ${r.removed} 个任务`);
    } else {
      const blocked = (r.results || [])
        .filter((x) => !x.ok)
        .map((x) => {
          if (x.code === "job_has_active_runs") return `${x.id}（有运行中跑次）`;
          if (x.code === "system_maintenance_batch_forbidden") return `${x.id}（系统维护任务不可批量删除）`;
          return x.id;
        });
      ElMessage.warning(`已删除 ${r.removed}/${ids.length} 个任务；未删除：${blocked.join("、")}`);
    }
    await load();
  } catch (e) {
    ElMessage.error(describeBatchDeleteError(e));
  }
}

onMounted(load);
onMounted(loadBaseJobs);
onMounted(async () => {
  if (route.query.scope === "base") baseExpanded.value = true;
  try {
    const tree = (await getWorkTypeTree()).tree || [];
    workTypes.value = tree;
    // 通用语义：进入默认不选任何工作类型 = 全查。
    applyFilters();
  } catch { workTypes.value = []; }
  try {
    const p = await getBatchPacks();
    registeredPacks.value = Array.isArray(p.packs) ? p.packs : [];
  } catch { registeredPacks.value = []; }
});
</script>

<template>
  <div v-loading="loading">
    <p class="list-hint">{{ batch.sessionNamingHint }}</p>
    <p class="list-hint">{{ batch.systemMaintenanceHint }}</p>

    <div class="bh-page-head">
      <div>
        <el-button type="danger" :disabled="!selected.length" @click="removeMany">
          批量删除{{ selected.length ? `（${selected.length}）` : "" }}
        </el-button>
      </div>
      <div class="job-head-actions"><el-button type="primary" @click="router.push('/batch/jobs/new')">新建定时任务</el-button></div>
    </div>

    <div class="job-list-filter">
      <span>工作分类</span>
      <el-select v-model="typeFilter" multiple collapse-tags clearable placeholder="工作类型" style="width: 220px">
        <el-option v-for="item in workTypeOptions" :key="item.id" :label="`${'　'.repeat(item.depth)}${item.label}`" :value="item.id" />
      </el-select>
      <el-input v-model="keywordFilter" clearable placeholder="搜索名称 / Pack / 研发 Id" style="width: 220px" />
      <el-select v-model="enabledFilter" clearable placeholder="启用状态" style="width: 120px">
        <el-option label="启用" value="enabled" />
        <el-option label="已停用" value="disabled" />
      </el-select>
      <el-select v-model="kindFilter" clearable placeholder="任务方式" style="width: 120px">
        <el-option label="任务包" value="workflow" />
        <el-option label="提示词" value="prompt" />
        <el-option label="脚本" value="script" />
      </el-select>
      <el-select v-model="packFilter" clearable filterable placeholder="任务包" style="width: 150px">
        <el-option v-for="pack in packOptions" :key="pack" :label="pack" :value="pack" />
      </el-select>
      <el-select v-model="topicFilter" clearable filterable placeholder="研发 Id" style="width: 170px">
        <el-option v-for="topic in topicOptions" :key="topic" :label="topic" :value="topic" />
      </el-select>
      <el-button type="primary" @click="applyFilters">查询</el-button>
      <el-button link type="primary" @click="clearFilters">清空筛选</el-button>
      <span class="muted">{{ visibleJobs.length }} / {{ jobs.length }} 条任务</span>
    </div>

    <div class="bh-table-wrap">
      <el-table :data="visibleJobs" stripe @selection-change="onSelectionChange">
      <el-table-column type="selection" width="40" :selectable="(row) => !isSystemMaintenance(row)" />
      <el-table-column prop="name" label="名称" min-width="170">
        <template #default="{ row }">
          <span class="job-name-link" :title="row.name" @click="router.push(`/batch/jobs/${row.id}/edit`)">{{ row.name }}</span>
        </template>
      </el-table-column>
      <el-table-column label="工作分类" min-width="110" show-overflow-tooltip>
        <template #default="{ row }"><span :title="workTypeLabel(row)">{{ workTypeLabel(row) }}</span></template>
      </el-table-column>
      <el-table-column label="方式" min-width="76">
        <template #default="{ row }">{{ displayJobKind(row) }}</template>
      </el-table-column>
      <el-table-column prop="packId" label="任务包" min-width="96">
        <template #default="{ row }">{{ row.packId || "—" }}</template>
      </el-table-column>
      <el-table-column prop="topicId" label="研发Id" min-width="150">
        <template #default="{ row }">
          <span class="job-topic-id" :title="displayJobTopicId(row)">{{ displayJobTopicId(row) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" min-width="84">
        <template #default="{ row }">{{ jobUiStatusLabel(row.uiStatus) }}</template>
      </el-table-column>
      <el-table-column label="调度" min-width="130" show-overflow-tooltip>
        <template #default="{ row }">{{ jobScheduleLabel(row) }}</template>
      </el-table-column>
      <el-table-column label="启用" min-width="70">
        <template #default="{ row }">
          <el-switch :model-value="row.enabled !== false" @change="toggleEnabled(row)" />
        </template>
      </el-table-column>
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="router.push(`/batch/jobs/${row.id}/edit`)">详情</el-button>
          <el-button link type="primary" :loading="runningId === row.id" @click="runNow(row)">立即执行</el-button>
          <el-button link @click="router.push({ path: '/batch/runs', query: { jobId: row.id, ...(isSystemMaintenance(row) ? { view: 'maintenance' } : {}) } })">历史</el-button>
          <el-button link type="danger" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
      </el-table>
    </div>
    <el-empty v-if="!loading && !visibleJobs.length" :description="jobs.length ? '当前分类暂无任务' : '暂无定时任务'" />

    <!-- 底座维护任务在独立页面展示，主页面只展示用户任务。 -->
    <!--
    <section class="base-jobs-section" :class="{ 'is-open': baseExpanded }">
      <button class="base-jobs-toggle" type="button" @click="baseExpanded = !baseExpanded">
        <span><b>底座维护任务</b><small>影响系统维护，默认收起</small></span>
        <em>{{ baseJobs.length }} 条</em><strong>{{ baseExpanded ? '收起' : '展开' }}</strong>
      </button>
      <div v-if="baseExpanded" v-loading="baseLoading" class="base-jobs-list">
        <div v-if="baseJobs.length" class="base-jobs-toolbar">
          <el-button size="small" type="danger" plain :disabled="!baseSelected.length" @click="removeBaseMany">批量删除{{ baseSelected.length ? `（${baseSelected.length}）` : "" }}</el-button>
          <span>批量操作同样需要确认影响并填写原因</span>
        </div>
        <el-empty v-if="!baseLoading && !baseJobs.length" description="暂无底座维护任务" />
        <div v-for="row in baseJobs" :key="row.id" class="base-job-row">
          <div class="base-job-main"><el-checkbox :model-value="baseSelected.includes(row.id)" :aria-label="`选择底座任务 ${row.name}`" @change="toggleBaseSelection(row.id, $event)" /><el-link type="primary" @click="router.push(`/batch/jobs/${row.id}/edit`)">{{ row.name }}</el-link><span>{{ workTypeLabel(row) }}</span><small>{{ jobScheduleLabel(row) }}</small></div>
          <div class="base-job-actions"><el-switch :model-value="row.enabled !== false" @change="toggleBaseEnabled(row)" /><el-button link type="primary" :loading="runningId === row.id" @click="runNow(row)">立即执行</el-button><el-button link type="danger" @click="removeBase(row)">删除</el-button></div>
        </div>
      </div>
    </section> -->
  </div>
</template>

<style scoped>
.list-hint {
  margin: 0 0 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.job-name-link {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
  color: var(--el-color-primary);
  cursor: pointer;
}
.job-topic-id {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}
.job-list-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin: 0 0 14px;
  padding: 10px 12px;
  border: 1px solid var(--bh-line);
  border-radius: 10px;
  background: rgba(14, 138, 150, .035);
  color: var(--bh-ink-soft);
  font-size: 12px;
}
.job-list-filter > .el-input,
.job-list-filter > .el-select { width: clamp(150px, 17vw, 220px) !important; }
.base-jobs-section{margin-top:24px;border:1px solid var(--bh-line);border-radius:12px;background:rgba(245,170,70,.045)}.base-jobs-toggle{display:flex;align-items:center;width:100%;gap:12px;padding:13px 15px;border:0;background:transparent;color:var(--bh-ink);text-align:left;cursor:pointer}.base-jobs-toggle span{display:flex;align-items:center;gap:10px}.base-jobs-toggle small{color:var(--bh-ink-soft);font-size:11px}.base-jobs-toggle em{margin-left:auto;color:#b7791f;font-size:12px;font-style:normal}.base-jobs-toggle strong{min-width:36px;color:#b7791f;font-size:12px}.base-jobs-list{padding:0 15px 10px;border-top:1px solid var(--bh-line)}.base-jobs-toolbar{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--bh-line);color:var(--bh-ink-soft);font-size:11px}.base-job-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 0;border-bottom:1px solid var(--bh-line)}.base-job-row:last-child{border-bottom:0}.base-job-main{display:flex;align-items:center;gap:12px;min-width:0}.base-job-main span,.base-job-main small{color:var(--bh-ink-soft);font-size:12px}.base-job-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto}@media (max-width:640px){.base-job-row,.base-job-main{align-items:stretch;flex-direction:column}.base-job-actions{justify-content:flex-end}.base-jobs-toolbar{align-items:flex-start;flex-direction:column;gap:5px}.base-jobs-toggle span{align-items:flex-start;flex-direction:column;gap:3px}}
@media (max-width: 640px) {
  .job-list-filter { align-items: stretch; flex-direction: column; }
  .job-list-filter .el-select,
  .job-list-filter .el-input { width: 100% !important; }
}
@media (max-width: 1100px) and (min-width: 641px) {
  .job-list-filter > .el-input,
  .job-list-filter > .el-select { flex: 1 1 180px; width: auto !important; min-width: 150px; }
}
</style>
