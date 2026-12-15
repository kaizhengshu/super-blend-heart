<script setup>
import { computed, ref } from "vue";

const props = defineProps({ breakdown: { type: Object, default: () => ({}) }, tasks: { type: Array, default: () => [] } });
const activeTab = ref("owner");
const ownerLabels = { base: "底座", pack: "Pack", task: "任务", unknown: "未归因" };
const ownerColors = { base: "#e6a23c", pack: "#67c23a", task: "#409eff", unknown: "#909399" };
const ownerRows = computed(() => Object.entries(props.breakdown?.byOwner || {}).map(([key, value]) => ({ key, label: ownerLabels[key] || key, value: Number(value || 0), color: ownerColors[key] || "#909399" })).sort((a, b) => b.value - a.value));
const packRows = computed(() => Object.entries(props.breakdown?.byPack || {}).map(([key, value]) => ({ key, label: key === "unknown" ? "未绑定 Pack" : key, total: Number(value.total || 0), base: Number(value.base || 0), pack: Number(value.pack || 0), task: Number(value.task || 0), unknown: Number(value.unknown || 0) })).sort((a, b) => b.total - a.total));
const moduleRows = computed(() => Object.entries(props.breakdown?.byModule || {}).map(([key, value]) => ({ key, label: key.replace("base.", "底座 / ").replace("pack.", "Pack / ").replace("task.", "任务 / "), value: Number(value || 0) })).sort((a, b) => b.value - a.value));
const maxOwner = computed(() => Math.max(1, ...ownerRows.value.map((x) => x.value)));
const maxModule = computed(() => Math.max(1, ...moduleRows.value.map((x) => x.value)));
const format = (n) => Number(n || 0).toLocaleString("zh-CN");
</script>

<template>
  <el-card shadow="never" class="breakdown-card">
    <template #header><div class="chart-title"><span>归因拆分</span><span class="share-note">底座占比 {{ ((breakdown.baseShare || 0) * 100).toFixed(1) }}% · Pack 占比 {{ ((breakdown.packShare || 0) * 100).toFixed(1) }}%</span></div></template>
    <el-tabs v-model="activeTab" class="compact-tabs">
      <el-tab-pane label="底座 / Pack / 任务" name="owner">
        <div v-for="row in ownerRows" :key="row.key" class="bar-row"><span class="bar-label">{{ row.label }}</span><div class="bar-track"><div class="bar-fill" :style="{ width: `${Math.max(2, row.value / maxOwner * 100)}%`, background: row.color }" /></div><strong>{{ format(row.value) }}</strong></div>
      </el-tab-pane>
      <el-tab-pane label="Pack 对比" name="pack">
        <div class="pack-table"><div class="table-head"><span>Pack</span><span>总量</span><span>底座</span><span>Pack 自身</span><span>任务</span></div><div v-for="row in packRows" :key="row.key" class="table-row"><span>{{ row.label }}</span><span>{{ format(row.total) }}</span><span class="base-text">{{ format(row.base) }}</span><span class="pack-text">{{ format(row.pack) }}</span><span class="task-text">{{ format(row.task) }}</span></div></div>
      </el-tab-pane>
      <el-tab-pane label="模块明细" name="module">
        <div v-for="row in moduleRows" :key="row.key" class="bar-row"><span class="bar-label module-label">{{ row.label }}</span><div class="bar-track"><div class="bar-fill module-fill" :style="{ width: `${Math.max(2, row.value / maxModule * 100)}%` }" /></div><strong>{{ format(row.value) }}</strong></div>
      </el-tab-pane>
      <el-tab-pane label="任务 ID 明细" name="task">
        <div class="task-table"><div class="table-head task-head"><span>任务 ID</span><span>总量</span><span>底座</span><span>Pack</span><span>任务</span><span>来源</span><span>事件</span></div><template v-for="row in tasks" :key="row.taskId"><div class="table-row task-row"><span class="task-id" :title="row.taskId">{{ row.taskId }}</span><span>{{ format(row.total) }}</span><span class="base-text">{{ format(row.base) }}</span><span class="pack-text">{{ format(row.pack) }}</span><span class="task-text">{{ format(row.task) }}</span><span>{{ format(row.measured) }} / {{ format(row.estimated) }}</span><span>{{ row.events }}</span></div><div class="task-subline"><span>模块：{{ Object.entries(row.byModule || {}).map(([key, value]) => `${key} ${format(value)}`).join(" · ") || "暂无" }}</span><span>模型：{{ Object.entries(row.byModel || {}).map(([key, value]) => `${key} ${format(value)}`).join(" · ") || "暂无" }}</span></div></template><el-empty v-if="!tasks.length" description="暂无任务数据" :image-size="54" /></div>
      </el-tab-pane>
    </el-tabs>
  </el-card>
</template>

<style scoped>
.breakdown-card { margin-bottom: 16px; }
.chart-title { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
.share-note { color: var(--el-text-color-secondary); font-size: 12px; }
.bar-row { display: grid; grid-template-columns: 120px 1fr 90px; align-items: center; gap: 12px; margin: 13px 0; font-size: 13px; }
.bar-label { text-align: right; color: var(--el-text-color-regular); } .module-label { font-size: 12px; }
.bar-track { height: 14px; background: #f2f6fc; border-radius: 999px; overflow: hidden; } .bar-fill { height: 100%; border-radius: inherit; transition: width .25s ease; }
.module-fill { background: #409eff; } .bar-row strong { text-align: right; font-variant-numeric: tabular-nums; }
.pack-table { overflow-x: auto; font-size: 12px; } .table-head, .table-row { display: grid; grid-template-columns: minmax(130px, 1.4fr) repeat(4, minmax(75px, 1fr)); gap: 10px; padding: 10px 4px; min-width: 560px; }
.table-head { color: var(--el-text-color-secondary); border-bottom: 1px solid var(--el-border-color-lighter); } .table-row { border-bottom: 1px solid var(--el-border-color-extra-light); }
.table-row span:not(:first-child), .table-head span:not(:first-child) { text-align: right; font-variant-numeric: tabular-nums; } .base-text { color: #b88230; } .pack-text { color: #4a9b38; } .task-text { color: #337ecc; }
.task-head, .task-row { grid-template-columns: minmax(150px, 1.8fr) repeat(6, minmax(64px, 1fr)); }
.task-id { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.task-subline { display: flex; gap: 18px; padding: 0 4px 9px; color: var(--el-text-color-secondary); font-size: 11px; min-width: 560px; border-bottom: 1px solid var(--el-border-color-extra-light); }
@media (max-width: 640px) { .bar-row { grid-template-columns: 92px 1fr 68px; gap: 7px; } .share-note { display: none; } }
</style>
