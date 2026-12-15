<script setup>
import { computed } from "vue";

const props = defineProps({
  points: { type: Array, default: () => [] },
  budget: { type: Object, default: () => ({}) },
});
const width = 720;
const height = 210;
const chartTop = 18;
const chartBottom = 174;
const chartHeight = chartBottom - chartTop;
const maxValue = computed(() => Math.max(1, Number(props.budget?.hardLimit || 0), ...props.points.map((x) => Number(x.total || 0))));
const xFor = (index) => props.points.length <= 1 ? width / 2 : (index / (props.points.length - 1)) * width;
const yFor = (value) => chartBottom - (Number(value || 0) / maxValue.value) * chartHeight;
const linePoints = computed(() => props.points.map((p, i) => `${xFor(i)},${yFor(p.total)}`).join(" "));
const areaPoints = computed(() => props.points.length ? `0,${chartBottom} ${linePoints.value} ${width},${chartBottom}` : "");
const hardY = computed(() => props.budget?.hardLimit ? yFor(props.budget.hardLimit) : null);
const softY = computed(() => props.budget?.softLimit ? yFor(props.budget.softLimit) : null);
const barWidth = computed(() => Math.max(8, Math.min(34, width / Math.max(2, props.points.length * 1.8))));
function segments(point, index) {
  let cursor = 0;
  return [
    ["base", Number(point.base || 0), "#e6a23c"],
    ["pack", Number(point.pack || 0), "#67c23a"],
    ["task", Number(point.task || 0), "#409eff"],
    ["unknown", Number(point.unknown || 0), "#909399"],
  ].map(([key, value, color]) => {
    const top = yFor(cursor + value);
    const bottom = yFor(cursor);
    cursor += value;
    return { key, x: xFor(index) - barWidth.value / 2, y: top, width: barWidth.value, height: Math.max(0, bottom - top), color };
  }).filter((item) => item.height > 0);
}
</script>

<template>
  <el-card shadow="never" class="chart-card">
    <template #header><div class="chart-title"><span>按小时 Token 趋势</span><span class="legend"><i class="dot total" />总消耗 <i class="dot base" />底座 <i class="dot pack" />Pack <i class="dot task" />任务</span></div></template>
    <div class="chart-wrap" v-if="points.length">
      <svg :viewBox="`0 0 ${width} ${height}`" role="img" aria-label="按小时 Token 消耗趋势图">
        <line x1="0" :y1="chartBottom" :x2="width" :y2="chartBottom" class="axis" />
        <line x1="0" :y1="chartTop" :x2="0" :y2="chartBottom" class="axis" />
        <line v-if="softY !== null" x1="0" :y1="softY" :x2="width" :y2="softY" class="threshold soft" />
        <line v-if="hardY !== null" x1="0" :y1="hardY" :x2="width" :y2="hardY" class="threshold hard" />
        <polygon :points="areaPoints" class="area" />
        <g v-for="(point, index) in points" :key="`bar-${point.bucket}`">
          <rect v-for="segment in segments(point, index)" :key="`${point.bucket}-${segment.key}`" v-bind="segment" class="stack-bar" />
        </g>
        <polyline :points="linePoints" class="line total-line" />
        <circle v-for="(point, index) in points" :key="point.bucket" :cx="xFor(index)" :cy="yFor(point.total)" r="3.5" class="point" />
        <text v-for="(point, index) in points" :key="`label-${point.bucket}`" :x="xFor(index)" :y="height - 12" text-anchor="middle" class="axis-label">{{ point.bucket }}</text>
        <text v-if="softY !== null" x="8" :y="softY - 5" class="threshold-label">软提醒线</text>
        <text v-if="hardY !== null" x="8" :y="hardY - 5" class="threshold-label hard-label">强提醒线</text>
      </svg>
    </div>
    <el-empty v-else description="暂无趋势数据" :image-size="64" />
  </el-card>
</template>

<style scoped>
.chart-card { margin-bottom: 16px; }
.chart-title { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.legend { color: var(--el-text-color-secondary); font-size: 12px; display: flex; align-items: center; gap: 6px; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-left: 8px; }
.dot.total { background: #409eff; } .dot.base { background: #e6a23c; } .dot.pack { background: #67c23a; } .dot.task { background: #909399; }
.chart-wrap { overflow-x: auto; } svg { min-width: 640px; width: 100%; height: 220px; }
.axis { stroke: #dcdfe6; stroke-width: 1; } .threshold { stroke-dasharray: 5 4; stroke-width: 1.5; }
.threshold.soft { stroke: #e6a23c; } .threshold.hard { stroke: #f56c6c; }
.threshold-label { fill: #b88230; font-size: 11px; } .hard-label { fill: #d94b4b; }
.area { fill: rgba(64, 158, 255, .10); } .stack-bar { opacity: .82; } .line { fill: none; stroke-width: 3; stroke-linejoin: round; stroke-linecap: round; }
.total-line { stroke: #409eff; } .point { fill: #fff; stroke: #409eff; stroke-width: 2; }
.axis-label { fill: #909399; font-size: 11px; }
</style>
