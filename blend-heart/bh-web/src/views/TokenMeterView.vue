<script setup>
import { computed, onMounted, ref } from "vue";
import {
  cleanupTokenMeterEvents,
  getTokenMeterAlerts,
  getTokenMeterBreakdown,
  getTokenMeterBudget,
  getTokenMeterOverview,
  getTokenMeterTasks,
  getTokenMeterTimeseries,
  saveTokenMeterBudget,
  validateTokenMeterBudget,
} from "../api.js";

const loading = ref(false);
const saving = ref(false);
const overview = ref(null);
const breakdown = ref(null);
const timeseries = ref([]);
const tasks = ref([]);
const alert = ref(null);
const budget = ref(null);
const activeView = ref("tasks");
const searchMode = ref("task");
const settingsOpen = ref(false);
const filters = ref({ day: new Date().toISOString().slice(0, 10), taskId: "", jobId: "", packId: "", nodeId: "", modelId: "" });
const draft = ref(null);

const hasFilters = computed(() => Object.values(filters.value).some((value) => value));
const local = computed(() => {
  const source = overview.value?.blendHeart || {};
  if (!hasFilters.value || !breakdown.value) return source;
  const taskTotals = tasks.value.reduce((out, row) => ({
    measuredTokens: out.measuredTokens + Number(row.measured || 0),
    estimatedTokens: out.estimatedTokens + Number(row.estimated || 0),
    events: out.events + Number(row.events || 0),
  }), { measuredTokens: 0, estimatedTokens: 0, events: 0 });
  return { ...source, totalTokens: breakdown.value.actualTokens ?? breakdown.value.total, measuredTokens: taskTotals.measuredTokens, estimatedTokens: taskTotals.estimatedTokens, unknownTokens: Number(breakdown.value.unattributedTokens || 0), basePromptReferenceTokens: Number(breakdown.value.basePromptReferenceTokens || 0), retryTokens: 0, wasteTokens: 0, events: taskTotals.events };
});
const quota = computed(() => overview.value?.providerQuota || {});
const monitor = computed(() => overview.value?.health?.monitor || {});
const query = computed(() => ({ ...filters.value }));
const ownerLabels = { base: "显式底座片段", pack: "显式 Pack 片段", task: "显式任务片段", unknown: "OpenCode 未拆分" };
const ownerColors = { base: "#c47c2d", pack: "#198f83", task: "#5573c8", unknown: "#9aa4b2" };
const activeRows = computed(() => {
  if (activeView.value === "packs") return Object.entries(breakdown.value?.byPack || {}).map(([id, row]) => ({ id, label: id === "unknown" ? "未绑定 Pack" : id, ...row }));
  if (activeView.value === "nodes") return Object.values(breakdown.value?.byNode || {}).map((row) => ({ ...row, id: row.id, label: row.id === "unknown" ? "未记录节点" : row.label || row.id }));
  if (activeView.value === "modules") return Object.entries(breakdown.value?.byModule || {}).map(([id, total]) => ({ id, label: moduleLabel(id), total }));
  return tasks.value;
});
const ownerRows = computed(() => Object.entries(breakdown.value?.byOwner || {}).map(([key, value]) => ({ key, label: ownerLabels[key] || key, value: Number(value || 0), color: ownerColors[key] || ownerColors.unknown })).sort((a, b) => b.value - a.value));
const ownerMax = computed(() => Math.max(1, ...ownerRows.value.map((row) => row.value)));
const trendMax = computed(() => Math.max(1, ...timeseries.value.map((row) => Number(row.total || 0))));
const comparisonMax = computed(() => Math.max(1, ...activeRows.value.map((row) => Number(row.total || 0))));
const packActualTokens = computed(() => Object.entries(breakdown.value?.byPack || {}).filter(([id]) => id !== "unknown").reduce((sum, [, row]) => sum + Number(row?.total || 0), 0));
const packCount = computed(() => Object.keys(breakdown.value?.byPack || {}).filter((id) => id !== "unknown").length);
const filterOptions = computed(() => ({
  packs: Object.keys(breakdown.value?.byPack || {}).filter((id) => id !== "unknown"),
  nodes: Object.values(breakdown.value?.byNode || {}).filter((row) => row.id !== "unknown"),
  models: Object.keys(overview.value?.stats?.byModel || {}).filter((id) => id !== "unknown"),
}));
const searchPlaceholder = computed(() => searchMode.value === "task" ? "输入任务 ID" : "输入 Job ID");
const jobs = computed(() => (breakdown.value?.byJob ? Object.values(breakdown.value.byJob).filter((row) => row.id !== "unknown") : []));
const providerProgress = computed(() => quota.value.totalTokens ? Math.min(100, Math.round((Number(quota.value.usedTokens || 0) / quota.value.totalTokens) * 100)) : 0);
const estimatedRatio = computed(() => local.value.totalTokens ? local.value.estimatedTokens / local.value.totalTokens : 0);
const retryRatio = computed(() => local.value.totalTokens ? local.value.wasteTokens / local.value.totalTokens : 0);

function formatTokens(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  if (Math.abs(number) >= 1000000) return `${(number / 1000000).toFixed(number >= 10000000 ? 0 : 1)}M`;
  if (Math.abs(number) >= 1000) return `${(number / 1000).toFixed(number >= 100000 ? 0 : 1)}K`;
  return number.toLocaleString("zh-CN");
}
function formatExact(value) { return Number(value || 0).toLocaleString("zh-CN"); }
function percent(value) { return `${(Number(value || 0) * 100).toFixed(1)}%`; }
function scopeLabel(value, fallback) { return !value || value === "unknown" ? fallback : value; }
function moduleLabel(value) { if (value === "actual.scope") return "实际用量（未拆分模块）"; return String(scopeLabel(value, "未记录模块")).replace(/^base\./, "底座 · ").replace(/^pack\./, "Pack · ").replace(/^task\./, "任务 · "); }
function quotaStatus(status) { return ({ ok: "已同步", unavailable: "未接入", degraded: "同步异常" })[status] || status || "未知"; }
function tagType(status) { return status === "ok" ? "success" : status === "unavailable" ? "info" : "warning"; }
function providerMessage() {
  if (quota.value.status === "ok") return `观测于 ${quota.value.observedAt ? new Date(quota.value.observedAt).toLocaleString("zh-CN") : "—"}`;
  return quota.value.message || "等待公司大模型调用量接口返回数据";
}
function rowShare(value) { return breakdown.value?.total ? `${(Number(value || 0) / breakdown.value.total * 100).toFixed(1)}%` : "0.0%"; }
function barWidth(value, max) { return `${Math.max(Number(value) > 0 ? 3 : 0, Number(value || 0) / max * 100)}%`; }
function trendHeight(value) { return `${Math.max(Number(value) > 0 ? 8 : 1, Number(value || 0) / trendMax.value * 100)}%`; }

async function refresh() {
  loading.value = true;
  try {
    const params = { ...query.value, taskId: searchMode.value === "task" ? filters.value.taskId : "", jobId: searchMode.value === "job" ? filters.value.jobId : "" };
    const [o, b, t, a, taskRows, config] = await Promise.all([
      getTokenMeterOverview({ day: params.day }),
      getTokenMeterBreakdown(params),
      getTokenMeterTimeseries(params),
      getTokenMeterAlerts(),
      getTokenMeterTasks(params),
      getTokenMeterBudget(),
    ]);
    overview.value = o;
    breakdown.value = b;
    timeseries.value = t.points || [];
    alert.value = a;
    tasks.value = taskRows.tasks || [];
    budget.value = config.budget || {};
    draft.value = JSON.parse(JSON.stringify(budget.value));
  } catch (error) {
    ElMessage.error(`Token 观测读取失败：${error.message}`);
  } finally {
    loading.value = false;
  }
}
async function saveSettings() {
  saving.value = true;
  try {
    const checked = await validateTokenMeterBudget(draft.value);
    if (!checked.ok) throw new Error((checked.errors || []).map((item) => item.message).join("；"));
    const saved = await saveTokenMeterBudget(draft.value);
    budget.value = saved.budget;
    draft.value = JSON.parse(JSON.stringify(saved.budget));
    ElMessage.success("提醒设置已保存；仅提示，不会拦截任务");
    settingsOpen.value = false;
    await refresh();
  } catch (error) {
    ElMessage.error(`提醒设置保存失败：${error.message}`);
  } finally {
    saving.value = false;
  }
}
async function cleanupOldEvents() {
  const date = new Date();
  date.setDate(date.getDate() - 7);
  const beforeDay = date.toISOString().slice(0, 10);
  await ElMessageBox.confirm(`将删除 ${beforeDay} 之前的 Token 观测事件与索引，配置不会删除。是否继续？`, "清理历史数据", { confirmButtonText: "确认清理", cancelButtonText: "取消", type: "warning" });
  const result = await cleanupTokenMeterEvents(beforeDay);
  ElMessage.success(`已清理 ${result.removed || 0} 个历史文件`);
  await refresh();
}
onMounted(refresh);
</script>

<template>
  <main class="meter-page" v-loading="loading">
    <header class="meter-header">
      <div>
        <div class="eyebrow">BLEND-HEART / OBSERVATORY</div>
      <h1>Token 用量</h1>
      <p>按任务 ID 或 Job ID 查询实际消耗，底座提示词仅作优化参考。</p>
      </div>
      <div class="header-actions">
        <el-tag type="info" effect="plain">只提醒</el-tag>
        <el-button :loading="loading" @click="refresh">刷新</el-button>
      </div>
    </header>

    <section class="filter-bar bh-surface" aria-label="搜索条件">
      <div class="filter-heading"><span>查找运行记录</span><small>先选一种 ID，再查看对应消耗</small></div>
      <el-radio-group v-model="searchMode" class="search-mode" @change="refresh"><el-radio-button value="task">任务 ID</el-radio-button><el-radio-button value="job">Job ID</el-radio-button></el-radio-group>
      <div class="filter-controls">
        <el-date-picker v-model="filters.day" type="date" value-format="YYYY-MM-DD" placeholder="选择日期" />
        <el-input v-if="searchMode === 'task'" v-model="filters.taskId" clearable :placeholder="searchPlaceholder" @keyup.enter="refresh" />
        <el-input v-else v-model="filters.jobId" clearable :placeholder="searchPlaceholder" @keyup.enter="refresh" />
        <el-button type="primary" @click="refresh">搜索</el-button>
        <el-button @click="filters.taskId = ''; filters.jobId = ''; refresh()">清空</el-button>
      </div>
    </section>

    <el-alert v-if="alert?.active" :title="alert.message" type="warning" :closable="false" show-icon class="alert-strip" />

    <section class="source-grid">
      <article class="source-card company-card">
        <div class="source-top"><div><span class="source-kicker">公司平台</span><h2>公司额度</h2></div><el-tag :type="tagType(quota.status)" effect="plain">{{ quotaStatus(quota.status) }}</el-tag></div>
        <div v-if="quota.status === 'ok'" class="quota-number"><strong>{{ formatTokens(quota.usedTokens) }}</strong><span>/ {{ formatTokens(quota.totalTokens) }} Token</span></div>
        <div v-else class="quota-unavailable"><strong>未接入调用量接口</strong><span>本地观测不会替代公司额度数据</span></div>
        <el-progress v-if="quota.status === 'ok'" :percentage="providerProgress" :show-text="false" :status="providerProgress >= 85 ? 'warning' : undefined" />
        <div class="source-meta"><span>剩余 {{ quota.status === 'ok' ? formatTokens(quota.remainingTokens) : '—' }}</span><span>重置 {{ quota.resetAt ? new Date(quota.resetAt).toLocaleString('zh-CN') : '待接口提供' }}</span></div>
        <p class="source-note">{{ providerMessage() }}</p>
      </article>
      <article class="source-card local-card">
        <div class="source-top"><div><span class="source-kicker">blend-heart 本地记录</span><h2>实验消耗</h2></div><el-tag type="success" effect="plain">持续记录</el-tag></div>
        <div class="quota-number"><strong>{{ formatTokens(local.totalTokens) }}</strong><span>Token · {{ local.events }} 次调用</span></div>
          <div class="metric-strip"><div><b>{{ formatTokens(local.measuredTokens) }}</b><span>实际用量</span></div><div><b>{{ formatTokens(local.basePromptReferenceTokens) }}</b><span>底座参考</span></div><div><b>{{ formatTokens(local.wasteTokens) }}</b><span>重试消耗</span></div></div>
        <div class="ratio-note"><span>估算占比 {{ percent(estimatedRatio) }}</span><span>重试浪费占比 {{ percent(retryRatio) }}</span></div>
        <div class="monitor-note"><span>监测旁路</span><el-tag :type="tagType(monitor.status)" effect="plain">{{ monitor.status === 'ok' ? '正常' : monitor.status === 'warning' ? '有告警' : monitor.status === 'degraded' ? '已降级' : '等待快照' }}</el-tag><small>队列 {{ monitor.queued || 0 }} · 丢弃 {{ monitor.dropped || 0 }} · 写入错误 {{ monitor.errors || 0 }}</small></div>
      </article>
    </section>

    <section class="kpi-grid">
      <div class="kpi"><span>实际运行 Token</span><strong>{{ formatTokens(breakdown?.actualTokens ?? breakdown?.total) }}</strong><em>OpenCode 返回的实际用量</em></div>
      <div class="kpi"><span>底座提示词参考</span><strong>{{ formatTokens(breakdown?.basePromptReferenceTokens) }}</strong><em>用于优化，不计入实际</em></div>
      <div class="kpi"><span>Pack 实际用量</span><strong>{{ formatTokens(packActualTokens) }}</strong><em>{{ packCount }} 个 Pack，可横向比较</em></div>
      <div class="kpi"><span>待拆分用量</span><strong>{{ formatTokens(breakdown?.unattributedTokens) }}</strong><em>OpenCode 返回整次调用总量，暂时无法拆成底座和 Pack</em></div>
    </section>

    <section class="analysis-grid">
      <article class="panel trend-panel">
        <div class="panel-head"><div><span class="panel-kicker">本地记录</span><h2>消耗趋势</h2></div><span class="legend"><i class="legend-dot actual" />OpenCode 实际 <i class="legend-dot reference" />底座参考</span></div>
        <div v-if="timeseries.length" class="trend-chart" role="img" aria-label="blend-heart 本地 Token 趋势图">
          <div v-for="point in timeseries" :key="point.bucket" class="trend-column"><div class="trend-bar" :style="{ height: trendHeight(point.total) }"><i class="trend-actual" :style="{ height: '100%' }" /><i class="trend-reference" :style="{ height: `${Math.min(100, Number(point.basePromptReference || 0) / Math.max(1, point.total) * 100)}%` }" /></div><small>{{ point.bucket }}</small></div>
        </div>
        <el-empty v-else description="这一天没有本地观测数据" :image-size="60" />
        <div class="chart-foot"><span>只显示 blend-heart 内部事件，不代表公司额度</span><strong>{{ formatExact(breakdown?.total) }} Token</strong></div>
      </article>
      <article class="panel attribution-panel">
        <div class="panel-head"><div><span class="panel-kicker">用量说明</span><h2>底座与 Pack 消耗</h2></div><span class="panel-note">按已有记录展示</span></div>
        <div v-for="row in ownerRows" :key="row.key" class="owner-row"><div class="owner-label"><span>{{ row.label }}</span><small>{{ rowShare(row.value) }}</small></div><div class="owner-track"><i :style="{ width: barWidth(row.value, ownerMax), background: row.color }" /></div><b>{{ formatTokens(row.value) }}</b></div>
        <div class="attribution-callout"><span>怎么看</span><strong>实际运行 Token 来自 OpenCode；底座提示词是单独估算值，用于优化提示词长度。</strong></div>
      </article>
    </section>

    <section class="panel ledger-panel">
      <p v-if="tasks.some(row => row.taskId === 'unknown')" class="panel-note">未关联任务：观测记录未提供任务标识，用量仍计入总量；未记录节点表示记录中没有流程节点标识。</p>
      <div v-if="activeView === 'tasks'" class="ledger-desktop"><el-table :data="activeRows" row-key="taskId" size="small" :empty-text="`暂无 ${filters.day} 的任务观测`"><el-table-column type="expand"><template #default="{ row }"><div class="expand-grid"><div><span>模块明细</span><p>{{ Object.entries(row.byModule || {}).map(([key, value]) => `${moduleLabel(key)} ${formatTokens(value)}`).join(" · ") || "暂无" }}</p></div><div><span>模型明细</span><p>{{ Object.entries(row.byModel || {}).map(([key, value]) => `${scopeLabel(key, "未记录模型")} ${formatTokens(value)}`).join(" · ") || "暂无" }}</p></div><div><span>节点明细</span><p>{{ Object.entries(row.byNode || {}).map(([key, value]) => `${scopeLabel(key, "未记录节点")} ${formatTokens(value)}`).join(" · ") || "暂无" }}</p></div></div></template></el-table-column><el-table-column label="任务 ID" min-width="210" show-overflow-tooltip><template #default="{ row }">{{ scopeLabel(row.taskId, "未关联任务") }}</template></el-table-column><el-table-column label="实际总量" width="110" align="right"><template #default="{ row }"><strong>{{ formatTokens(row.total) }}</strong></template></el-table-column><el-table-column label="底座参考" width="100" align="right"><template #default="{ row }"><span class="base-text">{{ formatTokens(row.basePromptReference) }}</span></template></el-table-column><el-table-column label="未拆分" width="90" align="right"><template #default="{ row }"><span class="task-text">{{ formatTokens(row.unknown) }}</span></template></el-table-column><el-table-column label="已测量 / 估算" width="140" align="right"><template #default="{ row }">{{ formatTokens(row.measured) }} / {{ formatTokens(row.estimated) }}</template></el-table-column><el-table-column prop="events" label="事件" width="70" align="right" /></el-table></div>
      <div v-else class="comparison-list"><div v-for="row in activeRows" :key="row.id" class="comparison-row"><div><strong>{{ row.label }}</strong><small v-if="row.id !== 'unknown' && row.id !== 'actual.scope'">{{ row.id }}</small></div><div class="comparison-bar"><i :style="{ width: barWidth(row.total, comparisonMax) }" /></div><b>{{ formatTokens(row.total) }}</b><span>{{ rowShare(row.total) }}</span></div><el-empty v-if="!activeRows.length" description="暂无明细" :image-size="54" /></div>
      <div class="ledger-mobile" v-if="activeView === 'tasks'"><article v-for="row in tasks" :key="row.taskId" class="task-card"><div class="task-card-top"><strong>{{ scopeLabel(row.taskId, "未关联任务") }}</strong><b>{{ formatTokens(row.total) }}</b></div><div class="task-card-grid"><span>底座参考 <b>{{ formatTokens(row.basePromptReference) }}</b></span><span>未拆分 <b>{{ formatTokens(row.unknown) }}</b></span><span>已测量 <b>{{ formatTokens(row.measured) }}</b></span><span>事件 <b>{{ row.events }}</b></span></div><small>模块：{{ Object.keys(row.byModule || {}).map(moduleLabel).join("、") || "暂无" }}</small></article><el-empty v-if="!tasks.length" description="暂无任务数据" :image-size="54" /></div>
    </section>

    <section class="settings-section">
      <button class="settings-toggle" type="button" @click="settingsOpen = !settingsOpen"><span><b>外部额度与提醒设置</b><small>公司额度由适配器提供；本地提醒只做分析提示</small></span><span>{{ settingsOpen ? "收起" : "展开" }} <span aria-hidden="true">⌄</span></span></button>
      <div v-if="settingsOpen && draft" class="settings-body">
        <el-alert title="40M 等公司调用量上限属于外部平台数据，不在这里重复配置；接入接口后会自动显示在上方。" type="info" :closable="false" show-icon />
        <div class="settings-grid"><div><label>额度适配器</label><el-input v-model="draft.provider_quota.adapter" /></div><div><label>刷新间隔（分钟）</label><el-input-number v-model="draft.provider_quota.refresh_minutes" :min="1" :max="60" /></div><div><label>估算占比提醒（%）</label><el-input :model-value="(draft.alerts.local_estimated_ratio || []).join(',')" placeholder="30,50" @update:model-value="draft.alerts.local_estimated_ratio = $event.split(',').map(Number).filter(Number.isFinite)" /></div><div><label>重试浪费提醒（%）</label><el-input :model-value="(draft.alerts.local_retry_waste_ratio || []).join(',')" placeholder="10,20" @update:model-value="draft.alerts.local_retry_waste_ratio = $event.split(',').map(Number).filter(Number.isFinite)" /></div></div>
        <div class="settings-actions"><el-button type="primary" :loading="saving" @click="saveSettings">保存设置</el-button><el-button @click="cleanupOldEvents">清理 7 天前观测</el-button></div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.meter-page { max-width: 1320px; margin: 0 auto; padding: 18px 22px 54px; color: var(--bh-ink); }
.meter-header, .source-top, .panel-head, .ledger-head, .settings-toggle { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; }
.meter-header { margin-bottom: 22px; }
.eyebrow, .panel-kicker, .source-kicker { color: var(--bh-cyan-deep); font: 700 10px/1.2 var(--bh-font-mono); letter-spacing: .12em; text-transform: uppercase; }
.meter-header h1 { margin: 8px 0 5px; font-size: clamp(24px, 3vw, 34px); letter-spacing: -.04em; }
.meter-header p, .ledger-head p { margin: 0; color: var(--bh-ink-soft); font-size: 13px; }
.header-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.bh-surface { background: var(--bh-surface); border: 1px solid var(--bh-line); border-radius: var(--bh-radius); box-shadow: var(--bh-shadow-soft); }
.filter-bar { display: grid; grid-template-columns: 190px 1fr; gap: 14px 18px; align-items: center; padding: 14px 16px; margin-bottom: 14px; }.search-mode { min-width: 0; }.filter-controls { display: grid; grid-template-columns: minmax(170px, 210px) minmax(220px, 1fr) auto auto; gap: 9px; min-width: 0; }.filter-controls > * { min-width: 0; width: 100%; }.filter-controls .el-date-editor { width: 100%; }.filter-heading { min-width: 0; }
.filter-heading { display: flex; flex-direction: column; gap: 3px; padding: 0 7px; white-space: nowrap; }.filter-heading span { font-weight: 700; font-size: 13px; }.filter-heading small, .panel-note { color: var(--bh-ink-soft); font-size: 11px; }
.alert-strip { margin: 0 0 14px; }
.source-grid, .analysis-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
.source-card, .panel { background: var(--bh-surface); border: 1px solid var(--bh-line); border-radius: var(--bh-radius); box-shadow: var(--bh-shadow-soft); }
.source-card { min-height: 188px; padding: 18px 20px; }.source-card h2, .panel h2 { margin: 5px 0 0; font-size: 17px; letter-spacing: -.025em; }.source-card .el-tag { flex: none; }
.company-card { border-top: 3px solid #5573c8; }.local-card { border-top: 3px solid var(--bh-cyan); }
.quota-number { display: flex; align-items: baseline; gap: 7px; margin: 22px 0 14px; }.quota-number strong { font: 700 31px/1 var(--bh-font-mono); letter-spacing: -.06em; }.quota-number span { color: var(--bh-ink-soft); font-size: 12px; }.quota-unavailable { display: flex; flex-direction: column; gap: 5px; margin: 24px 0 17px; }.quota-unavailable strong { font-size: 20px; }.quota-unavailable span, .source-note { color: var(--bh-ink-soft); font-size: 12px; }.source-meta, .ratio-note, .chart-foot { display: flex; justify-content: space-between; gap: 12px; color: var(--bh-ink-soft); font-size: 11px; }.source-note { margin: 12px 0 0; }.metric-strip { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 21px 0 13px; }.metric-strip div { padding-left: 10px; border-left: 2px solid var(--bh-line); }.metric-strip b { display: block; font: 700 17px/1.2 var(--bh-font-mono); }.metric-strip span { color: var(--bh-ink-soft); font-size: 11px; }
.kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }.kpi { padding: 14px 16px; background: rgba(255,255,255,.72); border: 1px solid var(--bh-line); border-radius: var(--bh-radius-sm); }.kpi span { display: block; color: var(--bh-ink-soft); font-size: 12px; }.kpi strong { display: block; margin: 9px 0 4px; font: 700 22px/1 var(--bh-font-mono); }.kpi em { color: var(--bh-ink-soft); font-size: 11px; font-style: normal; }
.analysis-grid { grid-template-columns: 1.45fr 1fr; }.panel { padding: 18px 20px; }.panel-head { align-items: center; margin-bottom: 16px; }.legend { color: var(--bh-ink-soft); font-size: 11px; white-space: nowrap; }.legend-dot { display: inline-block; width: 7px; height: 7px; margin: 0 4px 0 9px; border-radius: 50%; }.legend-dot:first-child { margin-left: 0; }.legend-dot.base { background: #c47c2d; }.legend-dot.pack { background: #198f83; }.legend-dot.task { background: #5573c8; }.legend-dot.actual { background: var(--bh-cyan); }.legend-dot.reference { background: #c47c2d; }
.trend-chart { display: flex; align-items: flex-end; gap: clamp(5px, 1.2vw, 14px); height: 190px; padding: 8px 4px 0; border-bottom: 1px solid var(--bh-line); }.trend-column { display: flex; flex: 1; min-width: 17px; height: 100%; flex-direction: column; justify-content: flex-end; align-items: center; gap: 7px; }.trend-column small { color: var(--bh-ink-soft); font: 10px var(--bh-font-mono); }.trend-bar { position: relative; display: flex; flex-direction: column; justify-content: flex-end; width: min(34px, 100%); min-height: 2px; overflow: visible; border-radius: 5px 5px 0 0; background: #e8edf2; }.trend-bar i { display: block; min-height: 0; }.trend-actual { width: 100%; background: linear-gradient(180deg, #1d9d91, #5573c8); border-radius: 5px 5px 2px 2px; }.trend-reference { position: absolute; left: -2px; right: -2px; bottom: 0; width: auto; border: 2px solid #c47c2d; border-bottom: 0; border-radius: 4px 4px 0 0; background: transparent; }.chart-foot { margin-top: 12px; }.chart-foot strong { color: var(--bh-ink); font: 700 12px var(--bh-font-mono); }
.monitor-note { display: flex; align-items: center; gap: 8px; margin-top: 14px; padding-top: 11px; border-top: 1px solid var(--bh-line); color: var(--bh-ink-soft); font-size: 11px; }.monitor-note span { color: var(--bh-ink); font-weight: 700; }.monitor-note small { margin-left: auto; }
.owner-row { display: grid; grid-template-columns: 86px 1fr 72px; gap: 10px; align-items: center; margin: 18px 0; }.owner-label { display: flex; flex-direction: column; gap: 3px; }.owner-label span { font-size: 12px; font-weight: 650; }.owner-label small { color: var(--bh-ink-soft); font-size: 10px; }.owner-track, .comparison-bar { height: 9px; overflow: hidden; border-radius: 99px; background: #edf0f3; }.owner-track i, .comparison-bar i { display: block; height: 100%; border-radius: inherit; }.owner-row > b { text-align: right; font: 650 12px var(--bh-font-mono); }.attribution-callout { display: flex; flex-direction: column; gap: 4px; margin-top: 24px; padding: 12px; background: var(--bh-cyan-soft); border-radius: var(--bh-radius-sm); }.attribution-callout span { color: var(--bh-cyan-deep); font-size: 11px; }.attribution-callout strong { font-size: 12px; }
.ledger-panel { padding: 18px 0 10px; overflow: hidden; }.ledger-head { padding: 0 20px; align-items: flex-end; }.view-switch { flex: none; }.ledger-desktop { margin-top: 8px; }.expand-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; padding: 4px 22px 10px; }.expand-grid span { color: var(--bh-cyan-deep); font-size: 11px; font-weight: 700; }.expand-grid p { margin: 5px 0 0; color: var(--bh-ink-soft); font-size: 11px; line-height: 1.7; }.base-text { color: #a5631b; }.pack-text { color: #12786e; }.task-text { color: #4964b6; }.comparison-list { padding: 8px 20px 10px; }.comparison-row { display: grid; grid-template-columns: minmax(140px, 1.1fr) 2fr 80px 60px; gap: 12px; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--bh-line); }.comparison-row > div:first-child { display: flex; flex-direction: column; gap: 3px; }.comparison-row strong { font-size: 13px; }.comparison-row small, .comparison-row > span { color: var(--bh-ink-soft); font-size: 11px; }.comparison-row > b { text-align: right; font: 650 12px var(--bh-font-mono); }.comparison-bar i { background: var(--bh-cyan); }.ledger-mobile { display: none; }.settings-section { margin-top: 14px; border: 1px solid var(--bh-line); border-radius: var(--bh-radius); background: rgba(255,255,255,.7); overflow: hidden; }.settings-toggle { width: 100%; padding: 15px 18px; border: 0; background: transparent; color: var(--bh-ink); text-align: left; cursor: pointer; align-items: center; }.settings-toggle > span:first-child { display: flex; flex-direction: column; gap: 4px; }.settings-toggle b { font-size: 13px; }.settings-toggle small { color: var(--bh-ink-soft); font-size: 11px; }.settings-toggle > span:last-child { color: var(--bh-cyan-deep); font-size: 12px; white-space: nowrap; }.settings-body { padding: 0 18px 18px; }.settings-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 15px 0; }.settings-grid label { display: block; margin-bottom: 6px; color: var(--bh-ink-soft); font-size: 11px; }.settings-actions { display: flex; gap: 9px; }
@media (max-width: 980px) { .filter-bar { grid-template-columns: 1fr; gap: 10px; }.filter-heading { grid-column: 1 / -1; }.filter-controls { grid-template-columns: minmax(150px, 190px) minmax(180px, 1fr) auto auto; }.source-grid, .analysis-grid { grid-template-columns: 1fr; }.kpi-grid { grid-template-columns: repeat(2, 1fr); }.settings-grid { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 640px) { .meter-page { padding: 14px 12px 40px; }.meter-header { flex-direction: column; gap: 11px; }.meter-header h1 { font-size: 25px; }.header-actions { width: 100%; justify-content: space-between; }.filter-bar { display: flex; flex-wrap: wrap; }.filter-heading { width: 100%; }.filter-bar > .el-input, .filter-bar > .el-select, .filter-bar > .el-date-editor { flex: 1 1 calc(50% - 5px); min-width: 0; }.filter-bar > .el-button { width: 100%; }.source-card, .panel { padding: 16px; }.source-top h2 { font-size: 16px; }.quota-number strong { font-size: 26px; }.kpi { padding: 12px; }.kpi strong { font-size: 19px; }.analysis-grid { gap: 10px; }.panel-head { align-items: flex-start; flex-direction: column; gap: 8px; }.legend { white-space: normal; }.trend-chart { height: 150px; gap: 4px; }.trend-column small { font-size: 9px; transform: rotate(-32deg); transform-origin: top center; }.ledger-head { padding: 0 16px; }.view-switch { width: 100%; }.view-switch .el-radio-group { display: flex; width: 100%; }.view-switch .el-radio-button { flex: 1; }.ledger-desktop { display: none; }.ledger-mobile { display: block; padding: 0 16px; }.task-card { padding: 13px 0; border-bottom: 1px solid var(--bh-line); }.task-card-top, .task-card-grid { display: flex; justify-content: space-between; gap: 8px; }.task-card-top strong { max-width: 72%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }.task-card-top b { font: 650 13px var(--bh-font-mono); }.task-card-grid { margin: 10px 0 8px; color: var(--bh-ink-soft); font-size: 11px; }.task-card-grid b { color: var(--bh-ink); }.task-card > small { color: var(--bh-ink-soft); font-size: 10px; }.comparison-row { grid-template-columns: minmax(90px, 1fr) 1.2fr 62px; }.comparison-row > span { display: none; }.settings-grid { grid-template-columns: 1fr; }.settings-actions { flex-wrap: wrap; }.source-meta, .ratio-note, .chart-foot { flex-wrap: wrap; } }
@media (max-width: 640px) { .filter-bar { display: grid; grid-template-columns: 1fr; }.search-mode { width: 100%; }.search-mode .el-radio-button { width: 50%; }.search-mode .el-radio-button__inner { width: 100%; }.filter-controls { grid-template-columns: 1fr 1fr; }.filter-controls .el-button { width: 100%; } }
.meter-page { padding: 12px 18px 32px; }
.meter-header { margin-bottom: 12px; }
.filter-bar { gap: 10px 16px; padding: 11px 14px; margin-bottom: 10px; }
.source-grid, .analysis-grid { gap: 10px; margin-bottom: 10px; }
.analysis-grid { grid-template-columns: 1fr; }
.meter-page { background: #f7f8fa; }
.meter-header { align-items: center; }
.meter-header h1 { font-size: 26px; margin: 0 0 3px; }
.meter-header p { font-size: 12px; }
.header-actions { gap: 6px; }
.filter-heading span { font-size: 12px; }
.filter-bar { background: #fff; }
.kpi { padding: 10px 12px; }
.kpi strong { margin: 6px 0 2px; font-size: 20px; }
.kpi em { font-size: 10px; }
.panel-head { margin-bottom: 9px; }
.panel h2 { font-size: 15px; }
.trend-chart { height: 145px; }
.chart-foot { margin-top: 7px; }
.ledger-desktop { margin-top: 3px; }
.bh-surface, .source-card, .panel, .kpi { box-shadow: none; border-color: #e2e5e9; }
.source-card, .panel, .kpi, .filter-bar { border-radius: 8px; }
.trend-actual { background: #4d8a92; }
.header-actions .el-tag { color: #66717d; border-color: #d9dde2; background: #fff; }
.filter-bar .el-button--primary { background: #356f78; border-color: #356f78; }
.filter-bar { grid-template-columns: auto auto minmax(150px, 190px) minmax(190px, 1fr) auto auto; gap: 9px; }
.filter-heading { padding: 0; }
.filter-heading small { display: none; }
.filter-controls { display: contents; }
.filter-controls > * { width: 100%; }
.source-card { min-height: 148px; padding: 13px 16px; }
.quota-number { margin: 12px 0 9px; }
.quota-unavailable { margin: 13px 0 9px; }
.metric-strip { margin: 11px 0 8px; }
.kpi-grid { gap: 8px; margin-bottom: 10px; }
.panel { padding: 13px 16px; }
.ledger-panel { padding: 12px 0 6px; }
.source-grid, .attribution-panel { display: none; }
.eyebrow { display: none; }
.meter-header p { max-width: 520px; }
@media (max-width: 900px) { .filter-bar { grid-template-columns: 1fr 1fr; }.filter-heading { grid-column: 1 / -1; }.search-mode { grid-column: 1 / -1; }.filter-controls { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }.filter-controls .el-button { width: 100%; } }
@media (max-width: 640px) { .meter-page { padding: 10px 12px 26px; }.source-card { min-height: 0; padding: 13px 14px; }.panel { padding: 13px 14px; }.kpi-grid { gap: 7px; } }
</style>
